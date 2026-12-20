import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	hmacSha256Sign,
	hmacSha256Verify,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch3Database} from '../../core/database/r09_batch3_store';
import {McpToolGatewayAdapter} from './typed_mcp_server_tool_schema_contract_adapter';
import {
	CreateMcpInvocationInputSchema,
	type McpToolInvocationPayload,
	R09F12_EVENT_TYPE,
	UpdateMcpInvocationInputSchema,
} from './typed_mcp_server_tool_schema_contract_schema';

export type RequestContext = {
	tenantId: string;
	actorId: string;
};

const REQUIRED_ARGS: Record<
	McpToolInvocationPayload['toolName'],
	readonly string[]
> = {
	'render.start': ['compositionId'],
	'render.cancel': ['jobId'],
	'template.compile': ['templateId'],
	'export.publish': ['exportId', 'target'],
	'asset.delete': ['assetId'],
};

const HIGH_RISK_TOOLS = new Set<McpToolInvocationPayload['toolName']>([
	'export.publish',
	'asset.delete',
]);

export function mintMcpCapabilityToken(
	tenantId: string,
	toolName: string,
	signingSecret: string,
): string {
	return hmacSha256Sign(`${tenantId}:${toolName}`, signingSecret);
}

export class TypedMcpGatewayService {
	private readonly store: R09Batch3Database;
	private readonly adapter: McpToolGatewayAdapter;
	private readonly breaker: TenantCircuitBreaker;
	private readonly signingSecret: string;

	constructor(store: R09Batch3Database, signingSecret: string) {
		if (signingSecret.length < 32) {
			throw new Error('MCP signing secret must be >= 32 characters');
		}
		this.store = store;
		this.adapter = new McpToolGatewayAdapter(store);
		this.breaker = new TenantCircuitBreaker(5, 30_000, 30_000);
		this.signingSecret = signingSecret;
	}

