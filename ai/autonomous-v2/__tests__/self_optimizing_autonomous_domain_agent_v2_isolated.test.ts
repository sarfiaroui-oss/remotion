import {expect, test} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {PlanStepSchema} from '../self_optimizing_autonomous_domain_agent_v2_schema';
test('registry, empty schema rejection and executable domain', () => {
	const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F35');
	expect(reg?.batch).toBe(7);
	expect(typeof reg?.domain?.().handle).toBe('function');
	expect(PlanStepSchema.safeParse({}).success).toBe(false);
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
import {
	bind,
	request,
	sample,
	localPlan,
} from '../self_optimizing_autonomous_domain_agent_v2_schema';
test('ordered plan, root validation, cycles, denied actions, hard iteration and cost bounds', () => {
	const input = request.parse(sample);
	expect(bind([...localPlan].reverse(), 'u', input).order).toEqual(localPlan);
	for (const bad of [
		[{...localPlan[0], dependsOn: ['board']}],
		[localPlan[1]],
		[{...localPlan[0], action: 'shell'}],
	])
		expect(() => bind(bad, 'u', input)).toThrow();
	expect(() => bind(localPlan, 'u', {...input, maxIterations: 2})).toThrow();
	expect(() => bind(localPlan, 'u', {...input, budgetCents: 5})).toThrow();
	expect(
		request.safeParse({...sample, storyboard540pApproved: true}).success,
	).toBe(false);
});
