import {z} from 'zod';

export const CaptionCueSchema = z.object({
	startMs: z.number().int().min(0),
	endMs: z.number().int().min(0),
	text: z.string().trim().min(1).max(500),
	speaker: z.string().trim().min(1).max(80).optional(),
});

export type CaptionCue = z.infer<typeof CaptionCueSchema>;

export const AudioDescriptionCueSchema = z.object({
	startMs: z.number().int().min(0),
	endMs: z.number().int().min(0),
	text: z.string().trim().min(1).max(500),
});

export type AudioDescriptionCue = z.infer<typeof AudioDescriptionCueSchema>;

export const CreateWcagCaptionsInputSchema = z.object({
	title: z.string().trim().min(1).max(160),
	compositionId: z.string().trim().min(1).max(120),
	languageCode: z.string().trim().min(2).max(32).default('en-US'),
	wcagLevel: z.enum(['AA', 'AAA']).default('AA'),
	captions: z.array(CaptionCueSchema).min(1),
	audioDescriptions: z.array(AudioDescriptionCueSchema).default([]),
	enableAutoDuckingVoGap: z.boolean().default(true),
});

export type CreateWcagCaptionsInput = z.infer<
	typeof CreateWcagCaptionsInputSchema
>;

export const UpdateWcagCaptionsInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	title: z.string().trim().min(1).max(160).optional(),
	languageCode: z.string().trim().min(2).max(32).optional(),
	wcagLevel: z.enum(['AA', 'AAA']).optional(),
	captions: z.array(CaptionCueSchema).min(1).optional(),
	audioDescriptions: z.array(AudioDescriptionCueSchema).optional(),
	enableAutoDuckingVoGap: z.boolean().optional(),
});

export type UpdateWcagCaptionsInput = z.infer<
	typeof UpdateWcagCaptionsInputSchema
>;

export interface Cea608CueBlock {
	startMs: number;
	endMs: number;
	lines: string[];
}

export interface ResolvedAudioDescriptionCue {
	originalStartMs: number;
	originalEndMs: number;
	startMs: number;
	endMs: number;
	text: string;
	duckingDb: number;
	timingClashAutoDucked: boolean;
	clashedWithCount: number;
}

export interface WcagCaptionsPayload {
	title: string;
	compositionId: string;
	languageCode: string;
	wcagLevel: 'AA' | 'AAA';
	enableAutoDuckingVoGap: boolean;
	captions: CaptionCue[];
	audioDescriptions: AudioDescriptionCue[];
	resolvedAudioDescriptions: ResolvedAudioDescriptionCue[];
	timingClashesDetected: number;
	timingClashAutoDucked: boolean;
	duckingDb: number;
	webVttContent: string;
	cea608Blocks: Cea608CueBlock[];
	vttValid: boolean;
	cea608Valid: boolean;
	wcagCompliant: boolean;
	bundleSha256Hex: string;
	wcagSignatureHmac: string;
}
