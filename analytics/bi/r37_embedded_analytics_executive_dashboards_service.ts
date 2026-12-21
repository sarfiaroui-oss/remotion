import {
	createSign,
	createVerify,
	generateKeyPairSync,
	type KeyObject,
	randomUUID,
} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch5Database} from '../../core/database/r09_batch5_store';
import {R37EmbeddedAnalyticsAdapter} from './r37_embedded_analytics_executive_dashboards_adapter';
import {
	CreateEmbeddedDashboardInputSchema,
	type EmbeddedDashboardPayload,
	R09F23_EVENT_TYPE,
	UpdateEmbeddedDashboardInputSchema,
} from './r37_embedded_analytics_executive_dashboards_schema';

export type RequestContext = {
	tenantId: string;
	actorId: string;
};

function toBase64Url(input: string | Buffer): string {
	return Buffer.from(input)
		.toString('base64')
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/g, '');
}

function fromBase64Url(input: string): string {
	return Buffer.from(
		input.replace(/-/g, '+').replace(/_/g, '/'),
		'base64',
	).toString('utf8');
}

export class R37EmbeddedAnalyticsService {
	private readonly store: R09Batch5Database;
	private readonly adapter: R37EmbeddedAnalyticsAdapter;
	private readonly breaker: TenantCircuitBreaker;
	private readonly privateKey: KeyObject;
	private readonly publicKey: KeyObject;
	private readonly publicKeyPem: string;
	private readonly publicKeyFingerprintSha256: string;

	constructor(store: R09Batch5Database) {
		this.store = store;
		this.adapter = new R37EmbeddedAnalyticsAdapter(store);
		this.breaker = new TenantCircuitBreaker(5, 30_000, 30_000);
		const pair = generateKeyPairSync('rsa', {modulusLength: 2048});
		this.privateKey = pair.privateKey;
		this.publicKey = pair.publicKey;
		const spkiPem = this.publicKey
			.export({type: 'spki', format: 'pem'})
			.toString();
		this.publicKeyPem = spkiPem;
		this.publicKeyFingerprintSha256 = canonicalSha256(spkiPem);
	}

	getJwksPublicKeyPem(): string {
		return this.publicKeyPem;
	}

	private mintRs256Jwt(claims: Record<string, unknown>): {
		jwt: string;
		verified: boolean;
	} {
		const headerB64 = toBase64Url(
			JSON.stringify({
				alg: 'RS256',
				typ: 'JWT',
				kid: this.publicKeyFingerprintSha256.slice(0, 16),
			}),
		);
		const payloadB64 = toBase64Url(JSON.stringify(claims));
		const signingInput = `${headerB64}.${payloadB64}`;

		const signer = createSign('RSA-SHA256');
		signer.update(signingInput);
		signer.end();
		const sigBuf = signer.sign(this.privateKey);
		const sigB64 = toBase64Url(sigBuf);

		const verifier = createVerify('RSA-SHA256');
		verifier.update(signingInput);
		verifier.end();
		const verified = verifier.verify(this.publicKey, sigBuf);

		return {jwt: `${signingInput}.${sigB64}`, verified};
	}

	verifyEmbedJwt(jwt: string): boolean {
		const parts = jwt.split('.');
		if (parts.length !== 3) {
			return false;
		}
		try {
			const header = JSON.parse(fromBase64Url(parts[0])) as {alg?: unknown};
			if (header?.alg !== 'RS256') {
				return false;
			}
			const payload = JSON.parse(fromBase64Url(parts[1])) as {exp?: unknown};
			const nowSec = Math.floor(Date.now() / 1000);
			if (typeof payload?.exp !== 'number' || payload.exp <= nowSec) {
				return false;
			}
		} catch {
			return false;
		}
		const signingInput = `${parts[0]}.${parts[1]}`;
		const sigBuf = Buffer.from(
			parts[2].replace(/-/g, '+').replace(/_/g, '/'),
			'base64',
		);
		const verifier = createVerify('RSA-SHA256');
		verifier.update(signingInput);
		verifier.end();
		return verifier.verify(this.publicKey, sigBuf);
	}

