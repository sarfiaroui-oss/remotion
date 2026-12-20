import {z} from 'zod';

export const R09F35_EVENT_TYPE =
	'com.atelier.r09.self_optimizing_autonomous_domain_agent_v2.v1' as const;

export const PlanStepSchema = z.object({
	id: z.string().min(1).max(60),
	action: z.string().min(1).max(160),
	dependsOn: z.array(z.string().min(1).max(60)).default([]),
	estimatedMs: z.number().positive(),
});

export const CreateAutonomousAgentRunInputSchema = z.object({
	goal: z.string().min(1).max(400),
	maxIterations: z.number().int().min(1).max(12).default(5),
	budgetCents: z.number().int().min(1).max(100_000).default(500),
	sandboxSpinUpMs: z.number().positive(),
	planSteps: z.array(PlanStepSchema).min(1).max(40),
	simulatePlannerOutage: z.boolean().optional(),
});

export const UpdateAutonomousAgentRunInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: z.enum(['PLANNED', 'RUNNING', 'COMPLETED', 'ABORTED']).optional(),
});

export type AutonomousAgentRunPayload = {
	goal: string;
	maxIterations: number;
	budgetCents: number;
	sandboxSpinUpMs: number;
	spinUpSlaMet: boolean;
	executionOrder: string[];
	planDigestSha256: string;
	degraded: boolean;
	fallbackMode: string | null;
	plannedAt: string;
};
