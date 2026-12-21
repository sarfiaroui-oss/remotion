import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	type R09Batch7Database,
	R09Batch7EntityRepository,
} from '../../core/database/r09_batch7_store';
import type {SovereignBundlePayload} from './air_gapped_sovereign_docker_helm_bundle_schema';

export class SovereignBundleAdapter {
	private readonly repo: R09Batch7EntityRepository<SovereignBundlePayload>;

	constructor(store: R09Batch7Database) {
		this.repo = new R09Batch7EntityRepository<SovereignBundlePayload>(
			store,
			'remotion_deployment_release_meta_f31',
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<SovereignBundlePayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<SovereignBundlePayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<SovereignBundlePayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: SovereignBundlePayload;
	}): EntityRecord<SovereignBundlePayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: SovereignBundlePayload;
	}): EntityRecord<SovereignBundlePayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<SovereignBundlePayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
