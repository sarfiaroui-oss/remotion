import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch5Database} from '../../core/database/r09_batch5_store';
import {R11CrdtMultiplayerAdapter} from './r11_crdt_multiplayer_co_editing_presence_adapter';
import {
	type CrdtDeltaOperation,
	type CrdtSnapshotPayload,
	CreateCrdtSnapshotInputSchema,
	R09F22_EVENT_TYPE,
	UpdateCrdtSnapshotInputSchema,
} from './r11_crdt_multiplayer_co_editing_presence_schema';

export type RequestContext = {
	tenantId: string;
	actorId: string;
};

function mergeCrdtOperations(
	baseStateVector: Record<string, number>,
	baseFields: Record<
		string,
		{
			value: string | number | boolean | null;
			lamportClock: number;
			clientId: string;
		}
	>,
	ops: readonly CrdtDeltaOperation[],
): {
	stateVector: Record<string, number>;
	resolvedFields: Record<
		string,
		{
			value: string | number | boolean | null;
			lamportClock: number;
			clientId: string;
		}
	>;
} {
	const stateVector: Record<string, number> = {...baseStateVector};
	const resolvedFields: Record<
		string,
		{
			value: string | number | boolean | null;
			lamportClock: number;
			clientId: string;
		}
	> = {...baseFields};

	for (const op of ops) {
		stateVector[op.clientId] = Math.max(
			stateVector[op.clientId] ?? 0,
			op.lamportClock,
		);
		const existing = resolvedFields[op.fieldPath];
		const wins =
			!existing ||
			op.lamportClock > existing.lamportClock ||
			(op.lamportClock === existing.lamportClock &&
				op.clientId > existing.clientId);
		if (wins) {
			resolvedFields[op.fieldPath] = {
				value: op.value,
				lamportClock: op.lamportClock,
				clientId: op.clientId,
			};
		}
	}

	return {stateVector, resolvedFields};
}

export class R11CrdtMultiplayerService {
	private readonly store: R09Batch5Database;
	private readonly adapter: R11CrdtMultiplayerAdapter;
	private readonly breaker: TenantCircuitBreaker;

	constructor(store: R09Batch5Database) {
		this.store = store;
		this.adapter = new R11CrdtMultiplayerAdapter(store);
		this.breaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	create(
		ctx: RequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<CrdtSnapshotPayload>; replayed: boolean} {
		if (!idempotencyKey || idempotencyKey.trim().length < 8) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key header (>= 8 chars) is required',
			);
		}

		const rate = this.store.consumeRateLimit(ctx.tenantId, 'R09-F22');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Per-tenant rate limit exceeded for R09-F22',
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
					'Idempotency key refers to a soft-deleted CRDT snapshot and cannot be resurrected',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateCrdtSnapshotInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F22 CRDT snapshot payload',
				{issues: parsed.error.issues},
			);
		}

		const input = parsed.data;
		let degraded = false;
		let fallbackMode: string | null = null;
		if (
			this.breaker.getState(ctx.tenantId) === 'OPEN' ||
			input.simulateWsOutage
		) {
			if (input.simulateWsOutage) {
				this.breaker.recordFailure(ctx.tenantId);
			}
			degraded = true;
			fallbackMode = 'http_delta_polling_sync';
		} else {
			this.breaker.recordSuccess(ctx.tenantId);
		}

		const merged = mergeCrdtOperations({}, {}, input.operations);
		const compactedDigestSha256 = canonicalSha256({
			tenantId: ctx.tenantId,
			documentId: input.documentId,
			stateVector: merged.stateVector,
			resolvedFields: merged.resolvedFields,
		});

		const payload: CrdtSnapshotPayload = {
			documentId: input.documentId,
			activeEditors: [...new Set(input.activeEditors)].sort(),
			stateVector: merged.stateVector,
			resolvedFields: merged.resolvedFields,
			operationCount: input.operations.length,
			compactedDigestSha256,
			degraded,
			fallbackMode,
			syncedAt: new Date().toISOString(),
		};

		const id = `crdt_${randomUUID()}`;
		const record = this.adapter.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey,
			status: 'SYNCED',
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: 'R09-F22',
			entityId: record.id,
			actorId: ctx.actorId,
			units: input.operations.length,
			unitType: 'crdt_delta_ops',
			idempotencyKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F22_EVENT_TYPE,
			source: '/api/v2/remotion/r11-crdt-multiplayer-co-editing-presence',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'SYNCED',
				documentId: input.documentId,
				operationCount: input.operations.length,
			},
		});

		return {record, replayed: false};
	}

	getById(ctx: RequestContext, id: string): EntityRecord<CrdtSnapshotPayload> {
		const record = this.adapter.getActiveById(ctx.tenantId, id);
		if (!record) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`CRDT snapshot ${id} not found`,
			);
		}
		return record;
	}

	list(ctx: RequestContext, limit = 50): EntityRecord<CrdtSnapshotPayload>[] {
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: RequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<CrdtSnapshotPayload> {
		const parsed = UpdateCrdtSnapshotInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F22 update payload',
				{issues: parsed.error.issues},
			);
		}
		const current = this.adapter.getActiveById(ctx.tenantId, id);
		if (!current) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`CRDT snapshot ${id} not found`,
			);
		}

		const appended = parsed.data.appendOperations ?? [];
		const merged = mergeCrdtOperations(
			current.payload.stateVector,
			current.payload.resolvedFields,
			appended,
		);
		const compactedDigestSha256 = canonicalSha256({
			tenantId: ctx.tenantId,
			documentId: current.payload.documentId,
			stateVector: merged.stateVector,
			resolvedFields: merged.resolvedFields,
		});

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: parsed.data.status ?? current.status,
			payload: {
				...current.payload,
				stateVector: merged.stateVector,
				resolvedFields: merged.resolvedFields,
				operationCount: current.payload.operationCount + appended.length,
				compactedDigestSha256,
				syncedAt: new Date().toISOString(),
			},
		});

		this.store.appendAuditEvent({
			eventType: R09F22_EVENT_TYPE,
			source: '/api/v2/remotion/r11-crdt-multiplayer-co-editing-presence',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'DELTA_MERGED',
				appendedOps: appended.length,
				status: updated.status,
			},
		});

		return updated;
	}

	remove(ctx: RequestContext, id: string): EntityRecord<CrdtSnapshotPayload> {
		const deleted = this.adapter.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: R09F22_EVENT_TYPE,
			source: '/api/v2/remotion/r11-crdt-multiplayer-co-editing-presence',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {action: 'SOFT_DELETED', deletedAt: deleted.deletedAt},
		});
		return deleted;
	}
}
