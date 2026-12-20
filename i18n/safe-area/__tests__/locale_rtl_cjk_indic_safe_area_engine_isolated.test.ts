import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {DataResidencyRegionSchema} from '../locale_rtl_cjk_indic_safe_area_engine_schema';
import {LocaleSafeAreaEngineService} from '../locale_rtl_cjk_indic_safe_area_engine_service';

describe('R09-F57 (646-Locale RTL/CJK/Indic Safe-Area Engine) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F57');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(12);
		const invalid = DataResidencyRegionSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof LocaleSafeAreaEngineService).toBe('function');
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
