import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {
	canonicalSha256,
	hmacSha256Sign,
	stableSerialize,
} from './r09_batch1_store';
import {R09Batch16Database} from './r09_batch16_store';

export type ExecutionRunRecord = {
	id: string;
	tenantId: string;
	featureId: string;
	entityId: string;
	actorId: string;
	action: string;
	status: string;
	inputHash: string;
	output: Record<string, unknown>;
	durationMs: number;
	signatureHex: string;
	deletedAt: string | null;
	createdAt: string;
};

export type CompiledArtifactRecord = {
	id: string;
	runId: string;
	tenantId: string;
	featureId: string;
	entityId: string;
	artifactKind: string;
	mimeType: string;
	filename: string;
	contentText: string;
	sha256Hex: string;
	signatureHex: string;
	deletedAt: string | null;
	createdAt: string;
};

export type StreamEventRecord = {
	seqId: number;
	eventId: string;
	tenantId: string;
	featureId: string;
	entityId: string;
	eventType: string;
	source: string;
	data: Record<string, unknown>;
	createdAt: string;
};

export class R09UnifiedDatabase extends R09Batch16Database {
	constructor(filename = ':memory:') {
		super(filename);
		const migrationPath = resolve(
			import.meta.dir,
			'migrations/20261219110000_r09_normalized_child_tables_and_runs.sql',
		);
		const sql = readFileSync(migrationPath, 'utf8');
		this.db.exec(sql);
	}

