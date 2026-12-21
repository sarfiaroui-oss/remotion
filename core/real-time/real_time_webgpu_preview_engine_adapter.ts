import {
	type EntityRecord,
	type R09Batch1Database,
	R09EntityRepository,
} from '../database/r09_batch1_store';
import type {PreviewSessionPayload} from './real_time_webgpu_preview_engine_schema';

export const R09F03_TABLE = 'remotion_core_f03_state_f03' as const;

export class WebGpuPreviewEngineRepositoryAdapter {
	private readonly repo: R09EntityRepository<PreviewSessionPayload>;

	constructor(store: R09Batch1Database) {
		this.repo = new R09EntityRepository<PreviewSessionPayload>(
			store,
			R09F03_TABLE,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<PreviewSessionPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<PreviewSessionPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<PreviewSessionPayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<PreviewSessionPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: PreviewSessionPayload;
	}): EntityRecord<PreviewSessionPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: PreviewSessionPayload;
	}): EntityRecord<PreviewSessionPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<PreviewSessionPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
