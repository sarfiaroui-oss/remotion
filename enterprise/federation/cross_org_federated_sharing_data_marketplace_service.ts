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
import {R09Batch8Database} from '../../core/database/r09_batch8_store';
import {FederationLinkRepositoryAdapter} from './cross_org_federated_sharing_data_marketplace_adapter';
import {
	CreateFederationLinkSchema,
	FORBIDDEN_FEDERATION_SCOPES,
	type FederationFallbackMode,
	type FederationLinkPayload,
	type FederationLinkStatus,
	R09F37_EVENT_TYPE,
	R09F37_FEATURE_ID,
	UpdateFederationLinkSchema,
} from './cross_org_federated_sharing_data_marketplace_schema';

const AUDIT_SOURCE = '/remotion/r09/enterprise/federation';
const NEGOTIATION_SLA_MS = 50;
const FORBIDDEN_SCOPE_SET = new Set<string>(FORBIDDEN_FEDERATION_SCOPES);

export class FederationMarketplaceService {
	private readonly store: R09Batch8Database;
	private readonly adapter: FederationLinkRepositoryAdapter;
	private readonly signingSecret: string;
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(store: R09Batch8Database, signingSecret: string) {
		if (signingSecret.length < 32) {
			throw new DomainHttpError(
				500,
				'INVALID_SIGNING_SECRET',
				'Signing secret must be at least 32 characters',
			);
		}
		this.store = store;
		this.adapter = new FederationLinkRepositoryAdapter(store);
		this.signingSecret = signingSecret;
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private enforceRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, 'f37');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMIT_EXCEEDED',
				'Rate limit exceeded for R09-F37 federation marketplace operations',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	private assertSafeScopes(capabilities: readonly string[]): void {
		const forbidden = capabilities.find((cap) =>
			FORBIDDEN_SCOPE_SET.has(cap.trim()),
		);
		if (forbidden !== undefined) {
			throw new DomainHttpError(
				403,
				'FORBIDDEN_FEDERATION_SCOPE',
				`Forbidden federation capability scope requested: ${forbidden}`,
				{scope: forbidden},
			);
		}
	}

	private signContract(input: {
		partnerOrgId: string;
		partnerEndpointUrl: string;
		sortedCapabilities: string[];
		datasetSlug: string;
		leaseTtlSeconds: number;
	}): {contractDigest: string; leaseSignature: string} {
		const contractDigest = canonicalSha256({
			partnerOrgId: input.partnerOrgId,
			partnerEndpointUrl: input.partnerEndpointUrl,
			requestedCapabilities: input.sortedCapabilities,
			datasetSlug: input.datasetSlug,
			leaseTtlSeconds: input.leaseTtlSeconds,
		});
		const leaseSignature = hmacSha256Sign(
			stableSerialize({
				contractDigest,
				partnerOrgId: input.partnerOrgId,
				datasetSlug: input.datasetSlug,
				leaseTtlSeconds: input.leaseTtlSeconds,
				requestedCapabilities: input.sortedCapabilities,
			}),
			this.signingSecret,
		);
		return {contractDigest, leaseSignature};
	}

	private getAuthorizedActiveRecord(
		tenantId: string,
		id: string,
	): EntityRecord<FederationLinkPayload> {
		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Federation link ${id} not found`,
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
				`Federation link ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	create(
		tenantId: string,
		actorId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<FederationLinkPayload>; replayed: boolean} {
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
					'Cannot replay idempotency key for a soft-deleted federation link',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateFederationLinkSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid federation link creation input',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;

		assertSsrfSafeUrl(input.partnerEndpointUrl);
		this.assertSafeScopes(input.requestedCapabilities);

		const sortedCapabilities = [...input.requestedCapabilities].sort();
		const slaMet = input.negotiationLatencyMs < NEGOTIATION_SLA_MS;
		const {contractDigest, leaseSignature} = this.signContract({
			partnerOrgId: input.partnerOrgId,
			partnerEndpointUrl: input.partnerEndpointUrl,
			sortedCapabilities,
			datasetSlug: input.datasetSlug,
			leaseTtlSeconds: input.leaseTtlSeconds,
		});

		const breakerState = this.circuitBreaker.getState(tenantId);
		let status: FederationLinkStatus = 'ACTIVE';
		let degraded = false;
		let fallbackMode: FederationFallbackMode = null;

		if (input.simulatePeerOutage) {
			this.circuitBreaker.recordFailure(tenantId);
			status = 'DEGRADED';
			degraded = true;
			fallbackMode = 'LOCAL_CACHED_CATALOG';
		} else if (breakerState === 'OPEN') {
			status = 'DEGRADED';
			degraded = true;
			fallbackMode = 'LOCAL_CACHED_CATALOG';
		} else {
			this.circuitBreaker.recordSuccess(tenantId);
		}

		const id = `fed_${randomUUID()}`;
		const payload: FederationLinkPayload = {
			partnerOrgId: input.partnerOrgId,
			partnerEndpointUrl: input.partnerEndpointUrl,
			requestedCapabilities: sortedCapabilities,
			datasetSlug: input.datasetSlug,
			negotiationLatencyMs: input.negotiationLatencyMs,
			slaMet,
			leaseTtlSeconds: input.leaseTtlSeconds,
			contractDigest,
			leaseSignature,
			degraded,
			fallbackMode,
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
			featureId: R09F37_FEATURE_ID,
			entityId: record.id,
			actorId,
			units: 1,
			unitType: 'federation_links_created',
			idempotencyKey: trimmedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F37_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: record.id,
			data: {
				action: 'CREATED',
				partnerOrgId: payload.partnerOrgId,
				datasetSlug: payload.datasetSlug,
				contractDigest: payload.contractDigest,
				slaMet: payload.slaMet,
				status: record.status,
				degraded: payload.degraded,
				fallbackMode: payload.fallbackMode,
			},
		});

		return {record, replayed: false};
	}

