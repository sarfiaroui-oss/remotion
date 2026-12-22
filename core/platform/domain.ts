import {randomUUID, randomInt} from 'node:crypto';
import {z} from 'zod';
import {
	createNoStoreJsonResponse as json,
	type AuthenticatedPrincipal,
} from '../auth/remotion_auth_guard';
import {ProviderCircuit} from '../database/circuit';
import {
	canonicalSha256,
	stableSerialize,
	DomainHttpError,
	withFeatureTenant,
	type EntityRecord,
	type R09EntityRepository,
} from '../database/r09_batch1_store';
import type {R09UnifiedDatabase} from '../database/r09_unified_store';
import type {RegisteredFeature} from './feature_registry';

export function fail(status: number, code: string): never {
	throw new DomainHttpError(status, code, code);
}
export type Context = {
	store: R09UnifiedDatabase;
	tenant: string;
	actor: string;
	id: string;
	feature: string;
	secret: string;
	env: Readonly<Record<string, string | undefined>>;
	roles: AuthenticatedPrincipal['roles'];
	headers: Headers;
};
export function operator(c: Context) {
	if (!c.roles.some((r) => r === 'admin' || r === 'render:operator'))
		fail(403, 'OPERATOR_REQUIRED');
}
// For single-use authorizations, source event keys and monotonic feed revisions.
// Always called in the same immediate transaction as the feature write.
export function claim(c: Context, purpose: string, name: string, serial = 1) {
	const result = c.store.db
		.query(`INSERT INTO remotion_claims(tenant,feature,purpose,name,serial,entity) VALUES(?,?,?,?,?,?)
 ON CONFLICT(tenant,feature,purpose,name) DO UPDATE SET serial=excluded.serial,entity=excluded.entity WHERE serial<excluded.serial`)
		.run(c.tenant, c.feature, purpose, name, serial, c.id);
	if (result.changes !== 1) fail(409, 'REPLAY_OR_STALE_SEQUENCE');
}
export type Change<P> = {payload: P; status: string; lane: string | null};
type Repository<P> = Pick<
	R09EntityRepository<P>,
	| 'listActive'
	| 'getActiveById'
	| 'insert'
	| 'updateWithOptimisticLock'
	| 'softDelete'
