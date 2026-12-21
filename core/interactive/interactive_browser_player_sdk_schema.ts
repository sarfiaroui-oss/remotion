import {z} from 'zod';

export const R09F07_EVENT_TYPE =
	'com.atelier.r09.interactive_browser_player_sdk.v1';

export const PlayerTriggerSchema = z.object({
	triggerId: z.string().trim().min(1).max(64),
	frame: z.number().int().min(0),
	eventName: z.string().trim().min(1).max(80),
	targetWebhookUrl: z.string().nullable(),
	maxRetries: z.number().int().min(0).max(8).default(3),
	baseBackoffMs: z.number().int().min(50).max(5000).default(200),
});

export const CreatePlayerSdkConfigInputSchema = z.object({
	compositionId: z.string().trim().min(1).max(120),
	durationInFrames: z.number().int().min(1).max(300000),
	fps: z.number().int().min(1).max(120),
	controlsEnabled: z.boolean().default(true),
	loop: z.boolean().default(false),
	triggers: z.array(PlayerTriggerSchema).min(1).max(100),
	simulateDownstreamFailure: z.boolean().optional(),
});

export const UpdatePlayerSdkConfigInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	controlsEnabled: z.boolean().optional(),
	loop: z.boolean().optional(),
	status: z.enum(['READY', 'PAUSED', 'DEGRADED']).optional(),
	triggers: z.array(PlayerTriggerSchema).min(1).max(100).optional(),
});

export type PlayerTrigger = z.infer<typeof PlayerTriggerSchema>;
export type CreatePlayerSdkConfigInput = z.infer<
	typeof CreatePlayerSdkConfigInputSchema
>;
export type UpdatePlayerSdkConfigInput = z.infer<
	typeof UpdatePlayerSdkConfigInputSchema
>;

export type PlayerSdkStatus = 'READY' | 'PAUSED' | 'DEGRADED';

export type ScheduledTriggerPlan = {
	triggerId: string;
	frame: number;
	eventName: string;
	targetWebhookUrl: string | null;
	targetHost: string | null;
	maxRetries: number;
	baseBackoffMs: number;
	backoffScheduleMs: number[];
	cloudEventId: string;
	cloudEventType: string;
	deliverySignature: string;
	circuitState: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
	degraded: boolean;
	fallbackMode: 'none' | 'durable_queue_buffered';
	outboxId: string | null;
};

export type PlayerSdkPayload = {
	compositionId: string;
	durationInFrames: number;
	fps: number;
	controlsEnabled: boolean;
	loop: boolean;
	triggers: PlayerTrigger[];
	triggerPlans: ScheduledTriggerPlan[];
	degraded: boolean;
	fallbackMode: 'none' | 'durable_queue_buffered';
	sdkChecksum: string;
};

export type PlayerSdkRequestContext = {
	tenantId: string;
	actorId: string;
};
