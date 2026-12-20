import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import {
	type R09Batch10Database,
	R09Batch10EntityRepository,
} from '../../core/database/r09_batch10_store';
import {buildKineticCaptionTrack} from './r02_word_synced_kinetic_captions_adapter';
import {
	CreateKineticCaptionTrackSchema,
	type KineticCaptionTrackPayload,
	UpdateKineticCaptionTrackSchema,
} from './r02_word_synced_kinetic_captions_schema';

const EVENT_TYPE = 'com.atelier.r09.r02_word_synced_kinetic_captions.v1';
const AUDIT_SOURCE = '/api/v2/remotion/r02-word-synced-kinetic-captions';

export class KineticCaptionsService {
	private readonly store: R09Batch10Database;
	private readonly repo: R09Batch10EntityRepository<KineticCaptionTrackPayload>;
	private readonly signingSecret: string;

	constructor(store: R09Batch10Database, signingSecret: string) {
		this.store = store;
		this.repo = new R09Batch10EntityRepository<KineticCaptionTrackPayload>(
			store,
			'remotion_kinetic_caption_tracks_f46',
		);
		this.signingSecret = signingSecret;
	}

	private enforceRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, 'f46');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F46 kinetic caption operations',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	create(
		tenantId: string,
		actorId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<KineticCaptionTrackPayload>; replayed: boolean} {
		this.enforceRateLimit(tenantId);

		const existing = this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted caption track',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateKineticCaptionTrackSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues.map((i) => i.message).join('; '),
			);
		}

		const {status, payload} = buildKineticCaptionTrack(
			tenantId,
			parsed.data,
			this.signingSecret,
		);
		const record = this.repo.insert({
			id: `f46_${randomUUID()}`,
			tenantId,
			idempotencyKey,
			status,
			payload,
		});

		this.store.recordUsage({
			tenantId,
			featureId: 'R09-F46',
			entityId: record.id,
			actorId,
			units: payload.words.length,
			unitType: 'kinetic_caption_words',
			idempotencyKey,
		});
		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: record.id,
			data: {
				action: 'CREATED',
				compositionId: payload.compositionId,
				wordCount: payload.words.length,
				syncSlaMet: payload.syncSlaMet,
			},
		});
		return {record, replayed: false};
	}

	list(
		tenantId: string,
		limit = 50,
	): EntityRecord<KineticCaptionTrackPayload>[] {
		this.enforceRateLimit(tenantId);
		return this.repo.listActive(tenantId, limit);
	}

	get(tenantId: string, id: string): EntityRecord<KineticCaptionTrackPayload> {
		this.enforceRateLimit(tenantId);
		const raw = this.repo.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Caption track ${id} not found`,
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
				`Caption track ${id} has been deleted`,
			);
		}
		return raw;
	}

	update(
		tenantId: string,
		actorId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<KineticCaptionTrackPayload> {
		this.enforceRateLimit(tenantId);
		const parsed = UpdateKineticCaptionTrackSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues.map((i) => i.message).join('; '),
			);
		}
		const current = this.get(tenantId, id);
		if (!current.payload.voiceConsentVerified) {
			throw new DomainHttpError(
				403,
				'VOICE_CONSENT_REQUIRED',
				'R02 voice consent verification is required before updating kinetic captions',
			);
		}
		const merged = CreateKineticCaptionTrackSchema.parse({
			compositionId: current.payload.compositionId,
			locale: current.payload.locale,
			voiceConsentVerified: current.payload.voiceConsentVerified,
			words: parsed.data.words ?? current.payload.words,
			maxCharsPerLine:
				parsed.data.maxCharsPerLine ?? current.payload.maxCharsPerLine,
			syncDriftMs: parsed.data.syncDriftMs ?? current.payload.syncDriftMs,
			springStiffness:
				parsed.data.springStiffness ?? current.payload.springStiffness,
		});

		const built = buildKineticCaptionTrack(
			tenantId,
			merged,
			this.signingSecret,
		);
		const nextStatus = parsed.data.status ?? built.status;
		const updated = this.repo.updateWithOptimisticLock({
			id,
			tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextStatus,
			payload: built.payload,
		});

		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				version: updated.version,
				status: updated.status,
			},
		});
		return updated;
	}

	remove(
		tenantId: string,
		actorId: string,
		id: string,
	): EntityRecord<KineticCaptionTrackPayload> {
		this.enforceRateLimit(tenantId);
		const deleted = this.repo.softDelete(tenantId, id);
		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: deleted.id,
			data: {action: 'SOFT_DELETED', version: deleted.version},
		});
		return deleted;
	}
}
