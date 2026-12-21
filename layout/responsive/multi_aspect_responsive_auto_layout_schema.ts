import {z} from 'zod';

export const TARGET_ASPECT_RATIOS = [
	'16:9',
	'9:16',
	'1:1',
	'4:5',
	'21:9',
] as const;

export const TargetAspectRatioSchema = z.enum(TARGET_ASPECT_RATIOS);
export type TargetAspectRatio = z.infer<typeof TargetAspectRatioSchema>;

export const SafeZoneMarginsSchema = z
	.object({
		topPct: z.number().min(0).max(40),
		rightPct: z.number().min(0).max(40),
		bottomPct: z.number().min(0).max(40),
		leftPct: z.number().min(0).max(40),
	})
	.refine((m) => m.topPct + m.bottomPct < 90 && m.leftPct + m.rightPct < 90, {
		message:
			'Safe-zone margins must leave at least 10% usable width and height',
	});
export type SafeZoneMargins = z.infer<typeof SafeZoneMarginsSchema>;

export const LayoutBoxSchema = z.object({
	id: z.string().trim().min(1).max(64),
	kind: z.enum(['text', 'media']),
	priority: z.number().int().min(1).max(100),
	content: z.string().max(2000).optional(),
	textLength: z.number().int().min(0).max(2000).optional(),
	minFontPx: z.number().min(8).max(200).optional(),
	preferredFontPx: z.number().min(8).max(300).optional(),
	maxLines: z.number().int().min(1).max(20).optional(),
	minHeightPct: z.number().min(1).max(100).optional(),
	preferredWidthPct: z.number().min(1).max(100).default(100),
});
export type LayoutBoxInput = z.infer<typeof LayoutBoxSchema>;

export const AspectBreakpointSchema = z.object({
	aspectRatio: TargetAspectRatioSchema,
	widthPx: z.number().int().min(160).max(7680),
	heightPx: z.number().int().min(160).max(7680),
	safeZone: SafeZoneMarginsSchema.optional(),
	gapPx: z.number().min(0).max(200).default(16),
	direction: z.enum(['vertical', 'horizontal']).default('vertical'),
});
export type AspectBreakpointInput = z.infer<typeof AspectBreakpointSchema>;

export const ResponsiveAutoLayoutStatusSchema = z.enum([
	'DRAFT',
	'ACTIVE',
	'VERIFIED',
]);
export type ResponsiveAutoLayoutStatus = z.infer<
	typeof ResponsiveAutoLayoutStatusSchema
>;

export const CreateResponsiveAutoLayoutSchema = z
	.object({
		compositionId: z.string().trim().min(1).max(128),
		title: z.string().trim().min(1).max(200),
		targetAspects: z.array(TargetAspectRatioSchema).min(1).max(5),
		defaultSafeZone: SafeZoneMarginsSchema,
		boxes: z.array(LayoutBoxSchema).min(1).max(64),
		breakpoints: z.array(AspectBreakpointSchema).max(5).optional(),
		status: ResponsiveAutoLayoutStatusSchema.default('VERIFIED'),
	})
	.superRefine((data, ctx) => {
		const aspectSet = new Set<string>();
		for (const ratio of data.targetAspects) {
			if (aspectSet.has(ratio)) {
				ctx.addIssue({
					code: z.ZodIssueCode.custom,
					message: `Duplicate target aspect ratio: ${ratio}`,
					path: ['targetAspects'],
				});
			}
			aspectSet.add(ratio);
		}

		const boxIds = new Set<string>();
		for (const box of data.boxes) {
			if (boxIds.has(box.id)) {
				ctx.addIssue({
					code: z.ZodIssueCode.custom,
					message: `Duplicate layout box id: ${box.id}`,
					path: ['boxes'],
				});
			}
			boxIds.add(box.id);

			if (
				box.minFontPx !== undefined &&
				box.preferredFontPx !== undefined &&
				box.minFontPx > box.preferredFontPx
			) {
				ctx.addIssue({
					code: z.ZodIssueCode.custom,
					message: `Box ${box.id}: minFontPx cannot exceed preferredFontPx`,
					path: ['boxes'],
				});
			}
		}
	});
export type CreateResponsiveAutoLayoutInput = z.infer<
	typeof CreateResponsiveAutoLayoutSchema
>;

export const UpdateResponsiveAutoLayoutSchema = z.object({
	expectedVersion: z.number().int().min(1),
	title: z.string().trim().min(1).max(200).optional(),
	targetAspects: z.array(TargetAspectRatioSchema).min(1).max(5).optional(),
	defaultSafeZone: SafeZoneMarginsSchema.optional(),
	boxes: z.array(LayoutBoxSchema).min(1).max(64).optional(),
	breakpoints: z.array(AspectBreakpointSchema).max(5).optional(),
	status: ResponsiveAutoLayoutStatusSchema.optional(),
});
export type UpdateResponsiveAutoLayoutInput = z.infer<
	typeof UpdateResponsiveAutoLayoutSchema
>;

export type SolvedBox = {
	id: string;
	kind: 'text' | 'media';
	priority: number;
	xPx: number;
	yPx: number;
	widthPx: number;
	heightPx: number;
	fontPx: number | null;
	lineCount: number;
	clipped: boolean;
	clippedReason: string | null;
};

export type SafeZoneRectPx = {
	xPx: number;
	yPx: number;
	widthPx: number;
	heightPx: number;
};

export type SolvedAspectLayout = {
	aspectRatio: TargetAspectRatio;
	widthPx: number;
	heightPx: number;
	direction: 'vertical' | 'horizontal';
	gapPx: number;
	safeZone: SafeZoneMargins;
	safeZoneRectPx: SafeZoneRectPx;
	cssVars: Record<string, string>;
	boxes: SolvedBox[];
	clippedBoxCount: number;
};

export type ResponsiveAutoLayoutPayload = {
	compositionId: string;
	title: string;
	targetAspects: TargetAspectRatio[];
	defaultSafeZone: SafeZoneMargins;
	boxes: LayoutBoxInput[];
	breakpoints: AspectBreakpointInput[];
	solvedLayouts: SolvedAspectLayout[];
	clippedBoxCount: number;
	solverVersion: 'r09-f53-v1';
	layoutManifestHash: string;
	layoutManifestSignature: string;
};
