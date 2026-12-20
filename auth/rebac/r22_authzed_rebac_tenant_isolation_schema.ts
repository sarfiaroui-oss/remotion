import {z} from 'zod';

export const R09F09_EVENT_TYPE =
	'com.atelier.r09.r22_authzed_rebac_tenant_isolation.v1' as const;

export const RebacTupleSchema = z.object({
	id: z.string().min(1).max(64),
	subject: z.string().min(1).max(120),
	relation: z.enum(['owner', 'editor', 'viewer', 'parent']),
	object: z.string().min(1).max(120),
	dependsOn: z.array(z.string().min(1).max(64)).max(16).default([]),
});

export const RebacCheckSchema = z.object({
	subject: z.string().min(1).max(120),
	requiredRelation: z.enum(['owner', 'editor', 'viewer']),
	object: z.string().min(1).max(120),
});

export const CreateRebacPolicyInputSchema = z.object({
	policyName: z.string().min(1).max(120),
	tuples: z.array(RebacTupleSchema).min(1).max(128),
	checks: z.array(RebacCheckSchema).min(1).max(64),
	simulateAuthzedTimeout: z.boolean().optional(),
});

export const UpdateRebacPolicyInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: z.enum(['ENFORCED', 'DEGRADED', 'AUDITED']).optional(),
	tuples: z.array(RebacTupleSchema).min(1).max(128).optional(),
	checks: z.array(RebacCheckSchema).min(1).max(64).optional(),
});

export type RebacTuple = z.infer<typeof RebacTupleSchema>;
export type RebacCheck = z.infer<typeof RebacCheckSchema>;

export type RebacDecision = {
	subject: string;
	requiredRelation: 'owner' | 'editor' | 'viewer';
	object: string;
	allowed: boolean;
	matchedPath: string[];
};

export type RebacPolicyPayload = {
	policyName: string;
	topologicalTupleOrder: string[];
	tuples: RebacTuple[];
	decisions: RebacDecision[];
	outboxId: string;
	degraded: boolean;
	fallbackMode: string | null;
	evaluatedAt: string;
};
