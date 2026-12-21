import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../database/r09_batch1_store';
import type {R09Batch2Database} from '../database/r09_batch2_store';
import {CiGoldenFrameVisualRegressionAdapter} from './ci_golden_frame_visual_regression_adapter';
import {
	CreateVisualRegressionInputSchema,
	type EvaluatedFrameDiff,
	type GoldenFrameSample,
	type IsolateAbiVersion,
	type IsolateCapability,
	type IsolateQuota,
	R09F08_EVENT_TYPE,
	UpdateVisualRegressionInputSchema,
	type VisualRegressionPayload,
	type VisualRegressionStatus,
} from './ci_golden_frame_visual_regression_schema';

const R09F08_FEATURE_ID = 'R09-F08' as const;
const R09F08_AUDIT_SOURCE =
	'/remotion/core/ci/golden-frame-visual-regression' as const;

export type CiServiceContext = {
	tenantId: string;
	actorId: string;
	correlationId?: string;
};

type IsolateExecutionResult = {
	evaluatedFrames: EvaluatedFrameDiff[];
	passedCount: number;
	failedCount: number;
	regressionFrames: number[];
	degraded: boolean;
	fallbackMode: 'digest_only_safe_lens' | null;
	isolateFaultReason: string | null;
};

type AbiLensProfile = {
	version: IsolateAbiVersion;
	baseCpuMs: number;
	cpuMsPerFrame: number;
	baseMemoryMb: number;
	memoryMbPerFrame: number;
	evaluationMode: 'abi.v1_pixel_and_digest' | 'abi.v2_pixel_and_digest';
};

const ABI_LENS_PROFILES: Record<IsolateAbiVersion, AbiLensProfile> = {
	'abi.v1': {
		version: 'abi.v1',
		baseCpuMs: 5,
		cpuMsPerFrame: 2,
		baseMemoryMb: 8,
		memoryMbPerFrame: 0.5,
		evaluationMode: 'abi.v1_pixel_and_digest',
	},
	'abi.v2': {
		version: 'abi.v2',
		baseCpuMs: 4,
		cpuMsPerFrame: 1.5,
		baseMemoryMb: 8,
		memoryMbPerFrame: 0.4,
		evaluationMode: 'abi.v2_pixel_and_digest',
	},
};

export class CiGoldenFrameRegressionService {
	private readonly store: R09Batch2Database;
	private readonly adapter: CiGoldenFrameVisualRegressionAdapter;
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(store: R09Batch2Database) {
		this.store = store;
		this.adapter = new CiGoldenFrameVisualRegressionAdapter(store);
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private assertContext(ctx: CiServiceContext): void {
		if (!ctx.tenantId || ctx.tenantId.trim().length === 0) {
			throw new DomainHttpError(
				401,
				'UNAUTHENTICATED',
				'Missing authenticated tenantId in request context',
			);
		}
		if (!ctx.actorId || ctx.actorId.trim().length === 0) {
			throw new DomainHttpError(
				401,
				'UNAUTHENTICATED',
				'Missing authenticated actorId in request context',
			);
		}
	}

	private enforceRateLimit(tenantId: string): void {
		const decision = this.store.consumeRateLimit(tenantId, R09F08_FEATURE_ID);
		if (!decision.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMIT_EXCEEDED',
				'Per-tenant rate limit exceeded for CI golden-frame visual regression',
				{
					featureId: R09F08_FEATURE_ID,
					retryAfterMs: decision.retryAfterMs,
				},
			);
		}
	}

	private enforceIsolateScheduleAndQuota(
		quota: IsolateQuota,
		frameCount: number,
	): AbiLensProfile {
		const capabilitySet = new Set<IsolateCapability>(quota.capabilities);
		const requiredCapabilities: IsolateCapability[] = [
			'frame_read',
			'diff_compute',
		];
		const missingCapabilities = requiredCapabilities.filter(
			(cap) => !capabilitySet.has(cap),
		);
		if (missingCapabilities.length > 0) {
			throw new DomainHttpError(
				403,
				'ISOLATE_CAPABILITY_DENIED',
				`Isolate missing required capabilities: ${missingCapabilities.join(', ')}`,
				{
					missingCapabilities,
					grantedCapabilities: [...capabilitySet],
				},
			);
		}

		const lens = ABI_LENS_PROFILES[quota.abiVersion];
		const estimatedCpuMs = Math.ceil(
			lens.baseCpuMs + frameCount * lens.cpuMsPerFrame,
		);
		const estimatedMemoryMb = Math.ceil(
			lens.baseMemoryMb + frameCount * lens.memoryMbPerFrame,
		);

		if (estimatedCpuMs > quota.cpuLimitMs) {
			throw new DomainHttpError(
				422,
				'ISOLATE_QUOTA_EXCEEDED',
				`Estimated CPU time (${estimatedCpuMs}ms) exceeds isolate cpuLimitMs (${quota.cpuLimitMs}ms)`,
				{
					estimatedCpuMs,
					cpuLimitMs: quota.cpuLimitMs,
					abiVersion: quota.abiVersion,
				},
			);
		}

		if (estimatedMemoryMb > quota.memoryLimitMb) {
			throw new DomainHttpError(
				422,
				'ISOLATE_QUOTA_EXCEEDED',
				`Estimated memory (${estimatedMemoryMb}MB) exceeds isolate memoryLimitMb (${quota.memoryLimitMb}MB)`,
				{
					estimatedMemoryMb,
					memoryLimitMb: quota.memoryLimitMb,
					abiVersion: quota.abiVersion,
				},
			);
		}

		return lens;
	}

