-- Apply after the 18 Foundation migrations. The feature tables remain canonical.
CREATE TABLE IF NOT EXISTS remotion_commands(
 tenant TEXT NOT NULL, feature TEXT NOT NULL, actor TEXT NOT NULL, request TEXT NOT NULL,
 digest TEXT NOT NULL CHECK(length(digest)=64), entity TEXT NOT NULL,
 response TEXT NOT NULL CHECK(json_valid(response)), created INTEGER NOT NULL,
 PRIMARY KEY(tenant,feature,actor,request)
) STRICT;
CREATE INDEX IF NOT EXISTS command_entity ON remotion_commands(tenant,feature,entity);
CREATE TABLE IF NOT EXISTS remotion_work(
 tenant TEXT NOT NULL, feature TEXT NOT NULL, entity TEXT NOT NULL, lane TEXT NOT NULL,
 actor TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0),
 attempt INTEGER NOT NULL DEFAULT 0 CHECK(attempt>=0), available INTEGER NOT NULL,
 token TEXT, expires INTEGER, CHECK((token IS NULL)=(expires IS NULL)),
 PRIMARY KEY(tenant,feature,entity)
) STRICT;
CREATE INDEX IF NOT EXISTS work_due ON remotion_work(feature,available,expires);
CREATE UNIQUE INDEX IF NOT EXISTS single_worker_per_lane ON remotion_work(tenant,feature,lane) WHERE token IS NOT NULL;
CREATE TABLE IF NOT EXISTS remotion_claims(
 tenant TEXT NOT NULL, feature TEXT NOT NULL, purpose TEXT NOT NULL, name TEXT NOT NULL,
 serial INTEGER NOT NULL CHECK(serial>0), entity TEXT NOT NULL,
 PRIMARY KEY(tenant,feature,purpose,name)
) STRICT;
