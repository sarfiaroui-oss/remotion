import {z} from 'zod';

export const TsxAstGuardCreateSchema = z.object({
	name: z.string().min(2).max(120),
	compositionName: z.string().min(2).max(100),
	tsxSource: z.string().min(10).max(50000),
	requestedImports: z.array(z.string().min(1).max(120)).default(['remotion']),
	isolateMemoryMb: z.number().int().min(32).max(2048).default(256),
	timeoutMs: z.number().int().min(100).max(10000).default(2500),
	allowCuratedMirrorFallback: z.boolean().default(true),
});

export const TsxAstGuardUpdateSchema = z.object({
	expectedVersion: z.number().int().positive(),
	name: z.string().min(2).max(120).optional(),
	tsxSource: z.string().min(10).max(50000).optional(),
	requestedImports: z.array(z.string().min(1).max(120)).optional(),
	isolateMemoryMb: z.number().int().min(32).max(2048).optional(),
	timeoutMs: z.number().int().min(100).max(10000).optional(),
});

export const TsxAstGuardPayloadSchema = TsxAstGuardCreateSchema.extend({
	sandboxMode: z.literal('v8_isolate_ast_allowlist'),
	approvedImports: z.array(z.string()),
	mirroredImports: z.array(z.string()),
	blockedFindings: z.array(z.string()),
	astFingerprintSha256: z.string().length(64),
	zeroEscapeVerified: z.boolean(),
	signatureHex: z.string().length(64),
	auditSummary: z.string(),
});

export type TsxAstGuardCreateInput = z.infer<typeof TsxAstGuardCreateSchema>;
export type TsxAstGuardUpdateInput = z.infer<typeof TsxAstGuardUpdateSchema>;
export type TsxAstGuardPayload = z.infer<typeof TsxAstGuardPayloadSchema>;
