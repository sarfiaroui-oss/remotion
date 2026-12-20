import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	hmacSha256Sign,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import type {R09Batch16Database} from '../../core/database/r09_batch16_store';
import {validateAtelierTemplateListing} from './p5_atelier_orchestrator_template_store_adapter';
import {
	AtelierStoreCreateSchema,
	AtelierStoreUpdateSchema,
	type AtelierStorePayload,
} from './p5_atelier_orchestrator_template_store_schema';

const CIRCUIT_WINDOW_MS = 30_000;
const CIRCUIT_MAX_FAILS = 5;
const RATE_LIMIT_CAPACITY = 40;
const RATE_LIMIT_REFILL_PER_SEC = 20;

export class AtelierTemplateStoreService {
	private readonly failTimestamps = new Map<string, number[]>();
	private readonly buckets = new Map<
		string,
		{tokens: number; lastRefillMs: number}
	>();

	constructor(
		private readonly store: R09Batch16Database,
		private readonly signingSecret: string,
	) {}

	private consumeRateLimit(tenantId: string): void {
		const now = Date.now();
		const bucket = this.buckets.get(tenantId) ?? {
			tokens: RATE_LIMIT_CAPACITY,
			lastRefillMs: now,
		};
		const elapsedSec = Math.max(0, (now - bucket.lastRefillMs) / 1000);
		bucket.tokens = Math.min(
			RATE_LIMIT_CAPACITY,
			bucket.tokens + elapsedSec * RATE_LIMIT_REFILL_PER_SEC,
		);
		bucket.lastRefillMs = now;
		if (bucket.tokens < 1) {
			this.buckets.set(tenantId, bucket);
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				`Rate limit exceeded for tenant ${tenantId}`,
			);
		}
		bucket.tokens -= 1;
		this.buckets.set(tenantId, bucket);
	}

	private assertCircuitClosed(tenantId: string): void {
		const cutoff = Date.now() - CIRCUIT_WINDOW_MS;
		const active = (this.failTimestamps.get(tenantId) ?? []).filter(
			(ts) => ts >= cutoff,
		);
		this.failTimestamps.set(tenantId, active);
		if (active.length >= CIRCUIT_MAX_FAILS) {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				`Atelier store circuit breaker open for tenant ${tenantId}`,
			);
		}
	}

	private recordFailure(tenantId: string, err: unknown): void {
		if (
			err instanceof DomainHttpError &&
			err.status >= 400 &&
			err.status < 500
		) {
			return;
		}
		const cutoff = Date.now() - CIRCUIT_WINDOW_MS;
		const active = (this.failTimestamps.get(tenantId) ?? []).filter(
			(ts) => ts >= cutoff,
		);
		active.push(Date.now());
		this.failTimestamps.set(tenantId, active);
	}

	create(
		tenantId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<AtelierStorePayload>; replayed: boolean} {
		this.consumeRateLimit(tenantId);
		this.assertCircuitClosed(tenantId);
		const existing = this.store.f78AtelierRepo.findByIdempotencyKey(
			tenantId,
			idempotencyKey,
		);
		if (existing) {
			return {record: existing, replayed: true};
		}
		try {
			const parsed = AtelierStoreCreateSchema.safeParse(rawInput);
			if (!parsed.success) {
				throw new DomainHttpError(
					400,
					'VALIDATION_ERROR',
					parsed.error.issues.map((i) => i.message).join('; '),
				);
			}
			const result = validateAtelierTemplateListing(parsed.data);
			const id = `ats_${randomUUID()}`;
			const signatureHex = hmacSha256Sign(
				canonicalSha256({id, tenantId, result}),
				this.signingSecret,
			);
			const record = this.store.f78AtelierRepo.insert({
				id,
				tenantId,
				idempotencyKey,
				status: 'PUBLISHED',
				payload: {...parsed.data, ...result, signatureHex},
			});
			return {record, replayed: false};
		} catch (err) {
			this.recordFailure(tenantId, err);
			throw err;
		}
	}

	getById(tenantId: string, id: string): EntityRecord<AtelierStorePayload> {
		this.consumeRateLimit(tenantId);
		const existing = this.store.f78AtelierRepo.getRawById(tenantId, id);
		if (!existing) {
			throw new DomainHttpError(404, 'NOT_FOUND', `Record ${id} not found`);
		}
		if (existing.deletedAt) {
			throw new DomainHttpError(
				410,
				'RESOURCE_DELETED',
				`Record ${id} has been deleted`,
			);
		}
		return existing;
	}

	list(tenantId: string, limit = 50): EntityRecord<AtelierStorePayload>[] {
		this.consumeRateLimit(tenantId);
		return this.store.f78AtelierRepo.listActive(tenantId, limit);
	}

	update(
		tenantId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<AtelierStorePayload> {
		this.consumeRateLimit(tenantId);
		this.assertCircuitClosed(tenantId);
		const parsed = AtelierStoreUpdateSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues.map((i) => i.message).join('; '),
			);
		}
		const current = this.getById(tenantId, id);
		const merged = {
			name: parsed.data.name ?? current.payload.name,
			templateSlug: current.payload.templateSlug,
			creatorOrgId: current.payload.creatorOrgId,
			connectedRepos: current.payload.connectedRepos,
			priceUsdCents: parsed.data.priceUsdCents ?? current.payload.priceUsdCents,
			creatorRevSharePct: current.payload.creatorRevSharePct,
			ssimQualityScore:
				parsed.data.ssimQualityScore ?? current.payload.ssimQualityScore,
			r22PayoutVerified:
				parsed.data.r22PayoutVerified ?? current.payload.r22PayoutVerified,
			verifiedTemplateCount: current.payload.verifiedTemplateCount,
		};
		const result = validateAtelierTemplateListing(merged);
		const signatureHex = hmacSha256Sign(
			canonicalSha256({id, tenantId, version: current.version + 1, result}),
			this.signingSecret,
		);
		return this.store.f78AtelierRepo.updateWithVersion({
			id,
			tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: 'PUBLISHED',
			payload: {...merged, ...result, signatureHex},
		});
	}

	softDelete(tenantId: string, id: string): EntityRecord<AtelierStorePayload> {
		this.consumeRateLimit(tenantId);
		return this.store.f78AtelierRepo.softDelete(tenantId, id);
	}
}
