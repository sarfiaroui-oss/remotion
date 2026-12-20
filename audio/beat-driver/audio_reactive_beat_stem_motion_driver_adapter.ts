import {
	canonicalSha256,
	DomainHttpError,
	hmacSha256Sign,
} from '../../core/database/r09_batch1_store';
import {
	type BeatFrameAlignment,
	type BeatMotionDriverPayload,
	type CreateBeatMotionDriverInput,
	type DominantStemSegment,
	type FallbackMode,
	isCloudAudioUri,
	isLocalAudioUri,
	type StemEnvelopes,
	type StemName,
	type TsxSpringDriverEnvelope,
	type TsxSpringKeyframe,
} from './audio_reactive_beat_stem_motion_driver_schema';

const DEFAULT_FALLBACK_BPM = 120;
const BEAT_FRAME_LOCK_SLA_MS = 5;
const STEM_TIE_BREAK_ORDER: readonly StemName[] = [
	'drums',
	'bass',
	'vocals',
	'other',
];

function round3(value: number): number {
	return Math.round(value * 1000) / 1000;
}

function round4(value: number): number {
	return Math.round(value * 10_000) / 10_000;
}

function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}

export function assertLocalAudioSourceUri(audioSourceUri: string): string {
	const trimmed = audioSourceUri.trim();
	if (trimmed.length === 0) {
		throw new DomainHttpError(
			400,
			'LOCAL_AUDIO_PROCESSING_REQUIRED',
			'audioSourceUri must be a non-empty local file://, local://, or r10:// URI',
		);
	}
	if (isCloudAudioUri(trimmed)) {
		throw new DomainHttpError(
			400,
			'LOCAL_AUDIO_PROCESSING_REQUIRED',
			`Cloud audio upload URL rejected (${trimmed}); audio must be processed locally via file://, local://, or r10://`,
		);
	}
	if (!isLocalAudioUri(trimmed)) {
		throw new DomainHttpError(
			400,
			'LOCAL_AUDIO_PROCESSING_REQUIRED',
			`Unsupported audio URI scheme in "${trimmed}"; only local file://, local://, or r10:// URIs are allowed`,
		);
	}
	return trimmed;
}

function generateSyntheticBeatGridMs(
	durationMs: number,
	bpm: number,
): number[] {
	const intervalMs = 60_000 / bpm;
	const onsets: number[] = [];
	for (let t = 0; t < durationMs; t += intervalMs) {
		onsets.push(round3(t));
		if (onsets.length >= 5000) {
			break;
		}
	}
	return onsets;
}

function estimateBpmFromOnsets(onsetsMs: number[]): number {
	if (onsetsMs.length < 2) {
		return DEFAULT_FALLBACK_BPM;
	}
	const intervals: number[] = [];
	for (let i = 1; i < onsetsMs.length; i++) {
		const diff = onsetsMs[i]! - onsetsMs[i - 1]!;
		if (diff > 0) {
			intervals.push(diff);
		}
	}
	if (intervals.length === 0) {
		return DEFAULT_FALLBACK_BPM;
	}
	const sorted = [...intervals].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	const medianMs =
		sorted.length % 2 === 0
			? (sorted[mid - 1]! + sorted[mid]!) / 2
			: sorted[mid]!;
	const rawBpm = 60_000 / medianMs;
	return round3(clamp(rawBpm, 40, 240));
}

function normalizeOnsets(onsetsMs: number[], durationMs: number): number[] {
	const filtered = onsetsMs
		.filter((ms) => Number.isFinite(ms) && ms >= 0 && ms <= durationMs)
		.sort((a, b) => a - b);
	const deduped: number[] = [];
	for (const ms of filtered) {
		const rounded = round3(ms);
		if (deduped.length === 0 || rounded > deduped[deduped.length - 1]!) {
			deduped.push(rounded);
		}
	}
	return deduped;
}

