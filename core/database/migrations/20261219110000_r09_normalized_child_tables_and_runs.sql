-- R09 Unified Production Remediation Migration
-- Adds normalized child tables (execution runs, compiled artifacts, entity ACLs, SSE stream events)
-- with foreign keys and cascading soft-delete support across Batches 1-11 (R09-F01..R09-F55).
-- Part of #1 (R09-F01..R09-F40) and Part of #2 (R09-F41..R09-F55)

CREATE TABLE IF NOT EXISTS remotion_execution_runs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  feature_id TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  status TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  output_json TEXT NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  signature_hex TEXT NOT NULL,
  deleted_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_runs_tenant_entity
  ON remotion_execution_runs(tenant_id, feature_id, entity_id, deleted_at, created_at DESC);

CREATE TABLE IF NOT EXISTS remotion_compiled_artifacts (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES remotion_execution_runs(id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL,
  feature_id TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  artifact_kind TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  filename TEXT NOT NULL,
  content_text TEXT NOT NULL,
  sha256_hex TEXT NOT NULL,
  signature_hex TEXT NOT NULL,
  deleted_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_artifacts_tenant_entity
  ON remotion_compiled_artifacts(tenant_id, feature_id, entity_id, deleted_at, created_at DESC);

CREATE TABLE IF NOT EXISTS remotion_entity_acls (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  feature_id TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  relation TEXT NOT NULL,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(tenant_id, feature_id, entity_id, subject_id, relation)
);

CREATE INDEX IF NOT EXISTS idx_acls_tenant_entity
  ON remotion_entity_acls(tenant_id, feature_id, entity_id, deleted_at);

CREATE TABLE IF NOT EXISTS remotion_stream_events (
  seq_id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  tenant_id TEXT NOT NULL,
  feature_id TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  source TEXT NOT NULL,
  data_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_stream_events_tenant_seq
  ON remotion_stream_events(tenant_id, seq_id ASC);

CREATE INDEX IF NOT EXISTS idx_stream_events_entity_seq
  ON remotion_stream_events(tenant_id, feature_id, entity_id, seq_id ASC);
