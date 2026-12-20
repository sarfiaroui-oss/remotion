import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	type R09Batch11Database,
	R09Batch11EntityRepository,
} from '../../core/database/r09_batch11_store';
import type {CrmPersonalizationFarmPayload} from './crm_hyper_personalization_farm_schema';

export class CrmPersonalizationFarmAdapter {
	private readonly repo: R09Batch11EntityRepository<CrmPersonalizationFarmPayload>;

	constructor(store: R09Batch11Database) {
		this.repo = new R09Batch11EntityRepository<CrmPersonalizationFarmPayload>(
			store,
			'remotion_crm_personalization_farms_f51',
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<CrmPersonalizationFarmPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<CrmPersonalizationFarmPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<CrmPersonalizationFarmPayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<CrmPersonalizationFarmPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: CrmPersonalizationFarmPayload;
	}): EntityRecord<CrmPersonalizationFarmPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: CrmPersonalizationFarmPayload;
	}): EntityRecord<CrmPersonalizationFarmPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<CrmPersonalizationFarmPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
