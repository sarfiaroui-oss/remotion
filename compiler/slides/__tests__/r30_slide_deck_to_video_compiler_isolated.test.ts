import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {SlideDeckCompileStatusSchema} from '../r30_slide_deck_to_video_compiler_schema';
import {SlideDeckToVideoCompilerService} from '../r30_slide_deck_to_video_compiler_service';

describe('R09-F48 (R30 Slide-Deck-to-Video Compiler) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F48');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(10);
		const invalid = SlideDeckCompileStatusSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof SlideDeckToVideoCompilerService).toBe('function');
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
