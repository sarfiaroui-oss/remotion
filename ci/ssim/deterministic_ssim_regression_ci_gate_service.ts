import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import {
	type R09Batch9Database,
	R09Batch9EntityRepository,
} from '../../core/database/r09_batch9_store';
import {evaluateSsimRegressionGate} from './deterministic_ssim_regression_ci_gate_adapter';
import {
	CreateSsimGateSchema,
	type SsimGatePayload,
	UpdateSsimGateSchema,
} from './deterministic_ssim_regression_ci_gate_schema';

const EVENT_TYPE = 'com.atelier.r09.deterministic_ssim_regression_ci_gate.v1';
const AUDIT_SOURCE = '/api/v2/remotion/deterministic-ssim-regression-ci-gate';

export class SsimRegressionCiGateService {
	private readonly store: R09Batch9Database;
	private readonly repo: R09Batch9EntityRepository<SsimGatePayload>;
	private readonly signingSecret: string;

	constructor(store: R09Batch9Database, signingSecret: string) {
		this.store = store;
		this.repo = new R09Batch9EntityRepository<SsimGatePayload>(
			store,
			'remotion_ssim_regression_gates_f45',
		);
		this.signingSecret = signingSecret;
	}

	private enforceRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, 'f45');
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F45 SSIM CI gate operations',
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	create(
		tenantId: string,
		actorId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<SsimGatePayload>; replayed: boolean} {
		this.enforceRateLimit(tenantId);

		const existing = this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay idempotency key for a soft-deleted SSIM gate',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateSsimGateSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues.map((i) => i.message).join('; '),
			);
		}

		const {status, payload} = evaluateSsimRegressionGate(
			tenantId,
			parsed.data,
			this.signingSecret,
		);

		const record = this.repo.insert({
			id: `f45_${randomUUID()}`,
			tenantId,
			idempotencyKey,
			status,
			payload,
		});

		this.store.recordUsage({
			tenantId,
			featureId: 'R09-F45',
			entityId: record.id,
			actorId,
			units: payload.framesChecked,
			unitType: 'ssim_frames_verified',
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
				compositionId: payload.compositionId,
				ssimScore: payload.ssimScore,
				paritySlaMet: payload.paritySlaMet,
				status,
			},
		});
		return {record, replayed: false};
	}

	list(tenantId: string, limit = 50): EntityRecord<SsimGatePayload>[] {
		this.enforceRateLimit(tenantId);
		return this.repo.listActive(tenantId, limit);
	}

	get(tenantId: string, id: string): EntityRecord<SsimGatePayload> {
		this.enforceRateLimit(tenantId);
		const raw = this.repo.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(404, 'NOT_FOUND', `SSIM gate ${id} not found`);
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
				`SSIM gate ${id} has been deleted`,
			);
		}
		return raw;
	}

	update(
		tenantId: string,
		actorId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<SsimGatePayload> {
		this.enforceRateLimit(tenantId);
		const parsed = UpdateSsimGateSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				parsed.error.issues.map((i) => i.message).join('; '),
			);
		}
		const current = this.get(tenantId, id);
		const merged = CreateSsimGateSchema.safeParse({
			compositionId: current.payload.compositionId,
			commitSha: current.payload.commitSha,
			goldenArtifactUrl: current.payload.goldenArtifactUrl,
			fontBundleSha256: current.payload.fontBundleSha256,
			ssimScore: parsed.data.ssimScore ?? current.payload.ssimScore,
			psnrDb: parsed.data.psnrDb ?? current.payload.psnrDb,
			framesChecked: parsed.data.framesChecked ?? current.payload.framesChecked,
			piiDetected: parsed.data.piiDetected ?? false,
		});
		if (!merged.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				merged.error.issues.map((i) => i.message).join('; '),
				merged.error.flatten(),
			);
		}

		const evaluated = evaluateSsimRegressionGate(
			tenantId,
			merged.data,
			this.signingSecret,
		);
		const nextStatus = parsed.data.status ?? evaluated.status;
		const updated = this.repo.updateWithOptimisticLock({
			id,
			tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextStatus,
			payload: evaluated.payload,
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
	): EntityRecord<SsimGatePayload> {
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
