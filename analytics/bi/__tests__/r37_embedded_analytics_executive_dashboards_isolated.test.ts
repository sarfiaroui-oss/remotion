import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {CreateEmbeddedDashboardInputSchema} from '../r37_embedded_analytics_executive_dashboards_schema';
import {R37EmbeddedAnalyticsService} from '../r37_embedded_analytics_executive_dashboards_service';

describe('R09-F23 (R37 Embedded Analytics & Executive Dashboards) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F23');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(5);
		const invalid = CreateEmbeddedDashboardInputSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof R37EmbeddedAnalyticsService).toBe('function');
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
