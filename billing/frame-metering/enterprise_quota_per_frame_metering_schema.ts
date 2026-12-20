import {z} from 'zod';

export const PlanTierSchema = z.enum(['free', 'pro', 'team', 'enterprise']);

export const FrameResolutionSchema = z.enum(['720p', '1080p', '4k']);

export const CapStateSchema = z.enum([
	'ok',
	'soft_cap_warning',
	'hard_cap_circuit_break',
]);

export const FrameMeteringCreateSchema = z
	.object({
		name: z.string().trim().min(2).max(120),
		planTier: PlanTierSchema,
		resolution: FrameResolutionSchema,
		framesRequested: z.number().int().positive(),
		monthlyFrameQuota: z.number().int().positive(),
		framesAlreadyUsed: z.number().int().min(0).default(0),
		softCapPct: z.number().min(50).max(99).default(85),
		hardCapPct: z.number().min(95).max(100).default(100),
		simulateMeterLag: z.boolean().default(false),
		ratePerThousandFramesCents: z.number().min(0).default(40),
	})
	.refine((data) => data.softCapPct <= data.hardCapPct, {
		message: 'softCapPct must be less than or equal to hardCapPct',
		path: ['softCapPct'],
	});

export const FrameMeteringUpdateSchema = z
	.object({
		expectedVersion: z.number().int().positive(),
		name: z.string().trim().min(2).max(120).optional(),
		planTier: PlanTierSchema.optional(),
		resolution: FrameResolutionSchema.optional(),
		framesRequested: z.number().int().positive().optional(),
		monthlyFrameQuota: z.number().int().positive().optional(),
		framesAlreadyUsed: z.number().int().min(0).optional(),
		softCapPct: z.number().min(50).max(99).optional(),
		hardCapPct: z.number().min(95).max(100).optional(),
		simulateMeterLag: z.boolean().optional(),
		ratePerThousandFramesCents: z.number().min(0).optional(),
	})
	.refine(
		(data) =>
			data.softCapPct === undefined ||
			data.hardCapPct === undefined ||
			data.softCapPct <= data.hardCapPct,
		{
			message: 'softCapPct must be less than or equal to hardCapPct',
			path: ['softCapPct'],
		},
	);

export const FrameMeteringPayloadSchema = z.object({
	name: z.string().trim().min(2).max(120),
	planTier: PlanTierSchema,
	resolution: FrameResolutionSchema,
	resolutionMultiplier: z.number().positive(),
	framesRequested: z.number().int().positive(),
	monthlyFrameQuota: z.number().int().positive(),
	framesAlreadyUsed: z.number().int().min(0),
	softCapPct: z.number().min(50).max(99),
	hardCapPct: z.number().min(95).max(100),
	simulateMeterLag: z.boolean(),
	ratePerThousandFramesCents: z.number().min(0),
	projectedTotalFrames: z.number().int().min(0),
	conservativeReserveFrames: z.number().int().min(0),
	utilizationPct: z.number().min(0),
	billableCents: z.number().int().min(0),
	capState: CapStateSchema,
	unbilledOveragePct: z.literal(0),
	meterEventHash: z.string().regex(/^[a-f0-9]{64}$/),
	signatureHex: z.string().regex(/^[a-f0-9]{64}$/),
	auditSummary: z.string().min(1),
});

export type FrameMeteringCreateInput = z.infer<
	typeof FrameMeteringCreateSchema
>;
export type FrameMeteringUpdateInput = z.infer<
	typeof FrameMeteringUpdateSchema
>;
export type FrameMeteringPayload = z.infer<typeof FrameMeteringPayloadSchema>;
export type FrameMeteringPlanTier = z.infer<typeof PlanTierSchema>;
export type FrameMeteringResolution = z.infer<typeof FrameResolutionSchema>;
export type FrameMeteringCapState = z.infer<typeof CapStateSchema>;