	private evaluateInSafeDigestOnlyMode(
		sortedFrames: readonly GoldenFrameSample[],
		faultReason: string,
	): IsolateExecutionResult {
		const evaluatedFrames: EvaluatedFrameDiff[] = [];
		const regressionFrames: number[] = [];
		let passedCount = 0;
		let failedCount = 0;

		for (const frame of sortedFrames) {
			const golden = frame.goldenSha256.toLowerCase();
			const candidate = frame.candidateSha256.toLowerCase();
			const exactHashMatch = golden === candidate;
			const passed = exactHashMatch;

			if (passed) {
				passedCount += 1;
			} else {
				failedCount += 1;
				regressionFrames.push(frame.frameNumber);
			}

			evaluatedFrames.push({
				frameNumber: frame.frameNumber,
				goldenSha256: golden,
				candidateSha256: candidate,
				exactHashMatch,
				pixelDiffRatio: frame.pixelDiffRatio,
				maxAllowedDiffRatio: frame.maxAllowedDiffRatio,
				passed,
				evaluationMode: 'digest_only_safe_lens',
			});
		}

		return {
			evaluatedFrames,
			passedCount,
			failedCount,
			regressionFrames,
			degraded: true,
			fallbackMode: 'digest_only_safe_lens',
			isolateFaultReason: faultReason,
		};
	}

	private runIsolatedFrameEvaluation(
		tenantId: string,
		frames: readonly GoldenFrameSample[],
		lens: AbiLensProfile,
		simulateIsolateCrash: boolean,
	): IsolateExecutionResult {
		const sortedFrames = [...frames].sort(
			(a, b) => a.frameNumber - b.frameNumber,
		);

		const breakerState = this.circuitBreaker.getState(tenantId);
		if (breakerState === 'OPEN') {
			return this.evaluateInSafeDigestOnlyMode(
				sortedFrames,
				'Tenant isolate circuit breaker is OPEN; re-evaluated in digest-only safe lens',
			);
		}

		try {
			if (simulateIsolateCrash) {
				throw new Error(
					`Simulated isolate crash under ${lens.version} visual diff worker`,
				);
			}

			const evaluatedFrames: EvaluatedFrameDiff[] = [];
			const regressionFrames: number[] = [];
			let passedCount = 0;
			let failedCount = 0;

			for (const frame of sortedFrames) {
				const golden = frame.goldenSha256.toLowerCase();
				const candidate = frame.candidateSha256.toLowerCase();
				const exactHashMatch = golden === candidate;
				const passed = frame.pixelDiffRatio <= frame.maxAllowedDiffRatio;

				if (passed) {
					passedCount += 1;
				} else {
					failedCount += 1;
					regressionFrames.push(frame.frameNumber);
				}

				evaluatedFrames.push({
					frameNumber: frame.frameNumber,
					goldenSha256: golden,
					candidateSha256: candidate,
					exactHashMatch,
					pixelDiffRatio: frame.pixelDiffRatio,
					maxAllowedDiffRatio: frame.maxAllowedDiffRatio,
					passed,
					evaluationMode: lens.evaluationMode,
				});
			}

			this.circuitBreaker.recordSuccess(tenantId);

			return {
				evaluatedFrames,
				passedCount,
				failedCount,
				regressionFrames,
				degraded: false,
				fallbackMode: null,
				isolateFaultReason: null,
			};
		} catch (err) {
			this.circuitBreaker.recordFailure(tenantId);
			const faultReason =
				err instanceof Error
					? err.message
					: 'Isolate execution fault captured without host crash';
			return this.evaluateInSafeDigestOnlyMode(sortedFrames, faultReason);
		}
	}

