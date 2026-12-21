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
import {R09Batch10Database} from '../../core/database/r09_batch10_store';
import {BrollAlphaBridgeRepositoryAdapter} from './r17_generative_b_roll_alpha_bridge_adapter';
import {
	type ActiveSource,
	type BrollAlphaBridgePayload,
	type BrollAlphaBridgeStatus,
	CreateBrollAlphaBridgeSchema,
	type MatteMode,
	R09F47_EVENT_TYPE,
	R09F47_FEATURE_ID,
	UpdateBrollAlphaBridgeSchema,
} from './r17_generative_b_roll_alpha_bridge_schema';

const AUDIT_SOURCE = '/remotion/r09/broll/alpha-bridge';
const HYDRATE_SLA_MS = 2000;

export class BrollAlphaBridgeService {
	private readonly store: R09Batch10Database;
	private readonly adapter: BrollAlphaBridgeRepositoryAdapter;
	private readonly signingSecret: string;
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(store: R09Batch10Database, signingSecret: string) {
		if (signingSecret.length < 32) {
			throw new DomainHttpError(
				500,
				'INVALID_SIGNING_SECRET',
				'Signing secret must be at least 32 characters',
			);
		}
		this.store = store;
		this.adapter = new BrollAlphaBridgeRepositoryAdapter(store);
		this.signingSecret = signingSecret;
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private enforceRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, 'f47');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMIT_EXCEEDED',
				'Rate limit exceeded for R09-F47 R17 generative B-roll alpha bridge operations',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	private signBlendManifest(input: {
		slotId: string;
		sourceClipUrl: string;
		c2paProvenanceHash: string;
		matteMode: MatteMode;
		activeSource: ActiveSource;
		hydrateLatencyMs: number;
		simulateR17Timeout: boolean;
	}): {blendDigest: string; blendManifestSignature: string} {
		const blendDigest = canonicalSha256({
			slotId: input.slotId,
			sourceClipUrl: input.sourceClipUrl,
			c2paProvenanceHash: input.c2paProvenanceHash.toLowerCase(),
			matteMode: input.matteMode,
			activeSource: input.activeSource,
			hydrateLatencyMs: input.hydrateLatencyMs,
			simulateR17Timeout: input.simulateR17Timeout,
		});
		const blendManifestSignature = hmacSha256Sign(
			stableSerialize({
				blendDigest,
				slotId: input.slotId,
				sourceClipUrl: input.sourceClipUrl,
				c2paProvenanceHash: input.c2paProvenanceHash.toLowerCase(),
				matteMode: input.matteMode,
				activeSource: input.activeSource,
			}),
			this.signingSecret,
		);
		return {blendDigest, blendManifestSignature};
	}

