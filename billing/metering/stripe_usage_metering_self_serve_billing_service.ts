import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	hmacSha256Verify,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch4Database} from '../../core/database/r09_batch4_store';
import {StripeBillingMeteringAdapter} from './stripe_usage_metering_self_serve_billing_adapter';
import {
	type BillingEntitlementPayload,
	CreateBillingEntitlementInputSchema,
	R09F20_EVENT_TYPE,
	UpdateBillingEntitlementInputSchema,
} from './stripe_usage_metering_self_serve_billing_schema';

export type RequestContext = {
	tenantId: string;
	actorId: string;
};

export class StripeBillingMeteringService {
	private readonly store: R09Batch4Database;
	private readonly adapter: StripeBillingMeteringAdapter;
	private readonly breaker: TenantCircuitBreaker;
	private readonly webhookSecret: string;

	constructor(store: R09Batch4Database, webhookSecret: string) {
		if (webhookSecret.length < 32) {
			throw new Error('Stripe webhook secret must be >= 32 characters');
		}
		this.store = store;
		this.adapter = new StripeBillingMeteringAdapter(store);
		this.breaker = new TenantCircuitBreaker(5, 30_000, 30_000);
		this.webhookSecret = webhookSecret;
	}

	create(
		ctx: RequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<BillingEntitlementPayload>; replayed: boolean} {
		if (!idempotencyKey || idempotencyKey.trim().length < 8) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key header (>= 8 chars) is required',
			);
		}

		const rate = this.store.consumeRateLimit(ctx.tenantId, 'R09-F20');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Per-tenant rate limit exceeded for R09-F20',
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
					'Idempotency key refers to a soft-deleted billing entitlement and cannot be resurrected',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateBillingEntitlementInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F20 billing entitlement payload',
				{issues: parsed.error.issues},
			);
		}

		const input = parsed.data;
		let stripeSignatureVerified = false;
		if (input.stripeEventPayload && input.stripeSignatureHex) {
			stripeSignatureVerified = hmacSha256Verify(
				input.stripeEventPayload,
				input.stripeSignatureHex,
				this.webhookSecret,
			);
			if (!stripeSignatureVerified) {
				throw new DomainHttpError(
					403,
					'INVALID_STRIPE_SIGNATURE',
					'Stripe webhook HMAC-SHA256 signature verification failed',
				);
			}
		}

		let degraded = false;
		let fallbackMode: string | null = null;
		if (
			this.breaker.getState(ctx.tenantId) === 'OPEN' ||
			input.simulateStripeOutage
		) {
			if (input.simulateStripeOutage) {
				this.breaker.recordFailure(ctx.tenantId);
			}
			degraded = true;
			fallbackMode = 'cached_local_entitlement_ledger';
		} else {
			this.breaker.recordSuccess(ctx.tenantId);
		}

		// Aggregate live immutable usage across all features for this tenant
		const row = this.store.db
			.query(
				`SELECT COALESCE(SUM(units), 0) AS total_units
				 FROM remotion_usage_ledger
				 WHERE tenant_id = ?`,
			)
			.get(ctx.tenantId) as {total_units: number};
		const consumedUnitsSnapshot = Number(row?.total_units ?? 0);
		const overageUnits = Math.max(
			0,
			consumedUnitsSnapshot - input.includedRenderUnits,
		);
		const estimatedOverageCents = Math.ceil(
			(overageUnits / 1000) * input.overageRateCentsPer1000,
		);

		const entitlementDigestSha256 = canonicalSha256({
			tenantId: ctx.tenantId,
			planTier: input.planTier,
			billingPeriod: input.billingPeriod,
			includedRenderUnits: input.includedRenderUnits,
			consumedUnitsSnapshot,
			estimatedOverageCents,
		});

		const payload: BillingEntitlementPayload = {
			planTier: input.planTier,
			billingPeriod: input.billingPeriod,
			includedRenderUnits: input.includedRenderUnits,
			consumedUnitsSnapshot,
			overageUnits,
			estimatedOverageCents,
			stripeSignatureVerified,
			entitlementDigestSha256,
			degraded,
			fallbackMode,
			calculatedAt: new Date().toISOString(),
		};

		const id = `bil_${randomUUID()}`;
		const record = this.adapter.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey,
			status: 'ACTIVE',
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: 'R09-F20',
			entityId: record.id,
			actorId: ctx.actorId,
			units: 1,
			unitType: 'billing_snapshots',
			idempotencyKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F20_EVENT_TYPE,
			source: '/api/v2/remotion/stripe-usage-metering-self-serve-billing',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'ENTITLEMENT_CREATED',
				planTier: input.planTier,
				consumedUnitsSnapshot,
				overageUnits,
			},
		});

		return {record, replayed: false};
	}

	getById(
		ctx: RequestContext,
		id: string,
	): EntityRecord<BillingEntitlementPayload> {
		const record = this.adapter.getActiveById(ctx.tenantId, id);
		if (!record) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Billing entitlement ${id} not found`,
			);
		}
		return record;
	}

	list(
		ctx: RequestContext,
		limit = 50,
	): EntityRecord<BillingEntitlementPayload>[] {
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: RequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<BillingEntitlementPayload> {
		const parsed = UpdateBillingEntitlementInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F20 update payload',
				{issues: parsed.error.issues},
			);
		}
		const current = this.adapter.getActiveById(ctx.tenantId, id);
		if (!current) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Billing entitlement ${id} not found`,
			);
		}
		const nextPlanTier = parsed.data.planTier ?? current.payload.planTier;
		const nextIncluded =
			parsed.data.includedRenderUnits ?? current.payload.includedRenderUnits;
		const consumedUnitsSnapshot = current.payload.consumedUnitsSnapshot;
		const overageRateCentsPer1000 = 250;
		const overageUnits = Math.max(0, consumedUnitsSnapshot - nextIncluded);
		const estimatedOverageCents = Math.ceil(
			(overageUnits / 1000) * overageRateCentsPer1000,
		);
		const entitlementDigestSha256 = canonicalSha256({
			tenantId: ctx.tenantId,
			planTier: nextPlanTier,
			billingPeriod: current.payload.billingPeriod,
			includedRenderUnits: nextIncluded,
			consumedUnitsSnapshot,
			estimatedOverageCents,
		});
		const nextPayload: BillingEntitlementPayload =
			parsed.data.planTier !== undefined ||
			parsed.data.includedRenderUnits !== undefined
				? {
						...current.payload,
						planTier: nextPlanTier,
						includedRenderUnits: nextIncluded,
						overageUnits,
						estimatedOverageCents,
						entitlementDigestSha256,
						calculatedAt: new Date().toISOString(),
					}
				: {
						...current.payload,
						planTier: nextPlanTier,
						includedRenderUnits: nextIncluded,
					};

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: parsed.data.status ?? current.status,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F20_EVENT_TYPE,
			source: '/api/v2/remotion/stripe-usage-metering-self-serve-billing',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				planTier: nextPlanTier,
				status: updated.status,
				overageUnits: nextPayload.overageUnits,
				estimatedOverageCents: nextPayload.estimatedOverageCents,
			},
		});

		return updated;
	}

	remove(
		ctx: RequestContext,
		id: string,
	): EntityRecord<BillingEntitlementPayload> {
		const deleted = this.adapter.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: R09F20_EVENT_TYPE,
			source: '/api/v2/remotion/stripe-usage-metering-self-serve-billing',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {action: 'SOFT_DELETED', deletedAt: deleted.deletedAt},
		});
		return deleted;
	}
}
