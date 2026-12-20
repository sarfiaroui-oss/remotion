import {
	type EntityRecord,
	type R09Batch1Database,
	R09EntityRepository,
} from '../database/r09_batch1_store';
import type {SocialBatchExporterPayload} from './multi_aspect_social_batch_exporter_schema';

export class MultiAspectSocialExporterAdapter {
	private readonly repo: R09EntityRepository<SocialBatchExporterPayload>;

	constructor(store: R09Batch1Database) {
		this.repo = new R09EntityRepository<SocialBatchExporterPayload>(
			store,
			'remotion_core_f05_state_f05',
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<SocialBatchExporterPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<SocialBatchExporterPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<SocialBatchExporterPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: SocialBatchExporterPayload;
	}): EntityRecord<SocialBatchExporterPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: SocialBatchExporterPayload;
	}): EntityRecord<SocialBatchExporterPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<SocialBatchExporterPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
