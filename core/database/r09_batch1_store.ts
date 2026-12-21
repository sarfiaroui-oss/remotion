import {Database} from 'bun:sqlite';
import {AsyncLocalStorage} from 'node:async_hooks';
import {
	createCipheriv,
	createDecipheriv,
	createHash,
	createHmac,
	generateKeyPairSync,
	randomBytes,
	randomUUID,
	sign,
	timingSafeEqual,
	verify,
} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createSqliteApiKeyStore} from '../auth/remotion_auth_guard';

export type Batch1TableName =
	| 'remotion_core_f01_state_f01'
	| 'remotion_core_f02_state_f02'
	| 'remotion_core_f03_state_f03'
	| 'remotion_core_f04_state_f04'
	| 'remotion_core_f05_state_f05';

export type EntityRecord<TPayload> = {
	id: string;
	tenantId: string;
	idempotencyKey: string;
	status: string;
	payload: TPayload;
	auditChecksum: string;
	version: number;
	deletedAt: string | null;
	createdAt: string;
	updatedAt: string;
};

export type CloudEventEnvelope<TData = unknown> = {
	specversion: '1.0';
	id: string;
	type: string;
	source: string;
	time: string;
	datacontenttype: 'application/json';
	tenantid: string;
	actorid: string;
	subject: string;
	data: TData;
	prevHash: string;
	eventHash: string;
};

export type UsageLedgerRow = {
	ledgerId: string;
	tenantId: string;
	featureId: string;
	entityId: string;
	actorId: string;
	units: number;
	unitType: string;
	idempotencyKey: string;
	entryChecksum: string;
	createdAt: string;
};

export class DomainHttpError extends Error {
	readonly status: number;
	readonly code: string;
	readonly details: Record<string, unknown> | null;

	constructor(
		status: number,
		code: string,
		message: string,
		details: Record<string, unknown> | null = null,
	) {
		super(message);
		this.name = 'DomainHttpError';
		this.status = status;
		this.code = code;
		this.details = details;
	}
}

export function stableSerialize(value: unknown): string {
	if (value === null || typeof value !== 'object') {
		return JSON.stringify(value);
	}
	if (Array.isArray(value)) {
		return '[' + value.map((item) => stableSerialize(item)).join(',') + ']';
	}
	const entries = Object.entries(value as Record<string, unknown>)
		.filter(([, v]) => v !== undefined)
		.sort(([a], [b]) => a.localeCompare(b));
	return (
		'{' +
		entries
			.map(([k, v]) => `${JSON.stringify(k)}:${stableSerialize(v)}`)
			.join(',') +
		'}'
	);
}

export function canonicalSha256(value: unknown): string {
	const serialized = typeof value === 'string' ? value : stableSerialize(value);
	return createHash('sha256').update(serialized).digest('hex');
}

export function hmacSha256Sign(payload: string, secret: string): string {
	if (secret.length < 32) {
		throw new DomainHttpError(
			500,
			'INVALID_SIGNING_SECRET',
			'Signing secret must be at least 32 characters',
		);
	}
	return createHmac('sha256', secret).update(payload).digest('hex');
}

export function hmacSha256Verify(
	payload: string,
	signatureHex: string,
	secret: string,
): boolean {
	if (secret.length < 32 || !/^[a-f0-9]{64}$/i.test(signatureHex)) {
		return false;
	}
	const expected = Buffer.from(hmacSha256Sign(payload, secret), 'hex');
	const actual = Buffer.from(signatureHex, 'hex');
	if (expected.length !== actual.length) {
		return false;
	}
	return timingSafeEqual(new Uint8Array(expected), new Uint8Array(actual));
}

export function aes256GcmEncrypt(
	plaintext: string,
	keySecret: string,
): {ivHex: string; tagHex: string; ciphertextHex: string} {
	if (keySecret.length < 32) {
		throw new DomainHttpError(
			500,
			'INVALID_ENCRYPTION_KEY',
			'Encryption key secret must be at least 32 characters',
		);
	}
	const key = new Uint8Array(createHash('sha256').update(keySecret).digest());
	const iv = randomBytes(12);
	const cipher = createCipheriv('aes-256-gcm', key, new Uint8Array(iv));
	const encrypted = Buffer.concat([
		new Uint8Array(cipher.update(plaintext, 'utf8')),
		new Uint8Array(cipher.final()),
	]);
	const tag = cipher.getAuthTag();
	return {
		ivHex: iv.toString('hex'),
		tagHex: tag.toString('hex'),
		ciphertextHex: encrypted.toString('hex'),
	};
}

