import {z} from 'zod';

export const R09F12_EVENT_TYPE =
	'com.atelier.r09.typed_mcp_server_tool_schema_contract.v1' as const;

export const McpToolArgSchema = z.record(
	z.string(),
	z.union([z.string(), z.number(), z.boolean(), z.null()]),
);

export const CreateMcpInvocationInputSchema = z.object({
	toolName: z.enum([
		'render.start',
		'render.cancel',
		'template.compile',
		'export.publish',
		'asset.delete',
	]),
	schemaVersion: z.string().min(1).max(20).default('v1'),
	arguments: McpToolArgSchema,
	capabilityToken: z.string().min(16).max(512).optional(),
	requiredApprovalRole: z
		.enum(['admin', 'render:operator', 'none'])
		.default('none'),
	simulateProxyTimeout: z.boolean().optional(),
});

export const UpdateMcpInvocationInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	approvalAction: z.enum(['APPROVE', 'REJECT', 'EXECUTE']).optional(),
	reason: z.string().max(240).optional(),
});

export type CreateMcpInvocationInput = z.infer<
	typeof CreateMcpInvocationInputSchema
>;

export type McpToolInvocationPayload = {
	toolName: CreateMcpInvocationInput['toolName'];
	schemaVersion: string;
	arguments: Record<string, string | number | boolean | null>;
	capabilityVerified: boolean;
	approvalState:
		| 'AUTO_APPROVED'
		| 'PENDING_APPROVAL'
		| 'APPROVED'
		| 'REJECTED'
		| 'EXECUTED';
	requiredApprovalRole: 'admin' | 'render:operator' | 'none';
	invocationDigestSha256: string;
	policyProxyOverheadMs: number;
	degraded: boolean;
	fallbackMode: string | null;
	invokedAt: string;
};
