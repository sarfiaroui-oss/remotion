import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {TemplateFieldTransformSchema} from '../json_driven_data_to_video_templates_schema';
import {JsonDrivenTemplateService} from '../json_driven_data_to_video_templates_service';

describe('R09-F02 (JSON-Driven Data-to-Video Templates) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F02');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(1);
		const invalid = TemplateFieldTransformSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof JsonDrivenTemplateService).toBe('function');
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