export function aes256GcmDecrypt(
	bundle: {ivHex: string; tagHex: string; ciphertextHex: string},
	keySecret: string,
): string {
	if (keySecret.length < 32) {
		throw new DomainHttpError(
			500,
			'INVALID_ENCRYPTION_KEY',
			'Encryption key secret must be at least 32 characters',
		);
	}
	const key = new Uint8Array(createHash('sha256').update(keySecret).digest());
	const decipher = createDecipheriv(
		'aes-256-gcm',
		key,
		new Uint8Array(Buffer.from(bundle.ivHex, 'hex')),
	);
	decipher.setAuthTag(new Uint8Array(Buffer.from(bundle.tagHex, 'hex')));
	const decrypted = Buffer.concat([
		new Uint8Array(
			decipher.update(new Uint8Array(Buffer.from(bundle.ciphertextHex, 'hex'))),
		),
		new Uint8Array(decipher.final()),
	]);
	return decrypted.toString('utf8');
}

export type Ed25519KeyPair = {
	publicKeyPem: string;
	privateKeyPem: string;
	keyId: string;
};

export function generateEd25519KeyPair(): Ed25519KeyPair {
	const {publicKey, privateKey} = generateKeyPairSync('ed25519');
	const publicKeyPem = publicKey
		.export({type: 'spki', format: 'pem'})
		.toString();
	const privateKeyPem = privateKey
		.export({type: 'pkcs8', format: 'pem'})
		.toString();
	const keyId = canonicalSha256(publicKeyPem).slice(0, 16);
	return {publicKeyPem, privateKeyPem, keyId};
}

export function ed25519Sign(payload: string, privateKeyPem: string): string {
	return sign(null, new TextEncoder().encode(payload), privateKeyPem).toString(
		'base64url',
	);
}

export function ed25519Verify(
	payload: string,
	signatureBase64Url: string,
	publicKeyPem: string,
): boolean {
	try {
		return verify(
			null,
			new TextEncoder().encode(payload),
			publicKeyPem,
			new Uint8Array(Buffer.from(signatureBase64Url, 'base64url')),
		);
	} catch {
		return false;
	}
}

export function assertSsrfSafeUrl(rawUrl: string): URL {
	let parsed: URL;
	try {
		parsed = new URL(rawUrl);
	} catch {
		throw new DomainHttpError(
			400,
			'INVALID_CALLBACK_URL',
			'Callback URL is malformed',
		);
	}
	if (parsed.protocol !== 'https:') {
		throw new DomainHttpError(
			400,
			'UNSAFE_CALLBACK_PROTOCOL',
			'Only https:// callback URLs are permitted',
		);
	}
	const rawHost = parsed.hostname
		.toLowerCase()
		.replace(/^\[/, '')
		.replace(/\]$/, '');
	const host = rawHost.startsWith('::ffff:') ? rawHost.slice(7) : rawHost;
	const blockedHosts = new Set([
		'localhost',
		'127.0.0.1',
		'::1',
		'::',
		'0.0.0.0',
		'169.254.169.254',
		'metadata.google.internal',
		'metadata.goog',
	]);
	const isPrivateIpv4 = (h: string): boolean =>
		/^127\./.test(h) ||
		/^10\./.test(h) ||
		/^0\./.test(h) ||
		/^192\.168\./.test(h) ||
		/^172\.(1[6-9]|2\d|3[0-1])\./.test(h) ||
		/^169\.254\./.test(h) ||
		/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h);
	const isHexIpv4Mapped = (h: string): boolean => {
		const m = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(h);
		if (!m) return false;
		const hi = Number.parseInt(m[1]!, 16);
		const lo = Number.parseInt(m[2]!, 16);
		const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
		return isPrivateIpv4(ipv4) || blockedHosts.has(ipv4);
	};
	const isNumericOrHexIp =
		/^\d+$/.test(host) ||
		/^0x[0-9a-f]+$/i.test(host) ||
		/^0[0-7]+\./.test(host);
	const isPrivateIpv6 =
		rawHost.includes(':') &&
		(rawHost.startsWith('fc') ||
			rawHost.startsWith('fd') ||
			rawHost.startsWith('fe80:') ||
			rawHost === '::1' ||
			rawHost === '::');
	if (
		blockedHosts.has(rawHost) ||
		blockedHosts.has(host) ||
		host.endsWith('.local') ||
		host.endsWith('.localhost') ||
		host.endsWith('.internal') ||
		isPrivateIpv4(host) ||
		isHexIpv4Mapped(host) ||
		isNumericOrHexIp ||
		isPrivateIpv6
	) {
		throw new DomainHttpError(
			400,
			'SSRF_BLOCKED',
			'Callback URL targets a blocked private or metadata network',
		);
	}
	return parsed;
}

