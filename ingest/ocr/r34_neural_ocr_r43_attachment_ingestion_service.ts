import {randomUUID} from 'node:crypto';
import {
	assertSsrfSafeUrl,
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import {R09Batch6Database} from '../../core/database/r09_batch6_store';
import {OcrExtractionRepositoryAdapter} from './r34_neural_ocr_r43_attachment_ingestion_adapter';
import {
	CreateOcrJobInputSchema,
	type OcrEngine,
	type OcrExtractionPayload,
	type OcrJobStatus,
	R09F30_EVENT_SOURCE,
	R09F30_EVENT_TYPE,
	R09F30_FEATURE_ID,
	UpdateOcrJobInputSchema,
} from './r34_neural_ocr_r43_attachment_ingestion_schema';

export type OcrRequestContext = {
	tenantId: string;
	actorId: string;
	correlationId?: string;
};

export type CreateOcrJobResult = {
	record: EntityRecord<OcrExtractionPayload>;
	replayed: boolean;
};

const FALLBACK_MODE = 'cpu_tesseract_safe_fallback' as const;

function selectOcrEngine(meanConfidence: number): OcrEngine {
	if (meanConfidence >= 0.9) {
		return 'tesseract_fast';
	}
	if (meanConfidence >= 0.75) {
		return 'surya_layout';
	}
	return 'minicpm_v_vision';
}

function escapeMarkdownCell(cell: string): string {
	return cell.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function serializeMarkdownTable(
	tableRows: readonly (readonly string[])[] | undefined,
): string | null {
	if (!tableRows || tableRows.length === 0) {
		return null;
	}
	const columnCount = tableRows.reduce(
		(max, row) => Math.max(max, row.length),
		0,
	);
	if (columnCount === 0) {
		return null;
	}
	const normalizeRow = (row: readonly string[]): string => {
		const cells: string[] = [];
		for (let i = 0; i < columnCount; i++) {
			cells.push(escapeMarkdownCell(row[i] ?? ''));
		}
		return `| ${cells.join(' | ')} |`;
	};
	const header = normalizeRow(tableRows[0] ?? []);
	const separator = `| ${Array.from({length: columnCount}, () => '---').join(' | ')} |`;
	const body = tableRows.slice(1).map((row) => normalizeRow(row));
	return [header, separator, ...body].join('\n');
}

export class NeuralOcrIngestionService {
	private readonly store: R09Batch6Database;
	private readonly repository: OcrExtractionRepositoryAdapter;
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(store: R09Batch6Database) {
		this.store = store;
		this.repository = new OcrExtractionRepositoryAdapter(store);
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private enforceRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, R09F30_FEATURE_ID);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for neural OCR ingestion',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	private validateIdempotencyKey(idempotencyKey: string): string {
		const trimmed = idempotencyKey.trim();
		if (trimmed.length === 0 || trimmed.length > 256) {
			throw new DomainHttpError(
				400,
				'INVALID_IDEMPOTENCY_KEY',
				'Idempotency-Key header must be a non-empty string up to 256 characters',
			);
		}
		return trimmed;
	}

	create(
		ctx: OcrRequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): CreateOcrJobResult {
		const normalizedKey = this.validateIdempotencyKey(idempotencyKey);
		this.enforceRateLimit(ctx.tenantId);

		const existing = this.repository.findByIdempotencyKey(
			ctx.tenantId,
			normalizedKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted OCR extraction job',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateOcrJobInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid OCR extraction job payload',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;

		assertSsrfSafeUrl(input.attachmentUrl);

		const markdownTable = serializeMarkdownTable(input.tableRows);
		const extractionDigestSha256 = canonicalSha256({
			attachmentUrl: input.attachmentUrl,
			wordBoxes: input.wordBoxes,
			markdownTable,
		});

		const stateBefore = this.circuitBreaker.getState(ctx.tenantId);
		let selectedEngine = selectOcrEngine(input.meanConfidence);
		let degraded = false;
		let fallbackMode: typeof FALLBACK_MODE | null = null;

		if (stateBefore === 'OPEN' || input.simulateOcrOutage === true) {
			if (input.simulateOcrOutage === true) {
				this.circuitBreaker.recordFailure(ctx.tenantId);
			}
			selectedEngine = 'tesseract_fast';
			degraded = true;
			fallbackMode = FALLBACK_MODE;
		} else {
			this.circuitBreaker.recordSuccess(ctx.tenantId);
		}

		const circuitState = this.circuitBreaker.getState(ctx.tenantId);
		const id = `ocr_${randomUUID()}`;
		const payload: OcrExtractionPayload = {
			attachmentUrl: input.attachmentUrl,
			pageCount: input.pageCount,
			meanConfidence: input.meanConfidence,
			selectedEngine,
			wordBoxes: input.wordBoxes,
			markdownTable,
			extractionDigestSha256,
			degraded,
			fallbackMode,
			circuitState,
			verifiedAt: null,
			archivedAt: null,
		};

		const record = this.repository.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey: normalizedKey,
			status: 'EXTRACTED' satisfies OcrJobStatus,
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: R09F30_FEATURE_ID,
			entityId: record.id,
			actorId: ctx.actorId,
			units: input.pageCount,
			unitType: 'ocr_pages',
			idempotencyKey: normalizedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F30_EVENT_TYPE,
			source: R09F30_EVENT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'created',
				status: record.status,
				selectedEngine: record.payload.selectedEngine,
				pageCount: record.payload.pageCount,
				degraded: record.payload.degraded,
				fallbackMode: record.payload.fallbackMode,
				extractionDigestSha256: record.payload.extractionDigestSha256,
				correlationId: ctx.correlationId ?? null,
			},
		});

		return {record, replayed: false};
	}

	private getActiveOrThrow(
		tenantId: string,
		id: string,
	): EntityRecord<OcrExtractionPayload> {
		const raw = this.repository.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`OCR extraction job ${id} not found`,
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
				`OCR extraction job ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	getById(
		ctx: OcrRequestContext,
		id: string,
	): EntityRecord<OcrExtractionPayload> {
		this.enforceRateLimit(ctx.tenantId);
		return this.getActiveOrThrow(ctx.tenantId, id);
	}

	list(
		ctx: OcrRequestContext,
		limit = 50,
	): EntityRecord<OcrExtractionPayload>[] {
		this.enforceRateLimit(ctx.tenantId);
		return this.repository.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: OcrRequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<OcrExtractionPayload> {
		this.enforceRateLimit(ctx.tenantId);
		const parsed = UpdateOcrJobInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid OCR extraction job update payload',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;
		const existing = this.getActiveOrThrow(ctx.tenantId, id);
		const nextStatus: OcrJobStatus =
			input.status ?? (existing.status as OcrJobStatus);
		const now = new Date().toISOString();
		const nextPayload: OcrExtractionPayload = {
			...existing.payload,
			verifiedAt: nextStatus === 'VERIFIED' ? now : existing.payload.verifiedAt,
			archivedAt: nextStatus === 'ARCHIVED' ? now : existing.payload.archivedAt,
		};

		const updated = this.repository.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: input.expectedVersion,
			status: nextStatus,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F30_EVENT_TYPE,
			source: R09F30_EVENT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'updated',
				previousStatus: existing.status,
				status: updated.status,
				version: updated.version,
				extractionDigestSha256: updated.payload.extractionDigestSha256,
				correlationId: ctx.correlationId ?? null,
			},
		});

		return updated;
	}

	remove(
		ctx: OcrRequestContext,
		id: string,
	): EntityRecord<OcrExtractionPayload> {
		this.enforceRateLimit(ctx.tenantId);
		const deleted = this.repository.softDelete(ctx.tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F30_EVENT_TYPE,
			source: R09F30_EVENT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {
				action: 'deleted',
				status: deleted.status,
				version: deleted.version,
				deletedAt: deleted.deletedAt,
				correlationId: ctx.correlationId ?? null,
			},
		});

		return deleted;
	}
}
