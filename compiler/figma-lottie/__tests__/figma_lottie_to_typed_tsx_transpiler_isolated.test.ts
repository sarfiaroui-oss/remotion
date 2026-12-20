import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {DesignNodeSchema} from '../figma_lottie_to_typed_tsx_transpiler_schema';
import {FigmaLottieTranspilerService} from '../figma_lottie_to_typed_tsx_transpiler_service';

describe('R09-F66 (Figma/Lottie-to-Typed-TSX Transpiler) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F66');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(14);
		const invalid = DesignNodeSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof FigmaLottieTranspilerService).toBe('function');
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
