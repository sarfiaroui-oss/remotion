import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	R09Batch9Database,
	R09Batch9EntityRepository,
} from '../../core/database/r09_batch9_store';
import type {LambdaGpuRoutePayload} from './multi_region_lambda_gpu_edge_router_schema';

export const R09F44_TABLE_NAME = 'remotion_lambda_gpu_edge_routes_f44' as const;

export class LambdaGpuRouteRepositoryAdapter {
	private readonly repo: R09Batch9EntityRepository<LambdaGpuRoutePayload>;

	constructor(store: R09Batch9Database) {
		this.repo = new R09Batch9EntityRepository<LambdaGpuRoutePayload>(
			store,
			R09F44_TABLE_NAME,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<LambdaGpuRoutePayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<LambdaGpuRoutePayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<LambdaGpuRoutePayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<LambdaGpuRoutePayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: LambdaGpuRoutePayload;
	}): EntityRecord<LambdaGpuRoutePayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: LambdaGpuRoutePayload;
	}): EntityRecord<LambdaGpuRoutePayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<LambdaGpuRoutePayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
