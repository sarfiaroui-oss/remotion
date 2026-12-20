import {randomUUID} from 'node:crypto';
import {
	aes256GcmEncrypt,
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch2Database} from '../../core/database/r09_batch2_store';
import {R38UnifiedAiRouterAdapter} from './r38_unified_ai_router_dlp_guardrails_adapter';
import {
	type AiModelCandidate,
	type AiRoutingTracePayload,
	CreateAiRouteInputSchema,
	type DlpFinding,
	R09F10_EVENT_TYPE,
	UpdateAiRouteInputSchema,
} from './r38_unified_ai_router_dlp_guardrails_schema';

export type RequestContext = {
	tenantId: string;
	actorId: string;
};

const DLP_RULES: Array<{category: DlpFinding['category']; pattern: RegExp}> = [
	{
		category: 'EMAIL',
		pattern: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
	},
	{
		category: 'SSN',
		pattern: /\b\d{3}-\d{2}-\d{4}\b/g,
	},
	{
		category: 'API_KEY',
		pattern:
			/\b(?:sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})\b/g,
	},
	{
		category: 'CREDIT_CARD',
		pattern: /\b(?:\d[ -]*?){13,19}\b/g,
	},
];

export function isValidLuhn(digits: string): boolean {
	if (!/^\d{13,19}$/.test(digits)) {
		return false;
	}
	let sum = 0;
	let shouldDouble = false;
	for (let i = digits.length - 1; i >= 0; i--) {
		let digit = digits.charCodeAt(i) - 48;
		if (shouldDouble) {
			digit *= 2;
			if (digit > 9) {
				digit -= 9;
			}
		}
		sum += digit;
		shouldDouble = !shouldDouble;
	}
	return sum % 10 === 0;
}

function scanAndRedactDlp(text: string): {
	sanitized: string;
	findings: DlpFinding[];
} {
	let sanitized = text;
	const findings: DlpFinding[] = [];
	for (const rule of DLP_RULES) {
		if (rule.category === 'CREDIT_CARD') {
			let count = 0;
			sanitized = sanitized.replace(rule.pattern, (match) => {
				const digits = match.replace(/[ -]/g, '');
				if (!isValidLuhn(digits)) {
					return match;
				}
				count += 1;
				return `[REDACTED_${rule.category}]`;
			});
			if (count > 0) {
				findings.push({category: rule.category, count});
			}
			continue;
		}
		const matches = sanitized.match(rule.pattern);
		if (matches && matches.length > 0) {
			findings.push({category: rule.category, count: matches.length});
			sanitized = sanitized.replace(
				rule.pattern,
				`[REDACTED_${rule.category}]`,
			);
		}
	}
	return {sanitized, findings};
}

function selectParetoOptimalModel(
	candidates: readonly AiModelCandidate[],
	constraints: {
		maxCostPer1kUsd: number;
		maxLatencyMs: number;
		minQualityScore: number;
	},
): {selected: AiModelCandidate; frontier: AiModelCandidate[]} {
	const eligible = candidates.filter(
		(c) =>
			c.available &&
			c.costPer1kTokensUsd <= constraints.maxCostPer1kUsd &&
			c.p95LatencyMs <= constraints.maxLatencyMs &&
			c.qualityScore >= constraints.minQualityScore,
	);

	if (eligible.length === 0) {
		throw new DomainHttpError(
			422,
			'NO_PARETO_ELIGIBLE_MODEL',
			'No available model satisfies cost, latency, and quality constraints',
		);
	}

	const frontier = eligible.filter((a) => {
		return !eligible.some(
			(b) =>
				b.modelId !== a.modelId &&
				b.costPer1kTokensUsd <= a.costPer1kTokensUsd &&
				b.p95LatencyMs <= a.p95LatencyMs &&
				b.qualityScore >= a.qualityScore &&
				(b.costPer1kTokensUsd < a.costPer1kTokensUsd ||
					b.p95LatencyMs < a.p95LatencyMs ||
					b.qualityScore > a.qualityScore),
		);
	});

	const sorted = [...frontier].sort((a, b) => {
		const scoreA =
			a.qualityScore * 100 - a.costPer1kTokensUsd * 10 - a.p95LatencyMs / 1000;
		const scoreB =
			b.qualityScore * 100 - b.costPer1kTokensUsd * 10 - b.p95LatencyMs / 1000;
		if (scoreB !== scoreA) {
			return scoreB - scoreA;
		}
		return a.modelId.localeCompare(b.modelId);
	});

	return {selected: sorted[0]!, frontier: sorted};
}

export class R38UnifiedAiRouterService {
	private readonly store: R09Batch2Database;
	private readonly adapter: R38UnifiedAiRouterAdapter;
	private readonly breaker: TenantCircuitBreaker;
	private readonly encryptionSecret: string;

	constructor(store: R09Batch2Database, encryptionSecret: string) {
		if (encryptionSecret.length < 32) {
			throw new Error('AI router encryption secret must be >= 32 characters');
		}
		this.store = store;
		this.adapter = new R38UnifiedAiRouterAdapter(store);
		this.breaker = new TenantCircuitBreaker(5, 30_000, 30_000);
		this.encryptionSecret = encryptionSecret;
	}

