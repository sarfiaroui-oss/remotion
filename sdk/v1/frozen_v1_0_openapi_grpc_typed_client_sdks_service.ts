import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import {R09Batch4Database} from '../../core/database/r09_batch4_store';
import {FrozenSdkContractRepositoryAdapter} from './frozen_v1_0_openapi_grpc_typed_client_sdks_adapter';
import {
	CreateSdkGrantInputSchema,
	R09F16_EVENT_TYPE,
	type SdkEndpointContract,
	type SdkGrantPayload,
	type SdkLanguageArtifact,
	type SdkRequestContext,
	type SdkTargetLanguage,
	UpdateSdkGrantInputSchema,
} from './frozen_v1_0_openapi_grpc_typed_client_sdks_schema';

const FEATURE_ID = 'R09-F16' as const;
const EVENT_SOURCE = '/sdk/v1/frozen-contracts' as const;
const FALLBACK_MODE = 'cached_frozen_openapi_bundle' as const;

function sanitizeSlug(raw: string): string {
	const cleaned = raw
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return cleaned.length > 0 ? cleaned : 'remotion-sdk';
}

function formatPackageName(
	sdkName: string,
	language: SdkTargetLanguage,
): string {
	const slug = sanitizeSlug(sdkName);
	switch (language) {
		case 'typescript':
			return `@remotion/${slug}-sdk`;
		case 'python':
			return `remotion_${slug.replace(/-/g, '_')}_sdk`;
		case 'go':
			return `github.com/remotion-dev/${slug}-sdk-go/v1`;
		case 'rust':
			return `remotion-${slug}-sdk`;
	}
}

export class FrozenSdkContractService {
	private readonly store: R09Batch4Database;
	private readonly adapter: FrozenSdkContractRepositoryAdapter;
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(store: R09Batch4Database) {
		this.store = store;
		this.adapter = new FrozenSdkContractRepositoryAdapter(store);
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private assertRateLimit(tenantId: string): void {
		const decision = this.store.consumeRateLimit(tenantId, FEATURE_ID);
		if (!decision.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for Frozen v1.0 SDK contract operations',
				{retryAfterMs: decision.retryAfterMs},
			);
		}
	}

	private parseInput<T>(schema: z.ZodType<T>, rawInput: unknown): T {
		const parsed = schema.safeParse(rawInput);
		if (!parsed.success) {
			const message = parsed.error.issues
				.map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
				.join('; ');
			throw new DomainHttpError(400, 'VALIDATION_ERROR', message);
		}
		return parsed.data;
	}

	private buildContractHashes(input: {
		sdkName: string;
		contractVersion: '1.0.0';
		endpoints: SdkEndpointContract[];
		scopes: string[];
	}): {
		openapiSpecSha256: string;
		grpcProtoSha256: string;
		contractFingerprintSha256: string;
	} {
		const canonicalEndpoints = [...input.endpoints].sort((a, b) => {
			const byOp = a.operationId.localeCompare(b.operationId);
			if (byOp !== 0) {
				return byOp;
			}
			const byMethod = a.method.localeCompare(b.method);
			if (byMethod !== 0) {
				return byMethod;
			}
			return a.path.localeCompare(b.path);
		});
		const canonicalScopes = [...new Set(input.scopes)].sort();

		const openapiSpecSha256 = canonicalSha256({
			protocol: 'openapi-3.1',
			contractVersion: input.contractVersion,
			sdkName: input.sdkName,
			endpoints: canonicalEndpoints,
		});

		const grpcProtoSha256 = canonicalSha256({
			protocol: 'grpc-proto3',
			contractVersion: input.contractVersion,
			sdkName: input.sdkName,
			endpoints: canonicalEndpoints,
		});

		const contractFingerprintSha256 = canonicalSha256({
			contractVersion: input.contractVersion,
			openapiSpecSha256,
			grpcProtoSha256,
			scopes: canonicalScopes,
		});

		return {
			openapiSpecSha256,
			grpcProtoSha256,
			contractFingerprintSha256,
		};
	}

	private buildLanguageArtifacts(input: {
		sdkName: string;
		contractVersion: '1.0.0';
		targetLanguages: SdkTargetLanguage[];
		contractFingerprintSha256: string;
		openapiSpecSha256: string;
		grpcProtoSha256: string;
		mode: 'live_codegen' | typeof FALLBACK_MODE;
	}): Record<string, SdkLanguageArtifact> {
		const artifacts: Record<string, SdkLanguageArtifact> = {};
		for (const language of input.targetLanguages) {
			const packageName = formatPackageName(input.sdkName, language);
			const artifactSha256 = canonicalSha256({
				mode: input.mode,
				language,
				packageName,
				contractVersion: input.contractVersion,
				contractFingerprintSha256: input.contractFingerprintSha256,
				openapiSpecSha256: input.openapiSpecSha256,
				grpcProtoSha256: input.grpcProtoSha256,
			});
			artifacts[language] = {
				language,
				packageName,
				artifactSha256,
				openapiSpecSha256: input.openapiSpecSha256,
				grpcProtoSha256: input.grpcProtoSha256,
			};
		}
		return artifacts;
	}

	getCircuitBreakerState(tenantId: string): 'CLOSED' | 'OPEN' | 'HALF_OPEN' {
		return this.circuitBreaker.getState(tenantId);
	}

