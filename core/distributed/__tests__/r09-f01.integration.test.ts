import {test, expect} from 'bun:test';
import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	hmacSha256Sign,
	hmacSha256Verify,
} from '../../database/r09_batch1_store';
import {harness} from '../../platform/domain-harness';
import {sample} from '../distributed_lambda_cloudrun_render_farm_schema';
import {pools} from '../test-pools';
test('OWN-12 signed dispatch, lost response replay, exclusive lease, preemption and checkpoints', async () => {
	const key = randomUUID(),
		keys: string[] = [],
		tiers: string[] = [];
	const receiver = Bun.serve({
		hostname: '127.0.0.1',
		port: 0,
		async fetch(req) {
			const text = await req.text();
			if (!hmacSha256Verify(text, req.headers.get('x-ticket') ?? '', key))
				return new Response(null, {status: 403});
			const {delivery, tier, chunk, expires} = JSON.parse(text);
			if (expires <= Date.now()) return new Response(null, {status: 401});
			keys.push(delivery);
			tiers.push(tier);
			if (keys.length === 1) return new Response(null, {status: 503});
			const raw = JSON.stringify({
				delivery,
				status: tier === 'spot_gpu' ? 'PREEMPTED' : 'CHECKPOINTED',
				durationMs: 500,
				artifact: tier === 'spot_gpu' ? null : canonicalSha256(chunk),
			});
			return new Response(raw, {
				headers: {'x-receipt': hmacSha256Sign(raw, key)},
			});
		},
	});
	const h = harness('R09-F01', pools(receiver.url.href, key));
	try {
		const uri = await h.exercise(sample);
		await Promise.all([h.tick(), h.tick(h.other)]);
		expect(keys).toHaveLength(1);
		h.store.db.exec('UPDATE remotion_work SET available=0');
		for (const db of [h.other, h.store, h.other])
			expect(await h.tick(db)).toBe(true);
		expect(keys[0]).toBe(keys[1]);
		expect(tiers).toEqual([
			'spot_gpu',
			'spot_gpu',
			'arm64_graviton',
			'arm64_graviton',
		]);
		expect(await (await h.send('GET', uri)).json()).toMatchObject({
			status: 'COMPLETED',
			version: 4,
			payload: {microUsd: 70, failovers: 1},
		});
		expect(await h.tick()).toBe(false);
		await h.archive(uri);
	} finally {
		await receiver.stop(true);
		await h.close();
	}
});
test('bad receipt fails closed, operator can resume and cancel, stale acknowledgement is fenced', async () => {
	const key = randomUUID();
	const receiver = Bun.serve({
		hostname: '127.0.0.1',
		port: 0,
		async fetch(req) {
			const {action, delivery} = (await req.json()) as {
				action: string;
				delivery: string;
			};
			const raw = JSON.stringify({
				delivery,
				status: 'CANCELLED',
				durationMs: 0,
				artifact: null,
			});
			return new Response(raw, {
				headers: {
					'x-receipt':
						action === 'cancel' ? hmacSha256Sign(raw, key) : 'unsigned',
				},
			});
		},
	});
	const h = harness('R09-F01', pools(receiver.url.href, key));
	try {
		const created = (await (
			await h.send('POST', h.primary, sample)
		).json()) as {id: string};
		const uri = h.primary + '/' + created.id;
		expect((await h.send('DELETE', uri, null, h.admin, 1)).status).toBe(409);
		await h.tick();
		expect(
			(await h.send('PATCH', uri, {action: 'resume'}, h.writer, 2)).status,
		).toBe(403);
		expect(
			(await h.send('PATCH', uri, {action: 'resume'}, h.admin, 2)).status,
		).toBe(200);
		expect(
			(await h.send('PATCH', uri, {action: 'cancel'}, h.admin, 3)).status,
		).toBe(200);
		await h.tick();
		expect(await (await h.send('GET', uri)).json()).toMatchObject({
			status: 'CANCELLED',
		});
	} finally {
		await receiver.stop(true);
		await h.close();
	}
});
