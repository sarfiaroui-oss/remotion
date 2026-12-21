import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	hmacSha256Sign,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import {
	R09Batch15EntityRepository,
	type R09Batch15Database,
} from '../../core/database/r09_batch15_store';
import {buildEcommerceFeedAdPayload} from './live_ecommerce_feed_ad_engine_adapter';
import {
	EcommerceFeedCreateSchema,
	EcommerceFeedPayloadSchema,
	EcommerceFeedUpdateSchema,
	type EcommerceFeedPayload,
} from './live_ecommerce_feed_ad_engine_schema';

const TABLE_NAME = 'r09_f72_ecommerce_feed_ads' as const;
const CIRCUIT_FAILURE_THRESHOLD = 5;
const CIRCUIT_WINDOW_MS = 30_000;
const CIRCUIT_COOLDOWN_MS = 30_000;
const RATE_LIMIT_CAPACITY = 40;
const RATE_LIMIT_REFILL_PER_SEC = 2;

type RateBucket = {
	tokens: number;
	lastRefillMs: number;
};

class TenantSlidingWindowCircuitBreaker {
	private readonly failuresByTenant = new Map<string, number[]>();
	private readonly openedUntilByTenant = new Map<string, number>();

	assertClosed(tenantId: string, nowMs = Date.now()): void {
		const openedUntil = this.openedUntilByTenant.get(tenantId);
		if (openedUntil !== undefined && nowMs < openedUntil) {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				'Circuit breaker is open for R09-F72 due to repeated failures',
			);
		}
	}

	recordSuccess(tenantId: string): void {
		this.failuresByTenant.delete(tenantId);
		this.openedUntilByTenant.delete(tenantId);
	}

	recordFailure(tenantId: string, nowMs = Date.now()): void {
		const recent = (this.failuresByTenant.get(tenantId) ?? []).filter(
			(ts) => nowMs - ts <= CIRCUIT_WINDOW_MS,
		);
		recent.push(nowMs);
		this.failuresByTenant.set(tenantId, recent);
		if (recent.length >= CIRCUIT_FAILURE_THRESHOLD) {
			this.openedUntilByTenant.set(tenantId, nowMs + CIRCUIT_COOLDOWN_MS);
		}
	}
}

class TenantTokenBucketLimiter {
	private readonly buckets = new Map<string, RateBucket>();

	consume(tenantId: string, cost = 1, nowMs = Date.now()): void {
		const existing = this.buckets.get(tenantId);
		let tokens = RATE_LIMIT_CAPACITY;
		if (existing) {
			const elapsedSec = Math.max(0, (nowMs - existing.lastRefillMs) / 1000);
			tokens = Math.min(
				RATE_LIMIT_CAPACITY,
				existing.tokens + elapsedSec * RATE_LIMIT_REFILL_PER_SEC,
			);
		}

		if (tokens < cost) {
			this.buckets.set(tenantId, {tokens, lastRefillMs: nowMs});
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F72',
			);
		}

		this.buckets.set(tenantId, {
			tokens: tokens - cost,
			lastRefillMs: nowMs,
		});
	}
}

export class EcommerceFeedAdEngineService {
	private readonly repo: R09Batch15EntityRepository<EcommerceFeedPayload>;
	private readonly circuitBreaker = new TenantSlidingWindowCircuitBreaker();
	private readonly rateLimiter = new TenantTokenBucketLimiter();

	constructor(
		private readonly store: R09Batch15Database,
		private readonly signingSecret: string,
	) {
		this.repo = new R09Batch15EntityRepository<EcommerceFeedPayload>(
			this.store,
			TABLE_NAME,
		);
	}

	private guardTenant(tenantId: string): void {
		this.rateLimiter.consume(tenantId);
		this.circuitBreaker.assertClosed(tenantId);
	}

	private recordAuditDigest(
		action: string,
		tenantId: string,
		entityId: string,
		payload: EcommerceFeedPayload,
	): void {
		const digest = canonicalSha256({
			action,
			tenantId,
			entityId,
			deltaTsxSpecHash: payload.deltaTsxSpecHash,
		});
		hmacSha256Sign(digest, this.signingSecret);
	}

