import {z} from 'zod';

export const C2paAssertionSchema = z.object({
	label: z.enum([
		'c2pa.actions',
		'c2pa.ai_generated',
		'c2pa.ai_assisted',
		'stds.schema-org.CreativeWork',
		'eu.ai_act.transparency',
	]),
	claimGenerator: z.string().min(1).max(120),
	digitalSourceType: z.enum([
		'trainedAlgorithmicMedia',
		'compositeWithTrainedAlgorithmicMedia',
		'digitalCapture',
	]),
	upstreamSourceIds: z.array(z.string().min(1).max(128)).max(16).default([]),
});

export const CreateC2paProvenanceInputSchema = z.object({
	assetTitle: z.string().min(1).max(160),
	assetMediaUrl: z.string().url().max(512),
	assetSha256Hex: z
		.string()
		.regex(/^[a-f0-9]{64}$/i, 'Must be a valid 64-char SHA-256 hex digest'),
	containerFormat: z.enum(['mp4', 'webm', 'mov', 'png']).default('mp4'),
	c2paSpecVersion: z.enum(['2.1']).default('2.1'),
	euAiActDisclosureRequired: z.boolean().default(true),
	enableInvisibleWatermarkBackup: z.boolean().default(true),
	issuerOrganization: z.string().min(1).max(120),
	assertions: z.array(C2paAssertionSchema).min(1).max(16),
});

export const UpdateC2paProvenanceInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	assetTitle: z.string().min(1).max(160).optional(),
	enableInvisibleWatermarkBackup: z.boolean().optional(),
	assertions: z.array(C2paAssertionSchema).min(1).max(16).optional(),
});

export type CreateC2paProvenanceInput = z.infer<
	typeof CreateC2paProvenanceInputSchema
>;
export type UpdateC2paProvenanceInput = z.infer<
	typeof UpdateC2paProvenanceInputSchema
>;

export type C2paProvenancePayload = {
	assetTitle: string;
	assetMediaUrl: string;
	assetSha256Hex: string;
	containerFormat: 'mp4' | 'webm' | 'mov' | 'png';
	c2paSpecVersion: '2.1';
	euAiActDisclosureRequired: boolean;
	euAiActCompliant: boolean;
	enableInvisibleWatermarkBackup: boolean;
	invisibleWatermarkSeedHex: string | null;
	issuerOrganization: string;
	assertions: Array<z.infer<typeof C2paAssertionSchema>>;
	manifestClaimDigestSha256: string;
	ed25519SignatureB64Url: string;
	ed25519PublicKeyPem: string;
	c2paVerifyPass: boolean;
	socialStripRecoveryMode: 'INVISIBLE_WATERMARK_BACKUP' | 'NONE';
};
