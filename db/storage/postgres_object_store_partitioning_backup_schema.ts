import {z} from 'zod';
import {canonicalSha256} from '../../core/database/r09_batch1_store';
import {fail} from '../../core/platform/domain';
export const PartitionCatalogStatusSchema = z.enum([
	'BACKING_UP',
	'ACTIVE',
	'RESTORING',
	'RESTORED',
	'FAILED',
	'PURGING',
	'PURGED',
]);
export const input = z.strictObject({
	tableName: z.string().regex(/^[a-z][a-z0-9_]{0,30}$/),
	timeRangeBucket: z.string().regex(/^20[0-9]{2}-(0[1-9]|1[0-2])$/),
	shardCount: z.int().min(4).max(256).default(32),
	retentionDays: z.int().min(7).max(3650).default(90),
	region: z.enum(['eu-central-1', 'eu-west-1', 'us-east-1', 'us-west-2']),
	objectStoreBucket: z.string().regex(/^[a-z][a-z0-9-]{2,62}$/),
	cacheTtlSeconds: z.int().min(0).max(3600).default(60),
	includeMedia: z.boolean().optional(),
	frameHashes: z.array(z.hash('sha256')).min(1).max(200),
});
export const policies = z.record(
	z.string(),
	z.strictObject({
		region: input.shape.region,
		bucket: input.shape.objectStoreBucket,
		residency: z.enum(['EU_ONLY', 'US_ONLY', 'GLOBAL']),
		kid: z.string().regex(/^[a-z0-9-]{1,40}$/),
		keys: z.record(z.string(), z.string().min(32)),
		driver: z.enum(['s3', 'disk']),
		minimumDays: z.int().min(7).max(3650),
		kmsKey: z.string().min(1).nullable(),
	}),
);
export const state = z.strictObject({
	config: input,
	shard: z.int().nonnegative(),
	created: z.iso.datetime(),
	retainUntil: z.iso.datetime(),
	kid: z.string(),
	object: z.string(),
	manifest: z.hash('sha256'),
	bytes: z.int().nonnegative(),
	restored: z.hash('sha256').nullable(),
	failure: z.string().nullable(),
	operation: z.enum(['backup', 'restore', 'purge']),
});
export type Snapshot = z.infer<typeof state>;
export function shard(tenant: string, count: number) {
	return parseInt(canonicalSha256(tenant).slice(0, 8), 16) % count;
}
export function range(start: number, length: number, size: number) {
	if (
		![start, length, size].every(Number.isSafeInteger) ||
		start < 0 ||
		length <= 0 ||
		length > 65536 ||
		start + length > size
	)
		fail(416, 'OUT_OF_RANGE');
	return {start, end: start + length};
}
export const sample = {
	tableName: 'frames',
	timeRangeBucket: '2026-12',
	region: 'eu-central-1',
	objectStoreBucket: 'r09-frames',
	frameHashes: [canonicalSha256('first frame')],
};
