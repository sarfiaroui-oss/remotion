import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	type R09Batch3Database,
	R09Batch3EntityRepository,
} from '../../core/database/r09_batch3_store';
import type {TelemetryWindowPayload} from './r07_telemetry_error_usage_metering_hook_schema';

export const TELEMETRY_SLO_WINDOWS_TABLE =
	'remotion_telemetry_slo_windows_f11' as const;

export class R07TelemetryWindowRepositoryAdapter {
	private readonly repo: R09Batch3EntityRepository<TelemetryWindowPayload>;

	constructor(store: R09Batch3Database) {
		this.repo = new R09Batch3EntityRepository<TelemetryWindowPayload>(
			store,
			TELEMETRY_SLO_WINDOWS_TABLE,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<TelemetryWindowPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<TelemetryWindowPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<TelemetryWindowPayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<TelemetryWindowPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: TelemetryWindowPayload;
	}): EntityRecord<TelemetryWindowPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: TelemetryWindowPayload;
	}): EntityRecord<TelemetryWindowPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<TelemetryWindowPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
