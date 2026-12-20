import type {EntityRecord} from '../../../core/database/r09_batch1_store';
import {
	R09Batch8Database,
	R09Batch8EntityRepository,
} from '../../../core/database/r09_batch8_store';
import type {DesktopSyncPayload} from './standalone_desktop_application_schema';

export const DESKTOP_SYNC_STATE_TABLE =
	'remotion_desktop_sync_state_f39' as const;

export class DesktopSyncStateSqliteAdapter {
	private readonly repo: R09Batch8EntityRepository<DesktopSyncPayload>;

	constructor(store: R09Batch8Database) {
		this.repo = new R09Batch8EntityRepository<DesktopSyncPayload>(
			store,
			DESKTOP_SYNC_STATE_TABLE,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<DesktopSyncPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<DesktopSyncPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<DesktopSyncPayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(tenantId: string, limit = 50): EntityRecord<DesktopSyncPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: DesktopSyncPayload;
	}): EntityRecord<DesktopSyncPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: DesktopSyncPayload;
	}): EntityRecord<DesktopSyncPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(tenantId: string, id: string): EntityRecord<DesktopSyncPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
