import {expect, test} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {RenderDagStageSchema} from '../distributed_lambda_cloudrun_render_farm_schema';
test('registry, empty schema rejection and executable domain', () => {
	const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F01');
	expect(reg?.batch).toBe(1);
	expect(typeof reg?.domain?.().handle).toBe('function');
	expect(RenderDagStageSchema.safeParse({}).success).toBe(false);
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
import {plan, sample} from '../distributed_lambda_cloudrun_render_farm_schema';
test('validates inclusive coverage, stages, bounds, cycles and pinned placement', () => {
	expect(plan(sample).chunks.map((x) => [x.frameStart, x.frameEnd])).toEqual([
		[0, 15],
		[16, 29],
	]);
	for (const change of [
		{frameStart: 1},
		{frameEnd: 30},
		{dependsOn: ['main']},
		{dependsOn: ['unknown']},
		{frameStart: 29, frameEnd: 4},
	]) {
		expect(() =>
			plan({...sample, stages: [{...sample.stages[0], ...change}]}),
		).toThrow();
	}
	for (const patch of [
		{geoPin: 'IN'},
		{
			totalFrames: 100000,
			framesPerChunk: 1,
			stages: [{...sample.stages[0], frameEnd: 99999}],
		},
		{simulateProviderOutage: true},
	])
		expect(() => plan({...sample, ...patch})).toThrow();
});
