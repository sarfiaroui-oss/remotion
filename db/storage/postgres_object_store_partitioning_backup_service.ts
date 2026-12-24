import {z} from 'zod';
import {canonicalSha256} from '../../core/database/r09_batch1_store';
import {R09Batch4EntityRepository} from '../../core/database/r09_batch4_store';
import {defineDomain, fail, operator} from '../../core/platform/domain';
import {
	material,
	policy,
	transfer,
} from './postgres_object_store_partitioning_backup_adapter';
import {
	input,
	state,
	shard,
	sample,
	type Snapshot,
} from './postgres_object_store_partitioning_backup_schema';
export default defineDomain<Snapshot>({
	event: 'com.atelier.r09.postgres_object_store_partitioning_backup.v1',
	repo: (s) =>
		new R09Batch4EntityRepository<Snapshot>(
			s,
			'remotion_storage_partition_catalog_f17',
		),
	schema: state,
	create(c, data) {
		const config = input.parse(data),
			p = policy(c, config);
		const created = new Date().toISOString();
		const partial = {
			config,
			created,
			shard: shard(c.tenant, config.shardCount),
			retainUntil: new Date(
				Date.parse(created) + config.retentionDays * 86400000,
			).toISOString(),
		};
		const manifest = canonicalSha256(material(c.tenant, c.id, partial));
		return {
			status: 'BACKING_UP',
			lane: p.bucket,
			payload: {
				...partial,
				kid: p.kid,
				manifest,
				object: canonicalSha256(c.tenant) + '/' + manifest + '.json',
				bytes: 0,
				restored: null,
				failure: null,
				operation: 'backup',
			},
		};
	},
	edit(c, row, data) {
		operator(c);
		const {action} = z
			.strictObject({action: z.enum(['restore', 'retry', 'purge'])})
			.parse(data);
		const p = row.payload;
		if (
			action === 'retry'
				? row.status !== 'FAILED'
				: !['ACTIVE', 'RESTORED'].includes(row.status)
		)
			fail(409, 'INVALID_TRANSITION');
		if (action === 'purge' && Date.parse(p.retainUntil) > Date.now())
			fail(409, 'RETENTION_ACTIVE');
		const operation = action === 'retry' ? p.operation : action;
		return {
			status:
				operation === 'restore'
					? 'RESTORING'
					: operation === 'purge'
						? 'PURGING'
						: 'BACKING_UP',
			lane: p.config.objectStoreBucket,
			payload: {...p, operation, restored: null, failure: null},
		};
	},
	archive(c, r) {
		if (!['ACTIVE', 'RESTORED', 'PURGED'].includes(r.status))
			fail(409, 'IN_PROGRESS');
	},
	perform: transfer,
	exhausted: (row, failure) => ({
		status: 'FAILED',
		lane: null,
		payload: {...row.payload, failure},
	}),
	ui: {
		browser: 'db/storage/domain.e2e.ts',
		sample,
		actions: {
			Restore: {action: 'restore'},
			Retry: {action: 'retry'},
			Purge: {action: 'purge'},
		},
		description:
			'Archive a frame manifest. Set includeMedia to true for up to 4 MiB of staged frames per snapshot. Check the retention deadline, shard, byte count and verified restore digest before purge.',
	},
});
