import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	hmacSha256Sign,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import {R09Batch7Database} from '../../core/database/r09_batch7_store';
import {SandboxedPluginHookRepositoryAdapter} from './sandboxed_plugin_marketplace_hook_runtime_adapter';
import {
	CreatePluginHookInputSchema,
	FORBIDDEN_PLUGIN_CAPABILITIES,
	type PluginHookPayload,
	type PluginHookRequestContext,
	R09F32_EVENT_TYPE,
	R09F32_FEATURE_ID,
	UpdatePluginHookInputSchema,
} from './sandboxed_plugin_marketplace_hook_runtime_schema';

const AUDIT_SOURCE = '/remotion/r09/plugins/runtime';
const COLD_START_SLA_MS = 20;
const FORBIDDEN_CAPABILITY_SET = new Set<string>(FORBIDDEN_PLUGIN_CAPABILITIES);

export class SandboxedPluginRuntimeService {
	private readonly store: R09Batch7Database;
	private readonly adapter: SandboxedPluginHookRepositoryAdapter;
	private readonly signingSecret: string;
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(store: R09Batch7Database, signingSecret: string) {
		if (signingSecret.length < 32) {
			throw new DomainHttpError(
				500,
				'INVALID_SIGNING_SECRET',
				'Signing secret must be at least 32 characters',
			);
		}
		this.store = store;
		this.adapter = new SandboxedPluginHookRepositoryAdapter(store);
		this.signingSecret = signingSecret;
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private enforceRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, R09F32_FEATURE_ID);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMIT_EXCEEDED',
				'Rate limit exceeded for R09-F32 plugin hook operations',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	private getAuthorizedActiveRecord(
		ctx: PluginHookRequestContext,
		id: string,
	): EntityRecord<PluginHookPayload> {
		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Plugin hook ${id} not found`,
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
				`Plugin hook ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	create(
		ctx: PluginHookRequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<PluginHookPayload>; replayed: boolean} {
		const trimmedKey = idempotencyKey.trim();
		if (trimmedKey.length === 0) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key must be a non-empty string',
			);
		}

		this.enforceRateLimit(ctx.tenantId);

		const existing = this.adapter.findByIdempotencyKey(
			ctx.tenantId,
			trimmedKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted plugin hook',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreatePluginHookInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid plugin hook registration input',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;

		const deniedCapability = input.capabilities.find((cap) =>
			FORBIDDEN_CAPABILITY_SET.has(cap),
		);
		if (deniedCapability) {
			throw new DomainHttpError(
				403,
				'CAPABILITY_DENIED',
				`Forbidden plugin capability requested: ${deniedCapability}`,
				{capability: deniedCapability},
			);
		}

		const sortedCapabilities = [...input.capabilities].sort();
		const manifestDigestSha256 = canonicalSha256({
			pluginId: input.pluginId,
			version: input.version,
			hookEvent: input.hookEvent,
			capabilities: sortedCapabilities,
		});
		const hookSignatureHmacSha256 = hmacSha256Sign(
			manifestDigestSha256,
			this.signingSecret,
		);
		const coldStartSlaMet = input.estimatedColdStartMs < COLD_START_SLA_MS;

		const breakerState = this.circuitBreaker.getState(ctx.tenantId);
		let degraded = false;
		let fallbackMode: 'plugin_bypass_noop' | null = null;
		if (input.simulateSandboxFailure === true) {
			this.circuitBreaker.recordFailure(ctx.tenantId);
			degraded = true;
			fallbackMode = 'plugin_bypass_noop';
		} else if (breakerState === 'OPEN') {
			degraded = true;
			fallbackMode = 'plugin_bypass_noop';
		} else {
			this.circuitBreaker.recordSuccess(ctx.tenantId);
		}

		const id = `plg_${randomUUID()}`;
		const payload: PluginHookPayload = {
			pluginId: input.pluginId,
			version: input.version,
			hookEvent: input.hookEvent,
			capabilities: sortedCapabilities,
			maxMemoryMb: input.maxMemoryMb,
			estimatedColdStartMs: input.estimatedColdStartMs,
			coldStartSlaMet,
			manifestDigestSha256,
			hookSignatureHmacSha256,
			degraded,
			fallbackMode,
		};

		const record = this.adapter.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey: trimmedKey,
			status: 'INSTALLED',
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: R09F32_FEATURE_ID,
			entityId: record.id,
			actorId: ctx.actorId,
			units: 1,
			unitType: 'plugin_hooks_installed',
			idempotencyKey: trimmedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F32_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'CREATED',
				pluginId: payload.pluginId,
				version: payload.version,
				hookEvent: payload.hookEvent,
				manifestDigestSha256: payload.manifestDigestSha256,
				coldStartSlaMet: payload.coldStartSlaMet,
				degraded: payload.degraded,
				fallbackMode: payload.fallbackMode,
			},
		});

		return {record, replayed: false};
	}

	getById(
		ctx: PluginHookRequestContext,
		id: string,
	): EntityRecord<PluginHookPayload> {
		this.enforceRateLimit(ctx.tenantId);
		return this.getAuthorizedActiveRecord(ctx, id);
	}

	list(
		ctx: PluginHookRequestContext,
		limit = 50,
	): EntityRecord<PluginHookPayload>[] {
		this.enforceRateLimit(ctx.tenantId);
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: PluginHookRequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<PluginHookPayload> {
		this.enforceRateLimit(ctx.tenantId);
		const parsed = UpdatePluginHookInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid plugin hook update input',
				{issues: parsed.error.issues},
			);
		}
		const current = this.getAuthorizedActiveRecord(ctx, id);
		const nextStatus = parsed.data.status ?? current.status;

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextStatus,
			payload: current.payload,
		});

		this.store.appendAuditEvent({
			eventType: R09F32_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				pluginId: updated.payload.pluginId,
				status: updated.status,
				version: updated.version,
			},
		});

		return updated;
	}

	remove(
		ctx: PluginHookRequestContext,
		id: string,
	): EntityRecord<PluginHookPayload> {
		this.enforceRateLimit(ctx.tenantId);
		const deleted = this.adapter.softDelete(ctx.tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F32_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {
				action: 'DELETED',
				pluginId: deleted.payload.pluginId,
				version: deleted.version,
			},
		});

		return deleted;
	}
}
