import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {
	authenticateAndAuthorizeRequest,
	createNoStoreJsonResponse as json,
	createSqliteApiKeyStore,
	getValidatedSigningSecret,
	type RemotionRole,
} from '../auth/remotion_auth_guard';
import {
	canonicalSha256,
	withFeatureTenant,
	DomainHttpError,
	hmacSha256Sign,
	hmacSha256Verify,
	stableSerialize,
} from '../database/r09_batch1_store';
import {R09UnifiedDatabase} from '../database/r09_unified_store';
import {renderUnifiedStudioHtml} from '../ui/studio/renderUnifiedStudioHtml';
import {compileFeatureArtifact} from './artifact_compiler';
import {matchDomain, routeDomain, startWorkers} from './domain-router';
import {
	R09_FEATURE_REGISTRY,
	buildUnifiedOpenApiSpec,
} from './feature_registry';

const prefix = '/api/v2/remotion';
const maxBytes = 16384;
const percent = z.string().regex(/^(?:100|[0-9]{1,2})%$/);
const draft = z.strictObject({
	title: z.string().trim().min(1).max(200),
	subtitle: z.string().max(500).optional(),
	width: z.int().min(1).max(8192),
	height: z.int().min(1).max(8192),
	fps: z.number().min(1).max(240),
	durationInFrames: z.int().positive().max(864000).optional(),
	intensity: z.number().min(0).max(2).optional(),
	safeTop: percent.optional(),
	safeBottom: percent.optional(),
	safeLeft: percent.optional(),
	safeRight: percent.optional(),
});
const version = z.string().regex(/^"[1-9][0-9]{0,9}"$/);
const requestKey = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/);
const idSchema = z.uuid();
const readRoles: RemotionRole[] = [
	'render:reader',
	'render:writer',
	'render:operator',
];
const endpoints = new Map(
	R09_FEATURE_REGISTRY.flatMap((f) =>
		[f.primaryRoute, f.aliasRoute].map((path) => [path, f.featureId] as const),
	),
);
const reject = (status: number, code: string) =>
	new DomainHttpError(status, code, code);

async function readBody(req: Request) {
	if (
		req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !==
		'application/json'
	)
		throw reject(415, 'EXPECTED_JSON');
	if (!req.body) throw reject(400, 'EMPTY_BODY');
	const reader = req.body.getReader();
	const decoder = new TextDecoder('utf-8', {fatal: true});
	let text = '',
		bytes = 0;
	try {
		for (;;) {
			const {value, done} = await reader.read();
			if (done) break;
			bytes += value.byteLength;
			if (bytes > maxBytes) {
				await reader.cancel();
				throw reject(413, 'PAYLOAD_TOO_LARGE');
			}
			text += decoder.decode(value, {stream: true});
		}
		return JSON.parse(text + decoder.decode()) as unknown;
	} catch (error) {
		if (error instanceof DomainHttpError) throw error;
		throw reject(400, 'MALFORMED_JSON');
	} finally {
		reader.releaseLock();
	}
}

type Row = {
	id: string;
	payload_json: string;
	version: number;
	updated_at: string;
	deleted_at: string | null;
};
const present = (r: Row) => ({
	id: r.id,
	version: r.version,
	payload: JSON.parse(r.payload_json),
	updatedAt: r.updated_at,
});

function stream(
	db: R09UnifiedDatabase,
	req: Request,
	tenantId: string,
	featureId?: string,
	entityId?: string,
) {
	const cursor = req.headers.get('last-event-id') ?? '0';
	if (!/^\d+$/.test(cursor) || !Number.isSafeInteger(Number(cursor)))
		throw reject(400, 'INVALID_CURSOR');
	let after = Number(cursor);
	const deadline = Date.now() + 30000;
	const encoder = new TextEncoder();
	let stopped = false;
	const body = new ReadableStream<Uint8Array>({
		async pull(controller) {
			if (stopped) return;
			if (req.signal.aborted || Date.now() >= deadline) {
				controller.close();
				return;
			}
			const events = db.listStreamEvents({
				tenantId,
				featureId,
				entityId,
				afterSeqId: after,
				limit: 50,
			});
			if (!events.length) {
				controller.enqueue(encoder.encode(': keep-alive\n\n'));
				await Bun.sleep(1000);
				return;
			}
			for (const event of events) {
				controller.enqueue(
					encoder.encode(
						'id: ' + event.seqId + '\ndata: ' + JSON.stringify(event) + '\n\n',
					),
				);
				after = event.seqId;
			}
		},
		cancel() {
			stopped = true;
		},
	});
	return new Response(body, {
		headers: {
			'Content-Type': 'text/event-stream',
			'Cache-Control': 'no-store',
			'X-Accel-Buffering': 'no',
		},
	});
}

