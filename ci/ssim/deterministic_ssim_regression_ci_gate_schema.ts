import {z} from 'zod';

export const CreateSsimGateSchema = z.object({
	compositionId: z.string().min(2).max(128),
	commitSha: z.string().regex(/^[0-9a-f]{7,40}$/i),
	goldenArtifactUrl: z.string().url(),
	fontBundleSha256: z.string().regex(/^[0-9a-f]{64}$/i),
	ssimScore: z.number().min(0).max(1),
	psnrDb: z.number().nonnegative().max(120).default(52.4),
	framesChecked: z.number().int().min(1).max(100_000).default(120),
	piiDetected: z.boolean().default(false),
});

export type CreateSsimGateInput = z.infer<typeof CreateSsimGateSchema>;

export const UpdateSsimGateSchema = z.object({
	expectedVersion: z.number().int().min(1),
	ssimScore: z.number().min(0).max(1).optional(),
	psnrDb: z.number().nonnegative().max(120).optional(),
	framesChecked: z.number().int().min(1).max(100_000).optional(),
	piiDetected: z.boolean().optional(),
	status: z.enum(['PASSED', 'REGRESSION_BLOCKED', 'WAIVED']).optional(),
});

export type UpdateSsimGateInput = z.infer<typeof UpdateSsimGateSchema>;

export type SsimGatePayload = {
	compositionId: string;
	commitSha: string;
	goldenArtifactUrl: string;
	fontBundleSha256: string;
	ssimScore: number;
	psnrDb: number;
	framesChecked: number;
	paritySlaMet: boolean;
	gateDigest: string;
	attestationSignature: string;
};
