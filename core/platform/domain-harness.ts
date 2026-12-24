import {expect} from 'bun:test';
import {randomUUID} from 'node:crypto';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {seedSqliteApiKey, type RemotionRole} from '../auth/remotion_auth_guard';
import {R09UnifiedDatabase} from '../database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from './feature_registry';
import {createFoundationHandler} from './server';

export function harness(featureId: string, env: Record<string, string> = {}) {
	const feature = R09_FEATURE_REGISTRY.find((x) => x.featureId === featureId)!;
	const domain = feature.domain!();
	const dir = mkdtempSync(join(tmpdir(), 'domain-')),
		file = join(dir, 'wal.db');
	const store = new R09UnifiedDatabase(file),
		other = new R09UnifiedDatabase(file),
		secret = randomUUID();
	function key(tenant: string, actor: string, role: RemotionRole) {
		const raw = randomUUID();
		seedSqliteApiKey(store.db, {
			id: randomUUID(),
			tenant_id: tenant,
			actor_id: actor,
			raw_key: raw,
			roles: [role],
			revoked_at: null,
			expires_at: null,
		});
		return raw;
	}
	const admin = key('red', 'sam', 'admin'),
		outsider = key('blue', 'sam', 'admin'),
		reader = key('red', 'reader', 'render:reader'),
		reviewer = key('red', 'jules', 'render:operator'),
		writer = key('red', 'sam', 'render:writer');
	function serve(s: R09UnifiedDatabase) {
		let handle: ReturnType<typeof createFoundationHandler>;
		const server = Bun.serve({
			hostname: '127.0.0.1',
			port: 0,
			fetch: (req) => handle(req),
		});
		handle = createFoundationHandler(s, secret, server.url.origin, env);
		return server;
	}
	const first = serve(store),
		second = serve(other);
	const primary = first.url.origin + feature.primaryRoute,
		alias = second.url.origin + feature.aliasRoute;
	async function send(
		method: string,
		uri: string,
		data: unknown = null,
		api: string = admin,
		version = 0,
		k: string = randomUUID(),
		extra: Record<string, string> = {},
	) {
		const headers = new Headers({
			'x-api-key': api,
			'Content-Type': 'application/json',
			'Idempotency-Key': k,
			...extra,
		});
		if (version) headers.set('If-Match', '"' + version + '"');
		return fetch(uri, {
			headers,
			method,
			body: data === null ? null : JSON.stringify(data),
		});
	}
	async function exercise(sample: unknown, extra: Record<string, string> = {}) {
		expect(store.db.query('PRAGMA journal_mode').get()).toEqual({
			journal_mode: 'wal',
		});
		expect((await send('GET', primary, null, 'bad')).status).toBe(401);
		expect((await send('POST', alias, sample, reader)).status).toBe(403);
		expect(
			(
				await send('POST', alias, sample, admin, 0, randomUUID(), {
					origin: 'https://bad.invalid',
				})
			).status,
		).toBe(403);
		expect(
			(
				await send(
					'POST',
					alias,
					{...(sample as object), tenant: 'blue'},
					admin,
					0,
					randomUUID(),
					extra,
				)
			).status,
		).toBe(400);
		expect(
			(await send('POST', alias, sample, admin, 0, '', extra)).status,
		).toBe(400);
		store.db.exec(
			"CREATE TRIGGER force_rollback BEFORE INSERT ON remotion_stream_events BEGIN SELECT RAISE(ABORT,'forced');END;",
		);
		expect(
			(await send('POST', alias, sample, admin, 0, randomUUID(), extra)).status,
		).toBe(500);
		for (const table of [
			'remotion_work',
			'remotion_commands',
			'remotion_usage_ledger',
			'remotion_claims',
			'remotion_audit_events',
		]) {
			expect(
				store.db.query('SELECT count(*) AS n FROM ' + table).get(),
			).toEqual({n: 0});
		}
		store.db.exec('DROP TRIGGER force_rollback');
		const token = randomUUID();
		const times: number[] = [];
		const results = await Promise.all(
			Array.from({length: 24}, async (_, i) => {
				const start = performance.now();
				const r = await send(
					'POST',
					i % 2 ? alias : primary,
					sample,
					admin,
					0,
					token,
					extra,
				);
				times.push(performance.now() - start);
				return r;
			}),
		);
		console.log(
			featureId,
			'24 concurrent requests p95 ms',
			times.sort((a, b) => a - b)[22].toFixed(3),
		);
		expect(results.map((r) => r.status)).toEqual(Array(24).fill(201));
		expect(
			results.filter((r) => r.headers.has('idempotency-replayed')),
		).toHaveLength(23);
		const created = (await results[0].json()) as {
			id: string;
			version: number;
			status: string;
		};
		const uri = alias + '/' + created.id;
		expect(
			(await send('POST', primary, {}, admin, 0, token, extra)).status,
		).toBe(409);
		expect((await send('GET', uri, null, outsider)).status).toBe(404);
		expect((await send('DELETE', uri, null, outsider, 1)).status).toBe(404);
		expect((await send('PATCH', uri, {}, admin, 5)).status).toBe(409);
		expect((await send('PATCH', uri, {}, admin)).status).toBe(428);
		expect((await send('GET', uri, null, reader)).headers.get('etag')).toBe(
			'"1"',
		);
		const stream = await send('GET', uri + '/stream');
		const rd = stream.body!.getReader();
		expect(new TextDecoder().decode((await rd.read()).value)).toContain(
			created.id,
		);
		await rd.cancel();
		expect(store.getTenantUsageSummary('red').totalUnits).toBe(1);
		expect(store.verifyAuditChain('red')).toEqual({valid: true, count: 1});
		const reopened = new R09UnifiedDatabase(file);
		try {
			expect(reopened.db.query('PRAGMA foreign_key_check').all()).toEqual([]);
			expect(reopened.getTenantUsageSummary('red').totalUnits).toBe(1);
		} finally {
			reopened.close();
		}
		return uri;
	}
	async function archive(uri: string) {
		const v = ((await (await send('GET', uri)).json()) as {version: number})
			.version;
		expect((await send('DELETE', uri, null, admin, v)).status).toBe(200);
		expect((await send('GET', uri)).status).toBe(404);
		expect(store.getTenantUsageSummary('red').totalUnits).toBe(1);
		expect(store.verifyAuditChain('red').valid).toBe(true);
		store.db
			.query(
				"UPDATE remotion_rate_limit_buckets SET tokens=0,last_refill_ms=? WHERE tenant_id='red'",
			)
			.run(Date.now());
		expect((await send('GET', alias)).status).toBe(429);
	}
	function tick(db = store) {
		return domain.tick({store: db, feature, env, secret});
	}
	async function close() {
		await first.stop(true);
		await second.stop(true);
		store.close();
		other.close();
		rmSync(dir, {force: true, recursive: true});
	}
	return {
		exercise,
		archive,
		store,
		other,
		admin,
		outsider,
		reviewer,
		reader,
		writer,
		send,
		tick,
		primary,
		alias,
		secret,
		close,
	};
}
