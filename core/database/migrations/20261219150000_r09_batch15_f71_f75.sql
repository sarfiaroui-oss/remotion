-- Remotion R09 Batch 15 (R09-F71..R09-F75) — Normalized SQLite WAL Schema
-- Part of #2 (R09-F71, R09-F72, R09-F73, R09-F74, R09-F75)

CREATE TABLE IF NOT EXISTS r09_f71_asset_prefetch_proxy (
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

CREATE INDEX IF NOT EXISTS idx_r09_f71_tenant_active
	ON r09_f71_asset_prefetch_proxy(tenant_id, deleted_at, updated_at);

CREATE TABLE IF NOT EXISTS r09_f72_ecommerce_feed_ads (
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

CREATE INDEX IF NOT EXISTS idx_r09_f72_tenant_active
	ON r09_f72_ecommerce_feed_ads(tenant_id, deleted_at, updated_at);

CREATE TABLE IF NOT EXISTS r09_f73_optical_flow_blur (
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

CREATE INDEX IF NOT EXISTS idx_r09_f73_tenant_active
	ON r09_f73_optical_flow_blur(tenant_id, deleted_at, updated_at);

CREATE TABLE IF NOT EXISTS r09_f74_tsx_ast_guard (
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

CREATE INDEX IF NOT EXISTS idx_r09_f74_tenant_active
	ON r09_f74_tsx_ast_guard(tenant_id, deleted_at, updated_at);

CREATE TABLE IF NOT EXISTS r09_f75_per_frame_metering (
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

CREATE INDEX IF NOT EXISTS idx_r09_f75_tenant_active
	ON r09_f75_per_frame_metering(tenant_id, deleted_at, updated_at);
