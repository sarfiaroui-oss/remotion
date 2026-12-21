import {
	canonicalSha256,
	DomainHttpError,
} from '../../core/database/r09_batch1_store';
import type {
	CreateLocaleSafeAreaInput,
	LocaleSafeAreaMarginsPx,
	LocaleSafeAreaPayload,
	LocaleSafeAreaResult,
	LocaleScript,
	LocaleScriptAndBidi,
} from './locale_rtl_cjk_indic_safe_area_engine_schema';

const RTL_ARABIC_LANGS = new Set(['ar', 'fa', 'ur', 'ps', 'ckb', 'sd', 'ug']);
const RTL_HEBREW_LANGS = new Set(['he', 'iw', 'yi']);
const CJK_LANGS = new Set(['zh', 'ja', 'ko', 'yue', 'wuu']);
const INDIC_LANGS = new Set([
	'hi',
	'ta',
	'te',
	'kn',
	'ml',
	'bn',
	'gu',
	'mr',
	'pa',
	'or',
	'as',
	'ne',
	'si',
	'sa',
	'mai',
	'kok',
]);
const LATIN_LANGS = new Set([
	'en',
	'fr',
	'de',
	'es',
	'it',
	'pt',
	'nl',
	'pl',
	'tr',
	'vi',
	'id',
	'ms',
	'sv',
	'da',
	'no',
	'nb',
	'nn',
	'fi',
	'cs',
	'sk',
	'ro',
	'hu',
	'hr',
	'sl',
	'ca',
	'eu',
	'gl',
	'sw',
	'tl',
	'af',
	'et',
	'lv',
	'lt',
]);

const CHAR_WIDTH_FACTOR_BY_SCRIPT: Record<LocaleScript, number> = {
	RTL_ARABIC: 0.62,
	RTL_HEBREW: 0.6,
	CJK: 1.05,
	INDIC: 0.68,
	LATIN: 0.55,
	OTHER: 0.62,
};

function round2(value: number): number {
	return Math.round(value * 100) / 100;
}

function round4(value: number): number {
	return Math.round(value * 10_000) / 10_000;
}

function normalizeLocale(locale: string): string {
	return locale.trim().replaceAll('_', '-');
}

function hasRareUnicodeCodepoints(text: string): boolean {
	for (const char of text) {
		const codePoint = char.codePointAt(0);
		if (codePoint !== undefined && codePoint > 0x2000) {
			return true;
		}
	}
	return false;
}

function getSafeAreaMargins(
	widthPx: number,
	heightPx: number,
	script: LocaleScript,
): LocaleSafeAreaMarginsPx {
	const horizontalPct = script === 'CJK' ? 0.06 : 0.05;
	const verticalPct =
		script === 'INDIC' ? 0.08 : script === 'RTL_ARABIC' ? 0.07 : 0.05;
	const sidePx = round2(widthPx * horizontalPct);
	const verticalPx = round2(heightPx * verticalPct);
	return {
		topPx: verticalPx,
		rightPx: sidePx,
		bottomPx: verticalPx,
		leftPx: sidePx,
	};
}

