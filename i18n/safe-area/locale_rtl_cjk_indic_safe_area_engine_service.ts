import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	type EntityRecord,
	hmacSha256Sign,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch12Database} from '../../core/database/r09_batch12_store';
import {computeSafeAreaLayouts} from './locale_rtl_cjk_indic_safe_area_engine_adapter';
import {
	CreateLocaleSafeAreaInputSchema,
	type LocaleSafeAreaPayload,
	UpdateLocaleSafeAreaInputSchema,
} from './locale_rtl_cjk_indic_safe_area_engine_schema';

const FEATURE_ID = 'R09-F57' as const;
const EVENT_TYPE = 'com.atelier.r09.r09_f57_locale_safe_area_engine.v1';
const AUDIT_SOURCE = '/api/v2/remotion/r09-f57-locale-safe-area-engine';

export type LocaleSafeAreaContext = {
	tenantId: string;
	actorId: string;
};

export class LocaleSafeAreaEngineService {
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(
		private readonly store: R09Batch12Database,
		private readonly signingSecret: string,
	) {
		if (signingSecret.length < 32) {
			throw new DomainHttpError(
				500,
				'INVALID_SIGNING_SECRET',
				'Signing secret must be at least 32 characters',
			);
		}
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private enforceGuards(tenantId: string): void {
		if (this.circuitBreaker.getState(tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_BREAKER_OPEN',
				'Circuit breaker is open for R09-F57 locale safe-area engine operations',
			);
		}
		const rate = this.store.consumeRateLimit(tenantId, FEATURE_ID);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F57 locale safe-area engine operations',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	private getActiveOrThrow(
		tenantId: string,
		id: string,
	): EntityRecord<LocaleSafeAreaPayload> {
		const raw = this.store.f57Repo.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Locale safe-area manifest ${id} not found`,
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
				`Locale safe-area manifest ${id} has been deleted`,
			);
		}
		return raw;
	}

	list(
		ctx: LocaleSafeAreaContext,
		limit = 50,
	): EntityRecord<LocaleSafeAreaPayload>[] {
		this.enforceGuards(ctx.tenantId);
		return this.store.f57Repo.listActive(ctx.tenantId, limit);
	}

	get(
		ctx: LocaleSafeAreaContext,
		id: string,
	): EntityRecord<LocaleSafeAreaPayload> {
		this.enforceGuards(ctx.tenantId);
		return this.getActiveOrThrow(ctx.tenantId, id);
	}

	create(
		ctx: LocaleSafeAreaContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<LocaleSafeAreaPayload>; replayed: boolean} {
		this.enforceGuards(ctx.tenantId);

		const existing = this.store.f57Repo.findByIdempotencyKey(
			ctx.tenantId,
			idempotencyKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted locale safe-area manifest',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateLocaleSafeAreaInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues.map((i) => i.message).join('; '),
			);
		}

		let payload: LocaleSafeAreaPayload;
		try {
			const computed = computeSafeAreaLayouts(parsed.data);
			const manifestSignature = hmacSha256Sign(
				computed.safeAreaManifestHash,
				this.signingSecret,
			);
			payload = {
				...computed,
				manifestSignature,
			};
			this.circuitBreaker.recordSuccess(ctx.tenantId);
		} catch (err) {
			if (
				err instanceof DomainHttpError &&
				err.status >= 400 &&
				err.status < 500
			) {
				throw err;
			}
			this.circuitBreaker.recordFailure(ctx.tenantId);
			throw err;
		}

		const record = this.store.f57Repo.insert({
			id: `f57_${randomUUID()}`,
			tenantId: ctx.tenantId,
			idempotencyKey,
			status: 'VERIFIED',
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: FEATURE_ID,
			entityId: record.id,
			actorId: ctx.actorId,
			units: payload.localeResults.length,
			unitType: 'locale_safe_area_solves',
			idempotencyKey,
		});
		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'CREATED',
				compositionId: payload.compositionId,
				localeCount: payload.localeResults.length,
				overflowCount: payload.overflowCount,
				rareGlyphBundleCount: payload.rareGlyphBundleCount,
				dataResidencyRegion: payload.dataResidencyRegion,
				safeAreaManifestHash: payload.safeAreaManifestHash,
			},
		});

		return {record, replayed: false};
	}

	update(
		ctx: LocaleSafeAreaContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<LocaleSafeAreaPayload> {
		this.enforceGuards(ctx.tenantId);

		const parsed = UpdateLocaleSafeAreaInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues.map((i) => i.message).join('; '),
			);
		}

		const current = this.getActiveOrThrow(ctx.tenantId, id);
		if (current.version !== parsed.data.expectedVersion) {
			throw new DomainHttpError(
				409,
				'VERSION_CONFLICT',
				`Expected version ${parsed.data.expectedVersion} but found ${current.version}`,
			);
		}

		const mergedResult = CreateLocaleSafeAreaInputSchema.safeParse({
			compositionId: current.payload.compositionId,
			title: parsed.data.title ?? current.payload.title,
			locales: parsed.data.locales ?? current.payload.locales,
			sampleText: parsed.data.sampleText ?? current.payload.sampleText,
			containerWidthPx: current.payload.containerWidthPx,
			containerHeightPx: current.payload.containerHeightPx,
			baseFontSizePx:
				parsed.data.baseFontSizePx ?? current.payload.baseFontSizePx,
			minFontSizePx: current.payload.minFontSizePx,
			dataResidencyRegion:
				parsed.data.dataResidencyRegion ?? current.payload.dataResidencyRegion,
			allowRareGlyphFallback: current.payload.allowRareGlyphFallback,
			externalTranslationRegion:
				parsed.data.externalTranslationRegion ??
				current.payload.externalTranslationRegion,
		});
		if (!mergedResult.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				mergedResult.error.issues.map((i) => i.message).join('; '),
			);
		}

		let payload: LocaleSafeAreaPayload;
		try {
			const computed = computeSafeAreaLayouts(mergedResult.data);
			const manifestSignature = hmacSha256Sign(
				computed.safeAreaManifestHash,
				this.signingSecret,
			);
			payload = {
				...computed,
				manifestSignature,
			};
			this.circuitBreaker.recordSuccess(ctx.tenantId);
		} catch (err) {
			if (
				err instanceof DomainHttpError &&
				err.status >= 400 &&
				err.status < 500
			) {
				throw err;
			}
			this.circuitBreaker.recordFailure(ctx.tenantId);
			throw err;
		}

		const updated = this.store.f57Repo.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: current.status,
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: FEATURE_ID,
			entityId: updated.id,
			actorId: ctx.actorId,
			units: payload.localeResults.length,
			unitType: 'locale_safe_area_solves',
			idempotencyKey: `${updated.idempotencyKey}:v${updated.version}`,
		});
		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				version: updated.version,
				compositionId: payload.compositionId,
				localeCount: payload.localeResults.length,
				overflowCount: payload.overflowCount,
				rareGlyphBundleCount: payload.rareGlyphBundleCount,
				dataResidencyRegion: payload.dataResidencyRegion,
				safeAreaManifestHash: payload.safeAreaManifestHash,
			},
		});

		return updated;
	}

	remove(
		ctx: LocaleSafeAreaContext,
		id: string,
	): EntityRecord<LocaleSafeAreaPayload> {
		this.enforceGuards(ctx.tenantId);
		this.getActiveOrThrow(ctx.tenantId, id);
		const deleted = this.store.f57Repo.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {
				action: 'SOFT_DELETED',
				version: deleted.version,
			},
		});
		return deleted;
	}
}
