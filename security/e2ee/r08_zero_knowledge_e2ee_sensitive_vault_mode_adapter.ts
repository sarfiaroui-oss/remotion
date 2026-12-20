import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	type R09Batch4Database,
	R09Batch4EntityRepository,
} from '../../core/database/r09_batch4_store';
import type {E2eeVaultPayload} from './r08_zero_knowledge_e2ee_sensitive_vault_mode_schema';

export class R08E2eeVaultAdapter {
	private readonly repo: R09Batch4EntityRepository<E2eeVaultPayload>;

	constructor(store: R09Batch4Database) {
		this.repo = new R09Batch4EntityRepository<E2eeVaultPayload>(
			store,
			'remotion_security_audit_ledger_f18',
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<E2eeVaultPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<E2eeVaultPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	listActive(tenantId: string, limit = 50): EntityRecord<E2eeVaultPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: E2eeVaultPayload;
	}): EntityRecord<E2eeVaultPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: E2eeVaultPayload;
	}): EntityRecord<E2eeVaultPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(tenantId: string, id: string): EntityRecord<E2eeVaultPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
