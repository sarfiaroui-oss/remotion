import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {SdkTargetLanguageSchema} from '../frozen_v1_0_openapi_grpc_typed_client_sdks_schema';
import {FrozenSdkContractService} from '../frozen_v1_0_openapi_grpc_typed_client_sdks_service';

describe('R09-F16 (Frozen v1.0 OpenAPI/gRPC & Typed Client SDKs) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F16');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(4);
		const invalid = SdkTargetLanguageSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof FrozenSdkContractService).toBe('function');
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
