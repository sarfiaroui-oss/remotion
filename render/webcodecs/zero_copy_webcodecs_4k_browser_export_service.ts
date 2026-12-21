import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	hmacSha256Sign,
	stableSerialize,
} from '../../core/database/r09_batch1_store';
import {R09Batch9Database} from '../../core/database/r09_batch9_store';
import {WebCodecsExportRepositoryAdapter} from './zero_copy_webcodecs_4k_browser_export_adapter';
import {
	CreateWebCodecsExportSchema,
	R09F43_EVENT_TYPE,
	R09F43_FEATURE_ID,
	UpdateWebCodecsExportSchema,
	type WebCodecsBrowserEngine,
	type WebCodecsCodec,
	type WebCodecsExportPayload,
	type WebCodecsExportStatus,
	type WebCodecsFallbackMode,
	type WebCodecsResolution,
} from './zero_copy_webcodecs_4k_browser_export_schema';

const AUDIT_SOURCE = '/remotion/r09/render/webcodecs';
const EXPORT_SLA_MS = 15_000;

export class WebCodecsBrowserExportService {
	private readonly store: R09Batch9Database;
	private readonly adapter: WebCodecsExportRepositoryAdapter;
	private readonly signingSecret: string;

	constructor(store: R09Batch9Database, signingSecret: string) {
		if (signingSecret.length < 32) {
			throw new DomainHttpError(
				500,
				'INVALID_SIGNING_SECRET',
				'Signing secret must be at least 32 characters',
			);
		}
		this.store = store;
		this.adapter = new WebCodecsExportRepositoryAdapter(store);
		this.signingSecret = signingSecret;
	}

