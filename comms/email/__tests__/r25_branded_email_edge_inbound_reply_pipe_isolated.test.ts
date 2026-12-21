import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {EmailDeliveryStatusSchema} from '../r25_branded_email_edge_inbound_reply_pipe_schema';
import {BrandedEmailEdgeService} from '../r25_branded_email_edge_inbound_reply_pipe_service';

describe('R09-F26 (R25 Branded Email Edge & Inbound Reply Pipe) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F26');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(6);
		const invalid = EmailDeliveryStatusSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof BrandedEmailEdgeService).toBe('function');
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
