import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	hmacSha256Sign,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import {
	R09Batch16EntityRepository,
	type R09Batch16Database,
} from '../../core/database/r09_batch16_store';
import {evaluateSovereignAppliance} from './air_gapped_sovereign_render_appliance_adapter';
import {
	SovereignApplianceCreateSchema,
	SovereignApplianceUpdateSchema,
	type SovereignAppliancePayload,
} from './air_gapped_sovereign_render_appliance_schema';

const CIRCUIT_WINDOW_MS = 30_000;
const CIRCUIT_MAX_FAILS = 5;
const RATE_LIMIT_CAPACITY = 40;
const RATE_LIMIT_REFILL_PER_SEC = 20;

export class SovereignRenderApplianceService {
	private readonly repo: R09Batch16EntityRepository<SovereignAppliancePayload>;
	private readonly failTimestamps = new Map<string, number[]>();
	private readonly buckets = new Map<
		string,
		{tokens: number; lastRefillMs: number}
	>();

	constructor(
		store: R09Batch16Database,
		private readonly signingSecret: string,
	) {
		this.repo = new R09Batch16EntityRepository<SovereignAppliancePayload>(
			store,
			'r09_f77_sovereign_appliance',
		);
	}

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
				`Sovereign render appliance circuit breaker open for tenant ${tenantId}`,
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
	): {record: EntityRecord<SovereignAppliancePayload>; replayed: boolean} {
		this.consumeRateLimit(tenantId);
		this.assertCircuitClosed(tenantId);

		const existing = this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
		if (existing) {
			return {record: existing, replayed: true};
		}

		try {
			const parsed = SovereignApplianceCreateSchema.safeParse(rawInput);
			if (!parsed.success) {
				throw new DomainHttpError(
					400,
					'VALIDATION_ERROR',
					parsed.error.issues.map((i) => i.message).join('; '),
				);
			}
			const evaluation = evaluateSovereignAppliance(
				parsed.data,
				this.signingSecret,
			);
			const id = `sap_${randomUUID()}`;
			const signatureHex = hmacSha256Sign(
				canonicalSha256({id, tenantId, evaluation}),
				this.signingSecret,
			);
			const payload: SovereignAppliancePayload = {
				...parsed.data,
				...evaluation,
				signatureHex,
			};
			const record = this.repo.insert({
				id,
				tenantId,
				idempotencyKey,
				status: evaluation.offlineParitySlaMet ? 'AIRGAP_READY' : 'DEGRADED',
				payload,
			});
			return {record, replayed: false};
		} catch (err) {
			this.recordFailure(tenantId, err);
			throw err;
		}
	}

	getById(
		tenantId: string,
		id: string,
	): EntityRecord<SovereignAppliancePayload> {
		this.consumeRateLimit(tenantId);
		const existing = this.repo.getRawById(tenantId, id);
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

	list(
		tenantId: string,
		limit = 50,
	): EntityRecord<SovereignAppliancePayload>[] {
		this.consumeRateLimit(tenantId);
		return this.repo.listActive(tenantId, limit);
	}

	update(
		tenantId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<SovereignAppliancePayload> {
		this.consumeRateLimit(tenantId);
		this.assertCircuitClosed(tenantId);

		try {
			const parsed = SovereignApplianceUpdateSchema.safeParse(rawInput);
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
				ociBundleVersion:
					parsed.data.ociBundleVersion ?? current.payload.ociBundleVersion,
				outboundInternetEnabled:
					parsed.data.outboundInternetEnabled ??
					current.payload.outboundInternetEnabled,
				ociSignatureValid:
					parsed.data.ociSignatureValid ?? current.payload.ociSignatureValid,
				targetArch: parsed.data.targetArch ?? current.payload.targetArch,
				includesLocalR38Model:
					parsed.data.includesLocalR38Model ??
					current.payload.includesLocalR38Model,
				offlineParityPct:
					parsed.data.offlineParityPct ?? current.payload.offlineParityPct,
				updateChannel:
					parsed.data.updateChannel ?? current.payload.updateChannel,
			};
			const evaluation = evaluateSovereignAppliance(merged, this.signingSecret);
			const signatureHex = hmacSha256Sign(
				canonicalSha256({
					id,
					tenantId,
					version: current.version + 1,
					evaluation,
				}),
				this.signingSecret,
			);
			return this.repo.updateWithOptimisticLock({
				id,
				tenantId,
				expectedVersion: parsed.data.expectedVersion,
				status: evaluation.offlineParitySlaMet ? 'AIRGAP_READY' : 'DEGRADED',
				payload: {
					...merged,
					...evaluation,
					signatureHex,
				},
			});
		} catch (err) {
			this.recordFailure(tenantId, err);
			throw err;
		}
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<SovereignAppliancePayload> {
		this.consumeRateLimit(tenantId);
		return this.repo.softDelete(tenantId, id);
	}
}
