import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	R09Batch6Database,
	R09Batch6EntityRepository,
} from '../../core/database/r09_batch6_store';
import type {OcrExtractionPayload} from './r34_neural_ocr_r43_attachment_ingestion_schema';

export const OCR_EXTRACTION_TABLE = 'remotion_ocr_extraction_jobs_f30' as const;

export class OcrExtractionRepositoryAdapter {
	private readonly repo: R09Batch6EntityRepository<OcrExtractionPayload>;

	constructor(store: R09Batch6Database) {
		this.repo = new R09Batch6EntityRepository<OcrExtractionPayload>(
			store,
			OCR_EXTRACTION_TABLE,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<OcrExtractionPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<OcrExtractionPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<OcrExtractionPayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<OcrExtractionPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: OcrExtractionPayload;
	}): EntityRecord<OcrExtractionPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: OcrExtractionPayload;
	}): EntityRecord<OcrExtractionPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(tenantId: string, id: string): EntityRecord<OcrExtractionPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
