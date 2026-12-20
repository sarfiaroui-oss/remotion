import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch5Database} from '../../core/database/r09_batch5_store';
import {FeatureFlagAssignmentAdapter} from './r16_feature_flags_controlled_rollout_sdk_adapter';
import {
	CreateFlagAssignmentInputSchema,
	type FeatureFlagAssignmentPayload,
	type FeatureFlagContext,
	type FlagVariant,
	R09F25_EVENT_TYPE,
	R09F25_FEATURE_ID,
	UpdateFlagAssignmentInputSchema,
} from './r16_feature_flags_controlled_rollout_sdk_schema';

const AUDIT_SOURCE = 'urn:atelier:remotion:flags:r09-f25';

function computeBucket(
	tenantId: string,
	flagKey: string,
	subjectKey: string,
): {bucketHash: string; bucketBasisPoints: number} {
	const bucketHash = canonicalSha256({tenantId, flagKey, subjectKey});
	const bucketBasisPoints = parseInt(bucketHash.slice(0, 8), 16) % 10000;
	return {bucketHash, bucketBasisPoints};
}

function selectWeightedVariant(
	bucketHash: string,
	variants: readonly FlagVariant[],
): string {
	const totalWeight = variants.reduce((sum, v) => sum + v.weight, 0);
	const variantHash = canonicalSha256({bucketHash, purpose: 'variant_weight'});
	const pick = parseInt(variantHash.slice(0, 8), 16) % totalWeight;
	let cumulative = 0;
	for (const variant of variants) {
		cumulative += variant.weight;
		if (pick < cumulative) {
			return variant.key;
		}
	}
	return variants[variants.length - 1]!.key;
}

function evaluateAssignment(params: {
	bucketHash: string;
	bucketBasisPoints: number;
	rolloutPct: number;
	variants: readonly FlagVariant[];
	killSwitchActive: boolean;
}): {inRollout: boolean; assignedVariant: string} {
	if (params.killSwitchActive) {
		return {inRollout: false, assignedVariant: 'control_killswitch'};
	}
	const thresholdBasisPoints = Math.round(params.rolloutPct * 100);
	const inRollout = params.bucketBasisPoints < thresholdBasisPoints;
	if (!inRollout) {
		return {inRollout: false, assignedVariant: 'control'};
	}
	return {
		inRollout: true,
		assignedVariant: selectWeightedVariant(params.bucketHash, params.variants),
	};
}

export class FeatureFlagRolloutService {
	private readonly store: R09Batch5Database;
	private readonly adapter: FeatureFlagAssignmentAdapter;
	private readonly breaker: TenantCircuitBreaker;

	constructor(store: R09Batch5Database) {
		this.store = store;
		this.adapter = new FeatureFlagAssignmentAdapter(store);
		this.breaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private enforceRateLimit(tenantId: string): void {
		const result = this.store.consumeRateLimit(tenantId, R09F25_FEATURE_ID);
		if (!result.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				`Rate limit exceeded for tenant ${tenantId} on ${R09F25_FEATURE_ID}`,
				{retryAfterMs: result.retryAfterMs},
			);
		}
	}

