-- Migration: 20261219010000_r09_batch2_f06_f10
-- Normalized SQL schema for Remotion Commercial Roadmap Batch 2 (R09-F06..R09-F10)
-- Part of #1 (R09-F06, R09-F07, R09-F08, R09-F09, R09-F10)

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS remotion_core_f06_state_f06 (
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

CREATE INDEX IF NOT EXISTS idx_f06_tenant_status
	ON remotion_core_f06_state_f06 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_core_f07_state_f07 (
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

CREATE INDEX IF NOT EXISTS idx_f07_tenant_status
	ON remotion_core_f07_state_f07 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_core_f08_state_f08 (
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

CREATE INDEX IF NOT EXISTS idx_f08_tenant_status
	ON remotion_core_f08_state_f08 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_reliability_incidents_f09 (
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

CREATE INDEX IF NOT EXISTS idx_f09_tenant_status
	ON remotion_reliability_incidents_f09 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_ai_routing_traces_f10 (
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

CREATE INDEX IF NOT EXISTS idx_f10_tenant_status
	ON remotion_ai_routing_traces_f10 (tenant_id, status, deleted_at);

-- Transactional outbox table for R09-F09 reliable replay
CREATE TABLE IF NOT EXISTS remotion_transactional_outbox (
	outbox_id TEXT PRIMARY KEY,
	tenant_id TEXT NOT NULL,
	entity_id TEXT NOT NULL,
	event_type TEXT NOT NULL,
	payload_json TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'PENDING',
	attempts INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	dispatched_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_outbox_tenant_status
	ON remotion_transactional_outbox (tenant_id, status, created_at);
