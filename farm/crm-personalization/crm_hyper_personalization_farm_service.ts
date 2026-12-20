import {randomUUID} from 'node:crypto';
import {
	aes256GcmEncrypt,
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	hmacSha256Sign,
	TenantCircuitBreaker,
	validateAcyclicDag,
} from '../../core/database/r09_batch1_store';
import type {R09Batch11Database} from '../../core/database/r09_batch11_store';
import {CrmPersonalizationFarmAdapter} from './crm_hyper_personalization_farm_adapter';
import {
	type CrmPersonalizationFarmPayload,
	CreateCrmPersonalizationFarmInputSchema,
	UpdateCrmPersonalizationFarmInputSchema,
} from './crm_hyper_personalization_farm_schema';

function computeFarmEconomics(input: {
	targetBatchSize: number;
	workerConcurrency: number;
	priorityTier: 'standard' | 'high' | 'burst_priority';
	deltaFieldCount: number;
}): {
	estimatedCogsPerVideoUsd: number;
	estimatedTotalCogsUsd: number;
	estimatedDurationMinutes: number;
} {
	const baseOverlayCost = 0.0032;
	const deltaFieldFactor = Math.min(0.0012, input.deltaFieldCount * 0.0001);
	const tierMultiplier =
		input.priorityTier === 'burst_priority'
			? 1.15
			: input.priorityTier === 'high'
				? 1.05
				: 1.0;
	const estimatedCogsPerVideoUsd = Number(
		((baseOverlayCost + deltaFieldFactor) * tierMultiplier).toFixed(6),
	);
	const estimatedTotalCogsUsd = Number(
		(estimatedCogsPerVideoUsd * input.targetBatchSize).toFixed(4),
	);
	// Delta-overlay throughput: ~26 clips/min per active worker slot
	const clipsPerMinute = Math.max(1, input.workerConcurrency * 26);
	const estimatedDurationMinutes = Number(
		(input.targetBatchSize / clipsPerMinute).toFixed(2),
	);
	return {
		estimatedCogsPerVideoUsd,
		estimatedTotalCogsUsd,
		estimatedDurationMinutes,
	};
}

export class CrmPersonalizationFarmService {
	private readonly adapter: CrmPersonalizationFarmAdapter;
	private readonly breaker = new TenantCircuitBreaker(5, 30_000, 30_000);

	constructor(
		private readonly store: R09Batch11Database,
		private readonly signingSecret: string,
	) {
		if (signingSecret.length < 32) {
			throw new Error(
				'CrmPersonalizationFarmService signingSecret must be >= 32 characters',
			);
		}
		this.adapter = new CrmPersonalizationFarmAdapter(store);
	}

