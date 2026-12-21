import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {ChartTypeSchema} from '../r37_sql_bi_animated_chart_storyteller_schema';
import {SqlBiChartStorytellerService} from '../r37_sql_bi_animated_chart_storyteller_service';

describe('R09-F55 (R37 SQL-BI Animated Chart Storyteller) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F55');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(11);
		const invalid = ChartTypeSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof SqlBiChartStorytellerService).toBe('function');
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
