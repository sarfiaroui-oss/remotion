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

import {createHash} from 'node:crypto';
import {mkdirSync, symlinkSync, existsSync, readdirSync} from 'node:fs';
import {maxMediaBytes, mediaPath} from '../media-archive';
const sha = (data: Uint8Array) =>
	createHash('sha256').update(data).digest('hex');

test('recover ordered binary frames after deleting all sources and losing both WAL acknowledgements', async () => {
	const root = mkdtempSync(join(tmpdir(), 'r09-media-')),
		env = {...local(root), R09_MEDIA_ROOT: join(root, 'frames')};
	const h = harness('R09-F17', env);
	try {
		const base = mediaPath(env.R09_MEDIA_ROOT, 'red'),
			source = join(base, 'source');
		mkdirSync(source, {recursive: true});
		const a = new Uint8Array(180000).fill(0xad),
			b = new Uint8Array([0, 255, 5, 12, 80, 90]);
		for (const frame of [a, b]) writeFileSync(join(source, sha(frame)), frame);
		const input = {
			...sample,
			includeMedia: true,
			frameHashes: [sha(a), sha(b), sha(a)],
		};
		const row = (await (await h.send('POST', h.primary, input)).json()) as {
			id: string;
			payload: Snapshot;
		};
		const uri = h.alias + '/' + row.id;
		const restored = join(base, 'restored', row.payload.manifest);
		const abort = async (status: string) => {
			h.store.db.exec(
				"CREATE TRIGGER lose_ack BEFORE UPDATE ON remotion_storage_partition_catalog_f17 WHEN NEW.status='" +
					status +
					"' BEGIN SELECT RAISE(ABORT,'ack lost');END;",
			);
			await expect(h.tick()).rejects.toThrow('ack lost');
			h.store.db.exec(
				'DROP TRIGGER lose_ack; UPDATE remotion_work SET expires=1',
			);
		};
		await abort('ACTIVE');
		const sealed = readFileSync(join(root, row.payload.object), 'utf8');
		expect(sealed).not.toContain(
			Buffer.from(a.subarray(0, 100)).toString('base64'),
		);
		expect(sealed).not.toContain(sha(b));
		rmSync(source, {recursive: true});
		expect(await h.tick(h.other)).toBe(true);
		expect(existsSync(restored)).toBe(false);
		expect(
			(await h.send('PATCH', uri, {action: 'restore'}, h.writer, 2)).status,
		).toBe(403);
		expect(
			(await h.send('PATCH', uri, {action: 'restore'}, h.reviewer, 2)).status,
		).toBe(200);
		await abort('RESTORED');
		expect(await h.tick(h.other)).toBe(true);
		expect(await (await h.send('GET', uri)).json()).toMatchObject({
			status: 'RESTORED',
			payload: {
				restored: row.payload.manifest,
				config: {frameHashes: input.frameHashes},
			},
		});
		expect(readdirSync(restored).sort()).toEqual([sha(a), sha(b)].sort());
		for (const frame of [a, b])
			expect(new Uint8Array(readFileSync(join(restored, sha(frame))))).toEqual(
				frame,
			);
		expect(h.store.getTenantUsageSummary('red').totalUnits).toBe(1);
		expect(existsSync(mediaPath(env.R09_MEDIA_ROOT, 'blue'))).toBe(false);
		writeFileSync(join(restored, sha(a)), 'changed');
		expect(
			(await h.send('PATCH', uri, {action: 'restore'}, h.reviewer, 4)).status,
		).toBe(200);
		expect(await h.tick()).toBe(true);
		expect(await (await h.send('GET', uri)).json()).toMatchObject({
			status: 'FAILED',
			payload: {failure: 'FRAME_DIGEST'},
		});
		expect(readdirSync(join(base, 'restored'))).toEqual([row.payload.manifest]);
	} finally {
		await h.close();
		rmSync(root, {recursive: true, force: true});
	}
});
test('media staging denies oversize, bad hashes, symlinks and unconfigured media before publication', async () => {
	const root = mkdtempSync(join(tmpdir(), 'r09-reject-')),
		env: Record<string, string> = local(root);
	const h = harness('R09-F17', env);
	try {
		const data = {...sample, includeMedia: true};
		expect((await h.send('POST', h.alias, data)).status).toBe(503);
		env.R09_MEDIA_ROOT = join(root, 'frames');
		const source = join(mediaPath(env.R09_MEDIA_ROOT, 'red'), 'source');
		mkdirSync(source, {recursive: true});
		const file = join(source, data.frameHashes[0]);
		for (const reason of ['FRAME_DIGEST', 'MEDIA_SIZE', 'INVALID_FRAME']) {
			if (reason === 'INVALID_FRAME') symlinkSync('/dev/null', file);
			else
				writeFileSync(
					file,
					new Uint8Array(reason === 'MEDIA_SIZE' ? maxMediaBytes + 1 : 12),
				);
			const row = (await (await h.send('POST', h.primary, data)).json()) as {
				id: string;
				payload: Snapshot;
			};
			expect(await h.tick()).toBe(true);
			expect(
				await (await h.send('GET', h.alias + '/' + row.id)).json(),
			).toMatchObject({status: 'FAILED', payload: {failure: reason}});
			expect(existsSync(join(root, row.payload.object))).toBe(false);
			rmSync(file);
		}
	} finally {
		await h.close();
		rmSync(root, {recursive: true, force: true});
	}
});