export type DagNode = {
	id: string;
	dependsOn: readonly string[];
};

export function validateAcyclicDag(
	nodes: readonly DagNode[],
	maxNodes = 256,
): string[] {
	if (nodes.length === 0) {
		throw new DomainHttpError(
			400,
			'EMPTY_DAG',
			'DAG must contain at least one node',
		);
	}
	if (nodes.length > maxNodes) {
		throw new DomainHttpError(
			400,
			'DAG_COMPLEXITY_EXCEEDED',
			`DAG exceeds maximum bounded node count (${maxNodes})`,
		);
	}
	const nodeSet = new Set<string>();
	const inDegree = new Map<string, number>();
	const adj = new Map<string, string[]>();

	for (const node of nodes) {
		if (nodeSet.has(node.id)) {
			throw new DomainHttpError(
				400,
				'DUPLICATE_DAG_NODE',
				`Duplicate DAG node: ${node.id}`,
			);
		}
		nodeSet.add(node.id);
		inDegree.set(node.id, 0);
		adj.set(node.id, []);
	}

	for (const node of nodes) {
		for (const dep of node.dependsOn) {
			if (!nodeSet.has(dep)) {
				throw new DomainHttpError(
					400,
					'UNKNOWN_DAG_DEPENDENCY',
					`Node ${node.id} depends on unknown node ${dep}`,
				);
			}
			adj.get(dep)!.push(node.id);
			inDegree.set(node.id, (inDegree.get(node.id) ?? 0) + 1);
		}
	}

	const queue: string[] = [];
	for (const [id, deg] of inDegree.entries()) {
		if (deg === 0) {
			queue.push(id);
		}
	}
	queue.sort();

	const order: string[] = [];
	while (queue.length > 0) {
		const current = queue.shift()!;
		order.push(current);
		const neighbors = [...(adj.get(current) ?? [])].sort();
		for (const next of neighbors) {
			const nextDeg = (inDegree.get(next) ?? 0) - 1;
			inDegree.set(next, nextDeg);
			if (nextDeg === 0) {
				queue.push(next);
				queue.sort();
			}
		}
	}

	if (order.length !== nodes.length) {
		throw new DomainHttpError(
			400,
			'DAG_CYCLE_DETECTED',
			'Cycle detected in DAG; topological execution is impossible',
		);
	}

	return order;
}

export class TenantCircuitBreaker {
	private readonly failuresByTenant = new Map<string, number[]>();
	private readonly openedUntilByTenant = new Map<string, number>();
	private readonly failureThreshold: number;
	private readonly windowMs: number;
	private readonly cooldownMs: number;

	constructor(failureThreshold = 5, windowMs = 30_000, cooldownMs = 30_000) {
		this.failureThreshold = failureThreshold;
		this.windowMs = windowMs;
		this.cooldownMs = cooldownMs;
	}

	getState(
		tenantId: string,
		nowMs = Date.now(),
	): 'CLOSED' | 'OPEN' | 'HALF_OPEN' {
		const openedUntil = this.openedUntilByTenant.get(tenantId);
		if (openedUntil === undefined) {
			return 'CLOSED';
		}
		if (nowMs < openedUntil) {
			return 'OPEN';
		}
		return 'HALF_OPEN';
	}

	recordSuccess(tenantId: string): void {
		this.failuresByTenant.delete(tenantId);
		this.openedUntilByTenant.delete(tenantId);
	}

