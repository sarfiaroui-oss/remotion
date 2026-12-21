import {z} from 'zod';

export const R09F47_FEATURE_ID = 'R09-F47';
export const R09F47_EVENT_TYPE =
	'com.atelier.r09.r17_generative_b_roll_alpha_bridge.v1';

export const MatteModeSchema = z.enum([
	'WEBGPU_ALPHA',
	'LUMA_KEY',
	'DEPTH_MATTE',
]);
export type MatteMode = z.infer<typeof MatteModeSchema>;

export const ActiveSourceSchema = z.enum([
	'R17_DIFFUSION_LIVE',
	'CACHED_FALLBACK_BROLL',
]);
export type ActiveSource = z.infer<typeof ActiveSourceSchema>;

export const BrollAlphaBridgeStatusSchema = z.enum([
	'HYDRATED',
	'DEGRADED',
	'ARCHIVED',
]);
export type BrollAlphaBridgeStatus = z.infer<
	typeof BrollAlphaBridgeStatusSchema
>;

export const CreateBrollAlphaBridgeSchema = z.object({
	slotId: z.string().min(2).max(128),
	sourceClipUrl: z.string().url(),
	c2paProvenanceHash: z.string().regex(/^[0-9a-f]{64}$/i),
	matteMode: MatteModeSchema.default('WEBGPU_ALPHA'),
	hydrateLatencyMs: z.number().nonnegative().max(60000).default(850),
	simulateR17Timeout: z.boolean().default(false),
});
export type CreateBrollAlphaBridgeInput = z.infer<
	typeof CreateBrollAlphaBridgeSchema
>;

export const UpdateBrollAlphaBridgeSchema = z.object({
	expectedVersion: z.number().int().min(1),
	sourceClipUrl: z.string().url().optional(),
	c2paProvenanceHash: z
		.string()
		.regex(/^[0-9a-f]{64}$/i)
		.optional(),
	matteMode: MatteModeSchema.optional(),
	hydrateLatencyMs: z.number().nonnegative().max(60000).optional(),
	simulateR17Timeout: z.boolean().optional(),
	status: BrollAlphaBridgeStatusSchema.optional(),
});
export type UpdateBrollAlphaBridgeInput = z.infer<
	typeof UpdateBrollAlphaBridgeSchema
>;

export type BrollAlphaBridgePayload = {
	slotId: string;
	sourceClipUrl: string;
	c2paProvenanceHash: string;
	matteMode: MatteMode;
	activeSource: ActiveSource;
	hydrateLatencyMs: number;
	hydrateSlaMet: boolean;
	simulateR17Timeout: boolean;
	blendDigest: string;
	blendManifestSignature: string;
	degraded: boolean;
};
