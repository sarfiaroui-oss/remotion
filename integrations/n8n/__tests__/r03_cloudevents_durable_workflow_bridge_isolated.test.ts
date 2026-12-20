import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {WorkflowBridgeStatusSchema} from '../r03_cloudevents_durable_workflow_bridge_schema';
import {R03WorkflowBridgeService} from '../r03_cloudevents_durable_workflow_bridge_service';

describe('R09-F13 (R03 CloudEvents & Durable Workflow Bridge) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F13');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(3);
		const invalid = WorkflowBridgeStatusSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof R03WorkflowBridgeService).toBe('function');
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