function computeBeatAlignments(
	onsetsMs: number[],
	fps: number,
): {
	alignments: BeatFrameAlignment[];
	maxDriftMs: number;
	avgDriftMs: number;
} {
	const frameDurationMs = 1000 / fps;
	let maxDrift = 0;
	let sumDrift = 0;

	const alignments: BeatFrameAlignment[] = onsetsMs.map(
		(onsetMs, beatIndex) => {
			const exactFrame = onsetMs / frameDurationMs;
			const snappedFrame = Math.round(exactFrame);
			const snappedMs = snappedFrame * frameDurationMs;
			const driftMs = Math.abs(onsetMs - snappedMs);
			const subFrameOffset = exactFrame - snappedFrame;

			if (driftMs > maxDrift) {
				maxDrift = driftMs;
			}
			sumDrift += driftMs;

			return {
				beatIndex,
				onsetMs: round3(onsetMs),
				exactFrame: round4(exactFrame),
				snappedFrame,
				snappedMs: round3(snappedMs),
				driftMs: round3(driftMs),
				subFrameOffset: round4(subFrameOffset),
				withinLockSla: driftMs < BEAT_FRAME_LOCK_SLA_MS,
			};
		},
	);

	return {
		alignments,
		maxDriftMs: round3(maxDrift),
		avgDriftMs:
			alignments.length > 0 ? round3(sumDrift / alignments.length) : 0,
	};
}

function sampleStemEnergy(
	samples: number[],
	normalizedProgress: number,
): number {
	if (samples.length === 0) {
		return 0;
	}
	const clamped = clamp(normalizedProgress, 0, 1);
	const idx = Math.min(
		samples.length - 1,
		Math.floor(clamped * samples.length),
	);
	return round4(samples[idx]!);
}

function pickDominantStem(energies: Record<StemName, number>): StemName {
	let bestStem: StemName = STEM_TIE_BREAK_ORDER[0]!;
	let bestEnergy = energies[bestStem];
	for (const stem of STEM_TIE_BREAK_ORDER) {
		const value = energies[stem];
		if (value > bestEnergy) {
			bestEnergy = value;
			bestStem = stem;
		}
	}
	return bestStem;
}

function computeDominantStemSegments(
	stemEnvelopes: StemEnvelopes,
	durationMs: number,
	fps: number,
): {
	segments: DominantStemSegment[];
	overallDominantStem: StemName;
} {
	const segmentCount = Math.max(
		stemEnvelopes.drums.length,
		stemEnvelopes.bass.length,
		stemEnvelopes.vocals.length,
		stemEnvelopes.other.length,
	);
	const segmentDurationMs = durationMs / segmentCount;
	const totals: Record<StemName, number> = {
		drums: 0,
		bass: 0,
		vocals: 0,
		other: 0,
	};

	const segments: DominantStemSegment[] = [];
	for (let i = 0; i < segmentCount; i++) {
		const progress = segmentCount === 1 ? 0 : i / segmentCount;
		const stemEnergies: Record<StemName, number> = {
			drums: sampleStemEnergy(stemEnvelopes.drums, progress),
			bass: sampleStemEnergy(stemEnvelopes.bass, progress),
			vocals: sampleStemEnergy(stemEnvelopes.vocals, progress),
			other: sampleStemEnergy(stemEnvelopes.other, progress),
		};
		totals.drums += stemEnergies.drums;
		totals.bass += stemEnergies.bass;
		totals.vocals += stemEnergies.vocals;
		totals.other += stemEnergies.other;

		const dominantStem = pickDominantStem(stemEnergies);
		const startMs = round3(i * segmentDurationMs);
		const endMs = round3((i + 1) * segmentDurationMs);
		segments.push({
			segmentIndex: i,
			startMs,
			endMs,
			startFrame: Math.round((startMs / 1000) * fps),
			endFrame: Math.round((endMs / 1000) * fps),
			dominantStem,
			energy: stemEnergies[dominantStem],
			stemEnergies,
		});
	}

	return {
		segments,
		overallDominantStem: pickDominantStem(totals),
	};
}

