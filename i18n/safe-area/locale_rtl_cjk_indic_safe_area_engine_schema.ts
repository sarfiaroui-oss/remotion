import {z} from 'zod';

export const DATA_RESIDENCY_REGIONS = [
	'EU',
	'US',
	'APAC',
	'IN',
	'MENA',
	'GLOBAL',
] as const;

export const DataResidencyRegionSchema = z.enum(DATA_RESIDENCY_REGIONS);
export type DataResidencyRegion = z.infer<typeof DataResidencyRegionSchema>;

export const LOCALE_SCRIPTS = [
	'RTL_ARABIC',
	'RTL_HEBREW',
	'CJK',
	'INDIC',
	'LATIN',
	'OTHER',
] as const;

export const LocaleScriptSchema = z.enum(LOCALE_SCRIPTS);
export type LocaleScript = z.infer<typeof LocaleScriptSchema>;

export const BidiDirectionSchema = z.enum(['rtl', 'ltr']);
export type BidiDirection = z.infer<typeof BidiDirectionSchema>;

const BCP47_LOCALE_REGEX =
	/^[a-zA-Z]{2,3}(?:-[a-zA-Z]{4})?(?:-(?:[a-zA-Z]{2}|\d{3}))?(?:-[a-zA-Z0-9]{5,8})*$/;

export const Bcp47LocaleSchema = z
	.string()
	.trim()
	.min(2)
	.max(35)
	.regex(BCP47_LOCALE_REGEX, 'Locale must be a valid BCP-47 tag');

export const CreateLocaleSafeAreaInputSchema = z.object({
	compositionId: z.string().trim().min(1).max(128),
	title: z.string().trim().min(1).max(200),
	locales: z.array(Bcp47LocaleSchema).min(1).max(120),
	sampleText: z.string().min(1).max(2000),
	containerWidthPx: z.number().int().min(240).max(7680),
	containerHeightPx: z.number().int().min(240).max(4320),
	baseFontSizePx: z.number().min(10).max(200),
	minFontSizePx: z.number().min(8).max(100),
	dataResidencyRegion: DataResidencyRegionSchema,
	allowRareGlyphFallback: z.boolean().default(true),
	externalTranslationRegion: DataResidencyRegionSchema.optional(),
});

export type CreateLocaleSafeAreaInput = z.infer<
	typeof CreateLocaleSafeAreaInputSchema
>;

export const UpdateLocaleSafeAreaInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	title: z.string().trim().min(1).max(200).optional(),
	locales: z.array(Bcp47LocaleSchema).min(1).max(120).optional(),
	sampleText: z.string().min(1).max(2000).optional(),
	baseFontSizePx: z.number().min(10).max(200).optional(),
	dataResidencyRegion: DataResidencyRegionSchema.optional(),
	externalTranslationRegion: DataResidencyRegionSchema.optional(),
});

export type UpdateLocaleSafeAreaInput = z.infer<
	typeof UpdateLocaleSafeAreaInputSchema
>;

export type LocaleScriptAndBidi = {
	direction: BidiDirection;
	script: LocaleScript;
	lineHeightMultiplier: number;
	fontStack: string[];
	notoFallbackBundle: string | null;
};

export type LocaleSafeAreaMarginsPx = {
	topPx: number;
	rightPx: number;
	bottomPx: number;
	leftPx: number;
};

export type LocaleSafeAreaResult = {
	locale: string;
	normalizedLocale: string;
	direction: BidiDirection;
	script: LocaleScript;
	bidiEngine: 'HARFBUZZ_ICU';
	lineHeightMultiplier: number;
	fontStack: string[];
	notoFallbackBundle: string | null;
	rareGlyphFallbackApplied: boolean;
	safeAreaMarginsPx: LocaleSafeAreaMarginsPx;
	usableWidthPx: number;
	usableHeightPx: number;
	fontScaleFactor: number;
	resolvedFontSizePx: number;
	resolvedLineHeightPx: number;
	estimatedLineCount: number;
	charsPerLine: number;
	overflowCount: number;
};

export type LocaleSafeAreaPayload = {
	compositionId: string;
	title: string;
	locales: string[];
	sampleText: string;
	containerWidthPx: number;
	containerHeightPx: number;
	baseFontSizePx: number;
	minFontSizePx: number;
	dataResidencyRegion: DataResidencyRegion;
	allowRareGlyphFallback: boolean;
	externalTranslationRegion?: DataResidencyRegion;
	hasRareUnicodeGlyphs: boolean;
	overflowCount: number;
	rareGlyphBundleCount: number;
	localeResults: LocaleSafeAreaResult[];
	safeAreaManifestHash: string;
	manifestSignature: string;
};
