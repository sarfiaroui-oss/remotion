import {z} from 'zod';

export const R09F34_EVENT_TYPE =
	'com.atelier.r09.offline_first_responsive_pwa_push_alerts.v1' as const;
export const R09F34_FEATURE_ID = 'R09-F34' as const;
export const R09F34_SOURCE = '/remotion/mobile/pwa/r09-f34' as const;

export const MobileSyncCursorStatusSchema = z.enum([
	'SYNCED',
	'QUEUED',
	'PAUSED',
]);

export type MobileSyncCursorStatus = z.infer<
	typeof MobileSyncCursorStatusSchema
>;

export const CreateMobileSyncCursorInputSchema = z.object({
	deviceId: z.string().trim().min(1).max(80),
	clientSeq: z.number().int().min(0),
	queuedMutations: z.number().int().min(0).max(5000),
	pushEndpointUrl: z.string().url(),
	lighthousePwaScore: z.number().min(0).max(100),
	simulatePushOutage: z.boolean().optional(),
});

export type CreateMobileSyncCursorInput = z.infer<
	typeof CreateMobileSyncCursorInputSchema
>;

export const UpdateMobileSyncCursorInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: MobileSyncCursorStatusSchema.optional(),
	clientSeq: z.number().int().min(0).optional(),
});

export type UpdateMobileSyncCursorInput = z.infer<
	typeof UpdateMobileSyncCursorInputSchema
>;

export type MobileSyncCursorPayload = {
	deviceId: string;
	clientSeq: number;
	queuedMutations: number;
	pushEndpointUrl: string;
	lighthousePwaScore: number;
	pwaSlaMet: boolean;
	cursorDigestSha256: string;
	degraded: boolean;
	fallbackMode: 'opfs_local_queue_defer' | null;
};

export type MobilePwaRequestContext = {
	tenantId: string;
	actorId: string;
};
