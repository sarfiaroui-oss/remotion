import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../database/r09_batch1_store';
import type {R09Batch2Database} from '../database/r09_batch2_store';
import {SynchronizedAudioTimelineAdapter} from './r02_synchronized_audio_timeline_engine_adapter';
import {
	type AudioCueSegment,
	type AudioQueryFilter,
	type AudioQueryPlan,
	type AudioTimelinePayload,
	CreateAudioTimelineInputSchema,
	R09F06_EVENT_TYPE,
	type RankedAudioCue,
	type ServiceContext,
	UpdateAudioTimelineInputSchema,
} from './r02_synchronized_audio_timeline_engine_schema';

const FEATURE_ID = 'R09-F06';
const AUDIT_SOURCE = '/remotion/core/r02/synchronized-audio-timeline-engine';
const RRF_K = 60;
const MEMORY_PRESSURE_RATIO = 0.8;

export class SynchronizedAudioTimelineService {
	private readonly store: R09Batch2Database;
	private readonly adapter: SynchronizedAudioTimelineAdapter;
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(store: R09Batch2Database) {
		this.store = store;
		this.adapter = new SynchronizedAudioTimelineAdapter(store);
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private enforceRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, FEATURE_ID);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMIT_EXCEEDED',
				`Tenant rate limit exceeded for ${FEATURE_ID}`,
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	private validateCues(cues: readonly AudioCueSegment[]): void {
		for (const cue of cues) {
			if (cue.endFrame <= cue.startFrame) {
				throw new DomainHttpError(
					400,
					'INVALID_FRAME_RANGE',
					`Audio cue ${cue.cueId} has invalid frame range: endFrame (${cue.endFrame}) must be greater than startFrame (${cue.startFrame})`,
					{
						cueId: cue.cueId,
						startFrame: cue.startFrame,
						endFrame: cue.endFrame,
					},
				);
			}
		}
	}

	private validateQueryFilter(filter: AudioQueryFilter | null): void {
		if (
			filter !== null &&
			filter.minFrame !== undefined &&
			filter.maxFrame !== undefined &&
			filter.maxFrame < filter.minFrame
		) {
			throw new DomainHttpError(
				400,
				'INVALID_FRAME_RANGE',
				`Query filter maxFrame (${filter.maxFrame}) cannot be less than minFrame (${filter.minFrame})`,
				{minFrame: filter.minFrame, maxFrame: filter.maxFrame},
			);
		}
	}

