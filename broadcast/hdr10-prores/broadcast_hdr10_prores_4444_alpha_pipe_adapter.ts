import {
	assertSsrfSafeUrl,
	canonicalSha256,
	DomainHttpError,
	hmacSha256Sign,
} from '../../core/database/r09_batch1_store';
import type {
	CreateHdr10ProresPipeInput,
	Hdr10ProresPipePayload,
	PqMasteringMetadata,
	R13DownloadChunk,
} from './broadcast_hdr10_prores_4444_alpha_pipe_schema';

const REFERENCE_4K_PIXELS = 3840 * 2160;
const CHUNK_THRESHOLD_MB = 500;
const CHUNK_SIZE_MB = 64;
const MAX_MANIFEST_CHUNKS = 16;
const BYTES_PER_MB = 1024 * 1024;
const DELTA_E_BROADCAST_SLA_MAX = 1.0;

const BASE_4K_BITRATE_MBPS: Record<
	CreateHdr10ProresPipeInput['codec'],
	number
> = {
	prores_4444: 1320,
	prores_4444_xq: 2000,
	hevc_hdr10_main10: 80,
};

export function estimateBroadcastBitrateMbps(
	codec: CreateHdr10ProresPipeInput['codec'],
	width: number,
	height: number,
): number {
	const resolutionScale = (width * height) / REFERENCE_4K_PIXELS;
	return Number((BASE_4K_BITRATE_MBPS[codec] * resolutionScale).toFixed(2));
}

export function generateR13DownloadChunks(params: {
	tenantId: string;
	compositionId: string;
	masterName: string;
	codec: CreateHdr10ProresPipeInput['codec'];
	estimatedFileSizeMb: number;
	normalizedProxyBaseUrl: string | null;
}): {totalChunkCount: number; r13Chunks: R13DownloadChunk[]} {
	if (params.estimatedFileSizeMb <= CHUNK_THRESHOLD_MB) {
		return {totalChunkCount: 0, r13Chunks: []};
	}

	const totalBytes = Math.ceil(params.estimatedFileSizeMb * BYTES_PER_MB);
	const chunkBytes = CHUNK_SIZE_MB * BYTES_PER_MB;
	const totalChunkCount = Math.ceil(params.estimatedFileSizeMb / CHUNK_SIZE_MB);
	const manifestCount = Math.min(totalChunkCount, MAX_MANIFEST_CHUNKS);

	const r13Chunks: R13DownloadChunk[] = [];
	for (let chunkIndex = 0; chunkIndex < manifestCount; chunkIndex++) {
		const byteStart = chunkIndex * chunkBytes;
		const byteEnd = Math.min(byteStart + chunkBytes, totalBytes) - 1;
		const sizeMb = Number(
			((byteEnd - byteStart + 1) / BYTES_PER_MB).toFixed(2),
		);
		const sha256 = canonicalSha256({
			tenantId: params.tenantId,
			compositionId: params.compositionId,
			masterName: params.masterName,
			codec: params.codec,
			chunkIndex,
			byteStart,
			byteEnd,
		});
		const downloadUrl = params.normalizedProxyBaseUrl
			? `${params.normalizedProxyBaseUrl.replace(/\/+$/, '')}/chunks/${chunkIndex}?start=${byteStart}&end=${byteEnd}&sha256=${sha256}`
			: null;

		r13Chunks.push({
			chunkIndex,
			byteStart,
			byteEnd,
			sizeMb,
			sha256,
			downloadUrl,
		});
	}

	return {totalChunkCount, r13Chunks};
}

