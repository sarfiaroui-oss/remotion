import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {mkdir, mkdtemp, open, rename, rm, lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {z} from 'zod';
import {
	canonicalSha256,
	stableSerialize,
} from '../../core/database/r09_batch1_store';
import {DeliveryError} from '../../core/platform/domain';
import type {Snapshot} from './postgres_object_store_partitioning_backup_schema';

// Limit peak buffer and AES envelope memory per worker. Bulk callers must
// partition larger media into multiple snapshots.
export const maxMediaBytes = 4 * 1024 * 1024;
export const maxEnvelopeBytes = 12 * 1024 * 1024;
const envelope = z.strictObject({
	version: z.literal(1),
	manifest: z.string(),
	frames: z.array(z.string()).min(1).max(200),
});
function verify(data: Uint8Array, hash: string) {
	if (!data.length || createHash('sha256').update(data).digest('hex') !== hash)
		throw new DeliveryError('FRAME_DIGEST', false);
}
async function directory(path: string) {
	if (!(await lstat(path)).isDirectory())
		throw new DeliveryError('INVALID_MEDIA_DIRECTORY', false);
}
async function frame(parent: string, hash: string, limit: number) {
	const path = join(parent, hash);
	if (!(await lstat(path)).isFile())
		throw new DeliveryError('INVALID_FRAME', false);
	const handle = await open(
		path,
		constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
	);
	try {
		const info = await handle.stat();
		if (!info.isFile() || info.size < 1 || info.size > limit)
			throw new DeliveryError('MEDIA_SIZE', false);
		const data = new Uint8Array(info.size);
		for (let offset = 0; offset < data.length; ) {
			const {bytesRead} = await handle.read(
				data,
				offset,
				data.length - offset,
				offset,
			);
			if (!bytesRead) throw new DeliveryError('TRUNCATED_FRAME', false);
			offset += bytesRead;
		}
		verify(data, hash);
		return data;
	} finally {
		await handle.close();
	}
}
export function mediaPath(root: string, tenant: string) {
	return join(root, canonicalSha256(tenant));
}
export async function purgeMedia(root: string, tenant: string, p: Snapshot) {
	const base = mediaPath(root, tenant),
		parent = join(base, 'restored');
	try {
		await directory(base);
		await directory(parent);
		await rm(join(parent, p.manifest), {recursive: true, force: true});
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
	}
}
export async function pack(
	root: string,
	tenant: string,
	p: Snapshot,
	raw: string,
	signal: AbortSignal,
) {
	const base = mediaPath(root, tenant),
		source = join(base, 'source');
	await directory(base);
	await directory(source);
	const frames: string[] = [];
	let remaining = maxMediaBytes;
	for (const hash of new Set(p.config.frameHashes)) {
		signal.throwIfAborted();
		const data = await frame(source, hash, remaining);
		remaining -= data.length;
		frames.push(Buffer.from(data.buffer).toString('base64'));
	}
	return stableSerialize({version: 1, manifest: raw, frames});
}
async function syncDirectory(path: string) {
	const handle = await open(
		path,
		constants.O_DIRECTORY | constants.O_RDONLY | constants.O_NOFOLLOW,
	);
	try {
		await handle.sync();
	} finally {
		await handle.close();
	}
}
export async function unpack(
	root: string,
	tenant: string,
	p: Snapshot,
	raw: string,
	recovered: string,
	signal: AbortSignal,
) {
	const hashes = Array.from(new Set(p.config.frameHashes));
	const decoded = envelope.safeParse(JSON.parse(recovered));
	if (
		!decoded.success ||
		decoded.data.manifest !== raw ||
		decoded.data.frames.length !== hashes.length
	)
		throw new DeliveryError('CORRUPT_MANIFEST', false);
	let remaining = maxMediaBytes;
	const media = decoded.data.frames.map((text, i) => {
		const data = Buffer.from(text, 'base64');
		if (data.length > remaining || text !== data.toString('base64'))
			throw new DeliveryError('MEDIA_SIZE', false);
		remaining -= data.length;
		const view = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
		verify(view, hashes[i]);
		return view;
	});
	if (p.operation !== 'restore') return;
	const base = mediaPath(root, tenant),
		parent = join(base, 'restored'),
		dest = join(parent, p.manifest);
	await mkdir(base, {mode: 0o700, recursive: true});
	await directory(base);
	await mkdir(parent, {mode: 0o700, recursive: true});
	await directory(parent);
	const temp = await mkdtemp(join(parent, '.restore-'));
	try {
		for (const [i, hash] of hashes.entries()) {
			signal.throwIfAborted();
			const file = await open(join(temp, hash), 'wx', 0o600);
			try {
				await file.writeFile(media[i]);
				await file.sync();
			} finally {
				await file.close();
			}
		}
		signal.throwIfAborted();
		try {
			await syncDirectory(temp);
			await rename(temp, dest);
		} catch (e) {
			if (
				!['ENOTEMPTY', 'EEXIST'].includes(
					(e as NodeJS.ErrnoException).code ?? '',
				)
			)
				throw e;
			// A prior worker may have committed files before losing its WAL lease.
			// Confirm the complete destination before accepting it as an idempotent retry.
			await directory(dest);
			for (const [i, hash] of hashes.entries())
				await frame(dest, hash, media[i].length);
		}
		await syncDirectory(parent);
	} finally {
		await rm(temp, {recursive: true, force: true});
	}
}
