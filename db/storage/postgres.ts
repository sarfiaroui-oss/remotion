import {SQL} from 'bun';
import {z} from 'zod';
import {canonicalSha256} from '../../core/database/r09_batch1_store';
import {
	input,
	type Snapshot,
} from './postgres_object_store_partitioning_backup_schema';
export async function catalog(
	url: string,
	tenant: string,
	p: Snapshot,
	raw: string | null,
) {
	const month = input.shape.timeRangeBucket.parse(p.config.timeRangeBucket);
	const child = 'r09_snapshot_' + month.replace('-', '_');
	const from = month + '-01';
	const next = new Date(from + 'T00:00:00Z');
	next.setUTCMonth(next.getUTCMonth() + 1);
	const to = next.toISOString().slice(0, 10);
	const db = new SQL(url, {max: 1, connectionTimeout: 3});
	try {
		return await db.begin(async (tx) => {
			await tx`SET LOCAL statement_timeout='5000ms'`;
			const [installed] =
				await tx`SELECT to_regclass(${child + '_h3'}) AS leaf`;
			if (!installed.leaf) {
				await tx`SELECT pg_advisory_xact_lock(90117000)`;
				await tx`CREATE TABLE IF NOT EXISTS r09_snapshots(tenant text NOT NULL,bucket date NOT NULL,shard int NOT NULL,digest text NOT NULL,stamp timestamptz NOT NULL,manifest jsonb NOT NULL,PRIMARY KEY(tenant,bucket,shard,digest)) PARTITION BY RANGE(bucket)`;
				await tx`ALTER TABLE r09_snapshots ENABLE ROW LEVEL SECURITY`;
				await tx`ALTER TABLE r09_snapshots FORCE ROW LEVEL SECURITY`;
				await tx`DROP POLICY IF EXISTS tenant_guard ON r09_snapshots`;
				await tx`CREATE POLICY tenant_guard ON r09_snapshots USING (tenant=current_setting('r09.tenant',true)) WITH CHECK (tenant=current_setting('r09.tenant',true))`;

				// DDL identifiers and bounds come exclusively from the validated monthly range.
				await tx.unsafe(
					`CREATE TABLE IF NOT EXISTS ${child} PARTITION OF r09_snapshots FOR VALUES FROM ('${from}') TO ('${to}') PARTITION BY HASH(tenant)`,
				);
				await tx.unsafe(`ALTER TABLE ${child} ENABLE ROW LEVEL SECURITY`);
				await tx.unsafe(`ALTER TABLE ${child} FORCE ROW LEVEL SECURITY`);
				for (let i = 0; i < 4; i++) {
					await tx.unsafe(
						`CREATE TABLE IF NOT EXISTS ${child}_h${i} PARTITION OF ${child} FOR VALUES WITH (MODULUS 4, REMAINDER ${i})`,
					);
					await tx.unsafe(
						`ALTER TABLE ${child}_h${i} ENABLE ROW LEVEL SECURITY`,
					);
					await tx.unsafe(
						`ALTER TABLE ${child}_h${i} FORCE ROW LEVEL SECURITY`,
					);
				}
				await tx`CREATE INDEX IF NOT EXISTS r09_snapshot_lookup ON r09_snapshots(tenant,bucket,shard,stamp DESC)`;
			}
			await tx`SELECT set_config('r09.tenant',${tenant},true)`;
			if (raw === null) {
				await tx`DELETE FROM r09_snapshots WHERE tenant=${tenant} AND bucket=${from} AND shard=${p.shard} AND digest=${p.manifest}`;
				return null;
			}
			if (
				canonicalSha256(raw) !== p.manifest ||
				z.string().parse(JSON.parse(raw).tenant) !== tenant
			)
				throw Error('Invalid snapshot ownership');
			await tx`INSERT INTO r09_snapshots(tenant,bucket,shard,digest,stamp,manifest) VALUES(${tenant},${from},${p.shard},${p.manifest},${p.created},${raw}::jsonb) ON CONFLICT DO NOTHING`;
			const [row] =
				await tx`SELECT manifest,tableoid::regclass::text AS placement FROM r09_snapshots WHERE tenant=${tenant} AND bucket=${from} AND shard=${p.shard} AND digest=${p.manifest} AND stamp<=${p.created} ORDER BY stamp DESC LIMIT 1`;
			if (!row || canonicalSha256(row.manifest) !== p.manifest)
				throw Error('Restore validation failed');
			return String(row.placement);
		});
	} finally {
		await db.close();
	}
}
