import {z} from 'zod';

export const R09F29_EVENT_TYPE =
	'com.atelier.r09.r02_multilingual_tts_r10_voice_command_mode.v1';

export const R09F29_FEATURE_ID = 'R09-F29';
export const R09F29_TABLE_NAME = 'remotion_audio_media_sessions_f29';
export const R09F29_TTFA_SLA_MS = 220;

export const CreateVoiceSessionInputSchema = z.object({
	locale: z.string().regex(/^[a-z]{2}-[A-Z]{2}$/),
	voiceId: z.string().min(1).max(60),
	codec: z.enum(['pcm_16k', 'opus_24k']).default('opus_24k'),
	scriptText: z.string().min(1).max(4000),
	vadFrameEnergies: z.array(z.number().min(0).max(1)).min(1).max(200),
	vadThreshold: z.number().min(0.05).max(0.95).default(0.35),
	estimatedTtfaMs: z.number().positive(),
	simulateTtsOutage: z.boolean().optional(),
});

export type CreateVoiceSessionInput = z.infer<
	typeof CreateVoiceSessionInputSchema
>;

export const UpdateVoiceSessionInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: z.enum(['STREAMING', 'COMPLETED', 'CANCELLED']).optional(),
});

export type UpdateVoiceSessionInput = z.infer<
	typeof UpdateVoiceSessionInputSchema
>;

export type VoiceSessionPayload = {
	locale: string;
	voiceId: string;
	codec: 'pcm_16k' | 'opus_24k';
	scriptText: string;
	scriptLength: number;
	vadFrameEnergies: number[];
	vadThreshold: number;
	speechFrames: number;
	totalFrames: number;
	speechRatio: number;
	estimatedTtfaMs: number;
	ttfaSlaMet: boolean;
	audioManifestSha256: string;
	degraded: boolean;
	fallbackMode: 'local_web_speech_synthesis' | null;
	circuitState: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
};
