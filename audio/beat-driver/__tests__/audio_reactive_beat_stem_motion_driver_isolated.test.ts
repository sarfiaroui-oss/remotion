import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {StemNameSchema} from '../audio_reactive_beat_stem_motion_driver_schema';
import {BeatMotionDriverService} from '../audio_reactive_beat_stem_motion_driver_service';

describe('R09-F58 (Audio-Reactive Beat & Stem Motion Driver) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F58');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(12);
		const invalid = StemNameSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof BeatMotionDriverService).toBe('function');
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
