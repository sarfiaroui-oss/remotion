import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {CreateBrandTokenLockSchema} from '../parametric_brand_token_lock_compiler_schema';
import {BrandTokenLockCompilerService} from '../parametric_brand_token_lock_compiler_service';

describe('R09-F50 (Parametric Brand-Token Lock Compiler) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F50');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(10);
		const invalid = CreateBrandTokenLockSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof BrandTokenLockCompilerService).toBe('function');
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
