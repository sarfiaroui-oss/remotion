import {z} from 'zod';

export const WorkloadTypeSchema = z.enum(['2d_dom', 'webgl_3d', 'hybrid']);
export type WorkloadType = z.infer<typeof WorkloadTypeSchema>;

export const ChunkComputeTierSchema = z.enum(['arm64_graviton', 'spot_gpu']);
export type ChunkComputeTier = z.infer<typeof ChunkComputeTierSchema>;

export const ChunkExecutionStatusSchema = z.enum([
	'CHECKPOINTED',
	'RECLAIMED_RESUMED_ON_ARM64',
]);
export type ChunkExecutionStatus = z.infer<typeof ChunkExecutionStatusSchema>;

export const CreateSpotCostSchedulerInputSchema = z.object({
	jobName: z.string().min(1).max(160),
	compositionId: z.string().min(1).max(160),
	totalDurationSec: z.number().int().min(1).max(7200),
	fps: z.number().int().min(24).max(120).default(30),
	chunkDurationSec: z.number().int().min(1).max(10).default(10),
	requestedRegion: z.string().min(2).max(64),
	allowedRegions: z.array(z.string().min(2).max(64)).min(1),
	workloadType: WorkloadTypeSchema,
	onDemandGpuHourlyUsd: z.number().positive(),
	spotGpuHourlyUsd: z.number().positive(),
	arm64GravitonHourlyUsd: z.number().positive(),
	simulatedReclaimAtChunkIndex: z.number().int().min(0).optional(),
});

export const UpdateSpotCostSchedulerInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	jobName: z.string().min(1).max(160).optional(),
	compositionId: z.string().min(1).max(160).optional(),
	totalDurationSec: z.number().int().min(1).max(7200).optional(),
	fps: z.number().int().min(24).max(120).optional(),
	chunkDurationSec: z.number().int().min(1).max(10).optional(),
	requestedRegion: z.string().min(2).max(64).optional(),
	allowedRegions: z.array(z.string().min(2).max(64)).min(1).optional(),
	workloadType: WorkloadTypeSchema.optional(),
	onDemandGpuHourlyUsd: z.number().positive().optional(),
	spotGpuHourlyUsd: z.number().positive().optional(),
	arm64GravitonHourlyUsd: z.number().positive().optional(),
	simulatedReclaimAtChunkIndex: z.number().int().min(0).optional(),
});

export type CreateSpotCostSchedulerInput = z.infer<
	typeof CreateSpotCostSchedulerInputSchema
>;
export type UpdateSpotCostSchedulerInput = z.infer<
	typeof UpdateSpotCostSchedulerInputSchema
>;

export type FrameChunkCheckpoint = {
	chunkIndex: number;
	startSec: number;
	endSec: number;
	durationSec: number;
	startFrame: number;
	endFrame: number;
	frameCount: number;
	assignedTier: ChunkComputeTier;
	status: ChunkExecutionStatus;
	lostFrames: number;
	reclaimRecovered: boolean;
	checkpointDigestSha256: string;
};

export type SpotCostSchedulerPayload = {
	jobName: string;
	compositionId: string;
	totalDurationSec: number;
	fps: number;
	chunkDurationSec: number;
	requestedRegion: string;
	allowedRegions: string[];
	workloadType: WorkloadType;
	onDemandGpuHourlyUsd: number;
	spotGpuHourlyUsd: number;
	arm64GravitonHourlyUsd: number;
	simulatedReclaimAtChunkIndex: number | null;
	totalFrames: number;
	chunkCount: number;
	checkpointSlaMaxSec: number;
	checkpointSlaMet: boolean;
	regionalPinVerified: boolean;
	chunks: FrameChunkCheckpoint[];
	reclaimSimulated: boolean;
	reclaimedChunkIndex: number | null;
	reclaimFailoverCount: number;
	lostFramesTotal: number;
	lostJobRatePct: number;
	zeroLostJobsSlaMet: boolean;
	estimatedOnDemandUsd: number;
	estimatedHybridUsd: number;
	costSavingsUsd: number;
	costReductionPct: number;
	cogsSlaMet: boolean;
	schedulePlanDigestSha256: string;
	scheduleAttestationHmac: string;
};
