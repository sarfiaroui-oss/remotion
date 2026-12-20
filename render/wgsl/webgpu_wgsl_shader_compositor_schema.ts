import {z} from 'zod';

export const ShaderPassNodeSchema = z.object({
	id: z.string().min(1).max(64),
	dependsOn: z.array(z.string().min(1).max(64)).max(16).default([]),
});

export const CreateWgslCompositorSchema = z.object({
	pipelineName: z.string().min(2).max(128),
	wgslSource: z.string().min(10).max(32_000),
	passGraph: z.array(ShaderPassNodeSchema).min(1).max(32),
	resolution: z.enum(['1080p', '1440p', '4K']).default('4K'),
	targetFps: z.number().int().min(24).max(120).default(60),
	frameRenderMs: z.number().nonnegative().max(1000).default(11.4),
	simulateGpuDriverFault: z.boolean().default(false),
});

export type CreateWgslCompositorInput = z.infer<
	typeof CreateWgslCompositorSchema
>;

export const UpdateWgslCompositorSchema = z.object({
	expectedVersion: z.number().int().min(1),
	wgslSource: z.string().min(10).max(32_000).optional(),
	passGraph: z.array(ShaderPassNodeSchema).min(1).max(32).optional(),
	targetFps: z.number().int().min(24).max(120).optional(),
	frameRenderMs: z.number().nonnegative().max(1000).optional(),
	simulateGpuDriverFault: z.boolean().optional(),
	status: z.enum(['COMPILED', 'DEGRADED', 'ARCHIVED']).optional(),
});

export type UpdateWgslCompositorInput = z.infer<
	typeof UpdateWgslCompositorSchema
>;

export type WgslCompositorPayload = {
	pipelineName: string;
	wgslSource: string;
	wgslSha256: string;
	passGraph: Array<{id: string; dependsOn: string[]}>;
	topologicalOrder: string[];
	resolution: '1080p' | '1440p' | '4K';
	targetFps: number;
	frameRenderMs: number;
	fps4kSlaMet: boolean;
	rendererBackend: 'WEBGPU_WGSL' | 'CPU_SKIA_FALLBACK';
	pipelineSignature: string;
};
