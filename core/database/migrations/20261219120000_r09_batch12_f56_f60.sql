-- Remotion R09 Batch 12 (R09-F56..R09-F60) Normalized SQLite WAL Migration
-- Part of #2 (R09-F56, R09-F57, R09-F58, R09-F59, R09-F60)

CREATE TABLE IF NOT EXISTS r09_f56_c2pa_provenance_manifests (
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

CREATE INDEX IF NOT EXISTS idx_r09_f56_tenant_active
	ON r09_f56_c2pa_provenance_manifests (tenant_id, deleted_at, created_at DESC);

CREATE TABLE IF NOT EXISTS r09_f57_locale_safe_area_engines (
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

CREATE INDEX IF NOT EXISTS idx_r09_f57_tenant_active
	ON r09_f57_locale_safe_area_engines (tenant_id, deleted_at, created_at DESC);

CREATE TABLE IF NOT EXISTS r09_f58_beat_stem_motion_drivers (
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

CREATE INDEX IF NOT EXISTS idx_r09_f58_tenant_active
	ON r09_f58_beat_stem_motion_drivers (tenant_id, deleted_at, created_at DESC);

CREATE TABLE IF NOT EXISTS r09_f59_mogrt_next_bridges (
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

CREATE INDEX IF NOT EXISTS idx_r09_f59_tenant_active
	ON r09_f59_mogrt_next_bridges (tenant_id, deleted_at, created_at DESC);

CREATE TABLE IF NOT EXISTS r09_f60_chromium_multiplexer_pools (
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

CREATE INDEX IF NOT EXISTS idx_r09_f60_tenant_active
	ON r09_f60_chromium_multiplexer_pools (tenant_id, deleted_at, created_at DESC);
