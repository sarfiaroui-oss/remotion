import type {EntityRecord} from '../database/r09_batch1_store';
import {
	type R09Batch2Database,
	R09Batch2EntityRepository,
} from '../database/r09_batch2_store';
import type {PlayerSdkPayload} from './interactive_browser_player_sdk_schema';

const TABLE_NAME = 'remotion_core_f07_state_f07' as const;

export class InteractiveBrowserPlayerSdkAdapter {
	private readonly repo: R09Batch2EntityRepository<PlayerSdkPayload>;

	constructor(store: R09Batch2Database) {
		this.repo = new R09Batch2EntityRepository<PlayerSdkPayload>(
			store,
			TABLE_NAME,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<PlayerSdkPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<PlayerSdkPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<PlayerSdkPayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(tenantId: string, limit = 50): EntityRecord<PlayerSdkPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: PlayerSdkPayload;
	}): EntityRecord<PlayerSdkPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: PlayerSdkPayload;
	}): EntityRecord<PlayerSdkPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(tenantId: string, id: string): EntityRecord<PlayerSdkPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
