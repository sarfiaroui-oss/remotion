import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	R09Batch9Database,
	R09Batch9EntityRepository,
} from '../../core/database/r09_batch9_store';
import type {FrameDeltaCachePayload} from './speculative_frame_delta_cache_schema';

export const R09F42_TABLE_NAME =
	'remotion_frame_delta_merkle_cache_f42' as const;

export class FrameDeltaCacheRepositoryAdapter {
	private readonly repo: R09Batch9EntityRepository<FrameDeltaCachePayload>;

	constructor(store: R09Batch9Database) {
		this.repo = new R09Batch9EntityRepository<FrameDeltaCachePayload>(
			store,
			R09F42_TABLE_NAME,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<FrameDeltaCachePayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<FrameDeltaCachePayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<FrameDeltaCachePayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<FrameDeltaCachePayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: FrameDeltaCachePayload;
	}): EntityRecord<FrameDeltaCachePayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: FrameDeltaCachePayload;
	}): EntityRecord<FrameDeltaCachePayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<FrameDeltaCachePayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