	create(
		ctx: CiServiceContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<VisualRegressionPayload>; replayed: boolean} {
		this.assertContext(ctx);
		this.enforceRateLimit(ctx.tenantId);

		const normalizedKey = (idempotencyKey ?? '').trim();
		if (normalizedKey.length === 0 || normalizedKey.length > 256) {
			throw new DomainHttpError(
				400,
				'INVALID_IDEMPOTENCY_KEY',
				'Idempotency-Key header is required and must be between 1 and 256 characters',
			);
		}

		const existing = this.adapter.findByIdempotencyKey(
			ctx.tenantId,
			normalizedKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay Idempotency-Key for a soft-deleted visual regression record',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsedResult = CreateVisualRegressionInputSchema.safeParse(rawInput);
		if (!parsedResult.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid CI golden-frame visual regression input',
				{issues: parsedResult.error.issues},
			);
		}
		const parsed = parsedResult.data;

		const lens = this.enforceIsolateScheduleAndQuota(
			parsed.isolateQuota,
			parsed.frames.length,
		);

		const evaluation = this.runIsolatedFrameEvaluation(
			ctx.tenantId,
			parsed.frames,
			lens,
			parsed.simulateIsolateCrash === true,
		);

		const reportDigestSha256 = canonicalSha256({
			compositionId: parsed.compositionId,
			commitSha: parsed.commitSha,
			abiLensApplied: lens.version,
			degraded: evaluation.degraded,
			fallbackMode: evaluation.fallbackMode,
			passedCount: evaluation.passedCount,
			failedCount: evaluation.failedCount,
			regressionFrames: evaluation.regressionFrames,
			evaluatedFrames: evaluation.evaluatedFrames,
		});

		const status: VisualRegressionStatus =
			evaluation.failedCount > 0 && parsed.failClosedOnRegression
				? 'REGRESSION_DETECTED'
				: 'PASSED';

		const payload: VisualRegressionPayload = {
			compositionId: parsed.compositionId,
			commitSha: parsed.commitSha,
			isolateQuota: parsed.isolateQuota,
			abiLensApplied: lens.version,
			failClosedOnRegression: parsed.failClosedOnRegression,
			totalFrames: parsed.frames.length,
			passedCount: evaluation.passedCount,
			failedCount: evaluation.failedCount,
			regressionFrames: evaluation.regressionFrames,
			evaluatedFrames: evaluation.evaluatedFrames,
			reportDigestSha256,
			degraded: evaluation.degraded,
			fallbackMode: evaluation.fallbackMode,
			isolateFaultReason: evaluation.isolateFaultReason,
			approvedByReason: null,
			approvedByActorId: null,
			approvedAt: null,
		};

		const id = `vreg_${randomUUID()}`;
		const record = this.adapter.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey: normalizedKey,
			status,
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: R09F08_FEATURE_ID,
			entityId: record.id,
			actorId: ctx.actorId,
			units: parsed.frames.length,
			unitType: 'golden_frames_checked',
			idempotencyKey: normalizedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F08_EVENT_TYPE,
			source: R09F08_AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'created',
				compositionId: payload.compositionId,
				commitSha: payload.commitSha,
				status: record.status,
				passedCount: payload.passedCount,
				failedCount: payload.failedCount,
				regressionFrames: payload.regressionFrames,
				degraded: payload.degraded,
				fallbackMode: payload.fallbackMode,
				reportDigestSha256: payload.reportDigestSha256,
			},
		});

		return {record, replayed: false};
	}

	getById(
		ctx: CiServiceContext,
		id: string,
	): EntityRecord<VisualRegressionPayload> {
		this.assertContext(ctx);
		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Visual regression record ${id} not found`,
			);
		}
		if (raw.tenantId !== ctx.tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant access to visual regression record is forbidden',
			);
		}
		if (raw.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				`Visual regression record ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	list(
		ctx: CiServiceContext,
		limit = 50,
	): EntityRecord<VisualRegressionPayload>[] {
		this.assertContext(ctx);
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: CiServiceContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<VisualRegressionPayload> {
		this.assertContext(ctx);
		this.enforceRateLimit(ctx.tenantId);

		const parsedResult = UpdateVisualRegressionInputSchema.safeParse(rawInput);
		if (!parsedResult.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid visual regression update input',
				{issues: parsedResult.error.issues},
			);
		}
		const parsed = parsedResult.data;

		const existing = this.getById(ctx, id);
		const nextStatus = parsed.status ?? existing.status;
		const approvedNow =
			nextStatus === 'APPROVED_BASELINE' ? new Date().toISOString() : null;

		const nextPayload: VisualRegressionPayload = {
			...existing.payload,
			approvedByReason:
				parsed.approvedByReason !== undefined
					? parsed.approvedByReason
					: existing.payload.approvedByReason,
			approvedByActorId:
				nextStatus === 'APPROVED_BASELINE'
					? ctx.actorId
					: existing.payload.approvedByActorId,
			approvedAt: approvedNow ?? existing.payload.approvedAt,
		};

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.expectedVersion,
			status: nextStatus,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F08_EVENT_TYPE,
			source: R09F08_AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'updated',
				previousStatus: existing.status,
				nextStatus: updated.status,
				version: updated.version,
				approvedByReason: nextPayload.approvedByReason,
			},
		});

		return updated;
	}

	remove(
		ctx: CiServiceContext,
		id: string,
	): EntityRecord<VisualRegressionPayload> {
		this.assertContext(ctx);
		this.enforceRateLimit(ctx.tenantId);

		const deleted = this.adapter.softDelete(ctx.tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F08_EVENT_TYPE,
			source: R09F08_AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {
				action: 'deleted',
				version: deleted.version,
				deletedAt: deleted.deletedAt,
			},
		});

		return deleted;
	}
}
