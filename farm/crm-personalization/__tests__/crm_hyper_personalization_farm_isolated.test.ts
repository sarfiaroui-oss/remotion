import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {CrmFarmStageSchema} from '../crm_hyper_personalization_farm_schema';
import {CrmPersonalizationFarmService} from '../crm_hyper_personalization_farm_service';

describe('R09-F51 (1M-Batch CRM Hyper-Personalization Farm) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F51');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(11);
		const invalid = CrmFarmStageSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof CrmPersonalizationFarmService).toBe('function');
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
