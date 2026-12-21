import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch11Database} from '../../core/database/r09_batch11_store';
import {
	buildInteractiveBranchingManifest,
	InteractiveBranchingPlayerAdapter,
} from './interactive_branching_html5_player_adapter';
import {
	CreateInteractiveBranchingPlayerSchema,
	type InteractiveBranchingPlayerPayload,
	UpdateInteractiveBranchingPlayerSchema,
} from './interactive_branching_html5_player_schema';

const FEATURE_ID = 'R09-F52';
const EVENT_TYPE = 'com.atelier.r09.interactive_branching_html5_player.v1';
const AUDIT_SOURCE = '/api/v2/remotion/r09-f52-interactive-branching-players';

export class InteractiveBranchingPlayerService {
	private readonly adapter: InteractiveBranchingPlayerAdapter;
	private readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);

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
		this.adapter = new InteractiveBranchingPlayerAdapter(store);
	}

	private enforceRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, FEATURE_ID);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F52 interactive branching player operations',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	private enforceCircuitBreaker(tenantId: string): void {
		if (this.circuitBreaker.getState(tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				'Circuit breaker is open for R09-F52 due to repeated failures',
			);
		}
	}

	create(
		tenantId: string,
		actorId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {
		record: EntityRecord<InteractiveBranchingPlayerPayload>;
		replayed: boolean;
	} {
		this.enforceRateLimit(tenantId);
		this.enforceCircuitBreaker(tenantId);

		const existing = this.adapter.findByIdempotencyKey(
			tenantId,
			idempotencyKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted branching player',
				);
			}
			return {record: existing, replayed: true};
		}

		try {
			const parsed = CreateInteractiveBranchingPlayerSchema.safeParse(rawInput);
			if (!parsed.success) {
				throw new DomainHttpError(
					400,
					'VALIDATION_ERROR',
					parsed.error.issues.map((i) => i.message).join('; '),
				);
			}

			const {status, payload} = buildInteractiveBranchingManifest(
				tenantId,
				parsed.data,
				this.signingSecret,
			);
			const record = this.adapter.insert({
				id: `f52_${randomUUID()}`,
				tenantId,
				idempotencyKey,
				status,
				payload,
			});

			this.store.recordUsage({
				tenantId,
				featureId: FEATURE_ID,
				entityId: record.id,
				actorId,
				units: payload.nodeCount,
				unitType: 'interactive_player_nodes',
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
					nodeCount: payload.nodeCount,
					overlayCount: payload.overlayCount,
					requireExplicitConsent:
						payload.telemetryPolicy.requireExplicitConsent,
				},
			});

			this.circuitBreaker.recordSuccess(tenantId);
			return {record, replayed: false};
		} catch (error) {
			if (!(error instanceof DomainHttpError && error.status < 500)) {
				this.circuitBreaker.recordFailure(tenantId);
			}
			throw error;
		}
	}

	getById(
		tenantId: string,
		id: string,
	): EntityRecord<InteractiveBranchingPlayerPayload> {
		this.enforceRateLimit(tenantId);
		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Interactive branching player ${id} not found`,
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
				`Interactive branching player ${id} has been deleted`,
			);
		}
		return raw;
	}

	list(
		tenantId: string,
		limit = 50,
	): EntityRecord<InteractiveBranchingPlayerPayload>[] {
		this.enforceRateLimit(tenantId);
		return this.adapter.listActive(tenantId, limit);
	}

	update(
		tenantId: string,
		actorId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<InteractiveBranchingPlayerPayload> {
		this.enforceRateLimit(tenantId);
		this.enforceCircuitBreaker(tenantId);

		try {
			const parsed = UpdateInteractiveBranchingPlayerSchema.safeParse(rawInput);
			if (!parsed.success) {
				throw new DomainHttpError(
					400,
					'VALIDATION_ERROR',
					parsed.error.issues.map((i) => i.message).join('; '),
				);
			}

			const current = this.getById(tenantId, id);
			const nextWebhookUrl =
				parsed.data.webhookUrl === undefined
					? (current.payload.webhookUrl ?? undefined)
					: (parsed.data.webhookUrl ?? undefined);

			const merged = CreateInteractiveBranchingPlayerSchema.parse({
				title: parsed.data.title ?? current.payload.title,
				compositionId:
					parsed.data.compositionId ?? current.payload.compositionId,
				entryNodeId: parsed.data.entryNodeId ?? current.payload.entryNodeId,
				nodes: parsed.data.nodes ?? current.payload.nodes,
				telemetryPolicy:
					parsed.data.telemetryPolicy ?? current.payload.telemetryPolicy,
				mobileFallback:
					parsed.data.mobileFallback ?? current.payload.mobileFallback,
				webhookUrl: nextWebhookUrl,
			});

			const built = buildInteractiveBranchingManifest(
				tenantId,
				merged,
				this.signingSecret,
			);
			const nextStatus = parsed.data.status ?? built.status;
			const updated = this.adapter.updateWithOptimisticLock({
				id,
				tenantId,
				expectedVersion: parsed.data.expectedVersion,
				status: nextStatus,
				payload: built.payload,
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
					nodeCount: updated.payload.nodeCount,
					overlayCount: updated.payload.overlayCount,
				},
			});

			this.circuitBreaker.recordSuccess(tenantId);
			return updated;
		} catch (error) {
			if (!(error instanceof DomainHttpError && error.status < 500)) {
				this.circuitBreaker.recordFailure(tenantId);
			}
			throw error;
		}
	}

	softDelete(
		tenantId: string,
		actorId: string,
		id: string,
	): EntityRecord<InteractiveBranchingPlayerPayload> {
		this.enforceRateLimit(tenantId);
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
