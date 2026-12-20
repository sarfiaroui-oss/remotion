import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	type R09Batch7Database,
	R09Batch7EntityRepository,
} from '../../core/database/r09_batch7_store';
import type {AutonomousAgentRunPayload} from './self_optimizing_autonomous_domain_agent_v2_schema';

export class AutonomousAgentV2Adapter {
	private readonly repo: R09Batch7EntityRepository<AutonomousAgentRunPayload>;

	constructor(store: R09Batch7Database) {
		this.repo = new R09Batch7EntityRepository<AutonomousAgentRunPayload>(
			store,
			'remotion_autonomous_agent_runs_f35',
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<AutonomousAgentRunPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<AutonomousAgentRunPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<AutonomousAgentRunPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: AutonomousAgentRunPayload;
	}): EntityRecord<AutonomousAgentRunPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: AutonomousAgentRunPayload;
	}): EntityRecord<AutonomousAgentRunPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<AutonomousAgentRunPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