function buildSpringDriverEnvelope(params: {
	compositionId: string;
	fps: number;
	bpm: number;
	durationMs: number;
	alignments: BeatFrameAlignment[];
	stemEnvelopes: StemEnvelopes;
}): TsxSpringDriverEnvelope {
	const stiffness = Math.round(clamp(120 + params.bpm * 0.9, 140, 340));
	const damping = Math.round(clamp(12 + (340 - stiffness) * 0.06, 10, 28));
	const mass = 0.8;

	const keyframes: TsxSpringKeyframe[] = params.alignments.map((alignment) => {
		const progress =
			params.durationMs > 0 ? alignment.onsetMs / params.durationMs : 0;
		const energies: Record<StemName, number> = {
			drums: sampleStemEnergy(params.stemEnvelopes.drums, progress),
			bass: sampleStemEnergy(params.stemEnvelopes.bass, progress),
			vocals: sampleStemEnergy(params.stemEnvelopes.vocals, progress),
			other: sampleStemEnergy(params.stemEnvelopes.other, progress),
		};
		const dominantStem = pickDominantStem(energies);
		const energy = energies[dominantStem];
		const targetScale = round4(1 + energy * 0.25);

		return {
			frame: alignment.snappedFrame,
			onsetMs: alignment.onsetMs,
			targetScale,
			dominantStem,
			energy,
		};
	});

	return {
		schemaVersion: '1.0',
		compositionId: params.compositionId,
		fps: params.fps,
		bpm: params.bpm,
		springConfig: {
			stiffness,
			damping,
			mass,
			overshootClamping: false,
		},
		keyframes,
	};
}

export function computeBeatMotionDriver(
	input: CreateBeatMotionDriverInput,
	signingSecret: string,
): BeatMotionDriverPayload {
	const safeUri = assertLocalAudioSourceUri(input.audioSourceUri);
	const normalizedDetected = normalizeOnsets(
		input.detectedOnsetsMs,
		input.durationMs,
	);

	const useManualFallback = input.ambientTrack || normalizedDetected.length < 2;
	const fallbackMode: FallbackMode = useManualFallback
		? 'MANUAL_BPM_OVERRIDE'
		: 'DETECTED_ONSETS';
	const effectiveBpm = useManualFallback
		? round3(input.manualBpmOverride ?? DEFAULT_FALLBACK_BPM)
		: input.manualBpmOverride !== undefined
			? round3(input.manualBpmOverride)
			: estimateBpmFromOnsets(normalizedDetected);

	const effectiveOnsetsMs = useManualFallback
		? generateSyntheticBeatGridMs(input.durationMs, effectiveBpm)
		: normalizedDetected;

	const totalFrames = Math.ceil((input.durationMs / 1000) * input.fps);
	const {alignments, maxDriftMs, avgDriftMs} = computeBeatAlignments(
		effectiveOnsetsMs,
		input.fps,
	);
	const {segments, overallDominantStem} = computeDominantStemSegments(
		input.stemEnvelopes,
		input.durationMs,
		input.fps,
	);

	const springDriverEnvelope = buildSpringDriverEnvelope({
		compositionId: input.compositionId,
		fps: input.fps,
		bpm: effectiveBpm,
		durationMs: input.durationMs,
		alignments,
		stemEnvelopes: input.stemEnvelopes,
	});
	const springDriverEnvelopeJson = JSON.stringify(springDriverEnvelope);

	const stemEnvelopeHash = canonicalSha256(input.stemEnvelopes);
	const driverManifestHash = canonicalSha256({
		compositionId: input.compositionId,
		audioSourceUri: safeUri,
		fps: input.fps,
		durationMs: input.durationMs,
		fallbackMode,
		effectiveBpm,
		effectiveOnsetsMs,
		stemEnvelopeHash,
		maxBeatFrameDriftMs: maxDriftMs,
		overallDominantStem,
	});
	const signature = hmacSha256Sign(driverManifestHash, signingSecret);

	return {
		compositionId: input.compositionId,
		title: input.title,
		audioSourceUri: safeUri,
		localProcessingEnforced: true,
		fps: input.fps,
		durationMs: input.durationMs,
		totalFrames,
		detectedOnsetsMs: normalizedDetected,
		effectiveOnsetsMs,
		stemEnvelopes: input.stemEnvelopes,
		manualBpmOverride: input.manualBpmOverride,
		ambientTrack: input.ambientTrack,
		fallbackMode,
		effectiveBpm,
		beatAlignments: alignments,
		maxBeatFrameDriftMs: maxDriftMs,
		avgBeatFrameDriftMs: avgDriftMs,
		beatFrameLockSlaMs: BEAT_FRAME_LOCK_SLA_MS,
		beatFrameLockSlaMet: maxDriftMs < BEAT_FRAME_LOCK_SLA_MS,
		dominantStemSegments: segments,
		overallDominantStem,
		springDriverEnvelope,
		springDriverEnvelopeJson,
		stemEnvelopeHash,
		driverManifestHash,
		signature,
	};
}
