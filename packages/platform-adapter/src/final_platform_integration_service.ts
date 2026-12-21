import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../../core/database/r09_batch1_store';
import {
	type R09Batch8Database,
	R09Batch8EntityRepository,
} from '../../../core/database/r09_batch8_store';
import {buildPlatformIntegrationBinding} from './final_platform_integration_adapter';
import {
	CreatePlatformIntegrationSchema,
	type PlatformIntegrationPayload,
	UpdatePlatformIntegrationSchema,
} from './final_platform_integration_schema';

const EVENT_TYPE =
	'com.atelier.r09.final_platform_integration_p5_atelier_creative_s.v1';
const AUDIT_SOURCE = '/api/v2/remotion/final-platform-integration';

export class FinalPlatformIntegrationService {
	private readonly store: R09Batch8Database;
	private readonly repo: R09Batch8EntityRepository<PlatformIntegrationPayload>;
	private readonly signingSecret: string;
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(store: R09Batch8Database, signingSecret: string) {
		this.store = store;
		this.repo = new R09Batch8EntityRepository<PlatformIntegrationPayload>(
			store,
			'remotion_platform_integration_bindings_f40',
		);
		this.signingSecret = signingSecret;
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private enforceRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, 'f40');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F40 platform integration operations',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	create(
		tenantId: string,
		actorId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<PlatformIntegrationPayload>; replayed: boolean} {
		this.enforceRateLimit(tenantId);

		const existing = this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted platform binding',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreatePlatformIntegrationSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues.map((i) => i.message).join('; '),
			);
		}

		const breakerOpen = this.circuitBreaker.getState(tenantId) === 'OPEN';
		const bindingInput = breakerOpen
			? {...parsed.data, simulatePeerOutage: true}
			: parsed.data;
		const {status, payload} = buildPlatformIntegrationBinding(
			tenantId,
			bindingInput,
			this.signingSecret,
		);
		if (bindingInput.simulatePeerOutage) {
			this.circuitBreaker.recordFailure(tenantId);
		} else {
			this.circuitBreaker.recordSuccess(tenantId);
		}

		const record = this.repo.insert({
			id: `f40_${randomUUID()}`,
			tenantId,
			idempotencyKey,
			status,
			payload,
		});

		this.store.recordUsage({
			tenantId,
			featureId: 'R09-F40',
			entityId: record.id,
			actorId,
			units: payload.participatingRepos.length,
			unitType: 'platform_repo_bindings',
			idempotencyKey,
		});
		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: record.id,
			data: {
				action: 'CREATED',
				platformId: payload.platformId,
				status,
				hopSlaMet: payload.hopSlaMet,
				fallbackSlaMet: payload.fallbackSlaMet,
			},
		});
		return {record, replayed: false};
	}

	list(
		tenantId: string,
		limit = 50,
	): EntityRecord<PlatformIntegrationPayload>[] {
		this.enforceRateLimit(tenantId);
		return this.repo.listActive(tenantId, limit);
	}

	get(tenantId: string, id: string): EntityRecord<PlatformIntegrationPayload> {
		this.enforceRateLimit(tenantId);
		const raw = this.repo.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Platform binding ${id} not found`,
			);
		}
		if (raw.tenantId !== tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant access is forbidden',
			);
		}
		if (raw.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				`Platform binding ${id} has been deleted`,
			);
		}
		return raw;
	}

	update(
		tenantId: string,
		actorId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<PlatformIntegrationPayload> {
		this.enforceRateLimit(tenantId);
		const parsed = UpdatePlatformIntegrationSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues.map((i) => i.message).join('; '),
			);
		}

		const current = this.get(tenantId, id);
		const merged = CreatePlatformIntegrationSchema.safeParse({
			platformId: current.payload.platformId,
			sdkContractVersion: current.payload.sdkContractVersion,
			participatingRepos: current.payload.participatingRepos,
			workflowDag: parsed.data.workflowDag ?? current.payload.workflowDag,
			zedToken: parsed.data.zedToken ?? current.payload.zedTokenDigest,
			hopOverheadMs: parsed.data.hopOverheadMs ?? current.payload.hopOverheadMs,
			fallbackLatencyMs:
				parsed.data.fallbackLatencyMs ?? current.payload.fallbackLatencyMs,
			standaloneCapable: true,
			simulatePeerOutage:
				parsed.data.simulatePeerOutage ??
				current.payload.fallbackReason !== null,
		});
		if (!merged.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				merged.error.issues.map((i) => i.message).join('; '),
				merged.error.flatten(),
			);
		}

		const binding = buildPlatformIntegrationBinding(
			tenantId,
			merged.data,
			this.signingSecret,
		);
		const nextStatus = parsed.data.bindingStatus ?? binding.status;
		const updated = this.repo.updateWithOptimisticLock({
			id,
			tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextStatus,
			payload: binding.payload,
		});

		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				version: updated.version,
				status: updated.status,
			},
		});
		return updated;
	}

	remove(
		tenantId: string,
		actorId: string,
		id: string,
	): EntityRecord<PlatformIntegrationPayload> {
		this.enforceRateLimit(tenantId);
		const deleted = this.repo.softDelete(tenantId, id);
		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: deleted.id,
			data: {action: 'SOFT_DELETED', version: deleted.version},
		});
		return deleted;
	}
}
