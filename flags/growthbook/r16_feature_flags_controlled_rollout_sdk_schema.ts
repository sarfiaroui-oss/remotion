import {z} from 'zod';

export const R09F25_FEATURE_ID = 'R09-F25' as const;
export const R09F25_TABLE = 'remotion_experiment_assignments_f25' as const;
export const R09F25_EVENT_TYPE =
	'com.atelier.r09.r16_feature_flags_controlled_rollout_sdk.v1' as const;

export const FlagVariantSchema = z
	.object({
		key: z.string().min(1).max(40),
		weight: z.number().int().min(1).max(100),
	})
	.strict();

export const CreateFlagAssignmentInputSchema = z
	.object({
		flagKey: z.string().regex(/^[a-z0-9_.-]{2,80}$/),
		subjectKey: z.string().min(1).max(120),
		rolloutPct: z.number().min(0).max(100),
		variants: z.array(FlagVariantSchema).min(1).max(8),
		killSwitchActive: z.boolean().default(false),
		simulateFlagServerOutage: z.boolean().optional(),
	})
	.strict();

export const UpdateFlagAssignmentInputSchema = z
	.object({
		expectedVersion: z.number().int().min(1),
		rolloutPct: z.number().min(0).max(100).optional(),
		killSwitchActive: z.boolean().optional(),
		status: z.enum(['ACTIVE', 'PAUSED', 'ROLLED_BACK']).optional(),
	})
	.strict();

export type FlagVariant = z.infer<typeof FlagVariantSchema>;
export type CreateFlagAssignmentInput = z.infer<
	typeof CreateFlagAssignmentInputSchema
>;
export type UpdateFlagAssignmentInput = z.infer<
	typeof UpdateFlagAssignmentInputSchema
>;

export type FlagAssignmentStatus = 'ACTIVE' | 'PAUSED' | 'ROLLED_BACK';

export type FeatureFlagAssignmentPayload = {
	flagKey: string;
	subjectKey: string;
	rolloutPct: number;
	variants: FlagVariant[];
	killSwitchActive: boolean;
	bucketHash: string;
	bucketBasisPoints: number;
	inRollout: boolean;
	assignedVariant: string;
	degraded: boolean;
	fallbackMode: 'local_embedded_flag_rules' | null;
	evaluatedAt: string;
};

export type FeatureFlagContext = {
	tenantId: string;
	actorId: string;
	correlationId?: string;
};
