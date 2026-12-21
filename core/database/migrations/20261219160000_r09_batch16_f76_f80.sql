-- Remotion R09 Batch 16 (R09-F76..R09-F80) — Final Normalized SQLite WAL Schema
-- Part of #2 (R09-F76, R09-F77, R09-F78, R09-F79, R09-F80)

CREATE TABLE IF NOT EXISTS r09_f76_mcp_video_ops (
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

CREATE INDEX IF NOT EXISTS idx_r09_f76_tenant_active
	ON r09_f76_mcp_video_ops(tenant_id, deleted_at, updated_at);

CREATE TABLE IF NOT EXISTS r09_f77_sovereign_appliance (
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

CREATE INDEX IF NOT EXISTS idx_r09_f77_tenant_active
	ON r09_f77_sovereign_appliance(tenant_id, deleted_at, updated_at);

CREATE TABLE IF NOT EXISTS r09_f78_atelier_template_store (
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

CREATE INDEX IF NOT EXISTS idx_r09_f78_tenant_active
	ON r09_f78_atelier_template_store(tenant_id, deleted_at, updated_at);

CREATE TABLE IF NOT EXISTS r09_f79_open_weight_economics (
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

CREATE INDEX IF NOT EXISTS idx_r09_f79_tenant_active
	ON r09_f79_open_weight_economics(tenant_id, deleted_at, updated_at);

CREATE TABLE IF NOT EXISTS r09_f80_autonomous_nl_video (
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

CREATE INDEX IF NOT EXISTS idx_r09_f80_tenant_active
	ON r09_f80_autonomous_nl_video(tenant_id, deleted_at, updated_at);
