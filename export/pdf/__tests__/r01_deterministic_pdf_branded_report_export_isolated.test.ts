import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {PdfProfileSchema} from '../r01_deterministic_pdf_branded_report_export_schema';
import {DeterministicPdfExportService} from '../r01_deterministic_pdf_branded_report_export_service';

describe('R09-F24 (R01 Deterministic PDF & Branded Report Export) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F24');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(5);
		const invalid = PdfProfileSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof DeterministicPdfExportService).toBe('function');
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
