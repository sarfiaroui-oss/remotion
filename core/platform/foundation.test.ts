import {afterEach, beforeEach, describe, expect, it} from 'bun:test';
import {randomUUID} from 'node:crypto';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {
	seedSqliteApiKey,
	signSessionToken,
	type RemotionRole,
} from '../auth/remotion_auth_guard';
import {ProviderCircuit} from '../database/circuit';
import {R09UnifiedDatabase} from '../database/r09_unified_store';
import {compileFeatureArtifact} from './artifact_compiler';
import {
	buildUnifiedOpenApiSpec,
	R09_FEATURE_REGISTRY,
} from './feature_registry';
import {createFoundationHandler} from './server';

const origin = 'http://localhost:3001';
const secret = randomUUID();
const boss = randomUUID(),
	other = randomUUID(),
	reader = randomUUID();
const feature = R09_FEATURE_REGISTRY[79];
const path = feature.primaryRoute + '/drafts';
const alias = feature.aliasRoute + '/drafts';
const valid = {title: 'Launch', width: 1920, height: 1080, fps: 30};
let folder: string;
let filename: string;
let store: R09UnifiedDatabase;
let handle: ReturnType<typeof createFoundationHandler>;
function addKey(key: string, tenant: string, role: RemotionRole) {
	seedSqliteApiKey(store.db, {
		id: randomUUID(),
		tenant_id: tenant,
		actor_id: 'editor',
		raw_key: key,
		roles: [role],
		revoked_at: null,
		expires_at: null,
	});
}
beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), 'r09-'));
	filename = join(folder, 'studio.db');
	store = new R09UnifiedDatabase(filename);
	addKey(boss, 'north', 'admin');
	addKey(other, 'south', 'admin');
	addKey(reader, 'north', 'render:reader');
	handle = createFoundationHandler(store, secret, origin);
});
afterEach(() => {
	store.close();
	rmSync(folder, {recursive: true, force: true});
});

