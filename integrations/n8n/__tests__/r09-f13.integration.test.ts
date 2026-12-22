import {test, expect} from 'bun:test';
import {randomUUID} from 'node:crypto';
import {
	hmacSha256Verify,
	hmacSha256Sign,
	stableSerialize,
} from '../../../core/database/r09_batch1_store';
import {harness} from '../../../core/platform/domain-harness';
import {sample} from '../r03_cloudevents_durable_workflow_bridge_schema';
const key = randomUUID(),
	feedKey = randomUUID();
function setup() {
	const ids: string[] = [];
	let mode = 503;
	const target = Bun.serve({
		hostname: '127.0.0.1',
		port: 0,
		async fetch(req) {
			const raw = await req.text();
			const event = JSON.parse(raw);
			if (
				event.id !== req.headers.get('idempotency-key') ||
				req.headers.get('x-remotion-kid') !== 'v2' ||
				!hmacSha256Verify(
					raw,
					req.headers.get('x-remotion-signature') ?? '',
					key,
				)
			)
				return new Response(null, {status: 401});
			ids.push(event.id);
			return new Response(null, {status: mode});
		},
	});
	const input = {...sample, targetWebhookUrl: target.url.href};
	const h = harness('R09-F13', {
		R09_LOCAL_WORKERS: '1',
		R09_WEBHOOKS: JSON.stringify([
			{
				url: target.url.href,
				tenant: 'red',
				key,
				kid: 'v2',
				replyDomain: 'example.org',
				feedKey,
			},
		]),
	});
	return {
		h,
		ids,
		input,
		respond: (n: number) => {
			mode = n;
		},
		close: async () => {
			await h.close();
			await target.stop(true);
		},
	};
}
test('OWN-05 real delivery, transient error, crash before ack, expired lease and replay at receiver', async () => {
	const {h, ids, input, respond, close} = setup();
	try {
		const uri = await h.exercise(input);
		expect((await h.send('POST', h.alias, input)).status).toBe(409);
		expect((await h.send('DELETE', uri, null, h.admin, 1)).status).toBe(409);
		await Promise.all([h.tick(), h.tick(h.other)]);
		expect(ids.length).toBe(1);
		h.store.db.exec(
			"UPDATE remotion_work SET available=0; CREATE TRIGGER lost_ack BEFORE UPDATE ON remotion_cloudevents_outbox_f13 BEGIN SELECT RAISE(ABORT,'power loss'); END;",
		);
		respond(204);
		await expect(h.tick()).rejects.toThrow();
		expect(await h.tick(h.other)).toBe(false);
		h.store.db.exec('DROP TRIGGER lost_ack;UPDATE remotion_work SET expires=0');
		expect(await h.tick(h.other)).toBe(true);
		expect(new Set(ids).size).toBe(1);
		expect(ids.length).toBe(3);
		expect(await (await h.send('GET', uri)).json()).toMatchObject({
			status: 'DISPATCHED',
			payload: {receipts: [{kid: 'v2', status: 204}]},
		});
		expect(
			(await h.send('PATCH', uri, {action: 'replay'}, h.admin, 2)).status,
		).toBe(409);
		await h.archive(uri);
	} finally {
		await close();
	}
});
test('signed SKU revisions, reply routing, permanent errors, operator replay and blocked redirects', async () => {
	const {h, input, respond, close} = setup();
	try {
		const data = {
			...input,
			events: [
				{
					...sample.events[0],
					sku: {id: 'sku', version: 2, priceCents: 301},
					replyDomain: 'example.org',
				},
			],
		};
		const submit = (d: unknown) =>
			h.send('POST', h.alias, d, h.admin, 0, randomUUID(), {
				'x-feed-signature': hmacSha256Sign(
					stableSerialize(['red', d]),
					feedKey,
				),
			});
		expect((await h.send('POST', h.alias, data)).status).toBe(403);
		expect((await h.send('POST', h.alias, sample)).status).toBe(403);
		const uri =
			h.primary +
			'/' +
			((await (await submit(data)).json()) as {id: string}).id;
		expect(
			(
				await submit({
					...data,
					events: [{...data.events[0], eventKey: 'second'}],
				})
			).status,
		).toBe(409);
		respond(302);
		await h.tick();
		expect(await (await h.send('GET', uri)).json()).toMatchObject({
			status: 'DEAD_LETTER',
			payload: {error: 'HTTP_302'},
		});
		expect(
			(await h.send('PATCH', uri, {action: 'replay'}, h.writer, 2)).status,
		).toBe(403);
		expect(
			(await h.send('PATCH', uri, {action: 'replay'}, h.reviewer, 2)).status,
		).toBe(200);
		respond(200);
		await h.tick(h.other);
		expect(await (await h.send('GET', uri)).json()).toMatchObject({
			status: 'DISPATCHED',
		});
	} finally {
		await close();
	}
});
