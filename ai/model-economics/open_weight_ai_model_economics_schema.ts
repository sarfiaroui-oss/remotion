import {z} from 'zod';

export const OpenWeightComboTierSchema = z.enum([
	'budget',
	'balanced',
	'enterprise',
]);

export const OpenWeightEconomicsCreateSchema = z.object({
	name: z.string().trim().min(2).max(120),
	modelName: z.string().trim().min(2).max(100),
	comboTier: OpenWeightComboTierSchema.default('balanced'),
	renderedHdMinutes: z.number().positive().default(100),
	gpuHourlyUsd: z.number().positive().default(1.09),
	pricePerHdMinuteUsd: z.number().positive().default(0.8),
});

export const OpenWeightEconomicsUpdateSchema = z.object({
	expectedVersion: z.number().int().positive(),
	name: z.string().trim().min(2).max(120).optional(),
	modelName: z.string().trim().min(2).max(100).optional(),
	comboTier: OpenWeightComboTierSchema.optional(),
	renderedHdMinutes: z.number().positive().optional(),
	gpuHourlyUsd: z.number().positive().optional(),
	pricePerHdMinuteUsd: z.number().positive().optional(),
});

export const OpenWeightEconomicsPayloadSchema = z.object({
	name: z.string().trim().min(2).max(120),
	modelName: z.string().trim().min(2).max(100),
	comboTier: OpenWeightComboTierSchema,
	renderedHdMinutes: z.number().positive(),
	gpuHourlyUsd: z.number().positive(),
	pricePerHdMinuteUsd: z.number().positive(),
	weightLicense: z.string().min(1),
	estimatedCogsPerHdMinUsd: z.number().nonnegative(),
	grossMarginPct: z.number(),
	targetCogsSlaMet: z.boolean(),
	economicsHashSha256: z.string().regex(/^[a-f0-9]{64}$/i),
	signatureHex: z.string().regex(/^[a-f0-9]{64}$/i),
	auditSummary: z.string().min(1),
});

export type OpenWeightEconomicsCreateInput = z.infer<
	typeof OpenWeightEconomicsCreateSchema
>;
export type OpenWeightEconomicsUpdateInput = z.infer<
	typeof OpenWeightEconomicsUpdateSchema
>;
export type OpenWeightEconomicsPayload = z.infer<
	typeof OpenWeightEconomicsPayloadSchema
>;
