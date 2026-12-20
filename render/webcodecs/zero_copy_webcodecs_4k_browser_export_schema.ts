import {z} from 'zod';

export const R09F43_FEATURE_ID = 'R09-F43';
export const R09F43_EVENT_TYPE =
	'com.atelier.r09.zero_copy_webcodecs_4k_browser_export.v1';

export const WebCodecsResolutionSchema = z.enum(['1080p', '1440p', '4K']);
export type WebCodecsResolution = z.infer<typeof WebCodecsResolutionSchema>;

export const WebCodecsCodecSchema = z.enum([
	'AV1',
	'HEVC',
	'H264_BASELINE',
	'VP9',
]);
export type WebCodecsCodec = z.infer<typeof WebCodecsCodecSchema>;

export const WebCodecsBrowserEngineSchema = z.enum([
	'CHROMIUM',
	'WEBKIT_SAFARI',
	'GECKO',
]);
export type WebCodecsBrowserEngine = z.infer<
	typeof WebCodecsBrowserEngineSchema
>;

export const WebCodecsExportStatusSchema = z.enum([
	'COMPLETED',
	'DEGRADED',
	'CANCELLED',
]);
export type WebCodecsExportStatus = z.infer<typeof WebCodecsExportStatusSchema>;

export const CreateWebCodecsExportSchema = z.object({
	compositionId: z.string().min(2).max(128),
	resolution: WebCodecsResolutionSchema.default('4K'),
	codec: WebCodecsCodecSchema.default('HEVC'),
	browserEngine: WebCodecsBrowserEngineSchema.default('CHROMIUM'),
	durationSeconds: z.number().positive().max(3600).default(60),
	exportElapsedMs: z.number().nonnegative().max(600000).default(9200),
	cloudUploadedBytes: z.number().int().nonnegative().default(0),
});
export type CreateWebCodecsExportInput = z.infer<
	typeof CreateWebCodecsExportSchema
>;

export const UpdateWebCodecsExportSchema = z.object({
	expectedVersion: z.number().int().min(1),
	codec: WebCodecsCodecSchema.optional(),
	browserEngine: WebCodecsBrowserEngineSchema.optional(),
	exportElapsedMs: z.number().nonnegative().max(600000).optional(),
	cloudUploadedBytes: z.number().int().nonnegative().optional(),
	status: WebCodecsExportStatusSchema.optional(),
});
export type UpdateWebCodecsExportInput = z.infer<
	typeof UpdateWebCodecsExportSchema
>;

export type WebCodecsFallbackMode = 'H264_BASELINE_FALLBACK' | null;

export type WebCodecsExportPayload = {
	compositionId: string;
	resolution: WebCodecsResolution;
	codec: WebCodecsCodec;
	effectiveCodec: WebCodecsCodec;
	browserEngine: WebCodecsBrowserEngine;
	durationSeconds: number;
	exportElapsedMs: number;
	exportSlaMet: boolean;
	cloudUploadedBytes: number;
	fallbackMode: WebCodecsFallbackMode;
	muxManifestDigest: string;
	exportReceiptSignature: string;
};
