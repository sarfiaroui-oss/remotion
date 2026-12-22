-- Keep validated drafts separate from the domain records in the feature PRs.
CREATE TABLE IF NOT EXISTS remotion_drafts (
 tenant_id TEXT NOT NULL, feature_id TEXT NOT NULL, id TEXT NOT NULL,
 payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),
 version INTEGER NOT NULL CHECK(version>0),updated_at TEXT NOT NULL, deleted_at TEXT,
 PRIMARY KEY(tenant_id,feature_id,id)
) STRICT;
CREATE INDEX IF NOT EXISTS idx_active_drafts ON remotion_drafts(tenant_id,feature_id,updated_at DESC,id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS remotion_receipts (
 tenant_id TEXT NOT NULL,feature_id TEXT NOT NULL,actor_id TEXT NOT NULL,
 request_key TEXT NOT NULL,fingerprint TEXT NOT NULL,entity_id TEXT NOT NULL,
 status INTEGER NOT NULL,response_json TEXT NOT NULL CHECK(json_valid(response_json)),created_at TEXT NOT NULL,
 PRIMARY KEY(tenant_id,feature_id,actor_id,request_key),
 FOREIGN KEY(tenant_id,feature_id,entity_id) REFERENCES remotion_drafts(tenant_id,feature_id,id)
) STRICT;

CREATE TABLE IF NOT EXISTS remotion_circuit_state (
 tenant_id TEXT NOT NULL,dependency TEXT NOT NULL,failures TEXT NOT NULL CHECK(json_valid(failures)),
 open_until INTEGER, probe_until INTEGER,PRIMARY KEY(tenant_id,dependency)
) STRICT;
CREATE INDEX IF NOT EXISTS idx_outbox_entity ON remotion_transactional_outbox(tenant_id,feature_id,entity_id,status);
CREATE INDEX IF NOT EXISTS idx_audit_tail ON remotion_audit_events(tenant_id,seq);
CREATE TRIGGER IF NOT EXISTS guard_artifact_insert BEFORE INSERT ON remotion_compiled_artifacts
WHEN NOT EXISTS (SELECT 1 FROM remotion_execution_runs WHERE id=NEW.run_id AND tenant_id=NEW.tenant_id AND feature_id=NEW.feature_id AND entity_id=NEW.entity_id AND deleted_at IS NULL)
BEGIN SELECT RAISE(ABORT,'No matching active run'); END;
CREATE TRIGGER IF NOT EXISTS guard_artifact_owner BEFORE UPDATE OF tenant_id,feature_id,entity_id,run_id ON remotion_compiled_artifacts
BEGIN SELECT RAISE(ABORT,'Artifact ownership is immutable'); END;
CREATE TRIGGER IF NOT EXISTS guard_run_owner BEFORE UPDATE OF id,tenant_id,feature_id,entity_id ON remotion_execution_runs
BEGIN SELECT RAISE(ABORT,'Run ownership is immutable'); END;
CREATE TRIGGER IF NOT EXISTS guard_usage_update BEFORE UPDATE ON remotion_usage_ledger
BEGIN SELECT RAISE(ABORT,'Usage is append only'); END;
CREATE TRIGGER IF NOT EXISTS guard_usage_delete BEFORE DELETE ON remotion_usage_ledger
BEGIN SELECT RAISE(ABORT,'Usage is append only'); END;
CREATE TRIGGER IF NOT EXISTS guard_audit_update BEFORE UPDATE ON remotion_audit_events
BEGIN SELECT RAISE(ABORT,'Audit is append only'); END;
CREATE TRIGGER IF NOT EXISTS guard_audit_delete BEFORE DELETE ON remotion_audit_events
BEGIN SELECT RAISE(ABORT,'Audit is append only'); END;
