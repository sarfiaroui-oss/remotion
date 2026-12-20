import {randomUUID} from 'node:crypto';
import type {z} from 'zod';
import {
	DomainHttpError,
	TenantCircuitBreaker,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import type {R09Batch13Database} from '../../core/database/r09_batch13_store';
import {buildHdr10ProresPipePayload} from './broadcast_hdr10_prores_4444_alpha_pipe_adapter';
import {
	CreateHdr10ProresPipeInputSchema,
	UpdateHdr10ProresPipeInputSchema,
	type Hdr10ProresPipePayload,
} from './broadcast_hdr10_prores_4444_alpha_pipe_schema';

const FEATURE_ID = 'R09-F65';
const EVENT_SOURCE = '/remotion/broadcast/hdr10-prores';

export type Hdr10ProresPipeRequestContext = {
	tenantId: string;
	actorId: string;
	correlationId: string;
};

export type Hdr10ProresOutboxEvent = {
	outboxId: string;
	tenantId: string;
	entityId: string;
	eventType: string;
	correlationId: string;
	payload: Record<string, unknown>;
	createdAt: string;
};

function formatZodIssues(error: z.ZodError): Record<string, unknown> {
	return {
		issues: error.issues.map((i) => ({
			path: i.path.map(String).join('.'),
			code: i.code,
			message: i.message,
		})),
	};
}

export class Hdr10ProresPipeService {
	private readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
	private readonly inFlight = new Map<
		string,
		Promise<EntityRecord<Hdr10ProresPipePayload>>
	>();
	private readonly outbox: Hdr10ProresOutboxEvent[] = [];

	constructor(
		private readonly store: R09Batch13Database,
		private readonly signingSecret: string,
	) {}

	private enforceRateLimit(tenantId: string): void {
		const rl = this.store.consumeRateLimit(tenantId, FEATURE_ID);
		if (!rl.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'HDR10 ProRes pipe rate limit exceeded for this tenant',
				{retryAfterMs: rl.retryAfterMs},
			);
		}
	}

	private recordOutboxEvent(
		ctx: Hdr10ProresPipeRequestContext,
		entityId: string,
		eventType: string,
		data: Record<string, unknown>,
	): Hdr10ProresOutboxEvent {
		const event: Hdr10ProresOutboxEvent = {
			outboxId: `obx_${randomUUID()}`,
			tenantId: ctx.tenantId,
			entityId,
			eventType,
			correlationId: ctx.correlationId,
			payload: data,
			createdAt: new Date().toISOString(),
		};
		this.outbox.push(event);
		this.store.appendAuditEvent({
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId,
			eventType: `${eventType}.outbox`,
			source: EVENT_SOURCE,
			data: {
				outboxId: event.outboxId,
				correlationId: ctx.correlationId,
				...data,
			},
		});
		return event;
	}

	listOutboxEvents(tenantId?: string): Hdr10ProresOutboxEvent[] {
		if (!tenantId) {
			return [...this.outbox];
		}
		return this.outbox.filter((evt) => evt.tenantId === tenantId);
	}

	list(
		ctx: Hdr10ProresPipeRequestContext,
		limit = 50,
	): EntityRecord<Hdr10ProresPipePayload>[] {
		this.enforceRateLimit(ctx.tenantId);
		return this.store.f65Hdr10ProresRepo.listActive(ctx.tenantId, limit);
	}

	getById(
		ctx: Hdr10ProresPipeRequestContext,
		id: string,
	): EntityRecord<Hdr10ProresPipePayload> {
		this.enforceRateLimit(ctx.tenantId);
		const row = this.store.f65Hdr10ProresRepo.getRawById(id);
		if (!row) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`HDR10 ProRes pipe ${id} not found`,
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
				`HDR10 ProRes pipe ${id} was soft-deleted`,
			);
		}
		return row;
	}

	async create(
		ctx: Hdr10ProresPipeRequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): Promise<{
		record: EntityRecord<Hdr10ProresPipePayload>;
		replayed: boolean;
	}> {
		this.enforceRateLimit(ctx.tenantId);

		const parsed = CreateHdr10ProresPipeInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid HDR10 ProRes pipe payload',
				formatZodIssues(parsed.error),
			);
		}

		const normalizedKey = idempotencyKey.trim() || `hdr10_${randomUUID()}`;
		const flightKey = `${ctx.tenantId}:${FEATURE_ID}:${normalizedKey}`;

		if (this.inFlight.has(flightKey)) {
			const record = await this.inFlight.get(flightKey)!;
			return {record, replayed: true};
		}

		const existing = this.store.f65Hdr10ProresRepo.findByIdempotencyKey(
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
				'HDR10 ProRes pipe service circuit breaker is open for this tenant',
			);
		}

		const exec = (async () => {
			try {
				const payload = buildHdr10ProresPipePayload(
					ctx.tenantId,
					parsed.data,
					this.signingSecret,
				);
				const id = `hdr10_${randomUUID()}`;
				const status =
					payload.deliveryMode === 'R13_CHUNKED_DOWNLOAD'
						? 'CHUNKED_READY'
						: 'READY';
				const record = this.store.f65Hdr10ProresRepo.insert({
					id,
					tenantId: ctx.tenantId,
					idempotencyKey: normalizedKey,
					status,
					payload,
				});
				this.store.recordUsage({
					tenantId: ctx.tenantId,
					featureId: FEATURE_ID,
					entityId: id,
					actorId: ctx.actorId,
					units: Math.max(1, Math.ceil(payload.estimatedFileSizeMb)),
					unitType: 'hdr10_prores_master_mb',
					idempotencyKey: normalizedKey,
				});
				const eventData: Record<string, unknown> = {
					masterName: payload.masterName,
					codec: payload.codec,
					alphaMode: payload.alphaMode,
					deltaESlaMet: payload.deltaESlaMet,
					deliveryMode: payload.deliveryMode,
					estimatedFileSizeMb: payload.estimatedFileSizeMb,
					totalChunkCount: payload.totalChunkCount,
				};
				this.store.appendAuditEvent({
					tenantId: ctx.tenantId,
					actorId: ctx.actorId,
					entityId: id,
					eventType: 'remotion.r09-f65.created',
					source: EVENT_SOURCE,
					data: eventData,
				});
				this.recordOutboxEvent(ctx, id, 'remotion.r09-f65.created', eventData);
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
		ctx: Hdr10ProresPipeRequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<Hdr10ProresPipePayload> {
		this.enforceRateLimit(ctx.tenantId);

		const parsed = UpdateHdr10ProresPipeInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid HDR10 ProRes pipe update payload',
				formatZodIssues(parsed.error),
			);
		}

		const current = this.getById(ctx, id);
		const merged = CreateHdr10ProresPipeInputSchema.safeParse({
			masterName: parsed.data.masterName ?? current.payload.masterName,
			compositionId: parsed.data.compositionId ?? current.payload.compositionId,
			codec: parsed.data.codec ?? current.payload.codec,
			bitDepth: parsed.data.bitDepth ?? current.payload.bitDepth,
			transferFunction:
				parsed.data.transferFunction ?? current.payload.transferFunction,
			colorPrimaries:
				parsed.data.colorPrimaries ?? current.payload.colorPrimaries,
			alphaMode: parsed.data.alphaMode ?? current.payload.alphaMode,
			width: parsed.data.width ?? current.payload.width,
			height: parsed.data.height ?? current.payload.height,
			durationSec: parsed.data.durationSec ?? current.payload.durationSec,
			measuredDeltaE:
				parsed.data.measuredDeltaE ?? current.payload.measuredDeltaE,
			maxCllNits: parsed.data.maxCllNits ?? current.payload.maxCllNits,
			maxFallNits: parsed.data.maxFallNits ?? current.payload.maxFallNits,
			r13ProxyBaseUrl:
				parsed.data.r13ProxyBaseUrl ??
				current.payload.r13ProxyBaseUrl ??
				undefined,
		});
		if (!merged.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Merged HDR10 ProRes pipe payload failed validation',
				formatZodIssues(merged.error),
			);
		}

		if (this.circuitBreaker.getState(ctx.tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				'HDR10 ProRes pipe service circuit breaker is open for this tenant',
			);
		}

		try {
			const nextPayload = buildHdr10ProresPipePayload(
				ctx.tenantId,
				merged.data,
				this.signingSecret,
			);
			const updated = this.store.f65Hdr10ProresRepo.updateWithOptimisticLock({
				id,
				tenantId: ctx.tenantId,
				expectedVersion: parsed.data.expectedVersion,
				status:
					nextPayload.deliveryMode === 'R13_CHUNKED_DOWNLOAD'
						? 'CHUNKED_READY'
						: 'READY',
				payload: nextPayload,
			});
			const eventData: Record<string, unknown> = {
				version: updated.version,
				codec: nextPayload.codec,
				deliveryMode: nextPayload.deliveryMode,
				estimatedFileSizeMb: nextPayload.estimatedFileSizeMb,
				totalChunkCount: nextPayload.totalChunkCount,
			};
			this.store.appendAuditEvent({
				tenantId: ctx.tenantId,
				actorId: ctx.actorId,
				entityId: id,
				eventType: 'remotion.r09-f65.updated',
				source: EVENT_SOURCE,
				data: eventData,
			});
			this.recordOutboxEvent(ctx, id, 'remotion.r09-f65.updated', eventData);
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
		ctx: Hdr10ProresPipeRequestContext,
		id: string,
	): EntityRecord<Hdr10ProresPipePayload> {
		this.enforceRateLimit(ctx.tenantId);
		this.getById(ctx, id);
		const deleted = this.store.f65Hdr10ProresRepo.softDelete(ctx.tenantId, id);
		const eventData: Record<string, unknown> = {softDeleted: true};
		this.store.appendAuditEvent({
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: id,
			eventType: 'remotion.r09-f65.deleted',
			source: EVENT_SOURCE,
			data: eventData,
		});
		this.recordOutboxEvent(ctx, id, 'remotion.r09-f65.deleted', eventData);
		return deleted;
	}
}
