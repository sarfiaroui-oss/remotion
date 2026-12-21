import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	type R09Batch5Database,
	R09Batch5EntityRepository,
} from '../../core/database/r09_batch5_store';
import type {EmbeddedDashboardPayload} from './r37_embedded_analytics_executive_dashboards_schema';

export class R37EmbeddedAnalyticsAdapter {
	private readonly repo: R09Batch5EntityRepository<EmbeddedDashboardPayload>;

	constructor(store: R09Batch5Database) {
		this.repo = new R09Batch5EntityRepository<EmbeddedDashboardPayload>(
			store,
			'remotion_report_schedules_f23',
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<EmbeddedDashboardPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<EmbeddedDashboardPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<EmbeddedDashboardPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: EmbeddedDashboardPayload;
	}): EntityRecord<EmbeddedDashboardPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: EmbeddedDashboardPayload;
	}): EntityRecord<EmbeddedDashboardPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<EmbeddedDashboardPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
