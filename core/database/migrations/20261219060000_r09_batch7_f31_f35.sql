-- Migration: 20261219060000_r09_batch7_f31_f35
-- Normalized SQL schema for Remotion Commercial Roadmap Batch 7 (R09-F31..R09-F35)
-- Part of #1 (R09-F31, R09-F32, R09-F33, R09-F34, R09-F35)

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS remotion_deployment_release_meta_f31 (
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

CREATE INDEX IF NOT EXISTS idx_f31_tenant_status
	ON remotion_deployment_release_meta_f31 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_installed_extensions_f32 (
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

CREATE INDEX IF NOT EXISTS idx_f32_tenant_status
	ON remotion_installed_extensions_f32 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_i18n_override_bundles_f33 (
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

CREATE INDEX IF NOT EXISTS idx_f33_tenant_status
	ON remotion_i18n_override_bundles_f33 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_mobile_sync_cursors_f34 (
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

CREATE INDEX IF NOT EXISTS idx_f34_tenant_status
	ON remotion_mobile_sync_cursors_f34 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_autonomous_agent_runs_f35 (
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

CREATE INDEX IF NOT EXISTS idx_f35_tenant_status
	ON remotion_autonomous_agent_runs_f35 (tenant_id, status, deleted_at);
