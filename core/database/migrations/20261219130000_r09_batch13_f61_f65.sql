-- Remotion R09 Batch 13 (R09-F61..R09-F65) — Normalized SQLite WAL Schema
-- Part of #2 (R09-F61, R09-F62, R09-F63, R09-F64, R09-F65)

CREATE TABLE IF NOT EXISTS r09_f61_turntable_3d (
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
	UNIQUE(tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_r09_f61_tenant_active
	ON r09_f61_turntable_3d(tenant_id, deleted_at, updated_at);

CREATE TABLE IF NOT EXISTS r09_f62_prompt_tsx_compiler (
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
	UNIQUE(tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_r09_f62_tenant_active
	ON r09_f62_prompt_tsx_compiler(tenant_id, deleted_at, updated_at);

CREATE TABLE IF NOT EXISTS r09_f63_spot_cost_scheduler (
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
	UNIQUE(tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_r09_f63_tenant_active
	ON r09_f63_spot_cost_scheduler(tenant_id, deleted_at, updated_at);

CREATE TABLE IF NOT EXISTS r09_f64_ab_creative_matrix (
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
	UNIQUE(tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_r09_f64_tenant_active
	ON r09_f64_ab_creative_matrix(tenant_id, deleted_at, updated_at);

CREATE TABLE IF NOT EXISTS r09_f65_hdr10_prores_pipe (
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
	UNIQUE(tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_r09_f65_tenant_active
	ON r09_f65_hdr10_prores_pipe(tenant_id, deleted_at, updated_at);
