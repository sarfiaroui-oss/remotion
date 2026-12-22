import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {SQL} from 'bun';
import {canonicalSha256} from '../../core/database/r09_batch1_store';
import {catalog} from './postgres';
import {material} from './postgres_object_store_partitioning_backup_adapter';
import {
	sample,
	input,
	type Snapshot,
	shard,
} from './postgres_object_store_partitioning_backup_schema';
const url = process.env.R09_POSTGRES;
if (!url) throw Error('A disposable R09_POSTGRES database is required');
const tenant = randomUUID(),
	id = randomUUID();
const config = input.parse(sample);
const ctx = {
	config,
	shard: shard(tenant, 32),
	created: new Date().toISOString(),
	retainUntil: new Date(Date.now() + 86400000).toISOString(),
};
const raw = material(tenant, id, ctx);
const p: Snapshot = {
	...ctx,
	manifest: canonicalSha256(raw),
	bytes: raw.length,
	object: 'snapshot',
	restored: null,
	failure: null,
	kid: 'v1',
	operation: 'backup',
};
const db = new SQL(url);
try {
	const placements = await Promise.all([
		catalog(url, tenant, p, raw),
		catalog(url, tenant, p, raw),
	]);
	assert.match(placements[0]!, /^r09_snapshot_2026_12_h[0-3]$/);
	assert.equal(placements[0], placements[1]);
	await assert.rejects(catalog(url, randomUUID(), p, raw));
	const plan =
		await db`EXPLAIN SELECT * FROM r09_snapshots WHERE bucket='2026-12-01' AND tenant=${tenant} AND shard=${ctx.shard}`;
	assert.ok(JSON.stringify(plan).includes(placements[0]!));
	await catalog(url, tenant, p, null);
	assert.equal(
		await catalog(url, tenant, {...p, operation: 'restore'}, raw),
		placements[0],
	);
	await catalog(url, tenant, p, null);
	console.log(
		'PostgreSQL partition, duplicate write, ownership, pruning and restore passed',
		placements[0],
	);
} finally {
	await db.close();
}
