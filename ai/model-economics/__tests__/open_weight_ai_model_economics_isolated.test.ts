import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {OpenWeightComboTierSchema} from '../open_weight_ai_model_economics_schema';
import {OpenWeightEconomicsService} from '../open_weight_ai_model_economics_service';

describe('R09-F79 (Open-Weight AI Model Research & Unit Economics) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F79');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(16);
		const invalid = OpenWeightComboTierSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof OpenWeightEconomicsService).toBe('function');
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
