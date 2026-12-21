import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch3Database} from '../../core/database/r09_batch3_store';
import {R24HybridSearchRepositoryAdapter} from './r24_hybrid_lexical_vector_search_adapter_adapter';
import {
	CreateHybridSearchInputSchema,
	type HybridSearchFallbackMode,
	type HybridSearchHit,
	type HybridSearchPayload,
	type HybridSearchRequestContext,
	R09F14_EVENT_TYPE,
	type SearchDocInput,
	UpdateHybridSearchInputSchema,
} from './r24_hybrid_lexical_vector_search_adapter_schema';

const R09F14_FEATURE_ID = 'R09-F14' as const;
const R09F14_AUDIT_SOURCE =
	'/remotion/search/meili/r24_hybrid_lexical_vector_search_adapter' as const;
const RRF_K = 60;
const BM25_K1 = 1.2;
const BM25_B = 0.75;

function roundScore(value: number): number {
	return Number(value.toFixed(6));
}

function tokenize(text: string): string[] {
	return text
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter((token) => token.length > 0);
}

function buildWeightedTermFrequencies(doc: SearchDocInput): {
	tf: Map<string, number>;
	length: number;
} {
	const titleTokens = tokenize(doc.title);
	const bodyTokens = tokenize(doc.body);
	const tagTokens = doc.tags.flatMap((tag) => tokenize(tag));

	const tf = new Map<string, number>();
	for (const token of titleTokens) {
		tf.set(token, (tf.get(token) ?? 0) + 2);
	}
	for (const token of bodyTokens) {
		tf.set(token, (tf.get(token) ?? 0) + 1);
	}
	for (const token of tagTokens) {
		tf.set(token, (tf.get(token) ?? 0) + 1);
	}

	const length = Math.max(
		1,
		titleTokens.length * 2 + bodyTokens.length + tagTokens.length,
	);
	return {tf, length};
}

function computeBm25Scores(
	queryText: string,
	candidates: readonly SearchDocInput[],
): Map<string, number> {
	const scores = new Map<string, number>();
	if (candidates.length === 0) {
		return scores;
	}

	const queryTerms = Array.from(new Set(tokenize(queryText)));
	const indexedDocs = candidates.map((doc) => ({
		docId: doc.docId,
		...buildWeightedTermFrequencies(doc),
	}));

	const totalLength = indexedDocs.reduce((sum, item) => sum + item.length, 0);
	const avgDocLen = Math.max(1, totalLength / indexedDocs.length);
	const docCount = indexedDocs.length;

	const docFreq = new Map<string, number>();
	for (const term of queryTerms) {
		let df = 0;
		for (const item of indexedDocs) {
			if ((item.tf.get(term) ?? 0) > 0) {
				df += 1;
			}
		}
		docFreq.set(term, df);
	}

	for (const item of indexedDocs) {
		let score = 0;
		for (const term of queryTerms) {
			const tf = item.tf.get(term) ?? 0;
			if (tf === 0) {
				continue;
			}
			const df = docFreq.get(term) ?? 0;
			const idf = Math.log(1 + (docCount - df + 0.5) / (df + 0.5));
			const denom =
				tf + BM25_K1 * (1 - BM25_B + BM25_B * (item.length / avgDocLen));
			score += idf * ((tf * (BM25_K1 + 1)) / denom);
		}
		scores.set(item.docId, roundScore(score));
	}

	return scores;
}

function computeCosineSimilarity(
	a: readonly number[],
	b: readonly number[],
): number {
	if (a.length !== b.length) {
		throw new DomainHttpError(
			400,
			'EMBEDDING_DIMENSION_MISMATCH',
			`Document embedding length (${b.length}) does not match query embedding length (${a.length})`,
		);
	}
	let dot = 0;
	let normA = 0;
	let normB = 0;
	for (let i = 0; i < a.length; i += 1) {
		const av = a[i]!;
		const bv = b[i]!;
		dot += av * bv;
		normA += av * av;
		normB += bv * bv;
	}
	if (normA === 0 || normB === 0) {
		return 0;
	}
	return roundScore(dot / (Math.sqrt(normA) * Math.sqrt(normB)));
}

