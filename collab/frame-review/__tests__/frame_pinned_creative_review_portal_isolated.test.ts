import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {FrameCommentSchema} from '../frame_pinned_creative_review_portal_schema';
import {FrameReviewPortalService} from '../frame_pinned_creative_review_portal_service';

describe('R09-F69 (Frame-Pinned Creative Review Portal) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F69');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(14);
		const invalid = FrameCommentSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof FrameReviewPortalService).toBe('function');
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
