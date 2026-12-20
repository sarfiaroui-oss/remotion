import {z} from 'zod';

export const R09F08_EVENT_TYPE =
	'com.atelier.r09.ci_golden_frame_visual_regression.v1' as const;

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;

export const IsolateAbiVersionSchema = z.enum(['abi.v1', 'abi.v2']);

export const IsolateCapabilitySchema = z.enum([
	'frame_read',
	'diff_compute',
	'report_emit',
]);

export const VisualRegressionStatusSchema = z.enum([
	'PASSED',
	'REGRESSION_DETECTED',
	'APPROVED_BASELINE',
]);

export const GoldenFrameSampleSchema = z.object({
	frameNumber: z.number().int().min(0),
	goldenSha256: z
		.string()
		.regex(
			SHA256_HEX_REGEX,
			'goldenSha256 must be a 64-character hexadecimal SHA-256 digest',
		),
	candidateSha256: z
		.string()
		.regex(
			SHA256_HEX_REGEX,
			'candidateSha256 must be a 64-character hexadecimal SHA-256 digest',
		),
	pixelDiffRatio: z.number().min(0).max(1),
	maxAllowedDiffRatio: z.number().min(0).max(1),
});

export const IsolateQuotaSchema = z.object({
	cpuLimitMs: z.number().int().min(10).max(5000).default(500),
	memoryLimitMb: z.number().int().min(16).max(512).default(128),
	abiVersion: IsolateAbiVersionSchema.default('abi.v1'),
	capabilities: z.array(IsolateCapabilitySchema).min(1).max(3),
});

export const CreateVisualRegressionInputSchema = z.object({
	compositionId: z.string().trim().min(1).max(120),
	commitSha: z.string().trim().min(7).max(64),
	isolateQuota: IsolateQuotaSchema,
	frames: z.array(GoldenFrameSampleSchema).min(1).max(200),
	failClosedOnRegression: z.boolean().default(true),
	simulateIsolateCrash: z.boolean().optional(),
});

export const UpdateVisualRegressionInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: VisualRegressionStatusSchema.optional(),
	approvedByReason: z.string().trim().min(1).max(500).optional(),
});

export type IsolateAbiVersion = z.infer<typeof IsolateAbiVersionSchema>;
export type IsolateCapability = z.infer<typeof IsolateCapabilitySchema>;
export type VisualRegressionStatus = z.infer<
	typeof VisualRegressionStatusSchema
>;
export type GoldenFrameSample = z.infer<typeof GoldenFrameSampleSchema>;
export type IsolateQuota = z.infer<typeof IsolateQuotaSchema>;
export type CreateVisualRegressionInput = z.infer<
	typeof CreateVisualRegressionInputSchema
>;
export type UpdateVisualRegressionInput = z.infer<
	typeof UpdateVisualRegressionInputSchema
>;

export type EvaluatedFrameDiff = {
	frameNumber: number;
	goldenSha256: string;
	candidateSha256: string;
	exactHashMatch: boolean;
	pixelDiffRatio: number;
	maxAllowedDiffRatio: number;
	passed: boolean;
	evaluationMode:
		| 'abi.v1_pixel_and_digest'
		| 'abi.v2_pixel_and_digest'
		| 'digest_only_safe_lens';
};

export type VisualRegressionPayload = {
	compositionId: string;
	commitSha: string;
	isolateQuota: IsolateQuota;
	abiLensApplied: IsolateAbiVersion;
	failClosedOnRegression: boolean;
	totalFrames: number;
	passedCount: number;
	failedCount: number;
	regressionFrames: number[];
	evaluatedFrames: EvaluatedFrameDiff[];
	reportDigestSha256: string;
	degraded: boolean;
	fallbackMode: 'digest_only_safe_lens' | null;
	isolateFaultReason: string | null;
	approvedByReason: string | null;
	approvedByActorId: string | null;
	approvedAt: string | null;
};