	recordFailure(tenantId: string, nowMs = Date.now()): void {
		const recent = (this.failuresByTenant.get(tenantId) ?? []).filter(
			(ts) => nowMs - ts <= this.windowMs,
		);
		recent.push(nowMs);
		this.failuresByTenant.set(tenantId, recent);
		if (recent.length >= this.failureThreshold) {
			this.openedUntilByTenant.set(tenantId, nowMs + this.cooldownMs);
		}
	}
}

export class R09Batch1Database {
	readonly db: Database;

	constructor(filename = ':memory:') {
		this.db = new Database(filename, {create: true});
		this.db.exec(
			'PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA recursive_triggers = ON;',
		);
		this.db.exec('PRAGMA foreign_keys = ON;');
		createSqliteApiKeyStore(this.db);
		const migrationPath = resolve(
			import.meta.dir,
			'migrations/20261219000000_r09_batch1_f01_f05.sql',
		);
		const sql = readFileSync(migrationPath, 'utf8');
		this.db.exec(sql);
	}

	consumeRateLimit(
		tenantId: string,
		featureId: string,
		capacity = 60,
		refillPerSec = 10,
		cost = 1,
		nowMs = Date.now(),
	): {allowed: boolean; remaining: number; retryAfterMs: number} {
		if (
			![capacity, refillPerSec, cost].every(
				(x) => Number.isFinite(x) && x > 0,
			) ||
			cost > capacity ||
			!Number.isSafeInteger(nowMs) ||
			nowMs < 0
		)
			throw new RangeError('Invalid rate limit');
		return this.db
			.transaction(() => {
				const bucketKey = JSON.stringify([tenantId, featureId]);
				const row = this.db
					.query(
						`SELECT tokens, capacity, refill_per_sec, last_refill_ms
				 FROM remotion_rate_limit_buckets
				 WHERE bucket_key = ?`,
					)
					.get(bucketKey) as {
					tokens: number;
					capacity: number;
					refill_per_sec: number;
					last_refill_ms: number;
				} | null;

				let tokens = capacity;
				if (row) {
					nowMs = Math.max(nowMs, row.last_refill_ms);
					const elapsedSec = (nowMs - row.last_refill_ms) / 1000;
					tokens = Math.min(
						capacity,
						row.tokens + elapsedSec * row.refill_per_sec,
					);
				}

				if (tokens < cost) {
					const deficit = cost - tokens;
					const retryAfterMs = Math.ceil((deficit / refillPerSec) * 1000);
					this.db
						.query(
							`INSERT INTO remotion_rate_limit_buckets (bucket_key, tenant_id, tokens, capacity, refill_per_sec, last_refill_ms)
					 VALUES (?, ?, ?, ?, ?, ?)
					 ON CONFLICT(bucket_key) DO UPDATE SET tokens = excluded.tokens, capacity=excluded.capacity, refill_per_sec=excluded.refill_per_sec, last_refill_ms = excluded.last_refill_ms`,
						)
						.run(bucketKey, tenantId, tokens, capacity, refillPerSec, nowMs);
					return {allowed: false, remaining: 0, retryAfterMs};
				}

				const remaining = tokens - cost;
				this.db
					.query(
						`INSERT INTO remotion_rate_limit_buckets (bucket_key, tenant_id, tokens, capacity, refill_per_sec, last_refill_ms)
				 VALUES (?, ?, ?, ?, ?, ?)
				 ON CONFLICT(bucket_key) DO UPDATE SET tokens = excluded.tokens, capacity = excluded.capacity, refill_per_sec = excluded.refill_per_sec, last_refill_ms = excluded.last_refill_ms`,
					)
					.run(bucketKey, tenantId, remaining, capacity, refillPerSec, nowMs);
				return {
					allowed: true,
					remaining: Math.floor(remaining),
					retryAfterMs: 0,
				};
			})
			.immediate();
	}

