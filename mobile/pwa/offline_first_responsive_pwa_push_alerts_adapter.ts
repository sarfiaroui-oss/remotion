import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	R09Batch7Database,
	R09Batch7EntityRepository,
} from '../../core/database/r09_batch7_store';
import type {MobileSyncCursorPayload} from './offline_first_responsive_pwa_push_alerts_schema';

export const MOBILE_SYNC_CURSORS_TABLE =
	'remotion_mobile_sync_cursors_f34' as const;

export class MobileSyncCursorSqliteAdapter {
	private readonly repo: R09Batch7EntityRepository<MobileSyncCursorPayload>;

	constructor(store: R09Batch7Database) {
		this.repo = new R09Batch7EntityRepository<MobileSyncCursorPayload>(
			store,
			MOBILE_SYNC_CURSORS_TABLE,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<MobileSyncCursorPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<MobileSyncCursorPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<MobileSyncCursorPayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<MobileSyncCursorPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: MobileSyncCursorPayload;
	}): EntityRecord<MobileSyncCursorPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: MobileSyncCursorPayload;
	}): EntityRecord<MobileSyncCursorPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<MobileSyncCursorPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
