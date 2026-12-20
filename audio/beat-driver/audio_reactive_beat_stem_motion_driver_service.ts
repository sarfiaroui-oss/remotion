import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	hmacSha256Sign,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch12Database} from '../../core/database/r09_batch12_store';
import {computeBeatMotionDriver} from './audio_reactive_beat_stem_motion_driver_adapter';
import {
	type BeatMotionDriverPayload,
	CreateBeatMotionDriverInputSchema,
	UpdateBeatMotionDriverInputSchema,
} from './audio_reactive_beat_stem_motion_driver_schema';

const FEATURE_ID = 'R09-F58' as const;
const EVENT_TYPE = 'com.atelier.r09.r09_f58_beat_motion_driver.v1';
const AUDIT_SOURCE = '/api/v2/remotion/r09-f58-beat-motion-driver';

export interface BeatMotionDriverContext {
	tenantId: string;
	actorId: string;
}

function isClientDomainError(err: unknown): boolean {
	return (
		err instanceof DomainHttpError && err.status >= 400 && err.status < 500
	);
}

function mapZodValidationError(
	issues: ReadonlyArray<{path: readonly PropertyKey[]; message: string}>,
): DomainHttpError {
	const hasLocalAudioViolation = issues.some((issue) =>
		issue.message.includes('LOCAL_AUDIO_PROCESSING_REQUIRED'),
	);
	if (hasLocalAudioViolation) {
		return new DomainHttpError(
			400,
			'LOCAL_AUDIO_PROCESSING_REQUIRED',
			issues.map((i) => i.message).join('; '),
		);
	}
	return new DomainHttpError(
		400,
		'VALIDATION_ERROR',
		issues.map((i) => i.message).join('; '),
	);
}

