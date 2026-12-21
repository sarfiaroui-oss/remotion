import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	R09Batch10Database,
	R09Batch10EntityRepository,
} from '../../core/database/r09_batch10_store';
import type {LiveStreamRendererPayload} from './live_data_binding_stream_renderer_schema';

export const R09F49_TABLE_NAME = 'remotion_live_stream_renderers_f49' as const;

export class LiveStreamRendererRepositoryAdapter {
	private readonly repo: R09Batch10EntityRepository<LiveStreamRendererPayload>;

	constructor(store: R09Batch10Database) {
		this.repo = new R09Batch10EntityRepository<LiveStreamRendererPayload>(
			store,
			R09F49_TABLE_NAME,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<LiveStreamRendererPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<LiveStreamRendererPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<LiveStreamRendererPayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<LiveStreamRendererPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: LiveStreamRendererPayload;
	}): EntityRecord<LiveStreamRendererPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: LiveStreamRendererPayload;
	}): EntityRecord<LiveStreamRendererPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<LiveStreamRendererPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
