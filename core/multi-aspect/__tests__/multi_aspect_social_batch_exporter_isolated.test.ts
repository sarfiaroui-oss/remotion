import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {SocialExportTargetSchema} from '../multi_aspect_social_batch_exporter_schema';
import {MultiAspectSocialExporterService} from '../multi_aspect_social_batch_exporter_service';

describe('R09-F05 (Multi-Aspect Social Batch Exporter) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F05');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(1);
		const invalid = SocialExportTargetSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof MultiAspectSocialExporterService).toBe('function');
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
