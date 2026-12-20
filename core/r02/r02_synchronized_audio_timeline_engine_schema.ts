import {z} from 'zod';

export const R09F06_EVENT_TYPE =
	'com.atelier.r09.r02_synchronized_audio_timeline_engine.v1';

export const AudioTrackSchema = z.enum([
	'narration',
	'dialogue',
	'sfx',
	'music',
]);

export type AudioTrack = z.infer<typeof AudioTrackSchema>;

export const AudioTimelineStatusSchema = z.enum([
	'INDEXED',
	'SYNCHRONIZED',
	'DEGRADED',
]);

export type AudioTimelineStatus = z.infer<typeof AudioTimelineStatusSchema>;

export const AudioCueSegmentSchema = z.object({
	cueId: z.string().min(1).max(64),
	track: AudioTrackSchema,
	startFrame: z.number().int().min(0),
	endFrame: z.number().int().positive(),
	sampleRateHz: z.number().int().min(8000).max(192000),
	gainDb: z.number().min(-60).max(12),
	tags: z.array(z.string()).max(16),
	relevanceScore: z.number().min(0).max(1),
});

export type AudioCueSegment = z.infer<typeof AudioCueSegmentSchema>;

export const AudioQueryFilterSchema = z.object({
	track: AudioTrackSchema.optional(),
	requiredTag: z.string().min(1).max(64).optional(),
	minFrame: z.number().int().min(0).optional(),
	maxFrame: z.number().int().min(0).optional(),
});

export type AudioQueryFilter = z.infer<typeof AudioQueryFilterSchema>;

export const CreateAudioTimelineInputSchema = z.object({
	compositionId: z.string().min(1).max(120),
	fps: z.number().int().min(1).max(120),
	cues: z.array(AudioCueSegmentSchema).min(1).max(200),
	queryFilter: AudioQueryFilterSchema.nullable().optional(),
	memoryCeilingMb: z.number().int().min(64).max(512).default(256),
	cursorLimit: z.number().int().min(1).max(100).default(25),
	simulatePoolDegradation: z.boolean().optional(),
});

export type CreateAudioTimelineInput = z.infer<
	typeof CreateAudioTimelineInputSchema
>;

export const UpdateAudioTimelineInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: AudioTimelineStatusSchema.optional(),
	cues: z.array(AudioCueSegmentSchema).min(1).max(200).optional(),
});

export type UpdateAudioTimelineInput = z.infer<
	typeof UpdateAudioTimelineInputSchema
>;

export type RankedAudioCue = {
	cueId: string;
	track: AudioTrack;
	startFrame: number;
	endFrame: number;
	durationFrames: number;
	sampleRateHz: number;
	gainDb: number;
	tags: string[];
	relevanceScore: number;
	relevanceRank: number;
	temporalRank: number;
	rrfScore: number;
};

export type AudioQueryPlan = {
	plannerStrategy: 'cost_based_predicate_pushdown' | 'linear_scan_fallback';
	estimatedCostUnits: number;
	predicatePushdownApplied: boolean;
	appliedPredicates: string[];
	prefilterBitmaskHex: string;
	matchedCueCount: number;
	totalCueCount: number;
	memoryCeilingMb: number;
	estimatedMemoryMb: number;
	spilledToDisk: boolean;
	spillChecksum: string | null;
};

export type AudioTimelinePayload = {
	compositionId: string;
	fps: number;
	totalDurationFrames: number;
	totalDurationSeconds: number;
	cues: AudioCueSegment[];
	rankedCues: RankedAudioCue[];
	queryFilter: AudioQueryFilter | null;
	queryPlan: AudioQueryPlan;
	cursorLimit: number;
	nextCursor: string | null;
	degraded: boolean;
	fallbackMode: 'linear_scan_fallback' | null;
	planChecksum: string;
};

export type ServiceContext = {
	tenantId: string;
	actorId: string;
};