	create(
		ctx: FeatureFlagContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<FeatureFlagAssignmentPayload>; replayed: boolean} {
		const normalizedKey = idempotencyKey.trim();
		if (normalizedKey.length === 0) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key header is required',
			);
		}

		const parsed = CreateFlagAssignmentInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid feature flag assignment payload',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;

		this.enforceRateLimit(ctx.tenantId);

		const existing = this.adapter.findByIdempotencyKey(
			ctx.tenantId,
			normalizedKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Idempotency key references a soft-deleted feature flag assignment',
				);
			}
			return {record: existing, replayed: true};
		}

		const breakerState = this.breaker.getState(ctx.tenantId);
		const simulateOutage = input.simulateFlagServerOutage === true;
		let degraded = false;
		let fallbackMode: 'local_embedded_flag_rules' | null = null;

		if (breakerState === 'OPEN') {
			degraded = true;
			fallbackMode = 'local_embedded_flag_rules';
		} else if (simulateOutage) {
			this.breaker.recordFailure(ctx.tenantId);
			degraded = true;
			fallbackMode = 'local_embedded_flag_rules';
		} else {
			this.breaker.recordSuccess(ctx.tenantId);
		}

		const {bucketHash, bucketBasisPoints} = computeBucket(
			ctx.tenantId,
			input.flagKey,
			input.subjectKey,
		);
		const {inRollout, assignedVariant} = evaluateAssignment({
			bucketHash,
			bucketBasisPoints,
			rolloutPct: input.rolloutPct,
			variants: input.variants,
			killSwitchActive: input.killSwitchActive,
		});

		const payload: FeatureFlagAssignmentPayload = {
			flagKey: input.flagKey,
			subjectKey: input.subjectKey,
			rolloutPct: input.rolloutPct,
			variants: input.variants,
			killSwitchActive: input.killSwitchActive,
			bucketHash,
			bucketBasisPoints,
			inRollout,
			assignedVariant,
			degraded,
			fallbackMode,
			evaluatedAt: new Date().toISOString(),
		};

		const entityId = `flg_${randomUUID()}`;
		const record = this.adapter.insert({
			id: entityId,
			tenantId: ctx.tenantId,
			idempotencyKey: normalizedKey,
			status: 'ACTIVE',
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: R09F25_FEATURE_ID,
			entityId: record.id,
			actorId: ctx.actorId,
			units: 1,
			unitType: 'flag_evaluations',
			idempotencyKey: normalizedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F25_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'created',
				flagKey: payload.flagKey,
				subjectKey: payload.subjectKey,
				rolloutPct: payload.rolloutPct,
				killSwitchActive: payload.killSwitchActive,
				bucketHash: payload.bucketHash,
				bucketBasisPoints: payload.bucketBasisPoints,
				inRollout: payload.inRollout,
				assignedVariant: payload.assignedVariant,
				degraded: payload.degraded,
				fallbackMode: payload.fallbackMode,
				correlationId: ctx.correlationId ?? null,
			},
		});

		return {record, replayed: false};
	}

	getById(
		ctx: FeatureFlagContext,
		id: string,
	): EntityRecord<FeatureFlagAssignmentPayload> {
		this.enforceRateLimit(ctx.tenantId);

		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Feature flag assignment ${id} not found`,
			);
		}
		if (raw.tenantId !== ctx.tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant access to feature flag assignment is forbidden',
			);
		}
		if (raw.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				`Feature flag assignment ${id} has been deleted`,
			);
		}
		return raw;
	}

	list(
		ctx: FeatureFlagContext,
		limit = 50,
	): EntityRecord<FeatureFlagAssignmentPayload>[] {
		this.enforceRateLimit(ctx.tenantId);
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: FeatureFlagContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<FeatureFlagAssignmentPayload> {
		const parsed = UpdateFlagAssignmentInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid feature flag assignment update payload',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;

		this.enforceRateLimit(ctx.tenantId);

		const existing = this.adapter.getRawById(id);
		if (!existing) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Feature flag assignment ${id} not found`,
			);
		}
		if (existing.tenantId !== ctx.tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant mutation of feature flag assignment is forbidden',
			);
		}
		if (existing.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				'Soft-deleted feature flag assignments cannot be updated',
			);
		}

		const nextRolloutPct = input.rolloutPct ?? existing.payload.rolloutPct;
		const nextKillSwitchActive =
			input.killSwitchActive ?? existing.payload.killSwitchActive;
		const nextStatus = input.status ?? existing.status;

		const {inRollout, assignedVariant} = evaluateAssignment({
			bucketHash: existing.payload.bucketHash,
			bucketBasisPoints: existing.payload.bucketBasisPoints,
			rolloutPct: nextRolloutPct,
			variants: existing.payload.variants,
			killSwitchActive: nextKillSwitchActive,
		});

		const updatedPayload: FeatureFlagAssignmentPayload = {
			...existing.payload,
			rolloutPct: nextRolloutPct,
			killSwitchActive: nextKillSwitchActive,
			inRollout,
			assignedVariant,
			evaluatedAt: new Date().toISOString(),
		};

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: input.expectedVersion,
			status: nextStatus,
			payload: updatedPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F25_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'updated',
				status: updated.status,
				version: updated.version,
				rolloutPct: updatedPayload.rolloutPct,
				killSwitchActive: updatedPayload.killSwitchActive,
				inRollout: updatedPayload.inRollout,
				assignedVariant: updatedPayload.assignedVariant,
				correlationId: ctx.correlationId ?? null,
			},
		});

		return updated;
	}

	remove(
		ctx: FeatureFlagContext,
		id: string,
	): EntityRecord<FeatureFlagAssignmentPayload> {
		this.enforceRateLimit(ctx.tenantId);

		const deleted = this.adapter.softDelete(ctx.tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F25_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {
				action: 'deleted',
				status: deleted.status,
				version: deleted.version,
				deletedAt: deleted.deletedAt,
				correlationId: ctx.correlationId ?? null,
			},
		});

		return deleted;
	}
}
