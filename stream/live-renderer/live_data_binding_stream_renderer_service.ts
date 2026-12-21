import {randomUUID, timingSafeEqual} from 'node:crypto';
import {
	assertSsrfSafeUrl,
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	hmacSha256Sign,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import {R09Batch10Database} from '../../core/database/r09_batch10_store';
import {LiveStreamRendererRepositoryAdapter} from './live_data_binding_stream_renderer_adapter';
import {
	CreateLiveStreamRendererSchema,
	type LiveStreamRendererPayload,
	type LiveStreamRendererStatus,
	type OutputProtocol,
	R09F49_EVENT_TYPE,
	R09F49_FEATURE_ID,
	type StreamMode,
	UpdateLiveStreamRendererSchema,
} from './live_data_binding_stream_renderer_schema';

const AUDIT_SOURCE = '/remotion/r09/stream/live-renderer';
const GLASS_TO_GLASS_SLA_MS = 1500;

export class LiveStreamRendererService {
	private readonly store: R09Batch10Database;
	private readonly adapter: LiveStreamRendererRepositoryAdapter;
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
		this.adapter = new LiveStreamRendererRepositoryAdapter(store);
		this.signingSecret = signingSecret;
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private enforceRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, 'f49');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMIT_EXCEEDED',
				'Rate limit exceeded for R09-F49 live stream renderer operations',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	private verifyFeedSignature(
		feedPayloadCanonical: string,
		feedSignatureHex: string,
	): void {
		const expectedSig = hmacSha256Sign(
			feedPayloadCanonical,
			this.signingSecret,
		);
		const expectedBuf = Buffer.from(expectedSig, 'hex');
		const providedBuf = Buffer.from(feedSignatureHex, 'hex');
		if (
			expectedBuf.length !== providedBuf.length ||
			!timingSafeEqual(expectedBuf, providedBuf)
		) {
			throw new DomainHttpError(
				403,
				'INVALID_FEED_SIGNATURE',
				'Signed data-source feed HMAC verification failed',
			);
		}
	}

	private computeStreamDigest(input: {
		channelName: string;
		feedSourceUrl: string;
		feedPayloadCanonical: string;
		outputProtocol: OutputProtocol;
		glassToGlassMs: number;
		streamMode: StreamMode;
		simulateFeedDrop: boolean;
	}): string {
		return canonicalSha256({
			channelName: input.channelName,
			feedSourceUrl: input.feedSourceUrl,
			feedPayloadCanonical: input.feedPayloadCanonical,
			outputProtocol: input.outputProtocol,
			glassToGlassMs: input.glassToGlassMs,
			streamMode: input.streamMode,
			simulateFeedDrop: input.simulateFeedDrop,
		});
	}

	private getAuthorizedActiveRecord(
		tenantId: string,
		id: string,
	): EntityRecord<LiveStreamRendererPayload> {
		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Live stream renderer ${id} not found`,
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
				`Live stream renderer ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	create(
		tenantId: string,
		actorId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<LiveStreamRendererPayload>; replayed: boolean} {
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
					'Cannot replay idempotency key for a soft-deleted live stream renderer',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateLiveStreamRendererSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid live stream renderer creation input',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;

		assertSsrfSafeUrl(input.feedSourceUrl);
		this.verifyFeedSignature(
			input.feedPayloadCanonical,
			input.feedSignatureHex,
		);

		const breakerState = this.circuitBreaker.getState(tenantId);
		let status: LiveStreamRendererStatus = 'LIVE';
		let streamMode: StreamMode = 'LIVE_STREAMING';
		let degraded = false;

		if (input.simulateFeedDrop) {
			this.circuitBreaker.recordFailure(tenantId);
			status = 'DEGRADED';
			streamMode = 'LAST_KNOWN_STATE_HOLD';
			degraded = true;
		} else if (breakerState === 'OPEN') {
			status = 'DEGRADED';
			streamMode = 'LAST_KNOWN_STATE_HOLD';
			degraded = true;
		} else {
			this.circuitBreaker.recordSuccess(tenantId);
		}

		const latencySlaMet = input.glassToGlassMs < GLASS_TO_GLASS_SLA_MS;
		const streamDigest = this.computeStreamDigest({
			channelName: input.channelName,
			feedSourceUrl: input.feedSourceUrl,
			feedPayloadCanonical: input.feedPayloadCanonical,
			outputProtocol: input.outputProtocol,
			glassToGlassMs: input.glassToGlassMs,
			streamMode,
			simulateFeedDrop: input.simulateFeedDrop,
		});

		const id = `stream_${randomUUID()}`;
		const payload: LiveStreamRendererPayload = {
			channelName: input.channelName,
			feedSourceUrl: input.feedSourceUrl,
			feedPayloadCanonical: input.feedPayloadCanonical,
			feedSignatureHex: input.feedSignatureHex.toLowerCase(),
			outputProtocol: input.outputProtocol,
			glassToGlassMs: input.glassToGlassMs,
			latencySlaMet,
			simulateFeedDrop: input.simulateFeedDrop,
			streamMode,
			streamDigest,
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
			featureId: R09F49_FEATURE_ID,
			entityId: record.id,
			actorId,
			units: 1,
			unitType: 'live_stream_renderers_created',
			idempotencyKey: trimmedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F49_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: record.id,
			data: {
				action: 'CREATED',
				channelName: payload.channelName,
				outputProtocol: payload.outputProtocol,
				glassToGlassMs: payload.glassToGlassMs,
				latencySlaMet: payload.latencySlaMet,
				simulateFeedDrop: payload.simulateFeedDrop,
				streamMode: payload.streamMode,
				streamDigest: payload.streamDigest,
				status: record.status,
				degraded: payload.degraded,
			},
		});

		return {record, replayed: false};
	}

	list(
		tenantId: string,
		limit = 50,
	): EntityRecord<LiveStreamRendererPayload>[] {
		this.enforceRateLimit(tenantId);
		return this.adapter.listActive(tenantId, limit);
	}

	get(tenantId: string, id: string): EntityRecord<LiveStreamRendererPayload> {
		this.enforceRateLimit(tenantId);
		return this.getAuthorizedActiveRecord(tenantId, id);
	}

	update(
		tenantId: string,
		actorId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<LiveStreamRendererPayload> {
		this.enforceRateLimit(tenantId);
		const parsed = UpdateLiveStreamRendererSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid live stream renderer update input',
				{issues: parsed.error.issues},
			);
		}
		const current = this.getAuthorizedActiveRecord(tenantId, id);

		const nextFeedPayloadCanonical =
			parsed.data.feedPayloadCanonical ?? current.payload.feedPayloadCanonical;
		const nextFeedSignatureHex = (
			parsed.data.feedSignatureHex ?? current.payload.feedSignatureHex
		).toLowerCase();
		const nextGlassToGlassMs =
			parsed.data.glassToGlassMs ?? current.payload.glassToGlassMs;
		const nextSimulateFeedDrop =
			parsed.data.simulateFeedDrop ?? current.payload.simulateFeedDrop;

		if (
			parsed.data.feedPayloadCanonical !== undefined ||
			parsed.data.feedSignatureHex !== undefined
		) {
			this.verifyFeedSignature(nextFeedPayloadCanonical, nextFeedSignatureHex);
		}

		const breakerState = this.circuitBreaker.getState(tenantId);
		let nextStatus: LiveStreamRendererStatus;
		let nextStreamMode: StreamMode;
		let nextDegraded: boolean;

		if (nextSimulateFeedDrop) {
			this.circuitBreaker.recordFailure(tenantId);
			nextStatus = 'DEGRADED';
			nextStreamMode = 'LAST_KNOWN_STATE_HOLD';
			nextDegraded = true;
		} else if (parsed.data.status === 'STOPPED') {
			nextStatus = 'STOPPED';
			nextStreamMode = 'LAST_KNOWN_STATE_HOLD';
			nextDegraded = current.payload.degraded;
		} else if (parsed.data.status === 'DEGRADED' || breakerState === 'OPEN') {
			nextStatus = 'DEGRADED';
			nextStreamMode = 'LAST_KNOWN_STATE_HOLD';
			nextDegraded = true;
		} else {
			this.circuitBreaker.recordSuccess(tenantId);
			nextStatus = 'LIVE';
			nextStreamMode = 'LIVE_STREAMING';
			nextDegraded = false;
		}

		const nextLatencySlaMet = nextGlassToGlassMs < GLASS_TO_GLASS_SLA_MS;
		const nextStreamDigest = this.computeStreamDigest({
			channelName: current.payload.channelName,
			feedSourceUrl: current.payload.feedSourceUrl,
			feedPayloadCanonical: nextFeedPayloadCanonical,
			outputProtocol: current.payload.outputProtocol,
			glassToGlassMs: nextGlassToGlassMs,
			streamMode: nextStreamMode,
			simulateFeedDrop: nextSimulateFeedDrop,
		});

		const nextPayload: LiveStreamRendererPayload = {
			...current.payload,
			feedPayloadCanonical: nextFeedPayloadCanonical,
			feedSignatureHex: nextFeedSignatureHex,
			glassToGlassMs: nextGlassToGlassMs,
			latencySlaMet: nextLatencySlaMet,
			simulateFeedDrop: nextSimulateFeedDrop,
			streamMode: nextStreamMode,
			streamDigest: nextStreamDigest,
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
			eventType: R09F49_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				channelName: updated.payload.channelName,
				outputProtocol: updated.payload.outputProtocol,
				glassToGlassMs: updated.payload.glassToGlassMs,
				latencySlaMet: updated.payload.latencySlaMet,
				simulateFeedDrop: updated.payload.simulateFeedDrop,
				streamMode: updated.payload.streamMode,
				streamDigest: updated.payload.streamDigest,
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
	): EntityRecord<LiveStreamRendererPayload> {
		this.enforceRateLimit(tenantId);
		const deleted = this.adapter.softDelete(tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F49_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: deleted.id,
			data: {
				action: 'DELETED',
				channelName: deleted.payload.channelName,
				outputProtocol: deleted.payload.outputProtocol,
				version: deleted.version,
			},
		});

		return deleted;
	}
}
