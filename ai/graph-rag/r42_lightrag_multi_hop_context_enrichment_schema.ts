import {z} from 'zod';

export const R09F28_EVENT_TYPE =
	'com.atelier.r09.r42_lightrag_multi_hop_context_enrichment.v1' as const;

export const GraphEdgeSchema = z.object({
	fromEntity: z.string().min(1).max(80),
	relation: z.string().min(1).max(60),
	toEntity: z.string().min(1).max(80),
	weight: z.number().min(0.01).max(1).default(1),
});

export const CreateGraphEnrichmentInputSchema = z.object({
	seedEntity: z.string().min(1).max(80),
	maxHops: z.number().int().min(1).max(3).default(2),
	enforceAcyclic: z.boolean().default(true),
	edges: z.array(GraphEdgeSchema).min(1).max(150),
	simulateGraphOutage: z.boolean().optional(),
});

export const UpdateGraphEnrichmentInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: z.enum(['ENRICHED', 'STALE', 'ARCHIVED']).optional(),
});

export type GraphEnrichmentPayload = {
	seedEntity: string;
	maxHops: number;
	reachedEntities: string[];
	traversedEdgeCount: number;
	graphDigestSha256: string;
	degraded: boolean;
	fallbackMode: string | null;
	enrichedAt: string;
};