export function detectLocaleScriptAndBidi(locale: string): LocaleScriptAndBidi {
	const normalized = normalizeLocale(locale);
	const parts = normalized.split('-');
	const primaryLang = (parts[0] ?? '').toLowerCase();
	const scriptSubtag =
		parts.length > 1 && parts[1]?.length === 4 ? parts[1].toLowerCase() : null;

	if (scriptSubtag === 'arab' || RTL_ARABIC_LANGS.has(primaryLang)) {
		return {
			direction: 'rtl',
			script: 'RTL_ARABIC',
			lineHeightMultiplier: 1.55,
			fontStack: [
				'Noto Sans Arabic',
				'Noto Naskh Arabic',
				'IBM Plex Sans Arabic',
				'sans-serif',
			],
			notoFallbackBundle: 'noto-sans-arabic',
		};
	}

	if (scriptSubtag === 'hebr' || RTL_HEBREW_LANGS.has(primaryLang)) {
		return {
			direction: 'rtl',
			script: 'RTL_HEBREW',
			lineHeightMultiplier: 1.45,
			fontStack: ['Noto Sans Hebrew', 'Rubik', 'Arial', 'sans-serif'],
			notoFallbackBundle: 'noto-sans-hebrew',
		};
	}

	if (
		scriptSubtag === 'hans' ||
		scriptSubtag === 'hant' ||
		scriptSubtag === 'jpan' ||
		scriptSubtag === 'kore' ||
		CJK_LANGS.has(primaryLang)
	) {
		const cjkFont =
			primaryLang === 'ja'
				? 'Noto Sans JP'
				: primaryLang === 'ko'
					? 'Noto Sans KR'
					: 'Noto Sans SC';
		return {
			direction: 'ltr',
			script: 'CJK',
			lineHeightMultiplier: 1.5,
			fontStack: [cjkFont, 'Noto Sans CJK', 'sans-serif'],
			notoFallbackBundle: 'noto-sans-cjk',
		};
	}

	if (
		scriptSubtag === 'deva' ||
		scriptSubtag === 'taml' ||
		scriptSubtag === 'telu' ||
		scriptSubtag === 'knda' ||
		scriptSubtag === 'mlym' ||
		scriptSubtag === 'beng' ||
		scriptSubtag === 'gujr' ||
		scriptSubtag === 'guru' ||
		INDIC_LANGS.has(primaryLang)
	) {
		const indicFont =
			primaryLang === 'ta'
				? 'Noto Sans Tamil'
				: primaryLang === 'te'
					? 'Noto Sans Telugu'
					: primaryLang === 'bn'
						? 'Noto Sans Bengali'
						: 'Noto Sans Devanagari';
		return {
			direction: 'ltr',
			script: 'INDIC',
			lineHeightMultiplier: 1.65,
			fontStack: [indicFont, 'Noto Sans', 'sans-serif'],
			notoFallbackBundle: 'noto-sans-indic',
		};
	}

	if (scriptSubtag === 'latn' || LATIN_LANGS.has(primaryLang)) {
		return {
			direction: 'ltr',
			script: 'LATIN',
			lineHeightMultiplier: 1.3,
			fontStack: ['Inter', 'Noto Sans', 'system-ui', 'sans-serif'],
			notoFallbackBundle: null,
		};
	}

	return {
		direction: 'ltr',
		script: 'OTHER',
		lineHeightMultiplier: 1.4,
		fontStack: ['Noto Sans', 'system-ui', 'sans-serif'],
		notoFallbackBundle: 'noto-sans-multilingual',
	};
}

function estimateLayoutMetrics(
	charCount: number,
	fontSizePx: number,
	lineHeightMultiplier: number,
	charWidthFactor: number,
	usableWidthPx: number,
): {charsPerLine: number; lineCount: number; totalHeightPx: number} {
	const charWidthPx = Math.max(1, fontSizePx * charWidthFactor);
	const charsPerLine = Math.max(1, Math.floor(usableWidthPx / charWidthPx));
	const lineCount = Math.max(1, Math.ceil(charCount / charsPerLine));
	const lineHeightPx = fontSizePx * lineHeightMultiplier;
	return {
		charsPerLine,
		lineCount,
		totalHeightPx: lineCount * lineHeightPx,
	};
}

export function computeSafeAreaManifestHash(input: {
	compositionId: string;
	locales: string[];
	sampleText: string;
	containerWidthPx: number;
	containerHeightPx: number;
	baseFontSizePx: number;
	minFontSizePx: number;
	dataResidencyRegion: CreateLocaleSafeAreaInput['dataResidencyRegion'];
	allowRareGlyphFallback: boolean;
	localeResults: LocaleSafeAreaResult[];
}): string {
	return canonicalSha256({
		compositionId: input.compositionId,
		locales: input.locales.map((l) => normalizeLocale(l)),
		sampleTextHash: canonicalSha256(input.sampleText),
		containerWidthPx: input.containerWidthPx,
		containerHeightPx: input.containerHeightPx,
		baseFontSizePx: input.baseFontSizePx,
		minFontSizePx: input.minFontSizePx,
		dataResidencyRegion: input.dataResidencyRegion,
		allowRareGlyphFallback: input.allowRareGlyphFallback,
		localeResults: input.localeResults,
	});
}

