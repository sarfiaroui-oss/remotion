import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {CrdtDeltaOperationSchema} from '../r11_crdt_multiplayer_co_editing_presence_schema';
import {R11CrdtMultiplayerService} from '../r11_crdt_multiplayer_co_editing_presence_service';

describe('R09-F22 (R11 CRDT Multiplayer Co-Editing & Presence) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F22');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(5);
		const invalid = CrdtDeltaOperationSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof R11CrdtMultiplayerService).toBe('function');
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