	private getAuthorizedActiveRecord(
		tenantId: string,
		id: string,
	): EntityRecord<BrollAlphaBridgePayload> {
		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`R17 generative B-roll alpha bridge ${id} not found`,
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
				`R17 generative B-roll alpha bridge ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	create(
		tenantId: string,
		actorId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<BrollAlphaBridgePayload>; replayed: boolean} {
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
					'Cannot replay idempotency key for a soft-deleted R17 generative B-roll alpha bridge',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateBrollAlphaBridgeSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R17 generative B-roll alpha bridge creation input',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;

		assertSsrfSafeUrl(input.sourceClipUrl);

		const breakerState = this.circuitBreaker.getState(tenantId);
		let status: BrollAlphaBridgeStatus = 'HYDRATED';
		let activeSource: ActiveSource = 'R17_DIFFUSION_LIVE';
		let degraded = false;

		if (input.simulateR17Timeout) {
			this.circuitBreaker.recordFailure(tenantId);
			activeSource = 'CACHED_FALLBACK_BROLL';
			status = 'DEGRADED';
			degraded = true;
		} else if (breakerState === 'OPEN') {
			activeSource = 'CACHED_FALLBACK_BROLL';
			status = 'DEGRADED';
			degraded = true;
		} else {
			this.circuitBreaker.recordSuccess(tenantId);
		}

		const hydrateSlaMet = input.hydrateLatencyMs < HYDRATE_SLA_MS;
		const normalizedProvenanceHash = input.c2paProvenanceHash.toLowerCase();
		const {blendDigest, blendManifestSignature} = this.signBlendManifest({
			slotId: input.slotId,
			sourceClipUrl: input.sourceClipUrl,
			c2paProvenanceHash: normalizedProvenanceHash,
			matteMode: input.matteMode,
			activeSource,
			hydrateLatencyMs: input.hydrateLatencyMs,
			simulateR17Timeout: input.simulateR17Timeout,
		});

		const id = `broll_${randomUUID()}`;
		const payload: BrollAlphaBridgePayload = {
			slotId: input.slotId,
			sourceClipUrl: input.sourceClipUrl,
			c2paProvenanceHash: normalizedProvenanceHash,
			matteMode: input.matteMode,
			activeSource,
			hydrateLatencyMs: input.hydrateLatencyMs,
			hydrateSlaMet,
			simulateR17Timeout: input.simulateR17Timeout,
			blendDigest,
			blendManifestSignature,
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
			featureId: R09F47_FEATURE_ID,
			entityId: record.id,
			actorId,
			units: 1,
			unitType: 'broll_alpha_bridges_created',
			idempotencyKey: trimmedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F47_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: record.id,
			data: {
				action: 'CREATED',
				slotId: payload.slotId,
				c2paProvenanceHash: payload.c2paProvenanceHash,
				matteMode: payload.matteMode,
				activeSource: payload.activeSource,
				hydrateLatencyMs: payload.hydrateLatencyMs,
				hydrateSlaMet: payload.hydrateSlaMet,
				simulateR17Timeout: payload.simulateR17Timeout,
				blendDigest: payload.blendDigest,
				status: record.status,
				degraded: payload.degraded,
			},
		});

		return {record, replayed: false};
	}

	list(tenantId: string, limit = 50): EntityRecord<BrollAlphaBridgePayload>[] {
		this.enforceRateLimit(tenantId);
		return this.adapter.listActive(tenantId, limit);
	}

	get(tenantId: string, id: string): EntityRecord<BrollAlphaBridgePayload> {
		this.enforceRateLimit(tenantId);
		return this.getAuthorizedActiveRecord(tenantId, id);
	}

	update(
		tenantId: string,
		actorId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<BrollAlphaBridgePayload> {
		this.enforceRateLimit(tenantId);
		const parsed = UpdateBrollAlphaBridgeSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R17 generative B-roll alpha bridge update input',
				{issues: parsed.error.issues},
			);
		}
		const current = this.getAuthorizedActiveRecord(tenantId, id);

		const nextSourceClipUrl =
			parsed.data.sourceClipUrl ?? current.payload.sourceClipUrl;
		const nextC2paProvenanceHash = (
			parsed.data.c2paProvenanceHash ?? current.payload.c2paProvenanceHash
		).toLowerCase();
		const nextMatteMode = parsed.data.matteMode ?? current.payload.matteMode;
		const nextHydrateLatencyMs =
			parsed.data.hydrateLatencyMs ?? current.payload.hydrateLatencyMs;
		const nextSimulateR17Timeout =
			parsed.data.simulateR17Timeout ?? current.payload.simulateR17Timeout;

		if (parsed.data.sourceClipUrl !== undefined) {
			assertSsrfSafeUrl(nextSourceClipUrl);
		}

		const breakerState = this.circuitBreaker.getState(tenantId);
		let nextStatus: BrollAlphaBridgeStatus;
		let nextActiveSource: ActiveSource;
		let nextDegraded: boolean;

		if (nextSimulateR17Timeout) {
			this.circuitBreaker.recordFailure(tenantId);
			nextActiveSource = 'CACHED_FALLBACK_BROLL';
			nextStatus = 'DEGRADED';
			nextDegraded = true;
		} else if (parsed.data.status === 'ARCHIVED') {
			nextStatus = 'ARCHIVED';
			nextActiveSource = current.payload.activeSource;
			nextDegraded = current.payload.degraded;
		} else if (parsed.data.status === 'DEGRADED' || breakerState === 'OPEN') {
			nextStatus = 'DEGRADED';
			nextActiveSource = 'CACHED_FALLBACK_BROLL';
			nextDegraded = true;
		} else {
			this.circuitBreaker.recordSuccess(tenantId);
			nextStatus = 'HYDRATED';
			nextActiveSource = 'R17_DIFFUSION_LIVE';
			nextDegraded = false;
		}

		const nextHydrateSlaMet = nextHydrateLatencyMs < HYDRATE_SLA_MS;
		const {blendDigest, blendManifestSignature} = this.signBlendManifest({
			slotId: current.payload.slotId,
			sourceClipUrl: nextSourceClipUrl,
			c2paProvenanceHash: nextC2paProvenanceHash,
			matteMode: nextMatteMode,
			activeSource: nextActiveSource,
			hydrateLatencyMs: nextHydrateLatencyMs,
			simulateR17Timeout: nextSimulateR17Timeout,
		});

		const nextPayload: BrollAlphaBridgePayload = {
			...current.payload,
			sourceClipUrl: nextSourceClipUrl,
			c2paProvenanceHash: nextC2paProvenanceHash,
			matteMode: nextMatteMode,
			activeSource: nextActiveSource,
			hydrateLatencyMs: nextHydrateLatencyMs,
			hydrateSlaMet: nextHydrateSlaMet,
			simulateR17Timeout: nextSimulateR17Timeout,
			blendDigest,
			blendManifestSignature,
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
			eventType: R09F47_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				slotId: updated.payload.slotId,
				c2paProvenanceHash: updated.payload.c2paProvenanceHash,
				matteMode: updated.payload.matteMode,
				activeSource: updated.payload.activeSource,
				hydrateLatencyMs: updated.payload.hydrateLatencyMs,
				hydrateSlaMet: updated.payload.hydrateSlaMet,
				simulateR17Timeout: updated.payload.simulateR17Timeout,
				blendDigest: updated.payload.blendDigest,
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
	): EntityRecord<BrollAlphaBridgePayload> {
		this.enforceRateLimit(tenantId);
		const deleted = this.adapter.softDelete(tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F47_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: deleted.id,
			data: {
				action: 'DELETED',
				slotId: deleted.payload.slotId,
				version: deleted.version,
			},
		});

		return deleted;
	}
}
