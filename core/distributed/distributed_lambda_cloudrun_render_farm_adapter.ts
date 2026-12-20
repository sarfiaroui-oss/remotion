import {
	type EntityRecord,
	type R09Batch1Database,
	R09EntityRepository,
} from '../database/r09_batch1_store';
import type {RenderFarmPayload} from './distributed_lambda_cloudrun_render_farm_schema';

export class DistributedRenderFarmAdapter {
	private readonly repo: R09EntityRepository<RenderFarmPayload>;

	constructor(store: R09Batch1Database) {
		this.repo = new R09EntityRepository<RenderFarmPayload>(
			store,
			'remotion_core_f01_state_f01',
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<RenderFarmPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<RenderFarmPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	listActive(tenantId: string, limit = 50): EntityRecord<RenderFarmPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: RenderFarmPayload;
	}): EntityRecord<RenderFarmPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: RenderFarmPayload;
	}): EntityRecord<RenderFarmPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(tenantId: string, id: string): EntityRecord<RenderFarmPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
