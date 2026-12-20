import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import {
	type R09Batch9Database,
	R09Batch9EntityRepository,
} from '../../core/database/r09_batch9_store';
import {compileWgslCompositorPlan} from './webgpu_wgsl_shader_compositor_adapter';
import {
	CreateWgslCompositorSchema,
	UpdateWgslCompositorSchema,
	type WgslCompositorPayload,
} from './webgpu_wgsl_shader_compositor_schema';

const EVENT_TYPE = 'com.atelier.r09.webgpu_wgsl_shader_compositor.v1';
const AUDIT_SOURCE = '/api/v2/remotion/webgpu-wgsl-shader-compositor';

export class WgslShaderCompositorService {
	private readonly store: R09Batch9Database;
	private readonly repo: R09Batch9EntityRepository<WgslCompositorPayload>;
	private readonly signingSecret: string;
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(store: R09Batch9Database, signingSecret: string) {
		this.store = store;
		this.repo = new R09Batch9EntityRepository<WgslCompositorPayload>(
			store,
			'remotion_wgsl_shader_pipelines_f41',
		);
		this.signingSecret = signingSecret;
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private enforceRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, 'f41');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F41 WGSL compositor operations',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	create(
		tenantId: string,
		actorId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<WgslCompositorPayload>; replayed: boolean} {
		this.enforceRateLimit(tenantId);

		const existing = this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted shader pipeline',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateWgslCompositorSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues.map((i) => i.message).join('; '),
			);
		}

		const breakerOpen = this.circuitBreaker.getState(tenantId) === 'OPEN';
		const planInput = breakerOpen
			? {...parsed.data, simulateGpuDriverFault: true}
			: parsed.data;
		const {status, payload} = compileWgslCompositorPlan(
			tenantId,
			planInput,
			this.signingSecret,
		);
		if (planInput.simulateGpuDriverFault) {
			this.circuitBreaker.recordFailure(tenantId);
		} else {
			this.circuitBreaker.recordSuccess(tenantId);
		}

		const record = this.repo.insert({
			id: `f41_${randomUUID()}`,
			tenantId,
			idempotencyKey,
			status,
			payload,
		});

		this.store.recordUsage({
			tenantId,
			featureId: 'R09-F41',
			entityId: record.id,
			actorId,
			units: payload.passGraph.length,
			unitType: 'wgsl_shader_passes',
			idempotencyKey,
		});
		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: record.id,
			data: {
				action: 'CREATED',
				pipelineName: payload.pipelineName,
				rendererBackend: payload.rendererBackend,
				fps4kSlaMet: payload.fps4kSlaMet,
			},
		});
		return {record, replayed: false};
	}

	list(tenantId: string, limit = 50): EntityRecord<WgslCompositorPayload>[] {
		this.enforceRateLimit(tenantId);
		return this.repo.listActive(tenantId, limit);
	}

	get(tenantId: string, id: string): EntityRecord<WgslCompositorPayload> {
		this.enforceRateLimit(tenantId);
		const raw = this.repo.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`WGSL pipeline ${id} not found`,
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
				`WGSL pipeline ${id} has been deleted`,
			);
		}
		return raw;
	}

	update(
		tenantId: string,
		actorId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<WgslCompositorPayload> {
		this.enforceRateLimit(tenantId);
		const parsed = UpdateWgslCompositorSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues.map((i) => i.message).join('; '),
			);
		}
		const current = this.get(tenantId, id);
		const merged = CreateWgslCompositorSchema.safeParse({
			pipelineName: current.payload.pipelineName,
			wgslSource: parsed.data.wgslSource ?? current.payload.wgslSource,
			passGraph: parsed.data.passGraph ?? current.payload.passGraph,
			resolution: current.payload.resolution,
			targetFps: parsed.data.targetFps ?? current.payload.targetFps,
			frameRenderMs: parsed.data.frameRenderMs ?? current.payload.frameRenderMs,
			simulateGpuDriverFault:
				parsed.data.simulateGpuDriverFault ??
				current.payload.rendererBackend === 'CPU_SKIA_FALLBACK',
		});
		if (!merged.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				merged.error.issues.map((i) => i.message).join('; '),
				merged.error.flatten(),
			);
		}

		const compiled = compileWgslCompositorPlan(
			tenantId,
			merged.data,
			this.signingSecret,
		);
		const nextStatus = parsed.data.status ?? compiled.status;
		const updated = this.repo.updateWithOptimisticLock({
			id,
			tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextStatus,
			payload: compiled.payload,
		});

		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				version: updated.version,
				status: updated.status,
			},
		});
		return updated;
	}

	remove(
		tenantId: string,
		actorId: string,
		id: string,
	): EntityRecord<WgslCompositorPayload> {
		this.enforceRateLimit(tenantId);
		const deleted = this.repo.softDelete(tenantId, id);
		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: deleted.id,
			data: {action: 'SOFT_DELETED', version: deleted.version},
		});
		return deleted;
	}
}
