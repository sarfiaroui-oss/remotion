-- Migration: 20261219000000_r09_batch1_f01_f05
-- Normalized SQL schema for Remotion Commercial Roadmap Batch 1 (R09-F01..R09-F05)
-- Part of #1 (R09-F01..R09-F05)

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS remotion_core_f01_state_f01 (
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

CREATE INDEX IF NOT EXISTS idx_f01_tenant_status
	ON remotion_core_f01_state_f01 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_core_f02_state_f02 (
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

CREATE INDEX IF NOT EXISTS idx_f02_tenant_status
	ON remotion_core_f02_state_f02 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_core_f03_state_f03 (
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

CREATE INDEX IF NOT EXISTS idx_f03_tenant_status
	ON remotion_core_f03_state_f03 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_core_f04_state_f04 (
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

CREATE INDEX IF NOT EXISTS idx_f04_tenant_status
	ON remotion_core_f04_state_f04 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_core_f05_state_f05 (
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

CREATE INDEX IF NOT EXISTS idx_f05_tenant_status
	ON remotion_core_f05_state_f05 (tenant_id, status, deleted_at);

-- Immutable append-only usage ledger: soft-deleting a resource NEVER deletes or refunds ledger rows.
CREATE TABLE IF NOT EXISTS remotion_usage_ledger (
	ledger_id TEXT PRIMARY KEY,
	tenant_id TEXT NOT NULL,
	feature_id TEXT NOT NULL,
	entity_id TEXT NOT NULL,
	actor_id TEXT NOT NULL,
	units INTEGER NOT NULL CHECK (units > 0),
	unit_type TEXT NOT NULL,
	idempotency_key TEXT NOT NULL,
	entry_checksum TEXT NOT NULL,
	created_at TEXT NOT NULL,
	UNIQUE (tenant_id, feature_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_usage_ledger_tenant_feature
	ON remotion_usage_ledger (tenant_id, feature_id, created_at);

-- Tamper-evident SHA-256 hash-chained CloudEvents 1.0 audit log
CREATE TABLE IF NOT EXISTS remotion_audit_events (
	seq INTEGER PRIMARY KEY AUTOINCREMENT,
	event_id TEXT NOT NULL UNIQUE,
	specversion TEXT NOT NULL DEFAULT '1.0',
	event_type TEXT NOT NULL,
	source TEXT NOT NULL,
	tenant_id TEXT NOT NULL,
	actor_id TEXT NOT NULL,
	entity_id TEXT NOT NULL,
	data_json TEXT NOT NULL,
	prev_hash TEXT NOT NULL,
	event_hash TEXT NOT NULL,
	created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_events_tenant_entity
	ON remotion_audit_events (tenant_id, entity_id, seq);

-- Persistent per-tenant adaptive token-bucket rate limit state
CREATE TABLE IF NOT EXISTS remotion_rate_limit_buckets (
	bucket_key TEXT PRIMARY KEY,
	tenant_id TEXT NOT NULL,
	tokens REAL NOT NULL,
	capacity REAL NOT NULL,
	refill_per_sec REAL NOT NULL,
	last_refill_ms INTEGER NOT NULL
);
