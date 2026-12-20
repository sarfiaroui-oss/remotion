import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	type R09Batch5Database,
	R09Batch5EntityRepository,
} from '../../core/database/r09_batch5_store';
import type {PdfExportJobPayload} from './r01_deterministic_pdf_branded_report_export_schema';

export class DeterministicPdfExportAdapter {
	private readonly repo: R09Batch5EntityRepository<PdfExportJobPayload>;

	constructor(store: R09Batch5Database) {
		this.repo = new R09Batch5EntityRepository<PdfExportJobPayload>(
			store,
			'remotion_document_export_jobs_f24',
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<PdfExportJobPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<PdfExportJobPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<PdfExportJobPayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<PdfExportJobPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: PdfExportJobPayload;
	}): EntityRecord<PdfExportJobPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: PdfExportJobPayload;
	}): EntityRecord<PdfExportJobPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(tenantId: string, id: string): EntityRecord<PdfExportJobPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
