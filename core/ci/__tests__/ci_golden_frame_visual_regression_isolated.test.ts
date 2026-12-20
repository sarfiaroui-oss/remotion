import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {IsolateAbiVersionSchema} from '../ci_golden_frame_visual_regression_schema';
import {CiGoldenFrameRegressionService} from '../ci_golden_frame_visual_regression_service';

describe('R09-F08 (CI Golden-Frame Visual Regression) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F08');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(2);
		const invalid = IsolateAbiVersionSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof CiGoldenFrameRegressionService).toBe('function');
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
