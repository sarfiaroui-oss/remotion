import {test, expect} from 'bun:test';
import {randomUUID} from 'node:crypto';
import {
	hmacSha256Sign,
	hmacSha256Verify,
	stableSerialize,
} from '../../../core/database/r09_batch1_store';
import {harness} from '../../../core/platform/domain-harness';
import {
	localPlan,
	sample,
} from '../self_optimizing_autonomous_domain_agent_v2_schema';
const limits = {R09_AGENT_LIMITS: '{"red":7}'};
test('independent approval, lease recovery, deterministic QA and signed result', async () => {
	const h = harness('R09-F35', limits);
	try {
		const uri = await h.exercise(sample);
		expect(await h.tick()).toBe(false);
		for (const [role, status] of [
			[h.writer, 403],
			[h.admin, 403],
			[h.reviewer, 200],
		] as const)
			expect(
				(await h.send('PATCH', uri, {decision: 'approve'}, role, 1)).status,
			).toBe(status);
		h.store.db.exec("UPDATE remotion_work SET token='lost-worker',expires=1");
		for (const db of [h.other, h.store, h.other, h.store])
			expect(await h.tick(db)).toBe(true);
		const r = (await (await h.send('GET', uri)).json()) as {
			status: string;
			payload: {spent: number; output: string};
		};
		expect(r.status).toBe('COMPLETED');
		expect(r.payload.spent).toBe(7);
		const {signature, ...manifest} = JSON.parse(r.payload.output);
		expect(
			hmacSha256Verify(stableSerialize(manifest), signature, h.secret),
		).toBe(true);
		expect(manifest.content).toContain('remotion');
		await h.archive(uri);
	} finally {
		await h.close();
	}
});
test('two concurrent approvals cannot exceed a tenant budget and cancellation cannot refund', async () => {
	const h = harness('R09-F35', limits);
	try {
		const urls = await Promise.all(
			[h.primary, h.alias].map(
				async (url) =>
					url +
					'/' +
					((await (await h.send('POST', url, sample)).json()) as {id: string})
						.id,
			),
		);
		const approvals = await Promise.all(
			urls.map((url) =>
				h.send('PATCH', url, {decision: 'approve'}, h.reviewer, 1),
			),
		);
		const win = approvals.findIndex((r) => r.status === 200);
		expect(approvals.map((r) => r.status).sort()).toEqual([200, 429]);
		await h.tick();
		const cancelled = await h.send(
			'PATCH',
			urls[win],
			{decision: 'cancel'},
			h.reviewer,
			3,
		);
		expect(await cancelled.json()).toMatchObject({
			status: 'ROLLED_BACK',
			payload: {history: [{compensated: true}], output: null},
		});
		expect(await h.tick()).toBe(false);
		expect(
			(
				await h.send(
					'PATCH',
					urls[1 - win],
					{decision: 'approve'},
					h.reviewer,
					1,
				)
			).status,
		).toBe(429);
		expect(
			(
				await h.send(
					'PATCH',
					urls[1 - win],
					{decision: 'reject'},
					h.reviewer,
					1,
				)
			).status,
		).toBe(200);
	} finally {
		await h.close();
	}
});
test('bounded fallback and compensation on QA regression, bulk gate fails closed', async () => {
	const h = harness('R09-F35', limits);
	try {
		const create = async (data: unknown) =>
			(await (await h.send('POST', h.primary, data)).json()) as {
				id: string;
				payload: {degraded: boolean};
			};
		const local = await create({
			goal: 'A launch',
			budgetCents: 100,
			maxOutputBytes: 5,
		});
		expect(local.payload.degraded).toBe(true);
		const uri = h.alias + '/' + local.id;
		await h.send('PATCH', uri, {decision: 'approve'}, h.reviewer, 1);
		for (let n = 0; n < 3; n++) await h.tick();
		expect(await (await h.send('GET', uri)).json()).toMatchObject({
			status: 'ROLLED_BACK',
			payload: {failure: 'QA_REGRESSION', output: null},
		});
		const bulk = await create({
			...sample,
			bulkVideoCount: 100,
			budgetCents: 900,
		});
		expect(
			(
				await h.send(
					'PATCH',
					h.primary + '/' + bulk.id,
					{decision: 'approve'},
					h.reviewer,
					1,
				)
			).status,
		).toBe(503);
	} finally {
		await h.close();
	}
});
test('an authenticated planner can propose steps but cannot execute them', async () => {
	const key = randomUUID();
	const server = Bun.serve({
		hostname: '127.0.0.1',
		port: 0,
		async fetch(req) {
			const request = await req.text();
			if (!hmacSha256Verify(request, req.headers.get('x-signature') ?? '', key))
				return new Response(null, {status: 401});
			const raw = JSON.stringify({
				id: JSON.parse(request).id,
				steps: localPlan,
			});
			return new Response(raw, {
				headers: {
					'x-signature': hmacSha256Sign(raw, key),
					'content-length': String(raw.length),
				},
			});
		},
	});
	const h = harness('R09-F35', {
		...limits,
		R09_PLANNER_URL: server.url.href,
		R09_PLANNER_KEY: key,
		R09_LOCAL_WORKERS: '1',
	});
	try {
		const r = (await (
			await h.send('POST', h.primary, {goal: 'Launch', budgetCents: 100})
		).json()) as {id: string};
		expect(await h.tick()).toBe(true);
		expect(await h.tick()).toBe(false);
		expect(
			await (await h.send('GET', h.alias + '/' + r.id)).json(),
		).toMatchObject({
			status: 'PENDING_APPROVAL',
			payload: {degraded: false, reserved: 7},
		});
	} finally {
		await server.stop(true);
		await h.close();
	}
});
