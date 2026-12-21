import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	TenantCircuitBreaker,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import type {R09Batch12Database} from '../../core/database/r09_batch12_store';
import {planChromiumMultiplexerPool} from './warm_chromium_multiplexer_pool_adapter';
import {
	CreateChromiumPoolInputSchema,
	UpdateChromiumPoolInputSchema,
	type ChromiumPoolPayload,
} from './warm_chromium_multiplexer_pool_schema';

export type ChromiumPoolRequestContext = {
	tenantId: string;
	actorId: string;
	correlationId: string;
};

export class WarmChromiumMultiplexerPoolService {
	private readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
	private readonly inFlight = new Map<
		string,
		Promise<EntityRecord<ChromiumPoolPayload>>
	>();

	constructor(
		private readonly store: R09Batch12Database,
		private readonly signingSecret: string,
	) {}

	list(
		ctx: ChromiumPoolRequestContext,
		limit = 50,
	): EntityRecord<ChromiumPoolPayload>[] {
		return this.store.f60Repo.listActive(ctx.tenantId, limit);
	}

	get(
		ctx: ChromiumPoolRequestContext,
		id: string,
	): EntityRecord<ChromiumPoolPayload> {
		const row = this.store.f60Repo.getRawById(id);
		if (!row) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Warm Chromium pool ${id} not found`,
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
				`Warm Chromium pool ${id} was soft-deleted`,
			);
		}
		return row;
	}

	async create(
		ctx: ChromiumPoolRequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): Promise<{
		record: EntityRecord<ChromiumPoolPayload>;
		replayed: boolean;
	}> {
		const parsed = CreateChromiumPoolInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid Warm Chromium pool payload',
				parsed.error.flatten(),
			);
		}

		const normalizedKey = idempotencyKey.trim() || `chrp_${randomUUID()}`;
		const flightKey = `${ctx.tenantId}:R09-F60:${normalizedKey}`;

		if (this.inFlight.has(flightKey)) {
			const record = await this.inFlight.get(flightKey)!;
			return {record, replayed: true};
		}

		const existing = this.store.f60Repo.findByIdempotencyKey(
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
				'Warm Chromium pool service circuit breaker is open for this tenant',
			);
		}

		const exec = (async () => {
			try {
				const payload = planChromiumMultiplexerPool(
					ctx.tenantId,
					parsed.data,
					this.signingSecret,
				);
				const id = `chrp_${randomUUID()}`;
				const status = payload.autoRecycleTriggered ? 'RECYCLING' : 'WARM';
				const record = this.store.f60Repo.insert({
					id,
					tenantId: ctx.tenantId,
					idempotencyKey: normalizedKey,
					status,
					payload,
				});
				this.store.recordUsage({
					tenantId: ctx.tenantId,
					featureId: 'R09-F60',
					entityId: id,
					actorId: ctx.actorId,
					units: payload.totalWarmTabs,
					unitType: 'warm_chromium_tab_slot',
					idempotencyKey: normalizedKey,
				});
				this.store.appendAuditEvent({
					tenantId: ctx.tenantId,
					actorId: ctx.actorId,
					entityId: id,
					eventType: 'remotion.r09-f60.created',
					source: '/remotion/infra/chromium-pool',
					data: {
						totalWarmTabs: payload.totalWarmTabs,
						sub200msStartSlaMet: payload.sub200msStartSlaMet,
						autoRecycleTriggered: payload.autoRecycleTriggered,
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
		ctx: ChromiumPoolRequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<ChromiumPoolPayload> {
		const parsed = UpdateChromiumPoolInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid Warm Chromium pool update payload',
				parsed.error.flatten(),
			);
		}
		const current = this.get(ctx, id);
		const merged = CreateChromiumPoolInputSchema.safeParse({
			poolName: parsed.data.poolName ?? current.payload.poolName,
			region: current.payload.region,
			warmTabsPerContainer:
				parsed.data.warmTabsPerContainer ??
				current.payload.warmTabsPerContainer,
			containerCount:
				parsed.data.containerCount ?? current.payload.containerCount,
			ramLimitMbPerContainer: current.payload.ramLimitMbPerContainer,
			estimatedTabRamMb: current.payload.estimatedTabRamMb,
			maxJobsBeforeRecycle:
				parsed.data.maxJobsBeforeRecycle ??
				current.payload.maxJobsBeforeRecycle,
			strictOriginCookieWipe:
				parsed.data.strictOriginCookieWipe ??
				current.payload.strictOriginCookieWipe,
			observedWarmStartMs:
				parsed.data.observedWarmStartMs ?? current.payload.observedWarmStartMs,
			coldBootBaselineMs: current.payload.coldBootBaselineMs,
			jobsExecutedSinceRecycle:
				parsed.data.jobsExecutedSinceRecycle ??
				current.payload.jobsExecutedSinceRecycle,
		});
		if (!merged.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Merged Warm Chromium pool payload failed validation',
				merged.error.flatten(),
			);
		}

		if (this.circuitBreaker.getState(ctx.tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				'Warm Chromium pool service circuit breaker is open for this tenant',
			);
		}

		try {
			const nextPayload = planChromiumMultiplexerPool(
				ctx.tenantId,
				merged.data,
				this.signingSecret,
			);
			const updated = this.store.f60Repo.updateWithOptimisticLock({
				id,
				tenantId: ctx.tenantId,
				expectedVersion: parsed.data.expectedVersion,
				status: nextPayload.autoRecycleTriggered ? 'RECYCLING' : 'WARM',
				payload: nextPayload,
			});
			this.store.appendAuditEvent({
				tenantId: ctx.tenantId,
				actorId: ctx.actorId,
				entityId: id,
				eventType: 'remotion.r09-f60.updated',
				source: '/remotion/infra/chromium-pool',
				data: {
					version: updated.version,
					autoRecycleTriggered: nextPayload.autoRecycleTriggered,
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

	remove(
		ctx: ChromiumPoolRequestContext,
		id: string,
	): EntityRecord<ChromiumPoolPayload> {
		this.get(ctx, id);
		const deleted = this.store.f60Repo.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: id,
			eventType: 'remotion.r09-f60.deleted',
			source: '/remotion/infra/chromium-pool',
			data: {softDeleted: true},
		});
		return deleted;
	}
}
