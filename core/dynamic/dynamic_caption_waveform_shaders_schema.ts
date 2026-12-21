import {z} from 'zod';

export const R09F04_EVENT_TYPE =
	'com.atelier.r09.dynamic_caption_waveform_shaders.v1' as const;

export const ShaderPresetSchema = z.enum([
	'karaoke_glow',
	'kinetic_pop',
	'minimal_bar',
	'spectrum_wave',
]);

export type ShaderPreset = z.infer<typeof ShaderPresetSchema>;

export const TranscriptSegmentSchema = z.object({
	startMs: z.number().int().min(0),
	endMs: z.number().int().gt(0),
	text: z.string().trim().min(1).max(500),
	speaker: z.string().trim().min(1).max(120).nullable().default(null),
	rmsEnergy: z.number().min(0).max(1),
});

export type TranscriptSegment = z.infer<typeof TranscriptSegmentSchema>;

export const CreateCaptionShaderInputSchema = z.object({
	compositionId: z.string().trim().min(1).max(120),
	shaderPreset: ShaderPresetSchema,
	fps: z.number().int().min(1).max(120),
	segments: z.array(TranscriptSegmentSchema).min(1).max(200),
	webhookUrl: z.string().trim().min(1).max(2048).nullable().optional(),
	simulateModelTimeout: z.boolean().optional(),
});

export type CreateCaptionShaderInput = z.infer<
	typeof CreateCaptionShaderInputSchema
>;

export const UpdateCaptionShaderInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	shaderPreset: ShaderPresetSchema.optional(),
	segments: z.array(TranscriptSegmentSchema).min(1).max(200).optional(),
	webhookUrl: z.string().trim().min(1).max(2048).nullable().optional(),
});

export type UpdateCaptionShaderInput = z.infer<
	typeof UpdateCaptionShaderInputSchema
>;

export type GroundedCaptionCue = {
	cueId: string;
	sourceSegmentIndex: number;
	startMs: number;
	endMs: number;
	startFrame: number;
	endFrame: number;
	text: string;
	speaker: string | null;
	rmsEnergy: number;
	emphasisWords: string[];
	confidence: number;
	spanChecksum: string;
};

export type WaveformShaderUniforms = {
	shaderLanguage: 'wgsl' | 'glsl';
	preset: ShaderPreset;
	barCount: number;
	peakDb: number;
	accentColor: string;
	beatFrames: number[];
	smoothingFactor: number;
	energyEnvelope: number[];
	wgslUniformBlock: string;
	glslUniformBlock: string;
};

export type CaptionShaderPayload = {
	compositionId: string;
	shaderPreset: ShaderPreset;
	fps: number;
	segments: TranscriptSegment[];
	cues: GroundedCaptionCue[];
	uniforms: WaveformShaderUniforms;
	engineMode: 'hybrid_r38_structured' | 'heuristic_fallback';
	degraded: boolean;
	averageConfidence: number;
	generationLatencyMs: number;
	webhookUrl: string | null;
	webhookTargetHost: string | null;
	webhookSignatureHex: string | null;
	manifestChecksum: string;
};
