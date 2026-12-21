import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	hmacSha256Sign,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import {
	R09Batch16EntityRepository,
	type R09Batch16Database,
} from '../../core/database/r09_batch16_store';
import {evaluateOpenWeightEconomics} from './open_weight_ai_model_economics_adapter';
import {
	OpenWeightEconomicsCreateSchema,
	OpenWeightEconomicsUpdateSchema,
	type OpenWeightEconomicsCreateInput,
	type OpenWeightEconomicsPayload,
} from './open_weight_ai_model_economics_schema';

const TABLE_NAME = 'r09_f79_open_weight_economics' as const;
const FEATURE_ID = 'R09-F79';
const RATE_LIMIT_CAPACITY = 60;
const RATE_LIMIT_REFILL_PER_SEC = 10;
const BREAKER_FAILURE_THRESHOLD = 5;
const BREAKER_WINDOW_MS = 30_000;
const BREAKER_COOLDOWN_MS = 30_000;

class SlidingWindowCircuitBreaker {
	private readonly failuresByTenant = new Map<string, number[]>();
	private readonly openedUntilByTenant = new Map<string, number>();

	assertClosed(tenantId: string, nowMs = Date.now()): void {
		const openedUntil = this.openedUntilByTenant.get(tenantId);
		if (openedUntil !== undefined && nowMs < openedUntil) {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				`Circuit breaker is open for tenant ${tenantId} on ${FEATURE_ID}`,
				{retryAfterMs: openedUntil - nowMs},
			);
		}
	}

	recordSuccess(tenantId: string): void {
		this.failuresByTenant.delete(tenantId);
		this.openedUntilByTenant.delete(tenantId);
	}

	recordFailure(tenantId: string, nowMs = Date.now()): void {
		const recent = (this.failuresByTenant.get(tenantId) ?? []).filter(
			(ts) => nowMs - ts <= BREAKER_WINDOW_MS,
		);
		recent.push(nowMs);
		this.failuresByTenant.set(tenantId, recent);
		if (recent.length >= BREAKER_FAILURE_THRESHOLD) {
			this.openedUntilByTenant.set(tenantId, nowMs + BREAKER_COOLDOWN_MS);
		}
	}
}

export class OpenWeightEconomicsService {
	private readonly repo: R09Batch16EntityRepository<OpenWeightEconomicsPayload>;
	private readonly circuitBreaker = new SlidingWindowCircuitBreaker();

	constructor(
		private readonly store: R09Batch16Database,
		private readonly signingSecret: string,
	) {
		this.repo = new R09Batch16EntityRepository<OpenWeightEconomicsPayload>(
			store,
			TABLE_NAME,
		);
	}

