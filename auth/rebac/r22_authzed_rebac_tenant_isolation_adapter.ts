import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	type R09Batch2Database,
	R09Batch2EntityRepository,
} from '../../core/database/r09_batch2_store';
import type {RebacPolicyPayload} from './r22_authzed_rebac_tenant_isolation_schema';

export class R22RebacTenantIsolationAdapter {
	private readonly repo: R09Batch2EntityRepository<RebacPolicyPayload>;

	constructor(store: R09Batch2Database) {
		this.repo = new R09Batch2EntityRepository<RebacPolicyPayload>(
			store,
			'remotion_reliability_incidents_f09',
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<RebacPolicyPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<RebacPolicyPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	listActive(tenantId: string, limit = 50): EntityRecord<RebacPolicyPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: RebacPolicyPayload;
	}): EntityRecord<RebacPolicyPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: RebacPolicyPayload;
	}): EntityRecord<RebacPolicyPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(tenantId: string, id: string): EntityRecord<RebacPolicyPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
