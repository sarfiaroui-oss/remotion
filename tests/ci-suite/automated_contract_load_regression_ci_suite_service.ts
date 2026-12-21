import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch3Database} from '../../core/database/r09_batch3_store';
import {AutomatedCiSuiteAdapter} from './automated_contract_load_regression_ci_suite_adapter';
import {
	type CiQualitySnapshotPayload,
	type ContractCheckOutcome,
	CreateCiSuiteRunInputSchema,
	R09F15_EVENT_TYPE,
	UpdateCiSuiteRunInputSchema,
} from './automated_contract_load_regression_ci_suite_schema';

export type RequestContext = {
	tenantId: string;
	actorId: string;
};

export class AutomatedCiSuiteService {
	private readonly store: R09Batch3Database;
	private readonly adapter: AutomatedCiSuiteAdapter;
	private readonly breaker: TenantCircuitBreaker;

	constructor(store: R09Batch3Database) {
		this.store = store;
		this.adapter = new AutomatedCiSuiteAdapter(store);
		this.breaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	create(
		ctx: RequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<CiQualitySnapshotPayload>; replayed: boolean} {
		if (!idempotencyKey || idempotencyKey.trim().length < 8) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key header (>= 8 chars) is required',
			);
		}

		const rate = this.store.consumeRateLimit(ctx.tenantId, 'R09-F15');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Per-tenant rate limit exceeded for R09-F15',
				{retryAfterMs: rate.retryAfterMs},
			);
		}

		const existing = this.adapter.findByIdempotencyKey(
			ctx.tenantId,
			idempotencyKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Idempotency key refers to a soft-deleted CI quality snapshot and cannot be resurrected',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateCiSuiteRunInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F15 CI suite run payload',
				{issues: parsed.error.issues},
			);
		}

		const input = parsed.data;
		let degraded = false;
		let fallbackMode: string | null = null;
		if (
			this.breaker.getState(ctx.tenantId) === 'OPEN' ||
			input.simulateRunnerOutage
		) {
			if (input.simulateRunnerOutage) {
				this.breaker.recordFailure(ctx.tenantId);
			}
			degraded = true;
			fallbackMode = 'hermetic_local_contract_verifier';
		} else {
			this.breaker.recordSuccess(ctx.tenantId);
		}

		let schemaDriftCount = 0;
		let idorFailureCount = 0;
		const outcomes: ContractCheckOutcome[] = input.checks.map((c) => {
			const schemaDriftDetected =
				c.expectedSchemaHash.toLowerCase() !== c.actualSchemaHash.toLowerCase();
			const idorPassed =
				c.idorProbeStatus === 401 ||
				c.idorProbeStatus === 403 ||
				c.idorProbeStatus === 404;
			const slaPassed = c.p95LatencyMs <= c.slaLimitMs;
			const failureReasons: string[] = [];

			if (schemaDriftDetected) {
				schemaDriftCount += 1;
				if (input.failOnSchemaDrift) {
					failureReasons.push('SCHEMA_DRIFT_DETECTED');
				}
			}
			if (!idorPassed) {
				idorFailureCount += 1;
				if (input.failOnIdorLeak) {
					failureReasons.push(`IDOR_PROBE_LEAK_${c.idorProbeStatus}`);
				}
			}
			if (!slaPassed) {
				failureReasons.push(
					`SLA_BREACH_${c.p95LatencyMs}MS_GT_${c.slaLimitMs}MS`,
				);
			}

			return {
				contractId: c.contractId,
				schemaDriftDetected,
				idorPassed,
				slaPassed,
				passed: failureReasons.length === 0,
				failureReasons,
			};
		});

		const passedCount = outcomes.filter((o) => o.passed).length;
		const failedCount = outcomes.length - passedCount;
		const snapshotDigestSha256 = canonicalSha256({
			suiteName: input.suiteName,
			commitSha: input.commitSha,
			outcomes,
		});

		const payload: CiQualitySnapshotPayload = {
			suiteName: input.suiteName,
			commitSha: input.commitSha,
			outcomes,
			passedCount,
			failedCount,
			schemaDriftCount,
			idorFailureCount,
			snapshotDigestSha256,
			degraded,
			fallbackMode,
			evaluatedAt: new Date().toISOString(),
		};

		const id = `ciq_${randomUUID()}`;
		const status = failedCount === 0 ? 'PASSED' : 'FAILED';
		const record = this.adapter.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey,
			status,
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: 'R09-F15',
			entityId: record.id,
			actorId: ctx.actorId,
			units: input.checks.length,
			unitType: 'contract_checks',
			idempotencyKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F15_EVENT_TYPE,
			source: '/api/v2/remotion/automated-contract-load-regression-ci-suite',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'EVALUATED',
				status,
				passedCount,
				failedCount,
				schemaDriftCount,
				idorFailureCount,
			},
		});

		return {record, replayed: false};
	}

	getById(
		ctx: RequestContext,
		id: string,
	): EntityRecord<CiQualitySnapshotPayload> {
		const record = this.adapter.getActiveById(ctx.tenantId, id);
		if (!record) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`CI quality snapshot ${id} not found`,
			);
		}
		return record;
	}

	list(
		ctx: RequestContext,
		limit = 50,
	): EntityRecord<CiQualitySnapshotPayload>[] {
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: RequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<CiQualitySnapshotPayload> {
		const parsed = UpdateCiSuiteRunInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F15 update payload',
				{issues: parsed.error.issues},
			);
		}
		const current = this.adapter.getActiveById(ctx.tenantId, id);
		if (!current) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`CI quality snapshot ${id} not found`,
			);
		}
		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: parsed.data.status ?? current.status,
			payload: current.payload,
		});
		this.store.appendAuditEvent({
			eventType: R09F15_EVENT_TYPE,
			source: '/api/v2/remotion/automated-contract-load-regression-ci-suite',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				status: updated.status,
				version: updated.version,
			},
		});
		return updated;
	}

	remove(
		ctx: RequestContext,
		id: string,
	): EntityRecord<CiQualitySnapshotPayload> {
		const deleted = this.adapter.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: R09F15_EVENT_TYPE,
			source: '/api/v2/remotion/automated-contract-load-regression-ci-suite',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {action: 'SOFT_DELETED', deletedAt: deleted.deletedAt},
		});
		return deleted;
	}
}
