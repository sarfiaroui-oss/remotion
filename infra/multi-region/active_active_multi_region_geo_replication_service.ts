import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import {
	type R09Batch8Database,
	R09Batch8EntityRepository,
} from '../../core/database/r09_batch8_store';
import {buildMultiRegionShardPlan} from './active_active_multi_region_geo_replication_adapter';
import {
	CreateMultiRegionShardSchema,
	type MultiRegionShardPayload,
	UpdateMultiRegionShardSchema,
} from './active_active_multi_region_geo_replication_schema';

const EVENT_TYPE =
	'com.atelier.r09.active_active_multi_region_geo_replication.v1';
const AUDIT_SOURCE =
	'/api/v2/remotion/active-active-multi-region-geo-replication';

export class MultiRegionGeoReplicationService {
	private readonly store: R09Batch8Database;
	private readonly repo: R09Batch8EntityRepository<MultiRegionShardPayload>;
	private readonly signingSecret: string;
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(store: R09Batch8Database, signingSecret: string) {
		this.store = store;
		this.repo = new R09Batch8EntityRepository<MultiRegionShardPayload>(
			store,
			'remotion_regional_shard_directory_f36',
		);
		this.signingSecret = signingSecret;
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private enforceRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, 'f36');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F36 multi-region operations',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	create(
		tenantId: string,
		actorId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<MultiRegionShardPayload>; replayed: boolean} {
		this.enforceRateLimit(tenantId);

		const existing = this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted regional shard',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateMultiRegionShardSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues.map((i) => i.message).join('; '),
			);
		}

		const breakerOpen = this.circuitBreaker.getState(tenantId) === 'OPEN';
		const planInput = breakerOpen
			? {...parsed.data, simulatePrimaryOutage: true}
			: parsed.data;
		const {status, payload} = buildMultiRegionShardPlan(
			tenantId,
			planInput,
			this.signingSecret,
		);
		if (planInput.simulatePrimaryOutage) {
			this.circuitBreaker.recordFailure(tenantId);
		} else {
			this.circuitBreaker.recordSuccess(tenantId);
		}

		const record = this.repo.insert({
			id: `f36_${randomUUID()}`,
			tenantId,
			idempotencyKey,
			status,
			payload,
		});

		this.store.recordUsage({
			tenantId,
			featureId: 'R09-F36',
			entityId: record.id,
			actorId,
			units: payload.replicaRegions.length + 1,
			unitType: 'regional_shards_provisioned',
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
				shardKey: payload.shardKey,
				activePrimaryRegion: payload.activePrimaryRegion,
				ttfbSlaMet: payload.ttfbSlaMet,
			},
		});
		return {record, replayed: false};
	}

	list(tenantId: string, limit = 50): EntityRecord<MultiRegionShardPayload>[] {
		this.enforceRateLimit(tenantId);
		return this.repo.listActive(tenantId, limit);
	}

	get(tenantId: string, id: string): EntityRecord<MultiRegionShardPayload> {
		this.enforceRateLimit(tenantId);
		const raw = this.repo.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Regional shard ${id} not found`,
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
				`Regional shard ${id} has been deleted`,
			);
		}
		return raw;
	}

	update(
		tenantId: string,
		actorId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<MultiRegionShardPayload> {
		this.enforceRateLimit(tenantId);
		const parsed = UpdateMultiRegionShardSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues.map((i) => i.message).join('; '),
			);
		}
		const current = this.get(tenantId, id);
		const merged = CreateMultiRegionShardSchema.safeParse({
			homeRegion: parsed.data.homeRegion ?? current.payload.homeRegion,
			replicaRegions:
				parsed.data.replicaRegions ?? current.payload.replicaRegions,
			residencyPolicy: current.payload.residencyPolicy,
			replicaEndpointUrl:
				parsed.data.replicaEndpointUrl ?? current.payload.replicaEndpointUrl,
			edgeToRegionTtfbMs:
				parsed.data.edgeToRegionTtfbMs ?? current.payload.edgeToRegionTtfbMs,
			replicationLagMs:
				parsed.data.replicationLagMs ?? current.payload.replicationLagMs,
			quorumWriteCount:
				parsed.data.quorumWriteCount ?? current.payload.quorumWriteCount,
			simulatePrimaryOutage:
				parsed.data.simulatePrimaryOutage ??
				current.payload.failoverMode === 'SECONDARY_PROMOTED',
		});
		if (!merged.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				merged.error.issues.map((i) => i.message).join('; '),
				merged.error.flatten(),
			);
		}

		const plan = buildMultiRegionShardPlan(
			tenantId,
			merged.data,
			this.signingSecret,
		);
		const nextStatus = parsed.data.status ?? plan.status;
		const updated = this.repo.updateWithOptimisticLock({
			id,
			tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextStatus,
			payload: plan.payload,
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
	): EntityRecord<MultiRegionShardPayload> {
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
