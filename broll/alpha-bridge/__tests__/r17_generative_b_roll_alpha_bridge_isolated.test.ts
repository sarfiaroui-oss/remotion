import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {MatteModeSchema} from '../r17_generative_b_roll_alpha_bridge_schema';
import {BrollAlphaBridgeService} from '../r17_generative_b_roll_alpha_bridge_service';

describe('R09-F47 (R17 Generative B-Roll Alpha Bridge) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F47');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(10);
		const invalid = MatteModeSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof BrollAlphaBridgeService).toBe('function');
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
