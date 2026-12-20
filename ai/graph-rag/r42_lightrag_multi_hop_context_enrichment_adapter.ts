import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	type R09Batch6Database,
	R09Batch6EntityRepository,
} from '../../core/database/r09_batch6_store';
import type {GraphEnrichmentPayload} from './r42_lightrag_multi_hop_context_enrichment_schema';

export class R42LightRagGraphAdapter {
	private readonly repo: R09Batch6EntityRepository<GraphEnrichmentPayload>;

	constructor(store: R09Batch6Database) {
		this.repo = new R09Batch6EntityRepository<GraphEnrichmentPayload>(
			store,
			'remotion_graph_sync_entities_f28',
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<GraphEnrichmentPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<GraphEnrichmentPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<GraphEnrichmentPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: GraphEnrichmentPayload;
	}): EntityRecord<GraphEnrichmentPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: GraphEnrichmentPayload;
	}): EntityRecord<GraphEnrichmentPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<GraphEnrichmentPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
