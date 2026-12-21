import {z} from 'zod';

export const SovereignApplianceTargetArchSchema = z.enum(['x86_64', 'arm64']);
export const SovereignApplianceUpdateChannelSchema = z.enum([
	'signed_airgap_pack',
	'online_registry',
]);

export const SovereignApplianceCreateSchema = z.object({
	name: z.string().min(2).max(120),
	ociBundleVersion: z.string().min(1).max(40),
	outboundInternetEnabled: z.boolean().default(false),
	ociSignatureValid: z.boolean().default(true),
	targetArch: SovereignApplianceTargetArchSchema.default('arm64'),
	includesLocalR38Model: z.boolean().default(true),
	offlineParityPct: z.number().min(0).max(100).default(100),
	updateChannel:
		SovereignApplianceUpdateChannelSchema.default('signed_airgap_pack'),
});

export const SovereignApplianceUpdateSchema = z.object({
	expectedVersion: z.number().int().positive(),
	name: z.string().min(2).max(120).optional(),
	ociBundleVersion: z.string().min(1).max(40).optional(),
	outboundInternetEnabled: z.boolean().optional(),
	ociSignatureValid: z.boolean().optional(),
	targetArch: SovereignApplianceTargetArchSchema.optional(),
	includesLocalR38Model: z.boolean().optional(),
	offlineParityPct: z.number().min(0).max(100).optional(),
	updateChannel: SovereignApplianceUpdateChannelSchema.optional(),
});

export const SovereignAppliancePayloadSchema =
	SovereignApplianceCreateSchema.extend({
		airGapCompliant: z.boolean(),
		offlineParitySlaMet: z.boolean(),
		ociDigestSha256: z.string().length(64),
		signatureHex: z.string().length(64),
		auditSummary: z.string(),
	});

export type SovereignApplianceCreateInput = z.infer<
	typeof SovereignApplianceCreateSchema
>;
export type SovereignApplianceUpdateInput = z.infer<
	typeof SovereignApplianceUpdateSchema
>;
export type SovereignAppliancePayload = z.infer<
	typeof SovereignAppliancePayloadSchema
>;
