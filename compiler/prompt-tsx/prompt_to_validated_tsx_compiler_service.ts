import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	TenantCircuitBreaker,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import type {R09Batch13Database} from '../../core/database/r09_batch13_store';
import {compileAndValidatePromptTsx} from './prompt_to_validated_tsx_compiler_adapter';
import {
	CreatePromptTsxInputSchema,
	UpdatePromptTsxInputSchema,
	type PromptTsxCompilerPayload,
} from './prompt_to_validated_tsx_compiler_schema';

export type PromptTsxRequestContext = {
	tenantId: string;
	actorId: string;
	correlationId: string;
};

export class PromptTsxCompilerService {
	private readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
	private readonly inFlight = new Map<
		string,
		Promise<EntityRecord<PromptTsxCompilerPayload>>
	>();

	constructor(
		private readonly store: R09Batch13Database,
		private readonly signingSecret: string,
	) {}

	async create(
		ctx: PromptTsxRequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): Promise<{
		record: EntityRecord<PromptTsxCompilerPayload>;
		replayed: boolean;
	}> {
		const tenantId = ctx.tenantId;
		const rate = this.store.consumeRateLimit(tenantId, 'r09-f62', 40, 2);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F62',
			);
		}
		if (this.circuitBreaker.getState(tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				'Circuit breaker open for R09-F62',
			);
		}

		const normalizedKey = idempotencyKey.trim() || `f62_${randomUUID()}`;
		const flightKey = `${tenantId}:R09-F62:${normalizedKey}`;
		if (this.inFlight.has(flightKey)) {
			const record = await this.inFlight.get(flightKey)!;
			return {record, replayed: true};
		}

		const existing = this.store.f62PromptTsxRepo.findByIdempotencyKey(
			tenantId,
			normalizedKey,
		);
		if (existing) {
			return {record: existing, replayed: true};
		}

		const parsed = CreatePromptTsxInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid prompt-to-TSX request payload',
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
				const payload = compileAndValidatePromptTsx(
					tenantId,
					parsed.data,
					this.signingSecret,
				);
				const id = `r09_f62_${randomUUID()}`;
				const status = payload.visionQaAutoRepaired
					? 'AUTO_REPAIRED_VALID'
					: 'ONE_SHOT_VALID';
				const record = this.store.f62PromptTsxRepo.insert({
					id,
					tenantId,
					idempotencyKey: normalizedKey,
					status,
					payload,
				});

				this.store.recordUsage({
					tenantId,
					featureId: 'R09-F62',
					actorId: ctx.actorId,
					entityId: id,
					units: 1,
					unitType: 'tsx_compilations',
					idempotencyKey: normalizedKey,
				});
				this.store.appendAuditEvent({
					eventType: 'com.remotion.r09.f62.prompt_tsx.compiled',
					source: '/compiler/prompt-tsx',
					tenantId,
					actorId: ctx.actorId,
					entityId: id,
					data: {
						oneShotValidTsx: payload.oneShotValidTsx,
						visionQaAutoRepaired: payload.visionQaAutoRepaired,
						finalLayoutQaScore: payload.finalLayoutQaScore,
					},
				});
				this.store.enqueueOutbox({
					tenantId,
					eventType: 'com.remotion.r09.f62.prompt_tsx.compiled',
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
		ctx: PromptTsxRequestContext,
		limit = 50,
	): EntityRecord<PromptTsxCompilerPayload>[] {
		return this.store.f62PromptTsxRepo.listActive(ctx.tenantId, limit);
	}

	getById(
		ctx: PromptTsxRequestContext,
		id: string,
	): EntityRecord<PromptTsxCompilerPayload> {
		const raw = this.store.f62PromptTsxRepo.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Prompt TSX compilation ${id} not found`,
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
				`Prompt TSX compilation ${id} was soft-deleted`,
			);
		}
		return raw;
	}

	update(
		ctx: PromptTsxRequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<PromptTsxCompilerPayload> {
		const parsed = UpdatePromptTsxInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid prompt-to-TSX update payload',
				{
					issues: parsed.error.issues.map((i) => ({
						path: i.path.map(String).join('.'),
						message: i.message,
					})),
				},
			);
		}

		const current = this.getById(ctx, id);
		const nextPayload = compileAndValidatePromptTsx(
			ctx.tenantId,
			{
				title: parsed.data.title ?? current.payload.title,
				compositionId: current.payload.compositionId,
				naturalLanguagePrompt: current.payload.naturalLanguagePrompt,
				candidateTsxSource:
					parsed.data.candidateTsxSource ?? current.payload.validatedTsxSource,
				fps: current.payload.fps,
				width: current.payload.width,
				height: current.payload.height,
				durationInFrames: current.payload.durationInFrames,
				layoutQaSignal: parsed.data.layoutQaSignal ?? {
					textOverflowDetected: false,
					clippedElementsCount: 0,
					contrastRatio: 7.5,
				},
				enableVisionQaAutoRepair: parsed.data.enableVisionQaAutoRepair ?? true,
			},
			this.signingSecret,
		);

		const updated = this.store.f62PromptTsxRepo.updateWithVersion({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextPayload.visionQaAutoRepaired
				? 'AUTO_REPAIRED_VALID'
				: 'ONE_SHOT_VALID',
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: 'com.remotion.r09.f62.prompt_tsx.updated',
			source: '/compiler/prompt-tsx',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: id,
			data: {version: updated.version},
		});
		return updated;
	}

	softDelete(
		ctx: PromptTsxRequestContext,
		id: string,
	): EntityRecord<PromptTsxCompilerPayload> {
		const deleted = this.store.f62PromptTsxRepo.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: 'com.remotion.r09.f62.prompt_tsx.deleted',
			source: '/compiler/prompt-tsx',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: id,
			data: {deletedAt: deleted.deletedAt},
		});
		return deleted;
	}
}
