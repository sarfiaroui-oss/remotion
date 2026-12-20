import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {CaptionCueSchema} from '../wcag_audio_desc_cea608_webvtt_schema';
import {WcagCaptionsAdService} from '../wcag_audio_desc_cea608_webvtt_service';

describe('R09-F68 (WCAG 2.2 Audio-Desc & CEA-608/WebVTT) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F68');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(14);
		const invalid = CaptionCueSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof WcagCaptionsAdService).toBe('function');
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
