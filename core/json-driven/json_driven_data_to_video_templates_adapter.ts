import {
	type EntityRecord,
	type R09Batch1Database,
	R09EntityRepository,
} from '../database/r09_batch1_store';
import type {TemplatePipelinePayload} from './json_driven_data_to_video_templates_schema';

const TABLE_NAME = 'remotion_core_f02_state_f02' as const;

export class JsonDrivenTemplateAdapter {
	private readonly repo: R09EntityRepository<TemplatePipelinePayload>;

	constructor(store: R09Batch1Database) {
		this.repo = new R09EntityRepository<TemplatePipelinePayload>(
			store,
			TABLE_NAME,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<TemplatePipelinePayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<TemplatePipelinePayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<TemplatePipelinePayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<TemplatePipelinePayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: TemplatePipelinePayload;
	}): EntityRecord<TemplatePipelinePayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: TemplatePipelinePayload;
	}): EntityRecord<TemplatePipelinePayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<TemplatePipelinePayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
