import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	hmacSha256Sign,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import type {R09Batch15Database} from '../../core/database/r09_batch15_store';
import {planOpticalFlowMotionBlur} from './sub_frame_optical_flow_motion_blur_adapter';
import {
	OpticalFlowCreateSchema,
	OpticalFlowUpdateSchema,
	type OpticalFlowPayload,
} from './sub_frame_optical_flow_motion_blur_schema';

const CIRCUIT_WINDOW_MS = 30_000;
const CIRCUIT_MAX_FAILS = 5;
const RATE_LIMIT_CAPACITY = 40;
const RATE_LIMIT_REFILL_PER_SEC = 20;

export class OpticalFlowMotionBlurService {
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
				`Optical-flow circuit breaker open for tenant ${tenantId}`,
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
	): {record: EntityRecord<OpticalFlowPayload>; replayed: boolean} {
		this.consumeRateLimit(tenantId);
		this.assertCircuitClosed(tenantId);

		const existing = this.store.f73OpticalFlowRepo.findByIdempotencyKey(
			tenantId,
			idempotencyKey,
		);
		if (existing) {
			return {record: existing, replayed: true};
		}

		try {
			const parsed = OpticalFlowCreateSchema.safeParse(rawInput);
			if (!parsed.success) {
				throw new DomainHttpError(
					400,
					'VALIDATION_ERROR',
					parsed.error.issues.map((i) => i.message).join('; '),
				);
			}
			const plan = planOpticalFlowMotionBlur(parsed.data);
			const id = `of_${randomUUID()}`;
			const signatureHex = hmacSha256Sign(
				canonicalSha256({id, tenantId, plan}),
				this.signingSecret,
			);
			const payload: OpticalFlowPayload = {
				...parsed.data,
				...plan,
				signatureHex,
			};
			const record = this.store.f73OpticalFlowRepo.insert({
				id,
				tenantId,
				idempotencyKey,
				status: plan.gpuCostSlaMet ? 'READY' : 'FALLBACK_READY',
				payload,
			});
			return {record, replayed: false};
		} catch (err) {
			this.recordFailure(tenantId, err);
			throw err;
		}
	}

	getById(tenantId: string, id: string): EntityRecord<OpticalFlowPayload> {
		this.consumeRateLimit(tenantId);
		const existing = this.store.f73OpticalFlowRepo.getIncludingDeletedById(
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

	list(tenantId: string, limit = 50): EntityRecord<OpticalFlowPayload>[] {
		this.consumeRateLimit(tenantId);
		return this.store.f73OpticalFlowRepo.listActive(tenantId, limit);
	}

	update(
		tenantId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<OpticalFlowPayload> {
		this.consumeRateLimit(tenantId);
		this.assertCircuitClosed(tenantId);
		const parsed = OpticalFlowUpdateSchema.safeParse(rawInput);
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
			compositionId: current.payload.compositionId,
			fps: current.payload.fps,
			subFrameSamples:
				parsed.data.subFrameSamples ?? current.payload.subFrameSamples,
			shutterAngleDeg:
				parsed.data.shutterAngleDeg ?? current.payload.shutterAngleDeg,
			velocityBufferFormat: current.payload.velocityBufferFormat,
			gpuCostPerFrameMs:
				parsed.data.gpuCostPerFrameMs ?? current.payload.gpuCostPerFrameMs,
			edgeArtifactDetected:
				parsed.data.edgeArtifactDetected ??
				current.payload.edgeArtifactDetected,
			gpuAvailable: parsed.data.gpuAvailable ?? current.payload.gpuAvailable,
		};
		const plan = planOpticalFlowMotionBlur(merged);
		const signatureHex = hmacSha256Sign(
			canonicalSha256({id, tenantId, version: current.version + 1, plan}),
			this.signingSecret,
		);
		return this.store.f73OpticalFlowRepo.updateWithVersion({
			id,
			tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: plan.gpuCostSlaMet ? 'READY' : 'FALLBACK_READY',
			payload: {...merged, ...plan, signatureHex},
		});
	}

	softDelete(tenantId: string, id: string): EntityRecord<OpticalFlowPayload> {
		this.consumeRateLimit(tenantId);
		return this.store.f73OpticalFlowRepo.softDelete(tenantId, id);
	}
}
