import {z} from 'zod';
import {
	canonicalSha256,
	hmacSha256Sign,
	hmacSha256Verify,
	stableSerialize,
	assertSsrfSafeUrl,
} from '../database/r09_batch1_store';
import {DeliveryError, type Task, type Context, fail} from '../platform/domain';
import type {State} from './distributed_lambda_cloudrun_render_farm_schema';
const pool = z.strictObject({
	url: z.url(),
	key: z.string().min(32),
	kid: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
	spotHourlyMicroUsd: z.int().positive().max(100000000),
	armHourlyMicroUsd: z.int().positive().max(100000000),
});
export function config(c: Context, p: State) {
	const {job, tier} = p;
	const provider =
		job.provider === 'hybrid'
			? tier === 'spot_gpu'
				? 'gcp_cloudrun'
				: 'aws_lambda'
			: job.provider;
	const key = provider + ':' + job.region;
	const pools = z
		.record(z.string(), pool)
		.parse(JSON.parse(c.env.R09_FARM_POOLS ?? '{}'));
	if (!pools[key]) fail(503, 'OWN12_PROVIDER_UNAVAILABLE');
	const target = pools[key];
	const url = new URL(target.url);
	if (url.username || url.password || url.hash || url.search)
		fail(400, 'INVALID_POOL');
	if (
		!(
			c.env.R09_LOCAL_WORKERS === '1' &&
			url.protocol === 'http:' &&
			url.hostname === '127.0.0.1'
		)
	)
		assertSsrfSafeUrl(target.url);
	return {...target, provider};
}
const reply = z.strictObject({
	delivery: z.hash('sha256'),
	status: z.enum(['CHECKPOINTED', 'PREEMPTED', 'CANCELLED']),
	artifact: z.hash('sha256').nullable(),
	durationMs: z.int().nonnegative().max(30000),
});
export async function dispatch({ctx, row, delivery, signal}: Task<State>) {
	const state = row.payload;
	const {provider, key, kid, url, spotHourlyMicroUsd, armHourlyMicroUsd} =
		config(ctx, state);
	const chunk = state.chunks[state.completed.length];
	const action = row.status === 'CANCELLING' ? 'cancel' : 'execute';
	const body = stableSerialize({
		action,
		provider,
		delivery,
		tenant: ctx.tenant,
		jobId: ctx.id,
		compositionId: state.job.compositionId,
		region: state.job.region,
		memoryMb: state.job.memoryMb,
		codec: state.job.codec,
		chunk,
		tier: state.tier,
		chain: state.chain,
		artifacts: state.completed,
		expires: Date.now() + 30000,
	});
	const res = await fetch(url, {
		method: 'POST',
		body,
		headers: {
			'content-type': 'application/json',
			'x-ticket': hmacSha256Sign(body, key),
			'x-key-id': kid,
			'idempotency-key': delivery,
		},
		signal,
		redirect: 'error',
	});
	if (!res.ok) {
		await res.body?.cancel();
		throw new DeliveryError(
			'WORKER_' + res.status,
			res.status === 429 || res.status >= 500,
		);
	}
	const reader = res.body!.getReader();
	let raw = '';
	const decoder = new TextDecoder();
	for (;;) {
		const r = await reader.read();
		if (r.done) break;
		raw += decoder.decode(r.value, {stream: true});
		if (raw.length > 2048) {
			await reader.cancel();
			throw new DeliveryError('INVALID_RECEIPT', false);
		}
	}
	raw += decoder.decode();
	if (!hmacSha256Verify(raw, res.headers.get('x-receipt') ?? '', key))
		throw new DeliveryError('BAD_SIGNATURE', false);
	const ack = reply.parse(JSON.parse(raw));
	if (
		ack.delivery !== delivery ||
		(ack.status === 'CANCELLED') !== (action === 'cancel')
	)
		throw new DeliveryError('MISMATCH', false);
	const rate =
		state.tier === 'spot_gpu' ? spotHourlyMicroUsd : armHourlyMicroUsd;
	const p = {
		...state,
		microUsd: state.microUsd + Math.ceil((rate * ack.durationMs) / 3600000),
	};
	if (action === 'cancel') return {payload: p, status: 'CANCELLED', lane: null};
	if (ack.status === 'PREEMPTED') {
		if (state.tier !== 'spot_gpu') throw new DeliveryError('CAPACITY', true);
		p.tier = 'arm64_graviton';
		p.failovers++;
		return {payload: p, status: 'RESUMING', lane: ctx.id};
	}
	if (!ack.artifact) throw new DeliveryError('MISSING_ARTIFACT', false);
	p.completed = [...state.completed, ack.artifact];
	p.chain = canonicalSha256([state.chain, chunk, ack.artifact, delivery]);
	const done = p.completed.length === p.chunks.length;
	return {
		payload: p,
		status: done ? 'COMPLETED' : 'CHECKPOINTED',
		lane: done ? null : ctx.id,
	};
}