	list(tenantId: string, limit = 50): EntityRecord<FederationLinkPayload>[] {
		this.enforceRateLimit(tenantId);
		return this.adapter.listActive(tenantId, limit);
	}

	get(tenantId: string, id: string): EntityRecord<FederationLinkPayload> {
		this.enforceRateLimit(tenantId);
		return this.getAuthorizedActiveRecord(tenantId, id);
	}

	update(
		tenantId: string,
		actorId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<FederationLinkPayload> {
		this.enforceRateLimit(tenantId);
		const parsed = UpdateFederationLinkSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid federation link update input',
				{issues: parsed.error.issues},
			);
		}
		const current = this.getAuthorizedActiveRecord(tenantId, id);

		const nextCapabilities = parsed.data.requestedCapabilities
			? (() => {
					this.assertSafeScopes(parsed.data.requestedCapabilities);
					return [...parsed.data.requestedCapabilities].sort();
				})()
			: current.payload.requestedCapabilities;
		const nextLatencyMs =
			parsed.data.negotiationLatencyMs ?? current.payload.negotiationLatencyMs;
		const nextLeaseTtlSeconds =
			parsed.data.leaseTtlSeconds ?? current.payload.leaseTtlSeconds;
		const nextStatus = (parsed.data.status ??
			current.status) as FederationLinkStatus;

		const {contractDigest, leaseSignature} = this.signContract({
			partnerOrgId: current.payload.partnerOrgId,
			partnerEndpointUrl: current.payload.partnerEndpointUrl,
			sortedCapabilities: nextCapabilities,
			datasetSlug: current.payload.datasetSlug,
			leaseTtlSeconds: nextLeaseTtlSeconds,
		});

		const nextDegraded =
			nextStatus === 'DEGRADED'
				? true
				: nextStatus === 'ACTIVE'
					? false
					: current.payload.degraded;
		const nextFallbackMode: FederationFallbackMode =
			nextStatus === 'DEGRADED'
				? 'LOCAL_CACHED_CATALOG'
				: nextStatus === 'ACTIVE'
					? null
					: current.payload.fallbackMode;

		const nextPayload: FederationLinkPayload = {
			...current.payload,
			requestedCapabilities: nextCapabilities,
			negotiationLatencyMs: nextLatencyMs,
			slaMet: nextLatencyMs < NEGOTIATION_SLA_MS,
			leaseTtlSeconds: nextLeaseTtlSeconds,
			contractDigest,
			leaseSignature,
			degraded: nextDegraded,
			fallbackMode: nextFallbackMode,
		};

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextStatus,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F37_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				partnerOrgId: updated.payload.partnerOrgId,
				datasetSlug: updated.payload.datasetSlug,
				contractDigest: updated.payload.contractDigest,
				status: updated.status,
				version: updated.version,
				degraded: updated.payload.degraded,
				fallbackMode: updated.payload.fallbackMode,
			},
		});

		return updated;
	}

	remove(
		tenantId: string,
		actorId: string,
		id: string,
	): EntityRecord<FederationLinkPayload> {
		this.enforceRateLimit(tenantId);
		const deleted = this.adapter.softDelete(tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F37_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: deleted.id,
			data: {
				action: 'DELETED',
				partnerOrgId: deleted.payload.partnerOrgId,
				datasetSlug: deleted.payload.datasetSlug,
				version: deleted.version,
			},
		});

		return deleted;
	}
}
