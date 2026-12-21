import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	hmacSha256Sign,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import type {R09Batch15Database} from '../../core/database/r09_batch15_store';
import {inspectUntrustedTsxAst} from './sandboxed_multi_tenant_tsx_ast_guard_adapter';
import {
	TsxAstGuardCreateSchema,
	TsxAstGuardUpdateSchema,
	type TsxAstGuardPayload,
} from './sandboxed_multi_tenant_tsx_ast_guard_schema';

const CIRCUIT_WINDOW_MS = 30_000;
const CIRCUIT_MAX_FAILS = 5;
const RATE_LIMIT_CAPACITY = 40;
const RATE_LIMIT_REFILL_PER_SEC = 20;

export class TsxAstGuardService {
	private readonly failTimestamps = new Map<string, number[]>();
	private readonly buckets = new Map<
		string,
		{tokens: number; lastRefillMs: number}
	>();

	constructor(
		private readonly store: R09Batch15Database,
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
				`TSX AST guard circuit breaker open for tenant ${tenantId}`,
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
	): {record: EntityRecord<TsxAstGuardPayload>; replayed: boolean} {
		this.consumeRateLimit(tenantId);
		this.assertCircuitClosed(tenantId);

		const existing = this.store.f74TsxGuardRepo.findByIdempotencyKey(
			tenantId,
			idempotencyKey,
		);
		if (existing) {
			return {record: existing, replayed: true};
		}

		try {
			const parsed = TsxAstGuardCreateSchema.safeParse(rawInput);
			if (!parsed.success) {
				throw new DomainHttpError(
					400,
					'VALIDATION_ERROR',
					parsed.error.issues.map((i) => i.message).join('; '),
				);
			}
			const audit = inspectUntrustedTsxAst(parsed.data);
			const id = `ast_${randomUUID()}`;
			const signatureHex = hmacSha256Sign(
				canonicalSha256({id, tenantId, audit}),
				this.signingSecret,
			);
			const payload: TsxAstGuardPayload = {
				...parsed.data,
				sandboxMode: 'v8_isolate_ast_allowlist',
				...audit,
				signatureHex,
			};
			const record = this.store.f74TsxGuardRepo.insert({
				id,
				tenantId,
				idempotencyKey,
				status: 'VERIFIED',
				payload,
			});
			return {record, replayed: false};
		} catch (err) {
			this.recordFailure(tenantId, err);
			throw err;
		}
	}

	getById(tenantId: string, id: string): EntityRecord<TsxAstGuardPayload> {
		this.consumeRateLimit(tenantId);
		const existing = this.store.f74TsxGuardRepo.getIncludingDeletedById(
			tenantId,
			id,
		);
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

	list(tenantId: string, limit = 50): EntityRecord<TsxAstGuardPayload>[] {
		this.consumeRateLimit(tenantId);
		return this.store.f74TsxGuardRepo.listActive(tenantId, limit);
	}

	update(
		tenantId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<TsxAstGuardPayload> {
		this.consumeRateLimit(tenantId);
		this.assertCircuitClosed(tenantId);
		const parsed = TsxAstGuardUpdateSchema.safeParse(rawInput);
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
			compositionName: current.payload.compositionName,
			tsxSource: parsed.data.tsxSource ?? current.payload.tsxSource,
			requestedImports:
				parsed.data.requestedImports ?? current.payload.requestedImports,
			isolateMemoryMb:
				parsed.data.isolateMemoryMb ?? current.payload.isolateMemoryMb,
			timeoutMs: parsed.data.timeoutMs ?? current.payload.timeoutMs,
			allowCuratedMirrorFallback: current.payload.allowCuratedMirrorFallback,
		};
		const audit = inspectUntrustedTsxAst(merged);
		const signatureHex = hmacSha256Sign(
			canonicalSha256({id, tenantId, version: current.version + 1, audit}),
			this.signingSecret,
		);
		return this.store.f74TsxGuardRepo.updateWithVersion({
			id,
			tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: 'VERIFIED',
			payload: {
				...merged,
				sandboxMode: 'v8_isolate_ast_allowlist',
				...audit,
				signatureHex,
			},
		});
	}

	softDelete(tenantId: string, id: string): EntityRecord<TsxAstGuardPayload> {
		this.consumeRateLimit(tenantId);
		return this.store.f74TsxGuardRepo.softDelete(tenantId, id);
	}
}
