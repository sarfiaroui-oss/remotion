import {randomUUID} from 'node:crypto';
import {
	validateAcyclicDag,
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch6Database} from '../../core/database/r09_batch6_store';
import {R42LightRagGraphAdapter} from './r42_lightrag_multi_hop_context_enrichment_adapter';
import {
	CreateGraphEnrichmentInputSchema,
	type GraphEnrichmentPayload,
	R09F28_EVENT_TYPE,
	UpdateGraphEnrichmentInputSchema,
} from './r42_lightrag_multi_hop_context_enrichment_schema';

export type RequestContext = {
	tenantId: string;
	actorId: string;
};

export class R42LightRagGraphService {
	private readonly store: R09Batch6Database;
	private readonly adapter: R42LightRagGraphAdapter;
	private readonly breaker: TenantCircuitBreaker;

	constructor(store: R09Batch6Database) {
		this.store = store;
		this.adapter = new R42LightRagGraphAdapter(store);
		this.breaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	create(
		ctx: RequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<GraphEnrichmentPayload>; replayed: boolean} {
		if (!idempotencyKey || idempotencyKey.trim().length < 8) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key header (>= 8 chars) is required',
			);
		}

		const rate = this.store.consumeRateLimit(ctx.tenantId, 'R09-F28');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Per-tenant rate limit exceeded for R09-F28',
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
					'Idempotency key refers to a soft-deleted graph enrichment and cannot be resurrected',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateGraphEnrichmentInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F28 LightRAG graph payload',
				{issues: parsed.error.issues},
			);
		}

		const input = parsed.data;
		const nodeSet = new Set<string>([input.seedEntity]);
		const adj = new Map<string, string[]>();
		for (const edge of input.edges) {
			nodeSet.add(edge.fromEntity);
			nodeSet.add(edge.toEntity);
			const list = adj.get(edge.fromEntity) ?? [];
			list.push(edge.toEntity);
			adj.set(edge.fromEntity, list);
		}

		if (input.enforceAcyclic) {
			const dagNodes = [...nodeSet].map((id) => ({
				id,
				dependsOn: input.edges
					.filter((e) => e.toEntity === id)
					.map((e) => e.fromEntity),
			}));
			validateAcyclicDag(dagNodes);
		}

		let degraded = false;
		let fallbackMode: string | null = null;
		if (
			this.breaker.getState(ctx.tenantId) === 'OPEN' ||
			input.simulateGraphOutage
		) {
			if (input.simulateGraphOutage) {
				this.breaker.recordFailure(ctx.tenantId);
			}
			degraded = true;
			fallbackMode = 'one_hop_lexical_neighbor_fallback';
		} else {
			this.breaker.recordSuccess(ctx.tenantId);
		}

		const effectiveHops = degraded ? 1 : input.maxHops;
		const visited = new Set<string>([input.seedEntity]);
		const queue: Array<{node: string; depth: number}> = [
			{node: input.seedEntity, depth: 0},
		];
		let traversedEdgeCount = 0;

		while (queue.length > 0) {
			const current = queue.shift();
			if (!current || current.depth >= effectiveHops) {
				continue;
			}
			const neighbors = adj.get(current.node) ?? [];
			for (const next of neighbors) {
				traversedEdgeCount += 1;
				if (!visited.has(next)) {
					visited.add(next);
					queue.push({node: next, depth: current.depth + 1});
				}
			}
		}

		const reachedEntities = [...visited].sort();
		const graphDigestSha256 = canonicalSha256({
			tenantId: ctx.tenantId,
			seedEntity: input.seedEntity,
			reachedEntities,
			traversedEdgeCount,
		});

		const payload: GraphEnrichmentPayload = {
			seedEntity: input.seedEntity,
			maxHops: effectiveHops,
			reachedEntities,
			traversedEdgeCount,
			graphDigestSha256,
			degraded,
			fallbackMode,
			enrichedAt: new Date().toISOString(),
		};

		const id = `rag_${randomUUID()}`;
		const record = this.adapter.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey,
			status: 'ENRICHED',
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: 'R09-F28',
			entityId: record.id,
			actorId: ctx.actorId,
			units: reachedEntities.length,
			unitType: 'graph_entities_enriched',
			idempotencyKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F28_EVENT_TYPE,
			source: '/api/v2/remotion/r42-lightrag-multi-hop-context-enrichment',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'ENRICHED',
				seedEntity: input.seedEntity,
				reachedCount: reachedEntities.length,
			},
		});

		return {record, replayed: false};
	}

	getById(
		ctx: RequestContext,
		id: string,
	): EntityRecord<GraphEnrichmentPayload> {
		const record = this.adapter.getActiveById(ctx.tenantId, id);
		if (!record) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Graph enrichment ${id} not found`,
			);
		}
		return record;
	}

	list(
		ctx: RequestContext,
		limit = 50,
	): EntityRecord<GraphEnrichmentPayload>[] {
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: RequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<GraphEnrichmentPayload> {
		const parsed = UpdateGraphEnrichmentInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F28 update payload',
				{issues: parsed.error.issues},
			);
		}
		const current = this.adapter.getActiveById(ctx.tenantId, id);
		if (!current) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Graph enrichment ${id} not found`,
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
			eventType: R09F28_EVENT_TYPE,
			source: '/api/v2/remotion/r42-lightrag-multi-hop-context-enrichment',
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
	): EntityRecord<GraphEnrichmentPayload> {
		const deleted = this.adapter.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: R09F28_EVENT_TYPE,
			source: '/api/v2/remotion/r42-lightrag-multi-hop-context-enrichment',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {action: 'SOFT_DELETED', deletedAt: deleted.deletedAt},
		});
		return deleted;
	}
}