	create(
		ctx: RequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<EmbeddedDashboardPayload>; replayed: boolean} {
		if (!idempotencyKey || idempotencyKey.trim().length < 8) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key header (>= 8 chars) is required',
			);
		}

		const rate = this.store.consumeRateLimit(ctx.tenantId, 'R09-F23');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Per-tenant rate limit exceeded for R09-F23',
				{retryAfterMs: rate.retryAfterMs},
			);
		}

		const existing = this.adapter.findByIdempotencyKey(
			ctx.tenantId,
			idempotencyKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Idempotency key refers to a soft-deleted BI embed and cannot be resurrected',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateEmbeddedDashboardInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F23 embedded analytics payload',
				{issues: parsed.error.issues},
			);
		}

		const input = parsed.data;
		let degraded = false;
		let fallbackMode: string | null = null;
		if (
			this.breaker.getState(ctx.tenantId) === 'OPEN' ||
			input.simulateBiOutage
		) {
			if (input.simulateBiOutage) {
				this.breaker.recordFailure(ctx.tenantId);
			}
			degraded = true;
			fallbackMode = 'cached_rollup_snapshot_widget';
		} else {
			this.breaker.recordSuccess(ctx.tenantId);
		}

		const nowSec = Math.floor(Date.now() / 1000);
		const expSec = nowSec + input.ttlSeconds;
		const rlsFilters = {
			...input.rlsFilters,
			tenant_id: ctx.tenantId,
		};
		const minted = this.mintRs256Jwt({
			iss: 'remotion-r09-bi',
			sub: ctx.actorId,
			tenant_id: ctx.tenantId,
			dashboard_slug: input.dashboardSlug,
			rls_filters: rlsFilters,
			iat: nowSec,
			exp: expSec,
		});

		const payload: EmbeddedDashboardPayload = {
			dashboardSlug: input.dashboardSlug,
			title: input.title,
			ttlSeconds: input.ttlSeconds,
			rlsFilters,
			scheduleCron: input.scheduleCron ?? null,
			embedJwtRs256: minted.jwt,
			embedJwtVerified: minted.verified,
			publicKeyFingerprintSha256: this.publicKeyFingerprintSha256,
			expiresAt: new Date(expSec * 1000).toISOString(),
			degraded,
			fallbackMode,
			mintedAt: new Date().toISOString(),
		};

		const id = `bi_${randomUUID()}`;
		const record = this.adapter.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey,
			status: 'ACTIVE',
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: 'R09-F23',
			entityId: record.id,
			actorId: ctx.actorId,
			units: 1,
			unitType: 'bi_embed_mints',
			idempotencyKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F23_EVENT_TYPE,
			source: '/api/v2/remotion/r37-embedded-analytics-executive-dashboards',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'EMBED_JWT_MINTED',
				dashboardSlug: input.dashboardSlug,
				ttlSeconds: input.ttlSeconds,
			},
		});

		return {record, replayed: false};
	}

	getById(
		ctx: RequestContext,
		id: string,
	): EntityRecord<EmbeddedDashboardPayload> {
		const record = this.adapter.getActiveById(ctx.tenantId, id);
		if (!record) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Embedded BI schedule ${id} not found`,
			);
		}
		return record;
	}

	list(
		ctx: RequestContext,
		limit = 50,
	): EntityRecord<EmbeddedDashboardPayload>[] {
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: RequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<EmbeddedDashboardPayload> {
		const parsed = UpdateEmbeddedDashboardInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F23 update payload',
				{issues: parsed.error.issues},
			);
		}
		const current = this.adapter.getActiveById(ctx.tenantId, id);
		if (!current) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Embedded BI schedule ${id} not found`,
			);
		}
		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: parsed.data.status ?? current.status,
			payload: {
				...current.payload,
				ttlSeconds: parsed.data.ttlSeconds ?? current.payload.ttlSeconds,
			},
		});

		this.store.appendAuditEvent({
			eventType: R09F23_EVENT_TYPE,
			source: '/api/v2/remotion/r37-embedded-analytics-executive-dashboards',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {action: 'UPDATED', status: updated.status},
		});

		return updated;
	}

	remove(
		ctx: RequestContext,
		id: string,
	): EntityRecord<EmbeddedDashboardPayload> {
		const deleted = this.adapter.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: R09F23_EVENT_TYPE,
			source: '/api/v2/remotion/r37-embedded-analytics-executive-dashboards',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {action: 'SOFT_DELETED', deletedAt: deleted.deletedAt},
		});
		return deleted;
	}
}
