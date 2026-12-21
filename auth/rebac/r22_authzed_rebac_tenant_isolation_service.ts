import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
	validateAcyclicDag,
} from '../../core/database/r09_batch1_store';
import type {
	OutboxEntry,
	R09Batch2Database,
} from '../../core/database/r09_batch2_store';
import {R22RebacTenantIsolationAdapter} from './r22_authzed_rebac_tenant_isolation_adapter';
import {
	CreateRebacPolicyInputSchema,
	R09F09_EVENT_TYPE,
	type RebacCheck,
	type RebacDecision,
	type RebacPolicyPayload,
	type RebacTuple,
	UpdateRebacPolicyInputSchema,
} from './r22_authzed_rebac_tenant_isolation_schema';

export type RequestContext = {
	tenantId: string;
	actorId: string;
};

const RELATION_RANK: Record<'owner' | 'editor' | 'viewer', number> = {
	viewer: 1,
	editor: 2,
	owner: 3,
};

function evaluateRebacChecks(
	tuples: readonly RebacTuple[],
	checks: readonly RebacCheck[],
): RebacDecision[] {
	// Build parent inheritance map: childObject -> parentObjects
	const parentsByObject = new Map<string, string[]>();
	for (const t of tuples) {
		if (t.relation === 'parent') {
			const list = parentsByObject.get(t.object) ?? [];
			list.push(t.subject);
			parentsByObject.set(t.object, list);
		}
	}

	return checks.map((check) => {
		const requiredRank = RELATION_RANK[check.requiredRelation];
		const visited = new Set<string>();
		const queue: Array<{obj: string; path: string[]}> = [
			{obj: check.object, path: [check.object]},
		];

		while (queue.length > 0) {
			const {obj, path} = queue.shift()!;
			if (visited.has(obj)) {
				continue;
			}
			visited.add(obj);

			for (const t of tuples) {
				if (
					t.relation !== 'parent' &&
					t.subject === check.subject &&
					t.object === obj &&
					RELATION_RANK[t.relation] >= requiredRank
				) {
					return {
						subject: check.subject,
						requiredRelation: check.requiredRelation,
						object: check.object,
						allowed: true,
						matchedPath: [...path, `${t.subject}#${t.relation}@${t.object}`],
					};
				}
			}

			for (const parentObj of parentsByObject.get(obj) ?? []) {
				if (!visited.has(parentObj)) {
					queue.push({obj: parentObj, path: [...path, parentObj]});
				}
			}
		}

		return {
			subject: check.subject,
			requiredRelation: check.requiredRelation,
			object: check.object,
			allowed: false,
			matchedPath: [],
		};
	});
}

export class R22RebacTenantIsolationService {
	private readonly store: R09Batch2Database;
	private readonly adapter: R22RebacTenantIsolationAdapter;
	private readonly breaker: TenantCircuitBreaker;

	constructor(store: R09Batch2Database) {
		this.store = store;
		this.adapter = new R22RebacTenantIsolationAdapter(store);
		this.breaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	create(
		ctx: RequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<RebacPolicyPayload>; replayed: boolean} {
		if (!idempotencyKey || idempotencyKey.trim().length < 8) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key header (>= 8 chars) is required',
			);
		}

