import type {Database} from 'bun:sqlite';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
// Decoupled foundation payload slot; concrete Zod-inferred payload type lives on its isolated feature branch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type EcommerceFeedPayload = any;
// Decoupled foundation payload slot; concrete Zod-inferred payload type lives on its isolated feature branch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type FrameMeteringPayload = any;
// Decoupled foundation payload slot; concrete Zod-inferred payload type lives on its isolated feature branch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AssetPrefetchPayload = any;
// Decoupled foundation payload slot; concrete Zod-inferred payload type lives on its isolated feature branch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type OpticalFlowPayload = any;
// Decoupled foundation payload slot; concrete Zod-inferred payload type lives on its isolated feature branch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type TsxAstGuardPayload = any;
import {
	canonicalSha256,
	DomainHttpError,
	stableSerialize,
	type EntityRecord,
} from './r09_batch1_store';
import {R09Batch14Database} from './r09_batch14_store';

export type Batch15TableName =
	| 'r09_f71_asset_prefetch_proxy'
	| 'r09_f72_ecommerce_feed_ads'
	| 'r09_f73_optical_flow_blur'
	| 'r09_f74_tsx_ast_guard'
	| 'r09_f75_per_frame_metering';

type EntityRow = {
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
};

export class R09Batch15EntityRepository<TPayload> {
	private readonly db: Database;
	private readonly table: Batch15TableName;

	constructor(store: R09Batch15Database, table: Batch15TableName) {
		this.db = store.db;
		this.table = table;
	}

	private mapRow(row: EntityRow): EntityRecord<TPayload> {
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
			.get(tenantId, idempotencyKey) as EntityRow | null;
		return row ? this.mapRow(row) : null;
	}

