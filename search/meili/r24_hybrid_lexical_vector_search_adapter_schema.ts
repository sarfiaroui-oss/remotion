import {z} from 'zod';

export const R09F14_EVENT_TYPE =
	'com.atelier.r09.r24_hybrid_lexical_vector_search_adapter.v1' as const;

export const SearchDocInputSchema = z.object({
	docId: z.string().trim().min(1).max(80),
	title: z.string().trim().min(1).max(200),
	body: z.string().trim().min(1).max(4000),
	tags: z.array(z.string().trim().min(1).max(64)).max(16).default([]),
	embedding: z.array(z.number().finite()).min(2).max(16),
	tenantId: z.string().trim().min(1).max(80).optional(),
});

export const CreateHybridSearchInputSchema = z.object({
	indexName: z.string().trim().min(1).max(80),
	queryText: z.string().trim().min(1).max(400),
	queryEmbedding: z.array(z.number().finite()).min(2).max(16),
	requiredTag: z.string().trim().min(1).max(64).nullable().optional(),
	topK: z.number().int().min(1).max(50).default(10),
	documents: z.array(SearchDocInputSchema).min(1).max(100),
	simulateVectorOutage: z.boolean().optional(),
});

export const HybridSearchStatusSchema = z.enum([
	'SYNCED',
	'DEGRADED',
	'REINDEXING',
]);

export const UpdateHybridSearchInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: HybridSearchStatusSchema.optional(),
	queryText: z.string().trim().min(1).max(400).optional(),
});

export type SearchDocInput = z.infer<typeof SearchDocInputSchema>;
export type CreateHybridSearchInput = z.infer<
	typeof CreateHybridSearchInputSchema
>;
export type HybridSearchStatus = z.infer<typeof HybridSearchStatusSchema>;
export type UpdateHybridSearchInput = z.infer<
	typeof UpdateHybridSearchInputSchema
>;

export type HybridSearchFallbackMode = 'none' | 'lexical_bm25_only';

export type HybridSearchHit = {
	docId: string;
	title: string;
	tags: string[];
	lexicalScore: number;
	vectorScore: number | null;
	rrfScore: number;
	lexicalRank: number;
	vectorRank: number | null;
};

export type HybridSearchPayload = {
	indexName: string;
	tenantId: string;
	queryText: string;
	queryEmbeddingDimensions: number;
	requiredTag: string | null;
	topK: number;
	indexedDocumentCount: number;
	candidateCount: number;
	tenantFilteredOutCount: number;
	tagFilteredOutCount: number;
	degraded: boolean;
	fallbackMode: HybridSearchFallbackMode;
	circuitState: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
	hits: HybridSearchHit[];
	checkpointChecksum: string;
};

export type HybridSearchRequestContext = {
	tenantId: string;
	actorId: string;
	correlationId?: string;
};
