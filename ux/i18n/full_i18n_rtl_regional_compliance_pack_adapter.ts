import {type EntityRecord} from '../../core/database/r09_batch1_store';
import {
	type R09Batch7Database,
	R09Batch7EntityRepository,
} from '../../core/database/r09_batch7_store';
import {type I18nBundlePayload} from './full_i18n_rtl_regional_compliance_pack_schema';

const I18N_BUNDLES_TABLE = 'remotion_i18n_override_bundles_f33' as const;

export class I18nCompliancePackAdapter {
	private readonly repository: R09Batch7EntityRepository<I18nBundlePayload>;

	constructor(store: R09Batch7Database) {
		this.repository = new R09Batch7EntityRepository<I18nBundlePayload>(
			store,
			I18N_BUNDLES_TABLE,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<I18nBundlePayload> | null {
		return this.repository.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<I18nBundlePayload> | null {
		return this.repository.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<I18nBundlePayload> | null {
		return this.repository.getRawById(id);
	}

	listActive(tenantId: string, limit = 50): EntityRecord<I18nBundlePayload>[] {
		return this.repository.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: I18nBundlePayload;
	}): EntityRecord<I18nBundlePayload> {
		return this.repository.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: I18nBundlePayload;
	}): EntityRecord<I18nBundlePayload> {
		return this.repository.updateWithOptimisticLock(input);
	}

	softDelete(tenantId: string, id: string): EntityRecord<I18nBundlePayload> {
		return this.repository.softDelete(tenantId, id);
	}
}
