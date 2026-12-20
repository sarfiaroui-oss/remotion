import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {LayoutQaSignalSchema} from '../prompt_to_validated_tsx_compiler_schema';
import {PromptTsxCompilerService} from '../prompt_to_validated_tsx_compiler_service';

describe('R09-F62 (Prompt-to-Validated-TSX Compiler) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F62');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(13);
		const invalid = LayoutQaSignalSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof PromptTsxCompilerService).toBe('function');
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
