import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	hmacSha256Sign,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import {
	R09Batch16EntityRepository,
	type R09Batch16Database,
} from '../../core/database/r09_batch16_store';
import {evaluateMcpVideoOpsCall} from './mcp_programmatic_video_ops_server_adapter';
import {
	McpVideoOpsCreateSchema,
	McpVideoOpsUpdateSchema,
	type McpVideoOpsCreateInput,
	type McpVideoOpsPayload,
} from './mcp_programmatic_video_ops_server_schema';

const TABLE_NAME = 'r09_f76_mcp_video_ops' as const;
const FEATURE_ID = 'R09-F76';
const RATE_LIMIT_CAPACITY = 60;
const RATE_LIMIT_REFILL_PER_SEC = 10;
const BREAKER_FAILURE_THRESHOLD = 5;
const BREAKER_WINDOW_MS = 30_000;
const BREAKER_COOLDOWN_MS = 30_000;

class SlidingWindowCircuitBreaker {
	private readonly failuresByTenant = new Map<string, number[]>();
	private readonly openedUntilByTenant = new Map<string, number>();

	assertClosed(tenantId: string, nowMs = Date.now()): void {
		const openedUntil = this.openedUntilByTenant.get(tenantId);
		if (openedUntil !== undefined && nowMs < openedUntil) {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				`Circuit breaker is open for tenant ${tenantId} on ${FEATURE_ID}`,
				{retryAfterMs: openedUntil - nowMs},
			);
		}
	}

	recordSuccess(tenantId: string): void {
		this.failuresByTenant.delete(tenantId);
		this.openedUntilByTenant.delete(tenantId);
	}

	recordFailure(tenantId: string, nowMs = Date.now()): void {
		const recent = (this.failuresByTenant.get(tenantId) ?? []).filter(
			(ts) => nowMs - ts <= BREAKER_WINDOW_MS,
		);
		recent.push(nowMs);
		this.failuresByTenant.set(tenantId, recent);
		if (recent.length >= BREAKER_FAILURE_THRESHOLD) {
			this.openedUntilByTenant.set(tenantId, nowMs + BREAKER_COOLDOWN_MS);
		}
	}
}

export class McpVideoOpsService {
	private readonly repo: R09Batch16EntityRepository<McpVideoOpsPayload>;
	private readonly circuitBreaker = new SlidingWindowCircuitBreaker();

	constructor(
		private readonly store: R09Batch16Database,
		private readonly signingSecret: string,
	) {
		this.repo = new R09Batch16EntityRepository<McpVideoOpsPayload>(
			store,
			TABLE_NAME,
		);
	}