	private enforceRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, 'f43');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMIT_EXCEEDED',
				'Rate limit exceeded for R09-F43 WebCodecs browser export operations',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	private assertZeroUpload(cloudUploadedBytes: number): void {
		if (cloudUploadedBytes > 0) {
			throw new DomainHttpError(
				400,
				'ZERO_UPLOAD_VIOLATION',
				'Zero-copy browser export forbids uploading media bytes to cloud storage',
				{cloudUploadedBytes},
			);
		}
	}

	private resolveCodecCompatibility(
		browserEngine: WebCodecsBrowserEngine,
		codec: WebCodecsCodec,
	): {
		effectiveCodec: WebCodecsCodec;
		fallbackMode: WebCodecsFallbackMode;
		status: WebCodecsExportStatus;
	} {
		if (
			browserEngine === 'WEBKIT_SAFARI' &&
			(codec === 'AV1' || codec === 'VP9')
		) {
			return {
				effectiveCodec: 'H264_BASELINE',
				fallbackMode: 'H264_BASELINE_FALLBACK',
				status: 'DEGRADED',
			};
		}
		return {
			effectiveCodec: codec,
			fallbackMode: null,
			status: 'COMPLETED',
		};
	}

	private signExportReceipt(input: {
		compositionId: string;
		resolution: WebCodecsResolution;
		codec: WebCodecsCodec;
		effectiveCodec: WebCodecsCodec;
		browserEngine: WebCodecsBrowserEngine;
		durationSeconds: number;
		exportElapsedMs: number;
		cloudUploadedBytes: number;
		fallbackMode: WebCodecsFallbackMode;
	}): {muxManifestDigest: string; exportReceiptSignature: string} {
		const muxManifestDigest = canonicalSha256({
			compositionId: input.compositionId,
			resolution: input.resolution,
			codec: input.codec,
			effectiveCodec: input.effectiveCodec,
			browserEngine: input.browserEngine,
			durationSeconds: input.durationSeconds,
			cloudUploadedBytes: input.cloudUploadedBytes,
			fallbackMode: input.fallbackMode,
		});
		const exportReceiptSignature = hmacSha256Sign(
			stableSerialize({
				muxManifestDigest,
				compositionId: input.compositionId,
				resolution: input.resolution,
				effectiveCodec: input.effectiveCodec,
				browserEngine: input.browserEngine,
				durationSeconds: input.durationSeconds,
				exportElapsedMs: input.exportElapsedMs,
				cloudUploadedBytes: input.cloudUploadedBytes,
			}),
			this.signingSecret,
		);
		return {muxManifestDigest, exportReceiptSignature};
	}

	private getAuthorizedActiveRecord(
		tenantId: string,
		id: string,
	): EntityRecord<WebCodecsExportPayload> {
		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`WebCodecs browser export ${id} not found`,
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
				`WebCodecs browser export ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	create(
		tenantId: string,
		actorId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<WebCodecsExportPayload>; replayed: boolean} {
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
					'Cannot replay idempotency key for a soft-deleted WebCodecs browser export',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateWebCodecsExportSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid WebCodecs browser export creation input',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;

		this.assertZeroUpload(input.cloudUploadedBytes);

		const {effectiveCodec, fallbackMode, status} =
			this.resolveCodecCompatibility(input.browserEngine, input.codec);
		const exportSlaMet = input.exportElapsedMs < EXPORT_SLA_MS;
		const {muxManifestDigest, exportReceiptSignature} = this.signExportReceipt({
			compositionId: input.compositionId,
			resolution: input.resolution,
			codec: input.codec,
			effectiveCodec,
			browserEngine: input.browserEngine,
			durationSeconds: input.durationSeconds,
			exportElapsedMs: input.exportElapsedMs,
			cloudUploadedBytes: input.cloudUploadedBytes,
			fallbackMode,
		});

		const id = `wc_${randomUUID()}`;
		const payload: WebCodecsExportPayload = {
			compositionId: input.compositionId,
			resolution: input.resolution,
			codec: input.codec,
			effectiveCodec,
			browserEngine: input.browserEngine,
			durationSeconds: input.durationSeconds,
			exportElapsedMs: input.exportElapsedMs,
			exportSlaMet,
			cloudUploadedBytes: input.cloudUploadedBytes,
			fallbackMode,
			muxManifestDigest,
			exportReceiptSignature,
		};

		const record = this.adapter.insert({
			id,
			tenantId,
			idempotencyKey: trimmedKey,
			status,
			payload,
		});

		this.store.recordUsage({
			tenantId,
			featureId: R09F43_FEATURE_ID,
			entityId: record.id,
			actorId,
			units: 1,
			unitType: 'webcodecs_browser_exports_created',
			idempotencyKey: trimmedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F43_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: record.id,
			data: {
				action: 'CREATED',
				compositionId: payload.compositionId,
				resolution: payload.resolution,
				codec: payload.codec,
				effectiveCodec: payload.effectiveCodec,
				browserEngine: payload.browserEngine,
				exportSlaMet: payload.exportSlaMet,
				fallbackMode: payload.fallbackMode,
				muxManifestDigest: payload.muxManifestDigest,
				status: record.status,
			},
		});

		return {record, replayed: false};
	}

	list(tenantId: string, limit = 50): EntityRecord<WebCodecsExportPayload>[] {
		this.enforceRateLimit(tenantId);
		return this.adapter.listActive(tenantId, limit);
	}

	get(tenantId: string, id: string): EntityRecord<WebCodecsExportPayload> {
		this.enforceRateLimit(tenantId);
		return this.getAuthorizedActiveRecord(tenantId, id);
	}

	update(
		tenantId: string,
		actorId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<WebCodecsExportPayload> {
		this.enforceRateLimit(tenantId);
		const parsed = UpdateWebCodecsExportSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid WebCodecs browser export update input',
				{issues: parsed.error.issues},
			);
		}
		const current = this.getAuthorizedActiveRecord(tenantId, id);

		const nextCloudUploadedBytes =
			parsed.data.cloudUploadedBytes ?? current.payload.cloudUploadedBytes;
		this.assertZeroUpload(nextCloudUploadedBytes);

		const nextCodec = parsed.data.codec ?? current.payload.codec;
		const nextBrowserEngine =
			parsed.data.browserEngine ?? current.payload.browserEngine;
		const nextExportElapsedMs =
			parsed.data.exportElapsedMs ?? current.payload.exportElapsedMs;

		const compat = this.resolveCodecCompatibility(nextBrowserEngine, nextCodec);
		const nextStatus: WebCodecsExportStatus =
			parsed.data.status === 'CANCELLED'
				? 'CANCELLED'
				: compat.status === 'DEGRADED'
					? 'DEGRADED'
					: (parsed.data.status ?? compat.status);

		const {muxManifestDigest, exportReceiptSignature} = this.signExportReceipt({
			compositionId: current.payload.compositionId,
			resolution: current.payload.resolution,
			codec: nextCodec,
			effectiveCodec: compat.effectiveCodec,
			browserEngine: nextBrowserEngine,
			durationSeconds: current.payload.durationSeconds,
			exportElapsedMs: nextExportElapsedMs,
			cloudUploadedBytes: nextCloudUploadedBytes,
			fallbackMode: compat.fallbackMode,
		});

		const nextPayload: WebCodecsExportPayload = {
			...current.payload,
			codec: nextCodec,
			effectiveCodec: compat.effectiveCodec,
			browserEngine: nextBrowserEngine,
			exportElapsedMs: nextExportElapsedMs,
			exportSlaMet: nextExportElapsedMs < EXPORT_SLA_MS,
			cloudUploadedBytes: nextCloudUploadedBytes,
			fallbackMode: compat.fallbackMode,
			muxManifestDigest,
			exportReceiptSignature,
		};

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextStatus,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F43_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				compositionId: updated.payload.compositionId,
				codec: updated.payload.codec,
				effectiveCodec: updated.payload.effectiveCodec,
				browserEngine: updated.payload.browserEngine,
				exportSlaMet: updated.payload.exportSlaMet,
				fallbackMode: updated.payload.fallbackMode,
				muxManifestDigest: updated.payload.muxManifestDigest,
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
	): EntityRecord<WebCodecsExportPayload> {
		this.enforceRateLimit(tenantId);
		const deleted = this.adapter.softDelete(tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F43_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: deleted.id,
			data: {
				action: 'DELETED',
				compositionId: deleted.payload.compositionId,
				version: deleted.version,
			},
		});

		return deleted;
	}
}
