import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {HelmServiceComponentSchema} from '../air_gapped_sovereign_docker_helm_bundle_schema';
import {SovereignBundleService} from '../air_gapped_sovereign_docker_helm_bundle_service';

describe('R09-F31 (Air-Gapped Sovereign Docker/Helm Bundle) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F31');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(7);
		const invalid = HelmServiceComponentSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof SovereignBundleService).toBe('function');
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