	create(
		tenantId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<EcommerceFeedPayload>; replayed: boolean} {
		this.guardTenant(tenantId);

		const normalizedKey = idempotencyKey.trim() || `f72_${randomUUID()}`;
		const existing = this.repo.findByIdempotencyKey(tenantId, normalizedKey);
		if (existing) {
			return {record: existing, replayed: true};
		}

		const parsed = EcommerceFeedCreateSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid e-commerce feed ad request payload',
				{
					issues: parsed.error.issues.map((issue) => ({
						path: issue.path.map(String).join('.'),
						message: issue.message,
					})),
				},
			);
		}

		try {
			const payload = EcommerceFeedPayloadSchema.parse(
				buildEcommerceFeedAdPayload(tenantId, parsed.data, this.signingSecret),
			);
			const id = `r09_f72_${randomUUID()}`;
			const status = payload.debouncedBatchWindowActive
				? 'DEBOUNCED_BATCHING'
				: 'READY';
			const record = this.repo.insert({
				id,
				tenantId,
				idempotencyKey: normalizedKey,
				status,
				payload,
			});
			this.recordAuditDigest('CREATE', tenantId, id, payload);
			this.circuitBreaker.recordSuccess(tenantId);
			return {record, replayed: false};
		} catch (error) {
			if (!(error instanceof DomainHttpError && error.status < 500)) {
				this.circuitBreaker.recordFailure(tenantId);
			}
			throw error;
		}
	}

	getById(tenantId: string, id: string): EntityRecord<EcommerceFeedPayload> {
		this.guardTenant(tenantId);
		const raw = this.repo.getRawById(tenantId, id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`E-commerce feed ad ${id} not found`,
			);
		}
		if (raw.tenantId !== tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant access is forbidden',
			);
		}
		if (raw.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				`E-commerce feed ad ${id} was soft-deleted`,
			);
		}
		return raw;
	}

	list(tenantId: string, limit = 50): EntityRecord<EcommerceFeedPayload>[] {
		this.guardTenant(tenantId);
		return this.repo.listActive(tenantId, limit);
	}

	update(
		tenantId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<EcommerceFeedPayload> {
		this.guardTenant(tenantId);

		const parsed = EcommerceFeedUpdateSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid e-commerce feed ad update payload',
				{
					issues: parsed.error.issues.map((issue) => ({
						path: issue.path.map(String).join('.'),
						message: issue.message,
					})),
				},
			);
		}

		const current = this.getById(tenantId, id);
		if (current.version !== parsed.data.expectedVersion) {
			throw new DomainHttpError(
				409,
				'VERSION_CONFLICT',
				`Optimistic lock conflict: expected version ${parsed.data.expectedVersion}, actual ${current.version}`,
			);
		}

		try {
			const nextPayload = EcommerceFeedPayloadSchema.parse(
				buildEcommerceFeedAdPayload(
					tenantId,
					{
						name: parsed.data.name ?? current.payload.name,
						sourcePlatform:
							parsed.data.sourcePlatform ?? current.payload.sourcePlatform,
						webhookUrl: parsed.data.webhookUrl ?? current.payload.webhookUrl,
						skuId: parsed.data.skuId ?? current.payload.skuId,
						productTitle:
							parsed.data.productTitle ?? current.payload.productTitle,
						priceCents: parsed.data.priceCents ?? current.payload.priceCents,
						previousPriceCents:
							parsed.data.previousPriceCents ??
							current.payload.previousPriceCents,
						currency: parsed.data.currency ?? current.payload.currency,
						debounceWindowMs:
							parsed.data.debounceWindowMs ?? current.payload.debounceWindowMs,
						expectedRenderSeconds:
							parsed.data.expectedRenderSeconds ??
							current.payload.expectedRenderSeconds,
						feedSpikeEventsPerSec:
							parsed.data.feedSpikeEventsPerSec ??
							current.payload.feedSpikeEventsPerSec,
						containsShopperPii:
							parsed.data.containsShopperPii ??
							current.payload.containsShopperPii,
						webhookSignatureValid:
							parsed.data.webhookSignatureValid ??
							current.payload.webhookSignatureValid,
					},
					this.signingSecret,
				),
			);

			const status = nextPayload.debouncedBatchWindowActive
				? 'DEBOUNCED_BATCHING'
				: 'READY';
			const updated = this.repo.updateWithOptimisticLock({
				id,
				tenantId,
				expectedVersion: parsed.data.expectedVersion,
				status,
				payload: nextPayload,
			});
			this.recordAuditDigest('UPDATE', tenantId, id, nextPayload);
			this.circuitBreaker.recordSuccess(tenantId);
			return updated;
		} catch (error) {
			if (!(error instanceof DomainHttpError && error.status < 500)) {
				this.circuitBreaker.recordFailure(tenantId);
			}
			throw error;
		}
	}

	softDelete(tenantId: string, id: string): EntityRecord<EcommerceFeedPayload> {
		this.guardTenant(tenantId);
		const deleted = this.repo.softDelete(tenantId, id);
		this.recordAuditDigest('DELETE', tenantId, id, deleted.payload);
		return deleted;
	}
}
