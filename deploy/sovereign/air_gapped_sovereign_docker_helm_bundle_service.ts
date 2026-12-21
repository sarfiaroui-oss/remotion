import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	hmacSha256Sign,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch7Database} from '../../core/database/r09_batch7_store';
import {SovereignBundleAdapter} from './air_gapped_sovereign_docker_helm_bundle_adapter';
import {
	CreateSovereignBundleInputSchema,
	R09F31_EVENT_TYPE,
	type SovereignBundlePayload,
	UpdateSovereignBundleInputSchema,
} from './air_gapped_sovereign_docker_helm_bundle_schema';

export type RequestContext = {
	tenantId: string;
	actorId: string;
};

export class SovereignBundleService {
	private readonly store: R09Batch7Database;
	private readonly adapter: SovereignBundleAdapter;
	private readonly breaker: TenantCircuitBreaker;
	private readonly signingSecret: string;

	constructor(store: R09Batch7Database, signingSecret: string) {
		if (signingSecret.length < 32) {
			throw new Error(
				'SovereignBundleService signingSecret must be >= 32 characters',
			);
		}
		this.store = store;
		this.adapter = new SovereignBundleAdapter(store);
		this.breaker = new TenantCircuitBreaker(5, 30_000, 30_000);
		this.signingSecret = signingSecret;
	}

	create(
		ctx: RequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<SovereignBundlePayload>; replayed: boolean} {
		if (!idempotencyKey || idempotencyKey.trim().length < 8) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key header (>= 8 chars) is required',
			);
		}

		const rate = this.store.consumeRateLimit(ctx.tenantId, 'R09-F31');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Per-tenant rate limit exceeded for R09-F31',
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
					'Idempotency key refers to a soft-deleted sovereign bundle and cannot be resurrected',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateSovereignBundleInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F31 sovereign bundle payload',
				{issues: parsed.error.issues},
			);
		}

		const input = parsed.data;
		if (
			input.egressDisabled &&
			input.components.some((c) => !c.airGapCompliant)
		) {
			throw new DomainHttpError(
				400,
				'AIR_GAP_VIOLATION',
				'All components must be airGapCompliant when egressDisabled is true',
			);
		}

		let degraded = false;
		let fallbackMode: string | null = null;
		if (
			this.breaker.getState(ctx.tenantId) === 'OPEN' ||
			input.simulateRegistryOutage
		) {
			if (input.simulateRegistryOutage) {
				this.breaker.recordFailure(ctx.tenantId);
			}
			degraded = true;
			fallbackMode = 'offline_oci_tarball_mirror';
		} else {
			this.breaker.recordSuccess(ctx.tenantId);
		}

		const sortedComponents = [...input.components].sort((a, b) =>
			a.name.localeCompare(b.name),
		);
		const bundleManifestSha256 = canonicalSha256({
			tenantId: ctx.tenantId,
			releaseVersion: input.releaseVersion,
			targetNamespace: input.targetNamespace,
			egressDisabled: input.egressDisabled,
			components: sortedComponents,
		});
		const releaseSignatureHmacSha256 = hmacSha256Sign(
			bundleManifestSha256,
			this.signingSecret,
		);
		const bootSlaMet = input.estimatedBootSeconds < 90;

		const payload: SovereignBundlePayload = {
			releaseVersion: input.releaseVersion,
			targetNamespace: input.targetNamespace,
			estimatedBootSeconds: input.estimatedBootSeconds,
			bootSlaMet,
			egressDisabled: input.egressDisabled,
			componentCount: sortedComponents.length,
			bundleManifestSha256,
			releaseSignatureHmacSha256,
			degraded,
			fallbackMode,
			releasedAt: new Date().toISOString(),
		};

		const id = `sov_${randomUUID()}`;
		const record = this.adapter.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey,
			status: 'RELEASED',
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: 'R09-F31',
			entityId: record.id,
			actorId: ctx.actorId,
			units: sortedComponents.length,
			unitType: 'sovereign_helm_components',
			idempotencyKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F31_EVENT_TYPE,
			source: '/api/v2/remotion/air-gapped-sovereign-docker-helm-bundle',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'BUNDLE_RELEASED',
				releaseVersion: input.releaseVersion,
				bootSlaMet,
			},
		});

		return {record, replayed: false};
	}

	getById(
		ctx: RequestContext,
		id: string,
	): EntityRecord<SovereignBundlePayload> {
		const record = this.adapter.getActiveById(ctx.tenantId, id);
		if (!record) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Sovereign bundle ${id} not found`,
			);
		}
		return record;
	}

	list(
		ctx: RequestContext,
		limit = 50,
	): EntityRecord<SovereignBundlePayload>[] {
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: RequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<SovereignBundlePayload> {
		const parsed = UpdateSovereignBundleInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F31 update payload',
				{issues: parsed.error.issues},
			);
		}
		const current = this.adapter.getActiveById(ctx.tenantId, id);
		if (!current) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Sovereign bundle ${id} not found`,
			);
		}
		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: parsed.data.status ?? current.status,
			payload: current.payload,
		});

		this.store.appendAuditEvent({
			eventType: R09F31_EVENT_TYPE,
			source: '/api/v2/remotion/air-gapped-sovereign-docker-helm-bundle',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {action: 'UPDATED', status: updated.status},
		});

		return updated;
	}

	remove(
		ctx: RequestContext,
		id: string,
	): EntityRecord<SovereignBundlePayload> {
		const deleted = this.adapter.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: R09F31_EVENT_TYPE,
			source: '/api/v2/remotion/air-gapped-sovereign-docker-helm-bundle',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {action: 'SOFT_DELETED', deletedAt: deleted.deletedAt},
		});
		return deleted;
	}
}
