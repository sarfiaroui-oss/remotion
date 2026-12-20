import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	type R09Batch4Database,
	R09Batch4EntityRepository,
} from '../../core/database/r09_batch4_store';
import type {PartitionCatalogPayload} from './postgres_object_store_partitioning_backup_schema';

const PARTITION_CATALOG_TABLE =
	'remotion_storage_partition_catalog_f17' as const;

export class StoragePartitionBackupAdapter {
	private readonly repo: R09Batch4EntityRepository<PartitionCatalogPayload>;

	constructor(store: R09Batch4Database) {
		this.repo = new R09Batch4EntityRepository<PartitionCatalogPayload>(
			store,
			PARTITION_CATALOG_TABLE,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<PartitionCatalogPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<PartitionCatalogPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<PartitionCatalogPayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<PartitionCatalogPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: PartitionCatalogPayload;
	}): EntityRecord<PartitionCatalogPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: PartitionCatalogPayload;
	}): EntityRecord<PartitionCatalogPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<PartitionCatalogPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
