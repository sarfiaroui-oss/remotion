-- R09 Batch 11 Migration (R09-F51 through R09-F55)
-- Part of #2 (R09-F51, R09-F52, R09-F53, R09-F54, R09-F55)

CREATE TABLE IF NOT EXISTS remotion_crm_personalization_farms_f51 (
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

CREATE INDEX IF NOT EXISTS idx_f51_tenant_active
  ON remotion_crm_personalization_farms_f51(tenant_id, deleted_at, created_at DESC);

CREATE TABLE IF NOT EXISTS remotion_interactive_branching_players_f52 (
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

CREATE INDEX IF NOT EXISTS idx_f52_tenant_active
  ON remotion_interactive_branching_players_f52(tenant_id, deleted_at, created_at DESC);

CREATE TABLE IF NOT EXISTS remotion_responsive_autolayout_specs_f53 (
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

CREATE INDEX IF NOT EXISTS idx_f53_tenant_active
  ON remotion_responsive_autolayout_specs_f53(tenant_id, deleted_at, created_at DESC);

CREATE TABLE IF NOT EXISTS remotion_dom_replay_demos_f54 (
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

CREATE INDEX IF NOT EXISTS idx_f54_tenant_active
  ON remotion_dom_replay_demos_f54(tenant_id, deleted_at, created_at DESC);

CREATE TABLE IF NOT EXISTS remotion_sql_bi_chart_stories_f55 (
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

CREATE INDEX IF NOT EXISTS idx_f55_tenant_active
  ON remotion_sql_bi_chart_stories_f55(tenant_id, deleted_at, created_at DESC);
