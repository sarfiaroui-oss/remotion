import {
	canonicalSha256,
	DomainHttpError,
	hmacSha256Sign,
} from '../../core/database/r09_batch1_store';
import type {
	CaptionCue,
	Cea608CueBlock,
	CreateWcagCaptionsInput,
	ResolvedAudioDescriptionCue,
	WcagCaptionsPayload,
} from './wcag_audio_desc_cea608_webvtt_schema';

const CEA608_MAX_CHARS_PER_LINE = 32;
const AUTO_DUCK_DB = -12;

function formatVttTimestamp(ms: number): string {
	const clamped = Math.max(0, Math.floor(ms));
	const hours = Math.floor(clamped / 3_600_000);
	const minutes = Math.floor((clamped % 3_600_000) / 60_000);
	const seconds = Math.floor((clamped % 60_000) / 1_000);
	const millis = clamped % 1_000;
	return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

export function wrapCea608Lines(
	rawText: string,
	maxChars = CEA608_MAX_CHARS_PER_LINE,
): string[] {
	const normalized = rawText.replace(/\s+/g, ' ').trim();
	if (normalized.length === 0) {
		return [];
	}

	const words = normalized.split(' ');
	const lines: string[] = [];
	let current = '';

	for (const word of words) {
		if (word.length > maxChars) {
			if (current.length > 0) {
				lines.push(current);
				current = '';
			}
			for (let i = 0; i < word.length; i += maxChars) {
				lines.push(word.slice(i, i + maxChars));
			}
			continue;
		}

		if (current.length === 0) {
			current = word;
		} else if (current.length + 1 + word.length <= maxChars) {
			current = `${current} ${word}`;
		} else {
			lines.push(current);
			current = word;
		}
	}

	if (current.length > 0) {
		lines.push(current);
	}

	return lines;
}

function buildWebVtt(captions: CaptionCue[]): string {
	const blocks = captions.map((cue, idx) => {
		const cueBody = cue.speaker ? `<v ${cue.speaker}>${cue.text}` : cue.text;
		return `${idx + 1}\n${formatVttTimestamp(cue.startMs)} --> ${formatVttTimestamp(cue.endMs)}\n${cueBody}`;
	});
	return `WEBVTT\n\n${blocks.join('\n\n')}\n`;
}

export function compileWcagCaptionsAndAudioDesc(
	tenantId: string,
	input: CreateWcagCaptionsInput,
	signingSecret: string,
): WcagCaptionsPayload {
	for (let i = 0; i < input.captions.length; i++) {
		const cue = input.captions[i]!;
		if (cue.endMs <= cue.startMs) {
			throw new DomainHttpError(
				400,
				'INVALID_CUE_TIMING',
				`Caption cue ${i} has invalid timing: endMs (${cue.endMs}) must be greater than startMs (${cue.startMs})`,
				{
					cueType: 'caption',
					cueIndex: i,
					startMs: cue.startMs,
					endMs: cue.endMs,
				},
			);
		}
	}

	for (let i = 0; i < input.audioDescriptions.length; i++) {
		const ad = input.audioDescriptions[i]!;
		if (ad.endMs <= ad.startMs) {
			throw new DomainHttpError(
				400,
				'INVALID_CUE_TIMING',
				`Audio description cue ${i} has invalid timing: endMs (${ad.endMs}) must be greater than startMs (${ad.startMs})`,
				{
					cueType: 'audioDescription',
					cueIndex: i,
					startMs: ad.startMs,
					endMs: ad.endMs,
				},
			);
		}
	}

	const sortedCaptions = [...input.captions].sort(
		(a, b) => a.startMs - b.startMs || a.endMs - b.endMs,
	);
	const sortedAudioDescriptions = [...input.audioDescriptions].sort(
		(a, b) => a.startMs - b.startMs || a.endMs - b.endMs,
	);

	const cea608Blocks: Cea608CueBlock[] = sortedCaptions.map((cue) => {
		const displayText = cue.speaker ? `${cue.speaker}: ${cue.text}` : cue.text;
		return {
			startMs: cue.startMs,
			endMs: cue.endMs,
			lines: wrapCea608Lines(displayText, CEA608_MAX_CHARS_PER_LINE),
		};
	});

	const webVttContent = buildWebVtt(sortedCaptions);
	const vttValid =
		webVttContent.startsWith('WEBVTT\n\n') && sortedCaptions.length > 0;
	const cea608Valid = cea608Blocks.every(
		(block) =>
			block.lines.length > 0 &&
			block.lines.every((line) => line.length <= CEA608_MAX_CHARS_PER_LINE),
	);

	let timingClashesDetected = 0;
	const resolvedAudioDescriptions: ResolvedAudioDescriptionCue[] = [];

	for (let i = 0; i < sortedAudioDescriptions.length; i++) {
		const ad = sortedAudioDescriptions[i]!;
		const directOverlaps = sortedCaptions.filter(
			(cap) => ad.startMs < cap.endMs && ad.endMs > cap.startMs,
		);

		if (directOverlaps.length === 0) {
			resolvedAudioDescriptions.push({
				originalStartMs: ad.startMs,
				originalEndMs: ad.endMs,
				startMs: ad.startMs,
				endMs: ad.endMs,
				text: ad.text,
				duckingDb: 0,
				timingClashAutoDucked: false,
				clashedWithCount: 0,
			});
			continue;
		}

		timingClashesDetected += 1;
		if (!input.enableAutoDuckingVoGap) {
			throw new DomainHttpError(
				400,
				'AUDIO_DESCRIPTION_TIMING_CLASH',
				`Audio description cue ${i} (${ad.startMs}ms-${ad.endMs}ms) overlaps ${directOverlaps.length} primary caption cue(s)`,
				{
					cueIndex: i,
					startMs: ad.startMs,
					endMs: ad.endMs,
					clashedWithCount: directOverlaps.length,
				},
			);
		}

		const durationMs = ad.endMs - ad.startMs;
		let shiftedStartMs = Math.max(...directOverlaps.map((c) => c.endMs));
		let shiftedEndMs = shiftedStartMs + durationMs;

		for (const cap of sortedCaptions) {
			if (shiftedStartMs < cap.endMs && shiftedEndMs > cap.startMs) {
				shiftedStartMs = cap.endMs;
				shiftedEndMs = shiftedStartMs + durationMs;
			}
		}

		resolvedAudioDescriptions.push({
			originalStartMs: ad.startMs,
			originalEndMs: ad.endMs,
			startMs: shiftedStartMs,
			endMs: shiftedEndMs,
			text: ad.text,
			duckingDb: AUTO_DUCK_DB,
			timingClashAutoDucked: true,
			clashedWithCount: directOverlaps.length,
		});
	}

	const timingClashAutoDucked =
		timingClashesDetected > 0 && input.enableAutoDuckingVoGap;
	const duckingDb = timingClashAutoDucked ? AUTO_DUCK_DB : 0;
	const wcagCompliant =
		vttValid &&
		cea608Valid &&
		(timingClashesDetected === 0 || timingClashAutoDucked);

	const bundleSha256Hex = canonicalSha256({
		compositionId: input.compositionId,
		languageCode: input.languageCode,
		wcagLevel: input.wcagLevel,
		webVttContent,
		cea608Blocks,
		resolvedAudioDescriptions,
	});
	const wcagSignatureHmac = hmacSha256Sign(
		`r09-f68:${tenantId}:${input.compositionId}:${bundleSha256Hex}:${input.wcagLevel}`,
		signingSecret,
	);

	return {
		title: input.title,
		compositionId: input.compositionId,
		languageCode: input.languageCode,
		wcagLevel: input.wcagLevel,
		enableAutoDuckingVoGap: input.enableAutoDuckingVoGap,
		captions: sortedCaptions,
		audioDescriptions: sortedAudioDescriptions,
		resolvedAudioDescriptions,
		timingClashesDetected,
		timingClashAutoDucked,
		duckingDb,
		webVttContent,
		cea608Blocks,
		vttValid,
		cea608Valid,
		wcagCompliant,
		bundleSha256Hex,
		wcagSignatureHmac,
	};
}
