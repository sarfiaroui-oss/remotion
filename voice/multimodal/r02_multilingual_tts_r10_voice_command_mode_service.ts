import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import {R09Batch6Database} from '../../core/database/r09_batch6_store';
import {VoiceSessionRepositoryAdapter} from './r02_multilingual_tts_r10_voice_command_mode_adapter';
import {
	CreateVoiceSessionInputSchema,
	R09F29_EVENT_TYPE,
	R09F29_FEATURE_ID,
	R09F29_TTFA_SLA_MS,
	UpdateVoiceSessionInputSchema,
	type VoiceSessionPayload,
} from './r02_multilingual_tts_r10_voice_command_mode_schema';

export type VoiceSessionContext = {
	tenantId: string;
	actorId: string;
};

const R09F29_AUDIT_SOURCE = '/remotion/voice/multimodal/r09-f29';

export class MultilingualVoiceSessionService {
	private readonly store: R09Batch6Database;
	private readonly adapter: VoiceSessionRepositoryAdapter;
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(store: R09Batch6Database) {
		this.store = store;
		this.adapter = new VoiceSessionRepositoryAdapter(store);
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private enforceRateLimit(tenantId: string): void {
		const rateLimit = this.store.consumeRateLimit(tenantId, R09F29_FEATURE_ID);
		if (!rateLimit.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMIT_EXCEEDED',
				`Rate limit exceeded for feature ${R09F29_FEATURE_ID}`,
				{retryAfterMs: rateLimit.retryAfterMs},
			);
		}
	}

	create(
		ctx: VoiceSessionContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<VoiceSessionPayload>; replayed: boolean} {
		const normalizedKey = idempotencyKey.trim();
		if (normalizedKey.length === 0) {
			throw new DomainHttpError(
				400,
				'INVALID_IDEMPOTENCY_KEY',
				'Idempotency-Key header must be a non-empty string',
			);
		}

		this.enforceRateLimit(ctx.tenantId);

		const existing = this.adapter.findByIdempotencyKey(
			ctx.tenantId,
			normalizedKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted voice session',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateVoiceSessionInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid voice session creation payload',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;

		const totalFrames = input.vadFrameEnergies.length;
		const speechFrames = input.vadFrameEnergies.filter(
			(energy) => energy >= input.vadThreshold,
		).length;
		const speechRatio = Number((speechFrames / totalFrames).toFixed(4));
		const ttfaSlaMet = input.estimatedTtfaMs < R09F29_TTFA_SLA_MS;

		const audioManifestSha256 = canonicalSha256({
			locale: input.locale,
			voiceId: input.voiceId,
			codec: input.codec,
			scriptText: input.scriptText,
		});

		const priorCircuitState = this.circuitBreaker.getState(ctx.tenantId);
		let degraded = false;
		let fallbackMode: 'local_web_speech_synthesis' | null = null;

		if (priorCircuitState === 'OPEN' || input.simulateTtsOutage === true) {
			if (input.simulateTtsOutage === true) {
				this.circuitBreaker.recordFailure(ctx.tenantId);
			}
			degraded = true;
			fallbackMode = 'local_web_speech_synthesis';
		} else {
			this.circuitBreaker.recordSuccess(ctx.tenantId);
		}
		const circuitState = this.circuitBreaker.getState(ctx.tenantId);

		const payload: VoiceSessionPayload = {
			locale: input.locale,
			voiceId: input.voiceId,
			codec: input.codec,
			scriptText: input.scriptText,
			scriptLength: input.scriptText.length,
			vadFrameEnergies: input.vadFrameEnergies,
			vadThreshold: input.vadThreshold,
			speechFrames,
			totalFrames,
			speechRatio,
			estimatedTtfaMs: input.estimatedTtfaMs,
			ttfaSlaMet,
			audioManifestSha256,
			degraded,
			fallbackMode,
			circuitState,
		};

		const id = `vs_${randomUUID()}`;
		const record = this.adapter.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey: normalizedKey,
			status: 'STREAMING',
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: R09F29_FEATURE_ID,
			entityId: record.id,
			actorId: ctx.actorId,
			units: input.scriptText.length,
			unitType: 'tts_characters',
			idempotencyKey: normalizedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F29_EVENT_TYPE,
			source: R09F29_AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'CREATED',
				status: record.status,
				locale: input.locale,
				voiceId: input.voiceId,
				codec: input.codec,
				speechFrames,
				totalFrames,
				speechRatio,
				estimatedTtfaMs: input.estimatedTtfaMs,
				ttfaSlaMet,
				audioManifestSha256,
				degraded,
				fallbackMode,
				circuitState,
			},
		});

		return {record, replayed: false};
	}

	getById(
		ctx: VoiceSessionContext,
		id: string,
	): EntityRecord<VoiceSessionPayload> {
		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Voice session ${id} not found`,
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
				`Voice session ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	list(
		ctx: VoiceSessionContext,
		limit = 50,
	): EntityRecord<VoiceSessionPayload>[] {
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: VoiceSessionContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<VoiceSessionPayload> {
		this.enforceRateLimit(ctx.tenantId);

		const parsed = UpdateVoiceSessionInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid voice session update payload',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;

		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Voice session ${id} not found`,
			);
		}
		if (raw.tenantId !== ctx.tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant mutation is forbidden',
			);
		}
		if (raw.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				'Soft-deleted voice sessions cannot be modified',
			);
		}

		const nextStatus = input.status ?? raw.status;
		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: input.expectedVersion,
			status: nextStatus,
			payload: raw.payload,
		});

		this.store.appendAuditEvent({
			eventType: R09F29_EVENT_TYPE,
			source: R09F29_AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				previousStatus: raw.status,
				status: updated.status,
				version: updated.version,
			},
		});

		return updated;
	}

	remove(
		ctx: VoiceSessionContext,
		id: string,
	): EntityRecord<VoiceSessionPayload> {
		this.enforceRateLimit(ctx.tenantId);

		const deleted = this.adapter.softDelete(ctx.tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F29_EVENT_TYPE,
			source: R09F29_AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {
				action: 'DELETED',
				status: deleted.status,
				version: deleted.version,
				deletedAt: deleted.deletedAt,
			},
		});

		return deleted;
	}
}
