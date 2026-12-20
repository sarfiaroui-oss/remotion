import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	type R09Batch1Database,
	TenantCircuitBreaker,
} from '../database/r09_batch1_store';
import {WebGpuPreviewEngineRepositoryAdapter} from './real_time_webgpu_preview_engine_adapter';
import {
	ApplyPreviewDeltasInputSchema,
	CreatePreviewSessionInputSchema,
	type PreviewDeltaOp,
	type PreviewPropertyState,
	type PreviewSessionPayload,
	type PreviewSnapshot,
	R09F03_EVENT_TYPE,
	type ShaderPipeline,
} from './real_time_webgpu_preview_engine_schema';

const FEATURE_ID = 'R09-F03';
const AUDIT_SOURCE = '/remotion/core/real-time/webgpu-preview-engine';

export type PreviewActorContext = {
	tenantId: string;
	actorId: string;
};

function compareDeltaOrder(
	a: {lamportClock: number; clientId: string; opId: string},
	b: {lamportClock: number; clientId: string; opId: string},
): number {
	if (a.lamportClock !== b.lamportClock) {
		return a.lamportClock - b.lamportClock;
	}
	if (a.clientId !== b.clientId) {
		return a.clientId < b.clientId ? -1 : 1;
	}
	if (a.opId !== b.opId) {
		return a.opId < b.opId ? -1 : 1;
	}
	return 0;
}

function buildLayerStates(
	lwwRegister: Record<string, PreviewPropertyState>,
): Record<string, Record<string, string | number | boolean>> {
	const states: Record<string, Record<string, string | number | boolean>> = {};
	const sortedKeys = Object.keys(lwwRegister).sort((a, b) =>
		a < b ? -1 : a > b ? 1 : 0,
	);
	for (const key of sortedKeys) {
		const entry = lwwRegister[key];
		if (!entry) {
			continue;
		}
		if (!states[entry.layerId]) {
			states[entry.layerId] = {};
		}
		states[entry.layerId]![entry.property] = entry.value;
	}
	return states;
}

function encodeBinaryFrameSummary(input: {
	width: number;
	height: number;
	fps: number;
	activeBackend: ShaderPipeline;
	degraded: boolean;
	layerCount: number;
	registerCount: number;
	snapshotChecksumHex: string;
}): string {
	const digestBytes = Buffer.from(input.snapshotChecksumHex, 'hex');
	const headerLength = 20;
	const frameBytes = new Uint8Array(headerLength + digestBytes.length);
	const view = new DataView(frameBytes.buffer);

	// Magic bytes: 'R09F'
	frameBytes[0] = 0x52;
	frameBytes[1] = 0x30;
	frameBytes[2] = 0x39;
	frameBytes[3] = 0x46;
	// Binary summary format version
	frameBytes[4] = 1;
	// Backend flag: 1 = webgpu_wgsl, 0 = webgl2_fallback
	frameBytes[5] = input.activeBackend === 'webgpu_wgsl' ? 1 : 0;
	// Degraded mode flag
	frameBytes[6] = input.degraded ? 1 : 0;
	// Reserved
	frameBytes[7] = 0;

	view.setUint16(8, Math.min(0xffff, input.width), false);
	view.setUint16(10, Math.min(0xffff, input.height), false);
	view.setUint16(12, Math.min(0xffff, input.fps), false);
	view.setUint16(14, Math.min(0xffff, input.layerCount), false);
	view.setUint32(16, input.registerCount >>> 0, false);

	frameBytes.set(digestBytes, headerLength);
	return Buffer.from(frameBytes).toString('base64');
}

