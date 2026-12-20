import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	generateEd25519KeyPair,
	TenantCircuitBreaker,
	type Ed25519KeyPair,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import type {R09Batch14Database} from '../../core/database/r09_batch14_store';
import {
	executeZeroPiiEnclaveRender,
	sealR08EnclavePayload,
} from './zero_pii_enclave_render_mode_adapter';
import {
	CreateEnclaveRenderInputSchema,
	UpdateEnclaveRenderInputSchema,
	type EnclaveRenderPayload,
	type EncryptedEnvelope,
} from './zero_pii_enclave_render_mode_schema';

export type EnclaveRenderRequestContext = {
	tenantId: string;
	actorId: string;
	correlationId: string;
};

export class ZeroPiiEnclaveRenderService {
	private readonly keyPair: Ed25519KeyPair;
	private readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
	private readonly inFlight = new Map<
		string,
		Promise<EntityRecord<EnclaveRenderPayload>>
	>();

	constructor(
		private readonly store: R09Batch14Database,
		private readonly masterSecret: string,
	) {
		this.keyPair = generateEd25519KeyPair();
	}

	sealTestEnvelope(tenantId: string, plaintextJson: string): EncryptedEnvelope {
		return sealR08EnclavePayload(tenantId, plaintextJson, this.masterSecret);
	}

	async create(
		ctx: EnclaveRenderRequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): Promise<{record: EntityRecord<EnclaveRenderPayload>; replayed: boolean}> {
		const tenantId = ctx.tenantId;
		const rate = this.store.consumeRateLimit(tenantId, 'r09-f67', 40, 2);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F67',
			);
		}
		if (this.circuitBreaker.getState(tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				'Circuit breaker open for R09-F67',
			);
		}

		const normalizedKey = idempotencyKey.trim() || `f67_${randomUUID()}`;
		const flightKey = `${tenantId}:R09-F67:${normalizedKey}`;
		if (this.inFlight.has(flightKey)) {
			const record = await this.inFlight.get(flightKey)!;
			return {record, replayed: true};
		}

		const existing = this.store.f67EnclaveRenderRepo.findByIdempotencyKey(
			tenantId,
			normalizedKey,
		);
		if (existing) {
			return {record: existing, replayed: true};
		}

		const parsed = CreateEnclaveRenderInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid Zero-PII Enclave Render payload',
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
				const payload = executeZeroPiiEnclaveRender(
					tenantId,
					parsed.data,
					this.keyPair,
					this.masterSecret,
				);
				const id = `r09_f67_${randomUUID()}`;
				const record = this.store.f67EnclaveRenderRepo.insert({
					id,
					tenantId,
					idempotencyKey: normalizedKey,
					status: 'ENCLAVE_ATTESTED_ZEROIZED',
					payload,
				});

				this.store.recordUsage({
					tenantId,
					featureId: 'R09-F67',
					actorId: ctx.actorId,
					entityId: id,
					units: payload.frameCount,
					unitType: 'enclave_frames',
					idempotencyKey: normalizedKey,
				});
				this.store.appendAuditEvent({
					eventType: 'com.remotion.r09.f67.enclave_render.completed',
					source: '/security/enclave-render',
					tenantId,
					actorId: ctx.actorId,
					entityId: id,
					data: {
						enclaveAllocationMode: payload.enclaveAllocationMode,
						ramZeroizedVerified: payload.ramZeroizedVerified,
						plaintextDiskWrites: payload.plaintextDiskWrites,
					},
				});
				this.store.enqueueOutbox({
					tenantId,
					eventType: 'com.remotion.r09.f67.enclave_render.completed',
					entityId: id,
					payload: {
						id,
						pcr0MeasurementSha256: payload.pcr0MeasurementSha256,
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
		ctx: EnclaveRenderRequestContext,
		limit = 50,
	): EntityRecord<EnclaveRenderPayload>[] {
		return this.store.f67EnclaveRenderRepo.listActive(ctx.tenantId, limit);
	}

	getById(
		ctx: EnclaveRenderRequestContext,
		id: string,
	): EntityRecord<EnclaveRenderPayload> {
		const raw = this.store.f67EnclaveRenderRepo.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Enclave render ${id} not found`,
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
				`Enclave render ${id} was soft-deleted`,
			);
		}
		return raw;
	}

	update(
		ctx: EnclaveRenderRequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<EnclaveRenderPayload> {
		const parsed = UpdateEnclaveRenderInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid enclave update payload',
				{
					issues: parsed.error.issues.map((i) => ({
						path: i.path.map(String).join('.'),
						message: i.message,
					})),
				},
			);
		}

		const current = this.getById(ctx, id);
		const nextAllocationMode: 'PREWARMED_POOL' | 'COLD_BOOT' =
			parsed.data.usePrewarmedEnclavePool === undefined
				? current.payload.enclaveAllocationMode
				: parsed.data.usePrewarmedEnclavePool
					? 'PREWARMED_POOL'
					: 'COLD_BOOT';
		const nextPayload: EnclaveRenderPayload = {
			...current.payload,
			jobName: parsed.data.jobName ?? current.payload.jobName,
			enclaveAllocationMode: nextAllocationMode,
			enclaveAttachLatencyMs:
				nextAllocationMode === 'PREWARMED_POOL' ? 42 : 1850,
		};

		const updated = this.store.f67EnclaveRenderRepo.updateWithVersion({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: 'ENCLAVE_ATTESTED_ZEROIZED',
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: 'com.remotion.r09.f67.enclave_render.updated',
			source: '/security/enclave-render',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: id,
			data: {version: updated.version},
		});
		return updated;
	}

	softDelete(
		ctx: EnclaveRenderRequestContext,
		id: string,
	): EntityRecord<EnclaveRenderPayload> {
		const deleted = this.store.f67EnclaveRenderRepo.softDelete(
			ctx.tenantId,
			id,
		);
		this.store.appendAuditEvent({
			eventType: 'com.remotion.r09.f67.enclave_render.deleted',
			source: '/security/enclave-render',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: id,
			data: {deletedAt: deleted.deletedAt},
		});
		return deleted;
	}
}
