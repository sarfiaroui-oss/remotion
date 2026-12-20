import {z} from 'zod';

export const CreativeVariantMetricSchema = z.object({
	variantKey: z.string().min(1).max(120),
	impressions: z.number().int().min(0),
	conversions: z.number().int().min(0),
	metadata: z
		.record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
		.optional(),
});

export const CreateAbCreativeMatrixInputSchema = z.object({
	experimentName: z.string().min(1).max(120),
	compositionId: z.string().min(1).max(120),
	hooks: z.array(z.string().min(1).max(200)).min(1).max(8),
	ctas: z.array(z.string().min(1).max(200)).min(1).max(8),
	elapsedHours: z.number().finite().min(0).default(24),
	minSamplePerVariant: z.number().int().min(10).default(100),
	confidenceThreshold: z.number().finite().min(0.5).max(0.999).default(0.95),
	variantMetrics: z.array(CreativeVariantMetricSchema).default([]),
});

export const UpdateAbCreativeMatrixInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	experimentName: z.string().min(1).max(120).optional(),
	compositionId: z.string().min(1).max(120).optional(),
	hooks: z.array(z.string().min(1).max(200)).min(1).max(8).optional(),
	ctas: z.array(z.string().min(1).max(200)).min(1).max(8).optional(),
	elapsedHours: z.number().finite().min(0).optional(),
	minSamplePerVariant: z.number().int().min(10).optional(),
	confidenceThreshold: z.number().finite().min(0.5).max(0.999).optional(),
	variantMetrics: z.array(CreativeVariantMetricSchema).optional(),
});

export type CreativeVariantMetric = z.infer<typeof CreativeVariantMetricSchema>;

export type CreateAbCreativeMatrixInput = z.infer<
	typeof CreateAbCreativeMatrixInputSchema
>;

export type UpdateAbCreativeMatrixInput = z.infer<
	typeof UpdateAbCreativeMatrixInputSchema
>;

export type MatrixVariantCell = {
	variantKey: string;
	hook: string;
	cta: string;
};

export type EvaluatedCreativeVariant = {
	variantKey: string;
	impressions: number;
	conversions: number;
	conversionRate: number;
	posteriorAlpha: number;
	posteriorBeta: number;
	posteriorMean: number;
	posteriorVariance: number;
	pBest: number;
	sampleSufficient: boolean;
};

export type AbCreativeMatrixDecisionStatus =
	| 'COLLECTING_SAMPLES'
	| 'WINNER_DECLARED';

export type AbCreativeMatrixPayload = {
	experimentName: string;
	compositionId: string;
	hooks: string[];
	ctas: string[];
	elapsedHours: number;
	minSamplePerVariant: number;
	confidenceThreshold: number;
	variantMetrics: CreativeVariantMetric[];
	matrixVariants: MatrixVariantCell[];
	totalMatrixVariants: number;
	matrixFingerprintSha256: string;
	evaluatedVariants: EvaluatedCreativeVariant[];
	winnerConfidence: number;
	bayesianGatePassed: boolean;
	decisionStatus: AbCreativeMatrixDecisionStatus;
	winningVariantKey: string | null;
	runnerUpVariantKey: string | null;
	within48hSla: boolean;
	piiCheckPassed: boolean;
	attributionDigestSha256: string;
	attributionSignatureHmac: string;
};
