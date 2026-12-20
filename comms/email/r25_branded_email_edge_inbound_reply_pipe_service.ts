import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	hmacSha256Sign,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import {R09Batch6Database} from '../../core/database/r09_batch6_store';
import {BrandedEmailEdgeRepositoryAdapter} from './r25_branded_email_edge_inbound_reply_pipe_adapter';
import {
	CreateEmailDeliveryInputSchema,
	type EmailDeliveryPayload,
	R09F26_EVENT_TYPE,
	R09F26_FEATURE_ID,
	UpdateEmailDeliveryInputSchema,
} from './r25_branded_email_edge_inbound_reply_pipe_schema';

export type BrandedEmailEdgeContext = {
	tenantId: string;
	actorId: string;
};

export class BrandedEmailEdgeService {
	private readonly store: R09Batch6Database;
	private readonly repo: BrandedEmailEdgeRepositoryAdapter;
	private readonly signingSecret: string;
	private readonly breaker = new TenantCircuitBreaker(5, 30_000, 30_000);

	constructor(store: R09Batch6Database, signingSecret: string) {
		if (signingSecret.length < 32) {
			throw new DomainHttpError(
				500,
				'INVALID_SIGNING_SECRET',
				'Signing secret must be at least 32 characters',
			);
		}
		this.store = store;
		this.repo = new BrandedEmailEdgeRepositoryAdapter(store);
		this.signingSecret = signingSecret;
	}

	private assertRateLimit(tenantId: string): void {
		const rl = this.store.consumeRateLimit(tenantId, R09F26_FEATURE_ID);
		if (!rl.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMIT_EXCEEDED',
				`Rate limit exceeded for ${R09F26_FEATURE_ID}`,
				{retryAfterMs: rl.retryAfterMs},
			);
		}
	}

	create(
		ctx: BrandedEmailEdgeContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<EmailDeliveryPayload>; replayed: boolean} {
		const trimmedKey = idempotencyKey.trim();
		if (trimmedKey.length === 0) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key is required',
			);
		}

		this.assertRateLimit(ctx.tenantId);

		const existing = this.repo.findByIdempotencyKey(ctx.tenantId, trimmedKey);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Idempotency-Key refers to a soft-deleted email delivery',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateEmailDeliveryInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid email delivery payload',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;

		const id = `eml_${randomUUID()}`;
		const replyToken = hmacSha256Sign(
			`${ctx.tenantId}:${id}:${input.replyDomain}`,
			this.signingSecret,
		).slice(0, 24);
		const signedReplyTo = `reply+${replyToken}@${input.replyDomain}`;
		const dkimBodyHashSha256 = canonicalSha256(input.bodyText);

		let degraded = false;
		let fallbackMode: 'local_smtp_dead_letter_queue' | null = null;
		const priorCircuitState = this.breaker.getState(ctx.tenantId);

		if (priorCircuitState === 'OPEN') {
			degraded = true;
			fallbackMode = 'local_smtp_dead_letter_queue';
		} else if (input.simulateRelayOutage === true) {
			this.breaker.recordFailure(ctx.tenantId);
			degraded = true;
			fallbackMode = 'local_smtp_dead_letter_queue';
		} else {
			this.breaker.recordSuccess(ctx.tenantId);
		}

		const circuitState = this.breaker.getState(ctx.tenantId);

		const payload: EmailDeliveryPayload = {
			fromAddress: input.fromAddress,
			toAddress: input.toAddress,
			replyDomain: input.replyDomain,
			subject: input.subject,
			bodyText: input.bodyText,
			dkimSelector: input.dkimSelector,
			mtaStsMode: input.mtaStsMode,
			signedReplyTo,
			replyToken,
			dkimBodyHashSha256,
			degraded,
			fallbackMode,
			circuitState,
		};

		const record = this.repo.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey: trimmedKey,
			status: 'ENQUEUED',
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: R09F26_FEATURE_ID,
			entityId: record.id,
			actorId: ctx.actorId,
			units: 1,
			unitType: 'branded_emails',
			idempotencyKey: trimmedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F26_EVENT_TYPE,
			source: `/tenants/${ctx.tenantId}/comms/email`,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'created',
				status: record.status,
				degraded,
				fallbackMode,
				circuitState,
				dkimBodyHashSha256,
				signedReplyTo,
			},
		});

		return {record, replayed: false};
	}

	getById(
		ctx: BrandedEmailEdgeContext,
		id: string,
	): EntityRecord<EmailDeliveryPayload> {
		const raw = this.repo.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Email delivery ${id} not found`,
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
				'ENTITY_DELETED',
				`Email delivery ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	list(
		ctx: BrandedEmailEdgeContext,
		limit = 50,
	): EntityRecord<EmailDeliveryPayload>[] {
		return this.repo.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: BrandedEmailEdgeContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<EmailDeliveryPayload> {
		this.assertRateLimit(ctx.tenantId);

		const parsed = UpdateEmailDeliveryInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid email delivery update payload',
				{issues: parsed.error.issues},
			);
		}

		const current = this.getById(ctx, id);
		const nextStatus = parsed.data.status ?? current.status;

		const updated = this.repo.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextStatus,
			payload: current.payload,
		});

		this.store.appendAuditEvent({
			eventType: R09F26_EVENT_TYPE,
			source: `/tenants/${ctx.tenantId}/comms/email`,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'updated',
				previousStatus: current.status,
				status: updated.status,
				version: updated.version,
			},
		});

		return updated;
	}

	remove(
		ctx: BrandedEmailEdgeContext,
		id: string,
	): EntityRecord<EmailDeliveryPayload> {
		const deleted = this.repo.softDelete(ctx.tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F26_EVENT_TYPE,
			source: `/tenants/${ctx.tenantId}/comms/email`,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {
				action: 'deleted',
				status: deleted.status,
				version: deleted.version,
			},
		});

		return deleted;
	}
}