	private assertRateLimitAndCircuit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(
			tenantId,
			FEATURE_ID,
			RATE_LIMIT_CAPACITY,
			RATE_LIMIT_REFILL_PER_SEC,
		);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				`Rate limit exceeded for tenant ${tenantId} on ${FEATURE_ID}`,
				{retryAfterMs: rate.retryAfterMs},
			);
		}
		this.circuitBreaker.assertClosed(tenantId);
	}

	private signAuditPayload(
		tenantId: string,
		payload: OpenWeightEconomicsPayload,
	): OpenWeightEconomicsPayload {
		const canonicalHash = canonicalSha256({
			tenantId,
			economicsHashSha256: payload.economicsHashSha256,
			modelName: payload.modelName,
			weightLicense: payload.weightLicense,
			estimatedCogsPerHdMinUsd: payload.estimatedCogsPerHdMinUsd,
			grossMarginPct: payload.grossMarginPct,
			targetCogsSlaMet: payload.targetCogsSlaMet,
		});
		const signatureHex = hmacSha256Sign(
			`${tenantId}:${canonicalHash}`,
			this.signingSecret,
		);
		return {
			...payload,
			signatureHex,
		};
	}

	create(
		tenantId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<OpenWeightEconomicsPayload>; replayed: boolean} {
		this.assertRateLimitAndCircuit(tenantId);

		const normalizedKey = idempotencyKey.trim() || `f79_${randomUUID()}`;
		const existing = this.repo.findByIdempotencyKey(tenantId, normalizedKey);
		if (existing) {
			return {record: existing, replayed: true};
		}

		const parsed = OpenWeightEconomicsCreateSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid open-weight model economics create payload',
				{
					issues: parsed.error.issues.map((issue) => ({
						path: issue.path.map(String).join('.'),
						message: issue.message,
					})),
				},
			);
		}

		try {
			const evaluated = evaluateOpenWeightEconomics(
				tenantId,
				parsed.data,
				this.signingSecret,
			);
			const payload = this.signAuditPayload(tenantId, evaluated);
			const id = `r09_f79_${randomUUID()}`;
			const status = payload.targetCogsSlaMet ? 'APPROVED' : 'SLA_WARNING';

			const record = this.repo.insert({
				id,
				tenantId,
				idempotencyKey: normalizedKey,
				status,
				payload,
			});

			this.store.recordUsage({
				tenantId,
				featureId: FEATURE_ID,
				entityId: id,
				actorId: tenantId,
				units: payload.renderedHdMinutes,
				unitType: 'hd_minutes_modeled',
				idempotencyKey: normalizedKey,
			});

			this.store.appendAuditEvent({
				eventType: 'com.remotion.r09.f79.model_economics.recorded',
				source: '/ai/model-economics',
				tenantId,
				actorId: tenantId,
				entityId: id,
				data: {
					modelName: payload.modelName,
					weightLicense: payload.weightLicense,
					comboTier: payload.comboTier,
					estimatedCogsPerHdMinUsd: payload.estimatedCogsPerHdMinUsd,
					grossMarginPct: payload.grossMarginPct,
					targetCogsSlaMet: payload.targetCogsSlaMet,
					economicsHashSha256: payload.economicsHashSha256,
				},
			});

			this.circuitBreaker.recordSuccess(tenantId);
			return {record, replayed: false};
		} catch (err) {
			if (!(err instanceof DomainHttpError && err.status < 500)) {
				this.circuitBreaker.recordFailure(tenantId);
			}
			throw err;
		}
	}

	getById(
		tenantId: string,
		id: string,
	): EntityRecord<OpenWeightEconomicsPayload> {
		this.assertRateLimitAndCircuit(tenantId);
		const raw = this.repo.getRawById(tenantId, id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Open-weight model economics record ${id} not found`,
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
				`Open-weight model economics record ${id} was soft-deleted`,
			);
		}
		return raw;
	}

	list(
		tenantId: string,
		limit = 50,
	): EntityRecord<OpenWeightEconomicsPayload>[] {
		this.assertRateLimitAndCircuit(tenantId);
		return this.repo.listActive(tenantId, limit);
	}

	update(
		tenantId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<OpenWeightEconomicsPayload> {
		this.assertRateLimitAndCircuit(tenantId);

		const parsed = OpenWeightEconomicsUpdateSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid open-weight model economics update payload',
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
				`Optimistic lock conflict: expected version ${parsed.data.expectedVersion}, found ${current.version}`,
				{
					expectedVersion: parsed.data.expectedVersion,
					actualVersion: current.version,
				},
			);
		}

		const mergedInput: OpenWeightEconomicsCreateInput = {
			name: parsed.data.name ?? current.payload.name,
			modelName: parsed.data.modelName ?? current.payload.modelName,
			comboTier: parsed.data.comboTier ?? current.payload.comboTier,
			renderedHdMinutes:
				parsed.data.renderedHdMinutes ?? current.payload.renderedHdMinutes,
			gpuHourlyUsd: parsed.data.gpuHourlyUsd ?? current.payload.gpuHourlyUsd,
			pricePerHdMinuteUsd:
				parsed.data.pricePerHdMinuteUsd ?? current.payload.pricePerHdMinuteUsd,
		};

		try {
			const evaluated = evaluateOpenWeightEconomics(
				tenantId,
				mergedInput,
				this.signingSecret,
			);
			const payload = this.signAuditPayload(tenantId, evaluated);
			const status = payload.targetCogsSlaMet ? 'APPROVED' : 'SLA_WARNING';

			const updated = this.repo.updateWithOptimisticLock({
				id,
				tenantId,
				expectedVersion: parsed.data.expectedVersion,
				status,
				payload,
			});

			this.store.appendAuditEvent({
				eventType: 'com.remotion.r09.f79.model_economics.updated',
				source: '/ai/model-economics',
				tenantId,
				actorId: tenantId,
				entityId: id,
				data: {
					version: updated.version,
					modelName: payload.modelName,
					weightLicense: payload.weightLicense,
					comboTier: payload.comboTier,
					estimatedCogsPerHdMinUsd: payload.estimatedCogsPerHdMinUsd,
					grossMarginPct: payload.grossMarginPct,
					targetCogsSlaMet: payload.targetCogsSlaMet,
					economicsHashSha256: payload.economicsHashSha256,
				},
			});

			this.circuitBreaker.recordSuccess(tenantId);
			return updated;
		} catch (err) {
			if (!(err instanceof DomainHttpError && err.status < 500)) {
				this.circuitBreaker.recordFailure(tenantId);
			}
			throw err;
		}
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<OpenWeightEconomicsPayload> {
		this.assertRateLimitAndCircuit(tenantId);
		const deleted = this.repo.softDelete(tenantId, id);

		this.store.appendAuditEvent({
			eventType: 'com.remotion.r09.f79.model_economics.deleted',
			source: '/ai/model-economics',
			tenantId,
			actorId: tenantId,
			entityId: id,
			data: {
				version: deleted.version,
				modelName: deleted.payload.modelName,
				weightLicense: deleted.payload.weightLicense,
			},
		});

		this.circuitBreaker.recordSuccess(tenantId);
		return deleted;
	}
}
