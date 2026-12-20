import {z} from 'zod';

export const R09F01_EVENT_TYPE =
	'com.atelier.r09.distributed_lambda_cloudrun_render_farm.v1' as const;

export const RenderDagStageSchema = z.object({
	id: z.string().min(1).max(64),
	kind: z.enum(['bundle', 'chunk_render', 'audio_mix', 'stitch', 'publish']),
	dependsOn: z.array(z.string().min(1).max(64)).max(32),
	frameStart: z.number().int().min(0),
	frameEnd: z.number().int().min(0),
});

export const CreateRenderFarmJobInputSchema = z.object({
	compositionId: z.string().min(1).max(120),
	provider: z.enum(['aws_lambda', 'gcp_cloudrun', 'hybrid']),
	region: z.string().min(2).max(40),
	codec: z.enum(['h264', 'h265', 'vp9', 'prores']),
	totalFrames: z.number().int().min(1).max(100_000),
	framesPerChunk: z.number().int().min(1).max(5_000),
	memoryMb: z.number().int().min(512).max(10_240).default(2048),
	stages: z.array(RenderDagStageSchema).min(1).max(256),
	simulateProviderOutage: z.boolean().optional(),
});

export const UpdateRenderFarmJobInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: z
		.enum(['QUEUED', 'RUNNING', 'CHECKPOINTED', 'COMPLETED', 'FAILED'])
		.optional(),
	completedChunks: z.number().int().min(0).max(100_000).optional(),
	region: z.string().min(2).max(40).optional(),
});

export type RenderDagStage = z.infer<typeof RenderDagStageSchema>;
export type CreateRenderFarmJobInput = z.infer<
	typeof CreateRenderFarmJobInputSchema
>;
export type UpdateRenderFarmJobInput = z.infer<
	typeof UpdateRenderFarmJobInputSchema
>;

export type RenderCheckpoint = {
	stageId: string;
	chunkIndex: number;
	frameStart: number;
	frameEnd: number;
	state: 'PENDING' | 'CHECKPOINTED' | 'COMPLETED';
	digest: string;
};

export type RenderFarmPayload = {
	compositionId: string;
	provider: 'aws_lambda' | 'gcp_cloudrun' | 'hybrid';
	activeProvider:
		| 'aws_lambda'
		| 'gcp_cloudrun'
		| 'hybrid'
		| 'local_deterministic_fallback';
	region: string;
	codec: 'h264' | 'h265' | 'vp9' | 'prores';
	totalFrames: number;
	framesPerChunk: number;
	chunkCount: number;
	completedChunks: number;
	memoryMb: number;
	topologicalOrder: string[];
	checkpoints: RenderCheckpoint[];
	degraded: boolean;
	fallbackReason: string | null;
	compiledAt: string;
};
