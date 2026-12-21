import {randomUUID} from 'node:crypto';
import {
	DomainHttpError,
	generateEd25519KeyPair,
	TenantCircuitBreaker,
	type Ed25519KeyPair,
	type EntityRecord,
} from '../../core/database/r09_batch1_store';
import type {R09Batch12Database} from '../../core/database/r09_batch12_store';
import {
	sealC2paProvenanceManifest,
	verifyC2paProvenanceManifest,
} from './c2pa_cryptographic_provenance_injector_adapter';
import {
	CreateC2paProvenanceInputSchema,
	UpdateC2paProvenanceInputSchema,
	type C2paProvenancePayload,
} from './c2pa_cryptographic_provenance_injector_schema';

export type C2paRequestContext = {
	tenantId: string;
	actorId: string;
	correlationId: string;
};

export class C2paProvenanceInjectorService {
	private readonly circuitBreaker = new TenantCircuitBreaker(5, 30_000);
	private readonly inFlight = new Map<
		string,
		Promise<EntityRecord<C2paProvenancePayload>>
	>();
	private readonly keyPair: Ed25519KeyPair;

	constructor(
		private readonly store: R09Batch12Database,
		private readonly watermarkSecret: string,
	) {
		this.keyPair = generateEd25519KeyPair();
	}

	verifyManifest(payload: C2paProvenancePayload): boolean {
		return verifyC2paProvenanceManifest(payload);
	}

	list(
		ctx: C2paRequestContext,
		limit = 50,
	): EntityRecord<C2paProvenancePayload>[] {
		return this.store.f56Repo.listActive(ctx.tenantId, limit);
	}

	get(
		ctx: C2paRequestContext,
		id: string,
	): EntityRecord<C2paProvenancePayload> {
		const row = this.store.f56Repo.getRawById(id);
		if (!row) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`C2PA provenance manifest ${id} not found`,
			);
		}
		if (row.tenantId !== ctx.tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant access is forbidden',
			);
		}
		if (row.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				`C2PA provenance manifest ${id} was soft-deleted`,
			);
		}
		return row;
	}

	async create(
		ctx: C2paRequestContext,
		rawInput: unknown,
		idempotencyKey: string,
	): Promise<{
		record: EntityRecord<C2paProvenancePayload>;
		replayed: boolean;
	}> {
		const parsed = CreateC2paProvenanceInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid C2PA provenance manifest payload',
				parsed.error.flatten(),
			);
		}

		const normalizedKey = idempotencyKey.trim() || `c2pa_${randomUUID()}`;
		const flightKey = `${ctx.tenantId}:R09-F56:${normalizedKey}`;

		if (this.inFlight.has(flightKey)) {
			const record = await this.inFlight.get(flightKey)!;
			return {record, replayed: true};
		}

		const existing = this.store.f56Repo.findByIdempotencyKey(
			ctx.tenantId,
			normalizedKey,
		);
		if (existing) {
			return {record: existing, replayed: true};
		}

		if (this.circuitBreaker.getState(ctx.tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				'C2PA provenance service circuit breaker is open for this tenant',
			);
		}

		const exec = (async () => {
			try {
				const payload = sealC2paProvenanceManifest(
					ctx.tenantId,
					parsed.data,
					this.keyPair,
					this.watermarkSecret,
				);
				const id = `c2pa_${randomUUID()}`;
				const record = this.store.f56Repo.insert({
					id,
					tenantId: ctx.tenantId,
					idempotencyKey: normalizedKey,
					status: payload.c2paVerifyPass ? 'VERIFIED' : 'FAILED',
					payload,
				});
				this.store.recordUsage({
					tenantId: ctx.tenantId,
					featureId: 'R09-F56',
					entityId: id,
					actorId: ctx.actorId,
					units: parsed.data.assertions.length,
					unitType: 'c2pa_assertion_seal',
					idempotencyKey: normalizedKey,
				});
				this.store.appendAuditEvent({
					tenantId: ctx.tenantId,
					actorId: ctx.actorId,
					entityId: id,
					eventType: 'remotion.r09-f56.created',
					source: '/remotion/provenance/c2pa',
					data: {
						manifestClaimDigestSha256: payload.manifestClaimDigestSha256,
						euAiActCompliant: payload.euAiActCompliant,
						c2paVerifyPass: payload.c2paVerifyPass,
					},
				});
				this.circuitBreaker.recordSuccess(ctx.tenantId);
				return record;
			} catch (err) {
				if (!(err instanceof DomainHttpError && err.status < 500)) {
					this.circuitBreaker.recordFailure(ctx.tenantId);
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

	update(
		ctx: C2paRequestContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<C2paProvenancePayload> {
		const parsed = UpdateC2paProvenanceInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid C2PA provenance update payload',
				parsed.error.flatten(),
			);
		}
		const current = this.get(ctx, id);
		const merged = CreateC2paProvenanceInputSchema.safeParse({
			assetTitle: parsed.data.assetTitle ?? current.payload.assetTitle,
			assetMediaUrl: current.payload.assetMediaUrl,
			assetSha256Hex: current.payload.assetSha256Hex,
			containerFormat: current.payload.containerFormat,
			c2paSpecVersion: current.payload.c2paSpecVersion,
			euAiActDisclosureRequired: current.payload.euAiActDisclosureRequired,
			enableInvisibleWatermarkBackup:
				parsed.data.enableInvisibleWatermarkBackup ??
				current.payload.enableInvisibleWatermarkBackup,
			issuerOrganization: current.payload.issuerOrganization,
			assertions: parsed.data.assertions ?? current.payload.assertions,
		});
		if (!merged.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Merged C2PA provenance payload failed validation',
				merged.error.flatten(),
			);
		}

		if (this.circuitBreaker.getState(ctx.tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				'C2PA provenance service circuit breaker is open for this tenant',
			);
		}

		try {
			const nextPayload = sealC2paProvenanceManifest(
				ctx.tenantId,
				merged.data,
				this.keyPair,
				this.watermarkSecret,
			);
			const updated = this.store.f56Repo.updateWithOptimisticLock({
				id,
				tenantId: ctx.tenantId,
				expectedVersion: parsed.data.expectedVersion,
				status: nextPayload.c2paVerifyPass ? 'VERIFIED' : 'FAILED',
				payload: nextPayload,
			});
			this.store.appendAuditEvent({
				tenantId: ctx.tenantId,
				actorId: ctx.actorId,
				entityId: id,
				eventType: 'remotion.r09-f56.updated',
				source: '/remotion/provenance/c2pa',
				data: {
					version: updated.version,
					manifestClaimDigestSha256: nextPayload.manifestClaimDigestSha256,
				},
			});
			this.circuitBreaker.recordSuccess(ctx.tenantId);
			return updated;
		} catch (err) {
			if (!(err instanceof DomainHttpError && err.status < 500)) {
				this.circuitBreaker.recordFailure(ctx.tenantId);
			}
			throw err;
		}
	}

	remove(
		ctx: C2paRequestContext,
		id: string,
	): EntityRecord<C2paProvenancePayload> {
		this.get(ctx, id);
		const deleted = this.store.f56Repo.softDelete(ctx.tenantId, id);
		this.store.appendAuditEvent({
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: id,
			eventType: 'remotion.r09-f56.deleted',
			source: '/remotion/provenance/c2pa',
			data: {softDeleted: true},
		});
		return deleted;
	}
}
