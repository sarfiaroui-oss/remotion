import {type EntityRecord} from '../../core/database/r09_batch1_store';
import {
	R09Batch4Database,
	R09Batch4EntityRepository,
} from '../../core/database/r09_batch4_store';
import {type SdkGrantPayload} from './frozen_v1_0_openapi_grpc_typed_client_sdks_schema';

export const R09F16_TABLE_NAME = 'remotion_api_key_grants_f16' as const;

export class FrozenSdkContractRepositoryAdapter {
	private readonly repository: R09Batch4EntityRepository<SdkGrantPayload>;

	constructor(store: R09Batch4Database) {
		this.repository = new R09Batch4EntityRepository<SdkGrantPayload>(
			store,
			R09F16_TABLE_NAME,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<SdkGrantPayload> | null {
		return this.repository.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<SdkGrantPayload> | null {
		return this.repository.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<SdkGrantPayload> | null {
		return this.repository.getRawById(id);
	}

	listActive(tenantId: string, limit = 50): EntityRecord<SdkGrantPayload>[] {
		return this.repository.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: SdkGrantPayload;
	}): EntityRecord<SdkGrantPayload> {
		return this.repository.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: SdkGrantPayload;
	}): EntityRecord<SdkGrantPayload> {
		return this.repository.updateWithOptimisticLock(input);
	}

	softDelete(tenantId: string, id: string): EntityRecord<SdkGrantPayload> {
		return this.repository.softDelete(tenantId, id);
	}
}
