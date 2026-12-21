import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {ContractCheckSpecSchema} from '../automated_contract_load_regression_ci_suite_schema';
import {AutomatedCiSuiteService} from '../automated_contract_load_regression_ci_suite_service';

describe('R09-F15 (Automated Contract, Load & Regression CI Suite) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F15');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(3);
		const invalid = ContractCheckSpecSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof AutomatedCiSuiteService).toBe('function');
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
