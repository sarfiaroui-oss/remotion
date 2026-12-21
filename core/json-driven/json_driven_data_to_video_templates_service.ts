import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	type R09Batch1Database,
	TenantCircuitBreaker,
} from '../database/r09_batch1_store';
import {JsonDrivenTemplateAdapter} from './json_driven_data_to_video_templates_adapter';
import {
	type CompiledVideoJob,
	CreateTemplatePipelineInputSchema,
	R09F02_EVENT_TYPE,
	type TemplateFieldBinding,
	type TemplatePipelinePayload,
	type TemplateRecord,
	type TemplateRecordValue,
	UpdateTemplatePipelineInputSchema,
} from './json_driven_data_to_video_templates_schema';

const FEATURE_ID = 'R09-F02' as const;
const EVENT_SOURCE = '/remotion/core/r09-f02/json-driven-templates' as const;
const MAX_CACHE_ENTRIES = 10_000;

export type TemplateServiceContext = {
	tenantId: string;
	actorId: string;
};

type CachedCompiledTemplate = {
	compositionId: string;
	props: Record<string, string | null>;
	contentHash: string;
};

function applyFieldTransform(
	rawValue: TemplateRecordValue | undefined,
	binding: TemplateFieldBinding,
): string | null {
	if (rawValue === undefined || rawValue === null || rawValue === '') {
		return binding.fallbackValue;
	}

	switch (binding.transform) {
		case 'none':
			return String(rawValue);
		case 'uppercase':
			return String(rawValue).toUpperCase();
		case 'currency': {
			const numeric =
				typeof rawValue === 'number' ? rawValue : Number(String(rawValue));
			if (!Number.isFinite(numeric)) {
				return binding.fallbackValue;
			}
			const formatted = Math.abs(numeric).toFixed(2);
			return numeric < 0 ? `-$${formatted}` : `$${formatted}`;
		}
		case 'date_iso': {
			const parsedDate = new Date(String(rawValue));
			if (Number.isNaN(parsedDate.getTime())) {
				return binding.fallbackValue;
			}
			return parsedDate.toISOString();
		}
	}
}

export class JsonDrivenTemplateService {
	private readonly store: R09Batch1Database;
	private readonly adapter: JsonDrivenTemplateAdapter;
	private readonly circuitBreaker: TenantCircuitBreaker;
	private readonly contentCache = new Map<string, CachedCompiledTemplate>();

	constructor(store: R09Batch1Database) {
		this.store = store;
		this.adapter = new JsonDrivenTemplateAdapter(store);
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	getCircuitBreakerState(tenantId: string): 'CLOSED' | 'OPEN' | 'HALF_OPEN' {
		return this.circuitBreaker.getState(tenantId);
	}

	private assertContext(ctx: TemplateServiceContext): void {
		if (
			!ctx ||
			typeof ctx.tenantId !== 'string' ||
			ctx.tenantId.trim().length === 0 ||
			typeof ctx.actorId !== 'string' ||
			ctx.actorId.trim().length === 0
		) {
			throw new DomainHttpError(
				401,
				'UNAUTHENTICATED',
				'Valid tenantId and actorId context are required',
			);
		}
	}

	private assertRateLimit(tenantId: string): void {
		const result = this.store.consumeRateLimit(tenantId, FEATURE_ID);
		if (!result.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Tenant rate limit exceeded for R09-F02',
				{retryAfterMs: result.retryAfterMs},
			);
		}
	}

