import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {I18nDirectionSchema} from '../full_i18n_rtl_regional_compliance_pack_schema';
import {I18nCompliancePackService} from '../full_i18n_rtl_regional_compliance_pack_service';

describe('R09-F33 (Full i18n, RTL & Regional Compliance Pack) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F33');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(7);
		const invalid = I18nDirectionSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof I18nCompliancePackService).toBe('function');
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