		const rate = this.store.consumeRateLimit(ctx.tenantId, 'R09-F09');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Per-tenant rate limit exceeded for R09-F09',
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
					'Idempotency key refers to a soft-deleted ReBAC policy and cannot be resurrected',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateRebacPolicyInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F09 ReBAC policy payload',
				{issues: parsed.error.issues},
			);
		}

		const input = parsed.data;
		const topologicalTupleOrder = validateAcyclicDag(
			input.tuples.map((t) => ({id: t.id, dependsOn: t.dependsOn})),
			128,
		);

		let degraded = false;
		let fallbackMode: string | null = null;
		const breakerState = this.breaker.getState(ctx.tenantId);
		if (breakerState === 'OPEN') {
			degraded = true;
			fallbackMode = 'local_rebac_snapshot_fail_closed';
		} else if (input.simulateAuthzedTimeout) {
			this.breaker.recordFailure(ctx.tenantId);
			degraded = true;
			fallbackMode = 'local_rebac_snapshot_fail_closed';
		} else {
			this.breaker.recordSuccess(ctx.tenantId);
		}

		const decisions = evaluateRebacChecks(input.tuples, input.checks);
		const id = `rebac_${randomUUID()}`;
		const outbox = this.store.enqueueOutbox({
			tenantId: ctx.tenantId,
			entityId: id,
			eventType: R09F09_EVENT_TYPE,
			payload: {
				policyName: input.policyName,
				decisionCount: decisions.length,
			},
		});

		const payload: RebacPolicyPayload = {
			policyName: input.policyName,
			topologicalTupleOrder,
			tuples: input.tuples,
			decisions,
			outboxId: outbox.outboxId,
			degraded,
			fallbackMode,
			evaluatedAt: new Date().toISOString(),
		};

		const record = this.adapter.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey,
			status: degraded ? 'DEGRADED' : 'ENFORCED',
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: 'R09-F09',
			entityId: record.id,
			actorId: ctx.actorId,
			units: input.checks.length,
			unitType: 'rebac_checks',
			idempotencyKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F09_EVENT_TYPE,
			source: '/api/v2/remotion/r22-authzed-rebac-tenant-isolation',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'CREATED',
				outboxId: outbox.outboxId,
				degraded,
				allowedCount: decisions.filter((d) => d.allowed).length,
			},
		});

		return {record, replayed: false};
	}

	replayOutbox(ctx: RequestContext, limit = 50): OutboxEntry[] {
		return this.store.replayPendingOutbox(ctx.tenantId, limit);
	}

	getById(ctx: RequestContext, id: string): EntityRecord<RebacPolicyPayload> {
		const record = this.adapter.getActiveById(ctx.tenantId, id);
		if (!record) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`ReBAC policy ${id} not found`,
			);
		}
		return record;
	}

	list(ctx: RequestContext, limit = 50): EntityRecord<RebacPolicyPayload>[] {
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: RequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<RebacPolicyPayload> {
		const parsed = UpdateRebacPolicyInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F09 update payload',
				{issues: parsed.error.issues},
			);
		}
		const current = this.adapter.getActiveById(ctx.tenantId, id);
		if (!current) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`ReBAC policy ${id} not found`,
			);
		}

		const nextTuples = parsed.data.tuples ?? current.payload.tuples;
		const nextOrder = validateAcyclicDag(
			nextTuples.map((t) => ({id: t.id, dependsOn: t.dependsOn})),
			128,
		);
		const nextChecks =
			parsed.data.checks ??
			current.payload.decisions.map((d) => ({
				subject: d.subject,
				requiredRelation: d.requiredRelation,
				object: d.object,
			}));
		const nextDecisions = evaluateRebacChecks(nextTuples, nextChecks);

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: parsed.data.status ?? current.status,
			payload: {
				...current.payload,
				topologicalTupleOrder: nextOrder,
				tuples: nextTuples,
				decisions: nextDecisions,
				evaluatedAt: new Date().toISOString(),
			},
		});

		this.store.appendAuditEvent({
			eventType: R09F09_EVENT_TYPE,
			source: '/api/v2/remotion/r22-authzed-rebac-tenant-isolation',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {action: 'UPDATED', version: updated.version},
		});

		return updated;
	}

	remove(ctx: RequestContext, id: string): EntityRecord<RebacPolicyPayload> {
		const deleted = this.adapter.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: R09F09_EVENT_TYPE,
			source: '/api/v2/remotion/r22-authzed-rebac-tenant-isolation',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {action: 'SOFT_DELETED', deletedAt: deleted.deletedAt},
		});
		return deleted;
	}
}
