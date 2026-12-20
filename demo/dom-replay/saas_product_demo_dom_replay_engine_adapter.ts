import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	type R09Batch11Database,
	R09Batch11EntityRepository,
} from '../../core/database/r09_batch11_store';
import type {DomReplayDemoPayload} from './saas_product_demo_dom_replay_engine_schema';

export class DomReplayEngineAdapter {
	private readonly repo: R09Batch11EntityRepository<DomReplayDemoPayload>;

	constructor(store: R09Batch11Database) {
		this.repo = new R09Batch11EntityRepository<DomReplayDemoPayload>(
			store,
			'remotion_dom_replay_demos_f54',
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<DomReplayDemoPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<DomReplayDemoPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<DomReplayDemoPayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<DomReplayDemoPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: DomReplayDemoPayload;
	}): EntityRecord<DomReplayDemoPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: DomReplayDemoPayload;
	}): EntityRecord<DomReplayDemoPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(tenantId: string, id: string): EntityRecord<DomReplayDemoPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
