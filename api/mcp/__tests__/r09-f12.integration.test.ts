import {expect, test} from 'bun:test';
import {randomUUID} from 'node:crypto';
import {
	hmacSha256Sign,
	hmacSha256Verify,
} from '../../../core/database/r09_batch1_store';
import {harness} from '../../../core/platform/domain-harness';
import {issuer} from '../issuer-fixture';
import {sample} from '../typed_mcp_server_tool_schema_contract_schema';
const cap = (token: string) => ({'x-r09-capability': token});
test('OWN-20 mandatory signature, audience, expiry, nonce and request binding under contention', async () => {
	const {issue, env} = issuer(),
		h = harness('R09-F12', env),
		token = issue(sample);
	try {
		const submit = (s: string) =>
			h.send('POST', h.primary, sample, h.admin, 0, randomUUID(), cap(s));
		for (const t of [
			'',
			token.slice(1),
			issue(sample, {exp: 1}),
			issue(sample, {iat: 4102444800}),
			issue(sample, {sub: 'guest'}),
			issue(sample, {aud: 'R38'}),
			issue(sample, {tenant: 'blue'}),
			issue(sample, {scope: 'tools:export'}),
			issue(sample, {request: 'a'.repeat(64)}),
		])
			expect((await submit(t)).status).toBe(403);
		const uri = await h.exercise(sample, cap(token));
		expect((await submit(token)).status).toBe(409);
		expect(await (await h.send('GET', uri)).json()).toMatchObject({
			status: 'EXECUTED',
		});
		expect(
			JSON.stringify(await (await h.send('GET', uri)).json()),
		).not.toContain(token);
		await h.archive(uri);
	} finally {
		await h.close();
	}
});
test('independent operator review, signed HTTP dispatch and no repeat execution', async () => {
	const {issue, env} = issuer(),
		key = randomUUID();
	let count = 0;
	const gateway = Bun.serve({
		hostname: '127.0.0.1',
		port: 0,
		async fetch(req) {
			const body = await req.text();
			if (!hmacSha256Verify(body, req.headers.get('x-signature') ?? '', key))
				return new Response(null, {status: 403});
			const {id, authorization} = JSON.parse(body);
			if (authorization.review.reviewer !== 'jules')
				return new Response(null, {status: 403});
			count++;
			const raw = JSON.stringify({
				id,
				jsonrpc: '2.0',
				result: {content: [{type: 'text', text: 'accepted'}]},
			});
			return new Response(raw, {
				headers: {
					'x-signature': hmacSha256Sign(raw, key),
					'content-length': String(raw.length),
				},
			});
		},
	});
	const h = harness('R09-F12', {
		...env,
		R09_R38_URL: gateway.url.href,
		R09_R38_KEY: key,
		R09_LOCAL_WORKERS: '1',
	});
	try {
		const call = {
			...sample,
			toolName: 'asset.delete',
			arguments: {assetId: randomUUID()},
		};
		const r = await h.send(
			'POST',
			h.alias,
			call,
			h.admin,
			0,
			randomUUID(),
			cap(issue(call)),
		);
		const uri = h.primary + '/' + ((await r.json()) as {id: string}).id;
		expect(await h.tick()).toBe(false);
		for (const [role, status] of [
			[h.writer, 403],
			[h.admin, 403],
			[h.reviewer, 200],
		] as const)
			expect(
				(await h.send('PATCH', uri, {decision: 'approve'}, role, 1)).status,
			).toBe(status);
		expect(await h.tick(h.other)).toBe(true);
		expect(await h.tick()).toBe(false);
		expect(count).toBe(1);
		expect(await (await h.send('GET', uri)).json()).toMatchObject({
			status: 'EXECUTED',
		});
	} finally {
		await h.close();
		await gateway.stop(true);
	}
});
test('MCP discovery, structured errors, real template compilation and valid JSON-RPC result', async () => {
	const {issue, env} = issuer(),
		h = harness('R09-F12', env);
	try {
		const rpc = (method: string, params: unknown = {}, token = '') =>
			h.send(
				'POST',
				h.primary + '/rpc',
				{jsonrpc: '2.0', id: 7, method, params},
				h.admin,
				0,
				randomUUID(),
				cap(token),
			);
		expect(await (await rpc('initialize')).json()).toMatchObject({
			result: {serverInfo: {name: 'remotion'}},
		});
		const list = (await (await rpc('tools/list')).json()) as {
			result: {tools: unknown[]};
		};
		expect(list.result.tools).toHaveLength(14);
		expect(await (await rpc('unknown')).json()).toMatchObject({
			error: {code: -32601},
		});
		expect(
			await (await rpc('tools/call', {name: 'render.start'})).json(),
		).toMatchObject({error: {code: -32602}});
		const draft = await h.send('POST', h.alias + '/drafts', {
			title: 'Local compile',
			width: 1280,
			height: 720,
			fps: 30,
		});
		const call = {
			...sample,
			toolName: 'template.compile',
			arguments: {templateId: ((await draft.json()) as {id: string}).id},
		};
		const answer = (await (
			await rpc(
				'tools/call',
				{name: call.toolName, arguments: call.arguments},
				issue(call),
			)
		).json()) as {result: {content: {text: string}[]}};
		const record = JSON.parse(answer.result.content[0].text);
		expect(record.status).toBe('EXECUTED');
		expect(record.payload.result.kind).toBe('template.compile');
		expect(record.payload.result.value.length).toBeGreaterThan(30);
	} finally {
		await h.close();
	}
});
