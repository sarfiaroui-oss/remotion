import {z} from 'zod';

export const McpVideoOpsToolNameSchema = z.enum([
	'compose',
	'render',
	'qa',
	'preview',
	'bindAudio',
	'bindData',
	'export',
	'inspect',
]);

export const McpVideoOpsCreateSchema = z.object({
	name: z.string().trim().min(2).max(120),
	toolName: McpVideoOpsToolNameSchema,
	scopedR22TokenValid: z.boolean().default(true),
	estimatedCostCents: z.number().min(0).default(5),
	tenantSpendCapCents: z.number().positive().default(5000),
	currentSpendCents: z.number().min(0).default(100),
	latencyMs: z.number().positive().default(85),
	args: z.record(z.string(), z.unknown()).default({}),
});

export const McpVideoOpsUpdateSchema = z.object({
	expectedVersion: z.number().int().positive(),
	name: z.string().trim().min(2).max(120).optional(),
	toolName: McpVideoOpsToolNameSchema.optional(),
	scopedR22TokenValid: z.boolean().optional(),
	estimatedCostCents: z.number().min(0).optional(),
	tenantSpendCapCents: z.number().positive().optional(),
	currentSpendCents: z.number().min(0).optional(),
	latencyMs: z.number().positive().optional(),
	args: z.record(z.string(), z.unknown()).optional(),
});

export const McpVideoOpsPayloadSchema = z.object({
	name: z.string().trim().min(2).max(120),
	toolName: McpVideoOpsToolNameSchema,
	scopedR22TokenValid: z.boolean(),
	estimatedCostCents: z.number().min(0),
	tenantSpendCapCents: z.number().positive(),
	currentSpendCents: z.number().min(0),
	latencyMs: z.number().positive(),
	args: z.record(z.string(), z.unknown()),
	totalMcpToolsRegistered: z.literal(8),
	latencySlaMet: z.boolean(),
	spendCapRemainingCents: z.number().min(0),
	toolContractHashSha256: z.string().regex(/^[a-f0-9]{64}$/),
	signatureHex: z.string().regex(/^[a-f0-9]{64}$/),
	auditSummary: z.string().min(1),
});

export type McpVideoOpsToolName = z.infer<typeof McpVideoOpsToolNameSchema>;
export type McpVideoOpsCreateInput = z.infer<typeof McpVideoOpsCreateSchema>;
export type McpVideoOpsUpdateInput = z.infer<typeof McpVideoOpsUpdateSchema>;
export type McpVideoOpsPayload = z.infer<typeof McpVideoOpsPayloadSchema>;
