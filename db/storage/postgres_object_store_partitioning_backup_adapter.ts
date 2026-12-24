import {randomUUID} from 'node:crypto';
import {link, open, readFile, rm, mkdir, stat} from 'node:fs/promises';
import {join} from 'node:path';
import {S3Client} from 'bun';
import {
	canonicalSha256,
	stableSerialize,
	aes256GcmDecrypt,
	aes256GcmEncrypt,
} from '../../core/database/r09_batch1_store';
import {
	DeliveryError,
	fail,
	type Context,
	type Task,
} from '../../core/platform/domain';
import {maxEnvelopeBytes, pack, unpack, purgeMedia} from './media-archive';
import {catalog} from './postgres';
import {
	policies,
	range,
	type Snapshot,
} from './postgres_object_store_partitioning_backup_schema';
export function policy(c: Context, config: Snapshot['config']) {
	const p = policies.parse(JSON.parse(c.env.R09_STORAGE ?? '{}'))[c.tenant];
	if (
		!p ||
		config.objectStoreBucket !== p.bucket ||
		config.region !== p.region ||
		config.retentionDays < p.minimumDays ||
		(p.residency !== 'GLOBAL' &&
			!p.region.startsWith(p.residency.slice(0, 2).toLowerCase() + '-'))
	)
		fail(403, 'PLACEMENT_DENIED');
	if (
		(config.includeMedia && !c.env.R09_MEDIA_ROOT) ||
		!Object.hasOwn(p.keys, p.kid) ||
		!p.keys[p.kid] ||
		(p.driver === 's3' && !p.kmsKey) ||
		(p.driver === 'disk' && !c.env.R09_STORAGE_ROOT)
	)
		fail(503, 'STORAGE_CONFIG');
	return p;
}
export function material(
	tenant: string,
	id: string,
	s: Pick<Snapshot, 'config' | 'created' | 'shard' | 'retainUntil'>,
) {
	return stableSerialize({
		tenant,
		id,
		shard: s.shard,
		config: s.config,
		created: s.created,
		retainUntil: s.retainUntil,
	});
}
export async function transfer({ctx, row, signal}: Task<Snapshot>) {
	const p = row.payload,
		settings = policy(ctx, p.config),
		secret = settings.keys[p.kid];
	if (!Object.hasOwn(settings.keys, p.kid) || !secret)
		throw new DeliveryError('KEY_UNAVAILABLE', true);
	const raw = material(ctx.tenant, ctx.id, p);
	const path = canonicalSha256(ctx.tenant) + '/' + p.manifest + '.json';
	if (p.object !== path || p.manifest !== canonicalSha256(raw))
		throw new DeliveryError('IDENTITY_MISMATCH', false);
	const media = ctx.env.R09_MEDIA_ROOT ?? '';
	const root = ctx.env.R09_STORAGE_ROOT ?? '';
	const file = join(root, path);
	const s3 =
		settings.driver === 's3'
			? new S3Client({
					bucket: settings.bucket,
					region: settings.region,
					retry: 0,
				}).file(path)
			: null;
	const terminal = (payload: Snapshot, status: string) => ({
		status,
		payload,
		lane: null,
	});
	if (p.operation === 'purge') {
		if (Date.parse(p.retainUntil) > Date.now())
			throw new DeliveryError('RETENTION_ACTIVE', false);
		if (p.config.includeMedia) await purgeMedia(media, ctx.tenant, p);
		if (s3) await s3.delete();
		else await rm(file, {force: true});
		if (ctx.env.R09_POSTGRES)
			await catalog(ctx.env.R09_POSTGRES, ctx.tenant, p, null);
		return terminal({...p, bytes: 0, restored: null}, 'PURGED');
	}
	if (
		p.operation === 'backup' &&
		!(s3 ? await s3.exists() : await Bun.file(file).exists())
	) {
		const plaintext = p.config.includeMedia
			? await pack(media, ctx.tenant, p, raw, signal)
			: raw;
		const encrypted = stableSerialize(aes256GcmEncrypt(plaintext, secret));
		if (s3) {
			// Never overwrite an earlier snapshot, including after a lost acknowledgement.
			const url = s3.presign({method: 'PUT', expiresIn: 60});
			const res = await fetch(url, {
				method: 'PUT',
				body: encrypted,
				headers: {
					'If-None-Match': '*',
					'Cache-Control': p.config.cacheTtlSeconds
						? 'private, max-age=' +
							p.config.cacheTtlSeconds +
							', must-revalidate'
						: 'no-store',
				},
				signal,
				redirect: 'error',
			});
			if (!res.ok && res.status !== 412)
				throw new DeliveryError('UPLOAD_REJECTED', true);
		} else {
			await mkdir(join(root, canonicalSha256(ctx.tenant)), {
				recursive: true,
				mode: 0o700,
			});
			const temp = file + '.' + randomUUID();
			try {
				const handle = await open(temp, 'wx', 0o600);
				try {
					await handle.writeFile(encrypted);
					await handle.sync();
				} finally {
					await handle.close();
				}
				try {
					await link(temp, file);
				} catch (e) {
					if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
				}
			} finally {
				await rm(temp, {force: true});
			}
		}
	}
	const size = s3 ? (await s3.stat()).size : (await stat(file)).size;
	if (!Number.isSafeInteger(size) || size < 1 || size > maxEnvelopeBytes)
		throw new DeliveryError('OBJECT_SIZE', false);
	const {start, end} = p.config.includeMedia
		? {start: 0, end: size}
		: range(0, size, size);
	let text: string;
	if (s3) {
		const res = await fetch(s3.presign({method: 'GET', expiresIn: 60}), {
			headers: {Range: 'bytes=' + start + '-' + (end - 1)},
			signal,
			redirect: 'error',
		});
		const h = res.headers;
		const until = Date.parse(
			h.get('x-amz-object-lock-retain-until-date') ?? '',
		);
		if (
			res.status !== 206 ||
			res.headers.has('content-encoding') ||
			h.get('content-range') !== 'bytes 0-' + (size - 1) + '/' + size ||
			Number(h.get('content-length')) !== size ||
			h.get('x-amz-server-side-encryption') !== 'aws:kms' ||
			h.get('x-amz-server-side-encryption-aws-kms-key-id') !==
				settings.kmsKey ||
			h.get('x-amz-object-lock-mode') !== 'COMPLIANCE' ||
			!(until >= Date.parse(p.retainUntil))
		)
			throw new DeliveryError('IMMUTABILITY_UNPROVEN', false);
		text = await res.text();
	} else text = (await readFile(file)).subarray(start, end).toString('utf8');
	let recovered: string;
	try {
		recovered = aes256GcmDecrypt(JSON.parse(text), secret);
	} catch {
		throw new DeliveryError('CORRUPT_OBJECT', false);
	}
	if (p.config.includeMedia)
		await unpack(media, ctx.tenant, p, raw, recovered, signal);
	else if (raw !== recovered)
		throw new DeliveryError('CORRUPT_MANIFEST', false);
	if (ctx.env.R09_POSTGRES)
		await catalog(ctx.env.R09_POSTGRES, ctx.tenant, p, raw);
	else if (s3) throw new DeliveryError('POSTGRES_REQUIRED', true);
	return terminal(
		{
			...p,
			bytes: size,
			restored: p.operation === 'restore' ? canonicalSha256(raw) : null,
		},
		p.operation === 'restore' ? 'RESTORED' : 'ACTIVE',
	);
}
