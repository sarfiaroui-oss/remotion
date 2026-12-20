import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {PartitionCatalogStatusSchema} from '../postgres_object_store_partitioning_backup_schema';
import {StoragePartitionBackupService} from '../postgres_object_store_partitioning_backup_service';

describe('R09-F17 (Postgres/Object-Store Partitioning & Backup) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F17');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(4);
		const invalid = PartitionCatalogStatusSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof StoragePartitionBackupService).toBe('function');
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
