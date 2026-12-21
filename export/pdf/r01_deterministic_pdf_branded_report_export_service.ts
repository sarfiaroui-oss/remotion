import {randomUUID} from 'node:crypto';
import {
	assertSsrfSafeUrl,
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch5Database} from '../../core/database/r09_batch5_store';
import {DeterministicPdfExportAdapter} from './r01_deterministic_pdf_branded_report_export_adapter';
import {
	CreatePdfExportInputSchema,
	type PdfExportJobPayload,
	type PdfExportStatus,
	R09F24_EVENT_TYPE,
	UpdatePdfExportInputSchema,
} from './r01_deterministic_pdf_branded_report_export_schema';

export type RequestContext = {
	tenantId: string;
	actorId: string;
};

export type CreatePdfExportResult = {
	record: EntityRecord<PdfExportJobPayload>;
	replayed: boolean;
};

const FEATURE_ID = 'R09-F24';
const EVENT_SOURCE = 'remotion.export.pdf.f24';
const FALLBACK_MODE = 'canonical_html_print_bundle' as const;

export class DeterministicPdfExportService {
	private readonly store: R09Batch5Database;
	private readonly repo: DeterministicPdfExportAdapter;
	private readonly breaker: TenantCircuitBreaker;

	constructor(store: R09Batch5Database) {
		this.store = store;
		this.repo = new DeterministicPdfExportAdapter(store);
		this.breaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	create(
		ctx: RequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): CreatePdfExportResult {
		const normalizedKey = idempotencyKey.trim();
		if (!normalizedKey) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key header is required',
			);
		}

		const rate = this.store.consumeRateLimit(ctx.tenantId, FEATURE_ID);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Per-tenant rate limit exceeded for R09-F24',
				{retryAfterMs: rate.retryAfterMs},
			);
		}

		const existing = this.repo.findByIdempotencyKey(
			ctx.tenantId,
			normalizedKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted export job',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreatePdfExportInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid PDF export input payload',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;

		let normalizedLogoUrl: string | null = null;
		if (input.brandLogoUrl !== undefined && input.brandLogoUrl !== null) {
			const validatedUrl = assertSsrfSafeUrl(input.brandLogoUrl);
			normalizedLogoUrl = validatedUrl.toString();
		}

		const astDocument = {
			schemaVersion: '1.0',
			reportTitle: input.reportTitle,
			pdfProfile: input.pdfProfile,
			brandPrimaryHex: input.brandPrimaryHex.toUpperCase(),
			brandLogoUrl: normalizedLogoUrl,
			sections: input.sections.map((section, index) => ({
				index,
				heading: section.heading,
				bodyMarkdown: section.bodyMarkdown,
			})),
		};
		const astDigestSha256 = canonicalSha256(astDocument);

		const circuitStateBefore = this.breaker.getState(ctx.tenantId);
		let degraded = false;
		let fallbackMode: 'canonical_html_print_bundle' | null = null;
		let exportStatus: PdfExportStatus = 'RENDERED';

		if (circuitStateBefore === 'OPEN') {
			degraded = true;
			fallbackMode = FALLBACK_MODE;
			exportStatus = 'RENDERED';
		} else if (input.simulateRendererOutage === true) {
			this.breaker.recordFailure(ctx.tenantId);
			degraded = true;
			fallbackMode = FALLBACK_MODE;
			exportStatus = 'RENDERED';
		} else {
			this.breaker.recordSuccess(ctx.tenantId);
		}

		const pdfArtifactSha256 = canonicalSha256({
			astDigestSha256,
			pdfProfile: input.pdfProfile,
			rendererMode: degraded ? FALLBACK_MODE : 'deterministic_pdf_a_engine',
			brandPrimaryHex: input.brandPrimaryHex.toUpperCase(),
		});

		const payload: PdfExportJobPayload = {
			reportTitle: input.reportTitle,
			pdfProfile: input.pdfProfile,
			brandPrimaryHex: input.brandPrimaryHex.toUpperCase(),
			brandLogoUrl: normalizedLogoUrl,
			sections: input.sections,
			sectionCount: input.sections.length,
			astDigestSha256,
			pdfArtifactSha256,
			degraded,
			fallbackMode,
			circuitState: this.breaker.getState(ctx.tenantId),
			exportStatus,
		};

		const id = `pdf_${randomUUID()}`;
		const record = this.repo.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey: normalizedKey,
			status: exportStatus,
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: FEATURE_ID,
			entityId: record.id,
			actorId: ctx.actorId,
			units: input.sections.length,
			unitType: 'pdf_export_sections',
			idempotencyKey: normalizedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F24_EVENT_TYPE,
			source: EVENT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'CREATE',
				pdfProfile: payload.pdfProfile,
				sectionCount: payload.sectionCount,
				astDigestSha256: payload.astDigestSha256,
				pdfArtifactSha256: payload.pdfArtifactSha256,
				degraded: payload.degraded,
				fallbackMode: payload.fallbackMode,
				status: record.status,
				version: record.version,
			},
		});

		return {record, replayed: false};
	}

	getById(ctx: RequestContext, id: string): EntityRecord<PdfExportJobPayload> {
		const raw = this.repo.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`PDF export job ${id} not found`,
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
				`PDF export job ${id} has been deleted`,
			);
		}
		return raw;
	}

	list(ctx: RequestContext, limit = 50): EntityRecord<PdfExportJobPayload>[] {
		return this.repo.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: RequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<PdfExportJobPayload> {
		const parsed = UpdatePdfExportInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid PDF export update payload',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;
		const existing = this.getById(ctx, id);
		const nextStatus: PdfExportStatus =
			input.status ?? existing.payload.exportStatus;
		const nextPayload: PdfExportJobPayload = {
			...existing.payload,
			exportStatus: nextStatus,
		};

		const updated = this.repo.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: input.expectedVersion,
			status: nextStatus,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F24_EVENT_TYPE,
			source: EVENT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATE',
				previousStatus: existing.status,
				status: updated.status,
				version: updated.version,
			},
		});

		return updated;
	}

	remove(ctx: RequestContext, id: string): EntityRecord<PdfExportJobPayload> {
		const deleted = this.repo.softDelete(ctx.tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F24_EVENT_TYPE,
			source: EVENT_SOURCE,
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
	}
}
