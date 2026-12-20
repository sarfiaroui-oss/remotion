import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	type R09Batch1Database,
	TenantCircuitBreaker,
	validateAcyclicDag,
} from '../database/r09_batch1_store';
import {DistributedRenderFarmAdapter} from './distributed_lambda_cloudrun_render_farm_adapter';
import {
	CreateRenderFarmJobInputSchema,
	R09F01_EVENT_TYPE,
	type RenderCheckpoint,
	type RenderFarmPayload,
	UpdateRenderFarmJobInputSchema,
} from './distributed_lambda_cloudrun_render_farm_schema';

export type RequestContext = {
	tenantId: string;
	actorId: string;
};

export class DistributedRenderFarmService {
	private readonly store: R09Batch1Database;
	private readonly adapter: DistributedRenderFarmAdapter;
	private readonly breaker: TenantCircuitBreaker;
	private readonly inFlightByKey = new Map<
		string,
		Promise<EntityRecord<RenderFarmPayload>>
	>();

	constructor(store: R09Batch1Database) {
		this.store = store;
		this.adapter = new DistributedRenderFarmAdapter(store);
		this.breaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	async create(
		ctx: RequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): Promise<{record: EntityRecord<RenderFarmPayload>; replayed: boolean}> {
		if (!idempotencyKey || idempotencyKey.trim().length < 8) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key header (>= 8 chars) is required',
			);
		}

