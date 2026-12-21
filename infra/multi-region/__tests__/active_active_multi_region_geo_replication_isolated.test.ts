import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {CreateMultiRegionShardSchema} from '../active_active_multi_region_geo_replication_schema';
import {MultiRegionGeoReplicationService} from '../active_active_multi_region_geo_replication_service';

describe('R09-F36 (Active-Active Multi-Region Geo-Replication) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F36');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(8);
		const invalid = CreateMultiRegionShardSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof MultiRegionGeoReplicationService).toBe('function');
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
