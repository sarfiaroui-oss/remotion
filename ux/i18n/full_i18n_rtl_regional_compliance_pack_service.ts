import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import {type R09Batch7Database} from '../../core/database/r09_batch7_store';
import {I18nCompliancePackAdapter} from './full_i18n_rtl_regional_compliance_pack_adapter';
import {
	CreateI18nBundleInputSchema,
	I18N_BUNDLE_GZIP_SLA_BYTES,
	type I18nBundlePayload,
	R09F33_EVENT_TYPE,
	R09F33_FEATURE_ID,
	RTL_BASE_LANGUAGES,
	UpdateI18nBundleInputSchema,
} from './full_i18n_rtl_regional_compliance_pack_schema';

const RTL_LANGUAGE_SET = new Set<string>(RTL_BASE_LANGUAGES);
const AUDIT_SOURCE = 'urn:atelier:remotion:r09-f33:i18n-compliance-pack';

export type I18nServiceContext = {
	tenantId: string;
	actorId: string;
};

export type CreateI18nBundleResult = {
	record: EntityRecord<I18nBundlePayload>;
	replayed: boolean;
};

export class I18nCompliancePackService {
	private readonly store: R09Batch7Database;
	private readonly adapter: I18nCompliancePackAdapter;
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(store: R09Batch7Database) {
		this.store = store;
		this.adapter = new I18nCompliancePackAdapter(store);
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private assertRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, R09F33_FEATURE_ID);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				`Rate limit exceeded for ${R09F33_FEATURE_ID}`,
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	create(
		ctx: I18nServiceContext,
		rawInput: unknown,
		idempotencyKey: string,
	): CreateI18nBundleResult {
		if (!idempotencyKey || idempotencyKey.trim().length === 0) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key header is required',
			);
		}
		this.assertRateLimit(ctx.tenantId);

		const existing = this.adapter.findByIdempotencyKey(
			ctx.tenantId,
			idempotencyKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Idempotency key refers to a soft-deleted entity',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateI18nBundleInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid i18n bundle input',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;
		const messageKeys = Object.keys(input.messages);
		if (messageKeys.length === 0) {
			throw new DomainHttpError(
				400,
				'EMPTY_MESSAGES',
				'Messages dictionary must contain at least one key',
			);
		}

		const baseLanguage = input.locale.split('-')[0].toLowerCase();
		const autoRtlDetected = RTL_LANGUAGE_SET.has(baseLanguage);
		const bundleSizeSlaMet =
			input.estimatedGzipBytes < I18N_BUNDLE_GZIP_SLA_BYTES;
		const bundleSha256 = canonicalSha256({
			locale: input.locale,
			direction: input.direction,
			regionComplianceProfile: input.regionComplianceProfile,
			messages: input.messages,
		});

		const breakerState = this.circuitBreaker.getState(ctx.tenantId);
		let degraded = false;
		let fallbackMode: 'en_us_default_bundle' | null = null;
		if (breakerState === 'OPEN') {
			degraded = true;
			fallbackMode = 'en_us_default_bundle';
		} else if (input.simulateBundleCompileFailure) {
			this.circuitBreaker.recordFailure(ctx.tenantId);
			degraded = true;
			fallbackMode = 'en_us_default_bundle';
		} else {
			this.circuitBreaker.recordSuccess(ctx.tenantId);
		}

		const payload: I18nBundlePayload = {
			locale: input.locale,
			direction: input.direction,
			autoRtlDetected,
			regionComplianceProfile: input.regionComplianceProfile,
			messages: input.messages,
			messageCount: messageKeys.length,
			estimatedGzipBytes: input.estimatedGzipBytes,
			bundleSizeSlaMet,
			bundleSha256,
			degraded,
			fallbackMode,
		};

		const id = `i18n_${randomUUID()}`;
		const status = degraded ? 'DRAFT' : 'PUBLISHED';

		const tx = this.store.db.transaction(() => {
			const record = this.adapter.insert({
				id,
				tenantId: ctx.tenantId,
				idempotencyKey,
				status,
				payload,
			});

			this.store.recordUsage({
				tenantId: ctx.tenantId,
				featureId: R09F33_FEATURE_ID,
				entityId: record.id,
				actorId: ctx.actorId,
				units: messageKeys.length,
				unitType: 'i18n_messages',
				idempotencyKey,
			});

			this.store.appendAuditEvent({
				eventType: R09F33_EVENT_TYPE,
				source: AUDIT_SOURCE,
				tenantId: ctx.tenantId,
				actorId: ctx.actorId,
				entityId: record.id,
				data: {
					action: 'CREATE',
					locale: payload.locale,
					direction: payload.direction,
					autoRtlDetected: payload.autoRtlDetected,
					regionComplianceProfile: payload.regionComplianceProfile,
					messageCount: payload.messageCount,
					bundleSizeSlaMet: payload.bundleSizeSlaMet,
					bundleSha256: payload.bundleSha256,
					degraded: payload.degraded,
					fallbackMode: payload.fallbackMode,
				},
			});

			return record;
		});

		return {record: tx(), replayed: false};
	}

	getById(
		ctx: I18nServiceContext,
		id: string,
	): EntityRecord<I18nBundlePayload> {
		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`i18n bundle ${id} not found`,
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
				`i18n bundle ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	list(ctx: I18nServiceContext, limit = 50): EntityRecord<I18nBundlePayload>[] {
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: I18nServiceContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<I18nBundlePayload> {
		this.assertRateLimit(ctx.tenantId);

		const parsed = UpdateI18nBundleInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid i18n bundle update input',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;
		const existing = this.getById(ctx, id);
		const nextStatus = input.status ?? existing.status;

		const tx = this.store.db.transaction(() => {
			const updated = this.adapter.updateWithOptimisticLock({
				id,
				tenantId: ctx.tenantId,
				expectedVersion: input.expectedVersion,
				status: nextStatus,
				payload: existing.payload,
			});

			this.store.appendAuditEvent({
				eventType: R09F33_EVENT_TYPE,
				source: AUDIT_SOURCE,
				tenantId: ctx.tenantId,
				actorId: ctx.actorId,
				entityId: updated.id,
				data: {
					action: 'UPDATE',
					previousStatus: existing.status,
					status: updated.status,
					version: updated.version,
					bundleSha256: updated.payload.bundleSha256,
				},
			});

			return updated;
		});

		return tx();
	}

	remove(ctx: I18nServiceContext, id: string): EntityRecord<I18nBundlePayload> {
		this.assertRateLimit(ctx.tenantId);

		const tx = this.store.db.transaction(() => {
			const deleted = this.adapter.softDelete(ctx.tenantId, id);

			this.store.appendAuditEvent({
				eventType: R09F33_EVENT_TYPE,
				source: AUDIT_SOURCE,
				tenantId: ctx.tenantId,
				actorId: ctx.actorId,
				entityId: deleted.id,
				data: {
					action: 'DELETE',
					status: deleted.status,
					version: deleted.version,
					deletedAt: deleted.deletedAt,
				},
			});

			return deleted;
		});

		return tx();
	}
}
