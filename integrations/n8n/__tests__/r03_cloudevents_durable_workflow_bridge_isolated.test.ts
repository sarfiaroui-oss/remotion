import {expect, test} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {WorkflowBridgeStatusSchema} from '../r03_cloudevents_durable_workflow_bridge_schema';
test('registry, empty schema rejection and executable domain', () => {
	const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F13');
	expect(reg?.batch).toBe(3);
	expect(typeof reg?.domain?.().handle).toBe('function');
	expect(WorkflowBridgeStatusSchema.safeParse({}).success).toBe(false);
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
import {pin} from '../r03_cloudevents_durable_workflow_bridge_adapter';
import {
	CreateWorkflowBridgeInputSchema,
	sample,
} from '../r03_cloudevents_durable_workflow_bridge_schema';
test('rejects duplicate source keys, private DNS answers and changes on re-resolution', () => {
	expect(pin(['8.8.8.8'])).toBe('8.8.8.8');
	for (const ip of [
		'127.0.0.1',
		'0.0.0.0',
		'::1',
		'169.254.169.254',
		'10.0.0.1',
		'100.64.0.1',
		'172.16.0.1',
		'192.168.0.2',
	])
		expect(() => pin(['8.8.8.8', ip])).toThrow();
	expect(() => pin([])).toThrow();
	expect(
		CreateWorkflowBridgeInputSchema.safeParse({
			...sample,
			events: [...sample.events, ...sample.events],
		}).success,
	).toBe(false);
});
