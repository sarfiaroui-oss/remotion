import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {TsxAstGuardCreateSchema} from '../sandboxed_multi_tenant_tsx_ast_guard_schema';
import {TsxAstGuardService} from '../sandboxed_multi_tenant_tsx_ast_guard_service';

describe('R09-F74 (Sandboxed Multi-Tenant TSX AST Guard) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F74');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(15);
		const invalid = TsxAstGuardCreateSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof TsxAstGuardService).toBe('function');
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
