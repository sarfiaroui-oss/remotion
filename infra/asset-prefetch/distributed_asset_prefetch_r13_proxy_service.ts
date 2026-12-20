import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	TenantCircuitBreaker,
	canonicalSha256,
	hmacSha256Sign,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import {
	R09Batch15EntityRepository,
	type R09Batch15Database,
} from '../../core/database/r09_batch15_store';
import {
	assertSsrfSafeAssetUrl,
	computeAssetCacheKeySha256,
	mintSignedR2ProxyUrl,
	resolveOriginWithMirrorRetry,
} from './distributed_asset_prefetch_r13_proxy_adapter';
import {
	AssetPrefetchCreateSchema,
	AssetPrefetchPayloadSchema,
	AssetPrefetchUpdateSchema,
	type AssetPrefetchPayload,
} from './distributed_asset_prefetch_r13_proxy_schema';

const FEATURE_ID = 'R09-F71';
const RATE_LIMIT_KEY = 'r09-f71';
const TABLE_NAME = 'r09_f71_asset_prefetch_proxy' as const;

export class AssetPrefetchProxyService {
	private readonly repo: R09Batch15EntityRepository<AssetPrefetchPayload>;
	private readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);

	constructor(
		private readonly store: R09Batch15Database,
		private readonly signingSecret: string,
	) {
		this.repo = new R09Batch15EntityRepository<AssetPrefetchPayload>(
			store,
			TABLE_NAME,
		);
	}

	private enforceRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, RATE_LIMIT_KEY, 60, 10);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F71',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	private enforceCircuitBreaker(tenantId: string): void {
		if (this.circuitBreaker.getState(tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				'Circuit breaker open for R09-F71',
			);
		}
	}

	private buildPayload(
		tenantId: string,
		input: {
			name: string;
			assetUrl: string;
			mirrorUrls: string[];
			byteRangeBytes: number;
			signedUrlTtlSeconds: number;
			nvmeCacheTier: 'hot' | 'warm' | 'cold';
			cacheHitRatioPct: number;
			simulateOrigin5xx: boolean;
			expectedHashSha256?: string;
		},
	): AssetPrefetchPayload {
		assertSsrfSafeAssetUrl(input.assetUrl);
		for (const mirrorUrl of input.mirrorUrls) {
			assertSsrfSafeAssetUrl(mirrorUrl);
		}

		const {selectedOriginUrl, mirrorRetriesUsed} = resolveOriginWithMirrorRetry(
			input.assetUrl,
			input.mirrorUrls,
			input.simulateOrigin5xx,
		);

		const cacheKeySha256 = computeAssetCacheKeySha256({
			tenantId,
			assetUrl: input.assetUrl,
			byteRangeBytes: input.byteRangeBytes,
			nvmeCacheTier: input.nvmeCacheTier,
			expectedHashSha256: input.expectedHashSha256,
		});

		const {signedR2Url, signedUrlExpiresAt} = mintSignedR2ProxyUrl(
			selectedOriginUrl,
			cacheKeySha256,
			input.signedUrlTtlSeconds,
			this.signingSecret,
		);

		const cacheHitSlaMet = input.cacheHitRatioPct > 90;
		const digest = canonicalSha256({
			tenantId,
			name: input.name,
			assetUrl: input.assetUrl,
			selectedOriginUrl,
			cacheKeySha256,
			byteRangeBytes: input.byteRangeBytes,
			nvmeCacheTier: input.nvmeCacheTier,
			signedUrlExpiresAt,
			mirrorRetriesUsed,
			cacheHitSlaMet,
		});
		const signatureHex = hmacSha256Sign(digest, this.signingSecret);
		const auditSummary = `r13_byte_range tier=${input.nvmeCacheTier} bytes=${input.byteRangeBytes} origin=${selectedOriginUrl} retries=${mirrorRetriesUsed} sla=${cacheHitSlaMet ? 'met' : 'breached'}`;

		return AssetPrefetchPayloadSchema.parse({
			name: input.name,
			assetUrl: input.assetUrl,
			mirrorUrls: input.mirrorUrls,
			byteRangeBytes: input.byteRangeBytes,
			signedUrlTtlSeconds: input.signedUrlTtlSeconds,
			nvmeCacheTier: input.nvmeCacheTier,
			cacheHitRatioPct: input.cacheHitRatioPct,
			simulateOrigin5xx: input.simulateOrigin5xx,
			expectedHashSha256: input.expectedHashSha256,
			proxyMode: 'r13_byte_range',
			signedR2Url,
			signedUrlExpiresAt,
			cacheKeySha256,
			selectedOriginUrl,
			mirrorRetriesUsed,
			cacheHitSlaMet,
			signatureHex,
			auditSummary,
		});
	}

	create(
		tenantId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<AssetPrefetchPayload>; replayed: boolean} {
		this.enforceRateLimit(tenantId);
		this.enforceCircuitBreaker(tenantId);

		const normalizedKey = idempotencyKey.trim() || `f71_${randomUUID()}`;
		const existing = this.repo.findByIdempotencyKey(tenantId, normalizedKey);
		if (existing) {
			return {record: existing, replayed: true};
		}

		const parsed = AssetPrefetchCreateSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid asset prefetch proxy payload',
				{
					issues: parsed.error.issues.map((issue) => ({
						path: issue.path.map(String).join('.'),
						message: issue.message,
					})),
				},
			);
		}

		try {
			const payload = this.buildPayload(tenantId, parsed.data);
			const id = `r09_f71_${randomUUID()}`;
			const record = this.repo.insert({
				id,
				tenantId,
				idempotencyKey: normalizedKey,
				status: 'PREFETCH_READY',
				payload,
			});

			const prefetchUnits = Math.max(
				1,
				Math.ceil(payload.byteRangeBytes / 1_048_576),
			);
			this.store.recordUsage({
				tenantId,
				featureId: FEATURE_ID,
				entityId: id,
				actorId: tenantId,
				units: prefetchUnits,
				unitType: 'prefetch_mib',
				idempotencyKey: normalizedKey,
			});

			this.store.appendAuditEvent({
				eventType: 'com.remotion.r09.f71.asset_prefetch.created',
				source: '/infra/asset-prefetch',
				tenantId,
				actorId: tenantId,
				entityId: id,
				data: {
					cacheKeySha256: payload.cacheKeySha256,
					selectedOriginUrl: payload.selectedOriginUrl,
					mirrorRetriesUsed: payload.mirrorRetriesUsed,
					cacheHitSlaMet: payload.cacheHitSlaMet,
				},
			});

			this.circuitBreaker.recordSuccess(tenantId);
			return {record, replayed: false};
		} catch (err) {
			if (!(err instanceof DomainHttpError && err.status < 500)) {
				this.circuitBreaker.recordFailure(tenantId);
			}
			throw err;
		}
	}

	getById(tenantId: string, id: string): EntityRecord<AssetPrefetchPayload> {
		const raw = this.repo.getRawById(tenantId, id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Asset prefetch proxy record ${id} not found`,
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
				'RESOURCE_DELETED',
				`Asset prefetch proxy record ${id} was soft-deleted`,
			);
		}
		return raw;
	}

	list(tenantId: string, limit = 50): EntityRecord<AssetPrefetchPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	update(
		tenantId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<AssetPrefetchPayload> {
		this.enforceRateLimit(tenantId);
		this.enforceCircuitBreaker(tenantId);

		const parsed = AssetPrefetchUpdateSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid asset prefetch proxy update payload',
				{
					issues: parsed.error.issues.map((issue) => ({
						path: issue.path.map(String).join('.'),
						message: issue.message,
					})),
				},
			);
		}

		const current = this.getById(tenantId, id);
		if (current.version !== parsed.data.expectedVersion) {
			throw new DomainHttpError(
				409,
				'OPTIMISTIC_LOCK_CONFLICT',
				`Version conflict: expected ${parsed.data.expectedVersion}, actual ${current.version}`,
			);
		}

		try {
			const nextPayload = this.buildPayload(tenantId, {
				name: parsed.data.name ?? current.payload.name,
				assetUrl: parsed.data.assetUrl ?? current.payload.assetUrl,
				mirrorUrls: parsed.data.mirrorUrls ?? current.payload.mirrorUrls,
				byteRangeBytes:
					parsed.data.byteRangeBytes ?? current.payload.byteRangeBytes,
				signedUrlTtlSeconds:
					parsed.data.signedUrlTtlSeconds ??
					current.payload.signedUrlTtlSeconds,
				nvmeCacheTier:
					parsed.data.nvmeCacheTier ?? current.payload.nvmeCacheTier,
				cacheHitRatioPct:
					parsed.data.cacheHitRatioPct ?? current.payload.cacheHitRatioPct,
				simulateOrigin5xx:
					parsed.data.simulateOrigin5xx ?? current.payload.simulateOrigin5xx,
				expectedHashSha256:
					parsed.data.expectedHashSha256 ?? current.payload.expectedHashSha256,
			});

			const updated = this.repo.updateWithOptimisticLock({
				id,
				tenantId,
				expectedVersion: parsed.data.expectedVersion,
				status: 'PREFETCH_READY',
				payload: nextPayload,
			});

			this.store.appendAuditEvent({
				eventType: 'com.remotion.r09.f71.asset_prefetch.updated',
				source: '/infra/asset-prefetch',
				tenantId,
				actorId: tenantId,
				entityId: id,
				data: {
					version: updated.version,
					cacheKeySha256: nextPayload.cacheKeySha256,
					mirrorRetriesUsed: nextPayload.mirrorRetriesUsed,
				},
			});

			this.circuitBreaker.recordSuccess(tenantId);
			return updated;
		} catch (err) {
			if (!(err instanceof DomainHttpError && err.status < 500)) {
				this.circuitBreaker.recordFailure(tenantId);
			}
			throw err;
		}
	}

	softDelete(tenantId: string, id: string): EntityRecord<AssetPrefetchPayload> {
		this.enforceRateLimit(tenantId);

		const deleted = this.repo.softDelete(tenantId, id);
		this.store.appendAuditEvent({
			eventType: 'com.remotion.r09.f71.asset_prefetch.deleted',
			source: '/infra/asset-prefetch',
			tenantId,
			actorId: tenantId,
			entityId: id,
			data: {deletedAt: deleted.deletedAt},
		});
		return deleted;
	}
}
