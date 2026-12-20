import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	R09Batch8Database,
	R09Batch8EntityRepository,
} from '../../core/database/r09_batch8_store';
import type {FederationLinkPayload} from './cross_org_federated_sharing_data_marketplace_schema';

export const R09F37_TABLE_NAME =
	'remotion_ecosystem_federation_links_f37' as const;

export class FederationLinkRepositoryAdapter {
	private readonly repo: R09Batch8EntityRepository<FederationLinkPayload>;

	constructor(store: R09Batch8Database) {
		this.repo = new R09Batch8EntityRepository<FederationLinkPayload>(
			store,
			R09F37_TABLE_NAME,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<FederationLinkPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<FederationLinkPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<FederationLinkPayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<FederationLinkPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: FederationLinkPayload;
	}): EntityRecord<FederationLinkPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: FederationLinkPayload;
	}): EntityRecord<FederationLinkPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<FederationLinkPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
