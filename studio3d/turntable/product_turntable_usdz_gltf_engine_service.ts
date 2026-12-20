import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	generateEd25519KeyPair,
	TenantCircuitBreaker,
	type Ed25519KeyPair,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import type {R09Batch13Database} from '../../core/database/r09_batch13_store';
import {
	buildTurntable3dPayload,
	computeExpectedDrmSignature,
} from './product_turntable_usdz_gltf_engine_adapter';
import {
	CreateTurntable3dInputSchema,
	UpdateTurntable3dInputSchema,
	type Turntable3dPayload,
} from './product_turntable_usdz_gltf_engine_schema';

export type Turntable3dRequestContext = {
	tenantId: string;
	actorId: string;
	correlationId: string;
};

export class Turntable3dEngineService {
	private readonly keyPair: Ed25519KeyPair;
	private readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
	private readonly inFlight = new Map<
		string,
		Promise<EntityRecord<Turntable3dPayload>>
	>();

	constructor(
		private readonly store: R09Batch13Database,
		private readonly signingSecret: string,
	) {
		this.keyPair = generateEd25519KeyPair();
	}

	computeDrmSignature(tenantId: string, assetSha256Hex: string): string {
		return computeExpectedDrmSignature(
			tenantId,
			assetSha256Hex,
			this.signingSecret,
		);
	}

	async create(
		ctx: Turntable3dRequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): Promise<{record: EntityRecord<Turntable3dPayload>; replayed: boolean}> {
		const tenantId = ctx.tenantId;
		const rate = this.store.consumeRateLimit(tenantId, 'r09-f61', 40, 2);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Rate limit exceeded for R09-F61',
			);
		}
		if (this.circuitBreaker.getState(tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				'Circuit breaker open for R09-F61',
			);
		}

		const normalizedKey = idempotencyKey.trim() || `f61_${randomUUID()}`;
		const flightKey = `${tenantId}:R09-F61:${normalizedKey}`;
		if (this.inFlight.has(flightKey)) {
			const record = await this.inFlight.get(flightKey)!;
			return {record, replayed: true};
		}

		const existing = this.store.f61Turntable3dRepo.findByIdempotencyKey(
			tenantId,
			normalizedKey,
		);
		if (existing) {
			return {record: existing, replayed: true};
		}

		const parsed = CreateTurntable3dInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid 3D turntable request payload',
				{
					issues: parsed.error.issues.map((i) => ({
						path: i.path.map(String).join('.'),
						message: i.message,
					})),
				},
			);
		}

		const exec = (async () => {
			try {
				const payload = buildTurntable3dPayload(
					tenantId,
					parsed.data,
					this.keyPair,
					this.signingSecret,
				);
				const id = `r09_f61_${randomUUID()}`;
				const status = payload.dracoAutoDecimated ? 'DECIMATED_READY' : 'READY';
				const record = this.store.f61Turntable3dRepo.insert({
					id,
					tenantId,
					idempotencyKey: normalizedKey,
					status,
					payload,
				});

				this.store.recordUsage({
					tenantId,
					featureId: 'R09-F61',
					actorId: ctx.actorId,
					entityId: id,
					units: payload.totalFrames,
					unitType: 'turntable_3d_frames',
					idempotencyKey: normalizedKey,
				});
				this.store.appendAuditEvent({
					eventType: 'com.remotion.r09.f61.turntable_3d.created',
					source: '/studio3d/turntable',
					tenantId,
					actorId: ctx.actorId,
					entityId: id,
					data: {
						assetFormat: payload.assetFormat,
						dracoAutoDecimated: payload.dracoAutoDecimated,
						fourK30FpsSlaMet: payload.fourK30FpsSlaMet,
					},
				});
				this.store.enqueueOutbox({
					tenantId,
					eventType: 'com.remotion.r09.f61.turntable_3d.created',
					entityId: id,
					payload: {
						id,
						compositionId: payload.compositionId,
						turntableManifestHash: payload.turntableManifestHash,
					},
				});
				this.circuitBreaker.recordSuccess(tenantId);
				return record;
			} catch (err) {
				if (!(err instanceof DomainHttpError && err.status < 500)) {
					this.circuitBreaker.recordFailure(tenantId);
				}
				throw err;
			} finally {
				this.inFlight.delete(flightKey);
			}
		})();

		this.inFlight.set(flightKey, exec);
		const record = await exec;
		return {record, replayed: false};
	}

	list(
		ctx: Turntable3dRequestContext,
		limit = 50,
	): EntityRecord<Turntable3dPayload>[] {
		return this.store.f61Turntable3dRepo.listActive(ctx.tenantId, limit);
	}

	getById(
		ctx: Turntable3dRequestContext,
		id: string,
	): EntityRecord<Turntable3dPayload> {
		const raw = this.store.f61Turntable3dRepo.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`3D turntable resource ${id} not found`,
			);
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
				'RESOURCE_DELETED',
				`3D turntable resource ${id} was soft-deleted`,
			);
		}
		return raw;
	}

	update(
		ctx: Turntable3dRequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<Turntable3dPayload> {
		const parsed = UpdateTurntable3dInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid 3D turntable update payload',
				{
					issues: parsed.error.issues.map((i) => ({
						path: i.path.map(String).join('.'),
						message: i.message,
					})),
				},
			);
		}

		const current = this.getById(ctx, id);
		const drmSignatureHex = this.computeDrmSignature(
			ctx.tenantId,
			current.payload.assetSha256Hex,
		);
		const nextPayload = buildTurntable3dPayload(
			ctx.tenantId,
			{
				productName: parsed.data.productName ?? current.payload.productName,
				compositionId: current.payload.compositionId,
				assetUrl: current.payload.assetUrl,
				assetFormat: current.payload.assetFormat,
				assetSha256Hex: current.payload.assetSha256Hex,
				drmSignatureHex,
				polygonCount:
					parsed.data.polygonCount ?? current.payload.originalPolygonCount,
				targetWidth: current.payload.targetWidth,
				targetHeight: current.payload.targetHeight,
				targetFps: parsed.data.targetFps ?? current.payload.targetFps,
				durationSec: current.payload.durationSec,
				lightingPreset: (parsed.data.lightingPreset ??
					current.payload.lightingPreset) as
					| 'studio_softbox'
					| 'luxury_rim'
					| 'daylight_hdri'
					| 'neon_cyber',
				cameraSpline: current.payload.cameraSpline,
			},
			this.keyPair,
			this.signingSecret,
		);

		const updated = this.store.f61Turntable3dRepo.updateWithVersion({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextPayload.dracoAutoDecimated ? 'DECIMATED_READY' : 'READY',
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: 'com.remotion.r09.f61.turntable_3d.updated',
			source: '/studio3d/turntable',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: id,
			data: {version: updated.version},
		});
		return updated;
	}

	softDelete(
		ctx: Turntable3dRequestContext,
		id: string,
	): EntityRecord<Turntable3dPayload> {
		const deleted = this.store.f61Turntable3dRepo.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			eventType: 'com.remotion.r09.f61.turntable_3d.deleted',
			source: '/studio3d/turntable',
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: id,
			data: {deletedAt: deleted.deletedAt},
		});
		return deleted;
	}
}
