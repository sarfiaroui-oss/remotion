import {z} from 'zod';

export const LOCAL_AUDIO_URI_PREFIXES = [
	'file://',
	'local://',
	'r10://',
] as const;

export const CLOUD_AUDIO_URI_PREFIXES = ['http://', 'https://'] as const;

export function isCloudAudioUri(uri: string): boolean {
	const normalized = uri.trim().toLowerCase();
	return CLOUD_AUDIO_URI_PREFIXES.some((prefix) =>
		normalized.startsWith(prefix),
	);
}

export function isLocalAudioUri(uri: string): boolean {
	const normalized = uri.trim().toLowerCase();
	return LOCAL_AUDIO_URI_PREFIXES.some((prefix) =>
		normalized.startsWith(prefix),
	);
}

export const StemNameSchema = z.enum(['drums', 'bass', 'vocals', 'other']);
export type StemName = z.infer<typeof StemNameSchema>;

export const StemEnvelopeArraySchema = z
	.array(z.number().finite().min(0).max(1))
	.min(1)
	.max(256);

export const StemEnvelopesSchema = z.object({
	drums: StemEnvelopeArraySchema,
	bass: StemEnvelopeArraySchema,
	vocals: StemEnvelopeArraySchema,
	other: StemEnvelopeArraySchema,
});
export type StemEnvelopes = z.infer<typeof StemEnvelopesSchema>;

export const AudioSourceUriSchema = z
	.string()
	.trim()
	.min(1)
	.refine((uri) => !isCloudAudioUri(uri), {
		message:
			'LOCAL_AUDIO_PROCESSING_REQUIRED: Cloud http:// and https:// audio upload URLs are rejected; use file://, local://, or r10:// URI',
	})
	.refine((uri) => isLocalAudioUri(uri), {
		message:
			'LOCAL_AUDIO_PROCESSING_REQUIRED: audioSourceUri must use a local file://, local://, or r10:// scheme',
	});

export const CreateBeatMotionDriverInputSchema = z.object({
	compositionId: z.string().trim().min(1),
	title: z.string().trim().min(1),
	audioSourceUri: AudioSourceUriSchema,
	fps: z.number().int().min(24).max(120).default(30),
	durationMs: z.number().int().min(500).max(600_000),
	detectedOnsetsMs: z.array(z.number().finite().min(0)).max(5000),
	stemEnvelopes: StemEnvelopesSchema,
	manualBpmOverride: z.number().finite().min(40).max(240).optional(),
	ambientTrack: z.boolean().default(false),
});
export type CreateBeatMotionDriverInput = z.infer<
	typeof CreateBeatMotionDriverInputSchema
>;

export const UpdateBeatMotionDriverInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	title: z.string().trim().min(1).optional(),
	fps: z.number().int().min(24).max(120).optional(),
	manualBpmOverride: z.number().finite().min(40).max(240).optional(),
	ambientTrack: z.boolean().optional(),
	detectedOnsetsMs: z.array(z.number().finite().min(0)).max(5000).optional(),
});
export type UpdateBeatMotionDriverInput = z.infer<
	typeof UpdateBeatMotionDriverInputSchema
>;

export type FallbackMode = 'DETECTED_ONSETS' | 'MANUAL_BPM_OVERRIDE';

export interface BeatFrameAlignment {
	beatIndex: number;
	onsetMs: number;
	exactFrame: number;
	snappedFrame: number;
	snappedMs: number;
	driftMs: number;
	subFrameOffset: number;
	withinLockSla: boolean;
}

export interface DominantStemSegment {
	segmentIndex: number;
	startMs: number;
	endMs: number;
	startFrame: number;
	endFrame: number;
	dominantStem: StemName;
	energy: number;
	stemEnergies: Record<StemName, number>;
}

export interface SpringDriverConfig {
	stiffness: number;
	damping: number;
	mass: number;
	overshootClamping: boolean;
}

export interface TsxSpringKeyframe {
	frame: number;
	onsetMs: number;
	targetScale: number;
	dominantStem: StemName;
	energy: number;
}

export interface TsxSpringDriverEnvelope {
	schemaVersion: '1.0';
	compositionId: string;
	fps: number;
	bpm: number;
	springConfig: SpringDriverConfig;
	keyframes: TsxSpringKeyframe[];
}

export interface BeatMotionDriverPayload {
	compositionId: string;
	title: string;
	audioSourceUri: string;
	localProcessingEnforced: true;
	fps: number;
	durationMs: number;
	totalFrames: number;
	detectedOnsetsMs: number[];
	effectiveOnsetsMs: number[];
	stemEnvelopes: StemEnvelopes;
	manualBpmOverride?: number;
	ambientTrack: boolean;
	fallbackMode: FallbackMode;
	effectiveBpm: number;
	beatAlignments: BeatFrameAlignment[];
	maxBeatFrameDriftMs: number;
	avgBeatFrameDriftMs: number;
	beatFrameLockSlaMs: number;
	beatFrameLockSlaMet: boolean;
	dominantStemSegments: DominantStemSegment[];
	overallDominantStem: StemName;
	springDriverEnvelope: TsxSpringDriverEnvelope;
	springDriverEnvelopeJson: string;
	stemEnvelopeHash: string;
	driverManifestHash: string;
	signature: string;
}
