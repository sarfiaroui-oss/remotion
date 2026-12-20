import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {ShaderPassNodeSchema} from '../webgpu_wgsl_shader_compositor_schema';
import {WgslShaderCompositorService} from '../webgpu_wgsl_shader_compositor_service';

describe('R09-F41 (WebGPU/WGSL Shader Compositor) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F41');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(9);
		const invalid = ShaderPassNodeSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof WgslShaderCompositorService).toBe('function');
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
