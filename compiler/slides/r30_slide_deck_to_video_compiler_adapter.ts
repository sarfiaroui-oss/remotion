import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	R09Batch10Database,
	R09Batch10EntityRepository,
} from '../../core/database/r09_batch10_store';
import type {SlideDeckCompilePayload} from './r30_slide_deck_to_video_compiler_schema';

export const R09F48_TABLE_NAME =
	'remotion_slide_deck_compilations_f48' as const;

export class SlideDeckToVideoCompilerRepositoryAdapter {
	private readonly repo: R09Batch10EntityRepository<SlideDeckCompilePayload>;

	constructor(store: R09Batch10Database) {
		this.repo = new R09Batch10EntityRepository<SlideDeckCompilePayload>(
			store,
			R09F48_TABLE_NAME,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<SlideDeckCompilePayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<SlideDeckCompilePayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<SlideDeckCompilePayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<SlideDeckCompilePayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: SlideDeckCompilePayload;
	}): EntityRecord<SlideDeckCompilePayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: SlideDeckCompilePayload;
	}): EntityRecord<SlideDeckCompilePayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<SlideDeckCompilePayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
