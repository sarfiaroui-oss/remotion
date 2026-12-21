import {createHash, createHmac} from 'node:crypto';
import {DomainHttpError} from '../../core/database/r09_batch1_store';
import {
	McpVideoOpsPayloadSchema,
	type McpVideoOpsCreateInput,
	type McpVideoOpsPayload,
	type McpVideoOpsToolName,
} from './mcp_programmatic_video_ops_server_schema';

export const REGISTERED_MCP_TOOLS: readonly McpVideoOpsToolName[] = [
	'compose',
	'render',
	'qa',
	'preview',
	'bindAudio',
	'bindData',
	'export',
	'inspect',
] as const;

export const TOTAL_MCP_TOOLS_REGISTERED = 8 as const;
export const LATENCY_SLA_THRESHOLD_MS = 150;

export function sha256Hex(canonicalPayload: string): string {
	return createHash('sha256').update(canonicalPayload, 'utf8').digest('hex');
}

export function hmacSha256Hex(message: string, signingSecret: string): string {
	if (signingSecret.length < 32) {
		throw new DomainHttpError(
			500,
			'INVALID_SIGNING_SECRET',
			'Signing secret must be at least 32 characters',
		);
	}
	return createHmac('sha256', signingSecret)
		.update(message, 'utf8')
		.digest('hex');
}

function stableJson(value: unknown): string {
	if (value === null || typeof value !== 'object') {
		return JSON.stringify(value);
	}
	if (Array.isArray(value)) {
		return '[' + value.map((item) => stableJson(item)).join(',') + ']';
	}
	const entries = Object.entries(value as Record<string, unknown>)
		.filter(([, v]) => v !== undefined)
		.sort(([a], [b]) => a.localeCompare(b));
	return (
		'{' +
		entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(',') +
		'}'
	);
}

export function evaluateMcpVideoOpsCall(
	tenantId: string,
	input: McpVideoOpsCreateInput,
	signingSecret: string,
): McpVideoOpsPayload {
	if (input.scopedR22TokenValid === false) {
		throw new DomainHttpError(
			403,
			'INVALID_MCP_SCOPE_TOKEN',
			`Scoped R22 token is invalid for tenant ${tenantId} invoking tool ${input.toolName}`,
			{
				tenantId,
				toolName: input.toolName,
				scopedR22TokenValid: false,
			},
		);
	}

	const projectedSpendCents =
		input.currentSpendCents + input.estimatedCostCents;
	if (projectedSpendCents > input.tenantSpendCapCents) {
		throw new DomainHttpError(
			429,
			'SPEND_CAP_EXCEEDED',
			`Tenant spend cap exceeded: projected ${projectedSpendCents} cents exceeds cap ${input.tenantSpendCapCents} cents`,
			{
				tenantId,
				toolName: input.toolName,
				currentSpendCents: input.currentSpendCents,
				estimatedCostCents: input.estimatedCostCents,
				projectedSpendCents,
				tenantSpendCapCents: input.tenantSpendCapCents,
			},
		);
	}

	const spendCapRemainingCents = Number(
		(input.tenantSpendCapCents - projectedSpendCents).toFixed(4),
	);
	const latencySlaMet = input.latencyMs < LATENCY_SLA_THRESHOLD_MS;

	const contractMaterial = stableJson({
		tenantId,
		name: input.name,
		toolName: input.toolName,
		registeredTools: REGISTERED_MCP_TOOLS,
		totalMcpToolsRegistered: TOTAL_MCP_TOOLS_REGISTERED,
		scopedR22TokenValid: input.scopedR22TokenValid,
		estimatedCostCents: input.estimatedCostCents,
		currentSpendCents: input.currentSpendCents,
		tenantSpendCapCents: input.tenantSpendCapCents,
		spendCapRemainingCents,
		latencyMs: input.latencyMs,
		latencySlaMet,
		args: input.args,
	});

	const toolContractHashSha256 = sha256Hex(contractMaterial);
	const signatureHex = hmacSha256Hex(
		`${tenantId}:${input.toolName}:${toolContractHashSha256}:${projectedSpendCents}`,
		signingSecret,
	);

	const auditSummary = `tenant=${tenantId} tool=${input.toolName} registered=${TOTAL_MCP_TOOLS_REGISTERED} spend=${projectedSpendCents}/${input.tenantSpendCapCents}c remaining=${spendCapRemainingCents}c latency=${input.latencyMs}ms slaMet=${latencySlaMet}`;

	return McpVideoOpsPayloadSchema.parse({
		name: input.name,
		toolName: input.toolName,
		scopedR22TokenValid: input.scopedR22TokenValid,
		estimatedCostCents: input.estimatedCostCents,
		tenantSpendCapCents: input.tenantSpendCapCents,
		currentSpendCents: input.currentSpendCents,
		latencyMs: input.latencyMs,
		args: input.args,
		totalMcpToolsRegistered: TOTAL_MCP_TOOLS_REGISTERED,
		latencySlaMet,
		spendCapRemainingCents,
		toolContractHashSha256,
		signatureHex,
		auditSummary,
	});
}
