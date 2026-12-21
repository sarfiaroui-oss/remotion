import {z} from 'zod';

export const CameraSplineKeyframeSchema = z.object({
	frame: z.number().int().min(0),
	azimuthDeg: z.number().finite().min(-360).max(360),
	elevationDeg: z.number().finite().min(-85).max(85),
	distanceMeters: z.number().finite().min(0.2).max(50),
	fovDeg: z.number().finite().min(15).max(120).default(45),
});

export type CameraSplineKeyframe = z.infer<typeof CameraSplineKeyframeSchema>;

export const CreateTurntable3dInputSchema = z.object({
	productName: z.string().trim().min(1).max(160),
	compositionId: z.string().trim().min(1).max(120),
	assetUrl: z.string().trim().url(),
	assetFormat: z.enum(['gltf', 'glb', 'usdz']),
	assetSha256Hex: z.string().regex(/^[0-9a-fA-F]{64}$/),
	drmSignatureHex: z.string().regex(/^[0-9a-fA-F]{64}$/),
	polygonCount: z.number().int().min(100).max(20_000_000),
	targetWidth: z.number().int().min(1280).max(7680).default(3840),
	targetHeight: z.number().int().min(720).max(4320).default(2160),
	targetFps: z.number().int().min(24).max(120).default(30),
	durationSec: z.number().int().min(1).max(120).default(10),
	lightingPreset: z
		.enum(['studio_softbox', 'luxury_rim', 'daylight_hdri', 'neon_cyber'])
		.default('studio_softbox'),
	cameraSpline: z.array(CameraSplineKeyframeSchema).min(2).max(64),
});

export type CreateTurntable3dInput = z.infer<
	typeof CreateTurntable3dInputSchema
>;

export const UpdateTurntable3dInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	productName: z.string().trim().min(1).max(160).optional(),
	lightingPreset: z
		.enum(['studio_softbox', 'luxury_rim', 'daylight_hdri', 'neon_cyber'])
		.optional(),
	targetFps: z.number().int().min(24).max(120).optional(),
	polygonCount: z.number().int().min(100).max(20_000_000).optional(),
});

export type UpdateTurntable3dInput = z.infer<
	typeof UpdateTurntable3dInputSchema
>;

export interface Turntable3dPayload {
	productName: string;
	compositionId: string;
	assetUrl: string;
	assetFormat: 'gltf' | 'glb' | 'usdz';
	assetSha256Hex: string;
	drmVerified: boolean;
	originalPolygonCount: number;
	decimatedPolygonCount: number;
	dracoAutoDecimated: boolean;
	dracoCompressionRatio: number;
	targetWidth: number;
	targetHeight: number;
	targetFps: number;
	durationSec: number;
	totalFrames: number;
	fourK30FpsSlaMet: boolean;
	lightingPreset: string;
	cameraSpline: CameraSplineKeyframe[];
	turntableManifestHash: string;
	ed25519SignatureB64Url: string;
	ed25519PublicKeyPem: string;
}
