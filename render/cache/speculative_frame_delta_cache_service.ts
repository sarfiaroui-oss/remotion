import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	hmacSha256Sign,
	stableSerialize,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import {R09Batch9Database} from '../../core/database/r09_batch9_store';
import {FrameDeltaCacheRepositoryAdapter} from './speculative_frame_delta_cache_adapter';
import {
	CreateFrameDeltaCacheSchema,
	type FrameDeltaCacheFallbackMode,
	type FrameDeltaCachePayload,
	type FrameDeltaCacheStatus,
	R09F42_EVENT_TYPE,
	R09F42_FEATURE_ID,
	UpdateFrameDeltaCacheSchema,
} from './speculative_frame_delta_cache_schema';

const AUDIT_SOURCE = '/remotion/r09/render/cache';
const REUSE_RATIO_SLA_THRESHOLD = 0.65;

export class SpeculativeFrameDeltaCacheService {
	private readonly store: R09Batch9Database;
	private readonly adapter: FrameDeltaCacheRepositoryAdapter;
	private readonly signingSecret: string;
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(store: R09Batch9Database, signingSecret: string) {
		if (signingSecret.length < 32) {
			throw new DomainHttpError(
				500,
				'INVALID_SIGNING_SECRET',
				'Signing secret must be at least 32 characters',
			);
		}
		this.store = store;
		this.adapter = new FrameDeltaCacheRepositoryAdapter(store);
		this.signingSecret = signingSecret;
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private enforceRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, 'f42');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMIT_EXCEEDED',
				'Rate limit exceeded for R09-F42 speculative frame-delta cache operations',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	private assertValidFrameCounts(
		reusedFrames: number,
		totalFrames: number,
	): void {
		if (reusedFrames > totalFrames) {
			throw new DomainHttpError(
				400,
				'INVALID_FRAME_COUNTS',
				'reusedFrames cannot exceed totalFrames',
			);
		}
	}

	private computeManifest(input: {
		tenantId: string;
		compositionId: string;
		propAstVersion: string;
		frameHashes: string[];
		totalFrames: number;
		reusedFrames: number;
		r2BucketPrefix: string;
	}): {
		merkleRoot: string;
		propAstLockDigest: string;
		reuseRatio: number;
		reuseSlaMet: boolean;
		manifestSignature: string;
	} {
		const merkleRoot = canonicalSha256({
			tenantId: input.tenantId,
			compositionId: input.compositionId,
			propAstVersion: input.propAstVersion,
			frameHashes: input.frameHashes,
		});
		const propAstLockDigest = canonicalSha256({
			tenantId: input.tenantId,
			propAstVersion: input.propAstVersion,
			compositionId: input.compositionId,
		});
		const reuseRatio = Number(
			(input.reusedFrames / input.totalFrames).toFixed(4),
		);
		const reuseSlaMet = reuseRatio >= REUSE_RATIO_SLA_THRESHOLD;
		const manifestSignature = hmacSha256Sign(
			stableSerialize({
				tenantId: input.tenantId,
				compositionId: input.compositionId,
				propAstVersion: input.propAstVersion,
				r2BucketPrefix: input.r2BucketPrefix,
				merkleRoot,
				propAstLockDigest,
				totalFrames: input.totalFrames,
				reusedFrames: input.reusedFrames,
				reuseRatio,
			}),
			this.signingSecret,
		);
		return {
			merkleRoot,
			propAstLockDigest,
			reuseRatio,
			reuseSlaMet,
			manifestSignature,
		};
	}

	private getAuthorizedActiveRecord(
		tenantId: string,
		id: string,
	): EntityRecord<FrameDeltaCachePayload> {
		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Frame-delta cache entry ${id} not found`,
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
				`Frame-delta cache entry ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	create(
		tenantId: string,
		actorId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<FrameDeltaCachePayload>; replayed: boolean} {
		const trimmedKey = idempotencyKey.trim();
		if (trimmedKey.length === 0) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key must be a non-empty string',
			);
		}

		this.enforceRateLimit(tenantId);

		const existing = this.adapter.findByIdempotencyKey(tenantId, trimmedKey);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted frame-delta cache entry',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateFrameDeltaCacheSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid frame-delta cache creation input',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;

		this.assertValidFrameCounts(input.reusedFrames, input.totalFrames);

		const {
			merkleRoot,
			propAstLockDigest,
			reuseRatio,
			reuseSlaMet,
			manifestSignature,
		} = this.computeManifest({
			tenantId,
			compositionId: input.compositionId,
			propAstVersion: input.propAstVersion,
			frameHashes: input.frameHashes,
			totalFrames: input.totalFrames,
			reusedFrames: input.reusedFrames,
			r2BucketPrefix: input.r2BucketPrefix,
		});

		const breakerState = this.circuitBreaker.getState(tenantId);
		let status: FrameDeltaCacheStatus = 'WARM';
		let degraded = false;
		let fallbackMode: FrameDeltaCacheFallbackMode = null;

		if (input.simulateCacheMissSpike) {
			this.circuitBreaker.recordFailure(tenantId);
			status = 'DEGRADED';
			degraded = true;
			fallbackMode = 'FULL_FRAME_RECOMPUTE';
		} else if (breakerState === 'OPEN') {
			status = 'DEGRADED';
			degraded = true;
			fallbackMode = 'FULL_FRAME_RECOMPUTE';
		} else {
			this.circuitBreaker.recordSuccess(tenantId);
		}

