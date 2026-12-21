import {
	canonicalSha256,
	DomainHttpError,
	hmacSha256Sign,
} from '../../core/database/r09_batch1_store';
import type {
	ClipFactoryPayload,
	ClipSelectionMode,
	CreateClipFactoryInput,
} from './podcast_webinar_clip_factory_autopilot_schema';

const TOP_10_VIRAL_THRESHOLD = 0.7;
const UNDER_3_MIN_SLA_SEC = 180;

export function buildClipFactoryAutopilotPlan(
	tenantId: string,
	input: CreateClipFactoryInput,
	signingSecret: string,
): ClipFactoryPayload {
	const verifiedSpeakerIds = new Set<string>();
	for (const speaker of input.speakers) {
		if (speaker.consentVerified) {
			verifiedSpeakerIds.add(speaker.speakerId);
		}
	}

	const missingConsentSpeakerIds = new Set<string>();
	for (const clip of input.candidateClips) {
		for (const speakerId of clip.speakerIds) {
			if (!verifiedSpeakerIds.has(speakerId)) {
				missingConsentSpeakerIds.add(speakerId);
			}
		}
	}

	if (missingConsentSpeakerIds.size > 0) {
		const unverified = [...missingConsentSpeakerIds];
		throw new DomainHttpError(
			403,
			'SPEAKER_CONSENT_REQUIRED',
			`Speaker consent verification required for: ${unverified.join(', ')}`,
			{unverifiedSpeakerIds: unverified},
		);
	}

	for (const clip of input.candidateClips) {
		if (clip.endSec <= clip.startSec) {
			throw new DomainHttpError(
				400,
				'INVALID_CLIP_RANGE',
				`Clip ${clip.clipId} has invalid range: endSec (${clip.endSec}) must be greater than startSec (${clip.startSec})`,
				{
					clipId: clip.clipId,
					startSec: clip.startSec,
					endSec: clip.endSec,
				},
			);
		}
	}

	const sortedClips = [...input.candidateClips].sort(
		(a, b) => b.viralScore - a.viralScore,
	);

	const top10Clips = sortedClips.slice(0, 10);
	const top10ScoreSum = top10Clips.reduce(
		(acc, clip) => acc + clip.viralScore,
		0,
	);
	const avgTop10ViralScore =
		Math.round((top10ScoreSum / top10Clips.length) * 10_000) / 10_000;

	const selectionMode: ClipSelectionMode =
		avgTop10ViralScore < TOP_10_VIRAL_THRESHOLD
			? 'USER_SELECTABLE_TOP_15'
			: 'AUTOPILOT_TOP_10';

	const selectedClips =
		selectionMode === 'USER_SELECTABLE_TOP_15'
			? sortedClips.slice(0, 15)
			: sortedClips.slice(0, 10);

	const under3MinRenderSlaMet = input.estimatedRenderSec < UNDER_3_MIN_SLA_SEC;

	const clipManifestSha256 = canonicalSha256({
		compositionId: input.compositionId,
		targetAspectRatio: input.targetAspectRatio,
		selectionMode,
		selectedClips,
		avgTop10ViralScore,
	});

	const autopilotSignatureHmac = hmacSha256Sign(
		`r09-f70:${tenantId}:${input.compositionId}:${clipManifestSha256}:${selectionMode}`,
		signingSecret,
	);

	return {
		episodeTitle: input.episodeTitle,
		compositionId: input.compositionId,
		sourceEpisodeDurationSec: input.sourceEpisodeDurationSec,
		targetAspectRatio: input.targetAspectRatio,
		speakers: input.speakers,
		allCandidateClips: sortedClips,
		selectedClips,
		selectionMode,
		avgTop10ViralScore,
		estimatedRenderSec: input.estimatedRenderSec,
		under3MinRenderSlaMet,
		clipManifestSha256,
		autopilotSignatureHmac,
	};
}
