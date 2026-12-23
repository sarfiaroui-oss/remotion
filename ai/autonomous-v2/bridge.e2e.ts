// Run on the integrated #17 + #39 tree with bun test ./ai/autonomous-v2/bridge.e2e.ts
import {expect, test} from 'bun:test';
import {randomUUID} from 'node:crypto';
import {
	hmacSha256Verify,
	stableSerialize,
} from '../../core/database/r09_batch1_store';
import {harness} from '../../core/platform/domain-harness';
import {sample} from './self_optimizing_autonomous_domain_agent_v2_schema';

test('a committed outbox entry survives a lost acknowledgement and reaches the HTTP receiver once', async () => {
	const key = randomUUID(),
		signingKey = randomUUID();
	const deliveries: string[] = [];
	const receiver = Bun.serve({
		hostname: '127.0.0.1',
		port: 0,
		async fetch(req) {
			const raw = await req.text();
			if (
				!hmacSha256Verify(
					raw,
					req.headers.get('x-remotion-signature') ?? '',
					key,
				)
			)
				return new Response(null, {status: 403});
			const event = JSON.parse(raw);
			const {signature, ...grant} = event.data.payload;
			if (
				event.tenantid !== grant.tenant ||
				event.subject !== grant.run ||
				!hmacSha256Verify(stableSerialize(grant), signature, signingKey)
			)
				return new Response(null, {status: 403});
			deliveries.push(raw);
			return new Response(null, {status: 204});
		},
	});
	const target = new URL('/r03/bulk', receiver.url).href;
	const out = harness('R09-F13', {
		R09_LOCAL_WORKERS: '1',
		R09_WEBHOOKS: JSON.stringify([
			{
				tenant: 'red',
				url: target,
				key,
				kid: 'provider',
				replyDomain: null,
				feedKey: null,
			},
		]),
	});
	const agent = harness('R09-F35', {
		R09_LOCAL_WORKERS: '1',
		R09_AGENT_LIMITS: '{"red":70000}',
		R09_AGENT_BRIDGES: JSON.stringify({
			red: {
				origin: new URL(out.alias).origin,
				actor: 'sam',
				apiKey: out.writer,
				signingKey,
				kid: 'planner',
				target,
			},
		}),
	});
	try {
		const record = (await (
			await agent.send('POST', agent.primary, {
				...sample,
				bulkVideoCount: 10000,
				budgetCents: 70000,
			})
		).json()) as {id: string};
		const uri = agent.alias + '/' + record.id;
		expect(
			(await agent.send('PATCH', uri, {decision: 'approve'}, agent.reviewer, 1))
				.status,
		).toBe(200);
		for (let n = 0; n < 4; n++) expect(await agent.tick()).toBe(true);
		expect(await out.tick()).toBe(false);
		// Abort only the local acknowledgement after F13 has committed.
		agent.store.db.exec(
			"CREATE TRIGGER lose_ack BEFORE UPDATE ON remotion_autonomous_agent_runs_f35 WHEN NEW.status='HANDED_OFF' BEGIN SELECT RAISE(ABORT,'lost ack'); END;",
		);
		await expect(agent.tick()).rejects.toThrow('lost ack');
		expect(out.store.getTenantUsageSummary('red').totalUnits).toBe(1);
		agent.store.db.exec(
			'DROP TRIGGER lose_ack; UPDATE remotion_work SET expires=1',
		);
		expect(await agent.tick(agent.other)).toBe(true);
		expect(await agent.tick()).toBe(false);
		const state = (await (await agent.send('GET', uri)).json()) as {
			payload: {handoff: {id: string}};
		};
		expect(state).toMatchObject({
			status: 'HANDED_OFF',
			payload: {spent: 70000, failure: null},
		});
		expect(await out.tick(out.other)).toBe(true);
		expect(await out.tick()).toBe(false);
		expect(out.store.getTenantUsageSummary('red').totalUnits).toBe(1);
		expect(agent.store.getTenantUsageSummary('red').totalUnits).toBe(1);
		expect(deliveries).toHaveLength(1);
		expect(JSON.parse(deliveries[0])).toMatchObject({
			actorid: 'sam',
			type: 'com.atelier.r09.bulk.approved.v1',
			data: {
				payload: {
					count: 10000,
					reservedCents: 70000,
					reviewer: 'jules',
					tenant: 'red',
					run: record.id,
				},
			},
		});
		const event = out.primary + '/' + state.payload.handoff.id;
		expect(await (await out.send('GET', event)).json()).toMatchObject({
			status: 'DISPATCHED',
			payload: {receipts: [{status: 204}]},
		});
		expect((await out.send('GET', event, null, out.outsider)).status).toBe(404);
		for (const h of [out, agent])
			expect(h.store.verifyAuditChain('red').valid).toBe(true);
	} finally {
		await agent.close();
		await out.close();
		await receiver.stop(true);
	}
});