	recordExecutionRun(
		input: {
			tenantId: string;
			featureId: string;
			entityId: string;
			actorId: string;
			action: string;
			status: string;
			inputPayload: unknown;
			output: Record<string, unknown>;
			durationMs: number;
		},
		signingSecret: string,
	): ExecutionRunRecord {
		const id = `run_${randomUUID()}`;
		const now = new Date().toISOString();
		const inputHash = canonicalSha256(input.inputPayload);
		const outputJson = stableSerialize(input.output);
		const digest = canonicalSha256({
			id,
			tenantId: input.tenantId,
			featureId: input.featureId,
			entityId: input.entityId,
			action: input.action,
			status: input.status,
			inputHash,
			outputJson,
		});
		const signatureHex = hmacSha256Sign(digest, signingSecret);

		this.db
			.query(
				`INSERT INTO remotion_execution_runs
				 (id, tenant_id, feature_id, entity_id, actor_id, action, status, input_hash, output_json, duration_ms, signature_hex, deleted_at, created_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
			)
			.run(
				id,
				input.tenantId,
				input.featureId,
				input.entityId,
				input.actorId,
				input.action,
				input.status,
				inputHash,
				outputJson,
				input.durationMs,
				signatureHex,
				now,
			);

		return {
			id,
			tenantId: input.tenantId,
			featureId: input.featureId,
			entityId: input.entityId,
			actorId: input.actorId,
			action: input.action,
			status: input.status,
			inputHash,
			output: input.output,
			durationMs: input.durationMs,
			signatureHex,
			deletedAt: null,
			createdAt: now,
		};
	}

	recordCompiledArtifact(
		input: {
			runId: string;
			tenantId: string;
			featureId: string;
			entityId: string;
			artifactKind: string;
			mimeType: string;
			filename: string;
			contentText: string;
		},
		signingSecret: string,
	): CompiledArtifactRecord {
		const id = `art_${randomUUID()}`;
		const now = new Date().toISOString();
		const sha256Hex = canonicalSha256({
			tenantId: input.tenantId,
			featureId: input.featureId,
			entityId: input.entityId,
			filename: input.filename,
			contentText: input.contentText,
		});
		const signatureHex = hmacSha256Sign(sha256Hex, signingSecret);

		this.db
			.query(
				`INSERT INTO remotion_compiled_artifacts
				 (id, run_id, tenant_id, feature_id, entity_id, artifact_kind, mime_type, filename, content_text, sha256_hex, signature_hex, deleted_at, created_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
			)
			.run(
				id,
				input.runId,
				input.tenantId,
				input.featureId,
				input.entityId,
				input.artifactKind,
				input.mimeType,
				input.filename,
				input.contentText,
				sha256Hex,
				signatureHex,
				now,
			);

		return {
			id,
			runId: input.runId,
			tenantId: input.tenantId,
			featureId: input.featureId,
			entityId: input.entityId,
			artifactKind: input.artifactKind,
			mimeType: input.mimeType,
			filename: input.filename,
			contentText: input.contentText,
			sha256Hex,
			signatureHex,
			deletedAt: null,
			createdAt: now,
		};
	}

	listActiveRuns(
		tenantId: string,
		featureId: string,
		entityId: string,
		limit = 50,
	): ExecutionRunRecord[] {
		const clamped = Math.max(1, Math.min(200, limit));
		const rows = this.db
			.query(
				`SELECT id, tenant_id, feature_id, entity_id, actor_id, action, status, input_hash, output_json, duration_ms, signature_hex, deleted_at, created_at
				 FROM remotion_execution_runs
				 WHERE tenant_id = ? AND feature_id = ? AND entity_id = ? AND deleted_at IS NULL
				 ORDER BY created_at DESC
				 LIMIT ?`,
			)
			.all(tenantId, featureId, entityId, clamped) as Array<{
			id: string;
			tenant_id: string;
			feature_id: string;
			entity_id: string;
			actor_id: string;
			action: string;
			status: string;
			input_hash: string;
			output_json: string;
			duration_ms: number;
			signature_hex: string;
			deleted_at: string | null;
			created_at: string;
		}>;

		return rows.map((r) => ({
			id: r.id,
			tenantId: r.tenant_id,
			featureId: r.feature_id,
			entityId: r.entity_id,
			actorId: r.actor_id,
			action: r.action,
			status: r.status,
			inputHash: r.input_hash,
			output: JSON.parse(r.output_json) as Record<string, unknown>,
			durationMs: r.duration_ms,
			signatureHex: r.signature_hex,
			deletedAt: r.deleted_at,
			createdAt: r.created_at,
		}));
	}

	listActiveArtifacts(
		tenantId: string,
		featureId: string,
		entityId: string,
		limit = 50,
	): CompiledArtifactRecord[] {
		const clamped = Math.max(1, Math.min(200, limit));
		const rows = this.db
			.query(
				`SELECT id, run_id, tenant_id, feature_id, entity_id, artifact_kind, mime_type, filename, content_text, sha256_hex, signature_hex, deleted_at, created_at
				 FROM remotion_compiled_artifacts
				 WHERE tenant_id = ? AND feature_id = ? AND entity_id = ? AND deleted_at IS NULL
				 ORDER BY created_at DESC
				 LIMIT ?`,
			)
			.all(tenantId, featureId, entityId, clamped) as Array<{
			id: string;
			run_id: string;
			tenant_id: string;
			feature_id: string;
			entity_id: string;
			artifact_kind: string;
			mime_type: string;
			filename: string;
			content_text: string;
			sha256_hex: string;
			signature_hex: string;
			deleted_at: string | null;
			created_at: string;
		}>;

		return rows.map((r) => ({
			id: r.id,
			runId: r.run_id,
			tenantId: r.tenant_id,
			featureId: r.feature_id,
			entityId: r.entity_id,
			artifactKind: r.artifact_kind,
			mimeType: r.mime_type,
			filename: r.filename,
			contentText: r.content_text,
			sha256Hex: r.sha256_hex,
			signatureHex: r.signature_hex,
			deletedAt: r.deleted_at,
			createdAt: r.created_at,
		}));
	}

	publishStreamEvent(input: {
		tenantId: string;
		featureId: string;
		entityId: string;
		eventType: string;
		source: string;
		data: Record<string, unknown>;
	}): StreamEventRecord {
		const eventId = `ce_${randomUUID()}`;
		const now = new Date().toISOString();
		const dataJson = stableSerialize(input.data);
		const result = this.db
			.query(
				`INSERT INTO remotion_stream_events
				 (event_id, tenant_id, feature_id, entity_id, event_type, source, data_json, created_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.run(
				eventId,
				input.tenantId,
				input.featureId,
				input.entityId,
				input.eventType,
				input.source,
				dataJson,
				now,
			);
		return {
			seqId: Number(result.lastInsertRowid),
			eventId,
			tenantId: input.tenantId,
			featureId: input.featureId,
			entityId: input.entityId,
			eventType: input.eventType,
			source: input.source,
			data: input.data,
			createdAt: now,
		};
	}

	listStreamEvents(input: {
		tenantId: string;
		featureId?: string;
		entityId?: string;
		afterSeqId?: number;
		limit?: number;
	}): StreamEventRecord[] {
		const afterSeq = Math.max(0, input.afterSeqId ?? 0);
		const limit = Math.max(1, Math.min(200, input.limit ?? 50));
		const rows =
			input.featureId && input.entityId
				? (this.db
						.query(
							`SELECT seq_id, event_id, tenant_id, feature_id, entity_id, event_type, source, data_json, created_at
							 FROM remotion_stream_events
							 WHERE tenant_id = ? AND feature_id = ? AND entity_id = ? AND seq_id > ?
							 ORDER BY seq_id ASC
							 LIMIT ?`,
						)
						.all(
							input.tenantId,
							input.featureId,
							input.entityId,
							afterSeq,
							limit,
						) as Array<{
						seq_id: number;
						event_id: string;
						tenant_id: string;
						feature_id: string;
						entity_id: string;
						event_type: string;
						source: string;
						data_json: string;
						created_at: string;
					}>)
				: (this.db
						.query(
							`SELECT seq_id, event_id, tenant_id, feature_id, entity_id, event_type, source, data_json, created_at
							 FROM remotion_stream_events
							 WHERE tenant_id = ? AND seq_id > ?
							 ORDER BY seq_id ASC
							 LIMIT ?`,
						)
						.all(input.tenantId, afterSeq, limit) as Array<{
						seq_id: number;
						event_id: string;
						tenant_id: string;
						feature_id: string;
						entity_id: string;
						event_type: string;
						source: string;
						data_json: string;
						created_at: string;
					}>);

		return rows.map((r) => ({
			seqId: r.seq_id,
			eventId: r.event_id,
			tenantId: r.tenant_id,
			featureId: r.feature_id,
			entityId: r.entity_id,
			eventType: r.event_type,
			source: r.source,
			data: JSON.parse(r.data_json) as Record<string, unknown>,
			createdAt: r.created_at,
		}));
	}

	cascadeSoftDeleteEntity(
		tenantId: string,
		featureId: string,
		entityId: string,
	): {
		cascadedRuns: number;
		cascadedArtifacts: number;
		cascadedAcls: number;
		cancelledOutbox: number;
	} {
		const now = new Date().toISOString();
		return this.db.transaction(() => {
			const runs = this.db
				.query(
					`UPDATE remotion_execution_runs
					 SET deleted_at = ?, status = 'DELETED'
					 WHERE tenant_id = ? AND feature_id = ? AND entity_id = ? AND deleted_at IS NULL`,
				)
				.run(now, tenantId, featureId, entityId);

			const artifacts = this.db
				.query(
					`UPDATE remotion_compiled_artifacts
					 SET deleted_at = ?
					 WHERE tenant_id = ? AND feature_id = ? AND entity_id = ? AND deleted_at IS NULL`,
				)
				.run(now, tenantId, featureId, entityId);

			const acls = this.db
				.query(
					`UPDATE remotion_entity_acls
					 SET deleted_at = ?
					 WHERE tenant_id = ? AND feature_id = ? AND entity_id = ? AND deleted_at IS NULL`,
				)
				.run(now, tenantId, featureId, entityId);

			const outbox = this.db
				.query(
					`UPDATE remotion_transactional_outbox
					 SET status = 'CANCELLED'
					 WHERE tenant_id = ? AND entity_id = ? AND status = 'PENDING'`,
				)
				.run(tenantId, entityId);

			return {
				cascadedRuns: runs.changes,
				cascadedArtifacts: artifacts.changes,
				cascadedAcls: acls.changes,
				cancelledOutbox: outbox.changes,
			};
		})();
	}

	getTenantUsageSummary(tenantId: string): {
		totalUnits: number;
		byFeature: Array<{featureId: string; units: number; events: number}>;
	} {
		const rows = this.db
			.query(
				`SELECT feature_id, SUM(units) as total_units, COUNT(*) as event_count
				 FROM remotion_usage_ledger
				 WHERE tenant_id = ?
				 GROUP BY feature_id
				 ORDER BY feature_id ASC`,
			)
			.all(tenantId) as Array<{
			feature_id: string;
			total_units: number;
			event_count: number;
		}>;
		const byFeature = rows.map((r) => ({
			featureId: r.feature_id,
			units: Number(r.total_units ?? 0),
			events: Number(r.event_count ?? 0),
		}));
		const totalUnits = byFeature.reduce((acc, r) => acc + r.units, 0);
		return {totalUnits, byFeature};
	}

	listTenantAuditEvents(
		tenantId: string,
		limit = 100,
	): Array<{
		id: string;
		eventType: string;
		source: string;
		actorId: string;
		entityId: string;
		prevHash: string;
		eventHash: string;
		createdAt: string;
	}> {
		const clamped = Math.max(1, Math.min(500, limit));
		const rows = this.db
			.query(
				`SELECT event_id AS id, event_type, source, actor_id, entity_id, prev_hash, event_hash, created_at
				 FROM remotion_audit_events
				 WHERE tenant_id = ?
				 ORDER BY seq ASC
				 LIMIT ?`,
			)
			.all(tenantId, clamped) as Array<{
			id: string;
			event_type: string;
			source: string;
			actor_id: string;
			entity_id: string;
			prev_hash: string;
			event_hash: string;
			created_at: string;
		}>;
		return rows.map((r) => ({
			id: r.id,
			eventType: r.event_type,
			source: r.source,
			actorId: r.actor_id,
			entityId: r.entity_id,
			prevHash: r.prev_hash,
			eventHash: r.event_hash,
			createdAt: r.created_at,
		}));
	}
}