export function createFoundationHandler(
	store: R09UnifiedDatabase,
	secret: string,
	publicOrigin: string,
	env: Readonly<Record<string, string | undefined>> = process.env,
) {
	const signingSecret = getValidatedSigningSecret({
		REMOTION_AUTH_SIGNING_SECRET: secret,
	});
	const urlOrigin = new URL(publicOrigin);
	if (
		urlOrigin.origin !== publicOrigin ||
		!(
			urlOrigin.protocol === 'https:' ||
			(urlOrigin.protocol === 'http:' &&
				['localhost', '127.0.0.1', '[::1]'].includes(urlOrigin.hostname))
		)
	)
		throw new Error(
			'Require a canonical HTTPS origin or local development origin',
		);
	const db = store.db;
	const auth = {
		apiKeyStore: createSqliteApiKeyStore(db),
		signingSecret,
		nowMs: null,
	};
	const lookup = db.query<Row, [string, string, string]>(
		'SELECT id,payload_json,version,updated_at,deleted_at FROM remotion_drafts WHERE tenant_id=? AND feature_id=? AND id=?',
	);
	const spec = buildUnifiedOpenApiSpec();
	return async function handle(req: Request): Promise<Response> {
		const trace = randomUUID();
		try {
			const path = new URL(req.url).pathname;
			const method = req.method;
			if (path === '/studio/r09' && method === 'GET') {
				const nonce = randomUUID();
				return new Response(renderUnifiedStudioHtml(nonce), {
					headers: {
						'Content-Type': 'text/html; charset=utf-8',
						'Cache-Control': 'no-store',
						'X-Content-Type-Options': 'nosniff',
						'Referrer-Policy': 'no-referrer',
						'Content-Security-Policy':
							"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'nonce-" +
							nonce +
							"'",
					},
				});
			}
			const parts = path.match(
				/^(\/api\/v2\/remotion\/[a-z0-9-]+)\/drafts(?:\/([^/]+)(?:\/(execute|verify|events|artifacts|runs))?)?$/,
			);
			const domain = matchDomain(path);
			const featureId = parts
				? endpoints.get(parts[1])
				: domain?.feature.featureId;
			const id = parts?.[2],
				sub = parts?.[3];
			const allowed = !featureId
				? ['GET']
				: !id
					? ['GET', 'POST']
					: !sub
						? ['GET', 'PATCH', 'DELETE']
						: ['execute', 'verify'].includes(sub)
							? ['POST']
							: ['GET'];
			if (!domain && !allowed.includes(method))
				return json(
					405,
					{code: 'METHOD_NOT_ALLOWED'},
					{Allow: allowed.join(', ')},
				);
			const write = method !== 'GET' && sub !== 'verify';
			const requiredRoles: RemotionRole[] = path.startsWith(prefix + '/audit')
				? ['admin']
				: !write
					? readRoles
					: domain
						? ['render:writer', 'render:operator']
						: sub === 'execute'
							? ['render:operator']
							: ['render:writer'];
			const result = authenticateAndAuthorizeRequest(req, auth, {
				requiredRoles,
				expectedTenantId: null,
			});
			if (!result.ok) return json(result.status, {code: result.code, trace});
			if (
				method !== 'GET' &&
				(req.headers.has('origin') ||
					(result.principal.auth_method === 'signed_session' &&
						req.headers.has('cookie'))) &&
				req.headers.get('origin') !== publicOrigin
			)
				throw reject(403, 'INVALID_ORIGIN');
			const {tenant_id: tenantId, actor_id: actorId, roles} = result.principal;
			return await withFeatureTenant(tenantId, async () => {
				const limit = store.consumeRateLimit(
					tenantId,
					featureId ?? 'operations',
					120,
					20,
				);
				if (!limit.allowed)
					return json(
						429,
						{code: 'RATE_LIMITED'},
						{'Retry-After': String(Math.ceil(limit.retryAfterMs / 1000))},
					);
				if (domain)
					return routeDomain({
						...domain,
						req,
						store,
						principal: result.principal,
						secret: signingSecret,
						env,
						bodyReader: readBody,
						events: () =>
							stream(store, req, tenantId, featureId, domain.id ?? undefined),
					});
				if (path === '/api/v2/session/bootstrap')
					return json(200, {tenantId, actorId, roles});
				if (path === prefix + '/health') {
					db.query('SELECT 1').get();
					return json(200, {ok: true, features: R09_FEATURE_REGISTRY.length});
				}
				if (path === prefix + '/openapi.json') return json(200, spec);
				if (path === prefix + '/usage')
					return json(200, store.getTenantUsageSummary(tenantId));
				if (path === prefix + '/audit')
					return json(200, {events: store.listTenantAuditEvents(tenantId)});
				if (path === prefix + '/audit/verify')
					return json(200, store.verifyAuditChain(tenantId));
				if (path === prefix + '/events/stream')
					return stream(store, req, tenantId);
				if (!featureId) throw reject(404, 'UNKNOWN_ROUTE');
				if (id && !idSchema.safeParse(id).success)
					throw reject(400, 'INVALID_ID');
				const artifactKey = hmacSha256Sign(
					stableSerialize(['r09-artifact-v1', tenantId]),
					signingSecret,
				);
				if (!write) {
					if (!id) {
						const rows = db
							.query<Row, [string, string]>(
								'SELECT id,payload_json,version,updated_at,deleted_at FROM remotion_drafts WHERE tenant_id=? AND feature_id=? AND deleted_at IS NULL ORDER BY updated_at DESC,id LIMIT 100',
							)
							.all(tenantId, featureId);
						return json(200, {items: rows.map(present)});
					}
					const row = lookup.get(tenantId, featureId, id);
					if (!row || row.deleted_at) throw reject(404, 'NOT_FOUND');
					if (sub === 'events')
						return stream(store, req, tenantId, featureId, id);
					if (sub === 'runs')
						return json(200, {
							runs: store.listActiveRuns(tenantId, featureId, id),
						});
					if (sub === 'artifacts' || sub === 'verify') {
						const artifacts = store.listActiveArtifacts(
							tenantId,
							featureId,
							id,
						);
						if (sub === 'artifacts') return json(200, {artifacts});
						if (!artifacts.length) throw reject(404, 'NO_ARTIFACTS');
						const valid = artifacts.every(
							(a) =>
								a.sha256Hex ===
									canonicalSha256({
										tenantId,
										featureId,
										entityId: id,
										filename: a.filename,
										contentText: a.contentText,
									}) &&
								hmacSha256Verify(a.sha256Hex, a.signatureHex, artifactKey),
						);
						return json(valid ? 200 : 409, {valid, checked: artifacts.length});
					}
					return json(200, present(row), {ETag: '"' + row.version + '"'});
				}
				const key = requestKey.safeParse(req.headers.get('idempotency-key'));
				if (!key.success) throw reject(400, 'IDEMPOTENCY_KEY_REQUIRED');
				const match = req.headers.get('if-match');
				if (id && !version.safeParse(match).success)
					throw reject(428, 'VERSION_REQUIRED');
				let body: Partial<z.infer<typeof draft>> = {};
				if (!id || method === 'PATCH') {
					body = (id ? draft.partial() : draft).parse(await readBody(req));
					if (!Object.keys(body).length) throw reject(400, 'INVALID_DRAFT');
				} else if (req.body) throw reject(400, 'UNEXPECTED_BODY');
				const fingerprint = canonicalSha256({
					method,
					id: id ?? null,
					sub: sub ?? null,
					match: id ? match : null,
					body,
				});
				return db
					.transaction(() => {
						const receipt = db
							.query<
								{
									fingerprint: string;
									status: number;
									response_json: string;
									entity_id: string;
								},
								[string, string, string, string]
							>(
								'SELECT fingerprint,status,response_json,entity_id FROM remotion_receipts WHERE tenant_id=? AND feature_id=? AND actor_id=? AND request_key=?',
							)
							.get(tenantId, featureId, actorId, key.data);
						if (receipt) {
							if (receipt.fingerprint !== fingerprint)
								throw reject(409, 'IDEMPOTENCY_CONFLICT');
							const current = lookup.get(
								tenantId,
								featureId,
								receipt.entity_id,
							);
							if (!current || (current.deleted_at && method !== 'DELETE'))
								throw reject(410, 'ARCHIVED');
							return json(receipt.status, JSON.parse(receipt.response_json), {
								'Idempotency-Replayed': 'true',
							});
						}
						const row = id ? lookup.get(tenantId, featureId, id) : null;
						if (id && (!row || row.deleted_at)) throw reject(404, 'NOT_FOUND');
						if (row && match !== '"' + row.version + '"')
							throw reject(409, 'VERSION_CONFLICT');
						const entityId = id ?? randomUUID();
						const now = new Date().toISOString();
						const stamp = {tenantId, featureId, entityId, actorId};
						const payload = draft.parse({
							...(row ? JSON.parse(row.payload_json) : {}),
							...body,
						});
						const action = !id
							? 'created'
							: sub === 'execute'
								? 'compiled'
								: method === 'DELETE'
									? 'deleted'
									: 'updated';
						const nextVersion =
							(row?.version ?? 0) + (sub === 'execute' ? 0 : 1);
						let runId: string | null = null;
						if (!row) {
							db.query(
								'INSERT INTO remotion_drafts (tenant_id,feature_id,id,payload_json,version,updated_at) VALUES(?,?,?,?,1,?)',
							).run(
								tenantId,
								featureId,
								entityId,
								stableSerialize(payload),
								now,
							);
						} else if (sub === 'execute') {
							const started = performance.now();
							const output = compileFeatureArtifact(
								featureId,
								entityId,
								tenantId,
								payload,
							);
							const run = store.recordExecutionRun(
								{
									...stamp,
									action: 'compile',
									status: 'COMPILED',
									inputPayload: payload,
									output: output.summary,
									durationMs: Math.round(performance.now() - started),
								},
								artifactKey,
							);
							runId = run.id;
							store.recordCompiledArtifact(
								{...stamp, ...output, runId},
								artifactKey,
							);
							store.recordUsage({
								...stamp,
								units: 1,
								unitType: 'draft_compilation',
								idempotencyKey: canonicalSha256([actorId, key.data, 'compile']),
							});
						} else {
							const deleted = method === 'DELETE';
							const changed = db
								.query(
									'UPDATE remotion_drafts SET payload_json=?,version=version+1,updated_at=?,deleted_at=? WHERE tenant_id=? AND feature_id=? AND id=? AND version=? AND deleted_at IS NULL',
								)
								.run(
									deleted ? '{}' : stableSerialize(payload),
									now,
									deleted ? now : null,
									tenantId,
									featureId,
									entityId,
									row.version,
								);
							if (changed.changes !== 1) throw reject(409, 'VERSION_CONFLICT');
							if (deleted)
								store.cascadeSoftDeleteEntity(tenantId, featureId, entityId);
						}
						const data = {id: entityId, version: nextVersion, action, runId};
						const event = {
							...stamp,
							eventType: 'com.atelier.r09.draft.' + action + '.v1',
							source: prefix + '/drafts/' + featureId,
							data,
						};
						store.appendAuditEvent(event);
						store.publishStreamEvent(event);
						const status = id ? 200 : 201;
						db.query(
							'INSERT INTO remotion_receipts (tenant_id,feature_id,actor_id,request_key,fingerprint,entity_id,status,response_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
						).run(
							tenantId,
							featureId,
							actorId,
							key.data,
							fingerprint,
							entityId,
							status,
							stableSerialize(data),
							now,
						);
						return json(status, data, {ETag: '"' + nextVersion + '"'});
					})
					.immediate();
			});
		} catch (error) {
			if (error instanceof DomainHttpError)
				return json(error.status, {code: error.code, trace});
			if (error instanceof z.ZodError)
				return json(400, {code: 'INVALID_DRAFT', trace});
			const busy =
				error instanceof Error &&
				'code' in error &&
				error.code === 'SQLITE_BUSY';
			console.error(
				JSON.stringify({
					trace,
					event: 'request_failed',
					kind: busy ? 'busy' : 'internal',
				}),
			);
			return json(
				busy ? 503 : 500,
				{code: busy ? 'BUSY' : 'INTERNAL', trace},
				busy ? {'Retry-After': '1'} : null,
			);
		}
	};
}

if (import.meta.main && Bun.argv.slice(2).includes('--check')) {
	const db = new R09UnifiedDatabase();
	try {
		if (db.db.query('PRAGMA foreign_key_check').all().length)
			throw new Error('Foreign key check failed');
		console.log('Bundled server migrations passed');
	} finally {
		db.close();
	}
} else if (import.meta.main) {
	const filename = process.env.REMOTION_DB_PATH;
	const origin = process.env.REMOTION_PUBLIC_ORIGIN;
	const secret = getValidatedSigningSecret();
	if (!filename || filename === ':memory:' || !origin)
		throw new Error('REMOTION_DB_PATH and REMOTION_PUBLIC_ORIGIN are required');
	const db = new R09UnifiedDatabase(filename);
	const server = Bun.serve({
		port: Number(process.env.PORT ?? 3001),
		hostname: '127.0.0.1',
		maxRequestBodySize: maxBytes,
		fetch: createFoundationHandler(db, secret, origin),
	});
	const stopWorkers = startWorkers(db, secret, process.env);
	const stop = async () => {
		await stopWorkers();
		await server.stop(true);
		db.close();
	};
	process.once('SIGINT', stop);
	process.once('SIGTERM', stop);
}
