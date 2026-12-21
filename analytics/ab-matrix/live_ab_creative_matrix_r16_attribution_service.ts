import {randomUUID} from 'node:crypto';
import type {z} from 'zod';
import {
	canonicalSha256,
	DomainHttpError,
	stableSerialize,
	TenantCircuitBreaker,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import type {R09Batch13Database} from '../../core/database/r09_batch13_store';
import {evaluateBayesianCreativeMatrix} from './live_ab_creative_matrix_r16_attribution_adapter';
import {
	CreateAbCreativeMatrixInputSchema,
	UpdateAbCreativeMatrixInputSchema,
	type AbCreativeMatrixPayload,
} from './live_ab_creative_matrix_r16_attribution_schema';

const FEATURE_ID = 'R09-F64';
const EVENT_SOURCE = '/remotion/analytics/ab-matrix';

export type AbCreativeMatrixRequestContext = {
	tenantId: string;
	actorId: string;
	correlationId: string;
};

type ValidationIssueSummary = {
	path: string;
	message: string;
};

function mapZodIssues(error: z.ZodError): ValidationIssueSummary[] {
	return error.issues.map((i) => ({
		path: i.path.map(String).join('.'),
		message: i.message,
	}));
}

export class AbCreativeMatrixService {
	private readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
	private readonly inFlight = new Map<
		string,
		Promise<EntityRecord<AbCreativeMatrixPayload>>
	>();

	constructor(
		private readonly store: R09Batch13Database,
		private readonly signingSecret: string,
	) {
		this.store.db.exec(`
			CREATE TABLE IF NOT EXISTS r09_f64_outbox_events (
				outbox_id TEXT PRIMARY KEY,
				tenant_id TEXT NOT NULL,
				entity_id TEXT NOT NULL,
				event_type TEXT NOT NULL,
				correlation_id TEXT NOT NULL,
				payload_json TEXT NOT NULL,
				payload_sha256 TEXT NOT NULL,
				status TEXT NOT NULL DEFAULT 'PENDING',
				created_at TEXT NOT NULL
			);
			CREATE INDEX IF NOT EXISTS idx_r09_f64_outbox_tenant_status
				ON r09_f64_outbox_events (tenant_id, status, created_at);
		`);
	}

	private enforceRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, FEATURE_ID);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for A/B creative matrix service',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	private appendOutboxEvent(input: {
		tenantId: string;
		entityId: string;
		eventType: string;
		correlationId: string;
		data: Record<string, unknown>;
	}): void {
		const outboxId = `out_${randomUUID()}`;
		const createdAt = new Date().toISOString();
		const payloadJson = stableSerialize(input.data);
		const payloadSha256 = canonicalSha256(payloadJson);
		this.store.db
			.query(
				`INSERT INTO r09_f64_outbox_events
				 (outbox_id, tenant_id, entity_id, event_type, correlation_id, payload_json, payload_sha256, status, created_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`,
			)
			.run(
				outboxId,
				input.tenantId,
				input.entityId,
				input.eventType,
				input.correlationId,
				payloadJson,
				payloadSha256,
				createdAt,
			);
	}

	list(
		ctx: AbCreativeMatrixRequestContext,
		limit = 50,
	): EntityRecord<AbCreativeMatrixPayload>[] {
		this.enforceRateLimit(ctx.tenantId);
		return this.store.f64AbMatrixRepo.listActive(ctx.tenantId, limit);
	}

	getById(
		ctx: AbCreativeMatrixRequestContext,
		id: string,
	): EntityRecord<AbCreativeMatrixPayload> {
		this.enforceRateLimit(ctx.tenantId);
		const row = this.store.f64AbMatrixRepo.getRawById(id);
		if (!row) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`A/B creative matrix ${id} not found`,
			);
		}
		if (row.tenantId !== ctx.tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant access is forbidden',
			);
		}
		if (row.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				`A/B creative matrix ${id} was soft-deleted`,
			);
		}
		return row;
	}

	async create(
		ctx: AbCreativeMatrixRequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): Promise<{
		record: EntityRecord<AbCreativeMatrixPayload>;
		replayed: boolean;
	}> {
		this.enforceRateLimit(ctx.tenantId);

		const parsed = CreateAbCreativeMatrixInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid A/B creative matrix payload',
				{issues: mapZodIssues(parsed.error)},
			);
		}

		const normalizedKey = idempotencyKey.trim() || `abm_${randomUUID()}`;
		const flightKey = `${ctx.tenantId}:${FEATURE_ID}:${normalizedKey}`;

		const activeFlight = this.inFlight.get(flightKey);
		if (activeFlight) {
			const record = await activeFlight;
			return {record, replayed: true};
		}

		const existing = this.store.f64AbMatrixRepo.findByIdempotencyKey(
			ctx.tenantId,
			normalizedKey,
		);
		if (existing) {
			return {record: existing, replayed: true};
		}

		if (this.circuitBreaker.getState(ctx.tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				'A/B creative matrix service circuit breaker is open for this tenant',
			);
		}

		const exec = (async (): Promise<EntityRecord<AbCreativeMatrixPayload>> => {
			try {
				const payload = evaluateBayesianCreativeMatrix(
					ctx.tenantId,
					parsed.data,
					this.signingSecret,
				);
				const id = `abm_${randomUUID()}`;
				const record = this.store.f64AbMatrixRepo.insert({
					id,
					tenantId: ctx.tenantId,
					idempotencyKey: normalizedKey,
					status: payload.decisionStatus,
					payload,
				});
				this.store.recordUsage({
					tenantId: ctx.tenantId,
					featureId: FEATURE_ID,
					entityId: id,
					actorId: ctx.actorId,
					units: payload.totalMatrixVariants,
					unitType: 'ab_matrix_variant_slot',
					idempotencyKey: normalizedKey,
				});
				this.store.appendAuditEvent({
					tenantId: ctx.tenantId,
					actorId: ctx.actorId,
					entityId: id,
					eventType: 'remotion.r09-f64.created',
					source: EVENT_SOURCE,
					data: {
						correlationId: ctx.correlationId,
						totalMatrixVariants: payload.totalMatrixVariants,
						decisionStatus: payload.decisionStatus,
						bayesianGatePassed: payload.bayesianGatePassed,
						winningVariantKey: payload.winningVariantKey,
						within48hSla: payload.within48hSla,
					},
				});
				this.appendOutboxEvent({
					tenantId: ctx.tenantId,
					entityId: id,
					eventType: 'remotion.r09-f64.created',
					correlationId: ctx.correlationId,
					data: {
						entityId: id,
						matrixFingerprintSha256: payload.matrixFingerprintSha256,
						decisionStatus: payload.decisionStatus,
						winningVariantKey: payload.winningVariantKey,
						attributionDigestSha256: payload.attributionDigestSha256,
						attributionSignatureHmac: payload.attributionSignatureHmac,
					},
				});
				this.circuitBreaker.recordSuccess(ctx.tenantId);
				return record;
			} catch (err) {
				if (!(err instanceof DomainHttpError && err.status < 500)) {
					this.circuitBreaker.recordFailure(ctx.tenantId);
				}
				throw err;
			} finally {
				this.inFlight.delete(flightKey);
			}
		})();

		this.inFlight.set(flightKey, exec);
		const record = await exec;
		return {record, replayed: false};
	}

	update(
		ctx: AbCreativeMatrixRequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<AbCreativeMatrixPayload> {
		this.enforceRateLimit(ctx.tenantId);

		const parsed = UpdateAbCreativeMatrixInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid A/B creative matrix update payload',
				{issues: mapZodIssues(parsed.error)},
			);
		}

		const current = this.getById(ctx, id);
		const merged = CreateAbCreativeMatrixInputSchema.safeParse({
			experimentName:
				parsed.data.experimentName ?? current.payload.experimentName,
			compositionId: parsed.data.compositionId ?? current.payload.compositionId,
			hooks: parsed.data.hooks ?? current.payload.hooks,
			ctas: parsed.data.ctas ?? current.payload.ctas,
			elapsedHours: parsed.data.elapsedHours ?? current.payload.elapsedHours,
			minSamplePerVariant:
				parsed.data.minSamplePerVariant ?? current.payload.minSamplePerVariant,
			confidenceThreshold:
				parsed.data.confidenceThreshold ?? current.payload.confidenceThreshold,
			variantMetrics:
				parsed.data.variantMetrics ?? current.payload.variantMetrics,
		});
		if (!merged.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Merged A/B creative matrix payload failed validation',
				{issues: mapZodIssues(merged.error)},
			);
		}

		if (this.circuitBreaker.getState(ctx.tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				'A/B creative matrix service circuit breaker is open for this tenant',
			);
		}

		try {
			const nextPayload = evaluateBayesianCreativeMatrix(
				ctx.tenantId,
				merged.data,
				this.signingSecret,
			);
			const updated = this.store.f64AbMatrixRepo.updateWithOptimisticLock({
				id,
				tenantId: ctx.tenantId,
				expectedVersion: parsed.data.expectedVersion,
				status: nextPayload.decisionStatus,
				payload: nextPayload,
			});
			this.store.appendAuditEvent({
				tenantId: ctx.tenantId,
				actorId: ctx.actorId,
				entityId: id,
				eventType: 'remotion.r09-f64.updated',
				source: EVENT_SOURCE,
				data: {
					correlationId: ctx.correlationId,
					version: updated.version,
					decisionStatus: nextPayload.decisionStatus,
					bayesianGatePassed: nextPayload.bayesianGatePassed,
					winningVariantKey: nextPayload.winningVariantKey,
				},
			});
			this.appendOutboxEvent({
				tenantId: ctx.tenantId,
				entityId: id,
				eventType: 'remotion.r09-f64.updated',
				correlationId: ctx.correlationId,
				data: {
					entityId: id,
					version: updated.version,
					decisionStatus: nextPayload.decisionStatus,
					winningVariantKey: nextPayload.winningVariantKey,
					attributionDigestSha256: nextPayload.attributionDigestSha256,
					attributionSignatureHmac: nextPayload.attributionSignatureHmac,
				},
			});
			this.circuitBreaker.recordSuccess(ctx.tenantId);
			return updated;
		} catch (err) {
			if (!(err instanceof DomainHttpError && err.status < 500)) {
				this.circuitBreaker.recordFailure(ctx.tenantId);
			}
			throw err;
		}
	}

	softDelete(
		ctx: AbCreativeMatrixRequestContext,
		id: string,
	): EntityRecord<AbCreativeMatrixPayload> {
		this.enforceRateLimit(ctx.tenantId);
		this.getById(ctx, id);
		const deleted = this.store.f64AbMatrixRepo.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: id,
			eventType: 'remotion.r09-f64.deleted',
			source: EVENT_SOURCE,
			data: {
				correlationId: ctx.correlationId,
				softDeleted: true,
			},
		});
		this.appendOutboxEvent({
			tenantId: ctx.tenantId,
			entityId: id,
			eventType: 'remotion.r09-f64.deleted',
			correlationId: ctx.correlationId,
			data: {
				entityId: id,
				version: deleted.version,
				softDeleted: true,
			},
		});
		return deleted;
	}
}
