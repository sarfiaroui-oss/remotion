import {z} from 'zod';

export const MOGRT_NEXT_PROP_KINDS = [
	'string',
	'number',
	'color',
	'boolean',
	'media',
] as const;

export const MogrtNextPropKindSchema = z.enum(MOGRT_NEXT_PROP_KINDS);
export type MogrtNextPropKind = z.infer<typeof MogrtNextPropKindSchema>;

export const MogrtNextPropSchema = z.object({
	id: z.string().trim().min(1),
	label: z.string().trim().min(1),
	kind: MogrtNextPropKindSchema,
	defaultValue: z.union([z.string(), z.number(), z.boolean()]),
	dependsOn: z.array(z.string().trim().min(1)),
});
export type MogrtNextProp = z.infer<typeof MogrtNextPropSchema>;

export const MogrtNextPreRenderCacheModeSchema = z.enum([
	'LIVE_WASM_PROXY',
	'R23_AUTO_PRERENDER_CACHE',
]);
export type MogrtNextPreRenderCacheMode = z.infer<
	typeof MogrtNextPreRenderCacheModeSchema
>;

export const CreateMogrtNextBridgeInputSchema = z.object({
	templateName: z.string().trim().min(1),
	compositionId: z.string().trim().min(1),
	targetFps: z.number().int().min(24).max(120).default(60),
	estimatedFrameRenderMs: z.number().min(0.5).max(200),
	wasmRuntimeVersion: z.string().trim().min(1).default('0.9.0'),
	props: z.array(MogrtNextPropSchema).min(1).max(64),
	r23ProjectId: z.string().trim().min(1),
});
export type CreateMogrtNextBridgeInput = z.infer<
	typeof CreateMogrtNextBridgeInputSchema
>;

export const UpdateMogrtNextBridgeInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	templateName: z.string().trim().min(1).optional(),
	targetFps: z.number().int().min(24).max(120).optional(),
	estimatedFrameRenderMs: z.number().min(0.5).max(200).optional(),
	props: z.array(MogrtNextPropSchema).min(1).max(64).optional(),
});
export type UpdateMogrtNextBridgeInput = z.infer<
	typeof UpdateMogrtNextBridgeInputSchema
>;

export type MogrtNextPackageManifest = {
	schemaVersion: 'r09-f59.v1';
	templateName: string;
	compositionId: string;
	r23ProjectId: string;
	targetFps: number;
	estimatedFrameRenderMs: number;
	frameBudgetMs: number;
	proxy60fpsSlaMet: boolean;
	preRenderCacheMode: MogrtNextPreRenderCacheMode;
	wasmRuntimeVersion: string;
	props: MogrtNextProp[];
	topologicalPropOrder: string[];
};

export type MogrtNextBridgePayload = {
	templateName: string;
	compositionId: string;
	targetFps: number;
	estimatedFrameRenderMs: number;
	frameBudgetMs: number;
	proxy60fpsSlaMet: boolean;
	preRenderCacheMode: MogrtNextPreRenderCacheMode;
	wasmRuntimeVersion: string;
	props: MogrtNextProp[];
	topologicalPropOrder: string[];
	r23ProjectId: string;
	packageDigestSha256: string;
	packageSignatureB64Url: string;
	publicKeyPem: string;
	signingKeyId: string;
};
