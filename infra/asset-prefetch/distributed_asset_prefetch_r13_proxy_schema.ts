import {z} from 'zod';

const httpsUrlSchema = z
	.string()
	.trim()
	.url()
	.refine((value) => value.startsWith('https://'), {
		message: 'URL must use https:// protocol',
	});

const sha256HexSchema = z
	.string()
	.trim()
	.regex(/^[a-f0-9]{64}$/i, {
		message: 'Expected a 64-character hexadecimal SHA-256 hash',
	})
	.transform((value) => value.toLowerCase());

export const NvmeCacheTierSchema = z.enum(['hot', 'warm', 'cold']);

export const AssetPrefetchCreateSchema = z.object({
	name: z.string().trim().min(2).max(120),
	assetUrl: httpsUrlSchema,
	mirrorUrls: z.array(httpsUrlSchema).default([]),
	byteRangeBytes: z.number().int().positive().default(4_194_304),
	signedUrlTtlSeconds: z.number().int().min(60).max(3_600).default(900),
	nvmeCacheTier: NvmeCacheTierSchema.default('hot'),
	cacheHitRatioPct: z.number().min(0).max(100).default(94),
	simulateOrigin5xx: z.boolean().default(false),
	expectedHashSha256: sha256HexSchema.optional(),
});

export const AssetPrefetchUpdateSchema = z.object({
	expectedVersion: z.number().int().positive(),
	name: z.string().trim().min(2).max(120).optional(),
	assetUrl: httpsUrlSchema.optional(),
	mirrorUrls: z.array(httpsUrlSchema).optional(),
	byteRangeBytes: z.number().int().positive().optional(),
	signedUrlTtlSeconds: z.number().int().min(60).max(3_600).optional(),
	nvmeCacheTier: NvmeCacheTierSchema.optional(),
	cacheHitRatioPct: z.number().min(0).max(100).optional(),
	simulateOrigin5xx: z.boolean().optional(),
	expectedHashSha256: sha256HexSchema.optional(),
});

export const AssetPrefetchPayloadSchema = z.object({
	name: z.string().trim().min(2).max(120),
	assetUrl: httpsUrlSchema,
	mirrorUrls: z.array(httpsUrlSchema),
	byteRangeBytes: z.number().int().positive(),
	signedUrlTtlSeconds: z.number().int().min(60).max(3_600),
	nvmeCacheTier: NvmeCacheTierSchema,
	cacheHitRatioPct: z.number().min(0).max(100),
	simulateOrigin5xx: z.boolean(),
	expectedHashSha256: sha256HexSchema.optional(),
	proxyMode: z.literal('r13_byte_range'),
	signedR2Url: httpsUrlSchema,
	signedUrlExpiresAt: z.string().min(1),
	cacheKeySha256: sha256HexSchema,
	selectedOriginUrl: httpsUrlSchema,
	mirrorRetriesUsed: z.number().int().nonnegative(),
	cacheHitSlaMet: z.boolean(),
	signatureHex: sha256HexSchema,
	auditSummary: z.string().min(1),
});

export type AssetPrefetchCreateInput = z.infer<
	typeof AssetPrefetchCreateSchema
>;
export type AssetPrefetchUpdateInput = z.infer<
	typeof AssetPrefetchUpdateSchema
>;
export type AssetPrefetchPayload = z.infer<typeof AssetPrefetchPayloadSchema>;
