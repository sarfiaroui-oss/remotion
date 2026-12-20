-- Migration: 20261219090000_r09_batch10_f46_f50
-- Normalized SQL schema for Remotion Commercial Roadmap Batch 10 (R09-F46..R09-F50)
-- Part of #2 (R09-F46, R09-F47, R09-F48, R09-F49, R09-F50)

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS remotion_kinetic_caption_tracks_f46 (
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

CREATE INDEX IF NOT EXISTS idx_f46_tenant_status
	ON remotion_kinetic_caption_tracks_f46 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_broll_alpha_bridges_f47 (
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

CREATE INDEX IF NOT EXISTS idx_f47_tenant_status
	ON remotion_broll_alpha_bridges_f47 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_slide_deck_compilations_f48 (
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

CREATE INDEX IF NOT EXISTS idx_f48_tenant_status
	ON remotion_slide_deck_compilations_f48 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_live_stream_renderers_f49 (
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

CREATE INDEX IF NOT EXISTS idx_f49_tenant_status
	ON remotion_live_stream_renderers_f49 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_brand_token_locks_f50 (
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

CREATE INDEX IF NOT EXISTS idx_f50_tenant_status
	ON remotion_brand_token_locks_f50 (tenant_id, status, deleted_at);
