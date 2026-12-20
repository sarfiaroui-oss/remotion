import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	TenantCircuitBreaker,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import type {R09Batch14Database} from '../../core/database/r09_batch14_store';
import {buildClipFactoryAutopilotPlan} from './podcast_webinar_clip_factory_autopilot_adapter';
import {
	CreateClipFactoryInputSchema,
	UpdateClipFactoryInputSchema,
	type ClipFactoryPayload,
} from './podcast_webinar_clip_factory_autopilot_schema';

export type ClipFactoryRequestContext = {
	tenantId: string;
	actorId: string;
	correlationId: string;
};

export class PodcastClipFactoryService {
	private readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
	private readonly inFlight = new Map<
		string,
		Promise<EntityRecord<ClipFactoryPayload>>
	>();

	constructor(
		private readonly store: R09Batch14Database,
		private readonly signingSecret: string,
	) {}

	async create(
		ctx: ClipFactoryRequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): Promise<{
		record: EntityRecord<ClipFactoryPayload>;
		replayed: boolean;
	}> {
		const tenantId = ctx.tenantId;
		const rate = this.store.consumeRateLimit(tenantId, 'r09-f70', 40, 2);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F70',
			);
		}
		if (this.circuitBreaker.getState(tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				'Circuit breaker open for R09-F70',
			);
		}

		const normalizedKey = idempotencyKey.trim() || `f70_${randomUUID()}`;
		const flightKey = `${tenantId}:R09-F70:${normalizedKey}`;
		if (this.inFlight.has(flightKey)) {
			const record = await this.inFlight.get(flightKey)!;
			return {record, replayed: true};
		}

		const existing = this.store.f70ClipFactoryRepo.findByIdempotencyKey(
			tenantId,
			normalizedKey,
		);
		if (existing) {
			return {record: existing, replayed: true};
		}

		const parsed = CreateClipFactoryInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid podcast clip-factory request payload',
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
				const payload = buildClipFactoryAutopilotPlan(
					tenantId,
					parsed.data,
					this.signingSecret,
				);
				const id = `r09_f70_${randomUUID()}`;
				const status = payload.selectionMode;
				const record = this.store.f70ClipFactoryRepo.insert({
					id,
					tenantId,
					idempotencyKey: normalizedKey,
					status,
					payload,
				});

				this.store.recordUsage({
					tenantId,
					featureId: 'R09-F70',
					actorId: ctx.actorId,
					entityId: id,
					units: payload.selectedClips.length,
					unitType: 'clip_factory_clips',
					idempotencyKey: normalizedKey,
				});
				this.store.appendAuditEvent({
					eventType: 'com.remotion.r09.f70.clip_factory.created',
					source: '/automation/clip-factory',
					tenantId,
					actorId: ctx.actorId,
					entityId: id,
					data: {
						selectionMode: payload.selectionMode,
						avgTop10ViralScore: payload.avgTop10ViralScore,
						selectedClipCount: payload.selectedClips.length,
						under3MinRenderSlaMet: payload.under3MinRenderSlaMet,
					},
				});
				this.store.enqueueOutbox({
					tenantId,
					eventType: 'com.remotion.r09.f70.clip_factory.created',
					entityId: id,
					payload: {
						id,
						compositionId: payload.compositionId,
						selectionMode: payload.selectionMode,
						clipManifestSha256: payload.clipManifestSha256,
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
		ctx: ClipFactoryRequestContext,
		limit = 50,
	): EntityRecord<ClipFactoryPayload>[] {
		return this.store.f70ClipFactoryRepo.listActive(ctx.tenantId, limit);
	}

	getById(
		ctx: ClipFactoryRequestContext,
		id: string,
	): EntityRecord<ClipFactoryPayload> {
		const raw = this.store.f70ClipFactoryRepo.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Clip factory job ${id} not found`,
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
				`Clip factory job ${id} was soft-deleted`,
			);
		}
		return raw;
	}

	update(
		ctx: ClipFactoryRequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<ClipFactoryPayload> {
		const parsed = UpdateClipFactoryInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid podcast clip-factory update payload',
				{
					issues: parsed.error.issues.map((i) => ({
						path: i.path.map(String).join('.'),
						message: i.message,
					})),
				},
			);
		}

		const current = this.getById(ctx, id);
		const nextPayload = buildClipFactoryAutopilotPlan(
			ctx.tenantId,
			{
				episodeTitle: parsed.data.episodeTitle ?? current.payload.episodeTitle,
				compositionId: current.payload.compositionId,
				sourceEpisodeDurationSec: current.payload.sourceEpisodeDurationSec,
				targetAspectRatio:
					parsed.data.targetAspectRatio ?? current.payload.targetAspectRatio,
				speakers: parsed.data.speakers ?? current.payload.speakers,
				candidateClips:
					parsed.data.candidateClips ?? current.payload.allCandidateClips,
				estimatedRenderSec:
					parsed.data.estimatedRenderSec ?? current.payload.estimatedRenderSec,
			},
			this.signingSecret,
		);

		const updated = this.store.f70ClipFactoryRepo.updateWithVersion({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextPayload.selectionMode,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: 'com.remotion.r09.f70.clip_factory.updated',
			source: '/automation/clip-factory',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: id,
			data: {
				version: updated.version,
				selectionMode: nextPayload.selectionMode,
			},
		});
		return updated;
	}

	softDelete(
		ctx: ClipFactoryRequestContext,
		id: string,
	): EntityRecord<ClipFactoryPayload> {
		const deleted = this.store.f70ClipFactoryRepo.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: 'com.remotion.r09.f70.clip_factory.deleted',
			source: '/automation/clip-factory',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: id,
			data: {deletedAt: deleted.deletedAt},
		});
		return deleted;
	}
}