	private compileRecord(
		compositionId: string,
		bindings: readonly TemplateFieldBinding[],
		record: TemplateRecord,
		jobIndex: number,
		chunkIndex: number,
	): CompiledVideoJob {
		const props: Record<string, string | null> = {};
		for (let i = 0; i < bindings.length; i += 1) {
			const binding = bindings[i]!;
			props[binding.fieldPath] = applyFieldTransform(
				record[binding.sourceColumn],
				binding,
			);
		}

		const contentHash = canonicalSha256({
			compositionId,
			props,
		});

		const cached = this.contentCache.get(contentHash);
		if (cached) {
			return {
				jobIndex,
				compositionId: cached.compositionId,
				props: cached.props,
				contentHash: cached.contentHash,
				cacheHit: true,
				chunkIndex,
			};
		}

		if (this.contentCache.size >= MAX_CACHE_ENTRIES) {
			const oldestKey = this.contentCache.keys().next().value;
			if (oldestKey !== undefined) {
				this.contentCache.delete(oldestKey);
			}
		}

		this.contentCache.set(contentHash, {
			compositionId,
			props,
			contentHash,
		});

		return {
			jobIndex,
			compositionId,
			props,
			contentHash,
			cacheHit: false,
			chunkIndex,
		};
	}

	private executeStreamingBatch(params: {
		compositionId: string;
		bindings: readonly TemplateFieldBinding[];
		records: readonly TemplateRecord[];
		maxConcurrency: number;
		backpressureHighWaterMark: number;
		sequentialFallback: boolean;
	}): {
		compiledJobs: CompiledVideoJob[];
		batchCount: number;
		backpressureEvents: number;
		cacheHitCount: number;
		cacheHitRatio: number;
	} {
		const total = params.records.length;
		const compiledJobs: CompiledVideoJob[] = new Array(total);
		let cacheHitCount = 0;
		let backpressureEvents = 0;
		let batchCount = 0;

		if (params.sequentialFallback) {
			for (let idx = 0; idx < total; idx += 1) {
				const job = this.compileRecord(
					params.compositionId,
					params.bindings,
					params.records[idx]!,
					idx,
					idx,
				);
				compiledJobs[idx] = job;
				if (job.cacheHit) {
					cacheHitCount += 1;
				}
			}
			batchCount = total;
			if (total > params.backpressureHighWaterMark) {
				backpressureEvents = Math.ceil(
					(total - params.backpressureHighWaterMark) /
						Math.max(1, params.backpressureHighWaterMark),
				);
			}
		} else {
			const effectiveWindow = Math.max(
				1,
				Math.min(params.backpressureHighWaterMark, total),
			);
			let offset = 0;
			while (offset < total) {
				const remaining = total - offset;
				if (remaining > params.backpressureHighWaterMark) {
					backpressureEvents += 1;
				}
				const adaptiveStep =
					remaining > params.backpressureHighWaterMark
						? Math.max(1, Math.min(effectiveWindow, params.maxConcurrency * 2))
						: effectiveWindow;
				const end = Math.min(offset + adaptiveStep, total);
				for (let idx = offset; idx < end; idx += 1) {
					const job = this.compileRecord(
						params.compositionId,
						params.bindings,
						params.records[idx]!,
						idx,
						batchCount,
					);
					compiledJobs[idx] = job;
					if (job.cacheHit) {
						cacheHitCount += 1;
					}
				}
				batchCount += 1;
				offset = end;
			}
		}

		const cacheHitRatio =
			total > 0 ? Number((cacheHitCount / total).toFixed(4)) : 0;

		return {
			compiledJobs,
			batchCount,
			backpressureEvents,
			cacheHitCount,
			cacheHitRatio,
		};
	}

