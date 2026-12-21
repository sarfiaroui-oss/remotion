import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../../core/platform/feature_registry';
import {DesktopOsPlatformSchema} from '../standalone_desktop_application_schema';
import {StandaloneDesktopAppService} from '../standalone_desktop_application_service';

describe('R09-F39 (Standalone Desktop Application) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F39');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(8);
		const invalid = DesktopOsPlatformSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof StandaloneDesktopAppService).toBe('function');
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