	private assertTenantGate(tenantId: string): void {
		if (this.breaker.getState(tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				'Per-tenant circuit breaker is open',
			);
		}
		const rl = this.store.consumeRateLimit(tenantId, 'R09-F51');
		if (!rl.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMIT_EXCEEDED',
				'Per-tenant rate limit exceeded for R09-F51',
				{retryAfterMs: rl.retryAfterMs},
			);
		}
	}

	create(
		tenantId: string,
		actorId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<CrmPersonalizationFarmPayload>; replayed: boolean} {
		this.assertTenantGate(tenantId);
		const existing = this.adapter.findByIdempotencyKey(
			tenantId,
			idempotencyKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'IDEMPOTENCY_KEY_DELETED',
					'Cannot resurrect a soft-deleted CRM personalization farm via idempotency replay',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateCrmPersonalizationFarmInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F51 CRM personalization farm payload',
				parsed.error.flatten(),
			);
		}

		const input = parsed.data;
		try {
			const topologicalOrder = validateAcyclicDag(input.pipelineStages, 32);
			const encryptedPiiManifest = input.samplePiiManifestJson
				? {
						...aes256GcmEncrypt(
							input.samplePiiManifestJson,
							this.signingSecret,
						),
						sha256: canonicalSha256({
							tenantId,
							manifest: input.samplePiiManifestJson,
						}),
					}
				: null;

			const economics = computeFarmEconomics({
				targetBatchSize: input.targetBatchSize,
				workerConcurrency: input.workerConcurrency,
				priorityTier: input.priorityTier,
				deltaFieldCount: input.deltaFields.length,
			});

			const coreManifest = {
				tenantId,
				campaignName: input.campaignName,
				crmSource: input.crmSource,
				baseTemplateId: input.baseTemplateId,
				baseLayerCacheKey: input.baseLayerCacheKey,
				targetBatchSize: input.targetBatchSize,
				workerConcurrency: input.workerConcurrency,
				priorityTier: input.priorityTier,
				r03ThrottleRps: input.r03ThrottleRps,
				ephemeralPiiWipeTtlSeconds: input.ephemeralPiiWipeTtlSeconds,
				r25DeliveryChannel: input.r25DeliveryChannel,
				deltaFields: input.deltaFields,
				topologicalOrder,
				piiManifestSha256: encryptedPiiManifest?.sha256 ?? null,
			};
			const farmManifestHash = canonicalSha256(coreManifest);
			const farmManifestSignature = hmacSha256Sign(
				farmManifestHash,
				this.signingSecret,
			);

			const payload: CrmPersonalizationFarmPayload = {
				campaignName: input.campaignName,
				crmSource: input.crmSource,
				baseTemplateId: input.baseTemplateId,
				baseLayerCacheKey: input.baseLayerCacheKey,
				targetBatchSize: input.targetBatchSize,
				workerConcurrency: input.workerConcurrency,
				priorityTier: input.priorityTier,
				r03ThrottleRps: input.r03ThrottleRps,
				ephemeralPiiWipeTtlSeconds: input.ephemeralPiiWipeTtlSeconds,
				r25DeliveryChannel: input.r25DeliveryChannel,
				deltaFields: input.deltaFields,
				pipelineStages: input.pipelineStages,
				topologicalOrder,
				encryptedPiiManifest,
				...economics,
				farmManifestHash,
				farmManifestSignature,
			};

			const id = `f51_${randomUUID()}`;
			const record = this.adapter.insert({
				id,
				tenantId,
				idempotencyKey,
				status: 'QUEUED',
				payload,
			});

			this.store.recordUsage({
				tenantId,
				featureId: 'R09-F51',
				entityId: id,
				actorId,
				units: Math.max(1, Math.ceil(input.targetBatchSize / 1000)),
				unitType: 'crm_personalization_kclips',
				idempotencyKey,
			});
			this.store.appendAuditEvent({
				eventType: 'remotion.f51.crm_farm.created',
				source: '/api/v2/remotion/1m-batch-crm-hyper-personalization-farm',
				tenantId,
				actorId,
				entityId: id,
				data: {
					campaignName: input.campaignName,
					targetBatchSize: input.targetBatchSize,
					ephemeralPiiWipeTtlSeconds: input.ephemeralPiiWipeTtlSeconds,
					farmManifestHash,
				},
			});

			this.breaker.recordSuccess(tenantId);
			return {record, replayed: false};
		} catch (err) {
			if (!(err instanceof DomainHttpError && err.status < 500)) {
				this.breaker.recordFailure(tenantId);
			}
			throw err;
		}
	}

	getById(
		tenantId: string,
		id: string,
	): EntityRecord<CrmPersonalizationFarmPayload> {
		this.assertTenantGate(tenantId);
		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`CRM personalization farm ${id} not found`,
			);
		}
		if (raw.tenantId !== tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant read is forbidden',
			);
		}
		if (raw.deletedAt !== null) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`CRM personalization farm ${id} not found`,
			);
		}
		return raw;
	}

	list(
		tenantId: string,
		limit = 50,
	): EntityRecord<CrmPersonalizationFarmPayload>[] {
		this.assertTenantGate(tenantId);
		return this.adapter.listActive(tenantId, limit);
	}

	update(
		tenantId: string,
		actorId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<CrmPersonalizationFarmPayload> {
		this.assertTenantGate(tenantId);
		const parsed = UpdateCrmPersonalizationFarmInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F51 update payload',
				parsed.error.flatten(),
			);
		}
		const current = this.adapter.getRawById(id);
		if (!current) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`CRM personalization farm ${id} not found`,
			);
		}
		if (current.tenantId !== tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant mutation is forbidden',
			);
		}
		if (current.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				'Soft-deleted CRM personalization farm cannot be modified',
			);
		}

		const nextConcurrency =
			parsed.data.workerConcurrency ?? current.payload.workerConcurrency;
		const nextPriority =
			parsed.data.priorityTier ?? current.payload.priorityTier;
		const nextThrottle =
			parsed.data.r03ThrottleRps ?? current.payload.r03ThrottleRps;
		const nextWipeTtl =
			parsed.data.ephemeralPiiWipeTtlSeconds ??
			current.payload.ephemeralPiiWipeTtlSeconds;
		const nextStatus = parsed.data.status ?? current.status;

		const economics = computeFarmEconomics({
			targetBatchSize: current.payload.targetBatchSize,
			workerConcurrency: nextConcurrency,
			priorityTier: nextPriority,
			deltaFieldCount: current.payload.deltaFields.length,
		});

		const coreManifest = {
			tenantId,
			campaignName: current.payload.campaignName,
			crmSource: current.payload.crmSource,
			baseTemplateId: current.payload.baseTemplateId,
			baseLayerCacheKey: current.payload.baseLayerCacheKey,
			targetBatchSize: current.payload.targetBatchSize,
			workerConcurrency: nextConcurrency,
			priorityTier: nextPriority,
			r03ThrottleRps: nextThrottle,
			ephemeralPiiWipeTtlSeconds: nextWipeTtl,
			r25DeliveryChannel: current.payload.r25DeliveryChannel,
			deltaFields: current.payload.deltaFields,
			topologicalOrder: current.payload.topologicalOrder,
			piiManifestSha256: current.payload.encryptedPiiManifest?.sha256 ?? null,
		};
		const nextHash = canonicalSha256(coreManifest);
		const nextPayload: CrmPersonalizationFarmPayload = {
			...current.payload,
			workerConcurrency: nextConcurrency,
			priorityTier: nextPriority,
			r03ThrottleRps: nextThrottle,
			ephemeralPiiWipeTtlSeconds: nextWipeTtl,
			...economics,
			farmManifestHash: nextHash,
			farmManifestSignature: hmacSha256Sign(nextHash, this.signingSecret),
		};

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextStatus,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: 'remotion.f51.crm_farm.updated',
			source: '/api/v2/remotion/1m-batch-crm-hyper-personalization-farm',
			tenantId,
			actorId,
			entityId: id,
			data: {
				status: nextStatus,
				version: updated.version,
				farmManifestHash: nextHash,
			},
		});
		return updated;
	}

	softDelete(
		tenantId: string,
		actorId: string,
		id: string,
	): EntityRecord<CrmPersonalizationFarmPayload> {
		this.assertTenantGate(tenantId);
		const deleted = this.adapter.softDelete(tenantId, id);
		this.store.appendAuditEvent({
			eventType: 'remotion.f51.crm_farm.deleted',
			source: '/api/v2/remotion/1m-batch-crm-hyper-personalization-farm',
			tenantId,
			actorId,
			entityId: id,
			data: {deletedAt: deleted.deletedAt, version: deleted.version},
		});
		return deleted;
	}
}
