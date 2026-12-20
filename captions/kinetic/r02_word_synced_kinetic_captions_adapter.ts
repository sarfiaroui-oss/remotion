import {
	canonicalSha256,
	DomainHttpError,
	hmacSha256Sign,
	stableSerialize,
} from '../../core/database/r09_batch1_store';
import type {
	CreateKineticCaptionTrackInput,
	KineticCaptionTrackPayload,
} from './r02_word_synced_kinetic_captions_schema';

function solveDynamicLineBreaks(
	words: readonly {word: string}[],
	maxCharsPerLine: number,
): string[] {
	const lines: string[] = [];
	let current = '';
	for (const {word} of words) {
		if (word.length > maxCharsPerLine) {
			if (current) {
				lines.push(current);
				current = '';
			}
			for (let i = 0; i < word.length; i += maxCharsPerLine) {
				lines.push(word.slice(i, i + maxCharsPerLine));
			}
			continue;
		}
		if (!current) {
			current = word;
		} else if (current.length + 1 + word.length <= maxCharsPerLine) {
			current = `${current} ${word}`;
		} else {
			lines.push(current);
			current = word;
		}
	}
	if (current) {
		lines.push(current);
	}
	return lines;
}

export function buildKineticCaptionTrack(
	tenantId: string,
	input: CreateKineticCaptionTrackInput,
	signingSecret: string,
): {status: 'READY' | 'DRIFT_WARNING'; payload: KineticCaptionTrackPayload} {
	if (!input.voiceConsentVerified) {
		throw new DomainHttpError(
			403,
			'VOICE_CONSENT_REQUIRED',
			'R02 voice consent verification is required before generating kinetic captions',
		);
	}

	let prevStart = -1;
	for (const w of input.words) {
		if (w.endMs <= w.startMs || w.startMs < prevStart) {
			throw new DomainHttpError(
				400,
				'INVALID_WORD_TIMING',
				`Invalid word timing for "${w.word}": timestamps must be monotonically non-decreasing with endMs > startMs`,
			);
		}
		prevStart = w.startMs;
	}

	const wrappedLines = solveDynamicLineBreaks(
		input.words,
		input.maxCharsPerLine,
	);
	const syncSlaMet = input.syncDriftMs < 10;
	const status: 'READY' | 'DRIFT_WARNING' = syncSlaMet
		? 'READY'
		: 'DRIFT_WARNING';

	const canonicalTrack = {
		tenantId,
		compositionId: input.compositionId,
		locale: input.locale,
		words: input.words,
		wrappedLines,
		springStiffness: input.springStiffness,
	};
	const trackDigest = canonicalSha256(canonicalTrack);
	const trackSignature = hmacSha256Sign(
		stableSerialize(canonicalTrack),
		signingSecret,
	);

	return {
		status,
		payload: {
			compositionId: input.compositionId,
			locale: input.locale,
			voiceConsentVerified: true,
			words: input.words,
			wrappedLines,
			maxCharsPerLine: input.maxCharsPerLine,
			syncDriftMs: input.syncDriftMs,
			syncSlaMet,
			springStiffness: input.springStiffness,
			trackDigest,
			trackSignature,
		},
	};
}
