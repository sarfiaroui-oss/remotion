import {z} from 'zod';
import {
	canonicalSha256,
	R09EntityRepository,
} from '../database/r09_batch1_store';
import {defineDomain, fail, operator} from '../platform/domain';
import {
	config,
	dispatch,
} from './distributed_lambda_cloudrun_render_farm_adapter';
import {
	Farm,
	plan,
	sample,
	type State,
} from './distributed_lambda_cloudrun_render_farm_schema';
export default defineDomain<State>({
	event: 'com.atelier.r09.distributed_lambda_cloudrun_render_farm.v1',
	repo: (s) => new R09EntityRepository<State>(s, 'remotion_core_f01_state_f01'),
	schema: Farm,
	create(c, data) {
		const {job, chunks} = plan(data);
		const payload: State = {
			job,
			chunks,
			completed: [],
			chain: canonicalSha256([c.tenant, c.id, job]),
			tier: job.workload === 'gpu' ? 'spot_gpu' : 'arm64_graviton',
			microUsd: 0,
			failovers: 0,
			failure: null,
		};
		config(c, payload);
		if (job.provider === 'hybrid')
			config(c, {...payload, tier: 'arm64_graviton'});
		return {payload, status: 'QUEUED', lane: c.id};
	},
	edit(c, row, data) {
		operator(c);
		const {action} = z
			.strictObject({action: z.enum(['cancel', 'resume'])})
			.parse(data);
		if (
			['CANCELLED', 'COMPLETED'].includes(row.status) ||
			(action === 'resume' && row.status !== 'FAILED')
		)
			fail(409, 'INVALID_TRANSITION');
		return {
			payload: {...row.payload, failure: null},
			status: action === 'cancel' ? 'CANCELLING' : 'RESUMING',
			lane: c.id,
		};
	},
	archive(c, r) {
		if (!['CANCELLED', 'COMPLETED'].includes(r.status))
			fail(409, 'CANCEL_FIRST');
	},
	perform: dispatch,
	exhausted: (row, reason) => ({
		payload: {...row.payload, failure: reason},
		status: row.status === 'CANCELLING' ? 'CANCEL_FAILED' : 'FAILED',
		lane: null,
	}),
	ui: {
		browser: 'core/distributed/domain.e2e.ts',
		description:
			'Choose a pinned worker pool and inclusive frame ranges. Refresh for checkpoint hashes, preemptions and cost in micro-USD.',
		sample,
		actions: {Cancel: {action: 'cancel'}, Resume: {action: 'resume'}},
	},
});
