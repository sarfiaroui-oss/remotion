import {z} from 'zod';

export const DesignNodeSchema = z.object({
	nodeId: z.string().trim().min(1),
	name: z.string().trim().min(1),
	type: z.enum(['FRAME', 'TEXT', 'VECTOR', 'LOTTIE_LAYER', 'BOOLEAN_MASK']),
	width: z.number().finite().positive(),
	height: z.number().finite().positive(),
	hasComplexMask: z.boolean().default(false),
	opacity: z.number().finite().min(0).max(1).default(1),
});

export type DesignNode = z.infer<typeof DesignNodeSchema>;

export const CreateFigmaLottieTsxInputSchema = z.object({
	designTitle: z.string().trim().min(1).max(160),
	compositionId: z.string().trim().min(1).max(120),
	sourceType: z.enum(['figma', 'lottie']),
	sourceAssetUrl: z.string().trim().url().optional(),
	oauthScopes: z.array(z.string().trim().min(1)).default([]),
	nodes: z.array(DesignNodeSchema).min(1).max(256),
	targetFps: z.number().int().min(24).max(120).default(30),
	durationInFrames: z.number().int().min(30).max(36_000).default(150),
});

export type CreateFigmaLottieTsxInput = z.infer<
	typeof CreateFigmaLottieTsxInputSchema
>;

export const UpdateFigmaLottieTsxInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	designTitle: z.string().trim().min(1).max(160).optional(),
	targetFps: z.number().int().min(24).max(120).optional(),
	nodes: z.array(DesignNodeSchema).min(1).max(256).optional(),
});

export type UpdateFigmaLottieTsxInput = z.infer<
	typeof UpdateFigmaLottieTsxInputSchema
>;

export interface FigmaLottieTsxPayload {
	designTitle: string;
	compositionId: string;
	sourceType: 'figma' | 'lottie';
	sourceAssetUrl: string | null;
	oauthScopesVerified: boolean;
	totalNodes: number;
	svgRasterFallbackNodeIds: string[];
	svgRasterFallbackCount: number;
	layoutFidelityPct: number;
	fidelitySlaMet: boolean;
	targetFps: number;
	durationInFrames: number;
	generatedTypedTsx: string;
	tsxSha256Hex: string;
	transpilerSignatureHmac: string;
}
