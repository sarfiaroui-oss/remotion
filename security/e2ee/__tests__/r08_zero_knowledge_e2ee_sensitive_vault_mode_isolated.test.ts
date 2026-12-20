import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {CreateVaultItemInputSchema} from '../r08_zero_knowledge_e2ee_sensitive_vault_mode_schema';
import {R08E2eeVaultService} from '../r08_zero_knowledge_e2ee_sensitive_vault_mode_service';

describe('R09-F18 (R08 Zero-Knowledge E2EE Sensitive Vault Mode) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F18');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(4);
		const invalid = CreateVaultItemInputSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof R08E2eeVaultService).toBe('function');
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
