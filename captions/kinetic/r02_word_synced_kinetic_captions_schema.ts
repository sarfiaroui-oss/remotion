import {z} from 'zod';

export const WordTimingSchema = z.object({
	word: z.string().min(1).max(120),
	startMs: z.number().nonnegative(),
	endMs: z.number().positive(),
});

export const CreateKineticCaptionTrackSchema = z.object({
	compositionId: z.string().min(2).max(128),
	locale: z.string().min(2).max(16).default('en-US'),
	voiceConsentVerified: z.boolean(),
	words: z.array(WordTimingSchema).min(1).max(2000),
	maxCharsPerLine: z.number().int().min(10).max(80).default(28),
	syncDriftMs: z.number().nonnegative().max(500).default(4.2),
	springStiffness: z.number().positive().max(1000).default(220),
});

export type CreateKineticCaptionTrackInput = z.infer<
	typeof CreateKineticCaptionTrackSchema
>;

export const UpdateKineticCaptionTrackSchema = z.object({
	expectedVersion: z.number().int().min(1),
	words: z.array(WordTimingSchema).min(1).max(2000).optional(),
	maxCharsPerLine: z.number().int().min(10).max(80).optional(),
	syncDriftMs: z.number().nonnegative().max(500).optional(),
	springStiffness: z.number().positive().max(1000).optional(),
	status: z.enum(['READY', 'DRIFT_WARNING', 'ARCHIVED']).optional(),
});

export type UpdateKineticCaptionTrackInput = z.infer<
	typeof UpdateKineticCaptionTrackSchema
>;

export type KineticCaptionTrackPayload = {
	compositionId: string;
	locale: string;
	voiceConsentVerified: boolean;
	words: Array<{word: string; startMs: number; endMs: number}>;
	wrappedLines: string[];
	maxCharsPerLine: number;
	syncDriftMs: number;
	syncSlaMet: boolean;
	springStiffness: number;
	trackDigest: string;
	trackSignature: string;
};
