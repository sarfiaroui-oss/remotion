import {randomUUID} from 'node:crypto';
import {
	assertSsrfSafeUrl,
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch4Database} from '../../core/database/r09_batch4_store';
import {ZeroFrictionOnboardingAdapter} from './zero_friction_importer_interactive_templates_adapter';
import {
	ALLOWED_NEXT_STAGE,
	CreateOnboardingImportInputSchema,
	type OnboardingProgressPayload,
	type OnboardingStage,
	R09F19_EVENT_TYPE,
	STAGE_PROGRESS_PERCENT,
	UpdateOnboardingImportInputSchema,
} from './zero_friction_importer_interactive_templates_schema';

export type OnboardingRequestContext = {
	tenantId: string;
	actorId: string;
};

export const R09F19_FEATURE_ID = 'R09-F19' as const;
export const R09F19_AUDIT_SOURCE =
	'/remotion/ux/onboarding/zero-friction-importer-interactive-templates' as const;
export const R09F19_FALLBACK_MODE = 'builtin_starter_template' as const;

export class ZeroFrictionOnboardingService {
	private readonly store: R09Batch4Database;
	private readonly adapter: ZeroFrictionOnboardingAdapter;
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(store: R09Batch4Database) {
		this.store = store;
		this.adapter = new ZeroFrictionOnboardingAdapter(store);
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private assertContext(ctx: OnboardingRequestContext): void {
		if (
			typeof ctx.tenantId !== 'string' ||
			ctx.tenantId.trim().length === 0 ||
			typeof ctx.actorId !== 'string' ||
			ctx.actorId.trim().length === 0
		) {
			throw new DomainHttpError(
				401,
				'UNAUTHENTICATED',
				'Authenticated tenantId and actorId are required',
			);
		}
	}

	private assertRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, R09F19_FEATURE_ID);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F19',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	getCircuitBreakerState(tenantId: string): 'CLOSED' | 'OPEN' | 'HALF_OPEN' {
		return this.circuitBreaker.getState(tenantId);
	}

	create(
		ctx: OnboardingRequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<OnboardingProgressPayload>; replayed: boolean} {
		this.assertContext(ctx);
		const normalizedKey = idempotencyKey.trim();
		if (normalizedKey.length === 0) {
			throw new DomainHttpError(
				400,
				'INVALID_IDEMPOTENCY_KEY',
				'Idempotency-Key must be a non-empty string',
			);
		}

		this.assertRateLimit(ctx.tenantId);

		const existing = this.adapter.findByIdempotencyKey(
			ctx.tenantId,
			normalizedKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay Idempotency-Key for a soft-deleted onboarding record',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateOnboardingImportInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid onboarding import payload',
				{issues: parsed.error.issues},
			);
		}

		const sourceAssetUrl = parsed.data.sourceAssetUrl ?? null;
		if (sourceAssetUrl !== null) {
			assertSsrfSafeUrl(sourceAssetUrl);
		}

		const breakerState = this.circuitBreaker.getState(ctx.tenantId);
		let degraded = false;
		let fallbackMode: string | null = null;

		if (breakerState === 'OPEN') {
			degraded = true;
			fallbackMode = R09F19_FALLBACK_MODE;
		} else if (parsed.data.simulateImporterOutage === true) {
			this.circuitBreaker.recordFailure(ctx.tenantId);
			degraded = true;
			fallbackMode = R09F19_FALLBACK_MODE;
		} else {
			this.circuitBreaker.recordSuccess(ctx.tenantId);
		}

		const stage: OnboardingStage = 'IMPORTED';
		const progressPercent = STAGE_PROGRESS_PERCENT[stage];
		const templateBindingSha256 = canonicalSha256({
			tenantId: ctx.tenantId,
			projectName: parsed.data.projectName,
			sourceKind: parsed.data.sourceKind,
			sourceAssetUrl,
			templateSlug: parsed.data.templateSlug,
			fieldMappings: parsed.data.fieldMappings,
			degraded,
			fallbackMode,
		});

		const payload: OnboardingProgressPayload = {
			projectName: parsed.data.projectName,
			sourceKind: parsed.data.sourceKind,
			sourceAssetUrl,
			templateSlug: parsed.data.templateSlug,
			fieldMappings: parsed.data.fieldMappings,
			stage,
			progressPercent,
			templateBindingSha256,
			degraded,
			fallbackMode,
		};

		const record = this.adapter.insert({
			id: `onb_${randomUUID()}`,
			tenantId: ctx.tenantId,
			idempotencyKey: normalizedKey,
			status: stage,
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: R09F19_FEATURE_ID,
			entityId: record.id,
			actorId: ctx.actorId,
			units: 1,
			unitType: 'onboarding_imports',
			idempotencyKey: normalizedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F19_EVENT_TYPE,
			source: R09F19_AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'CREATE',
				stage: payload.stage,
				progressPercent: payload.progressPercent,
				templateSlug: payload.templateSlug,
				templateBindingSha256: payload.templateBindingSha256,
				degraded: payload.degraded,
				fallbackMode: payload.fallbackMode,
			},
		});

		return {record, replayed: false};
	}

	getById(
		ctx: OnboardingRequestContext,
		id: string,
	): EntityRecord<OnboardingProgressPayload> {
		this.assertContext(ctx);
		this.assertRateLimit(ctx.tenantId);

		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Onboarding record ${id} not found`,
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
				`Onboarding record ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	list(
		ctx: OnboardingRequestContext,
		limit = 50,
	): EntityRecord<OnboardingProgressPayload>[] {
		this.assertContext(ctx);
		this.assertRateLimit(ctx.tenantId);
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: OnboardingRequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<OnboardingProgressPayload> {
		this.assertContext(ctx);
		this.assertRateLimit(ctx.tenantId);

		const parsed = UpdateOnboardingImportInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid onboarding update payload',
				{issues: parsed.error.issues},
			);
		}

		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Onboarding record ${id} not found`,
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
				'Soft-deleted entities cannot be modified or resurrected',
			);
		}

		const currentStage = raw.payload.stage;
		const allowedNextStage = ALLOWED_NEXT_STAGE[currentStage];
		if (allowedNextStage !== parsed.data.nextStage) {
			throw new DomainHttpError(
				409,
				'INVALID_STAGE_TRANSITION',
				`Invalid onboarding stage transition from ${currentStage} to ${parsed.data.nextStage}`,
				{
					currentStage,
					requestedStage: parsed.data.nextStage,
					allowedNextStage,
				},
			);
		}

		const nextStage = parsed.data.nextStage;
		const progressPercent = STAGE_PROGRESS_PERCENT[nextStage];
		const nextPayload: OnboardingProgressPayload = {
			...raw.payload,
			stage: nextStage,
			progressPercent,
		};

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextStage,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F19_EVENT_TYPE,
			source: R09F19_AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATE',
				previousStage: currentStage,
				stage: nextStage,
				progressPercent,
				version: updated.version,
			},
		});

		return updated;
	}

	remove(
		ctx: OnboardingRequestContext,
		id: string,
	): EntityRecord<OnboardingProgressPayload> {
		this.assertContext(ctx);
		this.assertRateLimit(ctx.tenantId);

		const deleted = this.adapter.softDelete(ctx.tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F19_EVENT_TYPE,
			source: R09F19_AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {
				action: 'DELETE',
				version: deleted.version,
				deletedAt: deleted.deletedAt,
			},
		});

		return deleted;
	}
}
