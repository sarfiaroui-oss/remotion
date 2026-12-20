import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch4Database} from '../../core/database/r09_batch4_store';
import {StoragePartitionBackupAdapter} from './postgres_object_store_partitioning_backup_adapter';
import {
	CreatePartitionCatalogInputSchema,
	type PartitionCatalogFallbackMode,
	type PartitionCatalogPayload,
	R09F17_EVENT_TYPE,
	type StorageRequestContext,
	UpdatePartitionCatalogInputSchema,
} from './postgres_object_store_partitioning_backup_schema';

const FEATURE_ID = 'R09-F17' as const;
const AUDIT_SOURCE = 'remotion.db.storage.partition_backup' as const;
const FALLBACK_MODE: Exclude<PartitionCatalogFallbackMode, null> =
	'local_wal_archive_queue';

export class StoragePartitionBackupService {
	private readonly store: R09Batch4Database;
	private readonly adapter: StoragePartitionBackupAdapter;
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(store: R09Batch4Database) {
		this.store = store;
		this.adapter = new StoragePartitionBackupAdapter(store);
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private enforceRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, FEATURE_ID);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMIT_EXCEEDED',
				`Per-tenant rate limit exceeded for ${FEATURE_ID}`,
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	getCircuitState(tenantId: string): 'CLOSED' | 'OPEN' | 'HALF_OPEN' {
		return this.circuitBreaker.getState(tenantId);
	}

	create(
		ctx: StorageRequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<PartitionCatalogPayload>; replayed: boolean} {
		this.enforceRateLimit(ctx.tenantId);

		const cleanKey = idempotencyKey.trim();
		if (cleanKey.length === 0 || cleanKey.length > 128) {
			throw new DomainHttpError(
				400,
				'INVALID_IDEMPOTENCY_KEY',
				'Idempotency-Key must be between 1 and 128 characters',
			);
		}

		const parsed = CreatePartitionCatalogInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid partition catalog input',
				{issues: parsed.error.issues},
			);
		}

		const existing = this.adapter.findByIdempotencyKey(ctx.tenantId, cleanKey);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted partition catalog entry',
				);
			}
			return {record: existing, replayed: true};
		}

		const input = parsed.data;
		const tenantHashHex = canonicalSha256({
			tenantId: ctx.tenantId,
			tableName: input.tableName,
		});
		const shardIndex =
			parseInt(tenantHashHex.slice(0, 8), 16) % input.shardCount;
		const partitionName = `${input.tableName}_p${shardIndex}_${input.timeRangeBucket.replace('-', '_')}`;
		const backupManifestSha256 = canonicalSha256({
			partitionName,
			objectStoreBucket: input.objectStoreBucket,
			backupChecksumSha256: input.backupChecksumSha256,
			retentionDays: input.retentionDays,
			pitrEnabled: input.pitrEnabled,
		});

		let degraded = false;
		let fallbackMode: PartitionCatalogFallbackMode = null;

		const circuitState = this.circuitBreaker.getState(ctx.tenantId);
		if (circuitState === 'OPEN') {
			degraded = true;
			fallbackMode = FALLBACK_MODE;
		} else if (input.simulateObjectStoreOutage === true) {
			this.circuitBreaker.recordFailure(ctx.tenantId);
			degraded = true;
			fallbackMode = FALLBACK_MODE;
		} else {
			this.circuitBreaker.recordSuccess(ctx.tenantId);
		}

		const payload: PartitionCatalogPayload = {
			tableName: input.tableName,
			shardCount: input.shardCount,
			shardIndex,
			tenantHashHex,
			timeRangeBucket: input.timeRangeBucket,
			partitionName,
			retentionDays: input.retentionDays,
			backupChecksumSha256: input.backupChecksumSha256,
			backupManifestSha256,
			objectStoreBucket: input.objectStoreBucket,
			pitrEnabled: input.pitrEnabled,
			degraded,
			fallbackMode,
		};

		const id = `prt_${randomUUID()}`;
		const record = this.adapter.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey: cleanKey,
			status: 'ACTIVE',
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: FEATURE_ID,
			entityId: record.id,
			actorId: ctx.actorId,
			units: 1,
			unitType: 'storage_partitions',
			idempotencyKey: cleanKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F17_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'CREATED',
				partitionName: payload.partitionName,
				shardIndex: payload.shardIndex,
				backupManifestSha256: payload.backupManifestSha256,
				degraded: payload.degraded,
				fallbackMode: payload.fallbackMode,
				version: record.version,
			},
		});

		return {record, replayed: false};
	}

	getById(
		ctx: StorageRequestContext,
		id: string,
	): EntityRecord<PartitionCatalogPayload> {
		this.enforceRateLimit(ctx.tenantId);

		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Partition catalog entry ${id} not found`,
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
				`Partition catalog entry ${id} has been deleted`,
			);
		}
		return raw;
	}

	list(
		ctx: StorageRequestContext,
		limit = 50,
	): EntityRecord<PartitionCatalogPayload>[] {
		this.enforceRateLimit(ctx.tenantId);
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: StorageRequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<PartitionCatalogPayload> {
		this.enforceRateLimit(ctx.tenantId);

		const parsed = UpdatePartitionCatalogInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid partition catalog update input',
				{issues: parsed.error.issues},
			);
		}

		const existing = this.adapter.getRawById(id);
		if (!existing) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Partition catalog entry ${id} not found`,
			);
		}
		if (existing.tenantId !== ctx.tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant mutation is forbidden',
			);
		}
		if (existing.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				'Soft-deleted entities cannot be modified or resurrected',
			);
		}

		const input = parsed.data;
		const nextStatus = input.status ?? existing.status;
		const nextRetentionDays =
			input.retentionDays ?? existing.payload.retentionDays;
		const nextBackupManifestSha256 = canonicalSha256({
			partitionName: existing.payload.partitionName,
			objectStoreBucket: existing.payload.objectStoreBucket,
			backupChecksumSha256: existing.payload.backupChecksumSha256,
			retentionDays: nextRetentionDays,
			pitrEnabled: existing.payload.pitrEnabled,
		});

		const nextPayload: PartitionCatalogPayload = {
			...existing.payload,
			retentionDays: nextRetentionDays,
			backupManifestSha256: nextBackupManifestSha256,
		};

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: input.expectedVersion,
			status: nextStatus,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F17_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				status: updated.status,
				retentionDays: nextPayload.retentionDays,
				backupManifestSha256: nextPayload.backupManifestSha256,
				version: updated.version,
			},
		});

		return updated;
	}

	remove(
		ctx: StorageRequestContext,
		id: string,
	): EntityRecord<PartitionCatalogPayload> {
		this.enforceRateLimit(ctx.tenantId);

		const deleted = this.adapter.softDelete(ctx.tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F17_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {
				action: 'DELETED',
				partitionName: deleted.payload.partitionName,
				deletedAt: deleted.deletedAt,
				version: deleted.version,
			},
		});

		return deleted;
	}
}
