import type {Database} from 'bun:sqlite';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
// Decoupled foundation payload slot; concrete Zod-inferred payload type lives on its isolated feature branch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type WcagCaptionsPayload = any;
// Decoupled foundation payload slot; concrete Zod-inferred payload type lives on its isolated feature branch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ClipFactoryPayload = any;
// Decoupled foundation payload slot; concrete Zod-inferred payload type lives on its isolated feature branch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type FrameReviewPortalPayload = any;
// Decoupled foundation payload slot; concrete Zod-inferred payload type lives on its isolated feature branch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type FigmaLottieTsxPayload = any;
// Decoupled foundation payload slot; concrete Zod-inferred payload type lives on its isolated feature branch
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type EnclaveRenderPayload = any;
import {
	canonicalSha256,
	DomainHttpError,
	stableSerialize,
	type EntityRecord,
} from './r09_batch1_store';
import {R09Batch13Database} from './r09_batch13_store';

export type Batch14TableName =
	| 'r09_f66_figma_lottie_tsx'
	| 'r09_f67_zero_pii_enclave'
	| 'r09_f68_wcag_captions_ad'
	| 'r09_f69_frame_review_portal'
	| 'r09_f70_podcast_clip_factory';

export class R09Batch14EntityRepository<TPayload> {
	private readonly db: Database;
	private readonly table: Batch14TableName;

	constructor(store: R09Batch14Database, table: Batch14TableName) {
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

export class R09Batch14Database extends R09Batch13Database {
	public readonly f66FigmaLottieRepo: R09Batch14EntityRepository<FigmaLottieTsxPayload>;
	public readonly f67EnclaveRenderRepo: R09Batch14EntityRepository<EnclaveRenderPayload>;
	public readonly f68WcagCaptionsRepo: R09Batch14EntityRepository<WcagCaptionsPayload>;
	public readonly f69FrameReviewRepo: R09Batch14EntityRepository<FrameReviewPortalPayload>;
	public readonly f70ClipFactoryRepo: R09Batch14EntityRepository<ClipFactoryPayload>;

	constructor(dbPath = ':memory:') {
		super(dbPath);
		const migrationPath = resolve(
			import.meta.dir,
			'./migrations/20261219140000_r09_batch14_f66_f70.sql',
		);
		const sql = readFileSync(migrationPath, 'utf8');
		this.db.exec(sql);

		this.f66FigmaLottieRepo =
			new R09Batch14EntityRepository<FigmaLottieTsxPayload>(
				this,
				'r09_f66_figma_lottie_tsx',
			);
		this.f67EnclaveRenderRepo =
			new R09Batch14EntityRepository<EnclaveRenderPayload>(
				this,
				'r09_f67_zero_pii_enclave',
			);
		this.f68WcagCaptionsRepo =
			new R09Batch14EntityRepository<WcagCaptionsPayload>(
				this,
				'r09_f68_wcag_captions_ad',
			);
		this.f69FrameReviewRepo =
			new R09Batch14EntityRepository<FrameReviewPortalPayload>(
				this,
				'r09_f69_frame_review_portal',
			);
		this.f70ClipFactoryRepo =
			new R09Batch14EntityRepository<ClipFactoryPayload>(
				this,
				'r09_f70_podcast_clip_factory',
			);
	}
}
