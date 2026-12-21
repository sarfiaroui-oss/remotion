import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	type R09Batch3Database,
	R09Batch3EntityRepository,
} from '../../core/database/r09_batch3_store';
import type {HybridSearchPayload} from './r24_hybrid_lexical_vector_search_adapter_schema';

export const R09F14_TABLE_NAME =
	'remotion_search_sync_checkpoints_f14' as const;

export class R24HybridSearchRepositoryAdapter {
	private readonly repo: R09Batch3EntityRepository<HybridSearchPayload>;

	constructor(store: R09Batch3Database) {
		this.repo = new R09Batch3EntityRepository<HybridSearchPayload>(
			store,
			R09F14_TABLE_NAME,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<HybridSearchPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<HybridSearchPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<HybridSearchPayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<HybridSearchPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: HybridSearchPayload;
	}): EntityRecord<HybridSearchPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: HybridSearchPayload;
	}): EntityRecord<HybridSearchPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(tenantId: string, id: string): EntityRecord<HybridSearchPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
