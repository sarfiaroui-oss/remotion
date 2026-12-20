import {z} from 'zod';

export const Hdr10CodecSchema = z.enum([
	'prores_4444',
	'prores_4444_xq',
	'hevc_hdr10_main10',
]);

export const Hdr10BitDepthSchema = z.union([
	z.literal(10),
	z.literal(12),
	z.literal(16),
]);

export const Hdr10TransferFunctionSchema = z.enum(['SMPTE_ST_2084_PQ', 'HLG']);

export const Hdr10ColorPrimariesSchema = z.enum(['BT_2020', 'DCI_P3']);

export const Hdr10AlphaModeSchema = z.enum([
	'straight',
	'premultiplied',
	'none',
]);

export const CreateHdr10ProresPipeInputSchema = z.object({
	masterName: z.string().min(1).max(200),
	compositionId: z.string().min(1).max(200),
	codec: Hdr10CodecSchema,
	bitDepth: Hdr10BitDepthSchema,
	transferFunction: Hdr10TransferFunctionSchema,
	colorPrimaries: Hdr10ColorPrimariesSchema,
	alphaMode: Hdr10AlphaModeSchema,
	width: z.number().int().min(1920).max(7680).default(3840),
	height: z.number().int().min(1080).max(4320).default(2160),
	durationSec: z.number().int().min(1).max(3600),
	measuredDeltaE: z.number().finite().min(0).default(0.42),
	maxCllNits: z.number().int().min(100).max(10000).default(1000),
	maxFallNits: z.number().int().min(50).max(4000).default(400),
	r13ProxyBaseUrl: z.string().url().optional(),
});

export const UpdateHdr10ProresPipeInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	masterName: z.string().min(1).max(200).optional(),
	compositionId: z.string().min(1).max(200).optional(),
	codec: Hdr10CodecSchema.optional(),
	bitDepth: Hdr10BitDepthSchema.optional(),
	transferFunction: Hdr10TransferFunctionSchema.optional(),
	colorPrimaries: Hdr10ColorPrimariesSchema.optional(),
	alphaMode: Hdr10AlphaModeSchema.optional(),
	width: z.number().int().min(1920).max(7680).optional(),
	height: z.number().int().min(1080).max(4320).optional(),
	durationSec: z.number().int().min(1).max(3600).optional(),
	measuredDeltaE: z.number().finite().min(0).optional(),
	maxCllNits: z.number().int().min(100).max(10000).optional(),
	maxFallNits: z.number().int().min(50).max(4000).optional(),
	r13ProxyBaseUrl: z.string().url().optional(),
});

export type CreateHdr10ProresPipeInput = z.infer<
	typeof CreateHdr10ProresPipeInputSchema
>;
export type UpdateHdr10ProresPipeInput = z.infer<
	typeof UpdateHdr10ProresPipeInputSchema
>;

export type R13DownloadChunk = {
	chunkIndex: number;
	byteStart: number;
	byteEnd: number;
	sizeMb: number;
	sha256: string;
	downloadUrl: string | null;
};

export type PqMasteringMetadata = {
	colorPrimaries: 'BT_2020' | 'DCI_P3';
	transferFunction: 'SMPTE_ST_2084_PQ' | 'HLG';
	maxCllNits: number;
	maxFallNits: number;
	bitDepth: 10 | 12 | 16;
	smpteSt2086Label: string;
};

export type Hdr10ProresPipePayload = {
	masterName: string;
	compositionId: string;
	codec: 'prores_4444' | 'prores_4444_xq' | 'hevc_hdr10_main10';
	bitDepth: 10 | 12 | 16;
	transferFunction: 'SMPTE_ST_2084_PQ' | 'HLG';
	colorPrimaries: 'BT_2020' | 'DCI_P3';
	alphaMode: 'straight' | 'premultiplied' | 'none';
	width: number;
	height: number;
	durationSec: number;
	measuredDeltaE: number;
	maxCllNits: number;
	maxFallNits: number;
	r13ProxyBaseUrl: string | null;
	alphaChannelSupported: boolean;
	deltaESlaMet: boolean;
	pqMasteringMetadata: PqMasteringMetadata;
	estimatedBitrateMbps: number;
	estimatedFileSizeMb: number;
	deliveryMode: 'DIRECT_DOWNLOAD' | 'R13_CHUNKED_DOWNLOAD';
	chunkSizeMb: number;
	totalChunkCount: number;
	r13Chunks: R13DownloadChunk[];
	manifestDigestSha256: string;
	masteringSignatureHmac: string;
};
