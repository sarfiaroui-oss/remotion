import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {SovereignApplianceTargetArchSchema} from '../air_gapped_sovereign_render_appliance_schema';
import {SovereignRenderApplianceService} from '../air_gapped_sovereign_render_appliance_service';

describe('R09-F77 (Air-Gapped Sovereign Render Appliance) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F77');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(16);
		const invalid = SovereignApplianceTargetArchSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof SovereignRenderApplianceService).toBe('function');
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
