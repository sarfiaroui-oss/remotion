import {randomUUID} from 'node:crypto';
import {
	assertSsrfSafeUrl,
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	hmacSha256Sign,
	stableSerialize,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import {R09Batch9Database} from '../../core/database/r09_batch9_store';
import {LambdaGpuRouteRepositoryAdapter} from './multi_region_lambda_gpu_edge_router_adapter';
import {
	CreateLambdaGpuRouteSchema,
	type EffectiveCompute,
	GEO_PIN_ALLOWED_REGIONS,
	type GeoPin,
	type GpuClass,
	type LambdaGpuRoutePayload,
	type LambdaGpuRouteStatus,
	R09F44_EVENT_TYPE,
	R09F44_FEATURE_ID,
	type TargetRegion,
	UpdateLambdaGpuRouteSchema,
} from './multi_region_lambda_gpu_edge_router_schema';

const AUDIT_SOURCE = '/remotion/r09/render/edge-router';
const COLD_START_SLA_MS = 800;

export class LambdaGpuEdgeRouterService {
	private readonly store: R09Batch9Database;
	private readonly adapter: LambdaGpuRouteRepositoryAdapter;
	private readonly signingSecret: string;
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(store: R09Batch9Database, signingSecret: string) {
		if (signingSecret.length < 32) {
			throw new DomainHttpError(
				500,
				'INVALID_SIGNING_SECRET',
				'Signing secret must be at least 32 characters',
			);
		}
		this.store = store;
		this.adapter = new LambdaGpuRouteRepositoryAdapter(store);
		this.signingSecret = signingSecret;
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private enforceRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, 'f44');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMIT_EXCEEDED',
				'Rate limit exceeded for R09-F44 Lambda-GPU edge router operations',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	private assertGeoPinCompliance(
		geoPin: GeoPin,
		targetRegion: TargetRegion,
	): void {
		if (geoPin === 'GLOBAL') {
			return;
		}
		const allowedRegions = GEO_PIN_ALLOWED_REGIONS[geoPin];
		if (!allowedRegions.includes(targetRegion)) {
			throw new DomainHttpError(
				400,
				'GEO_PIN_VIOLATION',
				`Target region ${targetRegion} violates geo-pin ${geoPin}`,
				{geoPin, targetRegion, allowedRegions: [...allowedRegions]},
			);
		}
	}

	private signDispatchTicket(input: {
		geoPin: GeoPin;
		targetRegion: TargetRegion;
		poolEndpointUrl: string;
		gpuClass: GpuClass;
		effectiveCompute: EffectiveCompute;
		coldStartMs: number;
		gpuPoolExhausted: boolean;
	}): {routeDigest: string; dispatchTicketSignature: string} {
		const routeDigest = canonicalSha256({
			geoPin: input.geoPin,
			targetRegion: input.targetRegion,
			poolEndpointUrl: input.poolEndpointUrl,
			gpuClass: input.gpuClass,
			effectiveCompute: input.effectiveCompute,
			coldStartMs: input.coldStartMs,
			gpuPoolExhausted: input.gpuPoolExhausted,
		});
		const dispatchTicketSignature = hmacSha256Sign(
			stableSerialize({
				routeDigest,
				geoPin: input.geoPin,
				targetRegion: input.targetRegion,
				poolEndpointUrl: input.poolEndpointUrl,
				effectiveCompute: input.effectiveCompute,
			}),
			this.signingSecret,
		);
		return {routeDigest, dispatchTicketSignature};
	}

	private getAuthorizedActiveRecord(
		tenantId: string,
		id: string,
	): EntityRecord<LambdaGpuRoutePayload> {
		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Lambda-GPU edge route ${id} not found`,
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
				`Lambda-GPU edge route ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	create(
		tenantId: string,
		actorId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<LambdaGpuRoutePayload>; replayed: boolean} {
		const trimmedKey = idempotencyKey.trim();
		if (trimmedKey.length === 0) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key must be a non-empty string',
			);
		}

		this.enforceRateLimit(tenantId);

		const existing = this.adapter.findByIdempotencyKey(tenantId, trimmedKey);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted Lambda-GPU edge route',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateLambdaGpuRouteSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid Lambda-GPU edge route creation input',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;

		assertSsrfSafeUrl(input.poolEndpointUrl);
		this.assertGeoPinCompliance(input.geoPin, input.targetRegion);

		const breakerState = this.circuitBreaker.getState(tenantId);
		let status: LambdaGpuRouteStatus = 'DISPATCHED';
		let effectiveCompute: EffectiveCompute = input.gpuClass;
		let degraded = false;

		if (input.gpuPoolExhausted) {
			this.circuitBreaker.recordFailure(tenantId);
			effectiveCompute = 'ARM64_CPU_SPILLBACK';
			status = 'DEGRADED';
			degraded = true;
		} else if (breakerState === 'OPEN') {
			effectiveCompute = 'ARM64_CPU_SPILLBACK';
			status = 'DEGRADED';
			degraded = true;
		} else {
			this.circuitBreaker.recordSuccess(tenantId);
		}

		const coldStartSlaMet = input.coldStartMs < COLD_START_SLA_MS;
		const {routeDigest, dispatchTicketSignature} = this.signDispatchTicket({
			geoPin: input.geoPin,
			targetRegion: input.targetRegion,
			poolEndpointUrl: input.poolEndpointUrl,
			gpuClass: input.gpuClass,
			effectiveCompute,
			coldStartMs: input.coldStartMs,
			gpuPoolExhausted: input.gpuPoolExhausted,
		});

		const id = `route_${randomUUID()}`;
		const payload: LambdaGpuRoutePayload = {
			geoPin: input.geoPin,
			targetRegion: input.targetRegion,
			poolEndpointUrl: input.poolEndpointUrl,
			gpuClass: input.gpuClass,
			effectiveCompute,
			coldStartMs: input.coldStartMs,
			coldStartSlaMet,
			gpuPoolExhausted: input.gpuPoolExhausted,
			routeDigest,
			dispatchTicketSignature,
			degraded,
		};

		const record = this.adapter.insert({
			id,
			tenantId,
			idempotencyKey: trimmedKey,
			status,
			payload,
		});

		this.store.recordUsage({
			tenantId,
			featureId: R09F44_FEATURE_ID,
			entityId: record.id,
			actorId,
			units: 1,
			unitType: 'lambda_gpu_routes_created',
			idempotencyKey: trimmedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F44_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: record.id,
			data: {
				action: 'CREATED',
				geoPin: payload.geoPin,
				targetRegion: payload.targetRegion,
				gpuClass: payload.gpuClass,
				effectiveCompute: payload.effectiveCompute,
				coldStartMs: payload.coldStartMs,
				coldStartSlaMet: payload.coldStartSlaMet,
				gpuPoolExhausted: payload.gpuPoolExhausted,
				routeDigest: payload.routeDigest,
				status: record.status,
				degraded: payload.degraded,
			},
		});

		return {record, replayed: false};
	}

	list(tenantId: string, limit = 50): EntityRecord<LambdaGpuRoutePayload>[] {
		this.enforceRateLimit(tenantId);
		return this.adapter.listActive(tenantId, limit);
	}

	get(tenantId: string, id: string): EntityRecord<LambdaGpuRoutePayload> {
		this.enforceRateLimit(tenantId);
		return this.getAuthorizedActiveRecord(tenantId, id);
	}

	update(
		tenantId: string,
		actorId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<LambdaGpuRoutePayload> {
		this.enforceRateLimit(tenantId);
		const parsed = UpdateLambdaGpuRouteSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid Lambda-GPU edge route update input',
				{issues: parsed.error.issues},
			);
		}
		const current = this.getAuthorizedActiveRecord(tenantId, id);

		const nextTargetRegion =
			parsed.data.targetRegion ?? current.payload.targetRegion;
		const nextPoolEndpointUrl =
			parsed.data.poolEndpointUrl ?? current.payload.poolEndpointUrl;
		const nextGpuClass = parsed.data.gpuClass ?? current.payload.gpuClass;
		const nextColdStartMs =
			parsed.data.coldStartMs ?? current.payload.coldStartMs;
		const nextGpuPoolExhausted =
			parsed.data.gpuPoolExhausted ?? current.payload.gpuPoolExhausted;

		if (parsed.data.poolEndpointUrl !== undefined) {
			assertSsrfSafeUrl(nextPoolEndpointUrl);
		}
		this.assertGeoPinCompliance(current.payload.geoPin, nextTargetRegion);

		const breakerState = this.circuitBreaker.getState(tenantId);
		let nextStatus: LambdaGpuRouteStatus;
		let nextEffectiveCompute: EffectiveCompute;
		let nextDegraded: boolean;

		if (nextGpuPoolExhausted) {
			this.circuitBreaker.recordFailure(tenantId);
			nextEffectiveCompute = 'ARM64_CPU_SPILLBACK';
			nextStatus = 'DEGRADED';
			nextDegraded = true;
		} else if (parsed.data.status === 'DRAINED') {
			nextStatus = 'DRAINED';
			nextEffectiveCompute = current.payload.effectiveCompute;
			nextDegraded = current.payload.degraded;
		} else if (parsed.data.status === 'DEGRADED' || breakerState === 'OPEN') {
			nextStatus = 'DEGRADED';
			nextEffectiveCompute = 'ARM64_CPU_SPILLBACK';
			nextDegraded = true;
		} else {
			this.circuitBreaker.recordSuccess(tenantId);
			nextStatus = 'DISPATCHED';
			nextEffectiveCompute = nextGpuClass;
			nextDegraded = false;
		}

		const nextColdStartSlaMet = nextColdStartMs < COLD_START_SLA_MS;
		const {routeDigest, dispatchTicketSignature} = this.signDispatchTicket({
			geoPin: current.payload.geoPin,
			targetRegion: nextTargetRegion,
			poolEndpointUrl: nextPoolEndpointUrl,
			gpuClass: nextGpuClass,
			effectiveCompute: nextEffectiveCompute,
			coldStartMs: nextColdStartMs,
			gpuPoolExhausted: nextGpuPoolExhausted,
		});

		const nextPayload: LambdaGpuRoutePayload = {
			...current.payload,
			targetRegion: nextTargetRegion,
			poolEndpointUrl: nextPoolEndpointUrl,
			gpuClass: nextGpuClass,
			effectiveCompute: nextEffectiveCompute,
			coldStartMs: nextColdStartMs,
			coldStartSlaMet: nextColdStartSlaMet,
			gpuPoolExhausted: nextGpuPoolExhausted,
			routeDigest,
			dispatchTicketSignature,
			degraded: nextDegraded,
		};

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextStatus,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F44_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				geoPin: updated.payload.geoPin,
				targetRegion: updated.payload.targetRegion,
				gpuClass: updated.payload.gpuClass,
				effectiveCompute: updated.payload.effectiveCompute,
				coldStartMs: updated.payload.coldStartMs,
				coldStartSlaMet: updated.payload.coldStartSlaMet,
				gpuPoolExhausted: updated.payload.gpuPoolExhausted,
				routeDigest: updated.payload.routeDigest,
				status: updated.status,
				version: updated.version,
				degraded: updated.payload.degraded,
			},
		});

		return updated;
	}

	remove(
		tenantId: string,
		actorId: string,
		id: string,
	): EntityRecord<LambdaGpuRoutePayload> {
		this.enforceRateLimit(tenantId);
		const deleted = this.adapter.softDelete(tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F44_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: deleted.id,
			data: {
				action: 'DELETED',
				geoPin: deleted.payload.geoPin,
				targetRegion: deleted.payload.targetRegion,
				version: deleted.version,
			},
		});

		return deleted;
	}
}
