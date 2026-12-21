import {timingSafeEqual} from 'node:crypto';
import {
	assertSsrfSafeUrl,
	canonicalSha256,
	DomainHttpError,
	ed25519Sign,
	hmacSha256Sign,
	type Ed25519KeyPair,
} from '../../core/database/r09_batch1_store';
import type {
	CreateTurntable3dInput,
	Turntable3dPayload,
} from './product_turntable_usdz_gltf_engine_schema';

const HEAVY_MESH_POLYGON_THRESHOLD = 250_000;
const DRACO_TARGET_POLYGONS = 180_000;

export function computeExpectedDrmSignature(
	tenantId: string,
	assetSha256Hex: string,
	drmSecret: string,
): string {
	return hmacSha256Sign(
		`r09-f61-drm:${tenantId}:${assetSha256Hex.toLowerCase()}`,
		drmSecret,
	);
}

export function verifyDrmSignatureHex(
	providedHex: string,
	expectedHex: string,
): boolean {
	const a = Buffer.from(providedHex.toLowerCase(), 'hex');
	const b = Buffer.from(expectedHex.toLowerCase(), 'hex');
	if (a.length !== b.length || a.length === 0) {
		return false;
	}
	return timingSafeEqual(a, b);
}

export function buildTurntable3dPayload(
	tenantId: string,
	input: CreateTurntable3dInput,
	keyPair: Ed25519KeyPair,
	drmSecret: string,
): Turntable3dPayload {
	assertSsrfSafeUrl(input.assetUrl);

	const expectedDrm = computeExpectedDrmSignature(
		tenantId,
		input.assetSha256Hex,
		drmSecret,
	);
	if (!verifyDrmSignatureHex(input.drmSignatureHex, expectedDrm)) {
		throw new DomainHttpError(
			403,
			'DRM_ASSET_SIGNATURE_INVALID',
			'3D asset failed DRM cryptographic signature verification',
		);
	}

	const sortedSpline = [...input.cameraSpline].sort(
		(a, b) => a.frame - b.frame,
	);
	for (let i = 1; i < sortedSpline.length; i++) {
		if (sortedSpline[i]!.frame === sortedSpline[i - 1]!.frame) {
			throw new DomainHttpError(
				400,
				'DUPLICATE_SPLINE_FRAME',
				`Duplicate camera spline keyframe at frame ${sortedSpline[i]!.frame}`,
			);
		}
	}

	const dracoAutoDecimated = input.polygonCount > HEAVY_MESH_POLYGON_THRESHOLD;
	const decimatedPolygonCount = dracoAutoDecimated
		? DRACO_TARGET_POLYGONS
		: input.polygonCount;
	const dracoCompressionRatio = dracoAutoDecimated
		? Number((input.polygonCount / decimatedPolygonCount).toFixed(2))
		: 1.0;

	const totalFrames = input.durationSec * input.targetFps;
	const fourK30FpsSlaMet =
		input.targetWidth >= 3840 &&
		input.targetHeight >= 2160 &&
		input.targetFps >= 30;

	const core = {
		tenantId,
		productName: input.productName,
		compositionId: input.compositionId,
		assetUrl: input.assetUrl,
		assetFormat: input.assetFormat,
		assetSha256Hex: input.assetSha256Hex.toLowerCase(),
		originalPolygonCount: input.polygonCount,
		decimatedPolygonCount,
		dracoAutoDecimated,
		targetWidth: input.targetWidth,
		targetHeight: input.targetHeight,
		targetFps: input.targetFps,
		durationSec: input.durationSec,
		lightingPreset: input.lightingPreset,
		cameraSpline: sortedSpline,
	};

	const turntableManifestHash = canonicalSha256(core);
	const ed25519SignatureB64Url = ed25519Sign(
		turntableManifestHash,
		keyPair.privateKeyPem,
	);

	return {
		productName: input.productName,
		compositionId: input.compositionId,
		assetUrl: input.assetUrl,
		assetFormat: input.assetFormat,
		assetSha256Hex: input.assetSha256Hex.toLowerCase(),
		drmVerified: true,
		originalPolygonCount: input.polygonCount,
		decimatedPolygonCount,
		dracoAutoDecimated,
		dracoCompressionRatio,
		targetWidth: input.targetWidth,
		targetHeight: input.targetHeight,
		targetFps: input.targetFps,
		durationSec: input.durationSec,
		totalFrames,
		fourK30FpsSlaMet,
		lightingPreset: input.lightingPreset,
		cameraSpline: sortedSpline,
		turntableManifestHash,
		ed25519SignatureB64Url,
		ed25519PublicKeyPem: keyPair.publicKeyPem,
	};
}
