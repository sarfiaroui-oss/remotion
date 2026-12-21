import {z} from 'zod';

export const OpticalFlowCreateSchema = z.object({
	name: z.string().min(2).max(120),
	compositionId: z.string().min(2).max(100),
	fps: z.number().int().min(12).max(240).default(30),
	subFrameSamples: z.number().int().min(2).max(32).default(8),
	shutterAngleDeg: z.number().min(0).max(360).default(180),
	velocityBufferFormat: z.enum(['rg16f', 'rgba16f', 'rg32f']).default('rg16f'),
	gpuCostPerFrameMs: z.number().positive().max(100).default(2.4),
	edgeArtifactDetected: z.boolean().default(false),
	gpuAvailable: z.boolean().default(true),
});

export const OpticalFlowUpdateSchema = z.object({
	expectedVersion: z.number().int().positive(),
	name: z.string().min(2).max(120).optional(),
	shutterAngleDeg: z.number().min(0).max(360).optional(),
	subFrameSamples: z.number().int().min(2).max(32).optional(),
	gpuCostPerFrameMs: z.number().positive().max(100).optional(),
	edgeArtifactDetected: z.boolean().optional(),
	gpuAvailable: z.boolean().optional(),
});

export const OpticalFlowPayloadSchema = OpticalFlowCreateSchema.extend({
	effectiveShutterAngleDeg: z.number().min(0).max(360),
	artifactMitigationApplied: z.boolean(),
	renderBackend: z.enum(['wgsl_optical_flow', 'cpu_box_blur_fallback']),
	gpuCostSlaMet: z.boolean(),
	shaderPlanHash: z.string().length(64),
	wgslKernelEntry: z.string(),
	signatureHex: z.string().length(64),
	auditSummary: z.string(),
});

export type OpticalFlowCreateInput = z.infer<typeof OpticalFlowCreateSchema>;
export type OpticalFlowUpdateInput = z.infer<typeof OpticalFlowUpdateSchema>;
export type OpticalFlowPayload = z.infer<typeof OpticalFlowPayloadSchema>;
