import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import {
	type R09Batch10Database,
	R09Batch10EntityRepository,
} from '../../core/database/r09_batch10_store';
import {compileBrandTokenLock} from './parametric_brand_token_lock_compiler_adapter';
import {
	type BrandTokenLockPayload,
	CreateBrandTokenLockSchema,
	UpdateBrandTokenLockSchema,
} from './parametric_brand_token_lock_compiler_schema';

const EVENT_TYPE = 'com.atelier.r09.parametric_brand_token_lock_compiler.v1';
const AUDIT_SOURCE = '/api/v2/remotion/parametric-brand-token-lock-compiler';

export class BrandTokenLockCompilerService {
	private readonly store: R09Batch10Database;
	private readonly repo: R09Batch10EntityRepository<BrandTokenLockPayload>;
	private readonly signingSecret: string;

	constructor(store: R09Batch10Database, signingSecret: string) {
		this.store = store;
		this.repo = new R09Batch10EntityRepository<BrandTokenLockPayload>(
			store,
			'remotion_brand_token_locks_f50',
		);
		this.signingSecret = signingSecret;
	}

	private enforceRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, 'f50');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F50 brand-token lock operations',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	create(
		tenantId: string,
		actorId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<BrandTokenLockPayload>; replayed: boolean} {
		this.enforceRateLimit(tenantId);

		const existing = this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted brand-token lock',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateBrandTokenLockSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues.map((i) => i.message).join('; '),
			);
		}

		const {status, payload} = compileBrandTokenLock(
			tenantId,
			parsed.data,
			this.signingSecret,
		);
		const record = this.repo.insert({
			id: `f50_${randomUUID()}`,
			tenantId,
			idempotencyKey,
			status,
			payload,
		});

		this.store.recordUsage({
			tenantId,
			featureId: 'R09-F50',
			entityId: record.id,
			actorId,
			units: payload.usedColors.length + payload.usedFonts.length,
			unitType: 'brand_tokens_compiled',
			idempotencyKey,
		});
		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: record.id,
			data: {
				action: 'CREATED',
				brandKitId: payload.brandKitId,
				tokenCompliancePct: payload.tokenCompliancePct,
				status,
			},
		});
		return {record, replayed: false};
	}

	list(tenantId: string, limit = 50): EntityRecord<BrandTokenLockPayload>[] {
		this.enforceRateLimit(tenantId);
		return this.repo.listActive(tenantId, limit);
	}

	get(tenantId: string, id: string): EntityRecord<BrandTokenLockPayload> {
		this.enforceRateLimit(tenantId);
		const raw = this.repo.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Brand-token lock ${id} not found`,
			);
		}
		if (raw.tenantId !== tenantId) {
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
				`Brand-token lock ${id} has been deleted`,
			);
		}
		return raw;
	}

	update(
		tenantId: string,
		actorId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<BrandTokenLockPayload> {
		this.enforceRateLimit(tenantId);
		const parsed = UpdateBrandTokenLockSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues.map((i) => i.message).join('; '),
			);
		}
		const current = this.get(tenantId, id);
		if (!current.payload.brandKitWriteLockHeld) {
			throw new DomainHttpError(
				403,
				'BRAND_KIT_LOCK_REQUIRED',
				'R22 brand-kit write lock is required to update parametric brand tokens',
			);
		}
		const merged = CreateBrandTokenLockSchema.parse({
			brandKitId: current.payload.brandKitId,
			brandKitWriteLockHeld: current.payload.brandKitWriteLockHeld,
			lockedPalette: current.payload.lockedPalette,
			lockedFonts: current.payload.lockedFonts,
			usedColors: parsed.data.usedColors ?? current.payload.usedColors,
			usedFonts: parsed.data.usedFonts ?? current.payload.usedFonts,
			explicitOverrideSlots:
				parsed.data.explicitOverrideSlots ??
				current.payload.explicitOverrideSlots,
		});

		const compiled = compileBrandTokenLock(
			tenantId,
			merged,
			this.signingSecret,
		);
		const nextStatus = parsed.data.status ?? compiled.status;
		const updated = this.repo.updateWithOptimisticLock({
			id,
			tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextStatus,
			payload: compiled.payload,
		});

		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: updated.id,
			data: {
				action: 'UPDATED',
				version: updated.version,
				status: updated.status,
			},
		});
		return updated;
	}

	remove(
		tenantId: string,
		actorId: string,
		id: string,
	): EntityRecord<BrandTokenLockPayload> {
		this.enforceRateLimit(tenantId);
		const deleted = this.repo.softDelete(tenantId, id);
		this.store.appendAuditEvent({
			eventType: EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId,
			actorId,
			entityId: deleted.id,
			data: {action: 'SOFT_DELETED', version: deleted.version},
		});
		return deleted;
	}
}