	private computeTimelinePayload(params: {
		compositionId: string;
		fps: number;
		cues: AudioCueSegment[];
		queryFilter: AudioQueryFilter | null;
		memoryCeilingMb: number;
		cursorLimit: number;
		degraded: boolean;
	}): AudioTimelinePayload {
		const {
			compositionId,
			fps,
			cues,
			queryFilter,
			memoryCeilingMb,
			cursorLimit,
			degraded,
		} = params;

		const appliedPredicates: string[] = [];
		if (queryFilter !== null) {
			if (queryFilter.track !== undefined) {
				appliedPredicates.push(`track=${queryFilter.track}`);
			}
			if (queryFilter.requiredTag !== undefined) {
				appliedPredicates.push(`requiredTag=${queryFilter.requiredTag}`);
			}
			if (queryFilter.minFrame !== undefined) {
				appliedPredicates.push(`minFrame>=${queryFilter.minFrame}`);
			}
			if (queryFilter.maxFrame !== undefined) {
				appliedPredicates.push(`maxFrame<=${queryFilter.maxFrame}`);
			}
		}

		// R22 pre-filter bitmap bitmask computed deterministically over cue indices
		let prefilterBitmask = 0n;
		const filteredCues: AudioCueSegment[] = [];

		for (let i = 0; i < cues.length; i++) {
			const cue = cues[i]!;
			let matches = true;
			if (queryFilter !== null) {
				if (
					queryFilter.track !== undefined &&
					cue.track !== queryFilter.track
				) {
					matches = false;
				}
				if (
					matches &&
					queryFilter.requiredTag !== undefined &&
					!cue.tags.includes(queryFilter.requiredTag)
				) {
					matches = false;
				}
				if (
					matches &&
					queryFilter.minFrame !== undefined &&
					cue.endFrame < queryFilter.minFrame
				) {
					matches = false;
				}
				if (
					matches &&
					queryFilter.maxFrame !== undefined &&
					cue.startFrame > queryFilter.maxFrame
				) {
					matches = false;
				}
			}

			if (matches) {
				prefilterBitmask |= 1n << BigInt(i);
				filteredCues.push(cue);
			}
		}

		const prefilterBitmaskHex = `0x${prefilterBitmask.toString(16)}`;
		const anchorFrame = queryFilter?.minFrame ?? 0;

		// Rank A: relevanceScore descending
		const byRelevance = [...filteredCues].sort((a, b) => {
			if (b.relevanceScore !== a.relevanceScore) {
				return b.relevanceScore - a.relevanceScore;
			}
			if (a.startFrame !== b.startFrame) {
				return a.startFrame - b.startFrame;
			}
			return a.cueId.localeCompare(b.cueId);
		});
		const relevanceRankMap = new Map<string, number>();
		byRelevance.forEach((cue, idx) => {
			relevanceRankMap.set(cue.cueId, idx + 1);
		});

		// Rank B: temporal proximity to anchorFrame ascending
		const byTemporal = [...filteredCues].sort((a, b) => {
			const distA = Math.abs(a.startFrame - anchorFrame);
			const distB = Math.abs(b.startFrame - anchorFrame);
			if (distA !== distB) {
				return distA - distB;
			}
			if (a.startFrame !== b.startFrame) {
				return a.startFrame - b.startFrame;
			}
			return a.cueId.localeCompare(b.cueId);
		});
		const temporalRankMap = new Map<string, number>();
		byTemporal.forEach((cue, idx) => {
			temporalRankMap.set(cue.cueId, idx + 1);
		});

		// Reciprocal Rank Fusion: 1 / (60 + rankA) + 1 / (60 + rankB)
		const allRanked: RankedAudioCue[] = filteredCues
			.map((cue) => {
				const relevanceRank =
					relevanceRankMap.get(cue.cueId) ?? filteredCues.length;
				const temporalRank =
					temporalRankMap.get(cue.cueId) ?? filteredCues.length;
				const rrfScore = Number(
					(1 / (RRF_K + relevanceRank) + 1 / (RRF_K + temporalRank)).toFixed(8),
				);
				return {
					cueId: cue.cueId,
					track: cue.track,
					startFrame: cue.startFrame,
					endFrame: cue.endFrame,
					durationFrames: cue.endFrame - cue.startFrame,
					sampleRateHz: cue.sampleRateHz,
					gainDb: cue.gainDb,
					tags: [...cue.tags],
					relevanceScore: cue.relevanceScore,
					relevanceRank,
					temporalRank,
					rrfScore,
				};
			})
			.sort((a, b) => {
				if (b.rrfScore !== a.rrfScore) {
					return b.rrfScore - a.rrfScore;
				}
				if (a.startFrame !== b.startFrame) {
					return a.startFrame - b.startFrame;
				}
				return a.cueId.localeCompare(b.cueId);
			});

		const rankedCues = allRanked.slice(0, cursorLimit);
		const nextCursor =
			allRanked.length > cursorLimit
				? Buffer.from(
						JSON.stringify({
							offset: cursorLimit,
							lastCueId: rankedCues[rankedCues.length - 1]!.cueId,
							digest: canonicalSha256(rankedCues).slice(0, 16),
						}),
						'utf8',
					).toString('base64url')
				: null;

		const totalDurationFrames = cues.reduce(
			(maxEnd, cue) => Math.max(maxEnd, cue.endFrame),
			0,
		);
		const totalDurationSeconds = Number((totalDurationFrames / fps).toFixed(4));

		const estimatedMemoryMb = Number(
			(
				16 +
				cues.reduce((sum, cue) => {
					const durationSec = (cue.endFrame - cue.startFrame) / fps;
					const bufferMb = (durationSec * cue.sampleRateHz * 4) / (1024 * 1024);
					return sum + Math.max(0.5, bufferMb);
				}, 0)
			).toFixed(2),
		);

		const spilledToDisk =
			estimatedMemoryMb > memoryCeilingMb * MEMORY_PRESSURE_RATIO;
		const spillChecksum = spilledToDisk
			? canonicalSha256({
					compositionId,
					cueIds: filteredCues.map((c) => c.cueId),
					estimatedMemoryMb,
					memoryCeilingMb,
				})
			: null;

		const predicatePushdownApplied = !degraded && appliedPredicates.length > 0;
		const baseCost = degraded
			? cues.length * 3.0
			: cues.length * 0.25 + filteredCues.length * 1.5;
		const estimatedCostUnits = Number(
			(baseCost + (spilledToDisk ? 25 : 0)).toFixed(2),
		);

		const queryPlan: AudioQueryPlan = {
			plannerStrategy: degraded
				? 'linear_scan_fallback'
				: 'cost_based_predicate_pushdown',
			estimatedCostUnits,
			predicatePushdownApplied,
			appliedPredicates,
			prefilterBitmaskHex,
			matchedCueCount: filteredCues.length,
			totalCueCount: cues.length,
			memoryCeilingMb,
			estimatedMemoryMb,
			spilledToDisk,
			spillChecksum,
		};

		const planChecksum = canonicalSha256({
			compositionId,
			fps,
			queryPlan,
			rankedCueIds: rankedCues.map((c) => c.cueId),
			nextCursor,
		});

		return {
			compositionId,
			fps,
			totalDurationFrames,
			totalDurationSeconds,
			cues,
			rankedCues,
			queryFilter,
			queryPlan,
			cursorLimit,
			nextCursor,
			degraded,
			fallbackMode: degraded ? 'linear_scan_fallback' : null,
			planChecksum,
		};
	}