	create(
		ctx: RequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<McpToolInvocationPayload>; replayed: boolean} {
		const startedAt = performance.now();
		if (!idempotencyKey || idempotencyKey.trim().length < 8) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key header (>= 8 chars) is required',
			);
		}

		const rate = this.store.consumeRateLimit(ctx.tenantId, 'R09-F12');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Per-tenant rate limit exceeded for R09-F12',
				{retryAfterMs: rate.retryAfterMs},
			);
		}

		const existing = this.adapter.findByIdempotencyKey(
			ctx.tenantId,
			idempotencyKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Idempotency key refers to a soft-deleted MCP invocation and cannot be resurrected',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateMcpInvocationInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F12 MCP tool invocation payload',
				{issues: parsed.error.issues},
			);
		}

		const input = parsed.data;
		for (const reqKey of REQUIRED_ARGS[input.toolName]) {
			const val = input.arguments[reqKey];
			if (val === undefined || val === null || String(val).trim() === '') {
				throw new DomainHttpError(
					400,
					'MISSING_TOOL_ARGUMENT',
					`MCP tool ${input.toolName} requires argument "${reqKey}"`,
				);
			}
		}

		let capabilityVerified = false;
		if (input.capabilityToken) {
			capabilityVerified = hmacSha256Verify(
				`${ctx.tenantId}:${input.toolName}`,
				input.capabilityToken,
				this.signingSecret,
			);
			if (!capabilityVerified) {
				throw new DomainHttpError(
					403,
					'INVALID_CAPABILITY_TOKEN',
					'MCP capability token failed HMAC-SHA256 verification',
				);
			}
		}

		let degraded = false;
		let fallbackMode: string | null = null;
		if (
			this.breaker.getState(ctx.tenantId) === 'OPEN' ||
			input.simulateProxyTimeout
		) {
			if (input.simulateProxyTimeout) {
				this.breaker.recordFailure(ctx.tenantId);
			}
			degraded = true;
			fallbackMode = 'local_strict_schema_gate';
		} else {
			this.breaker.recordSuccess(ctx.tenantId);
		}

		const needsApproval =
			HIGH_RISK_TOOLS.has(input.toolName) ||
			input.requiredApprovalRole !== 'none';
		const approvalState: McpToolInvocationPayload['approvalState'] =
			needsApproval ? 'PENDING_APPROVAL' : 'AUTO_APPROVED';

		const invocationDigestSha256 = canonicalSha256({
			tenantId: ctx.tenantId,
			toolName: input.toolName,
			schemaVersion: input.schemaVersion,
			arguments: input.arguments,
			approvalState,
		});
		const policyProxyOverheadMs = Number(
			(performance.now() - startedAt).toFixed(3),
		);

		const payload: McpToolInvocationPayload = {
			toolName: input.toolName,
			schemaVersion: input.schemaVersion,
			arguments: input.arguments,
			capabilityVerified,
			approvalState,
			requiredApprovalRole: needsApproval
				? input.requiredApprovalRole === 'none'
					? 'admin'
					: input.requiredApprovalRole
				: 'none',
			invocationDigestSha256,
			policyProxyOverheadMs,
			degraded,
			fallbackMode,
			invokedAt: new Date().toISOString(),
		};

		const id = `mcp_${randomUUID()}`;
		const record = this.adapter.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey,
			status: approvalState,
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: 'R09-F12',
			entityId: record.id,
			actorId: ctx.actorId,
			units: 1,
			unitType: 'mcp_tool_invocations',
			idempotencyKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F12_EVENT_TYPE,
			source: '/api/v2/remotion/typed-mcp-server-tool-schema-contract',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'INVOKED',
				toolName: input.toolName,
				approvalState,
				capabilityVerified,
			},
		});

		return {record, replayed: false};
	}

	getById(
		ctx: RequestContext,
		id: string,
	): EntityRecord<McpToolInvocationPayload> {
		const record = this.adapter.getActiveById(ctx.tenantId, id);
		if (!record) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`MCP invocation ${id} not found`,
			);
		}
		return record;
	}

	list(
		ctx: RequestContext,
		limit = 50,
	): EntityRecord<McpToolInvocationPayload>[] {
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: RequestContext,
		id: string,
		rawInput: unknown,
		actorRoles?: readonly string[],
	): EntityRecord<McpToolInvocationPayload> {
		const parsed = UpdateMcpInvocationInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F12 update payload',
				{issues: parsed.error.issues},
			);
		}
		const current = this.adapter.getActiveById(ctx.tenantId, id);
		if (!current) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`MCP invocation ${id} not found`,
			);
		}

		const action = parsed.data.approvalAction;
		if (
			actorRoles !== undefined &&
			(action === 'APPROVE' || action === 'REJECT' || action === 'EXECUTE')
		) {
			const requiredRole = current.payload.requiredApprovalRole;
			const hasRole =
				requiredRole === 'none' ||
				actorRoles.includes(requiredRole) ||
				actorRoles.includes('admin');
			if (!hasRole) {
				throw new DomainHttpError(
					403,
					'FORBIDDEN_ROLE',
					`Role '${requiredRole}' or 'admin' is required to ${action} this MCP invocation`,
				);
			}
		}

		let nextState = current.payload.approvalState;
		if (action === 'APPROVE') {
			if (current.payload.approvalState !== 'PENDING_APPROVAL') {
				throw new DomainHttpError(
					409,
					'INVALID_STATE_TRANSITION',
					`Cannot approve invocation in state ${current.payload.approvalState}`,
				);
			}
			nextState = 'APPROVED';
		} else if (action === 'REJECT') {
			nextState = 'REJECTED';
		} else if (action === 'EXECUTE') {
			if (
				current.payload.approvalState !== 'APPROVED' &&
				current.payload.approvalState !== 'AUTO_APPROVED'
			) {
				throw new DomainHttpError(
					409,
					'APPROVAL_REQUIRED',
					'High-risk MCP tool cannot execute before human-in-the-loop approval',
				);
			}
			nextState = 'EXECUTED';
		}

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextState,
			payload: {
				...current.payload,
				approvalState: nextState,
			},
		});

		this.store.appendAuditEvent({
			eventType: R09F12_EVENT_TYPE,
			source: '/api/v2/remotion/typed-mcp-server-tool-schema-contract',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: action ?? 'UPDATED',
				approvalState: nextState,
				version: updated.version,
			},
		});

		return updated;
	}

	remove(
		ctx: RequestContext,
		id: string,
	): EntityRecord<McpToolInvocationPayload> {
		const deleted = this.adapter.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: R09F12_EVENT_TYPE,
			source: '/api/v2/remotion/typed-mcp-server-tool-schema-contract',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {action: 'SOFT_DELETED', deletedAt: deleted.deletedAt},
		});
		return deleted;
	}
}
