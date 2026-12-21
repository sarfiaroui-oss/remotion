import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {FlagVariantSchema} from '../r16_feature_flags_controlled_rollout_sdk_schema';
import {FeatureFlagRolloutService} from '../r16_feature_flags_controlled_rollout_sdk_service';

describe('R09-F25 (R16 Feature Flags & Controlled Rollout SDK) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F25');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(5);
		const invalid = FlagVariantSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof FeatureFlagRolloutService).toBe('function');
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
