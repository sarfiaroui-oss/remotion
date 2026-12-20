import {z} from 'zod';

export const R09F21_EVENT_TYPE =
	'com.atelier.r09.edge_caching_streaming_latency_optimization.v1' as const;

export const EdgeCachePolicyStatusSchema = z.enum([
	'ACTIVE',
	'BYPASSED',
	'PURGING',
]);

export type EdgeCachePolicyStatus = z.infer<typeof EdgeCachePolicyStatusSchema>;

export const CreateEdgeCachePolicyInputSchema = z.object({
	routePattern: z.string().min(1).max(160),
	cacheTtlSeconds: z.number().int().min(1).max(86400),
	staleWhileRevalidateSeconds: z.number().int().min(0).max(86400).default(60),
	singleflightEnabled: z.boolean().default(true),
	baselineP95Ms: z.number().positive(),
	observedP95Ms: z.number().positive(),
	simulateEdgeOutage: z.boolean().optional(),
});

export type CreateEdgeCachePolicyInput = z.infer<
	typeof CreateEdgeCachePolicyInputSchema
>;

export const UpdateEdgeCachePolicyInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	cacheTtlSeconds: z.number().int().min(1).max(86400).optional(),
	status: EdgeCachePolicyStatusSchema.optional(),
});

export type UpdateEdgeCachePolicyInput = z.infer<
	typeof UpdateEdgeCachePolicyInputSchema
>;

export type EdgeCacheFallbackMode = 'origin_direct_streaming';

export type EdgeCachePolicyPayload = {
	routePattern: string;
	cacheTtlSeconds: number;
	staleWhileRevalidateSeconds: number;
	singleflightEnabled: boolean;
	singleflightKeySha256: string;
	baselineP95Ms: number;
	observedP95Ms: number;
	latencyReductionPct: number;
	slaMet: boolean;
	degraded: boolean;
	fallbackMode: EdgeCacheFallbackMode | null;
	circuitState: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
};