function request(
	route: string,
	method = 'GET',
	body: unknown = null,
	key: string = boss,
	token: string = randomUUID(),
	v = 1,
) {
	const headers = new Headers({
		'x-api-key': key,
		'content-type': 'application/json',
	});
	if (token) headers.set('Idempotency-Key', token);
	if (v) headers.set('If-Match', '"' + v + '"');
	return new Request(origin + route, {
		method,
		headers,
		body: body === null ? null : JSON.stringify(body),
	});
}
async function create() {
	const r = await handle(request(path, 'POST', valid));
	expect(r.status).toBe(201);
	return ((await r.json()) as {id: string}).id;
}
describe('authenticated Studio foundation', () => {
	it('reopens a migrated WAL file with all 80 state tables and intact foreign keys', async () => {
		expect(store.db.query('PRAGMA journal_mode').get()).toEqual({
			journal_mode: 'wal',
		});
		expect(
			store.db
				.query(
					"SELECT name FROM sqlite_master WHERE type='table' AND sql LIKE '%idempotency_key%' AND sql LIKE '%audit_checksum%'",
				)
				.all(),
		).toHaveLength(80);
		expect(store.db.query('PRAGMA foreign_key_check').all()).toHaveLength(0);
		const id = await create();
		store.close();
		store = new R09UnifiedDatabase(filename);
		handle = createFoundationHandler(store, secret, origin);
		expect((await handle(request(path + '/' + id))).status).toBe(200);
		expect(store.verifyAuditChain('north')).toEqual({valid: true, count: 1});
	});
	it('binds every primary and alias draft path to the registry', async () => {
		const spec = buildUnifiedOpenApiSpec().paths as Record<string, unknown>;
		const routes = new Set<string>();
		for (const f of R09_FEATURE_REGISTRY) {
			for (const route of [f.primaryRoute, f.aliasRoute]) {
				routes.add(route);
				const drafts = route + '/drafts';
				expect(spec[drafts]).toBeDefined();
				expect(spec[drafts + '/{id}/events']).toBeDefined();
				const response = await handle(request(drafts));
				expect(response.status).toBe(200);
				expect(response.headers.get('cache-control')).toBe('no-store');
			}
			const a = compileFeatureArtifact(f.featureId, 'sample', 'north', valid);
			expect(a.contentText.length).toBeGreaterThan(50);
			expect(a.summary.featureId).toBe(f.featureId);
			if (a.artifactKind === 'execution_manifest')
				expect(JSON.parse(a.contentText).title).toBe(f.name);
		}
		expect(routes.size).toBe(160);
	});
	it('rejects unknown compilation targets and keeps user text inside string literals', () => {
		expect(() =>
			compileFeatureArtifact('R09-F81', 'sample', 'north', valid),
		).toThrow();
		expect(() =>
			compileFeatureArtifact('R09-F53', '../name', 'north', valid),
		).toThrow();
		expect(() =>
			compileFeatureArtifact('R09-F01', 'sample', '', valid),
		).toThrow();
		const source = compileFeatureArtifact('R09-F53', 'sample', 'north', {
			...valid,
			safeTop: "hard'quote",
			title: 'line\n"two"',
		}).contentText;
		expect(source).toContain(JSON.stringify("hard'quote"));
		expect(() =>
			new Bun.Transpiler({loader: 'tsx'}).transformSync(source),
		).not.toThrow();
	});
	it('rejects anonymous, ambiguous, cross-origin cookie and underprivileged writes', async () => {
		const anon = await handle(
			new Request(origin + path, {
				headers: {'x-tenant-id': 'north', 'x-actor-roles': 'admin'},
			}),
		);
		expect(anon.status).toBe(401);
		const both = request(path);
		both.headers.set('Authorization', 'Bearer ' + other);
		expect((await handle(both)).status).toBe(401);
		const cookie = request(path, 'POST', valid);
		cookie.headers.delete('x-api-key');
		cookie.headers.set(
			'cookie',
			'remotion_session=' +
				signSessionToken(
					{
						tenant_id: 'north',
						actor_id: 'editor',
						roles: ['admin'],
						exp_ms: Date.now() + 60000,
					},
					secret,
				),
		);
		cookie.headers.set('Origin', 'https://wrong.example');
		expect((await handle(cookie.clone())).status).toBe(403);
		cookie.headers.set('Origin', origin);
		expect((await handle(cookie)).status).toBe(201);
		expect((await handle(request(path, 'POST', valid, reader))).status).toBe(
			403,
		);
		expect(
			(await handle(request('/api/v2/remotion/audit', 'GET', null, reader)))
				.status,
		).toBe(403);
		expect(() => createFoundationHandler(store, 'short', origin)).toThrow();
		expect(() =>
			createFoundationHandler(store, secret, 'http://public.example'),
		).toThrow();
	});
	it('bounds strict JSON and fails closed on missing idempotency and versions', async () => {
		for (const body of [
			{},
			{...valid, width: 0},
			{...valid, tenantId: 'south'},
			{...valid, safeLeft: '200%'},
		]) {
			expect((await handle(request(path, 'POST', body))).status).toBe(400);
		}
		expect((await handle(request(path, 'POST', valid, boss, ''))).status).toBe(
			400,
		);
		expect(
			(
				await handle(
					request(path, 'POST', {...valid, title: 'x'.repeat(17000)}),
				)
			).status,
		).toBe(413);
		const bad = request(path, 'POST', valid);
		bad.headers.delete('content-type');
		expect((await handle(bad)).status).toBe(415);
		const row = path + '/' + (await create());
		expect(
			(await handle(request(row, 'PATCH', {fps: 60}, boss, 'v', 0))).status,
		).toBe(428);
		expect((await handle(request(row, 'PUT'))).status).toBe(405);
		expect((await handle(request(row, 'PATCH', {}))).status).toBe(400);
	});
	it('coalesces 25 requests on two connections and rejects changed bodies across aliases', async () => {
		const second = new R09UnifiedDatabase(filename);
		try {
			const peer = createFoundationHandler(second, secret, origin);
			const res = await Promise.all(
				Array.from({length: 25}, (_, i) =>
					(i % 2 ? peer : handle)(
						request(i % 2 ? path : alias, 'POST', valid, boss, 'retry'),
					),
				),
			);
			expect(res.every((r) => r.status === 201)).toBe(true);
			expect(
				res.filter((r) => r.headers.has('idempotency-replayed')),
			).toHaveLength(24);
			const ids = await Promise.all(
				res.map(async (r) => ((await r.json()) as {id: string}).id),
			);
			expect(new Set(ids).size).toBe(1);
			expect(
				(
					await peer(
						request(path, 'POST', {...valid, title: 'changed'}, boss, 'retry'),
					)
				).status,
			).toBe(409);
			expect(
				(await peer(request(path, 'POST', valid, other, 'retry'))).status,
			).toBe(201);
			expect(store.verifyAuditChain('north')).toEqual({valid: true, count: 1});
			expect(store.listStreamEvents({tenantId: 'north'})).toHaveLength(1);
		} finally {
			second.close();
		}
	});
	it('runs a tenant-scoped lifecycle and persists exactly one usage entry after retries and deletion', async () => {
		const id = await create(),
			row = alias + '/' + id;
		expect((await handle(request(row, 'GET', null, other))).status).toBe(404);
		expect(
			(await handle(request(row, 'PATCH', {title: 'changed'}))).status,
		).toBe(200);
		expect((await handle(request(row, 'PATCH', {title: 'stale'}))).status).toBe(
			409,
		);
		expect((await handle(request(row))).headers.get('etag')).toBe('"2"');
		const compile = () =>
			handle(request(row + '/execute', 'POST', null, boss, 'compile', 2));
		expect((await compile()).status).toBe(200);
		expect((await compile()).headers.get('idempotency-replayed')).toBe('true');
		expect((await handle(request(row + '/verify', 'POST'))).status).toBe(200);
		expect(store.listActiveRuns('north', feature.featureId, id)).toHaveLength(
			1,
		);
		expect(
			store.listActiveArtifacts('north', feature.featureId, id),
		).toHaveLength(1);
		expect(store.getTenantUsageSummary('south').totalUnits).toBe(0);
		expect(
			(await handle(request(row, 'DELETE', null, boss, 'delete', 2))).status,
		).toBe(200);
		expect((await compile()).status).toBe(410);
		expect((await handle(request(row))).status).toBe(404);
		expect(store.listActiveRuns('north', feature.featureId, id)).toHaveLength(
			0,
		);
		expect(
			store.listActiveArtifacts('north', feature.featureId, id),
		).toHaveLength(0);
		expect(store.getTenantUsageSummary('north').totalUnits).toBe(1);
		expect(store.verifyAuditChain('north')).toEqual({valid: true, count: 4});
		expect(() => store.db.exec('DELETE FROM remotion_usage_ledger')).toThrow();
		expect(() =>
			store.db.exec("UPDATE remotion_audit_events SET event_type='changed'"),
		).toThrow();
	});
	it('rolls back a failed publication including receipts, audits and usage', async () => {
		const row = path + '/' + (await create()) + '/execute';
		store.db.exec(
			"CREATE TRIGGER fault BEFORE INSERT ON remotion_stream_events BEGIN SELECT RAISE(ABORT,'storage unavailable'); END;",
		);
		const call = () => handle(request(row, 'POST', null, boss, 'once'));
		expect((await call()).status).toBe(500);
		expect(store.getTenantUsageSummary('north').totalUnits).toBe(0);
		expect(store.verifyAuditChain('north').count).toBe(1);
		store.db.exec('DROP TRIGGER fault');
		expect((await call()).status).toBe(200);
		expect(store.getTenantUsageSummary('north').totalUnits).toBe(1);
	});
	it('rejects cross-tenant artifact references and detects edited artifact bytes', async () => {
		const id = await create(),
			row = path + '/' + id;
		await handle(request(row + '/execute', 'POST'));
		const artifact = store.listActiveArtifacts(
			'north',
			feature.featureId,
			id,
		)[0];
		expect(() =>
			store.recordCompiledArtifact({...artifact, tenantId: 'south'}, secret),
		).toThrow();
		store.db.exec(
			"UPDATE remotion_compiled_artifacts SET content_text='changed'",
		);
		expect((await handle(request(row + '/verify', 'POST'))).status).toBe(409);
	});
	it('resumes SSE from the last acknowledged sequence without exposing other tenants or features', async () => {
		const first = await create();
		await handle(request(alias, 'POST', valid, other));
		const id = await create();
		expect(
			store.listStreamEvents({tenantId: 'north', entityId: first}),
		).toHaveLength(1);
		expect(
			store.listStreamEvents({tenantId: 'north', featureId: 'R09-F01'}),
		).toHaveLength(0);
		const req = request('/api/v2/remotion/events/stream');
		req.headers.set('Last-Event-ID', '1');
		const res = await handle(req);
		const reader = res.body!.getReader();
		const {value} = await reader.read();
		const data = new TextDecoder().decode(value);
		expect(data).toContain(id);
		expect(data).not.toContain(first);
		expect(data).not.toContain('south');
		await reader.cancel();
	});
	it('persists rate limits through reopen, rejects key conflicts and honors retry-after', async () => {
		const peer = new R09UnifiedDatabase(filename);
		try {
			expect(store.consumeRateLimit('org:a', 'b', 1, 1, 1, 1000).allowed).toBe(
				true,
			);
			expect(peer.consumeRateLimit('org', 'a:b', 1, 1, 1, 1000).allowed).toBe(
				true,
			);
			expect(peer.consumeRateLimit('org:a', 'b', 1, 1, 1, 900).allowed).toBe(
				false,
			);
			expect(peer.consumeRateLimit('org:a', 'b', 1, 1, 1, 1999).allowed).toBe(
				false,
			);
			expect(peer.consumeRateLimit('org:a', 'b', 1, 1, 1, 2000).allowed).toBe(
				true,
			);
			expect(() => peer.consumeRateLimit('n', 'f', 0)).toThrow();
			const usage = {
				tenantId: 'north',
				featureId: 'R09-F01',
				actorId: 'a',
				entityId: 'b',
				idempotencyKey: 'c',
				units: 2,
				unitType: 'frames',
			};
			expect(store.recordUsage(usage).ledgerId).toBe(
				peer.recordUsage(usage).ledgerId,
			);
			expect(() => peer.recordUsage({...usage, units: 3})).toThrow();
			store.consumeRateLimit('north', feature.featureId, 120, 0.001, 120);
			const res = await handle(request(path));
			expect(res.status).toBe(429);
			expect(res.headers.has('retry-after')).toBe(true);
		} finally {
			peer.close();
		}
	});
	it('leases one recovery probe per tenant and dependency across database connections', () => {
		const peer = new R09UnifiedDatabase(filename);
		try {
			const a = new ProviderCircuit(store.db, 'video', 2, 100, 50),
				b = new ProviderCircuit(peer.db, 'video', 2, 100, 50);
			a.failure('north', 100);
			b.failure('north', 101);
			expect(a.acquire('north', 150)).toBe('open');
			expect(b.acquire('south', 150)).toBe('closed');
			expect(new ProviderCircuit(store.db, 'audio').acquire('north', 150)).toBe(
				'closed',
			);
			expect(b.acquire('north', 151)).toBe('probe');
			expect(a.acquire('north', 152)).toBe('open');
			expect(a.acquire('north', 201)).toBe('probe');
			b.success('north', 151);
			expect(b.acquire('north', 202)).toBe('open');
			a.success('north', 201);
			expect(b.acquire('north', 202)).toBe('closed');
		} finally {
			peer.close();
		}
	});
	it('cancels only outbox records owned by the archived feature', () => {
		for (const featureId of ['R09-F01', 'R09-F02'])
			store.enqueueOutbox({
				featureId,
				tenantId: 'north',
				entityId: 'same',
				eventType: 'change',
				payload: {},
			});
		expect(
			store.cascadeSoftDeleteEntity('north', 'R09-F01', 'same').cancelledOutbox,
		).toBe(1);
		expect(store.replayPendingOutbox('north')).toHaveLength(1);
	});
});
