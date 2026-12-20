import {z} from 'zod';

export const R09F03_EVENT_TYPE =
	'com.atelier.r09.real_time_webgpu_preview_engine.v1';

export const PreviewPropertySchema = z.enum([
	'opacity',
	'x',
	'y',
	'scale',
	'rotation',
	'text',
	'shaderParam',
]);

export const ShaderPipelineSchema = z.enum(['webgpu_wgsl', 'webgl2_fallback']);

export const PreviewDeltaOpSchema = z.object({
	opId: z.string().min(1).max(128),
	clientId: z.string().min(1).max(128),
	lamportClock: z.number().int().min(1),
	layerId: z.string().min(1).max(128),
	property: PreviewPropertySchema,
	value: z.union([z.string(), z.number().finite(), z.boolean()]),
});

export const CreatePreviewSessionInputSchema = z.object({
	compositionId: z.string().min(1).max(120),
	width: z.number().int().min(64).max(7680),
	height: z.number().int().min(64).max(4320),
	fps: z.number().int().min(1).max(120),
	shaderPipeline: ShaderPipelineSchema,
	initialDeltas: z.array(PreviewDeltaOpSchema).max(200).default([]),
	simulateGpuFault: z.boolean().optional(),
});

export const ApplyPreviewDeltasInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	deltas: z.array(PreviewDeltaOpSchema).min(1).max(200),
	compactSnapshot: z.boolean().optional(),
});

export type PreviewProperty = z.infer<typeof PreviewPropertySchema>;
export type ShaderPipeline = z.infer<typeof ShaderPipelineSchema>;
export type PreviewDeltaOp = z.infer<typeof PreviewDeltaOpSchema>;
export type CreatePreviewSessionInput = z.infer<
	typeof CreatePreviewSessionInputSchema
>;
export type ApplyPreviewDeltasInput = z.infer<
	typeof ApplyPreviewDeltasInputSchema
>;

export type PreviewPropertyState = {
	layerId: string;
	property: PreviewProperty;
	value: string | number | boolean;
	lamportClock: number;
	clientId: string;
	opId: string;
};

export type PreviewSnapshot = {
	sessionId: string;
	compositionId: string;
	width: number;
	height: number;
	fps: number;
	requestedPipeline: ShaderPipeline;
	activeBackend: ShaderPipeline;
	degraded: boolean;
	fallbackReason: string | null;
	version: number;
	vectorClock: Record<string, number>;
	layerStates: Record<string, Record<string, string | number | boolean>>;
	appliedOpCount: number;
	snapshotChecksum: string;
	binaryFrameSummaryBase64: string;
	compactedAt: string;
};

export type PreviewSessionPayload = {
	compositionId: string;
	width: number;
	height: number;
	fps: number;
	requestedPipeline: ShaderPipeline;
	activeBackend: ShaderPipeline;
	degraded: boolean;
	fallbackReason: string | null;
	vectorClock: Record<string, number>;
	lwwRegister: Record<string, PreviewPropertyState>;
	layerStates: Record<string, Record<string, string | number | boolean>>;
	appliedOpIds: string[];
	appliedOpCount: number;
	snapshotChecksum: string;
	binaryFrameSummaryBase64: string;
	compactedAt: string;
};
