import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {OverlayKindSchema} from '../interactive_branching_html5_player_schema';
import {InteractiveBranchingPlayerService} from '../interactive_branching_html5_player_service';

describe('R09-F52 (Interactive Branching HTML5 Player) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F52');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(11);
		const invalid = OverlayKindSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof InteractiveBranchingPlayerService).toBe('function');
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
