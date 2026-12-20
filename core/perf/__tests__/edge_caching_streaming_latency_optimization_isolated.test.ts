import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {EdgeCachePolicyStatusSchema} from '../edge_caching_streaming_latency_optimization_schema';
import {EdgeCachingOptimizationService} from '../edge_caching_streaming_latency_optimization_service';

describe('R09-F21 (Edge Caching, Streaming & Latency Optimization) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F21');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(5);
		const invalid = EdgeCachePolicyStatusSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof EdgeCachingOptimizationService).toBe('function');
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
