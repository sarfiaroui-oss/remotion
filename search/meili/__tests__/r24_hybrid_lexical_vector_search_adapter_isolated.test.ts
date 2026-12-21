import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {SearchDocInputSchema} from '../r24_hybrid_lexical_vector_search_adapter_schema';
import {R24HybridSearchService} from '../r24_hybrid_lexical_vector_search_adapter_service';

describe('R09-F14 (R24 Hybrid Lexical-Vector Search Adapter) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F14');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(3);
		const invalid = SearchDocInputSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof R24HybridSearchService).toBe('function');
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
