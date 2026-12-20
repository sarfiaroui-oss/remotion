import {
	type EntityRecord,
	type R09Batch1Database,
	R09EntityRepository,
} from '../database/r09_batch1_store';
import {type CaptionShaderPayload} from './dynamic_caption_waveform_shaders_schema';

const TABLE_NAME = 'remotion_core_f04_state_f04' as const;

export class DynamicCaptionWaveformAdapter {
	private readonly repo: R09EntityRepository<CaptionShaderPayload>;

	constructor(store: R09Batch1Database) {
		this.repo = new R09EntityRepository<CaptionShaderPayload>(
			store,
			TABLE_NAME,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<CaptionShaderPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<CaptionShaderPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<CaptionShaderPayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<CaptionShaderPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: CaptionShaderPayload;
	}): EntityRecord<CaptionShaderPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: CaptionShaderPayload;
	}): EntityRecord<CaptionShaderPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(tenantId: string, id: string): EntityRecord<CaptionShaderPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
