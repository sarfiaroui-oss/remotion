-- Migration: 20261219080000_r09_batch9_f41_f45
-- Normalized SQL schema for Remotion Commercial Roadmap Batch 9 (R09-F41..R09-F45)
-- Part of #2 (R09-F41, R09-F42, R09-F43, R09-F44, R09-F45)

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS remotion_wgsl_shader_pipelines_f41 (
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

CREATE INDEX IF NOT EXISTS idx_f41_tenant_status
	ON remotion_wgsl_shader_pipelines_f41 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_frame_delta_merkle_cache_f42 (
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

CREATE INDEX IF NOT EXISTS idx_f42_tenant_status
	ON remotion_frame_delta_merkle_cache_f42 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_webcodecs_browser_exports_f43 (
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

CREATE INDEX IF NOT EXISTS idx_f43_tenant_status
	ON remotion_webcodecs_browser_exports_f43 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_lambda_gpu_edge_routes_f44 (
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

CREATE INDEX IF NOT EXISTS idx_f44_tenant_status
	ON remotion_lambda_gpu_edge_routes_f44 (tenant_id, status, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_ssim_regression_gates_f45 (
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

CREATE INDEX IF NOT EXISTS idx_f45_tenant_status
	ON remotion_ssim_regression_gates_f45 (tenant_id, status, deleted_at);
