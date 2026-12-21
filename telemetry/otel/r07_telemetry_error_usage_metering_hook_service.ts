import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch3Database} from '../../core/database/r09_batch3_store';
import {R07TelemetryWindowRepositoryAdapter} from './r07_telemetry_error_usage_metering_hook_adapter';
import {
	CreateTelemetryWindowInputSchema,
	R09F11_EVENT_TYPE,
	R09F11_FEATURE_ID,
	R09F11_SOURCE,
	type SampledSpanReason,
	type SampledSpanRecord,
	type TelemetrySpan,
	type TelemetryWindowPayload,
	UpdateTelemetryWindowInputSchema,
} from './r07_telemetry_error_usage_metering_hook_schema';

export type TelemetryRequestContext = {
	tenantId: string;
	actorId: string;
	correlationId?: string;
};

export type CreateTelemetryWindowResult = {
	record: EntityRecord<TelemetryWindowPayload>;
	replayed: boolean;
};

const UINT32_MODULUS = 0x100000000;

function computeDeterministicHeadRatio(
	tenantId: string,
	span: TelemetrySpan,
): number {
	const digestHex = canonicalSha256({
		tenantId,
		traceId: span.traceId,
		spanId: span.spanId,
	});
	const hashUint32 = Number.parseInt(digestHex.slice(0, 8), 16);
	return hashUint32 / UINT32_MODULUS;
}

function computeP95DurationMs(durations: readonly number[]): number {
	const sorted = [...durations].sort((a, b) => a - b);
	const index = Math.min(
		sorted.length - 1,
		Math.max(0, Math.ceil(sorted.length * 0.95) - 1),
	);
	return Number((sorted[index] ?? 0).toFixed(3));
}

function computeWindowDigest(input: {
	tenantId: string;
	windowName: string;
	serviceName: string;
	sloTargetP95Ms: number;
	costAnomalyThresholdUsd: number;
	headSampleRate: number;
	p95DurationMs: number;
	errorRate: number;
	totalCostUsd: number;
	preservedCount: number;
	sampledSpanIds: readonly string[];
}): string {
	return canonicalSha256(input);
}

export class R07TelemetryMeteringService {
	private readonly store: R09Batch3Database;
	private readonly adapter: R07TelemetryWindowRepositoryAdapter;
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(store: R09Batch3Database) {
		this.store = store;
		this.adapter = new R07TelemetryWindowRepositoryAdapter(store);
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private enforceRateLimit(tenantId: string): void {
		const rateLimit = this.store.consumeRateLimit(tenantId, R09F11_FEATURE_ID);
		if (!rateLimit.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMIT_EXCEEDED',
				'Tenant rate limit exceeded for R09-F11 telemetry metering',
				{retryAfterMs: rateLimit.retryAfterMs},
			);
		}
	}

	getCircuitState(tenantId: string): 'CLOSED' | 'OPEN' | 'HALF_OPEN' {
		return this.circuitBreaker.getState(tenantId);
	}

