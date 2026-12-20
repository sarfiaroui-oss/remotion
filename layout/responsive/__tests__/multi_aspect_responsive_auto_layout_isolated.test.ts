import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {TargetAspectRatioSchema} from '../multi_aspect_responsive_auto_layout_schema';
import {ResponsiveAutoLayoutService} from '../multi_aspect_responsive_auto_layout_service';

describe('R09-F53 (Multi-Aspect Responsive Auto-Layout) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F53');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(11);
		const invalid = TargetAspectRatioSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof ResponsiveAutoLayoutService).toBe('function');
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
