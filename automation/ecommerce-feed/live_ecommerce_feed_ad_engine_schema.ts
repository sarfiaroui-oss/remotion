import {z} from 'zod';

export const EcommerceFeedSourcePlatformSchema = z.enum([
	'shopify',
	'gmc',
	'custom_webhook',
]);

export const EcommerceFeedCreateSchema = z.object({
	name: z.string().trim().min(2).max(120),
	sourcePlatform: EcommerceFeedSourcePlatformSchema,
	webhookUrl: z
		.string()
		.trim()
		.url()
		.refine((value) => value.toLowerCase().startsWith('https://'), {
			message: 'webhookUrl must use https://',
		}),
	skuId: z.string().trim().min(1).max(64),
	productTitle: z.string().trim().min(2).max(180),
	priceCents: z.number().int().positive(),
	previousPriceCents: z.number().int().positive().optional(),
	currency: z
		.string()
		.trim()
		.regex(/^[A-Z]{3}$/, 'currency must be a 3-letter uppercase ISO code')
		.default('USD'),
	debounceWindowMs: z.number().int().min(100).max(60_000).default(5000),
	expectedRenderSeconds: z.number().finite().positive().default(75),
	feedSpikeEventsPerSec: z.number().int().min(0).default(2),
	containsShopperPii: z.boolean().default(false),
	webhookSignatureValid: z.boolean().default(true),
});

export const EcommerceFeedUpdateSchema = z.object({
	expectedVersion: z.number().int().min(1),
	name: z.string().trim().min(2).max(120).optional(),
	sourcePlatform: EcommerceFeedSourcePlatformSchema.optional(),
	webhookUrl: z
		.string()
		.trim()
		.url()
		.refine((value) => value.toLowerCase().startsWith('https://'), {
			message: 'webhookUrl must use https://',
		})
		.optional(),
	skuId: z.string().trim().min(1).max(64).optional(),
	productTitle: z.string().trim().min(2).max(180).optional(),
	priceCents: z.number().int().positive().optional(),
	previousPriceCents: z.number().int().positive().optional(),
	currency: z
		.string()
		.trim()
		.regex(/^[A-Z]{3}$/, 'currency must be a 3-letter uppercase ISO code')
		.optional(),
	debounceWindowMs: z.number().int().min(100).max(60_000).optional(),
	expectedRenderSeconds: z.number().finite().positive().optional(),
	feedSpikeEventsPerSec: z.number().int().min(0).optional(),
	containsShopperPii: z.boolean().optional(),
	webhookSignatureValid: z.boolean().optional(),
});

export const EcommerceFeedPayloadSchema = z.object({
	name: z.string().trim().min(2).max(120),
	sourcePlatform: EcommerceFeedSourcePlatformSchema,
	webhookUrl: z.string().trim().url(),
	skuId: z.string().trim().min(1).max(64),
	productTitle: z.string().trim().min(2).max(180),
	priceCents: z.number().int().positive(),
	previousPriceCents: z.number().int().positive().optional(),
	currency: z.string().regex(/^[A-Z]{3}$/),
	debounceWindowMs: z.number().int().min(100).max(60_000),
	expectedRenderSeconds: z.number().finite().positive(),
	feedSpikeEventsPerSec: z.number().int().min(0),
	containsShopperPii: z.boolean(),
	webhookSignatureValid: z.boolean(),
	priceDeltaPct: z.number().finite(),
	debouncedBatchWindowActive: z.boolean(),
	latencySlaMet: z.boolean(),
	deltaTsxSpecHash: z.string().regex(/^[a-f0-9]{64}$/),
	signatureHex: z.string().regex(/^[a-f0-9]{64}$/),
	auditSummary: z.string().min(1),
});

export type EcommerceFeedCreateInput = z.infer<
	typeof EcommerceFeedCreateSchema
>;
export type EcommerceFeedUpdateInput = z.infer<
	typeof EcommerceFeedUpdateSchema
>;
export type EcommerceFeedPayload = z.infer<typeof EcommerceFeedPayloadSchema>;