export class BeatMotionDriverService {
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(
		private readonly store: R09Batch12Database,
		private readonly signingSecret: string,
	) {
		if (signingSecret.length < 32) {
			throw new DomainHttpError(
				500,
				'INVALID_SIGNING_SECRET',
				'Signing secret must be at least 32 characters',
			);
		}
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private enforceGuards(tenantId: string): void {
		if (this.circuitBreaker.getState(tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_BREAKER_OPEN',
				'Circuit breaker is open for R09-F58 beat motion driver operations',
			);
		}
		const rate = this.store.consumeRateLimit(tenantId, FEATURE_ID);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F58 beat motion driver operations',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	private getActiveOrThrow(
		tenantId: string,
		id: string,
	): EntityRecord<BeatMotionDriverPayload> {
		const raw = this.store.f58Repo.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Beat motion driver ${id} not found`,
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
				`Beat motion driver ${id} has been deleted`,
			);
		}
		return raw;
	}

	private signPayload(
		payload: BeatMotionDriverPayload,
	): BeatMotionDriverPayload {
		const stemEnvelopeHash = canonicalSha256(payload.stemEnvelopes);
		const driverManifestHash = canonicalSha256({
			compositionId: payload.compositionId,
			audioSourceUri: payload.audioSourceUri,
			fps: payload.fps,
			durationMs: payload.durationMs,
			fallbackMode: payload.fallbackMode,
			effectiveBpm: payload.effectiveBpm,
			effectiveOnsetsMs: payload.effectiveOnsetsMs,
			stemEnvelopeHash,
			maxBeatFrameDriftMs: payload.maxBeatFrameDriftMs,
			overallDominantStem: payload.overallDominantStem,
		});
		const signature = hmacSha256Sign(driverManifestHash, this.signingSecret);
		return {
			...payload,
			stemEnvelopeHash,
			driverManifestHash,
			signature,
		};
	}

	list(
		ctx: BeatMotionDriverContext,
		limit = 50,
	): EntityRecord<BeatMotionDriverPayload>[] {
		this.enforceGuards(ctx.tenantId);
		return this.store.f58Repo.listActive(ctx.tenantId, limit);
	}

	get(
		ctx: BeatMotionDriverContext,
		id: string,
	): EntityRecord<BeatMotionDriverPayload> {
		this.enforceGuards(ctx.tenantId);
		return this.getActiveOrThrow(ctx.tenantId, id);
	}

	create(
		ctx: BeatMotionDriverContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<BeatMotionDriverPayload>; replayed: boolean} {
		this.enforceGuards(ctx.tenantId);

		const existing = this.store.f58Repo.findByIdempotencyKey(
			ctx.tenantId,
			idempotencyKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted beat motion driver',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateBeatMotionDriverInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw mapZodValidationError(parsed.error.issues);
		}

		let payload: BeatMotionDriverPayload;
		try {
			payload = this.signPayload(
				computeBeatMotionDriver(parsed.data, this.signingSecret),
			);
			this.circuitBreaker.recordSuccess(ctx.tenantId);
		} catch (err) {
			if (!isClientDomainError(err)) {
				this.circuitBreaker.recordFailure(ctx.tenantId);
			}
			throw err;
		}

		const record = this.store.f58Repo.insert({
			id: `f58_${randomUUID()}`,
			tenantId: ctx.tenantId,
			idempotencyKey,
			status: 'ACTIVE',
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: FEATURE_ID,
			entityId: record.id,
			actorId: ctx.actorId,
			units: Math.max(1, payload.effectiveOnsetsMs.length),
			unitType: 'beat_driver_onsets',
			idempotencyKey,
		});
		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'CREATED',
				compositionId: payload.compositionId,
				fallbackMode: payload.fallbackMode,
				effectiveBpm: payload.effectiveBpm,
				maxBeatFrameDriftMs: payload.maxBeatFrameDriftMs,
				beatFrameLockSlaMet: payload.beatFrameLockSlaMet,
				overallDominantStem: payload.overallDominantStem,
				stemEnvelopeHash: payload.stemEnvelopeHash,
				driverManifestHash: payload.driverManifestHash,
			},
		});

		return {record, replayed: false};
	}

	update(
		ctx: BeatMotionDriverContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<BeatMotionDriverPayload> {
		this.enforceGuards(ctx.tenantId);

		const parsed = UpdateBeatMotionDriverInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw mapZodValidationError(parsed.error.issues);
		}

		const current = this.getActiveOrThrow(ctx.tenantId, id);
		const mergedResult = CreateBeatMotionDriverInputSchema.safeParse({
			compositionId: current.payload.compositionId,
			title: parsed.data.title ?? current.payload.title,
			audioSourceUri: current.payload.audioSourceUri,
			fps: parsed.data.fps ?? current.payload.fps,
			durationMs: current.payload.durationMs,
			detectedOnsetsMs:
				parsed.data.detectedOnsetsMs ?? current.payload.detectedOnsetsMs,
			stemEnvelopes: current.payload.stemEnvelopes,
			manualBpmOverride:
				parsed.data.manualBpmOverride ?? current.payload.manualBpmOverride,
			ambientTrack: parsed.data.ambientTrack ?? current.payload.ambientTrack,
		});
		if (!mergedResult.success) {
			throw mapZodValidationError(mergedResult.error.issues);
		}

		let payload: BeatMotionDriverPayload;
		try {
			payload = this.signPayload(
				computeBeatMotionDriver(mergedResult.data, this.signingSecret),
			);
			this.circuitBreaker.recordSuccess(ctx.tenantId);
		} catch (err) {
			if (!isClientDomainError(err)) {
				this.circuitBreaker.recordFailure(ctx.tenantId);
			}
			throw err;
		}

		const updated = this.store.f58Repo.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: current.status,
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: FEATURE_ID,
			entityId: updated.id,
			actorId: ctx.actorId,
			units: Math.max(1, payload.effectiveOnsetsMs.length),
			unitType: 'beat_driver_onsets',
			idempotencyKey: `${updated.idempotencyKey}:v${updated.version}`,
		});
		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				version: updated.version,
				fallbackMode: payload.fallbackMode,
				effectiveBpm: payload.effectiveBpm,
				maxBeatFrameDriftMs: payload.maxBeatFrameDriftMs,
				beatFrameLockSlaMet: payload.beatFrameLockSlaMet,
				overallDominantStem: payload.overallDominantStem,
				stemEnvelopeHash: payload.stemEnvelopeHash,
				driverManifestHash: payload.driverManifestHash,
			},
		});

		return updated;
	}

	remove(
		ctx: BeatMotionDriverContext,
		id: string,
	): EntityRecord<BeatMotionDriverPayload> {
		this.enforceGuards(ctx.tenantId);
		const deleted = this.store.f58Repo.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {
				action: 'SOFT_DELETED',
				version: deleted.version,
			},
		});
		return deleted;
	}
}
