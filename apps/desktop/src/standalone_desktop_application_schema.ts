import {z} from 'zod';

export const R09F39_EVENT_TYPE =
	'com.atelier.r09.standalone_desktop_application.v1' as const;
export const R09F39_FEATURE_ID = 'R09-F39' as const;
export const R09F39_SOURCE = '/remotion/apps/desktop/r09-f39' as const;
export const R09F39_RATE_LIMIT_KEY = 'f39' as const;

export const DesktopOsPlatformSchema = z.enum(['WIN11', 'MACOS14', 'UBUNTU24']);
export type DesktopOsPlatform = z.infer<typeof DesktopOsPlatformSchema>;

export const DesktopHardwareEncoderSchema = z.enum([
	'NVENC',
	'METAL',
	'VAAPI',
	'CPU',
]);
export type DesktopHardwareEncoder = z.infer<
	typeof DesktopHardwareEncoderSchema
>;

export const DesktopSyncStatusSchema = z.enum([
	'SYNCED',
	'AIR_GAPPED',
	'CONFLICT',
]);
export type DesktopSyncStatus = z.infer<typeof DesktopSyncStatusSchema>;

export const DesktopPendingOpSchema = z.object({
	opId: z.string().min(1),
	seq: z.number().int().positive(),
	action: z.string().min(1),
});
export type DesktopPendingOp = z.infer<typeof DesktopPendingOpSchema>;

export const CreateDesktopSyncSchema = z.object({
	deviceId: z.string().min(3).max(128),
	osPlatform: DesktopOsPlatformSchema.default('MACOS14'),
	hardwareEncoder: DesktopHardwareEncoderSchema.default('METAL'),
	lastSeq: z.number().int().nonnegative().default(0),
	pendingOps: z.array(DesktopPendingOpSchema).max(500).default([]),
	airGappedMode: z.boolean().default(false),
	autoUpdaterFeedUrl: z.string().url().optional(),
	coldLaunchMs: z.number().nonnegative().max(30000).default(950),
	idleRamMb: z.number().nonnegative().max(16384).default(128),
});
export type CreateDesktopSyncInput = z.infer<typeof CreateDesktopSyncSchema>;

export const UpdateDesktopSyncSchema = z.object({
	expectedVersion: z.number().int().min(1),
	lastSeq: z.number().int().nonnegative().optional(),
	pendingOps: z.array(DesktopPendingOpSchema).max(500).optional(),
	airGappedMode: z.boolean().optional(),
	autoUpdaterFeedUrl: z.string().url().optional(),
	coldLaunchMs: z.number().nonnegative().max(30000).optional(),
	idleRamMb: z.number().nonnegative().max(16384).optional(),
	status: DesktopSyncStatusSchema.optional(),
});
export type UpdateDesktopSyncInput = z.infer<typeof UpdateDesktopSyncSchema>;

export type DesktopEncryptedVaultEnvelope = {
	ivHex: string;
	tagHex: string;
	ciphertextHex: string;
};

export type DesktopSyncPayload = {
	deviceId: string;
	osPlatform: DesktopOsPlatform;
	hardwareEncoder: DesktopHardwareEncoder;
	lastSeq: number;
	pendingOpsCount: number;
	encryptedVaultEnvelope: DesktopEncryptedVaultEnvelope;
	airGappedMode: boolean;
	autoUpdaterFeedUrl?: string;
	coldLaunchMs: number;
	idleRamMb: number;
	coldLaunchSlaMet: boolean;
	idleRamSlaMet: boolean;
	nativeSlaMet: boolean;
	syncDigestSha256: string;
};