function assertContext(ctx: HybridSearchRequestContext): {
	tenantId: string;
	actorId: string;
} {
	const tenantId = ctx.tenantId?.trim() ?? '';
	const actorId = ctx.actorId?.trim() ?? '';
	if (!tenantId || !actorId) {
		throw new DomainHttpError(
			401,
			'UNAUTHENTICATED',
			'Authenticated tenantId and actorId are required',
		);
	}
	return {tenantId, actorId};
}

export class R24HybridSearchService {
	private readonly store: R09Batch3Database;
	private readonly adapter: R24HybridSearchRepositoryAdapter;
	private readonly circuitBreaker: TenantCircuitBreaker;
	private readonly nowMs: () => number;

	constructor(
		store: R09Batch3Database,
		nowMs: () => number = () => Date.now(),
	) {
		this.store = store;
		this.adapter = new R24HybridSearchRepositoryAdapter(store);
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
		this.nowMs = nowMs;
	}

	getCircuitState(tenantId: string): 'CLOSED' | 'OPEN' | 'HALF_OPEN' {
		return this.circuitBreaker.getState(tenantId, this.nowMs());
	}

	private enforceRateLimit(tenantId: string): void {
		const rl = this.store.consumeRateLimit(tenantId, R09F14_FEATURE_ID);
		if (!rl.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMIT_EXCEEDED',
				'Per-tenant rate limit exceeded for R09-F14',
				{retryAfterMs: rl.retryAfterMs},
			);
		}
	}

	create(
		ctx: HybridSearchRequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<HybridSearchPayload>; replayed: boolean} {
		const {tenantId, actorId} = assertContext(ctx);
		const normalizedKey = idempotencyKey?.trim() ?? '';
		if (normalizedKey.length === 0 || normalizedKey.length > 128) {
			throw new DomainHttpError(
				400,
				'INVALID_IDEMPOTENCY_KEY',
				'Idempotency-Key must be a non-empty string up to 128 characters',
			);
		}

		this.enforceRateLimit(tenantId);

		const existing = this.adapter.findByIdempotencyKey(tenantId, normalizedKey);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted entity',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateHybridSearchInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid hybrid search request payload',
				{issues: parsed.error.issues},
			);
		}

		const input = parsed.data;
		const requiredTag = input.requiredTag ?? null;

		const tenantCandidates: SearchDocInput[] = [];
		let tenantFilteredOutCount = 0;
		for (const doc of input.documents) {
			if (doc.tenantId !== undefined && doc.tenantId !== tenantId) {
				tenantFilteredOutCount += 1;
				continue;
			}
			tenantCandidates.push(doc);
		}

		const candidates: SearchDocInput[] = [];
		let tagFilteredOutCount = 0;
		for (const doc of tenantCandidates) {
			if (requiredTag !== null && !doc.tags.includes(requiredTag)) {
				tagFilteredOutCount += 1;
				continue;
			}
			candidates.push(doc);
		}

		const lexicalScores = computeBm25Scores(input.queryText, candidates);
		const lexicalOrder = [...candidates].sort((a, b) => {
			const diff =
				(lexicalScores.get(b.docId) ?? 0) - (lexicalScores.get(a.docId) ?? 0);
			if (diff !== 0) {
				return diff;
			}
			return a.docId.localeCompare(b.docId);
		});
		const lexicalRankByDoc = new Map<string, number>();
		lexicalOrder.forEach((doc, idx) => {
			lexicalRankByDoc.set(doc.docId, idx + 1);
		});

		const now = this.nowMs();
		const priorCircuitState = this.circuitBreaker.getState(tenantId, now);
		let degraded = false;
		let fallbackMode: HybridSearchFallbackMode = 'none';
		const vectorScores = new Map<string, number>();
		const vectorRankByDoc = new Map<string, number>();

		if (priorCircuitState === 'OPEN') {
			degraded = true;
			fallbackMode = 'lexical_bm25_only';
		} else if (input.simulateVectorOutage === true) {
			this.circuitBreaker.recordFailure(tenantId, now);
			degraded = true;
			fallbackMode = 'lexical_bm25_only';
		} else {
			for (const doc of candidates) {
				vectorScores.set(
					doc.docId,
					computeCosineSimilarity(input.queryEmbedding, doc.embedding),
				);
			}
			const vectorOrder = [...candidates].sort((a, b) => {
				const diff =
					(vectorScores.get(b.docId) ?? 0) - (vectorScores.get(a.docId) ?? 0);
				if (diff !== 0) {
					return diff;
				}
				return a.docId.localeCompare(b.docId);
			});
			vectorOrder.forEach((doc, idx) => {
				vectorRankByDoc.set(doc.docId, idx + 1);
			});
			this.circuitBreaker.recordSuccess(tenantId);
		}

		const circuitState = this.circuitBreaker.getState(tenantId, now);

		const hits: HybridSearchHit[] = candidates
			.map((doc) => {
				const lexRank = lexicalRankByDoc.get(doc.docId)!;
				const lexScore = lexicalScores.get(doc.docId) ?? 0;
				if (degraded) {
					return {
						docId: doc.docId,
						title: doc.title,
						tags: [...doc.tags],
						lexicalScore: lexScore,
						vectorScore: null,
						rrfScore: roundScore(1 / (RRF_K + lexRank)),
						lexicalRank: lexRank,
						vectorRank: null,
					};
				}
				const vecRank = vectorRankByDoc.get(doc.docId)!;
				const vecScore = vectorScores.get(doc.docId) ?? 0;
				const rrfScore = roundScore(
					1 / (RRF_K + lexRank) + 1 / (RRF_K + vecRank),
				);
				return {
					docId: doc.docId,
					title: doc.title,
					tags: [...doc.tags],
					lexicalScore: lexScore,
					vectorScore: vecScore,
					rrfScore,
					lexicalRank: lexRank,
					vectorRank: vecRank,
				};
			})
			.sort((a, b) => {
				if (b.rrfScore !== a.rrfScore) {
					return b.rrfScore - a.rrfScore;
				}
				if (b.lexicalScore !== a.lexicalScore) {
					return b.lexicalScore - a.lexicalScore;
				}
				return a.docId.localeCompare(b.docId);
			})
			.slice(0, input.topK);

		const checkpointChecksum = canonicalSha256({
			tenantId,
			indexName: input.indexName,
			queryText: input.queryText,
			requiredTag,
			degraded,
			fallbackMode,
			hits,
		});

		const payload: HybridSearchPayload = {
			indexName: input.indexName,
			tenantId,
			queryText: input.queryText,
			queryEmbeddingDimensions: input.queryEmbedding.length,
			requiredTag,
			topK: input.topK,
			indexedDocumentCount: input.documents.length,
			candidateCount: candidates.length,
			tenantFilteredOutCount,
			tagFilteredOutCount,
			degraded,
			fallbackMode,
			circuitState,
			hits,
			checkpointChecksum,
		};

		const status = degraded ? 'DEGRADED' : 'SYNCED';
		const id = `srch_${randomUUID()}`;

		const persistTx = this.store.db.transaction(() => {
			const inserted = this.adapter.insert({
				id,
				tenantId,
				idempotencyKey: normalizedKey,
				status,
				payload,
			});

			this.store.recordUsage({
				tenantId,
				featureId: R09F14_FEATURE_ID,
				entityId: inserted.id,
				actorId,
				units: input.documents.length,
				unitType: 'search_docs_indexed',
				idempotencyKey: normalizedKey,
			});

			this.store.appendAuditEvent({
				eventType: R09F14_EVENT_TYPE,
				source: R09F14_AUDIT_SOURCE,
				tenantId,
				actorId,
				entityId: inserted.id,
				data: {
					action: 'created',
					indexName: payload.indexName,
					status,
					degraded: payload.degraded,
					fallbackMode: payload.fallbackMode,
					circuitState: payload.circuitState,
					indexedDocumentCount: payload.indexedDocumentCount,
					hitCount: payload.hits.length,
					checkpointChecksum: payload.checkpointChecksum,
				},
			});

			return inserted;
		});

		const record = persistTx();
		return {record, replayed: false};
	}

	getById(
		ctx: HybridSearchRequestContext,
		id: string,
	): EntityRecord<HybridSearchPayload> {
		const {tenantId} = assertContext(ctx);
		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Search checkpoint ${id} not found`,
			);
		}
		if (raw.tenantId !== tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant read is forbidden',
			);
		}
		if (raw.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				`Search checkpoint ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	list(
		ctx: HybridSearchRequestContext,
		limit = 50,
	): EntityRecord<HybridSearchPayload>[] {
		const {tenantId} = assertContext(ctx);
		return this.adapter.listActive(tenantId, limit);
	}

	update(
		ctx: HybridSearchRequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<HybridSearchPayload> {
		const {tenantId, actorId} = assertContext(ctx);
		this.enforceRateLimit(tenantId);

		const parsed = UpdateHybridSearchInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid hybrid search update payload',
				{issues: parsed.error.issues},
			);
		}

		const current = this.adapter.getRawById(id);
		if (!current) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Search checkpoint ${id} not found`,
			);
		}
		if (current.tenantId !== tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant mutation is forbidden',
			);
		}
		if (current.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				'Soft-deleted entities cannot be modified or resurrected',
			);
		}

		const nextQueryText = parsed.data.queryText ?? current.payload.queryText;
		const nextStatus = parsed.data.status ?? current.status;
		const nextDegraded = nextStatus === 'DEGRADED';
		const nextFallbackMode: HybridSearchFallbackMode = nextDegraded
			? 'lexical_bm25_only'
			: 'none';

		const nextPayload: HybridSearchPayload = {
			...current.payload,
			queryText: nextQueryText,
			degraded: nextDegraded,
			fallbackMode: nextFallbackMode,
			checkpointChecksum: canonicalSha256({
				tenantId,
				indexName: current.payload.indexName,
				queryText: nextQueryText,
				requiredTag: current.payload.requiredTag,
				degraded: nextDegraded,
				fallbackMode: nextFallbackMode,
				hits: current.payload.hits,
			}),
		};

		const updateTx = this.store.db.transaction(() => {
			const updated = this.adapter.updateWithOptimisticLock({
				id,
				tenantId,
				expectedVersion: parsed.data.expectedVersion,
				status: nextStatus,
				payload: nextPayload,
			});

			this.store.appendAuditEvent({
				eventType: R09F14_EVENT_TYPE,
				source: R09F14_AUDIT_SOURCE,
				tenantId,
				actorId,
				entityId: updated.id,
				data: {
					action: 'updated',
					status: updated.status,
					version: updated.version,
					queryText: updated.payload.queryText,
					checkpointChecksum: updated.payload.checkpointChecksum,
				},
			});

			return updated;
		});

		return updateTx();
	}

	remove(
		ctx: HybridSearchRequestContext,
		id: string,
	): EntityRecord<HybridSearchPayload> {
		const {tenantId, actorId} = assertContext(ctx);
		this.enforceRateLimit(tenantId);

		const removeTx = this.store.db.transaction(() => {
			const deleted = this.adapter.softDelete(tenantId, id);

			this.store.appendAuditEvent({
				eventType: R09F14_EVENT_TYPE,
				source: R09F14_AUDIT_SOURCE,
				tenantId,
				actorId,
				entityId: deleted.id,
				data: {
					action: 'deleted',
					status: deleted.status,
					version: deleted.version,
					deletedAt: deleted.deletedAt,
				},
			});

			return deleted;
		});

		return removeTx();
	}
}