	create(
		ctx: TelemetryRequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): CreateTelemetryWindowResult {
		this.enforceRateLimit(ctx.tenantId);

		const trimmedKey = idempotencyKey.trim();
		if (trimmedKey.length === 0 || trimmedKey.length > 128) {
			throw new DomainHttpError(
				400,
				'INVALID_IDEMPOTENCY_KEY',
				'Idempotency-Key must be between 1 and 128 characters',
			);
		}

		const existing = this.adapter.findByIdempotencyKey(
			ctx.tenantId,
			trimmedKey,
		);
		if (existing !== null) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted telemetry window',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateTelemetryWindowInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid telemetry window creation payload',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;

		const sampledSpans: SampledSpanRecord[] = [];
		let errorCount = 0;
		let highLatencyCount = 0;
		let costAnomalyCount = 0;
		let headSampledCount = 0;
		let totalCostRaw = 0;
		const durations: number[] = [];

		for (const span of input.spans) {
			durations.push(span.durationMs);
			totalCostRaw += span.costUsd;

			const samplingReasons: SampledSpanReason[] = [];
			if (span.isError) {
				errorCount += 1;
				samplingReasons.push('ERROR');
			}
			if (span.durationMs > input.sloTargetP95Ms) {
				highLatencyCount += 1;
				samplingReasons.push('HIGH_LATENCY');
			}
			if (span.costUsd > input.costAnomalyThresholdUsd) {
				costAnomalyCount += 1;
				samplingReasons.push('COST_ANOMALY');
			}

			const headSampleRatio = computeDeterministicHeadRatio(ctx.tenantId, span);
			if (
				samplingReasons.length === 0 &&
				headSampleRatio < input.headSampleRate
			) {
				headSampledCount += 1;
				samplingReasons.push('HEAD_SAMPLED');
			}

			if (samplingReasons.length > 0) {
				sampledSpans.push({
					spanId: span.spanId,
					traceId: span.traceId,
					operation: span.operation,
					durationMs: span.durationMs,
					isError: span.isError,
					costUsd: span.costUsd,
					attributes: span.attributes,
					preserved: true,
					samplingReasons,
					headSampleRatio: Number(headSampleRatio.toFixed(6)),
				});
			}
		}

		const totalSpans = input.spans.length;
		const preservedCount = sampledSpans.length;
		const droppedCount = totalSpans - preservedCount;
		const p95DurationMs = computeP95DurationMs(durations);
		const errorRate = Number((errorCount / totalSpans).toFixed(6));
		const totalCostUsd = Number(totalCostRaw.toFixed(6));
		const sloBreached = p95DurationMs > input.sloTargetP95Ms;

		const priorCircuitState = this.circuitBreaker.getState(ctx.tenantId);
		let degraded = false;
		let fallbackMode: 'local_ring_buffer_export' | null = null;
		let status: 'ACTIVE' | 'DEGRADED' = 'ACTIVE';

		if (priorCircuitState === 'OPEN') {
			degraded = true;
			fallbackMode = 'local_ring_buffer_export';
			status = 'DEGRADED';
		} else if (input.simulateOtelOutage === true) {
			this.circuitBreaker.recordFailure(ctx.tenantId);
			degraded = true;
			fallbackMode = 'local_ring_buffer_export';
			status = 'DEGRADED';
		} else {
			this.circuitBreaker.recordSuccess(ctx.tenantId);
		}

		const circuitState = this.circuitBreaker.getState(ctx.tenantId);
		const windowDigestSha256 = computeWindowDigest({
			tenantId: ctx.tenantId,
			windowName: input.windowName,
			serviceName: input.serviceName,
			sloTargetP95Ms: input.sloTargetP95Ms,
			costAnomalyThresholdUsd: input.costAnomalyThresholdUsd,
			headSampleRate: input.headSampleRate,
			p95DurationMs,
			errorRate,
			totalCostUsd,
			preservedCount,
			sampledSpanIds: sampledSpans.map((s) => s.spanId),
		});

		const payload: TelemetryWindowPayload = {
			windowName: input.windowName,
			serviceName: input.serviceName,
			sloTargetP95Ms: input.sloTargetP95Ms,
			costAnomalyThresholdUsd: input.costAnomalyThresholdUsd,
			headSampleRate: input.headSampleRate,
			totalSpans,
			preservedCount,
			droppedCount,
			errorCount,
			highLatencyCount,
			costAnomalyCount,
			headSampledCount,
			p95DurationMs,
			errorRate,
			totalCostUsd,
			sloBreached,
			degraded,
			fallbackMode,
			circuitState,
			windowDigestSha256,
			sampledSpans,
		};

		const id = `tsw_${randomUUID()}`;
		const record = this.adapter.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey: trimmedKey,
			status,
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: R09F11_FEATURE_ID,
			entityId: record.id,
			actorId: ctx.actorId,
			units: totalSpans,
			unitType: 'telemetry_spans',
			idempotencyKey: trimmedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F11_EVENT_TYPE,
			source: R09F11_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'CREATE',
				windowName: payload.windowName,
				serviceName: payload.serviceName,
				totalSpans: payload.totalSpans,
				preservedCount: payload.preservedCount,
				p95DurationMs: payload.p95DurationMs,
				errorRate: payload.errorRate,
				totalCostUsd: payload.totalCostUsd,
				degraded: payload.degraded,
				fallbackMode: payload.fallbackMode,
				circuitState: payload.circuitState,
				windowDigestSha256: payload.windowDigestSha256,
				version: record.version,
			},
		});

		return {record, replayed: false};
	}

	getById(
		ctx: TelemetryRequestContext,
		id: string,
	): EntityRecord<TelemetryWindowPayload> {
		const raw = this.adapter.getRawById(id);
		if (raw === null) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Telemetry window ${id} not found`,
			);
		}
		if (raw.tenantId !== ctx.tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant access to telemetry window is forbidden',
			);
		}
		if (raw.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				`Telemetry window ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	list(
		ctx: TelemetryRequestContext,
		limit = 50,
	): EntityRecord<TelemetryWindowPayload>[] {
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: TelemetryRequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<TelemetryWindowPayload> {
		this.enforceRateLimit(ctx.tenantId);

		const parsed = UpdateTelemetryWindowInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid telemetry window update payload',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;

		const current = this.adapter.getRawById(id);
		if (current === null) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Telemetry window ${id} not found`,
			);
		}
		if (current.tenantId !== ctx.tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant mutation is forbidden',
			);
		}
		if (current.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				'Soft-deleted telemetry windows cannot be modified',
			);
		}

		const nextSloTargetP95Ms =
			input.sloTargetP95Ms ?? current.payload.sloTargetP95Ms;
		const nextStatus = input.status ?? current.status;
		const nextSloBreached = current.payload.p95DurationMs > nextSloTargetP95Ms;
		const nextWindowDigestSha256 = computeWindowDigest({
			tenantId: ctx.tenantId,
			windowName: current.payload.windowName,
			serviceName: current.payload.serviceName,
			sloTargetP95Ms: nextSloTargetP95Ms,
			costAnomalyThresholdUsd: current.payload.costAnomalyThresholdUsd,
			headSampleRate: current.payload.headSampleRate,
			p95DurationMs: current.payload.p95DurationMs,
			errorRate: current.payload.errorRate,
			totalCostUsd: current.payload.totalCostUsd,
			preservedCount: current.payload.preservedCount,
			sampledSpanIds: current.payload.sampledSpans.map((s) => s.spanId),
		});

		const nextPayload: TelemetryWindowPayload = {
			...current.payload,
			sloTargetP95Ms: nextSloTargetP95Ms,
			sloBreached: nextSloBreached,
			windowDigestSha256: nextWindowDigestSha256,
		};

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: input.expectedVersion,
			status: nextStatus,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F11_EVENT_TYPE,
			source: R09F11_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATE',
				status: updated.status,
				sloTargetP95Ms: updated.payload.sloTargetP95Ms,
				sloBreached: updated.payload.sloBreached,
				windowDigestSha256: updated.payload.windowDigestSha256,
				version: updated.version,
			},
		});

		return updated;
	}

	remove(
		ctx: TelemetryRequestContext,
		id: string,
	): EntityRecord<TelemetryWindowPayload> {
		this.enforceRateLimit(ctx.tenantId);

		const deleted = this.adapter.softDelete(ctx.tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F11_EVENT_TYPE,
			source: R09F11_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {
				action: 'DELETE',
				status: deleted.status,
				deletedAt: deleted.deletedAt,
				version: deleted.version,
			},
		});

		return deleted;
	}
}
