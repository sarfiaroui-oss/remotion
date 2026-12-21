import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	type R09Batch3Database,
	R09Batch3EntityRepository,
} from '../../core/database/r09_batch3_store';
import type {CiQualitySnapshotPayload} from './automated_contract_load_regression_ci_suite_schema';

export class AutomatedCiSuiteAdapter {
	private readonly repo: R09Batch3EntityRepository<CiQualitySnapshotPayload>;

	constructor(store: R09Batch3Database) {
		this.repo = new R09Batch3EntityRepository<CiQualitySnapshotPayload>(
			store,
			'remotion_ci_quality_snapshots_f15',
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<CiQualitySnapshotPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<CiQualitySnapshotPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<CiQualitySnapshotPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: CiQualitySnapshotPayload;
	}): EntityRecord<CiQualitySnapshotPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: CiQualitySnapshotPayload;
	}): EntityRecord<CiQualitySnapshotPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<CiQualitySnapshotPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
