import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	hmacSha256Sign,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import type {R09Batch16Database} from '../../core/database/r09_batch16_store';
import {planAutonomousNlExecution} from './autonomous_nl_ai_execution_adapter';
import {
	AutonomousNlCreateSchema,
	AutonomousNlUpdateSchema,
	type AutonomousNlPayload,
} from './autonomous_nl_ai_execution_schema';

const CIRCUIT_WINDOW_MS = 30_000;
const CIRCUIT_MAX_FAILS = 5;
const RATE_LIMIT_CAPACITY = 40;
const RATE_LIMIT_REFILL_PER_SEC = 20;

export class AutonomousNlExecutionService {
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
				`Autonomous NL circuit breaker open for tenant ${tenantId}`,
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
	): {record: EntityRecord<AutonomousNlPayload>; replayed: boolean} {
		this.consumeRateLimit(tenantId);
		this.assertCircuitClosed(tenantId);
		const existing = this.store.f80AutonomousNlRepo.findByIdempotencyKey(
			tenantId,
			idempotencyKey,
		);
		if (existing) {
			return {record: existing, replayed: true};
		}
		try {
			const parsed = AutonomousNlCreateSchema.safeParse(rawInput);
			if (!parsed.success) {
				throw new DomainHttpError(
					400,
					'VALIDATION_ERROR',
					parsed.error.issues.map((i) => i.message).join('; '),
				);
			}
			const plan = planAutonomousNlExecution(parsed.data);
			const id = `anl_${randomUUID()}`;
			const signatureHex = hmacSha256Sign(
				canonicalSha256({id, tenantId, plan}),
				this.signingSecret,
			);
			const record = this.store.f80AutonomousNlRepo.insert({
				id,
				tenantId,
				idempotencyKey,
				status: 'PLANNED',
				payload: {...parsed.data, ...plan, signatureHex},
			});
			return {record, replayed: false};
		} catch (err) {
			this.recordFailure(tenantId, err);
			throw err;
		}
	}

	getById(tenantId: string, id: string): EntityRecord<AutonomousNlPayload> {
		this.consumeRateLimit(tenantId);
		const existing = this.store.f80AutonomousNlRepo.getRawById(tenantId, id);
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

	list(tenantId: string, limit = 50): EntityRecord<AutonomousNlPayload>[] {
		this.consumeRateLimit(tenantId);
		return this.store.f80AutonomousNlRepo.listActive(tenantId, limit);
	}

	update(
		tenantId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<AutonomousNlPayload> {
		this.consumeRateLimit(tenantId);
		this.assertCircuitClosed(tenantId);
		const parsed = AutonomousNlUpdateSchema.safeParse(rawInput);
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
			naturalLanguageBrief: current.payload.naturalLanguageBrief,
			mcpToolCalls: current.payload.mcpToolCalls,
			targetWorkflow: current.payload.targetWorkflow,
			bulkVideoCount:
				parsed.data.bulkVideoCount ?? current.payload.bulkVideoCount,
			r38AstSafetyPassed: current.payload.r38AstSafetyPassed,
			storyboard540pApproved:
				parsed.data.storyboard540pApproved ??
				current.payload.storyboard540pApproved,
			rollbackCompSha: current.payload.rollbackCompSha,
		};
		const plan = planAutonomousNlExecution(merged);
		const signatureHex = hmacSha256Sign(
			canonicalSha256({id, tenantId, version: current.version + 1, plan}),
			this.signingSecret,
		);
		return this.store.f80AutonomousNlRepo.updateWithVersion({
			id,
			tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: 'PLANNED',
			payload: {...merged, ...plan, signatureHex},
		});
	}

	softDelete(tenantId: string, id: string): EntityRecord<AutonomousNlPayload> {
		this.consumeRateLimit(tenantId);
		return this.store.f80AutonomousNlRepo.softDelete(tenantId, id);
	}
}
