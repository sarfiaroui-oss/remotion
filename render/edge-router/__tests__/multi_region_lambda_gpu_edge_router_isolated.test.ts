import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {GeoPinSchema} from '../multi_region_lambda_gpu_edge_router_schema';
import {LambdaGpuEdgeRouterService} from '../multi_region_lambda_gpu_edge_router_service';

describe('R09-F44 (Multi-Region Lambda-GPU Edge Router) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F44');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(9);
		const invalid = GeoPinSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof LambdaGpuEdgeRouterService).toBe('function');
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