	recordUsage(input: {
		tenantId: string;
		featureId: string;
		entityId: string;
		actorId: string;
		units: number;
		unitType: string;
		idempotencyKey: string;
	}): UsageLedgerRow {
		if (
			!Number.isSafeInteger(input.units) ||
			input.units <= 0 ||
			!input.idempotencyKey.trim()
		)
			throw new DomainHttpError(
				400,
				'INVALID_USAGE',
				'Positive integer units and an idempotency key required',
			);
		return this.db
			.transaction(() => {
				const existing = this.db
					.query(
						`SELECT ledger_id, tenant_id, feature_id, entity_id, actor_id, units, unit_type, idempotency_key, entry_checksum, created_at
				 FROM remotion_usage_ledger
				 WHERE tenant_id = ? AND feature_id = ? AND idempotency_key = ?`,
					)
					.get(input.tenantId, input.featureId, input.idempotencyKey) as {
					ledger_id: string;
					tenant_id: string;
					feature_id: string;
					entity_id: string;
					actor_id: string;
					units: number;
					unit_type: string;
					idempotency_key: string;
					entry_checksum: string;
					created_at: string;
				} | null;

				if (existing) {
					if (
						existing.entity_id !== input.entityId ||
						existing.actor_id !== input.actorId ||
						existing.units !== input.units ||
						existing.unit_type !== input.unitType
					)
						throw new DomainHttpError(
							409,
							'USAGE_CONFLICT',
							'Usage key already bound to different input',
						);
					return {
						ledgerId: existing.ledger_id,
						tenantId: existing.tenant_id,
						featureId: existing.feature_id,
						entityId: existing.entity_id,
						actorId: existing.actor_id,
						units: existing.units,
						unitType: existing.unit_type,
						idempotencyKey: existing.idempotency_key,
						entryChecksum: existing.entry_checksum,
						createdAt: existing.created_at,
					};
				}

				const ledgerId = `ldg_${randomUUID()}`;
				const createdAt = new Date().toISOString();
				const entryChecksum = canonicalSha256({
					ledgerId,
					tenantId: input.tenantId,
					featureId: input.featureId,
					entityId: input.entityId,
					actorId: input.actorId,
					units: input.units,
					unitType: input.unitType,
					idempotencyKey: input.idempotencyKey,
					createdAt,
				});

				this.db
					.query(
						`INSERT INTO remotion_usage_ledger
				 (ledger_id, tenant_id, feature_id, entity_id, actor_id, units, unit_type, idempotency_key, entry_checksum, created_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					)
					.run(
						ledgerId,
						input.tenantId,
						input.featureId,
						input.entityId,
						input.actorId,
						input.units,
						input.unitType,
						input.idempotencyKey,
						entryChecksum,
						createdAt,
					);

				return {
					ledgerId,
					tenantId: input.tenantId,
					featureId: input.featureId,
					entityId: input.entityId,
					actorId: input.actorId,
					units: input.units,
					unitType: input.unitType,
					idempotencyKey: input.idempotencyKey,
					entryChecksum,
					createdAt,
				};
			})
			.immediate();
	}

	getTenantUsageTotal(tenantId: string, featureId: string | null): number {
		if (featureId) {
			const row = this.db
				.query(
					`SELECT COALESCE(SUM(units), 0) AS total
					 FROM remotion_usage_ledger
					 WHERE tenant_id = ? AND feature_id = ?`,
				)
				.get(tenantId, featureId) as {total: number};
			return row.total;
		}
		const row = this.db
			.query(
				`SELECT COALESCE(SUM(units), 0) AS total
				 FROM remotion_usage_ledger
				 WHERE tenant_id = ?`,
			)
			.get(tenantId) as {total: number};
		return row.total;
	}

	appendAuditEvent<TData>(input: {
		eventType: string;
		source: string;
		tenantId: string;
		actorId: string;
		entityId: string;
		data: TData;
	}): CloudEventEnvelope<TData> {
		return this.db
			.transaction((): CloudEventEnvelope<TData> => {
				const lastRow = this.db
					.query(
						`SELECT event_hash FROM remotion_audit_events
				 WHERE tenant_id = ?
				 ORDER BY seq DESC LIMIT 1`,
					)
					.get(input.tenantId) as {event_hash: string} | null;

				const prevHash = lastRow ? lastRow.event_hash : 'GENESIS';
				const eventId = `evt_${randomUUID()}`;
				const createdAt = new Date().toISOString();
				const dataJson = stableSerialize(input.data);
				const eventHash = canonicalSha256({
					eventId,
					eventType: input.eventType,
					source: input.source,
					tenantId: input.tenantId,
					actorId: input.actorId,
					entityId: input.entityId,
					dataJson,
					prevHash,
					createdAt,
				});

				this.db
					.query(
						`INSERT INTO remotion_audit_events
				 (event_id, specversion, event_type, source, tenant_id, actor_id, entity_id, data_json, prev_hash, event_hash, created_at)
				 VALUES (?, '1.0', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					)
					.run(
						eventId,
						input.eventType,
						input.source,
						input.tenantId,
						input.actorId,
						input.entityId,
						dataJson,
						prevHash,
						eventHash,
						createdAt,
					);

				return {
					specversion: '1.0',
					id: eventId,
					type: input.eventType,
					source: input.source,
					time: createdAt,
					datacontenttype: 'application/json',
					tenantid: input.tenantId,
					actorid: input.actorId,
					subject: input.entityId,
					data: input.data,
					prevHash,
					eventHash,
				};
			})
			.immediate();
	}

	listAuditEvents(tenantId: string, entityId: string): CloudEventEnvelope[] {
		const rows = this.db
			.query(
				`SELECT event_id, event_type, source, tenant_id, actor_id, entity_id, data_json, prev_hash, event_hash, created_at
				 FROM remotion_audit_events
				 WHERE tenant_id = ? AND entity_id = ?
				 ORDER BY seq ASC`,
			)
			.all(tenantId, entityId) as Array<{
			event_id: string;
			event_type: string;
			source: string;
			tenant_id: string;
			actor_id: string;
			entity_id: string;
			data_json: string;
			prev_hash: string;
			event_hash: string;
			created_at: string;
		}>;

		return rows.map((r) => ({
			specversion: '1.0',
			id: r.event_id,
			type: r.event_type,
			source: r.source,
			time: r.created_at,
			datacontenttype: 'application/json',
			tenantid: r.tenant_id,
			actorid: r.actor_id,
			subject: r.entity_id,
			data: JSON.parse(r.data_json),
			prevHash: r.prev_hash,
			eventHash: r.event_hash,
		}));
	}

	verifyAuditChain(tenantId: string): {valid: boolean; count: number} {
		const rows = this.db
			.query(
				`SELECT event_id, event_type, source, tenant_id, actor_id, entity_id, data_json, prev_hash, event_hash, created_at
				 FROM remotion_audit_events
				 WHERE tenant_id = ?
				 ORDER BY seq ASC`,
			)
			.all(tenantId) as Array<{
			event_id: string;
			event_type: string;
			source: string;
			tenant_id: string;
			actor_id: string;
			entity_id: string;
			data_json: string;
			prev_hash: string;
			event_hash: string;
			created_at: string;
		}>;

		let expectedPrev = 'GENESIS';
		for (const r of rows) {
			if (r.prev_hash !== expectedPrev) {
				return {valid: false, count: rows.length};
			}
			const recomputed = canonicalSha256({
				eventId: r.event_id,
				eventType: r.event_type,
				source: r.source,
				tenantId: r.tenant_id,
				actorId: r.actor_id,
				entityId: r.entity_id,
				dataJson: r.data_json,
				prevHash: r.prev_hash,
				createdAt: r.created_at,
			});
			if (recomputed !== r.event_hash) {
				return {valid: false, count: rows.length};
			}
			expectedPrev = r.event_hash;
		}
		return {valid: true, count: rows.length};
	}

	close(): void {
		this.db.close();
	}
}

// Some feature adapters predate the tenant argument on raw reads. Keep their
// one-argument call shape while requiring a trusted request or worker scope.
const tenants = new AsyncLocalStorage<string>();
export function withFeatureTenant<T>(tenantId: string, operation: () => T): T {
	return tenants.run(requireFeatureTenant(tenantId), operation);
}

export function requireFeatureTenant(tenantId: string | null): string {
	const scope = tenants.getStore();
	const id = tenantId ?? scope;
	if (
		typeof id !== 'string' ||
		!id.trim() ||
		(scope !== undefined && scope !== id)
	)
		throw new DomainHttpError(
			403,
			'TENANT_MISMATCH',
			'A matching tenant context is required',
		);
	return id;
}

// A delete races with both edits and other deletes. Never report a tombstone
// unless this connection actually committed it at the observed version.
export function commitDeletion<T>(
	db: Database,
	table: string,
	current: EntityRecord<T>,
	expectedVersion: number | null,
	status: 'DELETED' | 'SOFT_DELETED',
): EntityRecord<T> {
	if (
		!/^(?:remotion_[a-z0-9_]+_f[0-9]{2}|r09_f[0-9]{2}_[a-z0-9_]+)$/.test(table)
	)
		throw new Error('Unknown feature table');
	if (expectedVersion !== null && expectedVersion !== current.version)
		throw new DomainHttpError(
			409,
			'VERSION_CONFLICT',
			'Reload the latest version before deleting',
		);
	const now = new Date().toISOString();
	const version = current.version + 1;
	const auditChecksum = canonicalSha256({
		id: current.id,
		tenantId: current.tenantId,
		idempotencyKey: current.idempotencyKey,
		status,
		version,
		deletedAt: now,
		previous: current.auditChecksum,
	});
	const result = db
		.query(`UPDATE ${table} SET status=?, deleted_at=?, version=?, updated_at=?, audit_checksum=?
 WHERE id=? AND tenant_id=? AND version=? AND deleted_at IS NULL`)
		.run(
			status,
			now,
			version,
			now,
			auditChecksum,
			current.id,
			current.tenantId,
			current.version,
		);
	if (result.changes !== 1)
		throw new DomainHttpError(
			409,
			'VERSION_CONFLICT',
			'Concurrent modification during deletion',
		);
	return {
		...current,
		status,
		version,
		deletedAt: now,
		updatedAt: now,
		auditChecksum,
	};
}

export class R09EntityRepository<TPayload> {
	private readonly db: Database;
	private readonly table: Batch1TableName;

