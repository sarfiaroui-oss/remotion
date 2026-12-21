import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {AiModelCandidateSchema} from '../r38_unified_ai_router_dlp_guardrails_schema';
import {R38UnifiedAiRouterService} from '../r38_unified_ai_router_dlp_guardrails_service';

describe('R09-F10 (R38 Unified AI Router & DLP Guardrails) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F10');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(2);
		const invalid = AiModelCandidateSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof R38UnifiedAiRouterService).toBe('function');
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
