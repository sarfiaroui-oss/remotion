import {z} from 'zod';

export const R09F48_FEATURE_ID = 'R09-F48';
export const R09F48_EVENT_TYPE =
	'com.atelier.r09.r30_slide_deck_to_video_compiler.v1';

export const SlideDeckCompileStatusSchema = z.enum([
	'COMPILED',
	'SAFE_BOX_FALLBACK',
	'ARCHIVED',
]);
export type SlideDeckCompileStatus = z.infer<
	typeof SlideDeckCompileStatusSchema
>;

export const SlideDeckLayoutModeSchema = z.enum([
	'NATIVE_AST_TSX',
	'SAFE_BOX_AUTO_FIT',
]);
export type SlideDeckLayoutMode = z.infer<typeof SlideDeckLayoutModeSchema>;

export const SlideItemSchema = z.object({
	index: z.number().int().min(0),
	title: z.string().min(1).max(200),
	durationSec: z.number().positive().max(300).default(5),
	complexLayout: z.boolean().default(false),
});
export type SlideItem = z.infer<typeof SlideItemSchema>;

export const CreateSlideDeckCompileSchema = z.object({
	deckId: z.string().min(2).max(128),
	deckAclGranted: z.boolean(),
	slides: z.array(SlideItemSchema).min(1).max(200),
	voiceoverLocale: z.string().min(2).max(16).default('en-US'),
	compileElapsedMs: z.number().nonnegative().max(600000).default(18400),
});
export type CreateSlideDeckCompileInput = z.infer<
	typeof CreateSlideDeckCompileSchema
>;

export const UpdateSlideDeckCompileSchema = z.object({
	expectedVersion: z.number().int().min(1),
	slides: z.array(SlideItemSchema).min(1).max(200).optional(),
	voiceoverLocale: z.string().min(2).max(16).optional(),
	compileElapsedMs: z.number().nonnegative().max(600000).optional(),
	status: SlideDeckCompileStatusSchema.optional(),
});
export type UpdateSlideDeckCompileInput = z.infer<
	typeof UpdateSlideDeckCompileSchema
>;

export type SlideDeckCompilePayload = {
	deckId: string;
	deckAclGranted: boolean;
	slides: SlideItem[];
	slideCount: number;
	complexSlides: number;
	totalDurationSec: number;
	voiceoverLocale: string;
	compileElapsedMs: number;
	compileSlaMet: boolean;
	layoutMode: SlideDeckLayoutMode;
	tsxBundleSha256: string;
	compilationSignature: string;
};
