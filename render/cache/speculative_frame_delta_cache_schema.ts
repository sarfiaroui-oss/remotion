import {z} from 'zod';

export const R09F42_FEATURE_ID = 'R09-F42';
export const R09F42_EVENT_TYPE =
	'com.atelier.r09.speculative_frame_delta_cache.v1';

export const FrameDeltaCacheStatusSchema = z.enum([
	'WARM',
	'DEGRADED',
	'INVALIDATED',
]);
export type FrameDeltaCacheStatus = z.infer<typeof FrameDeltaCacheStatusSchema>;

export const CreateFrameDeltaCacheSchema = z.object({
	compositionId: z.string().min(2).max(128),
	propAstVersion: z.string().min(1).max(64).default('v1'),
	frameHashes: z.array(z.string().min(8).max(128)).min(1).max(1000),
	totalFrames: z.number().int().min(1).max(1_000_000),
	reusedFrames: z.number().int().min(0).max(1_000_000),
	r2BucketPrefix: z
		.string()
		.min(2)
		.max(128)
		.default('r2://remotion-delta-cache'),
	simulateCacheMissSpike: z.boolean().default(false),
});
export type CreateFrameDeltaCacheInput = z.infer<
	typeof CreateFrameDeltaCacheSchema
>;

export const UpdateFrameDeltaCacheSchema = z.object({
	expectedVersion: z.number().int().min(1),
	frameHashes: z.array(z.string().min(8).max(128)).min(1).max(1000).optional(),
	totalFrames: z.number().int().min(1).max(1_000_000).optional(),
	reusedFrames: z.number().int().min(0).max(1_000_000).optional(),
	simulateCacheMissSpike: z.boolean().optional(),
	status: FrameDeltaCacheStatusSchema.optional(),
});
export type UpdateFrameDeltaCacheInput = z.infer<
	typeof UpdateFrameDeltaCacheSchema
>;

export type FrameDeltaCacheFallbackMode = 'FULL_FRAME_RECOMPUTE' | null;

export type FrameDeltaCachePayload = {
	compositionId: string;
	propAstVersion: string;
	frameHashes: string[];
	totalFrames: number;
	reusedFrames: number;
	reuseRatio: number;
	reuseSlaMet: boolean;
	r2BucketPrefix: string;
	merkleRoot: string;
	propAstLockDigest: string;
	manifestSignature: string;
	degraded: boolean;
	fallbackMode: FrameDeltaCacheFallbackMode;
};
