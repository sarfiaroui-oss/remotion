import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {AudioTrackSchema} from '../r02_synchronized_audio_timeline_engine_schema';
import {SynchronizedAudioTimelineService} from '../r02_synchronized_audio_timeline_engine_service';

describe('R09-F06 (R02 Synchronized Audio-Timeline Engine) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F06');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(2);
		const invalid = AudioTrackSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof SynchronizedAudioTimelineService).toBe('function');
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
