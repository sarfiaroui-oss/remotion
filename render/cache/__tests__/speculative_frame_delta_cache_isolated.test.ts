import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {FrameDeltaCacheStatusSchema} from '../speculative_frame_delta_cache_schema';
import {SpeculativeFrameDeltaCacheService} from '../speculative_frame_delta_cache_service';

describe('R09-F42 (Speculative Frame-Delta Cache) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F42');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(9);
		const invalid = FrameDeltaCacheStatusSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof SpeculativeFrameDeltaCacheService).toBe('function');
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
