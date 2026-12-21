import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	R09Batch5Database,
	R09Batch5EntityRepository,
} from '../../core/database/r09_batch5_store';
import type {EdgeCachePolicyPayload} from './edge_caching_streaming_latency_optimization_schema';

export const R09F21_TABLE_NAME = 'remotion_perf_benchmark_runs_f21' as const;

export class EdgeCachingPolicyAdapter {
	private readonly repo: R09Batch5EntityRepository<EdgeCachePolicyPayload>;

	constructor(store: R09Batch5Database) {
		this.repo = new R09Batch5EntityRepository<EdgeCachePolicyPayload>(
			store,
			R09F21_TABLE_NAME,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<EdgeCachePolicyPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<EdgeCachePolicyPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<EdgeCachePolicyPayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<EdgeCachePolicyPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: EdgeCachePolicyPayload;
	}): EntityRecord<EdgeCachePolicyPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: EdgeCachePolicyPayload;
	}): EntityRecord<EdgeCachePolicyPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<EdgeCachePolicyPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