export function buildHdr10ProresPipePayload(
	tenantId: string,
	input: CreateHdr10ProresPipeInput,
	signingSecret: string,
): Hdr10ProresPipePayload {
	let normalizedProxyBaseUrl: string | null = null;
	if (input.r13ProxyBaseUrl !== undefined) {
		const safeUrl = assertSsrfSafeUrl(input.r13ProxyBaseUrl);
		normalizedProxyBaseUrl = safeUrl.toString();
	}

	if (input.codec === 'hevc_hdr10_main10' && input.alphaMode !== 'none') {
		throw new DomainHttpError(
			400,
			'UNSUPPORTED_ALPHA_CODEC',
			'Alpha channels require ProRes 4444 or ProRes 4444 XQ; hevc_hdr10_main10 only supports alphaMode "none"',
			{codec: input.codec, alphaMode: input.alphaMode},
		);
	}

	if (input.measuredDeltaE >= DELTA_E_BROADCAST_SLA_MAX) {
		throw new DomainHttpError(
			400,
			'DELTA_E_EXCEEDS_BROADCAST_TOLERANCE',
			`Measured Delta E (${input.measuredDeltaE}) must be strictly below ${DELTA_E_BROADCAST_SLA_MAX} to meet the 10-bit PQ broadcast SLA`,
			{
				measuredDeltaE: input.measuredDeltaE,
				maxAllowedDeltaE: DELTA_E_BROADCAST_SLA_MAX,
			},
		);
	}

	const pqMasteringMetadata: PqMasteringMetadata = {
		colorPrimaries: input.colorPrimaries,
		transferFunction: input.transferFunction,
		maxCllNits: input.maxCllNits,
		maxFallNits: input.maxFallNits,
		bitDepth: input.bitDepth,
		smpteSt2086Label: `${input.colorPrimaries} / ${input.transferFunction === 'SMPTE_ST_2084_PQ' ? 'ST 2084' : 'HLG'} / MaxCLL ${input.maxCllNits} nits / MaxFALL ${input.maxFallNits} nits`,
	};

	const estimatedBitrateMbps = estimateBroadcastBitrateMbps(
		input.codec,
		input.width,
		input.height,
	);
	const estimatedFileSizeMb = Number(
		((estimatedBitrateMbps * input.durationSec) / 8).toFixed(2),
	);

	const deliveryMode: Hdr10ProresPipePayload['deliveryMode'] =
		estimatedFileSizeMb > CHUNK_THRESHOLD_MB
			? 'R13_CHUNKED_DOWNLOAD'
			: 'DIRECT_DOWNLOAD';

	const {totalChunkCount, r13Chunks} = generateR13DownloadChunks({
		tenantId,
		compositionId: input.compositionId,
		masterName: input.masterName,
		codec: input.codec,
		estimatedFileSizeMb,
		normalizedProxyBaseUrl,
	});

	const manifestCore = {
		tenantId,
		masterName: input.masterName,
		compositionId: input.compositionId,
		codec: input.codec,
		bitDepth: input.bitDepth,
		transferFunction: input.transferFunction,
		colorPrimaries: input.colorPrimaries,
		alphaMode: input.alphaMode,
		width: input.width,
		height: input.height,
		durationSec: input.durationSec,
		measuredDeltaE: input.measuredDeltaE,
		maxCllNits: input.maxCllNits,
		maxFallNits: input.maxFallNits,
		r13ProxyBaseUrl: normalizedProxyBaseUrl,
		pqMasteringMetadata,
		estimatedBitrateMbps,
		estimatedFileSizeMb,
		deliveryMode,
		chunkSizeMb: CHUNK_SIZE_MB,
		totalChunkCount,
		r13Chunks,
	};

	const manifestDigestSha256 = canonicalSha256(manifestCore);
	const masteringSignatureHmac = hmacSha256Sign(
		manifestDigestSha256,
		signingSecret,
	);

	return {
		masterName: input.masterName,
		compositionId: input.compositionId,
		codec: input.codec,
		bitDepth: input.bitDepth,
		transferFunction: input.transferFunction,
		colorPrimaries: input.colorPrimaries,
		alphaMode: input.alphaMode,
		width: input.width,
		height: input.height,
		durationSec: input.durationSec,
		measuredDeltaE: input.measuredDeltaE,
		maxCllNits: input.maxCllNits,
		maxFallNits: input.maxFallNits,
		r13ProxyBaseUrl: normalizedProxyBaseUrl,
		alphaChannelSupported: input.codec !== 'hevc_hdr10_main10',
		deltaESlaMet: true,
		pqMasteringMetadata,
		estimatedBitrateMbps,
		estimatedFileSizeMb,
		deliveryMode,
		chunkSizeMb: CHUNK_SIZE_MB,
		totalChunkCount,
		r13Chunks,
		manifestDigestSha256,
		masteringSignatureHmac,
	};
}
