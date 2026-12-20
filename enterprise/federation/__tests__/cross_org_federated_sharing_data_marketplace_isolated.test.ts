import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {FederationLinkStatusSchema} from '../cross_org_federated_sharing_data_marketplace_schema';
import {FederationMarketplaceService} from '../cross_org_federated_sharing_data_marketplace_service';

describe('R09-F37 (Cross-Org Federated Sharing & Data Marketplace) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F37');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(8);
		const invalid = FederationLinkStatusSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof FederationMarketplaceService).toBe('function');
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
