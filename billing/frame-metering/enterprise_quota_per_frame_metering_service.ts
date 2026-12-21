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
import {evaluateFrameMetering} from './enterprise_quota_per_frame_metering_adapter';
import {
	FrameMeteringCreateSchema,
	FrameMeteringUpdateSchema,
	type FrameMeteringCreateInput,
	type FrameMeteringPayload,
} from './enterprise_quota_per_frame_metering_schema';

const TABLE_NAME = 'r09_f75_per_frame_metering' as const;
const FEATURE_ID = 'R09-F75';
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

export class PerFrameMeteringService {
	private readonly repo: R09Batch15EntityRepository<FrameMeteringPayload>;
	private readonly circuitBreaker = new SlidingWindowCircuitBreaker();

	constructor(
		private readonly store: R09Batch15Database,
		private readonly signingSecret: string,
	) {
		this.repo = new R09Batch15EntityRepository<FrameMeteringPayload>(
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
		payload: FrameMeteringPayload,
	): FrameMeteringPayload {
		const canonicalHash = canonicalSha256({
			tenantId,
			meterEventHash: payload.meterEventHash,
			projectedTotalFrames: payload.projectedTotalFrames,
			billableCents: payload.billableCents,
			capState: payload.capState,
			unbilledOveragePct: payload.unbilledOveragePct,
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
	): {record: EntityRecord<FrameMeteringPayload>; replayed: boolean} {
		this.assertRateLimitAndCircuit(tenantId);

		const normalizedKey = idempotencyKey.trim() || `f75_${randomUUID()}`;
		const existing = this.repo.findByIdempotencyKey(tenantId, normalizedKey);
		if (existing) {
			return {record: existing, replayed: true};
		}

		const parsed = FrameMeteringCreateSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid frame metering create payload',
				{
					issues: parsed.error.issues.map((issue) => ({
						path: issue.path.map(String).join('.'),
						message: issue.message,
					})),
				},
			);
		}

		try {
			const evaluated = evaluateFrameMetering(
				tenantId,
				parsed.data,
				this.signingSecret,
			);
			const payload = this.signAuditPayload(tenantId, evaluated);
			const id = `r09_f75_${randomUUID()}`;
			const status =
				payload.capState === 'soft_cap_warning'
					? 'SOFT_CAP_WARNING'
					: 'METERED';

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
				units: payload.framesRequested,
				unitType: 'frames_metered',
				idempotencyKey: normalizedKey,
			});

			this.store.appendAuditEvent({
				eventType: 'com.remotion.r09.f75.frame_metering.recorded',
				source: '/billing/frame-metering',
				tenantId,
				actorId: tenantId,
				entityId: id,
				data: {
					planTier: payload.planTier,
					resolution: payload.resolution,
					framesRequested: payload.framesRequested,
					projectedTotalFrames: payload.projectedTotalFrames,
					conservativeReserveFrames: payload.conservativeReserveFrames,
					utilizationPct: payload.utilizationPct,
					billableCents: payload.billableCents,
					capState: payload.capState,
					unbilledOveragePct: payload.unbilledOveragePct,
					meterEventHash: payload.meterEventHash,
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

	getById(tenantId: string, id: string): EntityRecord<FrameMeteringPayload> {
		this.assertRateLimitAndCircuit(tenantId);
		const raw = this.repo.getRawById(tenantId, id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Frame metering record ${id} not found`,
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
				`Frame metering record ${id} was soft-deleted`,
			);
		}
		return raw;
	}

	list(tenantId: string, limit = 50): EntityRecord<FrameMeteringPayload>[] {
		this.assertRateLimitAndCircuit(tenantId);
		return this.repo.listActive(tenantId, limit);
	}

	update(
		tenantId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<FrameMeteringPayload> {
		this.assertRateLimitAndCircuit(tenantId);

		const parsed = FrameMeteringUpdateSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid frame metering update payload',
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

		const mergedInput: FrameMeteringCreateInput = {
			name: parsed.data.name ?? current.payload.name,
			planTier: parsed.data.planTier ?? current.payload.planTier,
			resolution: parsed.data.resolution ?? current.payload.resolution,
			framesRequested:
				parsed.data.framesRequested ?? current.payload.framesRequested,
			monthlyFrameQuota:
				parsed.data.monthlyFrameQuota ?? current.payload.monthlyFrameQuota,
			framesAlreadyUsed:
				parsed.data.framesAlreadyUsed ?? current.payload.framesAlreadyUsed,
			softCapPct: parsed.data.softCapPct ?? current.payload.softCapPct,
			hardCapPct: parsed.data.hardCapPct ?? current.payload.hardCapPct,
			simulateMeterLag:
				parsed.data.simulateMeterLag ?? current.payload.simulateMeterLag,
			ratePerThousandFramesCents:
				parsed.data.ratePerThousandFramesCents ??
				current.payload.ratePerThousandFramesCents,
		};

		if (mergedInput.softCapPct > mergedInput.hardCapPct) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'softCapPct must be less than or equal to hardCapPct',
			);
		}

		try {
			const evaluated = evaluateFrameMetering(
				tenantId,
				mergedInput,
				this.signingSecret,
			);
			const payload = this.signAuditPayload(tenantId, evaluated);
			const status =
				payload.capState === 'soft_cap_warning'
					? 'SOFT_CAP_WARNING'
					: 'METERED';

			const updated = this.repo.updateWithOptimisticLock({
				id,
				tenantId,
				expectedVersion: parsed.data.expectedVersion,
				status,
				payload,
			});

			this.store.appendAuditEvent({
				eventType: 'com.remotion.r09.f75.frame_metering.updated',
				source: '/billing/frame-metering',
				tenantId,
				actorId: tenantId,
				entityId: id,
				data: {
					version: updated.version,
					projectedTotalFrames: payload.projectedTotalFrames,
					utilizationPct: payload.utilizationPct,
					billableCents: payload.billableCents,
					capState: payload.capState,
					unbilledOveragePct: payload.unbilledOveragePct,
					meterEventHash: payload.meterEventHash,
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

	softDelete(tenantId: string, id: string): EntityRecord<FrameMeteringPayload> {
		this.assertRateLimitAndCircuit(tenantId);
		// DELETE soft-deletes the metering record ONLY — NEVER refunds frame usage ledger.
		const deleted = this.repo.softDelete(tenantId, id);

		this.store.appendAuditEvent({
			eventType: 'com.remotion.r09.f75.frame_metering.deleted',
			source: '/billing/frame-metering',
			tenantId,
			actorId: tenantId,
			entityId: id,
			data: {
				version: deleted.version,
				ledgerRefunded: false,
				retainedFramesMetered: deleted.payload.framesRequested,
			},
		});

		this.circuitBreaker.recordSuccess(tenantId);
		return deleted;
	}
}
