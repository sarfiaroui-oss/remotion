import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type Ed25519KeyPair,
	ed25519Sign,
	ed25519Verify,
	type EntityRecord,
	generateEd25519KeyPair,
	type R09Batch1Database,
	TenantCircuitBreaker,
	validateAcyclicDag,
} from '../database/r09_batch1_store';
import {MultiAspectSocialExporterAdapter} from './multi_aspect_social_batch_exporter_adapter';
import {
	CreateSocialBatchExportInputSchema,
	type EvaluatedExportTarget,
	R09F05_EVENT_TYPE,
	type SocialBatchExporterPayload,
	type SocialExportTarget,
	UpdateSocialBatchExportInputSchema,
} from './multi_aspect_social_batch_exporter_schema';

export type RequestContext = {
	tenantId: string;
	actorId: string;
};

const EXPECTED_RATIO: Record<SocialExportTarget['aspectRatio'], number> = {
	'9:16': 9 / 16,
	'1:1': 1,
	'4:5': 4 / 5,
	'16:9': 16 / 9,
};

function computeSafeZone(target: SocialExportTarget): {
	top: number;
	bottom: number;
	left: number;
	right: number;
} {
	if (target.aspectRatio === '9:16') {
		return {
			top: Math.round(target.height * 0.12),
			bottom: Math.round(target.height * 0.2),
			left: Math.round(target.width * 0.06),
			right: Math.round(target.width * 0.14),
		};
	}
	return {
		top: Math.round(target.height * 0.06),
		bottom: Math.round(target.height * 0.08),
		left: Math.round(target.width * 0.05),
		right: Math.round(target.width * 0.05),
	};
}

export class MultiAspectSocialExporterService {
	private readonly store: R09Batch1Database;
	private readonly adapter: MultiAspectSocialExporterAdapter;
	private readonly breaker: TenantCircuitBreaker;
	private readonly keyPair: Ed25519KeyPair;
	private readonly evaluationCache = new Map<string, EvaluatedExportTarget[]>();

	constructor(store: R09Batch1Database, keyPair: Ed25519KeyPair | null = null) {
		this.store = store;
		this.adapter = new MultiAspectSocialExporterAdapter(store);
		this.breaker = new TenantCircuitBreaker(5, 30_000, 30_000);
		this.keyPair = keyPair ?? generateEd25519KeyPair();
	}

