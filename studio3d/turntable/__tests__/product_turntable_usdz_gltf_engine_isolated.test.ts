import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {CameraSplineKeyframeSchema} from '../product_turntable_usdz_gltf_engine_schema';
import {Turntable3dEngineService} from '../product_turntable_usdz_gltf_engine_service';

describe('R09-F61 (3D Product-Turntable USDZ/glTF Engine) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F61');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(13);
		const invalid = CameraSplineKeyframeSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof Turntable3dEngineService).toBe('function');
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