		const rate = this.store.consumeRateLimit(ctx.tenantId, 'R09-F01');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Per-tenant rate limit exceeded for R09-F01',
				{retryAfterMs: rate.retryAfterMs},
			);
		}

		const coalesceKey = `${ctx.tenantId}:${idempotencyKey}`;
		const inFlight = this.inFlightByKey.get(coalesceKey);
		if (inFlight) {
			const record = await inFlight;
			return {record, replayed: true};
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
					'Idempotency key refers to a soft-deleted render job and cannot be resurrected',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateRenderFarmJobInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F01 render job payload',
				{issues: parsed.error.issues},
			);
		}

		const input = parsed.data;
		for (const stage of input.stages) {
			if (stage.frameEnd < stage.frameStart) {
				throw new DomainHttpError(
					400,
					'INVALID_FRAME_RANGE',
					`Stage ${stage.id} has frameEnd < frameStart`,
				);
			}
		}

		const topologicalOrder = validateAcyclicDag(
			input.stages.map((s) => ({id: s.id, dependsOn: s.dependsOn})),
			256,
		);

		const work = (async (): Promise<EntityRecord<RenderFarmPayload>> => {
			let degraded = false;
			let fallbackReason: string | null = null;
			let activeProvider: RenderFarmPayload['activeProvider'] = input.provider;

			const breakerState = this.breaker.getState(ctx.tenantId);
			if (breakerState === 'OPEN') {
				degraded = true;
				activeProvider = 'local_deterministic_fallback';
				fallbackReason = 'circuit_breaker_open';
			} else if (input.simulateProviderOutage) {
				this.breaker.recordFailure(ctx.tenantId);
				degraded = true;
				activeProvider = 'local_deterministic_fallback';
				fallbackReason = 'provider_outage_fallback';
			} else {
				this.breaker.recordSuccess(ctx.tenantId);
			}

			const chunkCount = Math.ceil(input.totalFrames / input.framesPerChunk);
			const stageById = new Map(input.stages.map((s) => [s.id, s]));
			const checkpoints: RenderCheckpoint[] = topologicalOrder.map(
				(stageId, idx) => {
					const st = stageById.get(stageId)!;
					return {
						stageId,
						chunkIndex: idx,
						frameStart: st.frameStart,
						frameEnd: st.frameEnd,
						state: 'CHECKPOINTED',
						digest: canonicalSha256({
							compositionId: input.compositionId,
							stageId,
							frameStart: st.frameStart,
							frameEnd: st.frameEnd,
							codec: input.codec,
						}),
					};
				},
			);

			const payload: RenderFarmPayload = {
				compositionId: input.compositionId,
				provider: input.provider,
				activeProvider,
				region: input.region,
				codec: input.codec,
				totalFrames: input.totalFrames,
				framesPerChunk: input.framesPerChunk,
				chunkCount,
				completedChunks: 0,
				memoryMb: input.memoryMb,
				topologicalOrder,
				checkpoints,
				degraded,
				fallbackReason,
				compiledAt: new Date().toISOString(),
			};

			const id = `rf_${randomUUID()}`;
			const record = this.adapter.insert({
				id,
				tenantId: ctx.tenantId,
				idempotencyKey,
				status: degraded ? 'CHECKPOINTED' : 'QUEUED',
				payload,
			});

			this.store.recordUsage({
				tenantId: ctx.tenantId,
				featureId: 'R09-F01',
				entityId: record.id,
				actorId: ctx.actorId,
				units: chunkCount,
				unitType: 'render_chunks',
				idempotencyKey,
			});

			this.store.appendAuditEvent({
				eventType: R09F01_EVENT_TYPE,
				source: '/api/v2/remotion/distributed-lambda-cloudrun-render-farm',
				tenantId: ctx.tenantId,
				actorId: ctx.actorId,
				entityId: record.id,
				data: {
					action: 'CREATED',
					status: record.status,
					chunkCount,
					degraded,
					auditChecksum: record.auditChecksum,
				},
			});

			return record;
		})();

		this.inFlightByKey.set(coalesceKey, work);
		try {
			const record = await work;
			return {record, replayed: false};
		} finally {
			this.inFlightByKey.delete(coalesceKey);
		}
	}

	getById(ctx: RequestContext, id: string): EntityRecord<RenderFarmPayload> {
		const record = this.adapter.getActiveById(ctx.tenantId, id);
		if (!record) {
			throw new DomainHttpError(404, 'NOT_FOUND', `Render job ${id} not found`);
		}
		return record;
	}

	list(ctx: RequestContext, limit = 50): EntityRecord<RenderFarmPayload>[] {
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: RequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<RenderFarmPayload> {
		const parsed = UpdateRenderFarmJobInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F01 update payload',
				{issues: parsed.error.issues},
			);
		}
		const current = this.adapter.getActiveById(ctx.tenantId, id);
		if (!current) {
			throw new DomainHttpError(404, 'NOT_FOUND', `Render job ${id} not found`);
		}

		const nextCompleted =
			parsed.data.completedChunks ?? current.payload.completedChunks;
		if (nextCompleted > current.payload.chunkCount) {
			throw new DomainHttpError(
				400,
				'INVALID_CHUNK_PROGRESS',
				'completedChunks cannot exceed chunkCount',
			);
		}

		const nextStatus =
			parsed.data.status ??
			(nextCompleted === current.payload.chunkCount
				? 'COMPLETED'
				: current.status);
		const nextPayload: RenderFarmPayload = {
			...current.payload,
			completedChunks: nextCompleted,
			region: parsed.data.region ?? current.payload.region,
		};

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextStatus,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F01_EVENT_TYPE,
			source: '/api/v2/remotion/distributed-lambda-cloudrun-render-farm',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				status: updated.status,
				version: updated.version,
				completedChunks: updated.payload.completedChunks,
			},
		});

		return updated;
	}

	remove(ctx: RequestContext, id: string): EntityRecord<RenderFarmPayload> {
		const deleted = this.adapter.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: R09F01_EVENT_TYPE,
			source: '/api/v2/remotion/distributed-lambda-cloudrun-render-farm',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {
				action: 'SOFT_DELETED',
				version: deleted.version,
				deletedAt: deleted.deletedAt,
			},
		});
		return deleted;
	}

	formatSseStream(ctx: RequestContext, id: string): string {
		const record = this.getById(ctx, id);
		const events = this.store.listAuditEvents(ctx.tenantId, record.id);
		return (
			events
				.map(
					(evt) =>
						`id: ${evt.id}\nevent: ${evt.type}\ndata: ${JSON.stringify(evt)}\n\n`,
				)
				.join('') ||
			`event: ${R09F01_EVENT_TYPE}\ndata: ${JSON.stringify({id: record.id, status: record.status})}\n\n`
		);
	}
}
