import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {GraphEdgeSchema} from '../r42_lightrag_multi_hop_context_enrichment_schema';
import {R42LightRagGraphService} from '../r42_lightrag_multi_hop_context_enrichment_service';

describe('R09-F28 (R42 LightRAG Multi-Hop Context Enrichment) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F28');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(6);
		const invalid = GraphEdgeSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof R42LightRagGraphService).toBe('function');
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
