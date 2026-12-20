import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	type R09Batch4Database,
	R09Batch4EntityRepository,
} from '../../core/database/r09_batch4_store';
import type {BillingEntitlementPayload} from './stripe_usage_metering_self_serve_billing_schema';

export class StripeBillingMeteringAdapter {
	private readonly repo: R09Batch4EntityRepository<BillingEntitlementPayload>;

	constructor(store: R09Batch4Database) {
		this.repo = new R09Batch4EntityRepository<BillingEntitlementPayload>(
			store,
			'remotion_billing_entitlements_f20',
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<BillingEntitlementPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<BillingEntitlementPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<BillingEntitlementPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: BillingEntitlementPayload;
	}): EntityRecord<BillingEntitlementPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: BillingEntitlementPayload;
	}): EntityRecord<BillingEntitlementPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<BillingEntitlementPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
