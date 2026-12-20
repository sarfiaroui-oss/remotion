import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	R09Batch9Database,
	R09Batch9EntityRepository,
} from '../../core/database/r09_batch9_store';
import type {WebCodecsExportPayload} from './zero_copy_webcodecs_4k_browser_export_schema';

export const R09F43_TABLE_NAME =
	'remotion_webcodecs_browser_exports_f43' as const;

export class WebCodecsExportRepositoryAdapter {
	private readonly repo: R09Batch9EntityRepository<WebCodecsExportPayload>;

	constructor(store: R09Batch9Database) {
		this.repo = new R09Batch9EntityRepository<WebCodecsExportPayload>(
			store,
			R09F43_TABLE_NAME,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<WebCodecsExportPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<WebCodecsExportPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<WebCodecsExportPayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<WebCodecsExportPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: WebCodecsExportPayload;
	}): EntityRecord<WebCodecsExportPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: WebCodecsExportPayload;
	}): EntityRecord<WebCodecsExportPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<WebCodecsExportPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
