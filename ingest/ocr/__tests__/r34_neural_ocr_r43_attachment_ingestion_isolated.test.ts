import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {OcrEngineSchema} from '../r34_neural_ocr_r43_attachment_ingestion_schema';
import {NeuralOcrIngestionService} from '../r34_neural_ocr_r43_attachment_ingestion_service';

describe('R09-F30 (R34 Neural OCR & R43 Attachment Ingestion) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F30');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(6);
		const invalid = OcrEngineSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof NeuralOcrIngestionService).toBe('function');
	});

	it('initializes live SQLite WAL migrations cleanly alongside foundation', () => {
		const db = new R09UnifiedDatabase(':memory:');
		try {
			expect(db).toBeDefined();
		} finally {
			db.close();
		}
	});
});
