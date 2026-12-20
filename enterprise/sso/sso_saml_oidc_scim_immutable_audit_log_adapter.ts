import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	type R09Batch6Database,
	R09Batch6EntityRepository,
} from '../../core/database/r09_batch6_store';
import type {SsoScimSyncPayload} from './sso_saml_oidc_scim_immutable_audit_log_schema';

export class SsoScimAuditAdapter {
	private readonly repo: R09Batch6EntityRepository<SsoScimSyncPayload>;

	constructor(store: R09Batch6Database) {
		this.repo = new R09Batch6EntityRepository<SsoScimSyncPayload>(
			store,
			'remotion_enterprise_scim_sync_f27',
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<SsoScimSyncPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<SsoScimSyncPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	listActive(tenantId: string, limit = 50): EntityRecord<SsoScimSyncPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: SsoScimSyncPayload;
	}): EntityRecord<SsoScimSyncPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: SsoScimSyncPayload;
	}): EntityRecord<SsoScimSyncPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(tenantId: string, id: string): EntityRecord<SsoScimSyncPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
