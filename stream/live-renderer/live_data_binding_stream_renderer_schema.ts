import {z} from 'zod';

export const R09F49_FEATURE_ID = 'R09-F49';
export const R09F49_EVENT_TYPE =
	'com.atelier.r09.live_data_binding_stream_renderer.v1';

export const OutputProtocolSchema = z.enum(['RTMPS', 'LL_HLS', 'WEBRTC']);
export type OutputProtocol = z.infer<typeof OutputProtocolSchema>;

export const LiveStreamRendererStatusSchema = z.enum([
	'LIVE',
	'DEGRADED',
	'STOPPED',
]);
export type LiveStreamRendererStatus = z.infer<
	typeof LiveStreamRendererStatusSchema
>;

export type StreamMode = 'LIVE_STREAMING' | 'LAST_KNOWN_STATE_HOLD';

export const CreateLiveStreamRendererSchema = z.object({
	channelName: z.string().min(2).max(128),
	feedSourceUrl: z.string().url(),
	feedPayloadCanonical: z.string().min(2).max(8000),
	feedSignatureHex: z.string().regex(/^[0-9a-f]{64}$/i),
	outputProtocol: OutputProtocolSchema.default('LL_HLS'),
	glassToGlassMs: z.number().nonnegative().max(30000).default(920),
	simulateFeedDrop: z.boolean().default(false),
});
export type CreateLiveStreamRendererInput = z.infer<
	typeof CreateLiveStreamRendererSchema
>;

export const UpdateLiveStreamRendererSchema = z.object({
	expectedVersion: z.number().int().min(1),
	feedPayloadCanonical: z.string().min(2).max(8000).optional(),
	feedSignatureHex: z
		.string()
		.regex(/^[0-9a-f]{64}$/i)
		.optional(),
	glassToGlassMs: z.number().nonnegative().max(30000).optional(),
	simulateFeedDrop: z.boolean().optional(),
	status: LiveStreamRendererStatusSchema.optional(),
});
export type UpdateLiveStreamRendererInput = z.infer<
	typeof UpdateLiveStreamRendererSchema
>;

export type LiveStreamRendererPayload = {
	channelName: string;
	feedSourceUrl: string;
	feedPayloadCanonical: string;
	feedSignatureHex: string;
	outputProtocol: OutputProtocol;
	glassToGlassMs: number;
	latencySlaMet: boolean;
	simulateFeedDrop: boolean;
	streamMode: StreamMode;
	streamDigest: string;
	degraded: boolean;
};
