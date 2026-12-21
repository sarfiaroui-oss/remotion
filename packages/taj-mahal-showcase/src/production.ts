import {createTikTokStyleCaptions, type Caption} from '@remotion/captions';

export type SceneTiming = {
	startFrame: number;
	frames: number;
	words: Caption[];
};
export type Production = {
	frames: number;
	scenes: SceneTiming[];
	signal: number[][] | null;
};
export type FilmProps = {
	filmId: string;
	production: Production | null;
	enhanced: boolean;
	artworkOnly?: boolean;
};

export const captionPages = (words: Caption[]) =>
	createTikTokStyleCaptions({
		captions: words,
		combineTokensWithinMilliseconds: 1120,
		breakOnSilenceAfterMilliseconds: 270,
	}).pages;

export const captionLines = (words: Caption[]) =>
	captionPages(words).map((page) =>
		page.tokens.map(({text, fromMs, toMs}, index) => ({
			text: index === 0 ? text.trimStart() : text,
			startMs: fromMs,
			endMs: toMs,
			confidence: null,
			timestampMs: null,
		})),
	);
