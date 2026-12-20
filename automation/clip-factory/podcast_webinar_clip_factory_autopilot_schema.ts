import {z} from 'zod';

export const TargetAspectRatioSchema = z.enum(['9:16', '1:1', '16:9']);

export type TargetAspectRatio = z.infer<typeof TargetAspectRatioSchema>;

export const SpeakerConsentSchema = z.object({
	speakerId: z.string().trim().min(1).max(120),
	displayName: z.string().trim().min(1).max(160),
	consentVerified: z.boolean(),
	consentTagId: z.string().trim().min(1).max(120).optional(),
});

export type SpeakerConsent = z.infer<typeof SpeakerConsentSchema>;

export const CandidateClipSchema = z.object({
	clipId: z.string().trim().min(1).max(120),
	startSec: z.number().finite().min(0),
	endSec: z.number().finite().min(0),
	hookHeadline: z.string().trim().min(1).max(240),
	viralScore: z.number().finite().min(0).max(1),
	speakerIds: z.array(z.string().trim().min(1).max(120)).min(1),
});

export type CandidateClip = z.infer<typeof CandidateClipSchema>;

export const CreateClipFactoryInputSchema = z.object({
	episodeTitle: z.string().trim().min(1).max(240),
	compositionId: z.string().trim().min(1).max(120),
	sourceEpisodeDurationSec: z.number().int().min(60).max(28_800).default(3600),
	targetAspectRatio: TargetAspectRatioSchema.default('9:16'),
	speakers: z.array(SpeakerConsentSchema).min(1),
	candidateClips: z.array(CandidateClipSchema).min(1).max(30),
	estimatedRenderSec: z.number().finite().positive().default(145),
});

export type CreateClipFactoryInput = z.infer<
	typeof CreateClipFactoryInputSchema
>;

export const UpdateClipFactoryInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	episodeTitle: z.string().trim().min(1).max(240).optional(),
	targetAspectRatio: TargetAspectRatioSchema.optional(),
	speakers: z.array(SpeakerConsentSchema).min(1).optional(),
	candidateClips: z.array(CandidateClipSchema).min(1).max(30).optional(),
	estimatedRenderSec: z.number().finite().positive().optional(),
});

export type UpdateClipFactoryInput = z.infer<
	typeof UpdateClipFactoryInputSchema
>;

export type ClipSelectionMode = 'AUTOPILOT_TOP_10' | 'USER_SELECTABLE_TOP_15';

export interface ClipFactoryPayload {
	episodeTitle: string;
	compositionId: string;
	sourceEpisodeDurationSec: number;
	targetAspectRatio: TargetAspectRatio;
	speakers: SpeakerConsent[];
	allCandidateClips: CandidateClip[];
	selectedClips: CandidateClip[];
	selectionMode: ClipSelectionMode;
	avgTop10ViralScore: number;
	estimatedRenderSec: number;
	under3MinRenderSlaMet: boolean;
	clipManifestSha256: string;
	autopilotSignatureHmac: string;
}