function reconcileDeltas(input: {
	existingRegister: Record<string, PreviewPropertyState>;
	existingVectorClock: Record<string, number>;
	existingAppliedOpIds: readonly string[];
	existingAppliedOpCount: number;
	deltas: readonly PreviewDeltaOp[];
	compactSnapshot: boolean;
}): {
	lwwRegister: Record<string, PreviewPropertyState>;
	layerStates: Record<string, Record<string, string | number | boolean>>;
	vectorClock: Record<string, number>;
	appliedOpIds: string[];
	appliedOpCount: number;
} {
	const lwwRegister: Record<string, PreviewPropertyState> = {
		...input.existingRegister,
	};
	const vectorClock: Record<string, number> = {...input.existingVectorClock};
	const appliedOpIdSet = new Set<string>(input.existingAppliedOpIds);
	let appliedOpCount = input.existingAppliedOpCount;

	const orderedDeltas = [...input.deltas].sort(compareDeltaOrder);
	for (const op of orderedDeltas) {
		const prevClientClock = vectorClock[op.clientId] ?? 0;
		if (op.lamportClock > prevClientClock) {
			vectorClock[op.clientId] = op.lamportClock;
		}

		if (!appliedOpIdSet.has(op.opId)) {
			appliedOpIdSet.add(op.opId);
			appliedOpCount += 1;
		}

		const registerKey = `${op.layerId}::${op.property}`;
		const current = lwwRegister[registerKey];
		if (!current || compareDeltaOrder(op, current) > 0) {
			lwwRegister[registerKey] = {
				layerId: op.layerId,
				property: op.property,
				value: op.value,
				lamportClock: op.lamportClock,
				clientId: op.clientId,
				opId: op.opId,
			};
		}
	}

	const sortedVectorClock: Record<string, number> = {};
	for (const clientId of Object.keys(vectorClock).sort((a, b) =>
		a < b ? -1 : a > b ? 1 : 0,
	)) {
		sortedVectorClock[clientId] = vectorClock[clientId]!;
	}

	const sortedRegister: Record<string, PreviewPropertyState> = {};
	for (const key of Object.keys(lwwRegister).sort((a, b) =>
		a < b ? -1 : a > b ? 1 : 0,
	)) {
		sortedRegister[key] = lwwRegister[key]!;
	}

	const appliedOpIds = input.compactSnapshot
		? Array.from(
				new Set(Object.values(sortedRegister).map((entry) => entry.opId)),
			).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
		: Array.from(appliedOpIdSet).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

	return {
		lwwRegister: sortedRegister,
		layerStates: buildLayerStates(sortedRegister),
		vectorClock: sortedVectorClock,
		appliedOpIds,
		appliedOpCount,
	};
}

function computeSnapshotArtifacts(input: {
	compositionId: string;
	width: number;
	height: number;
	fps: number;
	activeBackend: ShaderPipeline;
	degraded: boolean;
	vectorClock: Record<string, number>;
	lwwRegister: Record<string, PreviewPropertyState>;
	layerStates: Record<string, Record<string, string | number | boolean>>;
}): {snapshotChecksum: string; binaryFrameSummaryBase64: string} {
	const snapshotChecksum = canonicalSha256({
		compositionId: input.compositionId,
		width: input.width,
		height: input.height,
		fps: input.fps,
		activeBackend: input.activeBackend,
		vectorClock: input.vectorClock,
		lwwRegister: input.lwwRegister,
	});
	const binaryFrameSummaryBase64 = encodeBinaryFrameSummary({
		width: input.width,
		height: input.height,
		fps: input.fps,
		activeBackend: input.activeBackend,
		degraded: input.degraded,
		layerCount: Object.keys(input.layerStates).length,
		registerCount: Object.keys(input.lwwRegister).length,
		snapshotChecksumHex: snapshotChecksum,
	});
	return {snapshotChecksum, binaryFrameSummaryBase64};
}

export class WebGpuPreviewEngineService {
	private readonly store: R09Batch1Database;
	private readonly adapter: WebGpuPreviewEngineRepositoryAdapter;
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(store: R09Batch1Database) {
		this.store = store;
		this.adapter = new WebGpuPreviewEngineRepositoryAdapter(store);
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	private enforceRateLimit(tenantId: string): void {
		const rl = this.store.consumeRateLimit(tenantId, FEATURE_ID);
		if (!rl.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				`Rate limit exceeded for ${FEATURE_ID}`,
				{retryAfterMs: rl.retryAfterMs},
			);
		}
	}

	private resolveBackendForCreate(
		tenantId: string,
		requestedPipeline: ShaderPipeline,
		simulateGpuFault: boolean,
	): {
		activeBackend: ShaderPipeline;
		degraded: boolean;
		fallbackReason: string | null;
	} {
		if (requestedPipeline === 'webgl2_fallback') {
			return {
				activeBackend: 'webgl2_fallback',
				degraded: false,
				fallbackReason: null,
			};
		}

		const breakerState = this.circuitBreaker.getState(tenantId);
		if (breakerState === 'OPEN') {
			return {
				activeBackend: 'webgl2_fallback',
				degraded: true,
				fallbackReason: 'CIRCUIT_OPEN_WEBGL2_FALLBACK',
			};
		}

		if (simulateGpuFault) {
			this.circuitBreaker.recordFailure(tenantId);
			return {
				activeBackend: 'webgl2_fallback',
				degraded: true,
				fallbackReason: 'GPU_FAULT_WEBGL2_FALLBACK',
			};
		}

		this.circuitBreaker.recordSuccess(tenantId);
		return {
			activeBackend: 'webgpu_wgsl',
			degraded: false,
			fallbackReason: null,
		};
	}

