import {z} from 'zod';

export const OverlayKindSchema = z.enum([
	'R22_FORM',
	'CTA_BUTTON',
	'POLL',
	'INFO_CARD',
]);

export const BranchOptionSchema = z.object({
	id: z.string().min(1).max(64),
	label: z.string().min(1).max(120),
	targetNodeId: z.string().min(1).max(64).optional(),
});

export const OverlayConfigSchema = z.object({
	id: z.string().min(1).max(64),
	kind: OverlayKindSchema,
	label: z.string().min(1).max(120),
	formId: z.string().min(1).max(128).optional(),
	ctaUrl: z.string().url().max(2048).optional(),
	triggerAtMs: z.number().int().nonnegative(),
	durationMs: z.number().int().positive(),
});

export const BranchingNodeSchema = z.object({
	id: z.string().min(1).max(64),
	title: z.string().min(1).max(160),
	compositionId: z.string().min(2).max(128),
	durationMs: z.number().int().positive().max(3_600_000),
	dependsOn: z.array(z.string().min(1).max(64)).max(32).default([]),
	options: z.array(BranchOptionSchema).max(8).default([]),
	overlays: z.array(OverlayConfigSchema).max(16).default([]),
});

export const TelemetryPolicySchema = z.object({
	requireExplicitConsent: z.boolean().default(true),
	clickLogRetentionDays: z.number().int().min(1).max(365).default(30),
	anonymizeIp: z.boolean().default(true),
});

export const MobileFallbackSchema = z.object({
	posterUrl: z.string().url().max(2048),
	mutedAutoplayFallback: z.literal(true).default(true),
	prefersReducedMotionPoster: z.boolean().default(true),
});

export const PlayerStatusSchema = z.enum(['READY', 'PUBLISHED', 'ARCHIVED']);

export const CreateInteractiveBranchingPlayerSchema = z.object({
	title: z.string().min(2).max(160),
	compositionId: z.string().min(2).max(128),
	entryNodeId: z.string().min(1).max(64),
	nodes: z.array(BranchingNodeSchema).min(1).max(64),
	telemetryPolicy: TelemetryPolicySchema.default({
		requireExplicitConsent: true,
		clickLogRetentionDays: 30,
		anonymizeIp: true,
	}),
	mobileFallback: MobileFallbackSchema,
	webhookUrl: z.string().url().max(2048).optional(),
});

export type CreateInteractiveBranchingPlayerInput = z.infer<
	typeof CreateInteractiveBranchingPlayerSchema
>;

export const UpdateInteractiveBranchingPlayerSchema = z.object({
	expectedVersion: z.number().int().min(1),
	title: z.string().min(2).max(160).optional(),
	compositionId: z.string().min(2).max(128).optional(),
	entryNodeId: z.string().min(1).max(64).optional(),
	nodes: z.array(BranchingNodeSchema).min(1).max(64).optional(),
	telemetryPolicy: TelemetryPolicySchema.optional(),
	mobileFallback: MobileFallbackSchema.optional(),
	webhookUrl: z.string().url().max(2048).nullable().optional(),
	status: PlayerStatusSchema.optional(),
});

export type UpdateInteractiveBranchingPlayerInput = z.infer<
	typeof UpdateInteractiveBranchingPlayerSchema
>;

export type BranchOption = z.infer<typeof BranchOptionSchema>;
export type OverlayConfig = z.infer<typeof OverlayConfigSchema>;
export type BranchingNode = z.infer<typeof BranchingNodeSchema>;
export type TelemetryPolicy = z.infer<typeof TelemetryPolicySchema>;
export type MobileFallback = z.infer<typeof MobileFallbackSchema>;
export type PlayerStatus = z.infer<typeof PlayerStatusSchema>;

export type InteractiveBranchingPlayerPayload = {
	title: string;
	compositionId: string;
	entryNodeId: string;
	nodes: BranchingNode[];
	topologicalOrder: string[];
	nodeCount: number;
	overlayCount: number;
	telemetryPolicy: TelemetryPolicy;
	mobileFallback: MobileFallback;
	webhookUrl: string | null;
	playerManifestHash: string;
	playerManifestSignature: string;
};
