import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch11Database} from '../../core/database/r09_batch11_store';
import {
	buildSqlBiChartStoryPayload,
	SqlBiChartStorytellerAdapter,
} from './r37_sql_bi_animated_chart_storyteller_adapter';
import {
	CreateSqlBiChartStorySchema,
	type SqlBiChartStoryPayload,
	UpdateSqlBiChartStorySchema,
} from './r37_sql_bi_animated_chart_storyteller_schema';

const FEATURE_ID = 'R09-F55';
const EVENT_TYPE = 'com.atelier.r09.r37_sql_bi_animated_chart_storyteller.v1';
const AUDIT_SOURCE = '/api/v2/remotion/r37-sql-bi-animated-chart-storyteller';

export class SqlBiChartStorytellerService {
	private readonly adapter: SqlBiChartStorytellerAdapter;
	private readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);

	constructor(
		private readonly store: R09Batch11Database,
		private readonly signingSecret: string,
	) {
		if (signingSecret.length < 32) {
			throw new DomainHttpError(
				500,
				'INVALID_SIGNING_SECRET',
				'Signing secret must be at least 32 characters',
			);
		}
		this.adapter = new SqlBiChartStorytellerAdapter(store);
	}

	private enforceRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, FEATURE_ID);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F55 SQL-BI chart storyteller operations',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	private checkCircuit(tenantId: string): void {
		if (this.circuitBreaker.getState(tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				'Circuit breaker is open for R09-F55 SQL-BI chart storyteller',
			);
		}
	}

	create(
		tenantId: string,
		actorId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<SqlBiChartStoryPayload>; replayed: boolean} {
		this.enforceRateLimit(tenantId);
		this.checkCircuit(tenantId);

		const existing = this.adapter.findByIdempotencyKey(
			tenantId,
			idempotencyKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted SQL-BI chart story',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateSqlBiChartStorySchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues.map((i) => i.message).join('; '),
			);
		}

		let built: ReturnType<typeof buildSqlBiChartStoryPayload>;
		try {
			built = buildSqlBiChartStoryPayload(
				tenantId,
				parsed.data,
				this.signingSecret,
			);
		} catch (err) {
			if (!(err instanceof DomainHttpError) || err.status >= 500) {
				this.circuitBreaker.recordFailure(tenantId);
			}
			throw err;
		}

		const record = this.adapter.insert({
			id: `f55_${randomUUID()}`,
			tenantId,
			idempotencyKey,
			status: built.status,
			payload: built.payload,
		});
		this.circuitBreaker.recordSuccess(tenantId);

		this.store.recordUsage({
			tenantId,
			featureId: FEATURE_ID,
			entityId: record.id,
			actorId,
			units: 1,
			unitType: 'bi_chart_stories',
			idempotencyKey,
		});
		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: record.id,
			data: {
				action: 'CREATED',
				title: record.payload.title,
				chartType: record.payload.chartType,
				axisScaleMode: record.payload.axisScaleMode,
				outlierDetected: record.payload.outlierDetected,
				rowLevelPolicyId: record.payload.rowLevelPolicyId,
				storyManifestHash: record.payload.storyManifestHash,
			},
		});

		return {record, replayed: false};
	}

	getById(tenantId: string, id: string): EntityRecord<SqlBiChartStoryPayload> {
		this.enforceRateLimit(tenantId);
		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`SQL-BI chart story ${id} not found`,
			);
		}
		if (raw.tenantId !== tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant access is forbidden',
			);
		}
		if (raw.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				`SQL-BI chart story ${id} has been deleted`,
			);
		}
		return raw;
	}

	list(tenantId: string, limit = 50): EntityRecord<SqlBiChartStoryPayload>[] {
		this.enforceRateLimit(tenantId);
		return this.adapter.listActive(tenantId, limit);
	}

	update(
		tenantId: string,
		actorId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<SqlBiChartStoryPayload> {
		this.enforceRateLimit(tenantId);
		this.checkCircuit(tenantId);

		const parsed = UpdateSqlBiChartStorySchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues.map((i) => i.message).join('; '),
			);
		}

		const current = this.getById(tenantId, id);
		const merged = CreateSqlBiChartStorySchema.parse({
			title: parsed.data.title ?? current.payload.title,
			sqlQuery: parsed.data.sqlQuery ?? current.payload.sqlQuery,
			chartType: parsed.data.chartType ?? current.payload.chartType,
			rowLevelPolicyId:
				parsed.data.rowLevelPolicyId ?? current.payload.rowLevelPolicyId,
			allowedRoles: parsed.data.allowedRoles ?? current.payload.allowedRoles,
			requesterRole: parsed.data.requesterRole ?? current.payload.requesterRole,
			dataPoints: parsed.data.dataPoints ?? current.payload.dataPoints,
			fps: parsed.data.fps ?? current.payload.fps,
			durationFrames:
				parsed.data.durationFrames ?? current.payload.durationFrames,
			springStiffness:
				parsed.data.springStiffness ?? current.payload.visxSpringSpec.stiffness,
			springDamping:
				parsed.data.springDamping ?? current.payload.visxSpringSpec.damping,
		});

		let built: ReturnType<typeof buildSqlBiChartStoryPayload>;
		try {
			built = buildSqlBiChartStoryPayload(tenantId, merged, this.signingSecret);
		} catch (err) {
			if (!(err instanceof DomainHttpError) || err.status >= 500) {
				this.circuitBreaker.recordFailure(tenantId);
			}
			throw err;
		}

		const nextStatus = parsed.data.status ?? built.status;
		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextStatus,
			payload: built.payload,
		});
		this.circuitBreaker.recordSuccess(tenantId);

		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				version: updated.version,
				status: updated.status,
				axisScaleMode: updated.payload.axisScaleMode,
				storyManifestHash: updated.payload.storyManifestHash,
			},
		});

		return updated;
	}

	softDelete(
		tenantId: string,
		actorId: string,
		id: string,
	): EntityRecord<SqlBiChartStoryPayload> {
		this.enforceRateLimit(tenantId);
		const deleted = this.adapter.softDelete(tenantId, id);
		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: deleted.id,
			data: {action: 'SOFT_DELETED', version: deleted.version},
		});
		return deleted;
	}
}
