import {z} from 'zod';

export const R09F10_EVENT_TYPE =
	'com.atelier.r09.r38_unified_ai_router_dlp_guardrails.v1' as const;

export const AiModelCandidateSchema = z.object({
	modelId: z.string().min(1).max(80),
	provider: z.enum(['openai', 'anthropic', 'google', 'vllm_local']),
	costPer1kTokensUsd: z.number().nonnegative().max(100),
	p95LatencyMs: z.number().positive().max(60_000),
	qualityScore: z.number().min(0).max(1),
	available: z.boolean().default(true),
});

export const CreateAiRouteInputSchema = z.object({
	compositionId: z.string().min(1).max(120),
	promptText: z.string().min(1).max(8000),
	maxCostPer1kUsd: z.number().positive().max(100),
	maxLatencyMs: z.number().positive().max(60_000),
	minQualityScore: z.number().min(0).max(1),
	dlpMode: z.enum(['redact', 'block']).default('redact'),
	candidates: z.array(AiModelCandidateSchema).min(1).max(32),
	simulateRouterFault: z.boolean().optional(),
});

export const UpdateAiRouteInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: z.enum(['ROUTED', 'BLOCKED_BY_DLP', 'FALLBACK_ROUTED']).optional(),
	dlpMode: z.enum(['redact', 'block']).optional(),
});

export type AiModelCandidate = z.infer<typeof AiModelCandidateSchema>;

export type DlpFinding = {
	category: 'EMAIL' | 'SSN' | 'API_KEY' | 'CREDIT_CARD';
	count: number;
};

export type AiRoutingTracePayload = {
	compositionId: string;
	selectedModelId: string;
	selectedProvider: string;
	paretoFrontierIds: string[];
	dlpMode: 'redact' | 'block';
	dlpFindings: DlpFinding[];
	sanitizedPromptSha256: string;
	encryptedTrace: {
		ivHex: string;
		tagHex: string;
		ciphertextHex: string;
	};
	routerOverheadMs: number;
	degraded: boolean;
	fallbackMode: string | null;
	routedAt: string;
};
