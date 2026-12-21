import type {EntityRecord} from '../database/r09_batch1_store';
import {
	type R09Batch2Database,
	R09Batch2EntityRepository,
} from '../database/r09_batch2_store';
import type {VisualRegressionPayload} from './ci_golden_frame_visual_regression_schema';

export const R09F08_TABLE_NAME = 'remotion_core_f08_state_f08' as const;

export class CiGoldenFrameVisualRegressionAdapter {
	private readonly repo: R09Batch2EntityRepository<VisualRegressionPayload>;

	constructor(store: R09Batch2Database) {
		this.repo = new R09Batch2EntityRepository<VisualRegressionPayload>(
			store,
			R09F08_TABLE_NAME,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<VisualRegressionPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<VisualRegressionPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<VisualRegressionPayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<VisualRegressionPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: VisualRegressionPayload;
	}): EntityRecord<VisualRegressionPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: VisualRegressionPayload;
	}): EntityRecord<VisualRegressionPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<VisualRegressionPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
