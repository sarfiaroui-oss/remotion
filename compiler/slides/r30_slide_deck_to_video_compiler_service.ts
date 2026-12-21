import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	hmacSha256Sign,
	stableSerialize,
} from '../../core/database/r09_batch1_store';
import {R09Batch10Database} from '../../core/database/r09_batch10_store';
import {SlideDeckToVideoCompilerRepositoryAdapter} from './r30_slide_deck_to_video_compiler_adapter';
import {
	CreateSlideDeckCompileSchema,
	R09F48_EVENT_TYPE,
	R09F48_FEATURE_ID,
	type SlideDeckCompilePayload,
	type SlideDeckCompileStatus,
	type SlideDeckLayoutMode,
	type SlideItem,
	UpdateSlideDeckCompileSchema,
} from './r30_slide_deck_to_video_compiler_schema';

const AUDIT_SOURCE = '/remotion/r09/compiler/slides';
const COMPILE_SLA_MS_THRESHOLD = 45_000;

export class SlideDeckToVideoCompilerService {
	private readonly store: R09Batch10Database;
	private readonly adapter: SlideDeckToVideoCompilerRepositoryAdapter;
	private readonly signingSecret: string;

	constructor(store: R09Batch10Database, signingSecret: string) {
		if (signingSecret.length < 32) {
			throw new DomainHttpError(
				500,
				'INVALID_SIGNING_SECRET',
				'Signing secret must be at least 32 characters',
			);
		}
		this.store = store;
		this.adapter = new SlideDeckToVideoCompilerRepositoryAdapter(store);
		this.signingSecret = signingSecret;
	}

