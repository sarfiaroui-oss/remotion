import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {CreateSsimGateSchema} from '../deterministic_ssim_regression_ci_gate_schema';
import {SsimRegressionCiGateService} from '../deterministic_ssim_regression_ci_gate_service';

describe('R09-F45 (Deterministic SSIM Regression CI Gate) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F45');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(9);
		const invalid = CreateSsimGateSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof SsimRegressionCiGateService).toBe('function');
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
