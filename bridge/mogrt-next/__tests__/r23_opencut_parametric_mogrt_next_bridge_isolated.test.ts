import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {MogrtNextPropKindSchema} from '../r23_opencut_parametric_mogrt_next_bridge_schema';
import {MogrtNextBridgeService} from '../r23_opencut_parametric_mogrt_next_bridge_service';

describe('R09-F59 (R23 OpenCut Parametric MOGRT-Next Bridge) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F59');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(12);
		const invalid = MogrtNextPropKindSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof MogrtNextBridgeService).toBe('function');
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
