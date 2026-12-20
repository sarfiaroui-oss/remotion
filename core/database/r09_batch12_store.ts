import type {Database} from 'bun:sqlite';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
// Decoupled foundation payload slot; concrete Zod-inferred payload type lives on its isolated feature branch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type BeatMotionDriverPayload = any;
// Decoupled foundation payload slot; concrete Zod-inferred payload type lives on its isolated feature branch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type MogrtNextBridgePayload = any;
// Decoupled foundation payload slot; concrete Zod-inferred payload type lives on its isolated feature branch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type LocaleSafeAreaPayload = any;
// Decoupled foundation payload slot; concrete Zod-inferred payload type lives on its isolated feature branch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ChromiumPoolPayload = any;
// Decoupled foundation payload slot; concrete Zod-inferred payload type lives on its isolated feature branch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type C2paProvenancePayload = any;
import {
	canonicalSha256,
	DomainHttpError,
	stableSerialize,
	type EntityRecord,
} from './r09_batch1_store';
import {R09Batch11Database} from './r09_batch11_store';

export type Batch12TableName =
	| 'r09_f56_c2pa_provenance_manifests'
	| 'r09_f57_locale_safe_area_engines'
	| 'r09_f58_beat_stem_motion_drivers'
	| 'r09_f59_mogrt_next_bridges'
	| 'r09_f60_chromium_multiplexer_pools';

export class R09Batch12EntityRepository<TPayload> {
	private readonly db: Database;
	private readonly table: Batch12TableName;

	constructor(store: R09Batch12Database, table: Batch12TableName) {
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

	listActive(tenantId: string, limit = 50): EntityRecord<TPayload>[] {
		const clamped = Math.max(1, Math.min(200, limit));
		const rows = this.db
			.query(
				`SELECT id, tenant_id, idempotency_key, status, payload_json, audit_checksum, version, deleted_at, created_at, updated_at
				 FROM ${this.table}
				 WHERE tenant_id = ? AND deleted_at IS NULL
				 ORDER BY created_at DESC
				 LIMIT ?`,
			)
			.all(tenantId, clamped) as Array<{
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
			idempotencyKey: input.idempotencyKey,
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

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: TPayload;
	}): EntityRecord<TPayload> {
		const raw = this.getRawById(input.id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Entity ${input.id} not found`,
			);
		}
		if (raw.tenantId !== input.tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant mutation is forbidden',
			);
		}
		if (raw.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				'Soft-deleted entities cannot be modified or resurrected',
			);
		}
		const nextVersion = input.expectedVersion + 1;
		const now = new Date().toISOString();
		const payloadJson = stableSerialize(input.payload);
		const auditChecksum = canonicalSha256({
			id: raw.id,
			tenantId: raw.tenantId,
			idempotencyKey: raw.idempotencyKey,
			status: input.status,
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
				input.status,
				payloadJson,
				auditChecksum,
				nextVersion,
				now,
				input.id,
				input.tenantId,
				input.expectedVersion,
			);
		if (result.changes === 0) {
			throw new DomainHttpError(
				409,
				'VERSION_CONFLICT',
				`Optimistic lock conflict: expected version ${input.expectedVersion}`,
			);
		}
		return {
			id: raw.id,
			tenantId: raw.tenantId,
			idempotencyKey: raw.idempotencyKey,
			status: input.status,
			payload: input.payload,
			auditChecksum,
			version: nextVersion,
			deletedAt: null,
			createdAt: raw.createdAt,
			updatedAt: now,
		};
	}

	softDelete(tenantId: string, id: string): EntityRecord<TPayload> {
		const raw = this.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(404, 'NOT_FOUND', `Entity ${id} not found`);
		}
		if (raw.tenantId !== tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant deletion is forbidden',
			);
		}
		if (raw.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ALREADY_DELETED',
				`Entity ${id} has already been soft-deleted`,
			);
		}
		const now = new Date().toISOString();
		const nextVersion = raw.version + 1;
		this.db
			.query(
				`UPDATE ${this.table}
				 SET status = 'DELETED', deleted_at = ?, version = ?, updated_at = ?
				 WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
			)
			.run(now, nextVersion, now, id, tenantId);
		return {
			...raw,
			status: 'DELETED',
			deletedAt: now,
			version: nextVersion,
			updatedAt: now,
		};
	}
}

export class R09Batch12Database extends R09Batch11Database {
	public readonly f56Repo: R09Batch12EntityRepository<C2paProvenancePayload>;
	public readonly f57Repo: R09Batch12EntityRepository<LocaleSafeAreaPayload>;
	public readonly f58Repo: R09Batch12EntityRepository<BeatMotionDriverPayload>;
	public readonly f59Repo: R09Batch12EntityRepository<MogrtNextBridgePayload>;
	public readonly f60Repo: R09Batch12EntityRepository<ChromiumPoolPayload>;

	constructor(filename = ':memory:') {
		super(filename);
		const migrationPath = resolve(
			import.meta.dir,
			'migrations/20261219120000_r09_batch12_f56_f60.sql',
		);
		const sql = readFileSync(migrationPath, 'utf8');
		this.db.exec(sql);

		this.f56Repo = new R09Batch12EntityRepository<C2paProvenancePayload>(
			this,
			'r09_f56_c2pa_provenance_manifests',
		);
		this.f57Repo = new R09Batch12EntityRepository<LocaleSafeAreaPayload>(
			this,
			'r09_f57_locale_safe_area_engines',
		);
		this.f58Repo = new R09Batch12EntityRepository<BeatMotionDriverPayload>(
			this,
			'r09_f58_beat_stem_motion_drivers',
		);
		this.f59Repo = new R09Batch12EntityRepository<MogrtNextBridgePayload>(
			this,
			'r09_f59_mogrt_next_bridges',
		);
		this.f60Repo = new R09Batch12EntityRepository<ChromiumPoolPayload>(
			this,
			'r09_f60_chromium_multiplexer_pools',
		);
	}
}
