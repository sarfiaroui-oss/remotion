import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	R09Batch10Database,
	R09Batch10EntityRepository,
} from '../../core/database/r09_batch10_store';
import type {BrollAlphaBridgePayload} from './r17_generative_b_roll_alpha_bridge_schema';

export const R09F47_TABLE_NAME = 'remotion_broll_alpha_bridges_f47' as const;

export class BrollAlphaBridgeRepositoryAdapter {
	private readonly repo: R09Batch10EntityRepository<BrollAlphaBridgePayload>;

	constructor(store: R09Batch10Database) {
		this.repo = new R09Batch10EntityRepository<BrollAlphaBridgePayload>(
			store,
			R09F47_TABLE_NAME,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<BrollAlphaBridgePayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<BrollAlphaBridgePayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<BrollAlphaBridgePayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<BrollAlphaBridgePayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: BrollAlphaBridgePayload;
	}): EntityRecord<BrollAlphaBridgePayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: BrollAlphaBridgePayload;
	}): EntityRecord<BrollAlphaBridgePayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<BrollAlphaBridgePayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