	create(
		ctx: SdkRequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<SdkGrantPayload>; replayed: boolean} {
		const trimmedKey = idempotencyKey.trim();
		if (trimmedKey.length === 0) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key header is required',
			);
		}

		this.assertRateLimit(ctx.tenantId);

		const existing = this.adapter.findByIdempotencyKey(
			ctx.tenantId,
			trimmedKey,
		);
		if (existing !== null) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted SDK grant',
				);
			}
			return {record: existing, replayed: true};
		}

		const input = this.parseInput(CreateSdkGrantInputSchema, rawInput);

		const breakingEndpoints = input.endpoints.filter(
			(endpoint) => endpoint.breakingChange === true,
		);
		if (breakingEndpoints.length > 0) {
			throw new DomainHttpError(
				400,
				'FROZEN_CONTRACT_BREAK',
				`Breaking changes are forbidden on frozen 1.0.0 contract: ${breakingEndpoints
					.map((ep) => ep.operationId)
					.join(', ')}`,
				{
					breakingOperationIds: breakingEndpoints.map((ep) => ep.operationId),
				},
			);
		}

		const uniqueLanguages = Array.from(new Set(input.targetLanguages));
		const uniqueScopes = Array.from(new Set(input.scopes));

		const {openapiSpecSha256, grpcProtoSha256, contractFingerprintSha256} =
			this.buildContractHashes({
				sdkName: input.sdkName,
				contractVersion: input.contractVersion,
				endpoints: input.endpoints,
				scopes: uniqueScopes,
			});

		const breakerState = this.circuitBreaker.getState(ctx.tenantId);
		const useFallback =
			breakerState === 'OPEN' || input.simulateCodegenOutage === true;

		if (input.simulateCodegenOutage === true) {
			this.circuitBreaker.recordFailure(ctx.tenantId);
		} else if (!useFallback) {
			this.circuitBreaker.recordSuccess(ctx.tenantId);
		}

		const degraded = useFallback;
		const fallbackMode: typeof FALLBACK_MODE | null = useFallback
			? FALLBACK_MODE
			: null;

		const languageArtifacts = this.buildLanguageArtifacts({
			sdkName: input.sdkName,
			contractVersion: input.contractVersion,
			targetLanguages: uniqueLanguages,
			contractFingerprintSha256,
			openapiSpecSha256,
			grpcProtoSha256,
			mode: useFallback ? FALLBACK_MODE : 'live_codegen',
		});

		const payload: SdkGrantPayload = {
			sdkName: input.sdkName,
			contractVersion: input.contractVersion,
			targetLanguages: uniqueLanguages,
			endpoints: input.endpoints,
			scopes: uniqueScopes,
			contractFingerprintSha256,
			openapiSpecSha256,
			grpcProtoSha256,
			languageArtifacts,
			degraded,
			fallbackMode,
		};

		const recordId = `sdk_${randomUUID()}`;
		const record = this.adapter.insert({
			id: recordId,
			tenantId: ctx.tenantId,
			idempotencyKey: trimmedKey,
			status: 'FROZEN',
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: FEATURE_ID,
			entityId: record.id,
			actorId: ctx.actorId,
			units: input.endpoints.length,
			unitType: 'sdk_contract_endpoints',
			idempotencyKey: trimmedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F16_EVENT_TYPE,
			source: EVENT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'created',
				sdkName: payload.sdkName,
				contractVersion: payload.contractVersion,
				contractFingerprintSha256: payload.contractFingerprintSha256,
				targetLanguages: payload.targetLanguages,
				endpointCount: payload.endpoints.length,
				degraded: payload.degraded,
				fallbackMode: payload.fallbackMode,
			},
		});

		return {record, replayed: false};
	}

	getById(ctx: SdkRequestContext, id: string): EntityRecord<SdkGrantPayload> {
		this.assertRateLimit(ctx.tenantId);

		const raw = this.adapter.getRawById(id);
		if (raw === null) {
			throw new DomainHttpError(404, 'NOT_FOUND', `SDK grant ${id} not found`);
		}
		if (raw.tenantId !== ctx.tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant access is forbidden',
			);
		}
		if (raw.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				`SDK grant ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	list(ctx: SdkRequestContext, limit = 50): EntityRecord<SdkGrantPayload>[] {
		this.assertRateLimit(ctx.tenantId);
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: SdkRequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<SdkGrantPayload> {
		this.assertRateLimit(ctx.tenantId);

		const input = this.parseInput(UpdateSdkGrantInputSchema, rawInput);
		const raw = this.adapter.getRawById(id);
		if (raw === null) {
			throw new DomainHttpError(404, 'NOT_FOUND', `SDK grant ${id} not found`);
		}
		if (raw.tenantId !== ctx.tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant mutation is forbidden',
			);
		}
		if (raw.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				'Soft-deleted entities cannot be modified or resurrected',
			);
		}

		const nextStatus = input.status ?? raw.status;
		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: input.expectedVersion,
			status: nextStatus,
			payload: raw.payload,
		});

		this.store.appendAuditEvent({
			eventType: R09F16_EVENT_TYPE,
			source: EVENT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'updated',
				previousStatus: raw.status,
				status: updated.status,
				version: updated.version,
			},
		});

		return updated;
	}

	remove(ctx: SdkRequestContext, id: string): EntityRecord<SdkGrantPayload> {
		this.assertRateLimit(ctx.tenantId);

		const deleted = this.adapter.softDelete(ctx.tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F16_EVENT_TYPE,
			source: EVENT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {
				action: 'deleted',
				status: deleted.status,
				version: deleted.version,
				deletedAt: deleted.deletedAt,
			},
		});

		return deleted;
	}
}
