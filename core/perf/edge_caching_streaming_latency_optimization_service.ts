import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import {R09Batch5Database} from '../../core/database/r09_batch5_store';
import {EdgeCachingPolicyAdapter} from './edge_caching_streaming_latency_optimization_adapter';
import {
	CreateEdgeCachePolicyInputSchema,
	type EdgeCachePolicyPayload,
	R09F21_EVENT_TYPE,
	UpdateEdgeCachePolicyInputSchema,
} from './edge_caching_streaming_latency_optimization_schema';

const FEATURE_ID = 'R09-F21';
const EVENT_SOURCE = '/core/perf/edge_caching_streaming_latency_optimization';
const UNIT_TYPE = 'edge_cache_benchmarks';

export type EdgeCachingRequestContext = {
	tenantId: string;
	actorId: string;
};

export class EdgeCachingOptimizationService {
	private readonly store: R09Batch5Database;
	private readonly adapter: EdgeCachingPolicyAdapter;
	private readonly breaker: TenantCircuitBreaker;

	constructor(store: R09Batch5Database) {
		this.store = store;
		this.adapter = new EdgeCachingPolicyAdapter(store);
		this.breaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private enforceRateLimit(tenantId: string): void {
		const rl = this.store.consumeRateLimit(tenantId, FEATURE_ID);
		if (!rl.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMIT_EXCEEDED',
				`Rate limit exceeded for ${FEATURE_ID}`,
				{retryAfterMs: rl.retryAfterMs},
			);
		}
	}

	create(
		ctx: EdgeCachingRequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<EdgeCachePolicyPayload>; replayed: boolean} {
		if (!idempotencyKey || idempotencyKey.trim().length === 0) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key is required',
			);
		}
		this.enforceRateLimit(ctx.tenantId);

		const existing = this.adapter.findByIdempotencyKey(
			ctx.tenantId,
			idempotencyKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted entity',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateEdgeCachePolicyInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid edge cache policy input',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;

		const latencyReductionPct = Number(
			(
				((input.baselineP95Ms - input.observedP95Ms) / input.baselineP95Ms) *
				100
			).toFixed(2),
		);
		const slaMet = latencyReductionPct >= 40;
		const singleflightKeySha256 = canonicalSha256({
			tenantId: ctx.tenantId,
			routePattern: input.routePattern,
		});

		const priorCircuitState = this.breaker.getState(ctx.tenantId);
		const edgeOutage =
			input.simulateEdgeOutage === true || priorCircuitState === 'OPEN';

		if (edgeOutage) {
			this.breaker.recordFailure(ctx.tenantId);
		} else {
			this.breaker.recordSuccess(ctx.tenantId);
		}

		const circuitState = this.breaker.getState(ctx.tenantId);
		const degraded = edgeOutage;
		const fallbackMode = degraded ? 'origin_direct_streaming' : null;
		const status = degraded ? 'BYPASSED' : 'ACTIVE';

		const payload: EdgeCachePolicyPayload = {
			routePattern: input.routePattern,
			cacheTtlSeconds: input.cacheTtlSeconds,
			staleWhileRevalidateSeconds: input.staleWhileRevalidateSeconds,
			singleflightEnabled: input.singleflightEnabled,
			singleflightKeySha256,
			baselineP95Ms: input.baselineP95Ms,
			observedP95Ms: input.observedP95Ms,
			latencyReductionPct,
			slaMet,
			degraded,
			fallbackMode,
			circuitState,
		};

		const id = `ecp_${randomUUID()}`;
		const record = this.adapter.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey,
			status,
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: FEATURE_ID,
			entityId: record.id,
			actorId: ctx.actorId,
			units: 1,
			unitType: UNIT_TYPE,
			idempotencyKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F21_EVENT_TYPE,
			source: EVENT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'created',
				status: record.status,
				version: record.version,
				routePattern: payload.routePattern,
				latencyReductionPct: payload.latencyReductionPct,
				slaMet: payload.slaMet,
				degraded: payload.degraded,
				fallbackMode: payload.fallbackMode,
				singleflightKeySha256: payload.singleflightKeySha256,
			},
		});

		return {record, replayed: false};
	}

	private getActiveRecord(
		ctx: EdgeCachingRequestContext,
		id: string,
	): EntityRecord<EdgeCachePolicyPayload> {
		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Edge cache policy ${id} not found`,
			);
		}
		if (raw.tenantId !== ctx.tenantId) {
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
				`Edge cache policy ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	getById(
		ctx: EdgeCachingRequestContext,
		id: string,
	): EntityRecord<EdgeCachePolicyPayload> {
		this.enforceRateLimit(ctx.tenantId);
		return this.getActiveRecord(ctx, id);
	}

	list(
		ctx: EdgeCachingRequestContext,
		limit = 50,
	): EntityRecord<EdgeCachePolicyPayload>[] {
		this.enforceRateLimit(ctx.tenantId);
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: EdgeCachingRequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<EdgeCachePolicyPayload> {
		this.enforceRateLimit(ctx.tenantId);
		const parsed = UpdateEdgeCachePolicyInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid edge cache policy update input',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;
		const current = this.getActiveRecord(ctx, id);

		const nextStatus = input.status ?? current.status;
		const nextPayload: EdgeCachePolicyPayload = {
			...current.payload,
			cacheTtlSeconds: input.cacheTtlSeconds ?? current.payload.cacheTtlSeconds,
			circuitState: this.breaker.getState(ctx.tenantId),
		};

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: input.expectedVersion,
			status: nextStatus,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F21_EVENT_TYPE,
			source: EVENT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'updated',
				status: updated.status,
				version: updated.version,
				cacheTtlSeconds: updated.payload.cacheTtlSeconds,
			},
		});

		return updated;
	}

	remove(
		ctx: EdgeCachingRequestContext,
		id: string,
	): EntityRecord<EdgeCachePolicyPayload> {
		this.enforceRateLimit(ctx.tenantId);
		const deleted = this.adapter.softDelete(ctx.tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F21_EVENT_TYPE,
			source: EVENT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {
				action: 'deleted',
				status: deleted.status,
				version: deleted.version,
			},
		});

		return deleted;
	}
}
