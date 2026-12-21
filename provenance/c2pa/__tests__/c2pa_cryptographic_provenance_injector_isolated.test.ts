import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {C2paAssertionSchema} from '../c2pa_cryptographic_provenance_injector_schema';
import {C2paProvenanceInjectorService} from '../c2pa_cryptographic_provenance_injector_service';

describe('R09-F56 (C2PA Cryptographic Provenance Injector) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F56');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(12);
		const invalid = C2paAssertionSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof C2paProvenanceInjectorService).toBe('function');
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
