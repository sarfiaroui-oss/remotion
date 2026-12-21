import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	TenantCircuitBreaker,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import type {R09Batch14Database} from '../../core/database/r09_batch14_store';
import {transpileFigmaLottieToTsx} from './figma_lottie_to_typed_tsx_transpiler_adapter';
import {
	CreateFigmaLottieTsxInputSchema,
	UpdateFigmaLottieTsxInputSchema,
	type FigmaLottieTsxPayload,
} from './figma_lottie_to_typed_tsx_transpiler_schema';

export type FigmaLottieRequestContext = {
	tenantId: string;
	actorId: string;
	correlationId: string;
};

export class FigmaLottieTranspilerService {
	private readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
	private readonly inFlight = new Map<
		string,
		Promise<EntityRecord<FigmaLottieTsxPayload>>
	>();

	constructor(
		private readonly store: R09Batch14Database,
		private readonly signingSecret: string,
	) {}

	async create(
		ctx: FigmaLottieRequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): Promise<{record: EntityRecord<FigmaLottieTsxPayload>; replayed: boolean}> {
		const tenantId = ctx.tenantId;
		const rate = this.store.consumeRateLimit(tenantId, 'r09-f66', 40, 2);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F66',
			);
		}
		if (this.circuitBreaker.getState(tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				'Circuit breaker open for R09-F66',
			);
		}

		const normalizedKey = idempotencyKey.trim() || `f66_${randomUUID()}`;
		const flightKey = `${tenantId}:R09-F66:${normalizedKey}`;
		if (this.inFlight.has(flightKey)) {
			const record = await this.inFlight.get(flightKey)!;
			return {record, replayed: true};
		}

		const existing = this.store.f66FigmaLottieRepo.findByIdempotencyKey(
			tenantId,
			normalizedKey,
		);
		if (existing) {
			return {record: existing, replayed: true};
		}

		const parsed = CreateFigmaLottieTsxInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid Figma/Lottie transpiler payload',
				{
					issues: parsed.error.issues.map((i) => ({
						path: i.path.map(String).join('.'),
						message: i.message,
					})),
				},
			);
		}

		const exec = (async () => {
			try {
				const payload = transpileFigmaLottieToTsx(
					tenantId,
					parsed.data,
					this.signingSecret,
				);
				const id = `r09_f66_${randomUUID()}`;
				const status =
					payload.svgRasterFallbackCount > 0
						? 'TRANSPILED_WITH_SVG_FALLBACK'
						: 'TRANSPILED';
				const record = this.store.f66FigmaLottieRepo.insert({
					id,
					tenantId,
					idempotencyKey: normalizedKey,
					status,
					payload,
				});

				this.store.recordUsage({
					tenantId,
					featureId: 'R09-F66',
					actorId: ctx.actorId,
					entityId: id,
					units: payload.totalNodes,
					unitType: 'design_nodes_transpiled',
					idempotencyKey: normalizedKey,
				});
				this.store.appendAuditEvent({
					eventType: 'com.remotion.r09.f66.figma_lottie.transpiled',
					source: '/compiler/figma-lottie',
					tenantId,
					actorId: ctx.actorId,
					entityId: id,
					data: {
						sourceType: payload.sourceType,
						layoutFidelityPct: payload.layoutFidelityPct,
						svgRasterFallbackCount: payload.svgRasterFallbackCount,
					},
				});
				this.store.enqueueOutbox({
					tenantId,
					eventType: 'com.remotion.r09.f66.figma_lottie.transpiled',
					entityId: id,
					payload: {
						id,
						compositionId: payload.compositionId,
						tsxSha256Hex: payload.tsxSha256Hex,
					},
				});
				this.circuitBreaker.recordSuccess(tenantId);
				return record;
			} catch (err) {
				if (!(err instanceof DomainHttpError && err.status < 500)) {
					this.circuitBreaker.recordFailure(tenantId);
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

	list(
		ctx: FigmaLottieRequestContext,
		limit = 50,
	): EntityRecord<FigmaLottieTsxPayload>[] {
		return this.store.f66FigmaLottieRepo.listActive(ctx.tenantId, limit);
	}

	getById(
		ctx: FigmaLottieRequestContext,
		id: string,
	): EntityRecord<FigmaLottieTsxPayload> {
		const raw = this.store.f66FigmaLottieRepo.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Figma/Lottie transpilation ${id} not found`,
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
				'RESOURCE_DELETED',
				`Figma/Lottie transpilation ${id} was soft-deleted`,
			);
		}
		return raw;
	}

	update(
		ctx: FigmaLottieRequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<FigmaLottieTsxPayload> {
		const parsed = UpdateFigmaLottieTsxInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid Figma/Lottie update payload',
				{
					issues: parsed.error.issues.map((i) => ({
						path: i.path.map(String).join('.'),
						message: i.message,
					})),
				},
			);
		}

		const current = this.getById(ctx, id);
		const nextPayload = transpileFigmaLottieToTsx(
			ctx.tenantId,
			{
				designTitle: parsed.data.designTitle ?? current.payload.designTitle,
				compositionId: current.payload.compositionId,
				sourceType: current.payload.sourceType,
				sourceAssetUrl: current.payload.sourceAssetUrl ?? undefined,
				oauthScopes:
					current.payload.sourceType === 'figma' ? ['file_read'] : [],
				nodes: parsed.data.nodes ?? [
					{
						nodeId: 'n_root',
						name: 'RootFrame',
						type: 'FRAME',
						width: 1920,
						height: 1080,
						hasComplexMask: current.payload.svgRasterFallbackCount > 0,
						opacity: 1,
					},
				],
				targetFps: parsed.data.targetFps ?? current.payload.targetFps,
				durationInFrames: current.payload.durationInFrames,
			},
			this.signingSecret,
		);

		const updated = this.store.f66FigmaLottieRepo.updateWithVersion({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status:
				nextPayload.svgRasterFallbackCount > 0
					? 'TRANSPILED_WITH_SVG_FALLBACK'
					: 'TRANSPILED',
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: 'com.remotion.r09.f66.figma_lottie.updated',
			source: '/compiler/figma-lottie',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: id,
			data: {version: updated.version},
		});
		return updated;
	}

	softDelete(
		ctx: FigmaLottieRequestContext,
		id: string,
	): EntityRecord<FigmaLottieTsxPayload> {
		const deleted = this.store.f66FigmaLottieRepo.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: 'com.remotion.r09.f66.figma_lottie.deleted',
			source: '/compiler/figma-lottie',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: id,
			data: {deletedAt: deleted.deletedAt},
		});
		return deleted;
	}
}
