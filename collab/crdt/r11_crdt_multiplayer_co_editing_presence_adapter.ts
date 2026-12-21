import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	type R09Batch5Database,
	R09Batch5EntityRepository,
} from '../../core/database/r09_batch5_store';
import type {CrdtSnapshotPayload} from './r11_crdt_multiplayer_co_editing_presence_schema';

export class R11CrdtMultiplayerAdapter {
	private readonly repo: R09Batch5EntityRepository<CrdtSnapshotPayload>;

	constructor(store: R09Batch5Database) {
		this.repo = new R09Batch5EntityRepository<CrdtSnapshotPayload>(
			store,
			'remotion_collab_crdt_snapshots_f22',
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<CrdtSnapshotPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<CrdtSnapshotPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<CrdtSnapshotPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: CrdtSnapshotPayload;
	}): EntityRecord<CrdtSnapshotPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: CrdtSnapshotPayload;
	}): EntityRecord<CrdtSnapshotPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(tenantId: string, id: string): EntityRecord<CrdtSnapshotPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