	private compilePipeline(params: {
		tenantId: string;
		templateName: string;
		compositionId: string;
		bindings: TemplateFieldBinding[];
		records: TemplateRecord[];
		maxConcurrency: number;
		backpressureHighWaterMark: number;
		simulateWorkerFailure: boolean;
	}): TemplatePipelinePayload {
		const breakerState = this.circuitBreaker.getState(params.tenantId);
		let degraded = false;
		let fallbackMode: 'sequential_deterministic' | null = null;
		let execution: {
			compiledJobs: CompiledVideoJob[];
			batchCount: number;
			backpressureEvents: number;
			cacheHitCount: number;
			cacheHitRatio: number;
		};

		if (breakerState === 'OPEN') {
			degraded = true;
			fallbackMode = 'sequential_deterministic';
			execution = this.executeStreamingBatch({
				compositionId: params.compositionId,
				bindings: params.bindings,
				records: params.records,
				maxConcurrency: 1,
				backpressureHighWaterMark: params.backpressureHighWaterMark,
				sequentialFallback: true,
			});
		} else {
			try {
				if (params.simulateWorkerFailure) {
					throw new Error('Simulated batch worker failure');
				}
				execution = this.executeStreamingBatch({
					compositionId: params.compositionId,
					bindings: params.bindings,
					records: params.records,
					maxConcurrency: params.maxConcurrency,
					backpressureHighWaterMark: params.backpressureHighWaterMark,
					sequentialFallback: false,
				});
				this.circuitBreaker.recordSuccess(params.tenantId);
			} catch {
				this.circuitBreaker.recordFailure(params.tenantId);
				degraded = true;
				fallbackMode = 'sequential_deterministic';
				execution = this.executeStreamingBatch({
					compositionId: params.compositionId,
					bindings: params.bindings,
					records: params.records,
					maxConcurrency: 1,
					backpressureHighWaterMark: params.backpressureHighWaterMark,
					sequentialFallback: true,
				});
			}
		}

		const pipelineChecksum = canonicalSha256({
			templateName: params.templateName,
			compositionId: params.compositionId,
			jobHashes: execution.compiledJobs.map((job) => job.contentHash),
		});

		return {
			templateName: params.templateName,
			compositionId: params.compositionId,
			bindings: params.bindings,
			records: params.records,
			maxConcurrency: params.maxConcurrency,
			backpressureHighWaterMark: params.backpressureHighWaterMark,
			compiledJobs: execution.compiledJobs,
			batchCount: execution.batchCount,
			backpressureEvents: execution.backpressureEvents,
			cacheHitCount: execution.cacheHitCount,
			cacheHitRatio: execution.cacheHitRatio,
			degraded,
			fallbackMode,
			pipelineChecksum,
		};
	}

