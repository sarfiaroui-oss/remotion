import {z} from 'zod';

export const AtelierStoreCreateSchema = z.object({
	name: z.string().min(2).max(120),
	templateSlug: z.string().min(2).max(100),
	creatorOrgId: z.string().min(2).max(100),
	connectedRepos: z
		.array(z.enum(['R17', 'R23', 'R02', 'R30', 'R38']))
		.default(['R17', 'R02']),
	priceUsdCents: z.number().int().min(0).default(2900),
	creatorRevSharePct: z.number().min(0).max(90).default(70),
	ssimQualityScore: z.number().min(0).max(1).default(0.9999),
	r22PayoutVerified: z.boolean().default(true),
	verifiedTemplateCount: z.number().int().min(0).default(520),
});

export const AtelierStoreUpdateSchema = z.object({
	expectedVersion: z.number().int().positive(),
	name: z.string().min(2).max(120).optional(),
	priceUsdCents: z.number().int().min(0).optional(),
	ssimQualityScore: z.number().min(0).max(1).optional(),
	r22PayoutVerified: z.boolean().optional(),
});

export const AtelierStorePayloadSchema = AtelierStoreCreateSchema.extend({
	f45SsimGatePassed: z.boolean(),
	creatorPayoutCents: z.number().int().min(0),
	platformFeeCents: z.number().int().min(0),
	ecosystemScaleSlaMet: z.boolean(),
	storeManifestSha256: z.string().length(64),
	signatureHex: z.string().length(64),
	auditSummary: z.string(),
});

export type AtelierStoreCreateInput = z.infer<typeof AtelierStoreCreateSchema>;
export type AtelierStoreUpdateInput = z.infer<typeof AtelierStoreUpdateSchema>;
export type AtelierStorePayload = z.infer<typeof AtelierStorePayloadSchema>;
