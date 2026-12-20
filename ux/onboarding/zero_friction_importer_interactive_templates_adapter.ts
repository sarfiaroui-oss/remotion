import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	R09Batch4Database,
	R09Batch4EntityRepository,
} from '../../core/database/r09_batch4_store';
import type {OnboardingProgressPayload} from './zero_friction_importer_interactive_templates_schema';

export const ONBOARDING_PROGRESS_TABLE =
	'remotion_onboarding_progress_f19' as const;

export class ZeroFrictionOnboardingAdapter {
	private readonly repository: R09Batch4EntityRepository<OnboardingProgressPayload>;

	constructor(store: R09Batch4Database) {
		this.repository = new R09Batch4EntityRepository<OnboardingProgressPayload>(
			store,
			ONBOARDING_PROGRESS_TABLE,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<OnboardingProgressPayload> | null {
		return this.repository.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<OnboardingProgressPayload> | null {
		return this.repository.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<OnboardingProgressPayload> | null {
		return this.repository.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<OnboardingProgressPayload>[] {
		return this.repository.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: OnboardingProgressPayload;
	}): EntityRecord<OnboardingProgressPayload> {
		return this.repository.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: OnboardingProgressPayload;
	}): EntityRecord<OnboardingProgressPayload> {
		return this.repository.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<OnboardingProgressPayload> {
		return this.repository.softDelete(tenantId, id);
	}
}
