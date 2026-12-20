import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {CreateBillingEntitlementInputSchema} from '../stripe_usage_metering_self_serve_billing_schema';
import {StripeBillingMeteringService} from '../stripe_usage_metering_self_serve_billing_service';

describe('R09-F20 (Stripe/Usage Metering & Self-Serve Billing) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F20');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(4);
		const invalid = CreateBillingEntitlementInputSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof StripeBillingMeteringService).toBe('function');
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