	private evaluateTargets(
		compositionId: string,
		sourceDurationSec: number,
		sourceBitrateKbps: number,
		targets: readonly SocialExportTarget[],
		strictBoundaryEnforcement: boolean,
	): {
		topologicalOrder: string[];
		evaluated: EvaluatedExportTarget[];
		cacheHit: boolean;
	} {
		const topologicalOrder = validateAcyclicDag(
			targets.map((t) => ({id: t.id, dependsOn: t.dependsOn})),
			32,
		);

		const cacheKey = canonicalSha256({
			compositionId,
			sourceDurationSec,
			sourceBitrateKbps,
			targets,
			strictBoundaryEnforcement,
			keyId: this.keyPair.keyId,
		});
		const cached = this.evaluationCache.get(cacheKey);
		if (cached) {
			return {topologicalOrder, evaluated: cached, cacheHit: true};
		}

		const targetById = new Map(targets.map((t) => [t.id, t]));
		const evaluated: EvaluatedExportTarget[] = [];
		const failures: string[] = [];

		for (const targetId of topologicalOrder) {
			const target = targetById.get(targetId)!;
			const policyReasons: string[] = [];

			const actualRatio = target.width / target.height;
			const expectedRatio = EXPECTED_RATIO[target.aspectRatio];
			if (Math.abs(actualRatio - expectedRatio) > 0.03) {
				policyReasons.push(
					`Aspect ratio mismatch for ${target.id}: ${target.width}x${target.height} != ${target.aspectRatio}`,
				);
			}
			if (sourceDurationSec > target.maxDurationSec) {
				policyReasons.push(
					`Duration ${sourceDurationSec}s exceeds ${target.platform} limit of ${target.maxDurationSec}s`,
				);
			}

			const outputBitrateKbps = Math.min(
				sourceBitrateKbps,
				target.maxBitrateKbps,
			);
			const policyPassed = policyReasons.length === 0;
			if (!policyPassed) {
				failures.push(...policyReasons);
			}

			const safeZoneMarginPx = computeSafeZone(target);
			const manifestDigestSha256 = canonicalSha256({
				compositionId,
				targetId: target.id,
				platform: target.platform,
				aspectRatio: target.aspectRatio,
				width: target.width,
				height: target.height,
				outputBitrateKbps,
				safeZoneMarginPx,
				policyPassed,
			});
			const ed25519Signature = ed25519Sign(
				manifestDigestSha256,
				this.keyPair.privateKeyPem,
			);

			evaluated.push({
				targetId: target.id,
				platform: target.platform,
				aspectRatio: target.aspectRatio,
				width: target.width,
				height: target.height,
				safeZoneMarginPx,
				outputBitrateKbps,
				policyPassed,
				policyReasons,
				manifestDigestSha256,
				ed25519Signature,
			});
		}

		if (strictBoundaryEnforcement && failures.length > 0) {
			throw new DomainHttpError(
				400,
				'EXPORT_POLICY_BOUNDARY_VIOLATION',
				'Fail-closed export policy boundary enforcement rejected one or more targets',
				{violations: failures},
			);
		}

		this.evaluationCache.set(cacheKey, evaluated);
		return {topologicalOrder, evaluated, cacheHit: false};
	}

