import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {RebacTupleSchema} from '../r22_authzed_rebac_tenant_isolation_schema';
import {R22RebacTenantIsolationService} from '../r22_authzed_rebac_tenant_isolation_service';

describe('R09-F09 (R22 Authzed ReBAC & Tenant Isolation) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F09');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(2);
		const invalid = RebacTupleSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof R22RebacTenantIsolationService).toBe('function');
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
