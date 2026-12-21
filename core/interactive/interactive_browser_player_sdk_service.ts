import {randomUUID} from 'node:crypto';
import {
	assertSsrfSafeUrl,
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	hmacSha256Sign,
	TenantCircuitBreaker,
} from '../database/r09_batch1_store';
import type {R09Batch2Database} from '../database/r09_batch2_store';
import {InteractiveBrowserPlayerSdkAdapter} from './interactive_browser_player_sdk_adapter';
import {
	CreatePlayerSdkConfigInputSchema,
	type PlayerSdkPayload,
	type PlayerSdkRequestContext,
	type PlayerTrigger,
	R09F07_EVENT_TYPE,
	type ScheduledTriggerPlan,
	UpdatePlayerSdkConfigInputSchema,
} from './interactive_browser_player_sdk_schema';

const FEATURE_ID = 'R09-F07';
const AUDIT_SOURCE = '/remotion/core/interactive-browser-player-sdk';
const MAX_BACKOFF_MS = 60_000;

export class InteractiveBrowserPlayerSdkService {
	private readonly store: R09Batch2Database;
	private readonly adapter: InteractiveBrowserPlayerSdkAdapter;
	private readonly webhookSigningSecret: string;
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(store: R09Batch2Database, webhookSigningSecret: string) {
		if (
			typeof webhookSigningSecret !== 'string' ||
			webhookSigningSecret.trim().length < 32
		) {
			throw new DomainHttpError(
				500,
				'INVALID_SIGNING_SECRET',
				'Webhook signing secret must be at least 32 characters',
			);
		}
		this.store = store;
		this.adapter = new InteractiveBrowserPlayerSdkAdapter(store);
		this.webhookSigningSecret = webhookSigningSecret;
		this.circuitBreaker = new TenantCircuitBreaker();
	}

