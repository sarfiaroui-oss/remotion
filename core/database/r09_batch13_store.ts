import type {Database} from 'bun:sqlite';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
// Decoupled foundation payload slot; concrete Zod-inferred payload type lives on its isolated feature branch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AbCreativeMatrixPayload = any;
// Decoupled foundation payload slot; concrete Zod-inferred payload type lives on its isolated feature branch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Hdr10ProresPipePayload = any;
// Decoupled foundation payload slot; concrete Zod-inferred payload type lives on its isolated feature branch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type PromptTsxCompilerPayload = any;
// Decoupled foundation payload slot; concrete Zod-inferred payload type lives on its isolated feature branch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SpotCostSchedulerPayload = any;
// Decoupled foundation payload slot; concrete Zod-inferred payload type lives on its isolated feature branch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Turntable3dPayload = any;
import {
	canonicalSha256,
	DomainHttpError,
	stableSerialize,
	TenantCircuitBreaker,
	type EntityRecord,
} from './r09_batch1_store';
import {R09Batch12Database} from './r09_batch12_store';

export type Batch13TableName =
	| 'r09_f61_turntable_3d'
	| 'r09_f62_prompt_tsx_compiler'
	| 'r09_f63_spot_cost_scheduler'
	| 'r09_f64_ab_creative_matrix'
	| 'r09_f65_hdr10_prores_pipe';

export class R09Batch13EntityRepository<TPayload> {
	private readonly db: Database;
	private readonly table: Batch13TableName;

	constructor(store: R09Batch13Database, table: Batch13TableName) {
		this.db = store.db;
		this.table = table;
	}

	private mapRow(row: {
		id: string;
		tenant_id: string;
		idempotency_key: string;
		status: string;
		payload_json: string;
		audit_checksum: string;
		version: number;
		deleted_at: string | null;
		created_at: string;
		updated_at: string;
	}): EntityRecord<TPayload> {
		return {
			id: row.id,
			tenantId: row.tenant_id,
			idempotencyKey: row.idempotency_key,
			status: row.status,
			payload: JSON.parse(row.payload_json) as TPayload,
			auditChecksum: row.audit_checksum,
			version: row.version,
			deletedAt: row.deleted_at,
			createdAt: row.created_at,
			updatedAt: row.updated_at,
		};
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<TPayload> | null {
		const row = this.db
			.query(
				`SELECT id, tenant_id, idempotency_key, status, payload_json, audit_checksum, version, deleted_at, created_at, updated_at
				 FROM ${this.table}
				 WHERE tenant_id = ? AND idempotency_key = ?`,
			)
			.get(tenantId, idempotencyKey) as {
			id: string;
			tenant_id: string;
			idempotency_key: string;
			status: string;
			payload_json: string;
			audit_checksum: string;
			version: number;
			deleted_at: string | null;
			created_at: string;
			updated_at: string;
		} | null;
		return row ? this.mapRow(row) : null;
	}

	getActiveById(tenantId: string, id: string): EntityRecord<TPayload> | null {
		const row = this.db
			.query(
				`SELECT id, tenant_id, idempotency_key, status, payload_json, audit_checksum, version, deleted_at, created_at, updated_at
				 FROM ${this.table}
				 WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
			)
			.get(id, tenantId) as {
			id: string;
			tenant_id: string;
			idempotency_key: string;
			status: string;
			payload_json: string;
			audit_checksum: string;
			version: number;
			deleted_at: string | null;
			created_at: string;
			updated_at: string;
		} | null;
		return row ? this.mapRow(row) : null;
	}

	getRawById(id: string): EntityRecord<TPayload> | null {
		const row = this.db
			.query(
				`SELECT id, tenant_id, idempotency_key, status, payload_json, audit_checksum, version, deleted_at, created_at, updated_at
				 FROM ${this.table}
				 WHERE id = ?`,
			)
			.get(id) as {
			id: string;
			tenant_id: string;
			idempotency_key: string;
			status: string;
			payload_json: string;
			audit_checksum: string;
			version: number;
			deleted_at: string | null;
			created_at: string;
			updated_at: string;
		} | null;
		return row ? this.mapRow(row) : null;
	}

	listActive(tenantId: string, limit = 100): EntityRecord<TPayload>[] {
		const rows = this.db
			.query(
				`SELECT id, tenant_id, idempotency_key, status, payload_json, audit_checksum, version, deleted_at, created_at, updated_at
				 FROM ${this.table}
				 WHERE tenant_id = ? AND deleted_at IS NULL
				 ORDER BY updated_at DESC
				 LIMIT ?`,
			)
			.all(tenantId, limit) as Array<{
			id: string;
			tenant_id: string;
			idempotency_key: string;
			status: string;
			payload_json: string;
			audit_checksum: string;
			version: number;
			deleted_at: string | null;
			created_at: string;
			updated_at: string;
		}>;
		return rows.map((r) => this.mapRow(r));
	}

	insert(params: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: TPayload;
	}): EntityRecord<TPayload> {
		const now = new Date().toISOString();
		const payloadJson = stableSerialize(params.payload);
		const auditChecksum = canonicalSha256({
			id: params.id,
			tenantId: params.tenantId,
			status: params.status,
			payloadJson,
			version: 1,
		});

		this.db
			.query(
				`INSERT INTO ${this.table}
				 (id, tenant_id, idempotency_key, status, payload_json, audit_checksum, version, deleted_at, created_at, updated_at)
				 VALUES (?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)`,
			)
			.run(
				params.id,
				params.tenantId,
				params.idempotencyKey,
				params.status,
				payloadJson,
				auditChecksum,
				now,
				now,
			);

		return {
			id: params.id,
			tenantId: params.tenantId,
			idempotencyKey: params.idempotencyKey,
			status: params.status,
			payload: params.payload,
			auditChecksum,
			version: 1,
			deletedAt: null,
			createdAt: now,
			updatedAt: now,
		};
	}

	updateWithVersion(params: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: TPayload;
	}): EntityRecord<TPayload> {
		const existing = this.getRawById(params.id);
		if (!existing || existing.tenantId !== params.tenantId) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Resource ${params.id} not found`,
			);
		}
		if (existing.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'RESOURCE_DELETED',
				`Resource ${params.id} was soft-deleted and cannot be mutated`,
			);
		}
		if (existing.version !== params.expectedVersion) {
			throw new DomainHttpError(
				409,
				'OPTIMISTIC_LOCK_CONFLICT',
				`Version conflict: expected ${params.expectedVersion}, actual ${existing.version}`,
			);
		}

