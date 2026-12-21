import {z} from 'zod';

export const CreateChromiumPoolInputSchema = z.object({
	poolName: z.string().min(1).max(120),
	region: z.string().min(2).max(40).default('us-east-1'),
	warmTabsPerContainer: z.number().int().min(1).max(64).default(8),
	containerCount: z.number().int().min(1).max(128).default(2),
	ramLimitMbPerContainer: z.number().int().min(512).max(65536).default(4096),
	estimatedTabRamMb: z.number().int().min(64).max(4096).default(256),
	maxJobsBeforeRecycle: z.number().int().min(1).max(500).default(50),
	strictOriginCookieWipe: z.boolean().default(true),
	observedWarmStartMs: z.number().min(1).max(5000).default(85),
	coldBootBaselineMs: z.number().min(100).max(15000).default(1400),
	jobsExecutedSinceRecycle: z.number().int().min(0).max(1000).default(0),
});

export const UpdateChromiumPoolInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	poolName: z.string().min(1).max(120).optional(),
	warmTabsPerContainer: z.number().int().min(1).max(64).optional(),
	containerCount: z.number().int().min(1).max(128).optional(),
	maxJobsBeforeRecycle: z.number().int().min(1).max(500).optional(),
	strictOriginCookieWipe: z.boolean().optional(),
	observedWarmStartMs: z.number().min(1).max(5000).optional(),
	jobsExecutedSinceRecycle: z.number().int().min(0).max(1000).optional(),
});

export type CreateChromiumPoolInput = z.infer<
	typeof CreateChromiumPoolInputSchema
>;
export type UpdateChromiumPoolInput = z.infer<
	typeof UpdateChromiumPoolInputSchema
>;

export type ChromiumPoolPayload = {
	poolName: string;
	region: string;
	warmTabsPerContainer: number;
	containerCount: number;
	ramLimitMbPerContainer: number;
	estimatedTabRamMb: number;
	maxJobsBeforeRecycle: number;
	strictOriginCookieWipe: boolean;
	observedWarmStartMs: number;
	coldBootBaselineMs: number;
	jobsExecutedSinceRecycle: number;
	totalWarmTabs: number;
	projectedContainerRamMb: number;
	ramGuardSafe: boolean;
	densityMultiplier: number;
	densityTargetMet: boolean;
	sub200msStartSlaMet: boolean;
	bootCostSavingsPct: number;
	autoRecycleTriggered: boolean;
	recycleReason: string | null;
	poolPlanDigestSha256: string;
	poolAttestationHmac: string;
};
