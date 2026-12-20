import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	TenantCircuitBreaker,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import type {R09Batch13Database} from '../../core/database/r09_batch13_store';
import {scheduleSpotGravitonJob} from './spot_gpu_arm64_graviton_cost_scheduler_adapter';
import {
	CreateSpotCostSchedulerInputSchema,
	UpdateSpotCostSchedulerInputSchema,
	type SpotCostSchedulerPayload,
} from './spot_gpu_arm64_graviton_cost_scheduler_schema';

export type SpotCostSchedulerPrincipal = {
	tenantId: string;
	actorId: string;
	correlationId: string;
};

export class SpotCostSchedulerService {
	private readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
	private readonly inFlight = new Map<
		string,
		Promise<EntityRecord<SpotCostSchedulerPayload>>
	>();

	constructor(
		private readonly store: R09Batch13Database,
		private readonly signingSecret: string,
	) {}

	async create(
		ctx: SpotCostSchedulerPrincipal,
		rawInput: unknown,
		idempotencyKey: string,
	): Promise<{
		record: EntityRecord<SpotCostSchedulerPayload>;
		replayed: boolean;
	}> {
		const tenantId = ctx.tenantId;
		const rate = this.store.consumeRateLimit(tenantId, 'r09-f63', 40, 2);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F63',
			);
		}
		if (this.circuitBreaker.getState(tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				'Circuit breaker open for R09-F63',
			);
		}

		const normalizedKey = idempotencyKey.trim() || `f63_${randomUUID()}`;
		const flightKey = `${tenantId}:R09-F63:${normalizedKey}`;
		if (this.inFlight.has(flightKey)) {
			const record = await this.inFlight.get(flightKey)!;
			return {record, replayed: true};
		}

		const existing = this.store.f63SpotSchedulerRepo.findByIdempotencyKey(
			tenantId,
			normalizedKey,
		);
		if (existing) {
			return {record: existing, replayed: true};
		}

		const parsed = CreateSpotCostSchedulerInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid Spot-GPU & ARM64 Graviton scheduler payload',
				{
					issues: parsed.error.issues.map((i) => ({
						path: i.path.map(String).join('.'),
						message: i.message,
					})),
				},
			);
		}

		const exec = (async () => {
			try {
				const payload = scheduleSpotGravitonJob(
					tenantId,
					parsed.data,
					this.signingSecret,
				);
				const id = `r09_f63_${randomUUID()}`;
				const status = payload.reclaimSimulated
					? 'RECLAIM_CHECKPOINT_RECOVERED'
					: 'SCHEDULED';
				const record = this.store.f63SpotSchedulerRepo.insert({
					id,
					tenantId,
					idempotencyKey: normalizedKey,
					status,
					payload,
				});

				this.store.recordUsage({
					tenantId,
					featureId: 'R09-F63',
					actorId: ctx.actorId,
					entityId: id,
					units: payload.chunkCount,
					unitType: 'spot_frame_chunks',
					idempotencyKey: normalizedKey,
				});
				this.store.appendAuditEvent({
					eventType: 'com.remotion.r09.f63.spot_scheduler.created',
					source: '/infra/spot-scheduler',
					tenantId,
					actorId: ctx.actorId,
					entityId: id,
					data: {
						requestedRegion: payload.requestedRegion,
						costReductionPct: payload.costReductionPct,
						lostJobRatePct: payload.lostJobRatePct,
					},
				});
				this.store.enqueueOutbox({
					tenantId,
					eventType: 'com.remotion.r09.f63.spot_scheduler.created',
					entityId: id,
					payload: {
						id,
						compositionId: payload.compositionId,
						schedulePlanDigestSha256: payload.schedulePlanDigestSha256,
					},
				});
				this.circuitBreaker.recordSuccess(tenantId);
				return record;
			} catch (err) {
				if (!(err instanceof DomainHttpError && err.status < 500)) {
					this.circuitBreaker.recordFailure(tenantId);
				}
				throw err;
			} finally {
				this.inFlight.delete(flightKey);
			}
		})();

		this.inFlight.set(flightKey, exec);
		const record = await exec;
		return {record, replayed: false};
	}

	list(
		ctx: SpotCostSchedulerPrincipal,
		limit = 50,
	): EntityRecord<SpotCostSchedulerPayload>[] {
		return this.store.f63SpotSchedulerRepo.listActive(ctx.tenantId, limit);
	}

	getById(
		ctx: SpotCostSchedulerPrincipal,
		id: string,
	): EntityRecord<SpotCostSchedulerPayload> {
		const raw = this.store.f63SpotSchedulerRepo.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Spot scheduler job ${id} not found`,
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
				'RESOURCE_DELETED',
				`Spot scheduler job ${id} was soft-deleted`,
			);
		}
		return raw;
	}

	update(
		ctx: SpotCostSchedulerPrincipal,
		id: string,
		rawInput: unknown,
	): EntityRecord<SpotCostSchedulerPayload> {
		const parsed = UpdateSpotCostSchedulerInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid Spot-GPU scheduler update payload',
				{
					issues: parsed.error.issues.map((i) => ({
						path: i.path.map(String).join('.'),
						message: i.message,
					})),
				},
			);
		}

		const current = this.getById(ctx, id);
		const nextPayload = scheduleSpotGravitonJob(
			ctx.tenantId,
			{
				jobName: parsed.data.jobName ?? current.payload.jobName,
				compositionId:
					parsed.data.compositionId ?? current.payload.compositionId,
				totalDurationSec:
					parsed.data.totalDurationSec ?? current.payload.totalDurationSec,
				fps: parsed.data.fps ?? current.payload.fps,
				chunkDurationSec:
					parsed.data.chunkDurationSec ?? current.payload.chunkDurationSec,
				requestedRegion:
					parsed.data.requestedRegion ?? current.payload.requestedRegion,
				allowedRegions:
					parsed.data.allowedRegions ?? current.payload.allowedRegions,
				workloadType: parsed.data.workloadType ?? current.payload.workloadType,
				onDemandGpuHourlyUsd:
					parsed.data.onDemandGpuHourlyUsd ??
					current.payload.onDemandGpuHourlyUsd,
				spotGpuHourlyUsd:
					parsed.data.spotGpuHourlyUsd ?? current.payload.spotGpuHourlyUsd,
				arm64GravitonHourlyUsd:
					parsed.data.arm64GravitonHourlyUsd ??
					current.payload.arm64GravitonHourlyUsd,
				simulatedReclaimAtChunkIndex:
					parsed.data.simulatedReclaimAtChunkIndex ??
					current.payload.simulatedReclaimAtChunkIndex ??
					undefined,
			},
			this.signingSecret,
		);

		const updated = this.store.f63SpotSchedulerRepo.updateWithVersion({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextPayload.reclaimSimulated
				? 'RECLAIM_CHECKPOINT_RECOVERED'
				: 'SCHEDULED',
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: 'com.remotion.r09.f63.spot_scheduler.updated',
			source: '/infra/spot-scheduler',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: id,
			data: {version: updated.version},
		});
		return updated;
	}

	softDelete(
		ctx: SpotCostSchedulerPrincipal,
		id: string,
	): EntityRecord<SpotCostSchedulerPayload> {
		const deleted = this.store.f63SpotSchedulerRepo.softDelete(
			ctx.tenantId,
			id,
		);
		this.store.appendAuditEvent({
			eventType: 'com.remotion.r09.f63.spot_scheduler.deleted',
			source: '/infra/spot-scheduler',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: id,
			data: {deletedAt: deleted.deletedAt},
		});
		return deleted;
	}
}
