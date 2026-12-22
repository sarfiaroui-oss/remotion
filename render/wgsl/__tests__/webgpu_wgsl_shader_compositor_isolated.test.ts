import {expect, test} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {ShaderPassNodeSchema} from '../webgpu_wgsl_shader_compositor_schema';
test('registry, empty schema rejection and executable domain', () => {
	const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F41');
	expect(reg?.batch).toBe(9);
	expect(typeof reg?.domain?.().handle).toBe('function');
	expect(ShaderPassNodeSchema.safeParse({}).success).toBe(false);
});
test('migrates the feature database', () => {
	const s = new R09UnifiedDatabase();
	try {
		expect(s.db.query('PRAGMA integrity_check').get()).toEqual({
			integrity_check: 'ok',
		});
	} finally {
		s.close();
	}
});
import {graph, newer} from '../webgpu_wgsl_shader_compositor_adapter';
import {sample} from '../webgpu_wgsl_shader_compositor_schema';
test('rejects arbitrary bindings, cycles, ambiguous outputs, excess resource products and untrusted timing', () => {
	expect(graph(sample).width).toBe(3840);
	for (const patch of [
		{wgslSource: '@group(0) @binding(2) var t: texture_2d<f32>;'},
		{wgslSource: sample.wgslSource + ' // hidden'},
		{passGraph: [{id: 's', dependsOn: ['s']}]},
		{passGraph: [{id: 's', dependsOn: ['a']}]},
		{
			passGraph: [
				{id: 'a', dependsOn: []},
				{id: 'b', dependsOn: []},
			],
		},
		{subFrameSamples: 16},
		{frameRenderMs: 1},
		{shutterAngleDeg: 361},
	])
		expect(() => graph({...sample, ...patch})).toThrow();
});
test('Lamport ties are deterministic even when delivered out of order', () => {
	const a = {lamportClock: 3, clientId: 'bob', opId: 'c', frame: 7};
	expect(newer({...a, lamportClock: 4}, a)).toBe(true);
	expect(newer({...a, clientId: 'amy'}, a)).toBe(false);
	expect(newer({...a, opId: 'd'}, a)).toBe(true);
	expect(newer(a, a)).toBe(false);
});