	create(
		ctx: TemplateServiceContext,
		rawInput: unknown,
		idempotencyKey: string,
	): EntityRecord<TemplatePipelinePayload> {
		this.assertContext(ctx);
		this.assertRateLimit(ctx.tenantId);

		const normalizedKey =
			typeof idempotencyKey === 'string' ? idempotencyKey.trim() : '';
		if (normalizedKey.length === 0) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key is required for template pipeline creation',
			);
		}

		const existing = this.adapter.findByIdempotencyKey(
			ctx.tenantId,
			normalizedKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted template pipeline',
				);
			}
			return existing;
		}

		const parsed = CreateTemplatePipelineInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid template pipeline creation input',
				{issues: parsed.error.issues},
			);
		}

		const input = parsed.data;
		const payload = this.compilePipeline({
			tenantId: ctx.tenantId,
			templateName: input.templateName,
			compositionId: input.compositionId,
			bindings: input.bindings,
			records: input.records,
			maxConcurrency: input.maxConcurrency,
			backpressureHighWaterMark: input.backpressureHighWaterMark,
			simulateWorkerFailure: input.simulateWorkerFailure === true,
		});

		const entityId = `tpl_${randomUUID()}`;
		const status = payload.degraded ? 'DEGRADED_READY' : 'READY';

		let created: EntityRecord<TemplatePipelinePayload>;
		try {
			created = this.adapter.insert({
				id: entityId,
				tenantId: ctx.tenantId,
				idempotencyKey: normalizedKey,
				status,
				payload,
			});
		} catch (error) {
			const raced = this.adapter.findByIdempotencyKey(
				ctx.tenantId,
				normalizedKey,
			);
			if (raced) {
				if (raced.deletedAt !== null) {
					throw new DomainHttpError(
						410,
						'ENTITY_DELETED',
						'Cannot replay idempotency key for a soft-deleted template pipeline',
					);
				}
				return raced;
			}
			throw error;
		}

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: FEATURE_ID,
			entityId: created.id,
			actorId: ctx.actorId,
			units: input.records.length,
			unitType: 'template_rows',
			idempotencyKey: normalizedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F02_EVENT_TYPE,
			source: EVENT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: created.id,
			data: {
				action: 'created',
				templateName: payload.templateName,
				compositionId: payload.compositionId,
				recordCount: payload.records.length,
				batchCount: payload.batchCount,
				backpressureEvents: payload.backpressureEvents,
				cacheHitRatio: payload.cacheHitRatio,
				degraded: payload.degraded,
				fallbackMode: payload.fallbackMode,
				pipelineChecksum: payload.pipelineChecksum,
				version: created.version,
			},
		});

		return created;
	}

	getById(
		ctx: TemplateServiceContext,
		id: string,
	): EntityRecord<TemplatePipelinePayload> {
		this.assertContext(ctx);
		this.assertRateLimit(ctx.tenantId);

		const active = this.adapter.getActiveById(ctx.tenantId, id);
		if (active) {
			return active;
		}

		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Template pipeline ${id} not found`,
			);
		}
		if (raw.tenantId !== ctx.tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant read access is forbidden',
			);
		}
		if (raw.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				`Template pipeline ${id} has been soft-deleted`,
			);
		}
		throw new DomainHttpError(
			404,
			'NOT_FOUND',
			`Template pipeline ${id} not found`,
		);
	}

	list(
		ctx: TemplateServiceContext,
		limit = 50,
	): EntityRecord<TemplatePipelinePayload>[] {
		this.assertContext(ctx);
		this.assertRateLimit(ctx.tenantId);
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: TemplateServiceContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<TemplatePipelinePayload> {
		this.assertContext(ctx);
		this.assertRateLimit(ctx.tenantId);

		const parsed = UpdateTemplatePipelineInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid template pipeline update input',
				{issues: parsed.error.issues},
			);
		}

		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Template pipeline ${id} not found`,
			);
		}
		if (raw.tenantId !== ctx.tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant mutation is forbidden',
			);
		}
		if (raw.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				'Soft-deleted template pipelines cannot be modified or resurrected',
			);
		}
		if (raw.version !== parsed.data.expectedVersion) {
			throw new DomainHttpError(
				409,
				'VERSION_CONFLICT',
				`Optimistic lock conflict: expected version ${parsed.data.expectedVersion}`,
			);
		}

		const nextTemplateName =
			parsed.data.templateName ?? raw.payload.templateName;
		const nextMaxConcurrency =
			parsed.data.maxConcurrency ?? raw.payload.maxConcurrency;
		const nextHighWaterMark =
			parsed.data.backpressureHighWaterMark ??
			raw.payload.backpressureHighWaterMark;
		const nextRecords = parsed.data.records ?? raw.payload.records;

		const nextPayload = this.compilePipeline({
			tenantId: ctx.tenantId,
			templateName: nextTemplateName,
			compositionId: raw.payload.compositionId,
			bindings: raw.payload.bindings,
			records: nextRecords,
			maxConcurrency: nextMaxConcurrency,
			backpressureHighWaterMark: nextHighWaterMark,
			simulateWorkerFailure: false,
		});

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextPayload.degraded ? 'DEGRADED_READY' : 'READY',
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F02_EVENT_TYPE,
			source: EVENT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'updated',
				templateName: nextPayload.templateName,
				compositionId: nextPayload.compositionId,
				recordCount: nextPayload.records.length,
				batchCount: nextPayload.batchCount,
				backpressureEvents: nextPayload.backpressureEvents,
				cacheHitRatio: nextPayload.cacheHitRatio,
				degraded: nextPayload.degraded,
				fallbackMode: nextPayload.fallbackMode,
				pipelineChecksum: nextPayload.pipelineChecksum,
				version: updated.version,
			},
		});

		return updated;
	}

	remove(
		ctx: TemplateServiceContext,
		id: string,
	): EntityRecord<TemplatePipelinePayload> {
		this.assertContext(ctx);
		this.assertRateLimit(ctx.tenantId);

		const deleted = this.adapter.softDelete(ctx.tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F02_EVENT_TYPE,
			source: EVENT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {
				action: 'deleted',
				templateName: deleted.payload.templateName,
				deletedAt: deleted.deletedAt,
				version: deleted.version,
			},
		});

		return deleted;
	}
}
