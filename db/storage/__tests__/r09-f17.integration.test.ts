import {expect, test} from 'bun:test';
import {mkdtempSync, readFileSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {harness} from '../../../core/platform/domain-harness';
import {local} from '../local-env';
import {
	sample,
	type Snapshot,
} from '../postgres_object_store_partitioning_backup_schema';
test('file-backed backup, tenant pinning, retention, interrupted recovery and authenticated restore', async () => {
	const root = mkdtempSync(join(tmpdir(), 'manifest-'));
	const h = harness('R09-F17', local(root));
	try {
		expect(
			(await h.send('POST', h.alias, {...sample, region: 'us-east-1'})).status,
		).toBe(403);
		const uri = await h.exercise(sample);
		expect(await h.tick(h.other)).toBe(true);
		const get = async () =>
			(await (await h.send('GET', uri)).json()) as {
				status: string;
				payload: Snapshot;
			};
		const r = await get();
		expect(r.status).toBe('ACTIVE');
		expect(
			(await h.send('PATCH', uri, {action: 'purge'}, h.admin, 2)).status,
		).toBe(409);
		expect(
			(await h.send('PATCH', uri, {action: 'restore'}, h.reviewer, 2)).status,
		).toBe(200);
		const path = join(root, r.payload.object);
		const data = readFileSync(path, 'utf8');
		expect(data).not.toContain(sample.frameHashes[0]);
		writeFileSync(path, data.slice(0, 50));
		expect(await h.tick()).toBe(true);
		expect(await get()).toMatchObject({
			status: 'FAILED',
			payload: {failure: 'CORRUPT_OBJECT'},
		});
		writeFileSync(path, data);
		expect(
			(await h.send('PATCH', uri, {action: 'retry'}, h.reviewer, 4)).status,
		).toBe(200);
		expect(await h.tick(h.other)).toBe(true);
		expect(await get()).toMatchObject({
			status: 'RESTORED',
			payload: {restored: r.payload.manifest},
		});
		await h.archive(uri);
	} finally {
		await h.close();
		rmSync(root, {force: true, recursive: true});
	}
});
test('unavailable disk does not acknowledge a backup', async () => {
	const h = harness('R09-F17', local('/dev/null/r09'));
	try {
		expect((await h.send('POST', h.alias, sample)).status).toBe(201);
		await h.tick();
		expect(
			h.other.db.query('SELECT attempt,token FROM remotion_work').get(),
		).toEqual({attempt: 1, token: null});
	} finally {
		await h.close();
	}
});
