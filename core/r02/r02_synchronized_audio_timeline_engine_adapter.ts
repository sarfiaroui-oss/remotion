import type {EntityRecord} from '../database/r09_batch1_store';
import {
	type R09Batch2Database,
	R09Batch2EntityRepository,
} from '../database/r09_batch2_store';
import type {AudioTimelinePayload} from './r02_synchronized_audio_timeline_engine_schema';

const AUDIO_TIMELINE_TABLE = 'remotion_core_f06_state_f06' as const;

export class SynchronizedAudioTimelineAdapter {
	private readonly repo: R09Batch2EntityRepository<AudioTimelinePayload>;

	constructor(store: R09Batch2Database) {
		this.repo = new R09Batch2EntityRepository<AudioTimelinePayload>(
			store,
			AUDIO_TIMELINE_TABLE,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<AudioTimelinePayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<AudioTimelinePayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<AudioTimelinePayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<AudioTimelinePayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: AudioTimelinePayload;
	}): EntityRecord<AudioTimelinePayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: AudioTimelinePayload;
	}): EntityRecord<AudioTimelinePayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(tenantId: string, id: string): EntityRecord<AudioTimelinePayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
