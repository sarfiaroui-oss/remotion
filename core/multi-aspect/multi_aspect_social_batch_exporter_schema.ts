import {z} from 'zod';

export const R09F05_EVENT_TYPE =
	'com.atelier.r09.multi_aspect_social_batch_exporter.v1' as const;

export const SocialExportTargetSchema = z.object({
	id: z.string().min(1).max(64),
	platform: z.enum([
		'youtube_shorts',
		'instagram_reels',
		'tiktok',
		'linkedin_feed',
		'x_landscape',
	]),
	aspectRatio: z.enum(['9:16', '1:1', '4:5', '16:9']),
	width: z.number().int().min(360).max(3840),
	height: z.number().int().min(360).max(3840),
	maxDurationSec: z.number().int().min(1).max(600),
	maxBitrateKbps: z.number().int().min(500).max(50_000),
	dependsOn: z.array(z.string().min(1).max(64)).max(16).default([]),
});

export const CreateSocialBatchExportInputSchema = z.object({
	compositionId: z.string().min(1).max(120),
	sourceDurationSec: z.number().positive().max(3600),
	sourceBitrateKbps: z.number().int().min(500).max(100_000),
	targets: z.array(SocialExportTargetSchema).min(1).max(32),
	strictBoundaryEnforcement: z.boolean().default(true),
	simulateSignerFault: z.boolean().optional(),
});

export const UpdateSocialBatchExportInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: z
		.enum(['VALIDATED', 'EXPORTING', 'COMPLETED', 'REJECTED'])
		.optional(),
	targets: z.array(SocialExportTargetSchema).min(1).max(32).optional(),
});

export type SocialExportTarget = z.infer<typeof SocialExportTargetSchema>;
export type CreateSocialBatchExportInput = z.infer<
	typeof CreateSocialBatchExportInputSchema
>;
export type UpdateSocialBatchExportInput = z.infer<
	typeof UpdateSocialBatchExportInputSchema
>;

export type EvaluatedExportTarget = {
	targetId: string;
	platform: SocialExportTarget['platform'];
	aspectRatio: SocialExportTarget['aspectRatio'];
	width: number;
	height: number;
	safeZoneMarginPx: {top: number; bottom: number; left: number; right: number};
	outputBitrateKbps: number;
	policyPassed: boolean;
	policyReasons: string[];
	manifestDigestSha256: string;
	ed25519Signature: string;
};

export type SocialBatchExporterPayload = {
	compositionId: string;
	sourceDurationSec: number;
	sourceBitrateKbps: number;
	topologicalOrder: string[];
	evaluatedTargets: EvaluatedExportTarget[];
	bundleDigestSha256: string;
	ed25519KeyId: string;
	ed25519PublicKeyPem: string;
	ed25519BundleSignature: string;
	cacheHit: boolean;
	degraded: boolean;
	fallbackMode: string | null;
	evaluatedAt: string;
};