	private enforceRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, FEATURE_ID);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMIT_EXCEEDED',
				`Rate limit exceeded for ${FEATURE_ID}`,
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	private validateTriggers(
		triggers: readonly PlayerTrigger[],
		durationInFrames: number,
	): Map<string, string | null> {
		const seenIds = new Set<string>();
		const hostByTriggerId = new Map<string, string | null>();

		for (const trigger of triggers) {
			if (seenIds.has(trigger.triggerId)) {
				throw new DomainHttpError(
					400,
					'DUPLICATE_TRIGGER_ID',
					`Duplicate triggerId: ${trigger.triggerId}`,
					{triggerId: trigger.triggerId},
				);
			}
			seenIds.add(trigger.triggerId);

			if (trigger.frame >= durationInFrames) {
				throw new DomainHttpError(
					400,
					'TRIGGER_OUT_OF_RANGE',
					`Trigger ${trigger.triggerId} frame ${trigger.frame} must be less than durationInFrames (${durationInFrames})`,
					{
						triggerId: trigger.triggerId,
						frame: trigger.frame,
						durationInFrames,
					},
				);
			}

			if (trigger.targetWebhookUrl !== null) {
				const parsedUrl = assertSsrfSafeUrl(trigger.targetWebhookUrl);
				hostByTriggerId.set(trigger.triggerId, parsedUrl.host.toLowerCase());
			} else {
				hostByTriggerId.set(trigger.triggerId, null);
			}
		}

		return hostByTriggerId;
	}

	private computeDeterministicBackoffSchedule(
		tenantId: string,
		compositionId: string,
		trigger: PlayerTrigger,
	): number[] {
		const schedule: number[] = [];
		for (let attempt = 0; attempt < trigger.maxRetries; attempt += 1) {
			const exponentialMs = Math.min(
				MAX_BACKOFF_MS,
				trigger.baseBackoffMs * 2 ** attempt,
			);
			const seedHex = canonicalSha256({
				tenantId,
				compositionId,
				triggerId: trigger.triggerId,
				frame: trigger.frame,
				eventName: trigger.eventName,
				attempt,
			});
			const jitterUnit = Number.parseInt(seedHex.slice(0, 8), 16) / 0xffffffff;
			const jitterMultiplier = 0.75 + jitterUnit * 0.5;
			schedule.push(Math.max(1, Math.round(exponentialMs * jitterMultiplier)));
		}
		return schedule;
	}

	private buildTriggerPlans(input: {
		tenantId: string;
		entityId: string;
		compositionId: string;
		triggers: readonly PlayerTrigger[];
		hostByTriggerId: Map<string, string | null>;
		simulateDownstreamFailure: boolean;
	}): ScheduledTriggerPlan[] {
		const plans: ScheduledTriggerPlan[] = [];

		for (const trigger of input.triggers) {
			const targetHost = input.hostByTriggerId.get(trigger.triggerId) ?? null;
			const backoffScheduleMs = this.computeDeterministicBackoffSchedule(
				input.tenantId,
				input.compositionId,
				trigger,
			);

			const cloudEventId = `ce_${canonicalSha256({
				tenantId: input.tenantId,
				entityId: input.entityId,
				compositionId: input.compositionId,
				triggerId: trigger.triggerId,
				frame: trigger.frame,
				eventName: trigger.eventName,
			}).slice(0, 24)}`;

			const cloudEventEnvelope = {
				specversion: '1.0',
				id: cloudEventId,
				type: R09F07_EVENT_TYPE,
				source: `${AUDIT_SOURCE}/${input.tenantId}/${input.entityId}`,
				subject: trigger.triggerId,
				datacontenttype: 'application/json',
				data: {
					compositionId: input.compositionId,
					triggerId: trigger.triggerId,
					frame: trigger.frame,
					eventName: trigger.eventName,
					targetWebhookUrl: trigger.targetWebhookUrl,
					backoffScheduleMs,
				},
			};

			const deliverySignature = hmacSha256Sign(
				JSON.stringify(cloudEventEnvelope),
				this.webhookSigningSecret,
			);

			let circuitState: 'CLOSED' | 'OPEN' | 'HALF_OPEN' = 'CLOSED';
			let degraded = false;
			let fallbackMode: 'none' | 'durable_queue_buffered' = 'none';
			let outboxId: string | null = null;

			const circuitTarget = targetHost ?? 'local-player-dispatch';
			const circuitKey = `${input.tenantId}:${circuitTarget}`;

			if (targetHost !== null || input.simulateDownstreamFailure) {
				const priorState = this.circuitBreaker.getState(circuitKey);

				if (input.simulateDownstreamFailure) {
					this.circuitBreaker.recordFailure(circuitKey);
					circuitState = this.circuitBreaker.getState(circuitKey);
					degraded = true;
					fallbackMode = 'durable_queue_buffered';
					const outboxEntry = this.store.enqueueOutbox({
						tenantId: input.tenantId,
						entityId: input.entityId,
						eventType: R09F07_EVENT_TYPE,
						payload: {
							cloudEvent: cloudEventEnvelope,
							deliverySignature,
							targetHost,
							reason: 'downstream_failure_buffered',
						},
					});
					outboxId = outboxEntry.outboxId;
				} else if (priorState === 'OPEN') {
					circuitState = 'OPEN';
					degraded = true;
					fallbackMode = 'durable_queue_buffered';
					const outboxEntry = this.store.enqueueOutbox({
						tenantId: input.tenantId,
						entityId: input.entityId,
						eventType: R09F07_EVENT_TYPE,
						payload: {
							cloudEvent: cloudEventEnvelope,
							deliverySignature,
							targetHost,
							reason: 'circuit_open_buffered',
						},
					});
					outboxId = outboxEntry.outboxId;
				} else {
					this.circuitBreaker.recordSuccess(circuitKey);
					circuitState = 'CLOSED';
				}
			}

			plans.push({
				triggerId: trigger.triggerId,
				frame: trigger.frame,
				eventName: trigger.eventName,
				targetWebhookUrl: trigger.targetWebhookUrl,
				targetHost,
				maxRetries: trigger.maxRetries,
				baseBackoffMs: trigger.baseBackoffMs,
				backoffScheduleMs,
				cloudEventId,
				cloudEventType: R09F07_EVENT_TYPE,
				deliverySignature,
				circuitState,
				degraded,
				fallbackMode,
				outboxId,
			});
		}

		return plans;
	}

	getCircuitBreakerState(
		tenantId: string,
		targetHost: string,
	): 'CLOSED' | 'OPEN' | 'HALF_OPEN' {
		return this.circuitBreaker.getState(
			`${tenantId}:${targetHost.toLowerCase()}`,
		);
	}

	create(
		ctx: PlayerSdkRequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<PlayerSdkPayload>; replayed: boolean} {
		const normalizedKey = idempotencyKey.trim();
		if (normalizedKey.length === 0 || normalizedKey.length > 128) {
			throw new DomainHttpError(
				400,
				'INVALID_IDEMPOTENCY_KEY',
				'Idempotency-Key must be between 1 and 128 characters',
			);
		}

		this.enforceRateLimit(ctx.tenantId);

		const existing = this.adapter.findByIdempotencyKey(
			ctx.tenantId,
			normalizedKey,
		);
		if (existing !== null) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay Idempotency-Key for a soft-deleted player SDK config',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreatePlayerSdkConfigInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues
					.map((issue) => `${issue.path.join('.')}: ${issue.message}`)
					.join('; '),
				{issues: parsed.error.issues},
			);
		}

		const input = parsed.data;
		const hostByTriggerId = this.validateTriggers(
			input.triggers,
			input.durationInFrames,
		);

		const entityId = `psdk_${randomUUID()}`;
		const triggerPlans = this.buildTriggerPlans({
			tenantId: ctx.tenantId,
			entityId,
			compositionId: input.compositionId,
			triggers: input.triggers,
			hostByTriggerId,
			simulateDownstreamFailure: input.simulateDownstreamFailure === true,
		});

		const degraded = triggerPlans.some((plan) => plan.degraded);
		const fallbackMode: 'none' | 'durable_queue_buffered' = degraded
			? 'durable_queue_buffered'
			: 'none';
		const status = degraded ? 'DEGRADED' : 'READY';

		const sdkChecksum = canonicalSha256({
			compositionId: input.compositionId,
			durationInFrames: input.durationInFrames,
			fps: input.fps,
			controlsEnabled: input.controlsEnabled,
			loop: input.loop,
			triggerPlans,
		});

		const payload: PlayerSdkPayload = {
			compositionId: input.compositionId,
			durationInFrames: input.durationInFrames,
			fps: input.fps,
			controlsEnabled: input.controlsEnabled,
			loop: input.loop,
			triggers: input.triggers,
			triggerPlans,
			degraded,
			fallbackMode,
			sdkChecksum,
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
			entityId: record.id,
			actorId: ctx.actorId,
			units: input.triggers.length,
			unitType: 'player_triggers',
			idempotencyKey: normalizedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F07_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'created',
				compositionId: payload.compositionId,
				triggerCount: payload.triggers.length,
				degraded: payload.degraded,
				fallbackMode: payload.fallbackMode,
				status: record.status,
				version: record.version,
			},
		});

		return {record, replayed: false};
	}

	getById(
		ctx: PlayerSdkRequestContext,
		id: string,
	): EntityRecord<PlayerSdkPayload> {
		const raw = this.adapter.getRawById(id);
		if (raw === null) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Player SDK config ${id} not found`,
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
				`Player SDK config ${id} has been deleted`,
			);
		}
		return raw;
	}

	list(
		ctx: PlayerSdkRequestContext,
		limit = 50,
	): EntityRecord<PlayerSdkPayload>[] {
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: PlayerSdkRequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<PlayerSdkPayload> {
		this.enforceRateLimit(ctx.tenantId);

		const parsed = UpdatePlayerSdkConfigInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues
					.map((issue) => `${issue.path.join('.')}: ${issue.message}`)
					.join('; '),
				{issues: parsed.error.issues},
			);
		}

		const existing = this.adapter.getRawById(id);
		if (existing === null) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Player SDK config ${id} not found`,
			);
		}
		if (existing.tenantId !== ctx.tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant mutation is forbidden',
			);
		}
		if (existing.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				'Soft-deleted player SDK configs cannot be modified',
			);
		}

		const input = parsed.data;
		const nextControlsEnabled =
			input.controlsEnabled ?? existing.payload.controlsEnabled;
		const nextLoop = input.loop ?? existing.payload.loop;

		let nextTriggers = existing.payload.triggers;
		let nextTriggerPlans = existing.payload.triggerPlans;

		if (input.triggers !== undefined) {
			const hostByTriggerId = this.validateTriggers(
				input.triggers,
				existing.payload.durationInFrames,
			);
			nextTriggers = input.triggers;
			nextTriggerPlans = this.buildTriggerPlans({
				tenantId: ctx.tenantId,
				entityId: existing.id,
				compositionId: existing.payload.compositionId,
				triggers: input.triggers,
				hostByTriggerId,
				simulateDownstreamFailure: false,
			});
		}

		const degraded = nextTriggerPlans.some((plan) => plan.degraded);
		const fallbackMode: 'none' | 'durable_queue_buffered' = degraded
			? 'durable_queue_buffered'
			: 'none';
		const nextStatus =
			input.status ??
			(degraded
				? 'DEGRADED'
				: existing.status === 'DEGRADED'
					? 'READY'
					: existing.status);

		const sdkChecksum = canonicalSha256({
			compositionId: existing.payload.compositionId,
			durationInFrames: existing.payload.durationInFrames,
			fps: existing.payload.fps,
			controlsEnabled: nextControlsEnabled,
			loop: nextLoop,
			triggerPlans: nextTriggerPlans,
		});

		const nextPayload: PlayerSdkPayload = {
			compositionId: existing.payload.compositionId,
			durationInFrames: existing.payload.durationInFrames,
			fps: existing.payload.fps,
			controlsEnabled: nextControlsEnabled,
			loop: nextLoop,
			triggers: nextTriggers,
			triggerPlans: nextTriggerPlans,
			degraded,
			fallbackMode,
			sdkChecksum,
		};

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: input.expectedVersion,
			status: nextStatus,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F07_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'updated',
				compositionId: nextPayload.compositionId,
				triggerCount: nextPayload.triggers.length,
				degraded: nextPayload.degraded,
				fallbackMode: nextPayload.fallbackMode,
				status: updated.status,
				version: updated.version,
			},
		});

		return updated;
	}

	remove(
		ctx: PlayerSdkRequestContext,
		id: string,
	): EntityRecord<PlayerSdkPayload> {
		this.enforceRateLimit(ctx.tenantId);

		const deleted = this.adapter.softDelete(ctx.tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F07_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {
				action: 'deleted',
				compositionId: deleted.payload.compositionId,
				status: deleted.status,
				deletedAt: deleted.deletedAt,
				version: deleted.version,
			},
		});

		return deleted;
	}
}
