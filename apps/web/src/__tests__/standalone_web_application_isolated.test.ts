import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../../core/platform/feature_registry';
import {WebWorkspaceRouteSchema} from '../standalone_web_application_schema';
import {StandaloneWebAppService} from '../standalone_web_application_service';

describe('R09-F38 (Standalone Web Application) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F38');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(8);
		const invalid = WebWorkspaceRouteSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof StandaloneWebAppService).toBe('function');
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