		const nextVersion = existing.version + 1;
		const now = new Date().toISOString();
		const payloadJson = stableSerialize(params.payload);
		const auditChecksum = canonicalSha256({
			id: params.id,
			tenantId: params.tenantId,
			status: params.status,
			payloadJson,
			version: nextVersion,
		});

		const result = this.db
			.query(
				`UPDATE ${this.table}
				 SET status = ?, payload_json = ?, audit_checksum = ?, version = ?, updated_at = ?
				 WHERE id = ? AND tenant_id = ? AND version = ? AND deleted_at IS NULL`,
			)
			.run(
				params.status,
				payloadJson,
				auditChecksum,
				nextVersion,
				now,
				params.id,
				params.tenantId,
				params.expectedVersion,
			);

		if (result.changes === 0) {
			throw new DomainHttpError(
				409,
				'OPTIMISTIC_LOCK_CONFLICT',
				'Concurrent update detected',
			);
		}

		return {
			id: existing.id,
			tenantId: existing.tenantId,
			idempotencyKey: existing.idempotencyKey,
			status: params.status,
			payload: params.payload,
			auditChecksum,
			version: nextVersion,
			deletedAt: null,
			createdAt: existing.createdAt,
			updatedAt: now,
		};
	}

	updateWithOptimisticLock(params: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: TPayload;
	}): EntityRecord<TPayload> {
		return this.updateWithVersion(params);
	}

	softDelete(tenantId: string, id: string): EntityRecord<TPayload> {
		const existing = this.getRawById(id);
		if (!existing || existing.tenantId !== tenantId) {
			throw new DomainHttpError(404, 'NOT_FOUND', `Resource ${id} not found`);
		}
		if (existing.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'RESOURCE_DELETED',
				`Resource ${id} is already soft-deleted`,
			);
		}

		const now = new Date().toISOString();
		const nextVersion = existing.version + 1;
		this.db
			.query(
				`UPDATE ${this.table}
				 SET status = 'SOFT_DELETED', deleted_at = ?, version = ?, updated_at = ?
				 WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
			)
			.run(now, nextVersion, now, id, tenantId);

		return {
			...existing,
			status: 'SOFT_DELETED',
			deletedAt: now,
			version: nextVersion,
			updatedAt: now,
		};
	}
}

export class R09Batch13Database extends R09Batch12Database {
	public readonly f61Turntable3dRepo: R09Batch13EntityRepository<Turntable3dPayload>;
	public readonly f62PromptTsxRepo: R09Batch13EntityRepository<PromptTsxCompilerPayload>;
	public readonly f63SpotSchedulerRepo: R09Batch13EntityRepository<SpotCostSchedulerPayload>;
	public readonly f64AbMatrixRepo: R09Batch13EntityRepository<AbCreativeMatrixPayload>;
	public readonly f65Hdr10ProresRepo: R09Batch13EntityRepository<Hdr10ProresPipePayload>;

	constructor(dbPath = ':memory:') {
		super(dbPath);
		const migrationPath = resolve(
			import.meta.dir,
			'./migrations/20261219130000_r09_batch13_f61_f65.sql',
		);
		const sql = readFileSync(migrationPath, 'utf8');
		this.db.exec(sql);

		this.f61Turntable3dRepo =
			new R09Batch13EntityRepository<Turntable3dPayload>(
				this,
				'r09_f61_turntable_3d',
			);
		this.f62PromptTsxRepo =
			new R09Batch13EntityRepository<PromptTsxCompilerPayload>(
				this,
				'r09_f62_prompt_tsx_compiler',
			);
		this.f63SpotSchedulerRepo =
			new R09Batch13EntityRepository<SpotCostSchedulerPayload>(
				this,
				'r09_f63_spot_cost_scheduler',
			);
		this.f64AbMatrixRepo =
			new R09Batch13EntityRepository<AbCreativeMatrixPayload>(
				this,
				'r09_f64_ab_creative_matrix',
			);
		this.f65Hdr10ProresRepo =
			new R09Batch13EntityRepository<Hdr10ProresPipePayload>(
				this,
				'r09_f65_hdr10_prores_pipe',
			);
	}

	private readonly batch13Breaker = new TenantCircuitBreaker(5, 30_000);

	assertTenantRateLimit(tenantId: string, scope: string): void {
		const res = this.consumeRateLimit(tenantId, scope, 40, 2);
		if (!res.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Per-tenant adaptive token-bucket rate limit exceeded',
				{retryAfterMs: res.retryAfterMs},
			);
		}
	}

	assertTenantCircuitClosed(tenantId: string, featureKey: string): void {
		if (this.batch13Breaker.getState(`${tenantId}:${featureKey}`) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_BREAKER_OPEN',
				`Circuit breaker open for ${featureKey}`,
			);
		}
	}

	recordTenantCircuitSuccess(tenantId: string, featureKey: string): void {
		this.batch13Breaker.recordSuccess(`${tenantId}:${featureKey}`);
	}

	recordTenantCircuitFailure(tenantId: string, featureKey: string): void {
		this.batch13Breaker.recordFailure(`${tenantId}:${featureKey}`);
	}

	recordUsageLedger(params: {
		tenantId: string;
		featureId: string;
		resourceId?: string;
		entityId?: string;
		actorId: string;
		units: number;
		unitType: string;
		costCents?: number;
		idempotencyKey?: string;
	}): void {
		const eid = params.entityId ?? params.resourceId ?? 'unknown';
		this.recordUsage({
			tenantId: params.tenantId,
			featureId: params.featureId,
			entityId: eid,
			actorId: params.actorId,
			units: params.units,
			unitType: params.unitType,
			idempotencyKey:
				params.idempotencyKey ?? `${params.featureId}:${eid}:${Date.now()}`,
		});
	}

	enqueueOutboxEvent(params: {
		tenantId: string;
		eventType: string;
		subject?: string;
		entityId?: string;
		actorId?: string;
		source?: string;
		data?: Record<string, unknown>;
		payload?: Record<string, unknown>;
	}): void {
		this.appendAuditEvent({
			eventType: params.eventType,
			source: params.source ?? 'r09.batch13.outbox',
			tenantId: params.tenantId,
			actorId: params.actorId ?? 'system:outbox',
			entityId: params.entityId ?? params.subject ?? 'unknown',
			data: params.data ?? params.payload ?? {},
		});
	}
}
