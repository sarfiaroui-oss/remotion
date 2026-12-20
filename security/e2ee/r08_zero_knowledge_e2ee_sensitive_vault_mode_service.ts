import {randomUUID} from 'node:crypto';
import {
	aes256GcmDecrypt,
	aes256GcmEncrypt,
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch4Database} from '../../core/database/r09_batch4_store';
import {R08E2eeVaultAdapter} from './r08_zero_knowledge_e2ee_sensitive_vault_mode_adapter';
import {
	CreateVaultItemInputSchema,
	type E2eeVaultPayload,
	R09F18_EVENT_TYPE,
	UpdateVaultItemInputSchema,
} from './r08_zero_knowledge_e2ee_sensitive_vault_mode_schema';

export type RequestContext = {
	tenantId: string;
	actorId: string;
};

export class R08E2eeVaultService {
	private readonly store: R09Batch4Database;
	private readonly adapter: R08E2eeVaultAdapter;
	private readonly breaker: TenantCircuitBreaker;
	private readonly masterSecret: string;

	constructor(store: R09Batch4Database, masterSecret: string) {
		if (masterSecret.length < 32) {
			throw new Error('Vault master secret must be >= 32 characters');
		}
		this.store = store;
		this.adapter = new R08E2eeVaultAdapter(store);
		this.breaker = new TenantCircuitBreaker(5, 30_000, 30_000);
		this.masterSecret = masterSecret;
	}

