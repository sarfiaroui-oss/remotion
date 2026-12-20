import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	type R09Batch2Database,
	R09Batch2EntityRepository,
} from '../../core/database/r09_batch2_store';
import type {AiRoutingTracePayload} from './r38_unified_ai_router_dlp_guardrails_schema';

export class R38UnifiedAiRouterAdapter {
	private readonly repo: R09Batch2EntityRepository<AiRoutingTracePayload>;

	constructor(store: R09Batch2Database) {
		this.repo = new R09Batch2EntityRepository<AiRoutingTracePayload>(
			store,
			'remotion_ai_routing_traces_f10',
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<AiRoutingTracePayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<AiRoutingTracePayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<AiRoutingTracePayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: AiRoutingTracePayload;
	}): EntityRecord<AiRoutingTracePayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: AiRoutingTracePayload;
	}): EntityRecord<AiRoutingTracePayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<AiRoutingTracePayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