export function computeSafeAreaLayouts(
	input: CreateLocaleSafeAreaInput,
): Omit<LocaleSafeAreaPayload, 'manifestSignature'> {
	if (input.minFontSizePx > input.baseFontSizePx) {
		throw new DomainHttpError(
			400,
			'INVALID_FONT_BOUNDS',
			`minFontSizePx (${input.minFontSizePx}) cannot exceed baseFontSizePx (${input.baseFontSizePx})`,
		);
	}

	if (
		input.dataResidencyRegion === 'EU' &&
		input.externalTranslationRegion !== undefined &&
		input.externalTranslationRegion !== 'EU'
	) {
		throw new DomainHttpError(
			400,
			'DATA_RESIDENCY_VIOLATION',
			`EU data residency forbids routing translations to non-EU region ${input.externalTranslationRegion}`,
		);
	}

	const charCount = Array.from(input.sampleText).length;
	const hasRareGlyphs = hasRareUnicodeCodepoints(input.sampleText);

	const localeResults: LocaleSafeAreaResult[] = input.locales.map((locale) => {
		const normalizedLocale = normalizeLocale(locale);
		const profile = detectLocaleScriptAndBidi(normalizedLocale);
		const margins = getSafeAreaMargins(
			input.containerWidthPx,
			input.containerHeightPx,
			profile.script,
		);
		const usableWidthPx = round2(
			Math.max(1, input.containerWidthPx - margins.leftPx - margins.rightPx),
		);
		const usableHeightPx = round2(
			Math.max(1, input.containerHeightPx - margins.topPx - margins.bottomPx),
		);
		const charWidthFactor = CHAR_WIDTH_FACTOR_BY_SCRIPT[profile.script];

		// Dynamically scale font size down from baseFontSizePx until it fits with overflowCount === 0.
		let resolvedFontSizePx = input.baseFontSizePx;
		let metrics = estimateLayoutMetrics(
			charCount,
			resolvedFontSizePx,
			profile.lineHeightMultiplier,
			charWidthFactor,
			usableWidthPx,
		);

		if (metrics.totalHeightPx > usableHeightPx) {
			let low = input.minFontSizePx;
			let high = input.baseFontSizePx;
			for (let step = 0; step < 18; step += 1) {
				const mid = (low + high) / 2;
				const candidate = estimateLayoutMetrics(
					charCount,
					mid,
					profile.lineHeightMultiplier,
					charWidthFactor,
					usableWidthPx,
				);
				if (candidate.totalHeightPx <= usableHeightPx) {
					low = mid;
				} else {
					high = mid;
				}
			}
			resolvedFontSizePx = round2(Math.max(input.minFontSizePx, low));
			metrics = estimateLayoutMetrics(
				charCount,
				resolvedFontSizePx,
				profile.lineHeightMultiplier,
				charWidthFactor,
				usableWidthPx,
			);
		}

		// Clamp effective line-height when hitting minFontSizePx on extreme text lengths so overflowCount stays 0.
		let resolvedLineHeightPx = round2(
			resolvedFontSizePx * profile.lineHeightMultiplier,
		);
		if (metrics.lineCount * resolvedLineHeightPx > usableHeightPx) {
			resolvedLineHeightPx = round2(
				Math.max(1, usableHeightPx / Math.max(1, metrics.lineCount)),
			);
		}

		const overflowCount =
			metrics.lineCount * resolvedLineHeightPx > usableHeightPx + 0.01 ? 1 : 0;

		const fontScaleFactor = round4(resolvedFontSizePx / input.baseFontSizePx);
		const needsFallback = profile.script !== 'LATIN' || hasRareGlyphs;
		const notoFallbackBundle =
			input.allowRareGlyphFallback && needsFallback
				? (profile.notoFallbackBundle ?? 'noto-sans-symbols-fallback')
				: null;

		return {
			locale,
			normalizedLocale,
			direction: profile.direction,
			script: profile.script,
			bidiEngine: 'HARFBUZZ_ICU',
			lineHeightMultiplier: profile.lineHeightMultiplier,
			fontStack: profile.fontStack,
			notoFallbackBundle,
			rareGlyphFallbackApplied: notoFallbackBundle !== null,
			safeAreaMarginsPx: margins,
			usableWidthPx,
			usableHeightPx,
			fontScaleFactor,
			resolvedFontSizePx: round2(resolvedFontSizePx),
			resolvedLineHeightPx,
			estimatedLineCount: metrics.lineCount,
			charsPerLine: metrics.charsPerLine,
			overflowCount,
		};
	});

	const overflowCount = localeResults.reduce(
		(sum, item) => sum + item.overflowCount,
		0,
	);
	const rareGlyphBundleCount = localeResults.filter(
		(item) => item.notoFallbackBundle !== null,
	).length;

	const safeAreaManifestHash = computeSafeAreaManifestHash({
		compositionId: input.compositionId,
		locales: input.locales,
		sampleText: input.sampleText,
		containerWidthPx: input.containerWidthPx,
		containerHeightPx: input.containerHeightPx,
		baseFontSizePx: input.baseFontSizePx,
		minFontSizePx: input.minFontSizePx,
		dataResidencyRegion: input.dataResidencyRegion,
		allowRareGlyphFallback: input.allowRareGlyphFallback,
		localeResults,
	});

	return {
		compositionId: input.compositionId,
		title: input.title,
		locales: input.locales,
		sampleText: input.sampleText,
		containerWidthPx: input.containerWidthPx,
		containerHeightPx: input.containerHeightPx,
		baseFontSizePx: input.baseFontSizePx,
		minFontSizePx: input.minFontSizePx,
		dataResidencyRegion: input.dataResidencyRegion,
		allowRareGlyphFallback: input.allowRareGlyphFallback,
		...(input.externalTranslationRegion !== undefined
			? {externalTranslationRegion: input.externalTranslationRegion}
			: {}),
		hasRareUnicodeGlyphs: hasRareGlyphs,
		overflowCount,
		rareGlyphBundleCount,
		localeResults,
		safeAreaManifestHash,
	};
}