	create(
		ctx: PreviewActorContext,
		rawInput: unknown,
		idempotencyKey: string,
	): EntityRecord<PreviewSessionPayload> {
		const trimmedKey = idempotencyKey.trim();
		if (trimmedKey.length === 0 || trimmedKey.length > 256) {
			throw new DomainHttpError(
				400,
				'INVALID_IDEMPOTENCY_KEY',
				'Idempotency-Key must be between 1 and 256 characters',
			);
		}

		this.enforceRateLimit(ctx.tenantId);

		const parsed = CreatePreviewSessionInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid preview session payload',
				{issues: parsed.error.issues},
			);
		}

		const existing = this.adapter.findByIdempotencyKey(
			ctx.tenantId,
			trimmedKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Idempotency key refers to a soft-deleted preview session',
				);
			}
			return existing;
		}

		const input = parsed.data;
		const backendResolution = this.resolveBackendForCreate(
			ctx.tenantId,
			input.shaderPipeline,
			input.simulateGpuFault === true,
		);

		const reconciled = reconcileDeltas({
			existingRegister: {},
			existingVectorClock: {},
			existingAppliedOpIds: [],
			existingAppliedOpCount: 0,
			deltas: input.initialDeltas,
			compactSnapshot: false,
		});

		const {snapshotChecksum, binaryFrameSummaryBase64} =
			computeSnapshotArtifacts({
				compositionId: input.compositionId,
				width: input.width,
				height: input.height,
				fps: input.fps,
				activeBackend: backendResolution.activeBackend,
				degraded: backendResolution.degraded,
				vectorClock: reconciled.vectorClock,
				lwwRegister: reconciled.lwwRegister,
				layerStates: reconciled.layerStates,
			});

		const compactedAt = new Date().toISOString();
		const payload: PreviewSessionPayload = {
			compositionId: input.compositionId,
			width: input.width,
			height: input.height,
			fps: input.fps,
			requestedPipeline: input.shaderPipeline,
			activeBackend: backendResolution.activeBackend,
			degraded: backendResolution.degraded,
			fallbackReason: backendResolution.fallbackReason,
			vectorClock: reconciled.vectorClock,
			lwwRegister: reconciled.lwwRegister,
			layerStates: reconciled.layerStates,
			appliedOpIds: reconciled.appliedOpIds,
			appliedOpCount: reconciled.appliedOpCount,
			snapshotChecksum,
			binaryFrameSummaryBase64,
			compactedAt,
		};

		const id = `prv_${randomUUID()}`;
		const status = backendResolution.degraded ? 'DEGRADED' : 'ACTIVE';
		const record = this.adapter.insert({
			id,
			tenantId: ctx.tenantId,
			idempotencyKey: trimmedKey,
			status,
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: FEATURE_ID,
			entityId: record.id,
			actorId: ctx.actorId,
			units: Math.max(1, input.initialDeltas.length),
			unitType: 'preview_deltas',
			idempotencyKey: trimmedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F03_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'session.created',
				compositionId: payload.compositionId,
				activeBackend: payload.activeBackend,
				degraded: payload.degraded,
				appliedOpCount: payload.appliedOpCount,
				snapshotChecksum: payload.snapshotChecksum,
			},
		});

		return record;
	}

	getById(
		ctx: PreviewActorContext,
		id: string,
	): EntityRecord<PreviewSessionPayload> {
		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Preview session ${id} not found`,
			);
		}
		if (raw.tenantId !== ctx.tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant access to preview session is forbidden',
			);
		}
		if (raw.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				`Preview session ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	getSnapshot(ctx: PreviewActorContext, id: string): PreviewSnapshot {
		const record = this.getById(ctx, id);
		const p = record.payload;
		return {
			sessionId: record.id,
			compositionId: p.compositionId,
			width: p.width,
			height: p.height,
			fps: p.fps,
			requestedPipeline: p.requestedPipeline,
			activeBackend: p.activeBackend,
			degraded: p.degraded,
			fallbackReason: p.fallbackReason,
			version: record.version,
			vectorClock: p.vectorClock,
			layerStates: p.layerStates,
			appliedOpCount: p.appliedOpCount,
			snapshotChecksum: p.snapshotChecksum,
			binaryFrameSummaryBase64: p.binaryFrameSummaryBase64,
			compactedAt: p.compactedAt,
		};
	}

	list(
		ctx: PreviewActorContext,
		limit = 50,
	): EntityRecord<PreviewSessionPayload>[] {
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: PreviewActorContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<PreviewSessionPayload> {
		this.enforceRateLimit(ctx.tenantId);

		const parsed = ApplyPreviewDeltasInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid preview delta update payload',
				{issues: parsed.error.issues},
			);
		}

		const existing = this.getById(ctx, id);
		const input = parsed.data;
		const prev = existing.payload;

		let activeBackend: ShaderPipeline = prev.activeBackend;
		let degraded = prev.degraded;
		let fallbackReason: string | null = prev.fallbackReason;

		if (prev.requestedPipeline === 'webgpu_wgsl') {
			const breakerState = this.circuitBreaker.getState(ctx.tenantId);
			if (breakerState === 'OPEN') {
				activeBackend = 'webgl2_fallback';
				degraded = true;
				fallbackReason = 'CIRCUIT_OPEN_WEBGL2_FALLBACK';
			} else if (breakerState === 'HALF_OPEN') {
				this.circuitBreaker.recordSuccess(ctx.tenantId);
				activeBackend = 'webgpu_wgsl';
				degraded = false;
				fallbackReason = null;
			}
		}

		const compactSnapshot = input.compactSnapshot === true;
		const reconciled = reconcileDeltas({
			existingRegister: prev.lwwRegister,
			existingVectorClock: prev.vectorClock,
			existingAppliedOpIds: prev.appliedOpIds,
			existingAppliedOpCount: prev.appliedOpCount,
			deltas: input.deltas,
			compactSnapshot,
		});

		const {snapshotChecksum, binaryFrameSummaryBase64} =
			computeSnapshotArtifacts({
				compositionId: prev.compositionId,
				width: prev.width,
				height: prev.height,
				fps: prev.fps,
				activeBackend,
				degraded,
				vectorClock: reconciled.vectorClock,
				lwwRegister: reconciled.lwwRegister,
				layerStates: reconciled.layerStates,
			});

		const compactedAt = compactSnapshot
			? new Date().toISOString()
			: prev.compactedAt;

		const nextPayload: PreviewSessionPayload = {
			compositionId: prev.compositionId,
			width: prev.width,
			height: prev.height,
			fps: prev.fps,
			requestedPipeline: prev.requestedPipeline,
			activeBackend,
			degraded,
			fallbackReason,
			vectorClock: reconciled.vectorClock,
			lwwRegister: reconciled.lwwRegister,
			layerStates: reconciled.layerStates,
			appliedOpIds: reconciled.appliedOpIds,
			appliedOpCount: reconciled.appliedOpCount,
			snapshotChecksum,
			binaryFrameSummaryBase64,
			compactedAt,
		};

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: input.expectedVersion,
			status: degraded ? 'DEGRADED' : 'ACTIVE',
			payload: nextPayload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: FEATURE_ID,
			entityId: updated.id,
			actorId: ctx.actorId,
			units: Math.max(1, input.deltas.length),
			unitType: 'preview_deltas',
			idempotencyKey: `${updated.id}:v${updated.version}`,
		});

		this.store.appendAuditEvent({
			eventType: R09F03_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: compactSnapshot
					? 'session.deltas_compacted'
					: 'session.deltas_applied',
				version: updated.version,
				deltaCount: input.deltas.length,
				activeBackend: nextPayload.activeBackend,
				degraded: nextPayload.degraded,
				snapshotChecksum: nextPayload.snapshotChecksum,
			},
		});

		return updated;
	}

	remove(
		ctx: PreviewActorContext,
		id: string,
	): EntityRecord<PreviewSessionPayload> {
		this.enforceRateLimit(ctx.tenantId);

		const deleted = this.adapter.softDelete(ctx.tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F03_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {
				action: 'session.deleted',
				version: deleted.version,
				deletedAt: deleted.deletedAt,
			},
		});

		return deleted;
	}
}
