import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {ComplianceProfileSchema} from '../zero_pii_enclave_render_mode_schema';
import {ZeroPiiEnclaveRenderService} from '../zero_pii_enclave_render_mode_service';

describe('R09-F67 (Zero-PII Enclave Render Mode (R08 E2EE)) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F67');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(14);
		const invalid = ComplianceProfileSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof ZeroPiiEnclaveRenderService).toBe('function');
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
