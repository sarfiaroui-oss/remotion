import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	type R09Batch3Database,
	R09Batch3EntityRepository,
} from '../../core/database/r09_batch3_store';
import type {WorkflowBridgePayload} from './r03_cloudevents_durable_workflow_bridge_schema';

const WORKFLOW_BRIDGE_TABLE = 'remotion_cloudevents_outbox_f13' as const;

export class R03WorkflowBridgeAdapter {
	private readonly repo: R09Batch3EntityRepository<WorkflowBridgePayload>;

	constructor(store: R09Batch3Database) {
		this.repo = new R09Batch3EntityRepository<WorkflowBridgePayload>(
			store,
			WORKFLOW_BRIDGE_TABLE,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<WorkflowBridgePayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<WorkflowBridgePayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<WorkflowBridgePayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<WorkflowBridgePayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: WorkflowBridgePayload;
	}): EntityRecord<WorkflowBridgePayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: WorkflowBridgePayload;
	}): EntityRecord<WorkflowBridgePayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<WorkflowBridgePayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
