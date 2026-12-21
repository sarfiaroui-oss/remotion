import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	R09Batch6Database,
	R09Batch6EntityRepository,
} from '../../core/database/r09_batch6_store';
import {
	R09F29_TABLE_NAME,
	type VoiceSessionPayload,
} from './r02_multilingual_tts_r10_voice_command_mode_schema';

export class VoiceSessionRepositoryAdapter {
	private readonly repository: R09Batch6EntityRepository<VoiceSessionPayload>;

	constructor(store: R09Batch6Database) {
		this.repository = new R09Batch6EntityRepository<VoiceSessionPayload>(
			store,
			R09F29_TABLE_NAME,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<VoiceSessionPayload> | null {
		return this.repository.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<VoiceSessionPayload> | null {
		return this.repository.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<VoiceSessionPayload> | null {
		return this.repository.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<VoiceSessionPayload>[] {
		return this.repository.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: VoiceSessionPayload;
	}): EntityRecord<VoiceSessionPayload> {
		return this.repository.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: VoiceSessionPayload;
	}): EntityRecord<VoiceSessionPayload> {
		return this.repository.updateWithOptimisticLock(input);
	}

	softDelete(tenantId: string, id: string): EntityRecord<VoiceSessionPayload> {
		return this.repository.softDelete(tenantId, id);
	}
}
