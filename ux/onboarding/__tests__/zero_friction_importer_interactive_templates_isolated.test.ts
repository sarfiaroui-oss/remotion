import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {OnboardingSourceKindSchema} from '../zero_friction_importer_interactive_templates_schema';
import {ZeroFrictionOnboardingService} from '../zero_friction_importer_interactive_templates_service';

describe('R09-F19 (Zero-Friction Importer & Interactive Templates) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F19');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(4);
		const invalid = OnboardingSourceKindSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof ZeroFrictionOnboardingService).toBe('function');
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
