-- Stop ingress and drain workers first. Preserve receipts and replay barriers.
BEGIN IMMEDIATE;
CREATE TEMP TABLE require_empty(n INTEGER CHECK(n=0));
INSERT OR ROLLBACK INTO require_empty SELECT count(*) FROM remotion_work;
DROP TABLE require_empty;
ALTER TABLE remotion_commands RENAME TO archived_commands_20261222;
ALTER TABLE remotion_work RENAME TO archived_work_20261222;
ALTER TABLE remotion_claims RENAME TO archived_claims_20261222;
DROP INDEX command_entity;
DROP INDEX work_due;
DROP INDEX single_worker_per_lane;
COMMIT;
