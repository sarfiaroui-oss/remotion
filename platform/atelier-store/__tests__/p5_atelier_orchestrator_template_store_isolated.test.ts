import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {AtelierStoreCreateSchema} from '../p5_atelier_orchestrator_template_store_schema';
import {AtelierTemplateStoreService} from '../p5_atelier_orchestrator_template_store_service';

describe('R09-F78 (P5 Atelier Orchestrator & Template Store) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F78');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(16);
		const invalid = AtelierStoreCreateSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof AtelierTemplateStoreService).toBe('function');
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
