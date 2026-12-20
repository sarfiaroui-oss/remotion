import {z} from 'zod';

export const LayoutQaSignalSchema = z.object({
	textOverflowDetected: z.boolean().default(false),
	clippedElementsCount: z.number().int().min(0).default(0),
	contrastRatio: z.number().finite().min(1).max(21).default(7.5),
});

export type LayoutQaSignal = z.infer<typeof LayoutQaSignalSchema>;

export const CreatePromptTsxInputSchema = z.object({
	title: z.string().trim().min(1).max(160),
	compositionId: z.string().trim().min(1).max(120),
	naturalLanguagePrompt: z.string().trim().min(8).max(4000),
	candidateTsxSource: z.string().trim().min(20).max(50_000),
	fps: z.number().int().min(24).max(120).default(30),
	width: z.number().int().min(640).max(3840).default(1920),
	height: z.number().int().min(640).max(3840).default(1080),
	durationInFrames: z.number().int().min(30).max(36_000).default(180),
	layoutQaSignal: LayoutQaSignalSchema.default({
		textOverflowDetected: false,
		clippedElementsCount: 0,
		contrastRatio: 7.5,
	}),
	enableVisionQaAutoRepair: z.boolean().default(true),
});

export type CreatePromptTsxInput = z.infer<typeof CreatePromptTsxInputSchema>;

export const UpdatePromptTsxInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	title: z.string().trim().min(1).max(160).optional(),
	candidateTsxSource: z.string().trim().min(20).max(50_000).optional(),
	layoutQaSignal: LayoutQaSignalSchema.optional(),
	enableVisionQaAutoRepair: z.boolean().optional(),
});

export type UpdatePromptTsxInput = z.infer<typeof UpdatePromptTsxInputSchema>;

export interface PromptTsxCompilerPayload {
	title: string;
	compositionId: string;
	naturalLanguagePrompt: string;
	fps: number;
	width: number;
	height: number;
	durationInFrames: number;
	sandboxAstPassed: boolean;
	blockedPatternsFound: string[];
	oneShotValidTsx: boolean;
	visionQaAutoRepaired: boolean;
	initialLayoutQaScore: number;
	finalLayoutQaScore: number;
	repairActionsApplied: string[];
	validatedTsxSource: string;
	tsxSha256Hex: string;
	compilerSignatureHmac: string;
}