	create(
		ctx: ServiceContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<AudioTimelinePayload>; replayed: boolean} {
		this.enforceRateLimit(ctx.tenantId);

		const trimmedKey = idempotencyKey.trim();
		if (trimmedKey.length === 0) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key header is required',
			);
		}

		const existing = this.adapter.findByIdempotencyKey(
			ctx.tenantId,
			trimmedKey,
		);
		if (existing !== null) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Idempotency key belongs to a soft-deleted audio timeline',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateAudioTimelineInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid audio timeline creation input',
				{issues: parsed.error.issues},
			);
		}

		const input = parsed.data;
		const queryFilter = input.queryFilter ?? null;
		this.validateCues(input.cues);
		this.validateQueryFilter(queryFilter);

		const breakerState = this.circuitBreaker.getState(ctx.tenantId);
		const degraded =
			breakerState === 'OPEN' || input.simulatePoolDegradation === true;

		if (input.simulatePoolDegradation === true) {
			this.circuitBreaker.recordFailure(ctx.tenantId);
		} else if (!degraded) {
			this.circuitBreaker.recordSuccess(ctx.tenantId);
		}

		const payload = this.computeTimelinePayload({
			compositionId: input.compositionId,
			fps: input.fps,
			cues: input.cues,
			queryFilter,
			memoryCeilingMb: input.memoryCeilingMb,
			cursorLimit: input.cursorLimit,
			degraded,
		});

		const status = degraded ? 'DEGRADED' : 'SYNCHRONIZED';
		const id = `ate_${randomUUID()}`;

		const record = this.adapter.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey: trimmedKey,
			status,
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: FEATURE_ID,
			entityId: record.id,
			actorId: ctx.actorId,
			units: input.cues.length,
			unitType: 'audio_cues',
			idempotencyKey: trimmedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F06_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'CREATED',
				compositionId: input.compositionId,
				status: record.status,
				version: record.version,
				cueCount: input.cues.length,
				degraded: payload.degraded,
				planChecksum: payload.planChecksum,
			},
		});

		return {record, replayed: false};
	}

	getById(ctx: ServiceContext, id: string): EntityRecord<AudioTimelinePayload> {
		const raw = this.adapter.getRawById(id);
		if (raw === null) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Audio timeline ${id} not found`,
			);
		}
		if (raw.tenantId !== ctx.tenantId) {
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
				`Audio timeline ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	list(ctx: ServiceContext, limit = 50): EntityRecord<AudioTimelinePayload>[] {
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: ServiceContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<AudioTimelinePayload> {
		this.enforceRateLimit(ctx.tenantId);

		const parsed = UpdateAudioTimelineInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid audio timeline update input',
				{issues: parsed.error.issues},
			);
		}

		const input = parsed.data;
		if (input.cues !== undefined) {
			this.validateCues(input.cues);
		}

		const existing = this.getById(ctx, id);
		const nextCues = input.cues ?? existing.payload.cues;
		const nextDegraded =
			input.status === 'DEGRADED'
				? true
				: input.status !== undefined
					? false
					: existing.payload.degraded;

		const nextPayload =
			input.cues !== undefined || input.status !== undefined
				? this.computeTimelinePayload({
						compositionId: existing.payload.compositionId,
						fps: existing.payload.fps,
						cues: nextCues,
						queryFilter: existing.payload.queryFilter,
						memoryCeilingMb: existing.payload.queryPlan.memoryCeilingMb,
						cursorLimit: existing.payload.cursorLimit,
						degraded: nextDegraded,
					})
				: existing.payload;

		const nextStatus = input.status ?? existing.status;
		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: input.expectedVersion,
			status: nextStatus,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F06_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				compositionId: updated.payload.compositionId,
				status: updated.status,
				version: updated.version,
				cueCount: updated.payload.cues.length,
				degraded: updated.payload.degraded,
				planChecksum: updated.payload.planChecksum,
			},
		});

		return updated;
	}

	remove(ctx: ServiceContext, id: string): EntityRecord<AudioTimelinePayload> {
		this.enforceRateLimit(ctx.tenantId);

		const deleted = this.adapter.softDelete(ctx.tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F06_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {
				action: 'DELETED',
				compositionId: deleted.payload.compositionId,
				status: deleted.status,
				version: deleted.version,
			},
		});

		return deleted;
	}
}
