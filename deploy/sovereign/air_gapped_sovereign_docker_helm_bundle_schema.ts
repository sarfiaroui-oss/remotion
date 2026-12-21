import {z} from 'zod';

export const R09F31_EVENT_TYPE =
	'com.atelier.r09.air_gapped_sovereign_docker_helm_bundle.v1' as const;

export const HelmServiceComponentSchema = z.object({
	name: z.string().min(1).max(60),
	imageDigest: z.string().regex(/^sha256:[0-9a-f]{64}$/),
	replicas: z.number().int().min(1).max(50),
	airGapCompliant: z.boolean().default(true),
});

export const CreateSovereignBundleInputSchema = z.object({
	releaseVersion: z.string().regex(/^v?\d+\.\d+\.\d+(-[a-z0-9.-]+)?$/),
	targetNamespace: z
		.string()
		.min(1)
		.max(63)
		.regex(/^[a-z0-9-]+$/),
	estimatedBootSeconds: z.number().positive(),
	components: z.array(HelmServiceComponentSchema).min(1).max(30),
	egressDisabled: z.boolean().default(true),
	simulateRegistryOutage: z.boolean().optional(),
});

export const UpdateSovereignBundleInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: z.enum(['RELEASED', 'VERIFIED', 'ROLLED_BACK']).optional(),
});

export type SovereignBundlePayload = {
	releaseVersion: string;
	targetNamespace: string;
	estimatedBootSeconds: number;
	bootSlaMet: boolean;
	egressDisabled: boolean;
	componentCount: number;
	bundleManifestSha256: string;
	releaseSignatureHmacSha256: string;
	degraded: boolean;
	fallbackMode: string | null;
	releasedAt: string;
};
