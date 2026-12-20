import {z} from 'zod';

export const PipelineNodeSchema = z.object({
	id: z.string().min(1).max(64),
	dependsOn: z.array(z.string().min(1).max(64)).max(16).default([]),
});

export const CreatePlatformIntegrationSchema = z.object({
	platformId: z
		.enum([
			'P5_ATELIER_CREATIVE_STUDIO',
			'P1_MERIDIAN_REVENUE_OS',
			'P6_STRATAIQ_INTELLIGENCE_CLOUD',
		])
		.default('P5_ATELIER_CREATIVE_STUDIO'),
	sdkContractVersion: z
		.literal('contracts.platform.sdk.p1_p8.v1')
		.default('contracts.platform.sdk.p1_p8.v1'),
	participatingRepos: z
		.array(
			z.enum(['R05', 'R09', 'R17', 'R23', 'R30', 'R36', 'R02', 'R12', 'R31']),
		)
		.min(1)
		.max(12)
		.default(['R17', 'R31', 'R23', 'R02', 'R09', 'R30', 'R05', 'R12']),
	workflowDag: z.array(PipelineNodeSchema).min(1).max(32),
	zedToken: z.string().min(8).max(256),
	hopOverheadMs: z.number().nonnegative().max(5000).default(12),
	fallbackLatencyMs: z.number().nonnegative().max(10000).default(180),
	standaloneCapable: z.boolean().default(true),
	simulatePeerOutage: z.boolean().default(false),
});

export type CreatePlatformIntegrationInput = z.infer<
	typeof CreatePlatformIntegrationSchema
>;

export const UpdatePlatformIntegrationSchema = z.object({
	expectedVersion: z.number().int().min(1),
	workflowDag: z.array(PipelineNodeSchema).min(1).max(32).optional(),
	zedToken: z.string().min(8).max(256).optional(),
	hopOverheadMs: z.number().nonnegative().max(5000).optional(),
	fallbackLatencyMs: z.number().nonnegative().max(10000).optional(),
	simulatePeerOutage: z.boolean().optional(),
	bindingStatus: z.enum(['BOUND', 'STANDALONE_FALLBACK', 'UNBOUND']).optional(),
});

export type UpdatePlatformIntegrationInput = z.infer<
	typeof UpdatePlatformIntegrationSchema
>;

export type PlatformIntegrationPayload = {
	platformId: string;
	sdkContractVersion: string;
	participatingRepos: string[];
	topologicalOrder: string[];
	workflowDag: Array<{id: string; dependsOn: string[]}>;
	zedTokenDigest: string;
	hopOverheadMs: number;
	fallbackLatencyMs: number;
	hopSlaMet: boolean;
	fallbackSlaMet: boolean;
	standaloneCapable: boolean;
	fallbackReason: string | null;
	bindingSignature: string;
};