	create(
		ctx: RequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): {record: EntityRecord<E2eeVaultPayload>; replayed: boolean} {
		if (!idempotencyKey || idempotencyKey.trim().length < 8) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key header (>= 8 chars) is required',
			);
		}

		const rate = this.store.consumeRateLimit(ctx.tenantId, 'R09-F18');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Per-tenant rate limit exceeded for R09-F18',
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
					'Idempotency key refers to a soft-deleted vault entry and cannot be resurrected',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateVaultItemInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F18 E2EE vault payload',
				{issues: parsed.error.issues},
			);
		}

		const input = parsed.data;
		// Fail-closed Zanzibar-style actor membership check
		if (!input.allowedSubjectIds.includes(ctx.actorId)) {
			throw new DomainHttpError(
				403,
				'VAULT_REBAC_DENIED',
				`Actor ${ctx.actorId} is not authorized in vault subject ACL`,
			);
		}

		let degraded = false;
		let fallbackMode: string | null = null;
		if (
			this.breaker.getState(ctx.tenantId) === 'OPEN' ||
			input.simulateKmsOutage
		) {
			if (input.simulateKmsOutage) {
				this.breaker.recordFailure(ctx.tenantId);
			}
			degraded = true;
			fallbackMode = 'local_zero_knowledge_envelope_seal';
		} else {
			this.breaker.recordSuccess(ctx.tenantId);
		}

		// Wrap client-encrypted ciphertext in tenant-bound AES-256-GCM storage envelope
		const envelope = aes256GcmEncrypt(
			JSON.stringify({
				tenantId: ctx.tenantId,
				keyVersion: input.keyVersion,
				clientCiphertextB64: input.clientCiphertextB64,
			}),
			`${this.masterSecret}:${ctx.tenantId}:v${input.keyVersion}`,
		);

		const vaultAuditDigestSha256 = canonicalSha256({
			tenantId: ctx.tenantId,
			vaultName: input.vaultName,
			keyVersion: input.keyVersion,
			clientKeyCommitmentSha256: input.clientKeyCommitmentSha256,
			envelopeTagB64: envelope.tagHex,
		});

		const payload: E2eeVaultPayload = {
			vaultName: input.vaultName,
			keyVersion: input.keyVersion,
			envelopeIvB64: envelope.ivHex,
			envelopeTagB64: envelope.tagHex,
			envelopeCiphertextB64: envelope.ciphertextHex,
			clientKeyCommitmentSha256: input.clientKeyCommitmentSha256,
			allowedSubjectIds: input.allowedSubjectIds,
			requiredRelation: input.requiredRelation,
			rebacVerified: true,
			vaultAuditDigestSha256,
			degraded,
			fallbackMode,
			sealedAt: new Date().toISOString(),
		};

		const id = `vlt_${randomUUID()}`;
		const record = this.adapter.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey,
			status: 'SEALED',
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: 'R09-F18',
			entityId: record.id,
			actorId: ctx.actorId,
			units: 1,
			unitType: 'e2ee_vault_seals',
			idempotencyKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F18_EVENT_TYPE,
			source: '/api/v2/remotion/r08-zero-knowledge-e2ee-sensitive-vault-mode',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'SEALED',
				vaultName: input.vaultName,
				keyVersion: input.keyVersion,
			},
		});

		return {record, replayed: false};
	}

	getById(ctx: RequestContext, id: string): EntityRecord<E2eeVaultPayload> {
		const record = this.adapter.getActiveById(ctx.tenantId, id);
		if (!record) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`E2EE vault entry ${id} not found`,
			);
		}
		if (!record.payload.allowedSubjectIds.includes(ctx.actorId)) {
			throw new DomainHttpError(
				403,
				'VAULT_REBAC_DENIED',
				`Actor ${ctx.actorId} does not hold ${record.payload.requiredRelation} on vault ${id}`,
			);
		}
		return record;
	}

	list(ctx: RequestContext, limit = 50): EntityRecord<E2eeVaultPayload>[] {
		return this.adapter
			.listActive(ctx.tenantId, limit)
			.filter((r) => r.payload.allowedSubjectIds.includes(ctx.actorId));
	}

	update(
		ctx: RequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<E2eeVaultPayload> {
		const parsed = UpdateVaultItemInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F18 update payload',
				{issues: parsed.error.issues},
			);
		}
		const current = this.getById(ctx, id);
		const nextKeyVersion =
			parsed.data.rotateToKeyVersion ?? current.payload.keyVersion;
		if (nextKeyVersion < current.payload.keyVersion) {
			throw new DomainHttpError(
				409,
				'KEY_VERSION_ROLLBACK_FORBIDDEN',
				'Cannot downgrade E2EE vault key version',
			);
		}

		let nextPayload: E2eeVaultPayload = {
			...current.payload,
			keyVersion: nextKeyVersion,
		};

		if (nextKeyVersion > current.payload.keyVersion) {
			const decryptedRaw = aes256GcmDecrypt(
				{
					ivHex: current.payload.envelopeIvB64,
					tagHex: current.payload.envelopeTagB64,
					ciphertextHex: current.payload.envelopeCiphertextB64,
				},
				`${this.masterSecret}:${ctx.tenantId}:v${current.payload.keyVersion}`,
			);
			const inner = JSON.parse(decryptedRaw) as {
				tenantId: string;
				keyVersion: number;
				clientCiphertextB64: string;
			};
			const rewrapped = aes256GcmEncrypt(
				JSON.stringify({
					...inner,
					tenantId: ctx.tenantId,
					keyVersion: nextKeyVersion,
				}),
				`${this.masterSecret}:${ctx.tenantId}:v${nextKeyVersion}`,
			);
			const vaultAuditDigestSha256 = canonicalSha256({
				tenantId: ctx.tenantId,
				vaultName: current.payload.vaultName,
				keyVersion: nextKeyVersion,
				clientKeyCommitmentSha256: current.payload.clientKeyCommitmentSha256,
				envelopeTagB64: rewrapped.tagHex,
			});
			nextPayload = {
				...current.payload,
				keyVersion: nextKeyVersion,
				envelopeIvB64: rewrapped.ivHex,
				envelopeTagB64: rewrapped.tagHex,
				envelopeCiphertextB64: rewrapped.ciphertextHex,
				vaultAuditDigestSha256,
				sealedAt: new Date().toISOString(),
			};
		}

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: parsed.data.status ?? current.status,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F18_EVENT_TYPE,
			source: '/api/v2/remotion/r08-zero-knowledge-e2ee-sensitive-vault-mode',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				keyVersion: nextKeyVersion,
				status: updated.status,
			},
		});

		return updated;
	}

	remove(ctx: RequestContext, id: string): EntityRecord<E2eeVaultPayload> {
		const current = this.adapter.getActiveById(ctx.tenantId, id);
		if (!current) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`E2EE vault entry ${id} not found`,
			);
		}
		if (
			!current.payload.allowedSubjectIds.includes(ctx.actorId) &&
			!current.payload.allowedSubjectIds.includes('*')
		) {
			throw new DomainHttpError(
				403,
				'FORBIDDEN_VAULT_ACL',
				`Actor ${ctx.actorId} is not authorized in vault subject ACL to delete ${id}`,
			);
		}
		const deleted = this.adapter.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: R09F18_EVENT_TYPE,
			source: '/api/v2/remotion/r08-zero-knowledge-e2ee-sensitive-vault-mode',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {action: 'SOFT_DELETED', deletedAt: deleted.deletedAt},
		});
		return deleted;
	}
}
