import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
	validateAcyclicDag,
} from '../../core/database/r09_batch1_store';
import type {R09Batch7Database} from '../../core/database/r09_batch7_store';
import {AutonomousAgentV2Adapter} from './self_optimizing_autonomous_domain_agent_v2_adapter';
import {
	type AutonomousAgentRunPayload,
	CreateAutonomousAgentRunInputSchema,
	R09F35_EVENT_TYPE,
	UpdateAutonomousAgentRunInputSchema,
} from './self_optimizing_autonomous_domain_agent_v2_schema';

export type RequestContext = {
	tenantId: string;
	actorId: string;
};

export class AutonomousAgentV2Service {
	private readonly store: R09Batch7Database;
	private readonly adapter: AutonomousAgentV2Adapter;
	private readonly breaker: TenantCircuitBreaker;

	constructor(store: R09Batch7Database) {
		this.store = store;
		this.adapter = new AutonomousAgentV2Adapter(store);
		this.breaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	create(
		ctx: RequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<AutonomousAgentRunPayload>; replayed: boolean} {
		if (!idempotencyKey || idempotencyKey.trim().length < 8) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key header (>= 8 chars) is required',
			);
		}

		const rate = this.store.consumeRateLimit(ctx.tenantId, 'R09-F35');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Per-tenant rate limit exceeded for R09-F35',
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
					'Idempotency key refers to a soft-deleted agent run and cannot be resurrected',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateAutonomousAgentRunInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F35 autonomous agent payload',
				{issues: parsed.error.issues},
			);
		}

		const input = parsed.data;
		const executionOrder = validateAcyclicDag(
			input.planSteps.map((s) => ({id: s.id, dependsOn: s.dependsOn})),
		);

		let degraded = false;
		let fallbackMode: string | null = null;
		if (
			this.breaker.getState(ctx.tenantId) === 'OPEN' ||
			input.simulatePlannerOutage
		) {
			if (input.simulatePlannerOutage) {
				this.breaker.recordFailure(ctx.tenantId);
			}
			degraded = true;
			fallbackMode = 'single_step_deterministic_plan';
		} else {
			this.breaker.recordSuccess(ctx.tenantId);
		}

		const effectiveOrder = degraded
			? executionOrder.slice(0, 1)
			: executionOrder;
		const spinUpSlaMet = input.sandboxSpinUpMs < 1500;
		const planDigestSha256 = canonicalSha256({
			tenantId: ctx.tenantId,
			goal: input.goal,
			executionOrder: effectiveOrder,
			budgetCents: input.budgetCents,
		});

		const payload: AutonomousAgentRunPayload = {
			goal: input.goal,
			maxIterations: input.maxIterations,
			budgetCents: input.budgetCents,
			sandboxSpinUpMs: input.sandboxSpinUpMs,
			spinUpSlaMet,
			executionOrder: effectiveOrder,
			planDigestSha256,
			degraded,
			fallbackMode,
			plannedAt: new Date().toISOString(),
		};

		const id = `agt_${randomUUID()}`;
		const record = this.adapter.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey,
			status: 'PLANNED',
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: 'R09-F35',
			entityId: record.id,
			actorId: ctx.actorId,
			units: effectiveOrder.length,
			unitType: 'agent_plan_steps',
			idempotencyKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F35_EVENT_TYPE,
			source: '/api/v2/remotion/self-optimizing-autonomous-domain-agent-v2',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'AGENT_RUN_PLANNED',
				stepCount: effectiveOrder.length,
				spinUpSlaMet,
			},
		});

		return {record, replayed: false};
	}

	getById(
		ctx: RequestContext,
		id: string,
	): EntityRecord<AutonomousAgentRunPayload> {
		const record = this.adapter.getActiveById(ctx.tenantId, id);
		if (!record) {
			throw new DomainHttpError(404, 'NOT_FOUND', `Agent run ${id} not found`);
		}
		return record;
	}

	list(
		ctx: RequestContext,
		limit = 50,
	): EntityRecord<AutonomousAgentRunPayload>[] {
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: RequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<AutonomousAgentRunPayload> {
		const parsed = UpdateAutonomousAgentRunInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F35 update payload',
				{issues: parsed.error.issues},
			);
		}
		const current = this.adapter.getActiveById(ctx.tenantId, id);
		if (!current) {
			throw new DomainHttpError(404, 'NOT_FOUND', `Agent run ${id} not found`);
		}
		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: parsed.data.status ?? current.status,
			payload: current.payload,
		});

		this.store.appendAuditEvent({
			eventType: R09F35_EVENT_TYPE,
			source: '/api/v2/remotion/self-optimizing-autonomous-domain-agent-v2',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {action: 'UPDATED', status: updated.status},
		});

		return updated;
	}

	remove(
		ctx: RequestContext,
		id: string,
	): EntityRecord<AutonomousAgentRunPayload> {
		const deleted = this.adapter.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: R09F35_EVENT_TYPE,
			source: '/api/v2/remotion/self-optimizing-autonomous-domain-agent-v2',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {action: 'SOFT_DELETED', deletedAt: deleted.deletedAt},
		});
		return deleted;
	}
}
