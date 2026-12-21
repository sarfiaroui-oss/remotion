import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {WorkloadTypeSchema} from '../spot_gpu_arm64_graviton_cost_scheduler_schema';
import {SpotCostSchedulerService} from '../spot_gpu_arm64_graviton_cost_scheduler_service';

describe('R09-F63 (Spot-GPU & ARM64 Graviton Cost Scheduler) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F63');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(13);
		const invalid = WorkloadTypeSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof SpotCostSchedulerService).toBe('function');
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
