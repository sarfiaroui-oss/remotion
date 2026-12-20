-- Migration: 20261219020000_r09_batch3_f11_f15
-- Normalized SQL schema for Remotion Commercial Roadmap Batch 3 (R09-F11..R09-F15)
-- Part of #1 (R09-F11, R09-F12, R09-F13, R09-F14, R09-F15)

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS remotion_telemetry_slo_windows_f11 (
	id TEXT PRIMARY KEY,
	tenant_id TEXT NOT NULL,
	idempotency_key TEXT NOT NULL,
	status TEXT NOT NULL,
	payload_json TEXT NOT NULL,
	audit_checksum TEXT NOT NULL,
	version INTEGER NOT NULL DEFAULT 1,
	deleted_at TEXT,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	UNIQUE (tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_f11_tenant_status
	ON remotion_telemetry_slo_windows_f11 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_mcp_tool_invocations_f12 (
	id TEXT PRIMARY KEY,
	tenant_id TEXT NOT NULL,
	idempotency_key TEXT NOT NULL,
	status TEXT NOT NULL,
	payload_json TEXT NOT NULL,
	audit_checksum TEXT NOT NULL,
	version INTEGER NOT NULL DEFAULT 1,
	deleted_at TEXT,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	UNIQUE (tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_f12_tenant_status
	ON remotion_mcp_tool_invocations_f12 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_cloudevents_outbox_f13 (
	id TEXT PRIMARY KEY,
	tenant_id TEXT NOT NULL,
	idempotency_key TEXT NOT NULL,
	status TEXT NOT NULL,
	payload_json TEXT NOT NULL,
	audit_checksum TEXT NOT NULL,
	version INTEGER NOT NULL DEFAULT 1,
	deleted_at TEXT,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	UNIQUE (tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_f13_tenant_status
	ON remotion_cloudevents_outbox_f13 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_search_sync_checkpoints_f14 (
	id TEXT PRIMARY KEY,
	tenant_id TEXT NOT NULL,
	idempotency_key TEXT NOT NULL,
	status TEXT NOT NULL,
	payload_json TEXT NOT NULL,
	audit_checksum TEXT NOT NULL,
	version INTEGER NOT NULL DEFAULT 1,
	deleted_at TEXT,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	UNIQUE (tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_f14_tenant_status
	ON remotion_search_sync_checkpoints_f14 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_ci_quality_snapshots_f15 (
	id TEXT PRIMARY KEY,
	tenant_id TEXT NOT NULL,
	idempotency_key TEXT NOT NULL,
	status TEXT NOT NULL,
	payload_json TEXT NOT NULL,
	audit_checksum TEXT NOT NULL,
	version INTEGER NOT NULL DEFAULT 1,
	deleted_at TEXT,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	UNIQUE (tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_f15_tenant_status
	ON remotion_ci_quality_snapshots_f15 (tenant_id, status, deleted_at);
