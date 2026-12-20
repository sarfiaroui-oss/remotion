import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch12Database} from '../../core/database/r09_batch12_store';
import {
	buildMogrtNextBridgePayload,
	verifyMogrtNextPackageSignature,
} from './r23_opencut_parametric_mogrt_next_bridge_adapter';
import {
	CreateMogrtNextBridgeInputSchema,
	type MogrtNextBridgePayload,
	UpdateMogrtNextBridgeInputSchema,
} from './r23_opencut_parametric_mogrt_next_bridge_schema';

const FEATURE_ID = 'R09-F59' as const;
const EVENT_TYPE = 'com.atelier.r09.r09_f59_mogrt_next_bridge.v1';
const AUDIT_SOURCE = '/api/v2/remotion/r09-f59-mogrt-next-bridge';

export type MogrtNextBridgeContext = {
	tenantId: string;
	actorId: string;
};

export class MogrtNextBridgeService {
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(private readonly store: R09Batch12Database) {
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private enforceGuards(tenantId: string): void {
		if (this.circuitBreaker.getState(tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_BREAKER_OPEN',
				'Circuit breaker is open for R09-F59 MOGRT-Next bridge operations',
			);
		}
		const rate = this.store.consumeRateLimit(tenantId, FEATURE_ID);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F59 MOGRT-Next bridge operations',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	private getActiveOrThrow(
		tenantId: string,
		id: string,
	): EntityRecord<MogrtNextBridgePayload> {
		const raw = this.store.f59Repo.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`MOGRT-Next bridge package ${id} not found`,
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
				`MOGRT-Next bridge package ${id} has been deleted`,
			);
		}
		return raw;
	}

	list(
		ctx: MogrtNextBridgeContext,
		limit = 50,
	): EntityRecord<MogrtNextBridgePayload>[] {
		this.enforceGuards(ctx.tenantId);
		return this.store.f59Repo.listActive(ctx.tenantId, limit);
	}

	get(
		ctx: MogrtNextBridgeContext,
		id: string,
	): EntityRecord<MogrtNextBridgePayload> {
		this.enforceGuards(ctx.tenantId);
		return this.getActiveOrThrow(ctx.tenantId, id);
	}

	create(
		ctx: MogrtNextBridgeContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<MogrtNextBridgePayload>; replayed: boolean} {
		this.enforceGuards(ctx.tenantId);

		const existing = this.store.f59Repo.findByIdempotencyKey(
			ctx.tenantId,
			idempotencyKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted MOGRT-Next bridge package',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateMogrtNextBridgeInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues.map((i) => i.message).join('; '),
			);
		}

		let payload: MogrtNextBridgePayload;
		try {
			payload = buildMogrtNextBridgePayload(parsed.data);
			this.circuitBreaker.recordSuccess(ctx.tenantId);
		} catch (err) {
			if (!(
				err instanceof DomainHttpError &&
				err.status >= 400 &&
				err.status < 500
			)) {
				this.circuitBreaker.recordFailure(ctx.tenantId);
			}
			throw err;
		}

		const record = this.store.f59Repo.insert({
			id: `f59_${randomUUID()}`,
			tenantId: ctx.tenantId,
			idempotencyKey,
			status: payload.proxy60fpsSlaMet ? 'READY_LIVE_PROXY' : 'READY_PRERENDER',
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: FEATURE_ID,
			entityId: record.id,
			actorId: ctx.actorId,
			units: payload.props.length,
			unitType: 'mogrt_next_props_compiled',
			idempotencyKey,
		});
		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'CREATED',
				compositionId: payload.compositionId,
				r23ProjectId: payload.r23ProjectId,
				targetFps: payload.targetFps,
				preRenderCacheMode: payload.preRenderCacheMode,
				proxy60fpsSlaMet: payload.proxy60fpsSlaMet,
				packageDigestSha256: payload.packageDigestSha256,
				signingKeyId: payload.signingKeyId,
			},
		});

		return {record, replayed: false};
	}

	update(
		ctx: MogrtNextBridgeContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<MogrtNextBridgePayload> {
		this.enforceGuards(ctx.tenantId);

		const parsed = UpdateMogrtNextBridgeInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues.map((i) => i.message).join('; '),
			);
		}

		const current = this.getActiveOrThrow(ctx.tenantId, id);
		const mergedResult = CreateMogrtNextBridgeInputSchema.safeParse({
			templateName: parsed.data.templateName ?? current.payload.templateName,
			compositionId: current.payload.compositionId,
			targetFps: parsed.data.targetFps ?? current.payload.targetFps,
			estimatedFrameRenderMs:
				parsed.data.estimatedFrameRenderMs ??
				current.payload.estimatedFrameRenderMs,
			wasmRuntimeVersion: current.payload.wasmRuntimeVersion,
			props: parsed.data.props ?? current.payload.props,
			r23ProjectId: current.payload.r23ProjectId,
		});
		if (!mergedResult.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				mergedResult.error.issues.map((i) => i.message).join('; '),
			);
		}

		let payload: MogrtNextBridgePayload;
		try {
			payload = buildMogrtNextBridgePayload(mergedResult.data);
			this.circuitBreaker.recordSuccess(ctx.tenantId);
		} catch (err) {
			if (!(
				err instanceof DomainHttpError &&
				err.status >= 400 &&
				err.status < 500
			)) {
				this.circuitBreaker.recordFailure(ctx.tenantId);
			}
			throw err;
		}

		const updated = this.store.f59Repo.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: payload.proxy60fpsSlaMet ? 'READY_LIVE_PROXY' : 'READY_PRERENDER',
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: FEATURE_ID,
			entityId: updated.id,
			actorId: ctx.actorId,
			units: payload.props.length,
			unitType: 'mogrt_next_props_compiled',
			idempotencyKey: `${updated.idempotencyKey}:v${updated.version}`,
		});
		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				version: updated.version,
				compositionId: payload.compositionId,
				r23ProjectId: payload.r23ProjectId,
				targetFps: payload.targetFps,
				preRenderCacheMode: payload.preRenderCacheMode,
				proxy60fpsSlaMet: payload.proxy60fpsSlaMet,
				packageDigestSha256: payload.packageDigestSha256,
				signingKeyId: payload.signingKeyId,
			},
		});

		return updated;
	}

	remove(
		ctx: MogrtNextBridgeContext,
		id: string,
	): EntityRecord<MogrtNextBridgePayload> {
		this.enforceGuards(ctx.tenantId);
		const deleted = this.store.f59Repo.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {
				action: 'SOFT_DELETED',
				version: deleted.version,
			},
		});
		return deleted;
	}

	verifyPackageSignature(payload: MogrtNextBridgePayload): boolean {
		return verifyMogrtNextPackageSignature(payload);
	}
}
