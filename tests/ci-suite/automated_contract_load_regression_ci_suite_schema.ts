import {z} from 'zod';

export const R09F15_EVENT_TYPE =
	'com.atelier.r09.automated_contract_load_regression_ci_suite.v1' as const;

export const ContractCheckSpecSchema = z.object({
	contractId: z.string().min(1).max(80),
	expectedSchemaHash: z.string().regex(/^[a-f0-9]{64}$/i),
	actualSchemaHash: z.string().regex(/^[a-f0-9]{64}$/i),
	p95LatencyMs: z.number().nonnegative(),
	slaLimitMs: z.number().positive(),
	idorProbeStatus: z.number().int().min(100).max(599),
});

export const CreateCiSuiteRunInputSchema = z.object({
	suiteName: z.string().min(1).max(120),
	commitSha: z.string().min(7).max(64),
	checks: z.array(ContractCheckSpecSchema).min(1).max(100),
	failOnSchemaDrift: z.boolean().default(true),
	failOnIdorLeak: z.boolean().default(true),
	simulateRunnerOutage: z.boolean().optional(),
});

export const UpdateCiSuiteRunInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: z.enum(['PASSED', 'FAILED', 'QUARANTINED']).optional(),
});

export type ContractCheckSpec = z.infer<typeof ContractCheckSpecSchema>;

export type ContractCheckOutcome = {
	contractId: string;
	schemaDriftDetected: boolean;
	idorPassed: boolean;
	slaPassed: boolean;
	passed: boolean;
	failureReasons: string[];
};

export type CiQualitySnapshotPayload = {
	suiteName: string;
	commitSha: string;
	outcomes: ContractCheckOutcome[];
	passedCount: number;
	failedCount: number;
	schemaDriftCount: number;
	idorFailureCount: number;
	snapshotDigestSha256: string;
	degraded: boolean;
	fallbackMode: string | null;
	evaluatedAt: string;
};
