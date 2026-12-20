import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch11Database} from '../../core/database/r09_batch11_store';
import {
	ResponsiveAutoLayoutAdapter,
	solveResponsiveAutoLayout,
} from './multi_aspect_responsive_auto_layout_adapter';
import {
	CreateResponsiveAutoLayoutSchema,
	type ResponsiveAutoLayoutPayload,
	UpdateResponsiveAutoLayoutSchema,
} from './multi_aspect_responsive_auto_layout_schema';

const FEATURE_ID = 'R09-F53' as const;
const EVENT_TYPE = 'com.atelier.r09.r09_f53_responsive_auto_layout.v1';
const AUDIT_SOURCE = '/api/v2/remotion/r09-f53-responsive-auto-layout';

export class ResponsiveAutoLayoutService {
	private readonly adapter: ResponsiveAutoLayoutAdapter;
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(
		private readonly store: R09Batch11Database,
		private readonly signingSecret: string,
	) {
		if (signingSecret.length < 32) {
			throw new DomainHttpError(
				500,
				'INVALID_SIGNING_SECRET',
				'Signing secret must be at least 32 characters',
			);
		}
		this.adapter = new ResponsiveAutoLayoutAdapter(store);
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private enforceGuards(tenantId: string): void {
		if (this.circuitBreaker.getState(tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_BREAKER_OPEN',
				'Circuit breaker is open for R09-F53 responsive auto-layout operations',
			);
		}
		const rate = this.store.consumeRateLimit(tenantId, FEATURE_ID);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F53 responsive auto-layout operations',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	create(
		tenantId: string,
		actorId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<ResponsiveAutoLayoutPayload>; replayed: boolean} {
		this.enforceGuards(tenantId);

		const existing = this.adapter.findByIdempotencyKey(
			tenantId,
			idempotencyKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted responsive auto-layout spec',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateResponsiveAutoLayoutSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues.map((i) => i.message).join('; '),
			);
		}

		let payload: ResponsiveAutoLayoutPayload;
		try {
			payload = solveResponsiveAutoLayout(parsed.data, this.signingSecret);
			this.circuitBreaker.recordSuccess(tenantId);
		} catch (err) {
			this.circuitBreaker.recordFailure(tenantId);
			throw err;
		}

		const record = this.adapter.insert({
			id: `f53_${randomUUID()}`,
			tenantId,
			idempotencyKey,
			status: parsed.data.status,
			payload,
		});

		this.store.recordUsage({
			tenantId,
			featureId: FEATURE_ID,
			entityId: record.id,
			actorId,
			units: payload.solvedLayouts.length,
			unitType: 'aspect_layout_solves',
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
				compositionId: payload.compositionId,
				aspectCount: payload.solvedLayouts.length,
				clippedBoxCount: payload.clippedBoxCount,
				layoutManifestHash: payload.layoutManifestHash,
			},
		});

		return {record, replayed: false};
	}

	private getActiveOrThrow(
		tenantId: string,
		id: string,
	): EntityRecord<ResponsiveAutoLayoutPayload> {
		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Responsive auto-layout spec ${id} not found`,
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
				`Responsive auto-layout spec ${id} has been deleted`,
			);
		}
		return raw;
	}

	getById(
		tenantId: string,
		id: string,
	): EntityRecord<ResponsiveAutoLayoutPayload> {
		this.enforceGuards(tenantId);
		return this.getActiveOrThrow(tenantId, id);
	}

	list(
		tenantId: string,
		limit = 50,
	): EntityRecord<ResponsiveAutoLayoutPayload>[] {
		this.enforceGuards(tenantId);
		return this.adapter.listActive(tenantId, limit);
	}

	update(
		tenantId: string,
		actorId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<ResponsiveAutoLayoutPayload> {
		this.enforceGuards(tenantId);
		const parsed = UpdateResponsiveAutoLayoutSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues.map((i) => i.message).join('; '),
			);
		}

		const current = this.getActiveOrThrow(tenantId, id);
		const mergedResult = CreateResponsiveAutoLayoutSchema.safeParse({
			compositionId: current.payload.compositionId,
			title: parsed.data.title ?? current.payload.title,
			targetAspects: parsed.data.targetAspects ?? current.payload.targetAspects,
			defaultSafeZone:
				parsed.data.defaultSafeZone ?? current.payload.defaultSafeZone,
			boxes: parsed.data.boxes ?? current.payload.boxes,
			breakpoints: parsed.data.breakpoints ?? current.payload.breakpoints,
			status: parsed.data.status ?? current.status,
		});
		if (!mergedResult.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				mergedResult.error.issues.map((i) => i.message).join('; '),
			);
		}

		let payload: ResponsiveAutoLayoutPayload;
		try {
			payload = solveResponsiveAutoLayout(
				mergedResult.data,
				this.signingSecret,
			);
			this.circuitBreaker.recordSuccess(tenantId);
		} catch (err) {
			this.circuitBreaker.recordFailure(tenantId);
			throw err;
		}

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: mergedResult.data.status,
			payload,
		});

		this.store.recordUsage({
			tenantId,
			featureId: FEATURE_ID,
			entityId: updated.id,
			actorId,
			units: payload.solvedLayouts.length,
			unitType: 'aspect_layout_solves',
			idempotencyKey: `${updated.idempotencyKey}:v${updated.version}`,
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
				aspectCount: payload.solvedLayouts.length,
				clippedBoxCount: payload.clippedBoxCount,
				layoutManifestHash: payload.layoutManifestHash,
			},
		});

		return updated;
	}

	softDelete(
		tenantId: string,
		actorId: string,
		id: string,
	): EntityRecord<ResponsiveAutoLayoutPayload> {
		this.enforceGuards(tenantId);
		const deleted = this.adapter.softDelete(tenantId, id);
		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: deleted.id,
			data: {
				action: 'SOFT_DELETED',
				version: deleted.version,
			},
		});
		return deleted;
	}
}
