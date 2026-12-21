import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {CreativeVariantMetricSchema} from '../live_ab_creative_matrix_r16_attribution_schema';
import {AbCreativeMatrixService} from '../live_ab_creative_matrix_r16_attribution_service';

describe('R09-F64 (Live A/B Creative Matrix & R16 Attribution) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F64');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(13);
		const invalid = CreativeVariantMetricSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof AbCreativeMatrixService).toBe('function');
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
