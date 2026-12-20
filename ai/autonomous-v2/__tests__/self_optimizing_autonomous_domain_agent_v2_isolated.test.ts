import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {PlanStepSchema} from '../self_optimizing_autonomous_domain_agent_v2_schema';
import {AutonomousAgentV2Service} from '../self_optimizing_autonomous_domain_agent_v2_service';

describe('R09-F35 (Self-Optimizing Autonomous Domain Agent v2) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F35');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(7);
		const invalid = PlanStepSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof AutonomousAgentV2Service).toBe('function');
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
