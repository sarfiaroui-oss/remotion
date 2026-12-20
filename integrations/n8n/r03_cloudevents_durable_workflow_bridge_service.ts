import {randomUUID} from 'node:crypto';
import {
	assertSsrfSafeUrl,
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	hmacSha256Sign,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {OutboxEntry} from '../../core/database/r09_batch2_store';
import type {R09Batch3Database} from '../../core/database/r09_batch3_store';
import {R03WorkflowBridgeAdapter} from './r03_cloudevents_durable_workflow_bridge_adapter';
import {
	type BridgedCloudEvent,
	CreateWorkflowBridgeInputSchema,
	R09F13_EVENT_TYPE,
	UpdateWorkflowBridgeInputSchema,
	type WorkflowBridgePayload,
	type WorkflowBridgeStatus,
} from './r03_cloudevents_durable_workflow_bridge_schema';

const FEATURE_ID = 'R09-F13';
const AUDIT_SOURCE =
	'/remotion/integrations/n8n/r03-cloudevents-durable-workflow-bridge';

export type WorkflowBridgeRequestContext = {
	tenantId: string;
	actorId: string;
	correlationId?: string;
};

export class R03WorkflowBridgeService {
	private readonly store: R09Batch3Database;
	private readonly adapter: R03WorkflowBridgeAdapter;
	private readonly webhookSigningSecret: string;
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(store: R09Batch3Database, webhookSigningSecret: string) {
		if (webhookSigningSecret.length < 32) {
			throw new DomainHttpError(
				500,
				'INVALID_SIGNING_SECRET',
				'Webhook signing secret must be at least 32 characters',
			);
		}
		this.store = store;
		this.adapter = new R03WorkflowBridgeAdapter(store);
		this.webhookSigningSecret = webhookSigningSecret;
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private enforceRateLimit(tenantId: string): void {
		const rateLimit = this.store.consumeRateLimit(tenantId, FEATURE_ID);
		if (!rateLimit.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMIT_EXCEEDED',
				`Rate limit exceeded for ${FEATURE_ID}`,
				{retryAfterMs: rateLimit.retryAfterMs},
			);
		}
	}

	getCircuitState(tenantId: string): 'CLOSED' | 'OPEN' | 'HALF_OPEN' {
		return this.circuitBreaker.getState(tenantId);
	}

	create(
		ctx: WorkflowBridgeRequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<WorkflowBridgePayload>; replayed: boolean} {
		const normalizedKey = idempotencyKey.trim();
		if (normalizedKey.length === 0 || normalizedKey.length > 128) {
			throw new DomainHttpError(
				400,
				'INVALID_IDEMPOTENCY_KEY',
				'Idempotency-Key must be between 1 and 128 characters',
			);
		}

		this.enforceRateLimit(ctx.tenantId);

		const parsed = CreateWorkflowBridgeInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid workflow bridge creation input',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;

		assertSsrfSafeUrl(input.targetWebhookUrl);

		const existing = this.adapter.findByIdempotencyKey(
			ctx.tenantId,
			normalizedKey,
		);
		if (existing !== null) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Idempotency-Key refers to a soft-deleted workflow bridge entity',
				);
			}
			return {record: existing, replayed: true};
		}

		const initialCircuitState = this.circuitBreaker.getState(ctx.tenantId);
		let degraded = false;
		let fallbackMode: 'durable_outbox_deferred' | null = null;

		if (input.simulateBridgeOutage === true) {
			this.circuitBreaker.recordFailure(ctx.tenantId);
			degraded = true;
			fallbackMode = 'durable_outbox_deferred';
		} else if (initialCircuitState === 'OPEN') {
			degraded = true;
			fallbackMode = 'durable_outbox_deferred';
		} else {
			this.circuitBreaker.recordSuccess(ctx.tenantId);
		}

		const circuitState = this.circuitBreaker.getState(ctx.tenantId);
		const status: WorkflowBridgeStatus = degraded ? 'DEGRADED' : 'ENQUEUED';
		const entityId = `wfb_${randomUUID()}`;

		const executeCreateTx = this.store.db.transaction(() => {
			const txExisting = this.adapter.findByIdempotencyKey(
				ctx.tenantId,
				normalizedKey,
			);
			if (txExisting !== null) {
				if (txExisting.deletedAt !== null) {
					throw new DomainHttpError(
						410,
						'ENTITY_DELETED',
						'Idempotency-Key refers to a soft-deleted workflow bridge entity',
					);
				}
				return {record: txExisting, replayed: true};
			}

			const bridgedEvents: BridgedCloudEvent[] = [];
			for (const item of input.events) {
				const cloudEventId = `ce_${randomUUID()}`;
				const eventTime = new Date().toISOString();
				const unsignedEnvelope = {
					specversion: '1.0' as const,
					id: cloudEventId,
					eventKey: item.eventKey,
					type: item.type,
					source: item.source,
					subject: item.subject,
					time: eventTime,
					datacontenttype: 'application/json' as const,
					tenantid: ctx.tenantId,
					actorid: ctx.actorId,
					data: item.data,
				};
				const serializedEnvelope = JSON.stringify(unsignedEnvelope);
				const payloadChecksum = canonicalSha256(unsignedEnvelope);
				const signatureHex = hmacSha256Sign(
					serializedEnvelope,
					this.webhookSigningSecret,
				);

				const outboxEntry = this.store.enqueueOutbox({
					tenantId: ctx.tenantId,
					entityId,
					eventType: item.type,
					payload: {
						targetWebhookUrl: input.targetWebhookUrl,
						cloudEvent: unsignedEnvelope,
						signatureHex,
						payloadChecksum,
						degraded,
					},
				});

				bridgedEvents.push({
					...unsignedEnvelope,
					outboxId: outboxEntry.outboxId,
					signatureHex,
					payloadChecksum,
				});
			}

			const payload: WorkflowBridgePayload = {
				bridgeName: input.bridgeName,
				targetWebhookUrl: input.targetWebhookUrl,
				bridgedEvents,
				eventCount: bridgedEvents.length,
				outboxIds: bridgedEvents.map((evt) => evt.outboxId),
				degraded,
				fallbackMode,
				circuitState,
				lastUpdatedBy: ctx.actorId,
				digestSha256: canonicalSha256({
					bridgeName: input.bridgeName,
					targetWebhookUrl: input.targetWebhookUrl,
					eventChecksums: bridgedEvents.map((evt) => evt.payloadChecksum),
				}),
			};

			const record = this.adapter.insert({
				id: entityId,
				tenantId: ctx.tenantId,
				idempotencyKey: normalizedKey,
				status,
				payload,
			});

			this.store.recordUsage({
				tenantId: ctx.tenantId,
				featureId: FEATURE_ID,
				entityId,
				actorId: ctx.actorId,
				units: input.events.length,
				unitType: 'cloudevents_enqueued',
				idempotencyKey: normalizedKey,
			});

			this.store.appendAuditEvent({
				eventType: R09F13_EVENT_TYPE,
				source: AUDIT_SOURCE,
				tenantId: ctx.tenantId,
				actorId: ctx.actorId,
				entityId,
				data: {
					action: 'CREATE',
					bridgeName: input.bridgeName,
					targetWebhookUrl: input.targetWebhookUrl,
					eventCount: bridgedEvents.length,
					status,
					degraded,
					fallbackMode,
					circuitState,
				},
			});

			return {record, replayed: false};
		});

		return executeCreateTx();
	}

	getById(
		ctx: WorkflowBridgeRequestContext,
		id: string,
	): EntityRecord<WorkflowBridgePayload> {
		const raw = this.adapter.getRawById(id);
		if (raw === null) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Workflow bridge ${id} not found`,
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
				`Workflow bridge ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	list(
		ctx: WorkflowBridgeRequestContext,
		limit = 50,
	): EntityRecord<WorkflowBridgePayload>[] {
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: WorkflowBridgeRequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<WorkflowBridgePayload> {
		this.enforceRateLimit(ctx.tenantId);

		const parsed = UpdateWorkflowBridgeInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid workflow bridge update input',
				{issues: parsed.error.issues},
			);
		}

		const current = this.getById(ctx, id);
		const nextStatus: WorkflowBridgeStatus =
			parsed.data.status ?? (current.status as WorkflowBridgeStatus);
		const nextDegraded = nextStatus === 'DEGRADED';

		const nextPayload: WorkflowBridgePayload = {
			...current.payload,
			degraded: nextDegraded,
			fallbackMode: nextDegraded ? 'durable_outbox_deferred' : null,
			circuitState: this.circuitBreaker.getState(ctx.tenantId),
			lastUpdatedBy: ctx.actorId,
		};

		const executeUpdateTx = this.store.db.transaction(() => {
			const updated = this.adapter.updateWithOptimisticLock({
				id,
				tenantId: ctx.tenantId,
				expectedVersion: parsed.data.expectedVersion,
				status: nextStatus,
				payload: nextPayload,
			});

			this.store.appendAuditEvent({
				eventType: R09F13_EVENT_TYPE,
				source: AUDIT_SOURCE,
				tenantId: ctx.tenantId,
				actorId: ctx.actorId,
				entityId: id,
				data: {
					action: 'UPDATE',
					previousStatus: current.status,
					status: nextStatus,
					version: updated.version,
					degraded: nextDegraded,
					fallbackMode: nextPayload.fallbackMode,
				},
			});

			return updated;
		});

		return executeUpdateTx();
	}

	remove(
		ctx: WorkflowBridgeRequestContext,
		id: string,
	): EntityRecord<WorkflowBridgePayload> {
		this.enforceRateLimit(ctx.tenantId);

		const executeRemoveTx = this.store.db.transaction(() => {
			const deleted = this.adapter.softDelete(ctx.tenantId, id);

			this.store.appendAuditEvent({
				eventType: R09F13_EVENT_TYPE,
				source: AUDIT_SOURCE,
				tenantId: ctx.tenantId,
				actorId: ctx.actorId,
				entityId: id,
				data: {
					action: 'DELETE',
					status: deleted.status,
					version: deleted.version,
					deletedAt: deleted.deletedAt,
				},
			});

			return deleted;
		});

		return executeRemoveTx();
	}

	replayPending(ctx: WorkflowBridgeRequestContext, limit = 50): OutboxEntry[] {
		this.enforceRateLimit(ctx.tenantId);

		const executeReplayTx = this.store.db.transaction(() => {
			const replayed = this.store.replayPendingOutbox(ctx.tenantId, limit);
			if (replayed.length > 0) {
				this.store.appendAuditEvent({
					eventType: R09F13_EVENT_TYPE,
					source: AUDIT_SOURCE,
					tenantId: ctx.tenantId,
					actorId: ctx.actorId,
					entityId: `replay_${ctx.tenantId}`,
					data: {
						action: 'REPLAY_OUTBOX',
						replayedCount: replayed.length,
						outboxIds: replayed.map((entry) => entry.outboxId),
					},
				});
			}
			return replayed;
		});

		return executeReplayTx();
	}
}