>;
export type Task<P> = {
	ctx: Context;
	row: EntityRecord<P>;
	attempt: number;
	signal: AbortSignal;
	delivery: string;
};
export type Spec<P> = {
	event: string;
	repo: (s: R09UnifiedDatabase) => Repository<P>;
	schema: z.ZodType<P>;
	create: (c: Context, data: unknown) => Change<P>;
	edit: (c: Context, row: EntityRecord<P>, data: unknown) => Change<P>;
	archive: (c: Context, row: EntityRecord<P>) => void;
	perform?: (task: Task<P>) => Promise<Change<P>>;
	exhausted?: (row: EntityRecord<P>, reason: string) => Change<P>;
	protocol?: (
		c: Context,
		data: unknown,
		invoke: (body: unknown) => Response,
	) => Response | Promise<Response>;
	ui: {
		browser: string;
		sample: unknown;
		actions: Record<string, unknown>;
		description: string;
		script?: string;
		credential?: string;
	};
};
type Work = {
	tenant: string;
	feature: string;
	actor: string;
	entity: string;
	lane: string;
	revision: number;
	attempt: number;
	token: string | null;
};
type Run = {
	store: R09UnifiedDatabase;
	secret: string;
	env: Context['env'];
	feature: RegisteredFeature;
};
type Http = Run & {
	principal: AuthenticatedPrincipal;
	req: Request;
	id: string | null;
	action: string | null;
	body: unknown;
	events: () => Response;
};
export type Domain = {
	ui: Spec<unknown>['ui'];
	handle: (args: Http) => Response | Promise<Response>;
	tick: (args: Run) => Promise<boolean>;
};
const present = <P>(row: EntityRecord<P>) => ({
	id: row.id,
	status: row.status,
	version: row.version,
	payload: row.payload,
	checksum: row.auditChecksum,
	updatedAt: row.updatedAt,
});
export class DeliveryError extends Error {
	constructor(
		public readonly reason: string,
		public readonly retryable: boolean,
	) {
		super(reason);
	}
}
export function defineDomain<P>(spec: Spec<P>): Domain {
	const read = (row: EntityRecord<P> | null) => {
		if (!row) fail(404, 'NOT_FOUND');
		const {
			id,
			tenantId,
			idempotencyKey,
			status,
			version,
			payload,
			auditChecksum,
		} = row;
		if (
			canonicalSha256({
				id,
				tenantId,
				idempotencyKey,
				status,
				version,
				payloadJson: stableSerialize(payload),
			}) !== auditChecksum ||
			!spec.schema.safeParse(payload).success
		)
			fail(500, 'STATE_INTEGRITY');
		return row;
	};
	function persist(
		c: Context,
		prev: EntityRecord<P> | null,
		change: Change<P> | null,
		key: string,
	) {
		const {tenant, actor, id, feature, store} = c;
		const repo = spec.repo(store);
		if (change && !spec.schema.safeParse(change.payload).success)
			fail(500, 'INVALID_OUTPUT');
		const row = change
			? prev
				? repo.updateWithOptimisticLock({
						tenantId: tenant,
						id,
						expectedVersion: prev.version,
						status: change.status,
						payload: change.payload,
					})
				: repo.insert({
						tenantId: tenant,
						id,
						idempotencyKey: key,
						status: change.status,
						payload: change.payload,
					})
			: repo.softDelete(tenant, id, prev!.version);
		const stamp = {
			tenantId: tenant,
			featureId: feature,
			entityId: id,
			actorId: actor,
		};
		const event = {
			...stamp,
			eventType: spec.event,
			source: '/remotion/' + feature,
			data: {
				id,
				status: row.status,
				version: row.version,
				checksum: row.auditChecksum,
			},
		};
		if (!prev)
			store.recordUsage({
				...stamp,
				units: 1,
				unitType: 'domain_command',
				idempotencyKey: key,
			});
		store.appendAuditEvent(event);
		store.publishStreamEvent(event);
		const db = store.db;
		db.query(
			'DELETE FROM remotion_work WHERE tenant=? AND feature=? AND entity=?',
		).run(tenant, feature, id);
		if (change?.lane) {
			if (!spec.perform || !spec.exhausted) fail(500, 'NO_WORKER');
			db.query(
				'INSERT INTO remotion_work(tenant,feature,actor,entity,lane,revision,available) VALUES(?,?,?,?,?,?,?)',
			).run(tenant, feature, actor, id, change.lane, row.version, Date.now());
		}
		return change
			? present(row)
			: {id, version: row.version, status: 'DELETED'};
	}
	function handle({
		store,
		secret,
		env,
		feature,
		principal,
		req,
		id,
		action,
		body,
		events,
	}: Http) {
		const tenant = principal.tenant_id,
			actor = principal.actor_id,
			f = feature.featureId;
		const db = store.db,
			repo = spec.repo(store);
		const c: Context = {
			store,
			tenant,
			actor,
			feature: f,
			id: id ?? randomUUID(),
			secret,
			env,
			roles: principal.roles,
			headers: req.headers,
		};
		if (req.method === 'GET') {
			if (!id)
				return json(200, {
					items: repo.listActive(tenant, 25).map((r) => present(read(r))),
				});
			const row = read(repo.getActiveById(tenant, id));
			if (action === 'stream') return events();
			return json(200, present(row), {ETag: '"' + row.version + '"'});
		}
		function invoke(input: unknown) {
			const key = req.headers.get('idempotency-key') ?? '';
			if (!/^[a-zA-Z0-9._:-]{8,128}$/.test(key))
				fail(400, 'IDEMPOTENCY_KEY_REQUIRED');
			const match = req.headers.get('if-match');
			if (id && !/^"[1-9][0-9]{0,9}"$/.test(match ?? ''))
				fail(428, 'VERSION_REQUIRED');
			const digest = canonicalSha256([
				req.method,
				id,
				action,
				match,
				input,
				principal.roles,
				req.headers.get('x-r09-capability'),
			]);
			return db
				.transaction(() => {
					const receipt = db
						.query<
							{digest: string; response: string; entity: string},
							string[]
						>(
							'SELECT digest,response,entity FROM remotion_commands WHERE tenant=? AND feature=? AND actor=? AND request=?',
						)
						.get(tenant, f, actor, key);
					const status = id ? 200 : 201;
					if (receipt) {
						if (receipt.digest !== digest) fail(409, 'IDEMPOTENCY_CONFLICT');
						if (
							req.method !== 'DELETE' &&
							!repo.getActiveById(tenant, receipt.entity)
						)
							fail(410, 'ARCHIVED');
						return json(status, JSON.parse(receipt.response), {
							'Idempotency-Replayed': 'true',
						});
					}
					const prev = id ? read(repo.getActiveById(tenant, id)) : null;
					if (prev && match !== '"' + prev.version + '"')
						fail(409, 'VERSION_CONFLICT');
					if (prev && req.method === 'DELETE') {
						operator(c);
						spec.archive(c, prev);
					}
					const change = !prev
						? spec.create(c, input)
						: req.method === 'DELETE'
							? null
							: spec.edit(c, prev, input);
					const result = persist(
						c,
						prev,
						change,
						canonicalSha256([tenant, f, actor, key]),
					);
					db.query(
						'INSERT INTO remotion_commands(tenant,feature,actor,request,digest,entity,response,created) VALUES(?,?,?,?,?,?,?,?)',
					).run(
						tenant,
						f,
						actor,
						key,
						digest,
						c.id,
						stableSerialize(result),
						Date.now(),
					);
					return json(status, result, {ETag: '"' + result.version + '"'});
				})
				.immediate();
		}
		if (action === 'rpc' && spec.protocol)
			return spec.protocol(c, body, invoke);
		if (action === 'rpc') fail(404, 'UNKNOWN_ROUTE');
		return invoke(body);
	}
	async function tick({store, secret, feature, env}: Run) {
		if (!spec.perform || !spec.exhausted) return false;
		const db = store.db,
			now = Date.now(),
			f = feature.featureId,
			token = randomUUID();
		const work = db
			.transaction(() => {
				// Reap abandoned leases before selecting a lane, including after a process crash.
				db.query(
					'UPDATE remotion_work SET token=NULL,expires=NULL WHERE feature=? AND expires<=?',
				).run(f, now);
				const w = db
					.query<
						Work,
						[string, number]
					>(`SELECT * FROM remotion_work w WHERE feature=? AND token IS NULL AND available<=?
 AND NOT EXISTS(SELECT 1 FROM remotion_work x WHERE x.tenant=w.tenant AND x.feature=w.feature AND x.lane=w.lane AND x.token IS NOT NULL)
 ORDER BY available,rowid LIMIT 1`)
					.get(f, now);
				if (!w) return null;
				const circuit = new ProviderCircuit(
					db,
					canonicalSha256([f, w.lane]),
					5,
					30000,
					15000,
				);
				if (circuit.acquire(w.tenant, now) === 'open') {
					db.query(
						'UPDATE remotion_work SET available=? WHERE tenant=? AND feature=? AND entity=?',
					).run(now + 15000, w.tenant, f, w.entity);
					return null;
				}
				const row = read(spec.repo(store).getActiveById(w.tenant, w.entity));
				if (row.version !== w.revision) fail(409, 'STALE_WORK');
				db.query(
					'UPDATE remotion_work SET token=?,expires=?,attempt=attempt+1 WHERE tenant=? AND feature=? AND entity=?',
				).run(token, now + 35000, w.tenant, f, w.entity);
				return {w, row, circuit};
			})
			.immediate();
		if (!work) return false;
		const {w, row, circuit} = work;
		const ctx: Context = {
			store,
			secret,
			env,
			tenant: w.tenant,
			actor: w.actor,
			id: w.entity,
			feature: f,
			roles: [],
			headers: new Headers(),
		};
		const delivery = canonicalSha256([w.tenant, f, w.entity, w.revision]);
		let next: Change<P> | null = null;
		let failure: DeliveryError | null = null;
		try {
			if (w.attempt >= 4) throw new DeliveryError('LEASE_EXHAUSTED', false);
			next = await spec.perform({
				ctx,
				row,
				attempt: w.attempt + 1,
				signal: AbortSignal.timeout(30000),
				delivery,
			});
		} catch (e) {
			failure =
				e instanceof DeliveryError
					? e
					: new DeliveryError('PROVIDER_UNAVAILABLE', true);
		}
		return withFeatureTenant(w.tenant, () =>
			db
				.transaction(() => {
					const lease = db
						.query(
							'SELECT 1 FROM remotion_work WHERE tenant=? AND feature=? AND entity=? AND token=? AND revision=? AND expires>?',
						)
						.get(w.tenant, f, w.entity, token, w.revision, Date.now());
					if (!lease) return false;
					if (failure) {
						circuit.failure(w.tenant);
						if (failure.retryable && w.attempt < 3) {
							const retryAt =
								Date.now() + 250 * 2 ** w.attempt + randomInt(250);
							db.query(
								'UPDATE remotion_work SET token=NULL,expires=NULL,available=? WHERE tenant=? AND feature=? AND entity=? AND token=?',
							).run(retryAt, w.tenant, f, w.entity, token);
							const event = {
								tenantId: w.tenant,
								actorId: w.actor,
								featureId: f,
								entityId: w.entity,
								eventType: spec.event,
								source: '/remotion/' + f,
								data: {reason: failure.reason, attempt: w.attempt + 1, retryAt},
							};
							store.appendAuditEvent(event);
							store.publishStreamEvent(event);
							return true;
						}
						next = spec.exhausted!(row, failure.reason);
					} else circuit.success(w.tenant, now);
					if (!next) fail(500, 'EMPTY_RESULT');
					persist(ctx, row, next, delivery);
					return true;
				})
				.immediate(),
		);
	}
	return {ui: spec.ui, handle, tick};
}