	getActiveById(tenantId: string, id: string): EntityRecord<TPayload> | null {
		const row = this.db
			.query(
				`SELECT id, tenant_id, idempotency_key, status, payload_json, audit_checksum, version, deleted_at, created_at, updated_at
				 FROM ${this.table}
				 WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
			)
			.get(id, tenantId) as EntityRow | null;
		return row ? this.mapRow(row) : null;
	}

	getRawById(tenantId: string, id: string): EntityRecord<TPayload> | null {
		return this.getIncludingDeletedById(tenantId, id);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: TPayload;
	}): EntityRecord<TPayload> {
		return this.updateWithVersion(input);
	}

	getIncludingDeletedById(
		tenantId: string,
		id: string,
	): EntityRecord<TPayload> | null {
		const row = this.db
			.query(
				`SELECT id, tenant_id, idempotency_key, status, payload_json, audit_checksum, version, deleted_at, created_at, updated_at
				 FROM ${this.table}
				 WHERE id = ? AND tenant_id = ?`,
			)
			.get(id, tenantId) as EntityRow | null;
		return row ? this.mapRow(row) : null;
	}

	listActive(tenantId: string, limit = 50): EntityRecord<TPayload>[] {
		const clamped = Math.max(1, Math.min(200, limit));
		const rows = this.db
			.query(
				`SELECT id, tenant_id, idempotency_key, status, payload_json, audit_checksum, version, deleted_at, created_at, updated_at
				 FROM ${this.table}
				 WHERE tenant_id = ? AND deleted_at IS NULL
				 ORDER BY updated_at DESC
				 LIMIT ?`,
			)
			.all(tenantId, clamped) as EntityRow[];
		return rows.map((row) => this.mapRow(row));
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: TPayload;
	}): EntityRecord<TPayload> {
		const now = new Date().toISOString();
		const payloadJson = stableSerialize(input.payload);
		const auditChecksum = canonicalSha256({
			id: input.id,
			tenantId: input.tenantId,
			status: input.status,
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
				input.id,
				input.tenantId,
				input.idempotencyKey,
				input.status,
				payloadJson,
				auditChecksum,
				now,
				now,
			);
		return {
			id: input.id,
			tenantId: input.tenantId,
			idempotencyKey: input.idempotencyKey,
			status: input.status,
			payload: input.payload,
			auditChecksum,
			version: 1,
			deletedAt: null,
			createdAt: now,
			updatedAt: now,
		};
	}

	updateWithVersion(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: TPayload;
	}): EntityRecord<TPayload> {
		const existing = this.getIncludingDeletedById(input.tenantId, input.id);
		if (!existing) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Record ${input.id} not found`,
			);
		}
		if (existing.deletedAt) {
			throw new DomainHttpError(
				410,
				'RESOURCE_DELETED',
				`Record ${input.id} has been deleted`,
			);
		}
		if (existing.version !== input.expectedVersion) {
			throw new DomainHttpError(
				409,
				'VERSION_CONFLICT',
				`Expected version ${input.expectedVersion}, actual ${existing.version}`,
			);
		}
		const nextVersion = existing.version + 1;
		const now = new Date().toISOString();
		const payloadJson = stableSerialize(input.payload);
		const auditChecksum = canonicalSha256({
			id: input.id,
			tenantId: input.tenantId,
			status: input.status,
			payloadJson,
			version: nextVersion,
		});
		const res = this.db
			.query(
				`UPDATE ${this.table}
				 SET status = ?, payload_json = ?, audit_checksum = ?, version = ?, updated_at = ?
				 WHERE id = ? AND tenant_id = ? AND version = ? AND deleted_at IS NULL`,
			)
			.run(
				input.status,
				payloadJson,
				auditChecksum,
				nextVersion,
				now,
				input.id,
				input.tenantId,
				input.expectedVersion,
			);
		if (res.changes !== 1) {
			throw new DomainHttpError(
				409,
				'VERSION_CONFLICT',
				`Concurrent update detected on ${input.id}`,
			);
		}
		return {
			...existing,
			status: input.status,
			payload: input.payload,
			auditChecksum,
			version: nextVersion,
			updatedAt: now,
		};
	}

	softDelete(tenantId: string, id: string): EntityRecord<TPayload> {
		const existing = this.getIncludingDeletedById(tenantId, id);
		if (!existing) {
			throw new DomainHttpError(404, 'NOT_FOUND', `Record ${id} not found`);
		}
		if (existing.deletedAt) {
			throw new DomainHttpError(
				410,
				'ALREADY_DELETED',
				`Record ${id} already deleted`,
			);
		}
		const now = new Date().toISOString();
		const nextVersion = existing.version + 1;
		this.db
			.query(
				`UPDATE ${this.table}
				 SET deleted_at = ?, status = 'DELETED', version = ?, updated_at = ?
				 WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
			)
			.run(now, nextVersion, now, id, tenantId);
		return {
			...existing,
			status: 'DELETED',
			version: nextVersion,
			deletedAt: now,
			updatedAt: now,
		};
	}
}

export class R09Batch15Database extends R09Batch14Database {
	readonly f71PrefetchRepo: R09Batch15EntityRepository<AssetPrefetchPayload>;
	readonly f72EcommerceRepo: R09Batch15EntityRepository<EcommerceFeedPayload>;
	readonly f73OpticalFlowRepo: R09Batch15EntityRepository<OpticalFlowPayload>;
	readonly f74TsxGuardRepo: R09Batch15EntityRepository<TsxAstGuardPayload>;
	readonly f75MeteringRepo: R09Batch15EntityRepository<FrameMeteringPayload>;

	constructor(filename = ':memory:') {
		super(filename);
		const migrationPath = resolve(
			import.meta.dir,
			'migrations/20261219150000_r09_batch15_f71_f75.sql',
		);
		const sql = readFileSync(migrationPath, 'utf8');
		this.db.exec(sql);
		this.f71PrefetchRepo = new R09Batch15EntityRepository(
			this,
			'r09_f71_asset_prefetch_proxy',
		);
		this.f72EcommerceRepo = new R09Batch15EntityRepository(
			this,
			'r09_f72_ecommerce_feed_ads',
		);
		this.f73OpticalFlowRepo = new R09Batch15EntityRepository(
			this,
			'r09_f73_optical_flow_blur',
		);
		this.f74TsxGuardRepo = new R09Batch15EntityRepository(
			this,
			'r09_f74_tsx_ast_guard',
		);
		this.f75MeteringRepo = new R09Batch15EntityRepository(
			this,
			'r09_f75_per_frame_metering',
		);
	}
}
