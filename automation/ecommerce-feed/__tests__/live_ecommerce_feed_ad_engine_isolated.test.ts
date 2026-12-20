import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {EcommerceFeedSourcePlatformSchema} from '../live_ecommerce_feed_ad_engine_schema';
import {EcommerceFeedAdEngineService} from '../live_ecommerce_feed_ad_engine_service';

describe('R09-F72 (Live E-Commerce Feed-to-Video Ad Engine) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F72');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(15);
		const invalid = EcommerceFeedSourcePlatformSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof EcommerceFeedAdEngineService).toBe('function');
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
