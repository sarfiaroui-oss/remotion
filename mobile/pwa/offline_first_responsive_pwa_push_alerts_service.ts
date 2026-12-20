import {randomUUID} from 'node:crypto';
import {
	assertSsrfSafeUrl,
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import {R09Batch7Database} from '../../core/database/r09_batch7_store';
import {MobileSyncCursorSqliteAdapter} from './offline_first_responsive_pwa_push_alerts_adapter';
import {
	CreateMobileSyncCursorInputSchema,
	type MobilePwaRequestContext,
	type MobileSyncCursorPayload,
	R09F34_EVENT_TYPE,
	R09F34_FEATURE_ID,
	R09F34_SOURCE,
	UpdateMobileSyncCursorInputSchema,
} from './offline_first_responsive_pwa_push_alerts_schema';

export class OfflinePwaSyncService {
	private readonly store: R09Batch7Database;
	private readonly adapter: MobileSyncCursorSqliteAdapter;
	private readonly breaker = new TenantCircuitBreaker(5, 30_000, 30_000);

	constructor(store: R09Batch7Database) {
		this.store = store;
		this.adapter = new MobileSyncCursorSqliteAdapter(store);
	}

	private enforceRateLimit(tenantId: string): void {
		const rateLimit = this.store.consumeRateLimit(tenantId, R09F34_FEATURE_ID);
		if (!rateLimit.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMIT_EXCEEDED',
				`Rate limit exceeded for ${R09F34_FEATURE_ID}`,
				{retryAfterMs: rateLimit.retryAfterMs},
			);
		}
	}

	private normalizeIdempotencyKey(idempotencyKey: string): string {
		const normalized = idempotencyKey.trim();
		if (normalized.length === 0) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key header is required',
			);
		}
		return normalized;
	}

	create(
		ctx: MobilePwaRequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<MobileSyncCursorPayload>; replayed: boolean} {
		this.enforceRateLimit(ctx.tenantId);
		const normalizedKey = this.normalizeIdempotencyKey(idempotencyKey);

		const parsed = CreateMobileSyncCursorInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid mobile sync cursor input',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;

		assertSsrfSafeUrl(input.pushEndpointUrl);

		const existing = this.adapter.findByIdempotencyKey(
			ctx.tenantId,
			normalizedKey,
		);
		if (existing !== null) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Soft-deleted mobile sync cursor cannot be replayed',
				);
			}
			return {record: existing, replayed: true};
		}

		const breakerState = this.breaker.getState(ctx.tenantId);
		let degraded = false;
		let fallbackMode: 'opfs_local_queue_defer' | null = null;
		let status: 'SYNCED' | 'QUEUED' = 'SYNCED';

		if (breakerState === 'OPEN') {
			degraded = true;
			fallbackMode = 'opfs_local_queue_defer';
			status = 'QUEUED';
		} else if (input.simulatePushOutage === true) {
			this.breaker.recordFailure(ctx.tenantId);
			degraded = true;
			fallbackMode = 'opfs_local_queue_defer';
			status = 'QUEUED';
		} else {
			this.breaker.recordSuccess(ctx.tenantId);
			status = input.queuedMutations > 0 ? 'QUEUED' : 'SYNCED';
		}

		const pwaSlaMet = input.lighthousePwaScore >= 95;
		const cursorDigestSha256 = canonicalSha256({
			tenantId: ctx.tenantId,
			deviceId: input.deviceId,
			clientSeq: input.clientSeq,
			pushEndpointUrl: input.pushEndpointUrl,
		});

		const payload: MobileSyncCursorPayload = {
			deviceId: input.deviceId,
			clientSeq: input.clientSeq,
			queuedMutations: input.queuedMutations,
			pushEndpointUrl: input.pushEndpointUrl,
			lighthousePwaScore: input.lighthousePwaScore,
			pwaSlaMet,
			cursorDigestSha256,
			degraded,
			fallbackMode,
		};

		const record = this.adapter.insert({
			id: `msc_${randomUUID()}`,
			tenantId: ctx.tenantId,
			idempotencyKey: normalizedKey,
			status,
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: R09F34_FEATURE_ID,
			entityId: record.id,
			actorId: ctx.actorId,
			units: input.queuedMutations,
			unitType: 'pwa_sync_mutations',
			idempotencyKey: normalizedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F34_EVENT_TYPE,
			source: R09F34_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'create',
				status: record.status,
				version: record.version,
				deviceId: payload.deviceId,
				clientSeq: payload.clientSeq,
				queuedMutations: payload.queuedMutations,
				pwaSlaMet: payload.pwaSlaMet,
				degraded: payload.degraded,
				fallbackMode: payload.fallbackMode,
				cursorDigestSha256: payload.cursorDigestSha256,
			},
		});

		return {record, replayed: false};
	}

	getById(
		ctx: MobilePwaRequestContext,
		id: string,
	): EntityRecord<MobileSyncCursorPayload> {
		const raw = this.adapter.getRawById(id);
		if (raw === null) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Mobile sync cursor ${id} not found`,
			);
		}
		if (raw.tenantId !== ctx.tenantId) {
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
				`Mobile sync cursor ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	list(
		ctx: MobilePwaRequestContext,
		limit = 50,
	): EntityRecord<MobileSyncCursorPayload>[] {
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: MobilePwaRequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<MobileSyncCursorPayload> {
		this.enforceRateLimit(ctx.tenantId);

		const parsed = UpdateMobileSyncCursorInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid mobile sync cursor update input',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;

		const current = this.getById(ctx, id);
		const nextClientSeq = input.clientSeq ?? current.payload.clientSeq;
		const nextStatus = input.status ?? current.status;
		const nextCursorDigestSha256 = canonicalSha256({
			tenantId: ctx.tenantId,
			deviceId: current.payload.deviceId,
			clientSeq: nextClientSeq,
			pushEndpointUrl: current.payload.pushEndpointUrl,
		});

		const nextPayload: MobileSyncCursorPayload = {
			...current.payload,
			clientSeq: nextClientSeq,
			cursorDigestSha256: nextCursorDigestSha256,
		};

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: input.expectedVersion,
			status: nextStatus,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F34_EVENT_TYPE,
			source: R09F34_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'update',
				status: updated.status,
				version: updated.version,
				deviceId: updated.payload.deviceId,
				clientSeq: updated.payload.clientSeq,
				cursorDigestSha256: updated.payload.cursorDigestSha256,
			},
		});

		return updated;
	}

	remove(
		ctx: MobilePwaRequestContext,
		id: string,
	): EntityRecord<MobileSyncCursorPayload> {
		this.enforceRateLimit(ctx.tenantId);

		const deleted = this.adapter.softDelete(ctx.tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F34_EVENT_TYPE,
			source: R09F34_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {
				action: 'delete',
				status: deleted.status,
				version: deleted.version,
				deletedAt: deleted.deletedAt,
			},
		});

		return deleted;
	}
}
