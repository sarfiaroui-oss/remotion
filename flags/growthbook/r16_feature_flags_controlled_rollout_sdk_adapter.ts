import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	type R09Batch5Database,
	R09Batch5EntityRepository,
} from '../../core/database/r09_batch5_store';
import {
	type FeatureFlagAssignmentPayload,
	R09F25_TABLE,
} from './r16_feature_flags_controlled_rollout_sdk_schema';

export class FeatureFlagAssignmentAdapter {
	private readonly repository: R09Batch5EntityRepository<FeatureFlagAssignmentPayload>;

	constructor(store: R09Batch5Database) {
		this.repository =
			new R09Batch5EntityRepository<FeatureFlagAssignmentPayload>(
				store,
				R09F25_TABLE,
			);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<FeatureFlagAssignmentPayload> | null {
		return this.repository.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<FeatureFlagAssignmentPayload> | null {
		return this.repository.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<FeatureFlagAssignmentPayload> | null {
		return this.repository.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<FeatureFlagAssignmentPayload>[] {
		return this.repository.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: FeatureFlagAssignmentPayload;
	}): EntityRecord<FeatureFlagAssignmentPayload> {
		return this.repository.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: FeatureFlagAssignmentPayload;
	}): EntityRecord<FeatureFlagAssignmentPayload> {
		return this.repository.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<FeatureFlagAssignmentPayload> {
		return this.repository.softDelete(tenantId, id);
	}
}