		const id = `fdc_${randomUUID()}`;
		const payload: FrameDeltaCachePayload = {
			compositionId: input.compositionId,
			propAstVersion: input.propAstVersion,
			frameHashes: input.frameHashes,
			totalFrames: input.totalFrames,
			reusedFrames: input.reusedFrames,
			reuseRatio,
			reuseSlaMet,
			r2BucketPrefix: input.r2BucketPrefix,
			merkleRoot,
			propAstLockDigest,
			manifestSignature,
			degraded,
			fallbackMode,
		};

		const record = this.adapter.insert({
			id,
			tenantId,
			idempotencyKey: trimmedKey,
			status,
			payload,
		});

		this.store.recordUsage({
			tenantId,
			featureId: R09F42_FEATURE_ID,
			entityId: record.id,
			actorId,
			units: 1,
			unitType: 'frame_delta_caches_created',
			idempotencyKey: trimmedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F42_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: record.id,
			data: {
				action: 'CREATED',
				compositionId: payload.compositionId,
				propAstVersion: payload.propAstVersion,
				merkleRoot: payload.merkleRoot,
				reuseRatio: payload.reuseRatio,
				reuseSlaMet: payload.reuseSlaMet,
				status: record.status,
				degraded: payload.degraded,
				fallbackMode: payload.fallbackMode,
			},
		});

		return {record, replayed: false};
	}

	list(tenantId: string, limit = 50): EntityRecord<FrameDeltaCachePayload>[] {
		this.enforceRateLimit(tenantId);
		return this.adapter.listActive(tenantId, limit);
	}

	get(tenantId: string, id: string): EntityRecord<FrameDeltaCachePayload> {
		this.enforceRateLimit(tenantId);
		return this.getAuthorizedActiveRecord(tenantId, id);
	}

	update(
		tenantId: string,
		actorId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<FrameDeltaCachePayload> {
		this.enforceRateLimit(tenantId);
		const parsed = UpdateFrameDeltaCacheSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid frame-delta cache update input',
				{issues: parsed.error.issues},
			);
		}
		const current = this.getAuthorizedActiveRecord(tenantId, id);

		const nextFrameHashes =
			parsed.data.frameHashes ?? current.payload.frameHashes;
		const nextTotalFrames =
			parsed.data.totalFrames ?? current.payload.totalFrames;
		const nextReusedFrames =
			parsed.data.reusedFrames ?? current.payload.reusedFrames;

		this.assertValidFrameCounts(nextReusedFrames, nextTotalFrames);

		const {
			merkleRoot,
			propAstLockDigest,
			reuseRatio,
			reuseSlaMet,
			manifestSignature,
		} = this.computeManifest({
			tenantId,
			compositionId: current.payload.compositionId,
			propAstVersion: current.payload.propAstVersion,
			frameHashes: nextFrameHashes,
			totalFrames: nextTotalFrames,
			reusedFrames: nextReusedFrames,
			r2BucketPrefix: current.payload.r2BucketPrefix,
		});

		const breakerState = this.circuitBreaker.getState(tenantId);
		let nextStatus: FrameDeltaCacheStatus = (parsed.data.status ??
			current.status) as FrameDeltaCacheStatus;
		let nextDegraded = current.payload.degraded;
		let nextFallbackMode: FrameDeltaCacheFallbackMode =
			current.payload.fallbackMode;

		if (parsed.data.simulateCacheMissSpike) {
			this.circuitBreaker.recordFailure(tenantId);
			nextStatus = 'DEGRADED';
			nextDegraded = true;
			nextFallbackMode = 'FULL_FRAME_RECOMPUTE';
		} else if (breakerState === 'OPEN') {
			nextStatus = 'DEGRADED';
			nextDegraded = true;
			nextFallbackMode = 'FULL_FRAME_RECOMPUTE';
		} else if (nextStatus === 'DEGRADED') {
			nextDegraded = true;
			nextFallbackMode = 'FULL_FRAME_RECOMPUTE';
		} else if (nextStatus === 'WARM') {
			nextDegraded = false;
			nextFallbackMode = null;
		}

		const nextPayload: FrameDeltaCachePayload = {
			...current.payload,
			frameHashes: nextFrameHashes,
			totalFrames: nextTotalFrames,
			reusedFrames: nextReusedFrames,
			reuseRatio,
			reuseSlaMet,
			merkleRoot,
			propAstLockDigest,
			manifestSignature,
			degraded: nextDegraded,
			fallbackMode: nextFallbackMode,
		};

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextStatus,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F42_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				compositionId: updated.payload.compositionId,
				propAstVersion: updated.payload.propAstVersion,
				merkleRoot: updated.payload.merkleRoot,
				reuseRatio: updated.payload.reuseRatio,
				reuseSlaMet: updated.payload.reuseSlaMet,
				status: updated.status,
				version: updated.version,
				degraded: updated.payload.degraded,
				fallbackMode: updated.payload.fallbackMode,
			},
		});

		return updated;
	}

	remove(
		tenantId: string,
		actorId: string,
		id: string,
	): EntityRecord<FrameDeltaCachePayload> {
		this.enforceRateLimit(tenantId);
		const deleted = this.adapter.softDelete(tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F42_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: deleted.id,
			data: {
				action: 'DELETED',
				compositionId: deleted.payload.compositionId,
				propAstVersion: deleted.payload.propAstVersion,
				version: deleted.version,
			},
		});

		return deleted;
	}
}