	private enforceRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, 'f48');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMIT_EXCEEDED',
				'Rate limit exceeded for R09-F48 slide-deck-to-video compiler operations',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	private assertDeckAcl(deckAclGranted: boolean): void {
		if (!deckAclGranted) {
			throw new DomainHttpError(
				403,
				'DECK_ACL_DENIED',
				'R22 deck ACL permission is required to compile slide deck to video',
			);
		}
	}

	private computeCompilation(input: {
		tenantId: string;
		deckId: string;
		slides: SlideItem[];
		voiceoverLocale: string;
		compileElapsedMs: number;
	}): {
		slideCount: number;
		complexSlides: number;
		totalDurationSec: number;
		compileSlaMet: boolean;
		layoutMode: SlideDeckLayoutMode;
		derivedStatus: Exclude<SlideDeckCompileStatus, 'ARCHIVED'>;
		tsxBundleSha256: string;
		compilationSignature: string;
	} {
		const slideCount = input.slides.length;
		const complexSlides = input.slides.filter((s) => s.complexLayout).length;
		const totalDurationSec = Number(
			input.slides.reduce((acc, s) => acc + s.durationSec, 0).toFixed(3),
		);
		const compileSlaMet = input.compileElapsedMs < COMPILE_SLA_MS_THRESHOLD;
		const layoutMode: SlideDeckLayoutMode =
			complexSlides > 0 ? 'SAFE_BOX_AUTO_FIT' : 'NATIVE_AST_TSX';
		const derivedStatus: Exclude<SlideDeckCompileStatus, 'ARCHIVED'> =
			complexSlides > 0 ? 'SAFE_BOX_FALLBACK' : 'COMPILED';

		const tsxBundleSha256 = canonicalSha256({
			tenantId: input.tenantId,
			deckId: input.deckId,
			slides: input.slides,
			voiceoverLocale: input.voiceoverLocale,
			layoutMode,
		});
		const compilationSignature = hmacSha256Sign(
			stableSerialize({
				tenantId: input.tenantId,
				deckId: input.deckId,
				slideCount,
				complexSlides,
				totalDurationSec,
				voiceoverLocale: input.voiceoverLocale,
				compileElapsedMs: input.compileElapsedMs,
				compileSlaMet,
				layoutMode,
				tsxBundleSha256,
			}),
			this.signingSecret,
		);

		return {
			slideCount,
			complexSlides,
			totalDurationSec,
			compileSlaMet,
			layoutMode,
			derivedStatus,
			tsxBundleSha256,
			compilationSignature,
		};
	}

	private getAuthorizedActiveRecord(
		tenantId: string,
		id: string,
	): EntityRecord<SlideDeckCompilePayload> {
		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Slide deck compilation ${id} not found`,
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
				`Slide deck compilation ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	create(
		tenantId: string,
		actorId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<SlideDeckCompilePayload>; replayed: boolean} {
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
					'Cannot replay idempotency key for a soft-deleted slide deck compilation',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateSlideDeckCompileSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid slide deck compilation creation input',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;

		this.assertDeckAcl(input.deckAclGranted);

		const {
			slideCount,
			complexSlides,
			totalDurationSec,
			compileSlaMet,
			layoutMode,
			derivedStatus,
			tsxBundleSha256,
			compilationSignature,
		} = this.computeCompilation({
			tenantId,
			deckId: input.deckId,
			slides: input.slides,
			voiceoverLocale: input.voiceoverLocale,
			compileElapsedMs: input.compileElapsedMs,
		});

		const id = `sdc_${randomUUID()}`;
		const payload: SlideDeckCompilePayload = {
			deckId: input.deckId,
			deckAclGranted: input.deckAclGranted,
			slides: input.slides,
			slideCount,
			complexSlides,
			totalDurationSec,
			voiceoverLocale: input.voiceoverLocale,
			compileElapsedMs: input.compileElapsedMs,
			compileSlaMet,
			layoutMode,
			tsxBundleSha256,
			compilationSignature,
		};

		const record = this.adapter.insert({
			id,
			tenantId,
			idempotencyKey: trimmedKey,
			status: derivedStatus,
			payload,
		});

		this.store.recordUsage({
			tenantId,
			featureId: R09F48_FEATURE_ID,
			entityId: record.id,
			actorId,
			units: 1,
			unitType: 'slide_deck_compilations_created',
			idempotencyKey: trimmedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F48_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: record.id,
			data: {
				action: 'CREATED',
				deckId: payload.deckId,
				slideCount: payload.slideCount,
				complexSlides: payload.complexSlides,
				totalDurationSec: payload.totalDurationSec,
				voiceoverLocale: payload.voiceoverLocale,
				compileElapsedMs: payload.compileElapsedMs,
				compileSlaMet: payload.compileSlaMet,
				layoutMode: payload.layoutMode,
				tsxBundleSha256: payload.tsxBundleSha256,
				status: record.status,
			},
		});

		return {record, replayed: false};
	}

	list(tenantId: string, limit = 50): EntityRecord<SlideDeckCompilePayload>[] {
		this.enforceRateLimit(tenantId);
		return this.adapter.listActive(tenantId, limit);
	}

	get(tenantId: string, id: string): EntityRecord<SlideDeckCompilePayload> {
		this.enforceRateLimit(tenantId);
		return this.getAuthorizedActiveRecord(tenantId, id);
	}

	update(
		tenantId: string,
		actorId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<SlideDeckCompilePayload> {
		this.enforceRateLimit(tenantId);
		const parsed = UpdateSlideDeckCompileSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid slide deck compilation update input',
				{issues: parsed.error.issues},
			);
		}
		const current = this.getAuthorizedActiveRecord(tenantId, id);

		this.assertDeckAcl(current.payload.deckAclGranted);

		const nextSlides = parsed.data.slides ?? current.payload.slides;
		const nextVoiceoverLocale =
			parsed.data.voiceoverLocale ?? current.payload.voiceoverLocale;
		const nextCompileElapsedMs =
			parsed.data.compileElapsedMs ?? current.payload.compileElapsedMs;

		const {
			slideCount,
			complexSlides,
			totalDurationSec,
			compileSlaMet,
			layoutMode,
			derivedStatus,
			tsxBundleSha256,
			compilationSignature,
		} = this.computeCompilation({
			tenantId,
			deckId: current.payload.deckId,
			slides: nextSlides,
			voiceoverLocale: nextVoiceoverLocale,
			compileElapsedMs: nextCompileElapsedMs,
		});

		const nextStatus: SlideDeckCompileStatus =
			parsed.data.status === 'ARCHIVED'
				? 'ARCHIVED'
				: (parsed.data.status ?? derivedStatus);

		const nextPayload: SlideDeckCompilePayload = {
			...current.payload,
			slides: nextSlides,
			slideCount,
			complexSlides,
			totalDurationSec,
			voiceoverLocale: nextVoiceoverLocale,
			compileElapsedMs: nextCompileElapsedMs,
			compileSlaMet,
			layoutMode,
			tsxBundleSha256,
			compilationSignature,
		};

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextStatus,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F48_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				deckId: updated.payload.deckId,
				slideCount: updated.payload.slideCount,
				complexSlides: updated.payload.complexSlides,
				totalDurationSec: updated.payload.totalDurationSec,
				voiceoverLocale: updated.payload.voiceoverLocale,
				compileElapsedMs: updated.payload.compileElapsedMs,
				compileSlaMet: updated.payload.compileSlaMet,
				layoutMode: updated.payload.layoutMode,
				tsxBundleSha256: updated.payload.tsxBundleSha256,
				status: updated.status,
				version: updated.version,
			},
		});

		return updated;
	}

	remove(
		tenantId: string,
		actorId: string,
		id: string,
	): EntityRecord<SlideDeckCompilePayload> {
		this.enforceRateLimit(tenantId);
		const deleted = this.adapter.softDelete(tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F48_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: deleted.id,
			data: {
				action: 'DELETED',
				deckId: deleted.payload.deckId,
				version: deleted.version,
			},
		});

		return deleted;
	}
}
