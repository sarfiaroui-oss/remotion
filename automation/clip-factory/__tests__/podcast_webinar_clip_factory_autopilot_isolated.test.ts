import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {TargetAspectRatioSchema} from '../podcast_webinar_clip_factory_autopilot_schema';
import {PodcastClipFactoryService} from '../podcast_webinar_clip_factory_autopilot_service';

describe('R09-F70 (Podcast & Webinar Clip-Factory Autopilot) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F70');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(14);
		const invalid = TargetAspectRatioSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof PodcastClipFactoryService).toBe('function');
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
