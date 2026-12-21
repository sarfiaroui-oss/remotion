-- Remotion R09 Batch 14 (R09-F66..R09-F70) — Normalized SQLite WAL Schema
-- Part of #2 (R09-F66, R09-F67, R09-F68, R09-F69, R09-F70)

CREATE TABLE IF NOT EXISTS r09_f66_figma_lottie_tsx (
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

CREATE INDEX IF NOT EXISTS idx_r09_f66_tenant_active
	ON r09_f66_figma_lottie_tsx(tenant_id, deleted_at, updated_at);

CREATE TABLE IF NOT EXISTS r09_f67_zero_pii_enclave (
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

CREATE INDEX IF NOT EXISTS idx_r09_f67_tenant_active
	ON r09_f67_zero_pii_enclave(tenant_id, deleted_at, updated_at);

CREATE TABLE IF NOT EXISTS r09_f68_wcag_captions_ad (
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

CREATE INDEX IF NOT EXISTS idx_r09_f68_tenant_active
	ON r09_f68_wcag_captions_ad(tenant_id, deleted_at, updated_at);

CREATE TABLE IF NOT EXISTS r09_f69_frame_review_portal (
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

CREATE INDEX IF NOT EXISTS idx_r09_f69_tenant_active
	ON r09_f69_frame_review_portal(tenant_id, deleted_at, updated_at);

CREATE TABLE IF NOT EXISTS r09_f70_podcast_clip_factory (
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

CREATE INDEX IF NOT EXISTS idx_r09_f70_tenant_active
	ON r09_f70_podcast_clip_factory(tenant_id, deleted_at, updated_at);