	private assertRateLimitAndCircuit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(
			tenantId,
			FEATURE_ID,
			RATE_LIMIT_CAPACITY,
			RATE_LIMIT_REFILL_PER_SEC,
		);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				`Rate limit exceeded for tenant ${tenantId} on ${FEATURE_ID}`,
				{retryAfterMs: rate.retryAfterMs},
			);
		}
		this.circuitBreaker.assertClosed(tenantId);
	}

	private signAuditPayload(
		tenantId: string,
		payload: McpVideoOpsPayload,
	): McpVideoOpsPayload {
		const canonicalHash = canonicalSha256({
			tenantId,
			toolName: payload.toolName,
			toolContractHashSha256: payload.toolContractHashSha256,
			totalMcpToolsRegistered: payload.totalMcpToolsRegistered,
			latencySlaMet: payload.latencySlaMet,
			spendCapRemainingCents: payload.spendCapRemainingCents,
		});
		const signatureHex = hmacSha256Sign(
			`${tenantId}:${canonicalHash}`,
			this.signingSecret,
		);
		return {
			...payload,
			signatureHex,
		};
	}

	create(
		tenantId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<McpVideoOpsPayload>; replayed: boolean} {
		this.assertRateLimitAndCircuit(tenantId);

		const normalizedKey = idempotencyKey.trim() || `f76_${randomUUID()}`;
		const existing = this.repo.findByIdempotencyKey(tenantId, normalizedKey);
		if (existing) {
			return {record: existing, replayed: true};
		}

		const parsed = McpVideoOpsCreateSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid MCP video-ops create payload',
				{
					issues: parsed.error.issues.map((issue) => ({
						path: issue.path.map(String).join('.'),
						message: issue.message,
					})),
				},
			);
		}

		try {
			const evaluated = evaluateMcpVideoOpsCall(
				tenantId,
				parsed.data,
				this.signingSecret,
			);
			const payload = this.signAuditPayload(tenantId, evaluated);
			const id = `r09_f76_${randomUUID()}`;
			const status = payload.latencySlaMet ? 'EXECUTED' : 'SLA_WARNING';

			const record = this.repo.insert({
				id,
				tenantId,
				idempotencyKey: normalizedKey,
				status,
				payload,
			});

			this.store.recordUsage({
				tenantId,
				featureId: FEATURE_ID,
				entityId: id,
				actorId: tenantId,
				units: payload.estimatedCostCents,
				unitType: 'mcp_tool_cents',
				idempotencyKey: normalizedKey,
			});

			this.store.appendAuditEvent({
				eventType: 'com.remotion.r09.f76.mcp_video_ops.executed',
				source: '/mcp/video-ops',
				tenantId,
				actorId: tenantId,
				entityId: id,
				data: {
					toolName: payload.toolName,
					totalMcpToolsRegistered: payload.totalMcpToolsRegistered,
					estimatedCostCents: payload.estimatedCostCents,
					spendCapRemainingCents: payload.spendCapRemainingCents,
					latencyMs: payload.latencyMs,
					latencySlaMet: payload.latencySlaMet,
					toolContractHashSha256: payload.toolContractHashSha256,
				},
			});

			this.circuitBreaker.recordSuccess(tenantId);
			return {record, replayed: false};
		} catch (err) {
			if (!(err instanceof DomainHttpError && err.status < 500)) {
				this.circuitBreaker.recordFailure(tenantId);
			}
			throw err;
		}
	}

	getById(tenantId: string, id: string): EntityRecord<McpVideoOpsPayload> {
		this.assertRateLimitAndCircuit(tenantId);
		const raw = this.repo.getRawById(tenantId, id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`MCP video-ops record ${id} not found`,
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
				`MCP video-ops record ${id} was soft-deleted`,
			);
		}
		return raw;
	}

	list(tenantId: string, limit = 50): EntityRecord<McpVideoOpsPayload>[] {
		this.assertRateLimitAndCircuit(tenantId);
		return this.repo.listActive(tenantId, limit);
	}

	update(
		tenantId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<McpVideoOpsPayload> {
		this.assertRateLimitAndCircuit(tenantId);

		const parsed = McpVideoOpsUpdateSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid MCP video-ops update payload',
				{
					issues: parsed.error.issues.map((issue) => ({
						path: issue.path.map(String).join('.'),
						message: issue.message,
					})),
				},
			);
		}

		const current = this.getById(tenantId, id);
		if (current.version !== parsed.data.expectedVersion) {
			throw new DomainHttpError(
				409,
				'VERSION_CONFLICT',
				`Optimistic lock conflict: expected version ${parsed.data.expectedVersion}, found ${current.version}`,
				{
					expectedVersion: parsed.data.expectedVersion,
					actualVersion: current.version,
				},
			);
		}

		const mergedInput: McpVideoOpsCreateInput = {
			name: parsed.data.name ?? current.payload.name,
			toolName: parsed.data.toolName ?? current.payload.toolName,
			scopedR22TokenValid:
				parsed.data.scopedR22TokenValid ?? current.payload.scopedR22TokenValid,
			estimatedCostCents:
				parsed.data.estimatedCostCents ?? current.payload.estimatedCostCents,
			tenantSpendCapCents:
				parsed.data.tenantSpendCapCents ?? current.payload.tenantSpendCapCents,
			currentSpendCents:
				parsed.data.currentSpendCents ?? current.payload.currentSpendCents,
			latencyMs: parsed.data.latencyMs ?? current.payload.latencyMs,
			args: parsed.data.args ?? current.payload.args,
		};

		try {
			const evaluated = evaluateMcpVideoOpsCall(
				tenantId,
				mergedInput,
				this.signingSecret,
			);
			const payload = this.signAuditPayload(tenantId, evaluated);
			const status = payload.latencySlaMet ? 'EXECUTED' : 'SLA_WARNING';

			const updated = this.repo.updateWithOptimisticLock({
				id,
				tenantId,
				expectedVersion: parsed.data.expectedVersion,
				status,
				payload,
			});

			this.store.appendAuditEvent({
				eventType: 'com.remotion.r09.f76.mcp_video_ops.updated',
				source: '/mcp/video-ops',
				tenantId,
				actorId: tenantId,
				entityId: id,
				data: {
					version: updated.version,
					toolName: payload.toolName,
					estimatedCostCents: payload.estimatedCostCents,
					spendCapRemainingCents: payload.spendCapRemainingCents,
					latencyMs: payload.latencyMs,
					latencySlaMet: payload.latencySlaMet,
					toolContractHashSha256: payload.toolContractHashSha256,
				},
			});

			this.circuitBreaker.recordSuccess(tenantId);
			return updated;
		} catch (err) {
			if (!(err instanceof DomainHttpError && err.status < 500)) {
				this.circuitBreaker.recordFailure(tenantId);
			}
			throw err;
		}
	}

	softDelete(tenantId: string, id: string): EntityRecord<McpVideoOpsPayload> {
		this.assertRateLimitAndCircuit(tenantId);
		const deleted = this.repo.softDelete(tenantId, id);

		this.store.appendAuditEvent({
			eventType: 'com.remotion.r09.f76.mcp_video_ops.deleted',
			source: '/mcp/video-ops',
			tenantId,
			actorId: tenantId,
			entityId: id,
			data: {
				version: deleted.version,
				toolName: deleted.payload.toolName,
			},
		});

		this.circuitBreaker.recordSuccess(tenantId);
		return deleted;
	}
}
