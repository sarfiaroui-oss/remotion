import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	TenantCircuitBreaker,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import type {R09Batch14Database} from '../../core/database/r09_batch14_store';
import {
	assertCommitShaPinMatch,
	buildSignedReviewPortalPayload,
	computeR22GuestLinkToken,
	evaluateAndSignFrameReviewPortal,
	verifyR22GuestLinkAuthorization,
} from './frame_pinned_creative_review_portal_adapter';
import {
	CreateFrameReviewPortalInputSchema,
	UpdateFrameReviewPortalInputSchema,
	type FrameReviewPortalPayload,
} from './frame_pinned_creative_review_portal_schema';

export type FrameReviewPortalRequestContext = {
	tenantId: string;
	actorId: string;
	correlationId: string;
};

export class FrameReviewPortalService {
	private readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
	private readonly inFlight = new Map<
		string,
		Promise<EntityRecord<FrameReviewPortalPayload>>
	>();

	constructor(
		private readonly store: R09Batch14Database,
		private readonly signingSecret: string,
	) {}

	mintGuestReviewToken(
		tenantId: string,
		compositionId: string,
		pinnedCommitSha: string,
	): string {
		return computeR22GuestLinkToken(
			tenantId,
			compositionId,
			pinnedCommitSha,
			this.signingSecret,
		);
	}

	async create(
		ctx: FrameReviewPortalRequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): Promise<{
		record: EntityRecord<FrameReviewPortalPayload>;
		replayed: boolean;
	}> {
		const tenantId = ctx.tenantId;
		const rate = this.store.consumeRateLimit(tenantId, 'r09-f69', 40, 2);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F69',
			);
		}
		if (this.circuitBreaker.getState(tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				'Circuit breaker open for R09-F69',
			);
		}

		const normalizedKey = idempotencyKey.trim() || `f69_${randomUUID()}`;
		const flightKey = `${tenantId}:R09-F69:${normalizedKey}`;
		if (this.inFlight.has(flightKey)) {
			const record = await this.inFlight.get(flightKey)!;
			return {record, replayed: true};
		}

		const existing = this.store.f69FrameReviewRepo.findByIdempotencyKey(
			tenantId,
			normalizedKey,
		);
		if (existing) {
			return {record: existing, replayed: true};
		}

		const parsed = CreateFrameReviewPortalInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid frame review portal request payload',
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
				const payload = evaluateAndSignFrameReviewPortal(
					tenantId,
					parsed.data,
					this.signingSecret,
				);
				const id = `r09_f69_${randomUUID()}`;
				const status = payload.syncSlaMet
					? 'SYNC_SLA_MET'
					: 'SYNC_SLA_DEGRADED';
				const record = this.store.f69FrameReviewRepo.insert({
					id,
					tenantId,
					idempotencyKey: normalizedKey,
					status,
					payload,
				});

				this.store.recordUsage({
					tenantId,
					featureId: 'R09-F69',
					actorId: ctx.actorId,
					entityId: id,
					units: 1,
					unitType: 'frame_review_sessions',
					idempotencyKey: normalizedKey,
				});
				this.store.appendAuditEvent({
					eventType: 'com.remotion.r09.f69.frame_review.created',
					source: '/collab/frame-review',
					tenantId,
					actorId: ctx.actorId,
					entityId: id,
					data: {
						compositionId: payload.compositionId,
						pinnedCommitSha: payload.pinnedCommitSha,
						mergedCommentCount: payload.mergedCommentCount,
						mergedPropOverrideCount: payload.mergedPropOverrideCount,
						syncSlaMet: payload.syncSlaMet,
					},
				});
				this.store.enqueueOutbox({
					tenantId,
					eventType: 'com.remotion.r09.f69.frame_review.created',
					entityId: id,
					payload: {
						id,
						compositionId: payload.compositionId,
						pinnedCommitSha: payload.pinnedCommitSha,
						reviewStateDigestSha256: payload.reviewStateDigestSha256,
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
		ctx: FrameReviewPortalRequestContext,
		limit = 50,
	): EntityRecord<FrameReviewPortalPayload>[] {
		return this.store.f69FrameReviewRepo.listActive(ctx.tenantId, limit);
	}

	getById(
		ctx: FrameReviewPortalRequestContext,
		id: string,
	): EntityRecord<FrameReviewPortalPayload> {
		const raw = this.store.f69FrameReviewRepo.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Frame review portal ${id} not found`,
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
				`Frame review portal ${id} was soft-deleted`,
			);
		}
		return raw;
	}

	update(
		ctx: FrameReviewPortalRequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<FrameReviewPortalPayload> {
		const parsed = UpdateFrameReviewPortalInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid frame review portal update payload',
				{
					issues: parsed.error.issues.map((i) => ({
						path: i.path.map(String).join('.'),
						message: i.message,
					})),
				},
			);
		}

		const current = this.getById(ctx, id);
		const targetCommitSha =
			parsed.data.targetCommitSha ?? current.payload.pinnedCommitSha;
		assertCommitShaPinMatch(current.payload.pinnedCommitSha, targetCommitSha);

		const guestLinkExpiresAtMs =
			parsed.data.guestLinkExpiresAtMs ?? current.payload.guestLinkExpiresAtMs;
		if (parsed.data.r22GuestLinkTokenHex !== undefined) {
			verifyR22GuestLinkAuthorization({
				tenantId: ctx.tenantId,
				compositionId: current.payload.compositionId,
				pinnedCommitSha: current.payload.pinnedCommitSha,
				r22GuestLinkTokenHex: parsed.data.r22GuestLinkTokenHex,
				guestLinkExpiresAtMs,
				signingSecret: this.signingSecret,
			});
		}

		const nextPayload = buildSignedReviewPortalPayload({
			tenantId: ctx.tenantId,
			reviewTitle: parsed.data.reviewTitle ?? current.payload.reviewTitle,
			compositionId: current.payload.compositionId,
			pinnedCommitSha: current.payload.pinnedCommitSha,
			targetCommitSha,
			guestLinkVerified: current.payload.guestLinkVerified,
			guestLinkExpiresAtMs,
			syncLatencyMs: parsed.data.syncLatencyMs ?? current.payload.syncLatencyMs,
			comments: parsed.data.comments
				? [...current.payload.comments, ...parsed.data.comments]
				: current.payload.comments,
			propOverrides: parsed.data.propOverrides
				? [...current.payload.propOverrides, ...parsed.data.propOverrides]
				: current.payload.propOverrides,
			signingSecret: this.signingSecret,
		});

		const updated = this.store.f69FrameReviewRepo.updateWithVersion({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextPayload.syncSlaMet ? 'SYNC_SLA_MET' : 'SYNC_SLA_DEGRADED',
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: 'com.remotion.r09.f69.frame_review.updated',
			source: '/collab/frame-review',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: id,
			data: {
				version: updated.version,
				mergedCommentCount: nextPayload.mergedCommentCount,
				mergedPropOverrideCount: nextPayload.mergedPropOverrideCount,
				syncSlaMet: nextPayload.syncSlaMet,
			},
		});
		return updated;
	}

	softDelete(
		ctx: FrameReviewPortalRequestContext,
		id: string,
	): EntityRecord<FrameReviewPortalPayload> {
		const deleted = this.store.f69FrameReviewRepo.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: 'com.remotion.r09.f69.frame_review.deleted',
			source: '/collab/frame-review',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: id,
			data: {deletedAt: deleted.deletedAt},
		});
		return deleted;
	}
}