	create(
		ctx: RequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<AiRoutingTracePayload>; replayed: boolean} {
		const startedAt = performance.now();
		if (!idempotencyKey || idempotencyKey.trim().length < 8) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key header (>= 8 chars) is required',
			);
		}

		const rate = this.store.consumeRateLimit(ctx.tenantId, 'R09-F10');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Per-tenant rate limit exceeded for R09-F10',
				{retryAfterMs: rate.retryAfterMs},
			);
		}

		const existing = this.adapter.findByIdempotencyKey(
			ctx.tenantId,
			idempotencyKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Idempotency key refers to a soft-deleted AI routing trace and cannot be resurrected',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateAiRouteInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F10 AI router payload',
				{issues: parsed.error.issues},
			);
		}

		const input = parsed.data;
		const dlp = scanAndRedactDlp(input.promptText);
		if (input.dlpMode === 'block' && dlp.findings.length > 0) {
			throw new DomainHttpError(
				400,
				'DLP_POLICY_BLOCKED',
				'Fail-closed DLP guardrail blocked sensitive PII/secret content',
				{findings: dlp.findings},
			);
		}

		let degraded = false;
		let fallbackMode: string | null = null;
		let selectedModelId = '';
		let selectedProvider = '';
		let paretoFrontierIds: string[] = [];

		const breakerState = this.breaker.getState(ctx.tenantId);
		if (breakerState === 'OPEN' || input.simulateRouterFault) {
			if (input.simulateRouterFault) {
				this.breaker.recordFailure(ctx.tenantId);
			}
			degraded = true;
			fallbackMode = 'deterministic_local_vllm_fallback';
			selectedModelId = 'local-deterministic-fallback-v1';
			selectedProvider = 'vllm_local';
			paretoFrontierIds = [selectedModelId];
		} else {
			this.breaker.recordSuccess(ctx.tenantId);
			const {selected, frontier} = selectParetoOptimalModel(input.candidates, {
				maxCostPer1kUsd: input.maxCostPer1kUsd,
				maxLatencyMs: input.maxLatencyMs,
				minQualityScore: input.minQualityScore,
			});
			selectedModelId = selected.modelId;
			selectedProvider = selected.provider;
			paretoFrontierIds = frontier.map((f) => f.modelId);
		}

		const sanitizedPromptSha256 = canonicalSha256(dlp.sanitized);
		const encryptedTrace = aes256GcmEncrypt(
			JSON.stringify({
				sanitizedPrompt: dlp.sanitized,
				selectedModelId,
				dlpFindings: dlp.findings,
			}),
			this.encryptionSecret,
		);
		const routerOverheadMs = Number((performance.now() - startedAt).toFixed(3));

		const payload: AiRoutingTracePayload = {
			compositionId: input.compositionId,
			selectedModelId,
			selectedProvider,
			paretoFrontierIds,
			dlpMode: input.dlpMode,
			dlpFindings: dlp.findings,
			sanitizedPromptSha256,
			encryptedTrace,
			routerOverheadMs,
			degraded,
			fallbackMode,
			routedAt: new Date().toISOString(),
		};

		const id = `air_${randomUUID()}`;
		const record = this.adapter.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey,
			status: degraded ? 'FALLBACK_ROUTED' : 'ROUTED',
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: 'R09-F10',
			entityId: record.id,
			actorId: ctx.actorId,
			units: Math.max(1, Math.ceil(dlp.sanitized.length / 4)),
			unitType: 'estimated_prompt_tokens',
			idempotencyKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F10_EVENT_TYPE,
			source: '/api/v2/remotion/r38-unified-ai-router-dlp-guardrails',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'ROUTED',
				selectedModelId,
				dlpFindingsCount: dlp.findings.length,
				degraded,
				routerOverheadMs,
			},
		});

		return {record, replayed: false};
	}

	getById(
		ctx: RequestContext,
		id: string,
	): EntityRecord<AiRoutingTracePayload> {
		const record = this.adapter.getActiveById(ctx.tenantId, id);
		if (!record) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`AI routing trace ${id} not found`,
			);
		}
		return record;
	}

	list(ctx: RequestContext, limit = 50): EntityRecord<AiRoutingTracePayload>[] {
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: RequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<AiRoutingTracePayload> {
		const parsed = UpdateAiRouteInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F10 update payload',
				{issues: parsed.error.issues},
			);
		}
		const current = this.adapter.getActiveById(ctx.tenantId, id);
		if (!current) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`AI routing trace ${id} not found`,
			);
		}

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: parsed.data.status ?? current.status,
			payload: {
				...current.payload,
				dlpMode: parsed.data.dlpMode ?? current.payload.dlpMode,
			},
		});

		this.store.appendAuditEvent({
			eventType: R09F10_EVENT_TYPE,
			source: '/api/v2/remotion/r38-unified-ai-router-dlp-guardrails',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {action: 'UPDATED', version: updated.version},
		});

		return updated;
	}

	remove(ctx: RequestContext, id: string): EntityRecord<AiRoutingTracePayload> {
		const deleted = this.adapter.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: R09F10_EVENT_TYPE,
			source: '/api/v2/remotion/r38-unified-ai-router-dlp-guardrails',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {action: 'SOFT_DELETED', deletedAt: deleted.deletedAt},
		});
		return deleted;
	}
}
