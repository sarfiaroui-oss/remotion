import type {Database} from 'bun:sqlite';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	R09Batch1Database,
	stableSerialize,
} from './r09_batch1_store';

export type Batch2TableName =
	| 'remotion_core_f06_state_f06'
	| 'remotion_core_f07_state_f07'
	| 'remotion_core_f08_state_f08'
	| 'remotion_reliability_incidents_f09'
	| 'remotion_ai_routing_traces_f10';

export type OutboxEntry = {
	outboxId: string;
	tenantId: string;
	entityId: string;
	eventType: string;
	payload: unknown;
	status: 'PENDING' | 'DISPATCHED';
	attempts: number;
	createdAt: string;
	dispatchedAt: string | null;
};

export class R09Batch2Database extends R09Batch1Database {
	constructor(filename = ':memory:') {
		super(filename);
		const migrationPath = resolve(
			import.meta.dir,
			'migrations/20261219010000_r09_batch2_f06_f10.sql',
		);
		const sql = readFileSync(migrationPath, 'utf8');
		this.db.exec(sql);
		this.db
			.transaction(() => {
				const columns = this.db
					.query<{name: string}, []>(
						'PRAGMA table_info(remotion_transactional_outbox)',
					)
					.all();
				if (!columns.some((c) => c.name === 'feature_id'))
					this.db.exec(
						'ALTER TABLE remotion_transactional_outbox ADD COLUMN feature_id TEXT',
					);
			})
			.immediate();
	}

	enqueueOutbox(input: {
		featureId?: string;
		tenantId: string;
		entityId: string;
		eventType: string;
		payload: unknown;
	}): OutboxEntry {
		const outboxId = `obx_${randomUUID()}`;
		const createdAt = new Date().toISOString();
		const payloadJson = stableSerialize(input.payload);
		this.db
			.query(
				`INSERT INTO remotion_transactional_outbox
				 (outbox_id, tenant_id, feature_id, entity_id, event_type, payload_json, status, attempts, created_at, dispatched_at)
				 VALUES (?, ?, ?, ?, ?, ?, 'PENDING', 0, ?, NULL)`,
			)
			.run(
				outboxId,
				input.tenantId,
				input.featureId ?? null,
				input.entityId,
				input.eventType,
				payloadJson,
				createdAt,
			);
		return {
			outboxId,
			tenantId: input.tenantId,
			entityId: input.entityId,
			eventType: input.eventType,
			payload: input.payload,
			status: 'PENDING',
			attempts: 0,
			createdAt,
			dispatchedAt: null,
		};
	}

	replayPendingOutbox(tenantId: string, limit = 50): OutboxEntry[] {
		return this.db
			.transaction(() => {
				const rows = this.db
					.query(
						`SELECT outbox_id, tenant_id, entity_id, event_type, payload_json, status, attempts, created_at, dispatched_at
				 FROM remotion_transactional_outbox
				 WHERE tenant_id = ? AND status = 'PENDING'
				 ORDER BY created_at ASC
				 LIMIT ?`,
					)
					.all(tenantId, Math.max(1, Math.min(200, limit))) as Array<{
					outbox_id: string;
					tenant_id: string;
					entity_id: string;
					event_type: string;
					payload_json: string;
					status: string;
					attempts: number;
					created_at: string;
					dispatched_at: string | null;
				}>;

				const now = new Date().toISOString();
				const dispatched: OutboxEntry[] = [];
				for (const r of rows) {
					const nextAttempts = r.attempts + 1;
					this.db
						.query(
							`UPDATE remotion_transactional_outbox
					 SET status = 'DISPATCHED', attempts = ?, dispatched_at = ?
					 WHERE outbox_id = ? AND tenant_id = ?`,
						)
						.run(nextAttempts, now, r.outbox_id, tenantId);
					dispatched.push({
						outboxId: r.outbox_id,
						tenantId: r.tenant_id,
						entityId: r.entity_id,
						eventType: r.event_type,
						payload: JSON.parse(r.payload_json),
						status: 'DISPATCHED',
						attempts: nextAttempts,
						createdAt: r.created_at,
						dispatchedAt: now,
					});
				}
				return dispatched;
			})
			.immediate();
	}
}

export class R09Batch2EntityRepository<TPayload> {
	private readonly db: Database;
	private readonly table: Batch2TableName;

	constructor(store: R09Batch2Database, table: Batch2TableName) {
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