	constructor(store: R09Batch1Database, table: Batch1TableName) {
		this.db = store.db;
		this.table = table;
	}

	private mapRow(row: {
		id: string;
		tenant_id: string;
		idempotency_key: string;
		status: string;
		payload_json: string;
		audit_checksum: string;
		version: number;
		deleted_at: string | null;
		created_at: string;
		updated_at: string;
	}): EntityRecord<TPayload> {
		return {
			id: row.id,
			tenantId: row.tenant_id,
			idempotencyKey: row.idempotency_key,
			status: row.status,
			payload: JSON.parse(row.payload_json) as TPayload,
			auditChecksum: row.audit_checksum,
			version: row.version,
			deletedAt: row.deleted_at,
			createdAt: row.created_at,
			updatedAt: row.updated_at,
		};
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<TPayload> | null {
		const row = this.db
			.query(
				`SELECT id, tenant_id, idempotency_key, status, payload_json, audit_checksum, version, deleted_at, created_at, updated_at
				 FROM ${this.table}
				 WHERE tenant_id = ? AND idempotency_key = ?`,
			)
			.get(tenantId, idempotencyKey) as {
			id: string;
			tenant_id: string;
			idempotency_key: string;
			status: string;
			payload_json: string;
			audit_checksum: string;
			version: number;
			deleted_at: string | null;
			created_at: string;
			updated_at: string;
		} | null;
		return row ? this.mapRow(row) : null;
	}

	getActiveById(tenantId: string, id: string): EntityRecord<TPayload> | null {
		const row = this.db
			.query(
				`SELECT id, tenant_id, idempotency_key, status, payload_json, audit_checksum, version, deleted_at, created_at, updated_at
				 FROM ${this.table}
				 WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
			)
			.get(id, tenantId) as {
			id: string;
			tenant_id: string;
			idempotency_key: string;
			status: string;
			payload_json: string;
			audit_checksum: string;
			version: number;
			deleted_at: string | null;
			created_at: string;
			updated_at: string;
		} | null;
		return row ? this.mapRow(row) : null;
	}

	getRawById(
		id: string,
		tenantId: string | null = null,
	): EntityRecord<TPayload> | null {
		const row = this.db
			.query(
				`SELECT id, tenant_id, idempotency_key, status, payload_json, audit_checksum, version, deleted_at, created_at, updated_at
				 FROM ${this.table}
				 WHERE id = ? AND tenant_id = ?`,
			)
			.get(id, requireFeatureTenant(tenantId)) as {
			id: string;
			tenant_id: string;
			idempotency_key: string;
			status: string;
			payload_json: string;
			audit_checksum: string;
			version: number;
			deleted_at: string | null;
			created_at: string;
			updated_at: string;
		} | null;
		return row ? this.mapRow(row) : null;
	}

	listActive(tenantId: string, limit = 50): EntityRecord<TPayload>[] {
		const clamped = Math.max(1, Math.min(200, limit));
		const rows = this.db
			.query(
				`SELECT id, tenant_id, idempotency_key, status, payload_json, audit_checksum, version, deleted_at, created_at, updated_at
				 FROM ${this.table}
				 WHERE tenant_id = ? AND deleted_at IS NULL
				 ORDER BY created_at DESC
				 LIMIT ?`,
			)
			.all(tenantId, clamped) as Array<{
			id: string;
			tenant_id: string;
			idempotency_key: string;
			status: string;
			payload_json: string;
			audit_checksum: string;
			version: number;
			deleted_at: string | null;
			created_at: string;
			updated_at: string;
		}>;
		return rows.map((r) => this.mapRow(r));
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: TPayload;
	}): EntityRecord<TPayload> {
		const now = new Date().toISOString();
		const payloadJson = stableSerialize(input.payload);
		const auditChecksum = canonicalSha256({
			id: input.id,
			tenantId: input.tenantId,
			idempotencyKey: input.idempotencyKey,
			status: input.status,
			payloadJson,
			version: 1,
		});
		this.db
			.query(
				`INSERT INTO ${this.table}
				 (id, tenant_id, idempotency_key, status, payload_json, audit_checksum, version, deleted_at, created_at, updated_at)
				 VALUES (?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)`,
			)
			.run(
				input.id,
				input.tenantId,
				input.idempotencyKey,
				input.status,
				payloadJson,
				auditChecksum,
				now,
				now,
			);
		return {
			id: input.id,
			tenantId: input.tenantId,
			idempotencyKey: input.idempotencyKey,
			status: input.status,
			payload: input.payload,
			auditChecksum,
			version: 1,
			deletedAt: null,
			createdAt: now,
			updatedAt: now,
		};
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: TPayload;
	}): EntityRecord<TPayload> {
		const raw = this.getRawById(input.id, input.tenantId);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Entity ${input.id} not found`,
			);
		}
		if (raw.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				'Soft-deleted entities cannot be modified or resurrected',
			);
		}
		const nextVersion = input.expectedVersion + 1;
		const now = new Date().toISOString();
		const payloadJson = stableSerialize(input.payload);
		const auditChecksum = canonicalSha256({
			id: raw.id,
			tenantId: raw.tenantId,
			idempotencyKey: raw.idempotencyKey,
			status: input.status,
			payloadJson,
			version: nextVersion,
		});
		const result = this.db
			.query(
				`UPDATE ${this.table}
				 SET status = ?, payload_json = ?, audit_checksum = ?, version = ?, updated_at = ?
				 WHERE id = ? AND tenant_id = ? AND version = ? AND deleted_at IS NULL`,
			)
			.run(
				input.status,
				payloadJson,
				auditChecksum,
				nextVersion,
				now,
				input.id,
				input.tenantId,
				input.expectedVersion,
			);
		if (result.changes === 0) {
			throw new DomainHttpError(
				409,
				'VERSION_CONFLICT',
				`Optimistic lock conflict: expected version ${input.expectedVersion}`,
			);
		}
		return {
			id: raw.id,
			tenantId: raw.tenantId,
			idempotencyKey: raw.idempotencyKey,
			status: input.status,
			payload: input.payload,
			auditChecksum,
			version: nextVersion,
			deletedAt: null,
			createdAt: raw.createdAt,
			updatedAt: now,
		};
	}

	softDelete(
		tenantId: string,
		id: string,
		expectedVersion: number | null = null,
	): EntityRecord<TPayload> {
		const raw = this.getRawById(id, tenantId);
		if (!raw) {
			throw new DomainHttpError(404, 'NOT_FOUND', `Entity ${id} not found`);
		}
		if (raw.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ALREADY_DELETED',
				`Entity ${id} has already been soft-deleted`,
			);
		}
		return commitDeletion(this.db, this.table, raw, expectedVersion, 'DELETED');
	}
}
