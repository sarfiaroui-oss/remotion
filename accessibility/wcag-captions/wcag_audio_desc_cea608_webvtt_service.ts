import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	TenantCircuitBreaker,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import type {R09Batch14Database} from '../../core/database/r09_batch14_store';
import {compileWcagCaptionsAndAudioDesc} from './wcag_audio_desc_cea608_webvtt_adapter';
import {
	CreateWcagCaptionsInputSchema,
	UpdateWcagCaptionsInputSchema,
	type WcagCaptionsPayload,
} from './wcag_audio_desc_cea608_webvtt_schema';

export type WcagCaptionsRequestContext = {
	tenantId: string;
	actorId: string;
	correlationId: string;
};

export class WcagCaptionsAdService {
	private readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
	private readonly inFlight = new Map<
		string,
		Promise<EntityRecord<WcagCaptionsPayload>>
	>();

	constructor(
		private readonly store: R09Batch14Database,
		private readonly signingSecret: string,
	) {}

	async create(
		ctx: WcagCaptionsRequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): Promise<{
		record: EntityRecord<WcagCaptionsPayload>;
		replayed: boolean;
	}> {
		const tenantId = ctx.tenantId;
		const rate = this.store.consumeRateLimit(tenantId, 'r09-f68', 40, 2);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F68',
			);
		}
		if (this.circuitBreaker.getState(tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				'Circuit breaker open for R09-F68',
			);
		}

		const normalizedKey = idempotencyKey.trim() || `f68_${randomUUID()}`;
		const flightKey = `${tenantId}:R09-F68:${normalizedKey}`;
		if (this.inFlight.has(flightKey)) {
			const record = await this.inFlight.get(flightKey)!;
			return {record, replayed: true};
		}

		const existing = this.store.f68WcagCaptionsRepo.findByIdempotencyKey(
			tenantId,
			normalizedKey,
		);
		if (existing) {
			return {record: existing, replayed: true};
		}

		const parsed = CreateWcagCaptionsInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid WCAG captions request payload',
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
				const payload = compileWcagCaptionsAndAudioDesc(
					tenantId,
					parsed.data,
					this.signingSecret,
				);
				const id = `r09_f68_${randomUUID()}`;
				const status = payload.timingClashAutoDucked
					? 'AUTO_DUCKED_COMPLIANT'
					: 'COMPLIANT';
				const record = this.store.f68WcagCaptionsRepo.insert({
					id,
					tenantId,
					idempotencyKey: normalizedKey,
					status,
					payload,
				});

				this.store.recordUsage({
					tenantId,
					featureId: 'R09-F68',
					actorId: ctx.actorId,
					entityId: id,
					units: 1,
					unitType: 'wcag_caption_bundles',
					idempotencyKey: normalizedKey,
				});
				this.store.appendAuditEvent({
					eventType: 'com.remotion.r09.f68.wcag_captions.created',
					source: '/accessibility/wcag-captions',
					tenantId,
					actorId: ctx.actorId,
					entityId: id,
					data: {
						wcagLevel: payload.wcagLevel,
						wcagCompliant: payload.wcagCompliant,
						timingClashesDetected: payload.timingClashesDetected,
						timingClashAutoDucked: payload.timingClashAutoDucked,
					},
				});
				this.store.enqueueOutbox({
					tenantId,
					eventType: 'com.remotion.r09.f68.wcag_captions.created',
					entityId: id,
					payload: {
						id,
						compositionId: payload.compositionId,
						bundleSha256Hex: payload.bundleSha256Hex,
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
		ctx: WcagCaptionsRequestContext,
		limit = 50,
	): EntityRecord<WcagCaptionsPayload>[] {
		return this.store.f68WcagCaptionsRepo.listActive(ctx.tenantId, limit);
	}

	getById(
		ctx: WcagCaptionsRequestContext,
		id: string,
	): EntityRecord<WcagCaptionsPayload> {
		const raw = this.store.f68WcagCaptionsRepo.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`WCAG captions bundle ${id} not found`,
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
				`WCAG captions bundle ${id} was soft-deleted`,
			);
		}
		return raw;
	}

	update(
		ctx: WcagCaptionsRequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<WcagCaptionsPayload> {
		const parsed = UpdateWcagCaptionsInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid WCAG captions update payload',
				{
					issues: parsed.error.issues.map((i) => ({
						path: i.path.map(String).join('.'),
						message: i.message,
					})),
				},
			);
		}

		const current = this.getById(ctx, id);
		const nextPayload = compileWcagCaptionsAndAudioDesc(
			ctx.tenantId,
			{
				title: parsed.data.title ?? current.payload.title,
				compositionId: current.payload.compositionId,
				languageCode: parsed.data.languageCode ?? current.payload.languageCode,
				wcagLevel: parsed.data.wcagLevel ?? current.payload.wcagLevel,
				captions: parsed.data.captions ?? current.payload.captions,
				audioDescriptions:
					parsed.data.audioDescriptions ?? current.payload.audioDescriptions,
				enableAutoDuckingVoGap:
					parsed.data.enableAutoDuckingVoGap ??
					current.payload.enableAutoDuckingVoGap,
			},
			this.signingSecret,
		);

		const updated = this.store.f68WcagCaptionsRepo.updateWithVersion({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextPayload.timingClashAutoDucked
				? 'AUTO_DUCKED_COMPLIANT'
				: 'COMPLIANT',
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: 'com.remotion.r09.f68.wcag_captions.updated',
			source: '/accessibility/wcag-captions',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: id,
			data: {version: updated.version},
		});
		return updated;
	}

	softDelete(
		ctx: WcagCaptionsRequestContext,
		id: string,
	): EntityRecord<WcagCaptionsPayload> {
		const deleted = this.store.f68WcagCaptionsRepo.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: 'com.remotion.r09.f68.wcag_captions.deleted',
			source: '/accessibility/wcag-captions',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: id,
			data: {deletedAt: deleted.deletedAt},
		});
		return deleted;
	}
}