	create(
		ctx: RequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<SocialBatchExporterPayload>; replayed: boolean} {
		if (!idempotencyKey || idempotencyKey.trim().length < 8) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key header (>= 8 chars) is required',
			);
		}

		const rate = this.store.consumeRateLimit(ctx.tenantId, 'R09-F05');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Per-tenant rate limit exceeded for R09-F05',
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
					'Idempotency key refers to a soft-deleted export batch and cannot be resurrected',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateSocialBatchExportInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F05 social batch export payload',
				{issues: parsed.error.issues},
			);
		}

		const input = parsed.data;
		let degraded = false;
		let fallbackMode: string | null = null;
		const breakerState = this.breaker.getState(ctx.tenantId);
		if (breakerState === 'OPEN') {
			degraded = true;
			fallbackMode = 'local_ed25519_policy_evaluator';
		} else if (input.simulateSignerFault) {
			this.breaker.recordFailure(ctx.tenantId);
			degraded = true;
			fallbackMode = 'local_ed25519_policy_evaluator';
		} else {
			this.breaker.recordSuccess(ctx.tenantId);
		}

		const {topologicalOrder, evaluated, cacheHit} = this.evaluateTargets(
			input.compositionId,
			input.sourceDurationSec,
			input.sourceBitrateKbps,
			input.targets,
			input.strictBoundaryEnforcement,
		);

		const bundleDigestSha256 = canonicalSha256({
			compositionId: input.compositionId,
			topologicalOrder,
			targetDigests: evaluated.map((e) => e.manifestDigestSha256),
		});
		const ed25519BundleSignature = ed25519Sign(
			bundleDigestSha256,
			this.keyPair.privateKeyPem,
		);

		const payload: SocialBatchExporterPayload = {
			compositionId: input.compositionId,
			sourceDurationSec: input.sourceDurationSec,
			sourceBitrateKbps: input.sourceBitrateKbps,
			topologicalOrder,
			evaluatedTargets: evaluated,
			bundleDigestSha256,
			ed25519KeyId: this.keyPair.keyId,
			ed25519PublicKeyPem: this.keyPair.publicKeyPem,
			ed25519BundleSignature,
			cacheHit,
			degraded,
			fallbackMode,
			evaluatedAt: new Date().toISOString(),
		};

		const id = `exp_${randomUUID()}`;
		const record = this.adapter.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey,
			status: 'VALIDATED',
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: 'R09-F05',
			entityId: record.id,
			actorId: ctx.actorId,
			units: evaluated.length,
			unitType: 'social_export_targets',
			idempotencyKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F05_EVENT_TYPE,
			source: '/api/v2/remotion/multi-aspect-social-batch-exporter',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'CREATED',
				bundleDigestSha256,
				ed25519KeyId: this.keyPair.keyId,
				targetCount: evaluated.length,
			},
		});

		return {record, replayed: false};
	}

	verifyExportSignature(
		ctx: RequestContext,
		id: string,
	): {
		id: string;
		bundleSignatureValid: boolean;
		allTargetSignaturesValid: boolean;
		auditChainValid: boolean;
		ed25519KeyId: string;
	} {
		const record = this.getById(ctx, id);
		const bundleSignatureValid = ed25519Verify(
			record.payload.bundleDigestSha256,
			record.payload.ed25519BundleSignature,
			record.payload.ed25519PublicKeyPem,
		);
		const allTargetSignaturesValid = record.payload.evaluatedTargets.every(
			(t) =>
				ed25519Verify(
					t.manifestDigestSha256,
					t.ed25519Signature,
					record.payload.ed25519PublicKeyPem,
				),
		);
		const auditChain = this.store.verifyAuditChain(ctx.tenantId);
		return {
			id: record.id,
			bundleSignatureValid,
			allTargetSignaturesValid,
			auditChainValid: auditChain.valid,
			ed25519KeyId: record.payload.ed25519KeyId,
		};
	}

	getById(
		ctx: RequestContext,
		id: string,
	): EntityRecord<SocialBatchExporterPayload> {
		const record = this.adapter.getActiveById(ctx.tenantId, id);
		if (!record) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Social batch export ${id} not found`,
			);
		}
		return record;
	}

	list(
		ctx: RequestContext,
		limit = 50,
	): EntityRecord<SocialBatchExporterPayload>[] {
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: RequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<SocialBatchExporterPayload> {
		const parsed = UpdateSocialBatchExportInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F05 update payload',
				{issues: parsed.error.issues},
			);
		}
		const current = this.adapter.getActiveById(ctx.tenantId, id);
		if (!current) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Social batch export ${id} not found`,
			);
		}

		let nextPayload = current.payload;
		if (parsed.data.targets) {
			const {topologicalOrder, evaluated, cacheHit} = this.evaluateTargets(
				current.payload.compositionId,
				current.payload.sourceDurationSec,
				current.payload.sourceBitrateKbps,
				parsed.data.targets,
				true,
			);
			const bundleDigestSha256 = canonicalSha256({
				compositionId: current.payload.compositionId,
				topologicalOrder,
				targetDigests: evaluated.map((e) => e.manifestDigestSha256),
			});
			const ed25519BundleSignature = ed25519Sign(
				bundleDigestSha256,
				this.keyPair.privateKeyPem,
			);
			nextPayload = {
				...current.payload,
				topologicalOrder,
				evaluatedTargets: evaluated,
				bundleDigestSha256,
				ed25519BundleSignature,
				cacheHit,
				evaluatedAt: new Date().toISOString(),
			};
		}

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: parsed.data.status ?? current.status,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F05_EVENT_TYPE,
			source: '/api/v2/remotion/multi-aspect-social-batch-exporter',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				status: updated.status,
				version: updated.version,
			},
		});

		return updated;
	}

	remove(
		ctx: RequestContext,
		id: string,
	): EntityRecord<SocialBatchExporterPayload> {
		const deleted = this.adapter.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: R09F05_EVENT_TYPE,
			source: '/api/v2/remotion/multi-aspect-social-batch-exporter',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {
				action: 'SOFT_DELETED',
				version: deleted.version,
				deletedAt: deleted.deletedAt,
			},
		});
		return deleted;
	}
}
