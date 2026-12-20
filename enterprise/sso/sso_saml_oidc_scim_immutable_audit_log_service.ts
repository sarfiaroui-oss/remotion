import {randomUUID} from 'node:crypto';
import {
	assertSsrfSafeUrl,
	DomainHttpError,
	type EntityRecord,
	hmacSha256Sign,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch6Database} from '../../core/database/r09_batch6_store';
import {SsoScimAuditAdapter} from './sso_saml_oidc_scim_immutable_audit_log_adapter';
import {
	CreateSsoScimSyncInputSchema,
	R09F27_EVENT_TYPE,
	type SsoScimSyncPayload,
	UpdateSsoScimSyncInputSchema,
} from './sso_saml_oidc_scim_immutable_audit_log_schema';

export type RequestContext = {
	tenantId: string;
	actorId: string;
};

export class SsoScimAuditService {
	private readonly store: R09Batch6Database;
	private readonly adapter: SsoScimAuditAdapter;
	private readonly breaker: TenantCircuitBreaker;
	private readonly signingSecret: string;

	constructor(store: R09Batch6Database, signingSecret: string) {
		if (signingSecret.length < 32) {
			throw new Error('SSO/SCIM signingSecret must be >= 32 characters');
		}
		this.store = store;
		this.adapter = new SsoScimAuditAdapter(store);
		this.breaker = new TenantCircuitBreaker(5, 30_000, 30_000);
		this.signingSecret = signingSecret;
	}

	create(
		ctx: RequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<SsoScimSyncPayload>; replayed: boolean} {
		if (!idempotencyKey || idempotencyKey.trim().length < 8) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key header (>= 8 chars) is required',
			);
		}

		const rate = this.store.consumeRateLimit(ctx.tenantId, 'R09-F27');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Per-tenant rate limit exceeded for R09-F27',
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
					'Idempotency key refers to a soft-deleted SCIM sync and cannot be resurrected',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateSsoScimSyncInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F27 SSO/SCIM payload',
				{issues: parsed.error.issues},
			);
		}

		const input = parsed.data;
		assertSsrfSafeUrl(input.idpIssuerUrl);

		let degraded = false;
		let fallbackMode: string | null = null;
		if (
			this.breaker.getState(ctx.tenantId) === 'OPEN' ||
			input.simulateIdpOutage
		) {
			if (input.simulateIdpOutage) {
				this.breaker.recordFailure(ctx.tenantId);
			}
			degraded = true;
			fallbackMode = 'cached_rebac_tuple_snapshot';
		} else {
			this.breaker.recordSuccess(ctx.tenantId);
		}

		const tupleSet = new Set<string>();
		for (const group of input.scimGroups) {
			for (const memberId of group.memberIds) {
				tupleSet.add(
					`tenant:${ctx.tenantId}/group:${group.scimGroupId}#${group.rebacRole}@user:${memberId}`,
				);
			}
		}
		const mappedRebacTuples = [...tupleSet].sort();
		const syncReceiptHmacSha256 = hmacSha256Sign(
			JSON.stringify({
				tenantId: ctx.tenantId,
				protocol: input.protocol,
				idpIssuerUrl: input.idpIssuerUrl,
				mappedRebacTuples,
			}),
			this.signingSecret,
		);

		const payload: SsoScimSyncPayload = {
			protocol: input.protocol,
			idpIssuerUrl: input.idpIssuerUrl,
			mappedRebacTuples,
			tupleCount: mappedRebacTuples.length,
			syncReceiptHmacSha256,
			degraded,
			fallbackMode,
			syncedAt: new Date().toISOString(),
		};

		const id = `scim_${randomUUID()}`;
		const record = this.adapter.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey,
			status: 'SYNCED',
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: 'R09-F27',
			entityId: record.id,
			actorId: ctx.actorId,
			units: mappedRebacTuples.length,
			unitType: 'scim_rebac_tuples',
			idempotencyKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F27_EVENT_TYPE,
			source: '/api/v2/remotion/sso-saml-oidc-scim-immutable-audit-log',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'SCIM_SYNCED',
				protocol: input.protocol,
				tupleCount: mappedRebacTuples.length,
			},
		});

		return {record, replayed: false};
	}

	getById(ctx: RequestContext, id: string): EntityRecord<SsoScimSyncPayload> {
		const record = this.adapter.getActiveById(ctx.tenantId, id);
		if (!record) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`SSO/SCIM sync ${id} not found`,
			);
		}
		return record;
	}

	list(ctx: RequestContext, limit = 50): EntityRecord<SsoScimSyncPayload>[] {
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: RequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<SsoScimSyncPayload> {
		const parsed = UpdateSsoScimSyncInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F27 update payload',
				{issues: parsed.error.issues},
			);
		}
		const current = this.adapter.getActiveById(ctx.tenantId, id);
		if (!current) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`SSO/SCIM sync ${id} not found`,
			);
		}
		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: parsed.data.status ?? current.status,
			payload: current.payload,
		});

		this.store.appendAuditEvent({
			eventType: R09F27_EVENT_TYPE,
			source: '/api/v2/remotion/sso-saml-oidc-scim-immutable-audit-log',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {action: 'UPDATED', status: updated.status},
		});

		return updated;
	}

	remove(ctx: RequestContext, id: string): EntityRecord<SsoScimSyncPayload> {
		const deleted = this.adapter.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: R09F27_EVENT_TYPE,
			source: '/api/v2/remotion/sso-saml-oidc-scim-immutable-audit-log',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {action: 'SOFT_DELETED', deletedAt: deleted.deletedAt},
		});
		return deleted;
	}
}
