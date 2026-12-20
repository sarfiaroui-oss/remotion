import {randomUUID} from 'node:crypto';
import {
	aes256GcmEncrypt,
	assertSsrfSafeUrl,
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	stableSerialize,
} from '../../../core/database/r09_batch1_store';
import {R09Batch8Database} from '../../../core/database/r09_batch8_store';
import {DesktopSyncStateSqliteAdapter} from './standalone_desktop_application_adapter';
import {
	CreateDesktopSyncSchema,
	type DesktopSyncPayload,
	type DesktopSyncStatus,
	R09F39_EVENT_TYPE,
	R09F39_FEATURE_ID,
	R09F39_RATE_LIMIT_KEY,
	R09F39_SOURCE,
	UpdateDesktopSyncSchema,
} from './standalone_desktop_application_schema';

const COLD_LAUNCH_SLA_MS = 1500;
const IDLE_RAM_SLA_MB = 180;

export class StandaloneDesktopAppService {
	private readonly store: R09Batch8Database;
	private readonly adapter: DesktopSyncStateSqliteAdapter;
	private readonly vaultEncryptionSecret: string;

	constructor(store: R09Batch8Database, vaultEncryptionSecret: string) {
		this.store = store;
		this.vaultEncryptionSecret = vaultEncryptionSecret;
		this.adapter = new DesktopSyncStateSqliteAdapter(store);
	}

	private enforceRateLimit(tenantId: string): void {
		const rateLimit = this.store.consumeRateLimit(
			tenantId,
			R09F39_RATE_LIMIT_KEY,
		);
		if (!rateLimit.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMIT_EXCEEDED',
				`Rate limit exceeded for ${R09F39_FEATURE_ID}`,
				{retryAfterMs: rateLimit.retryAfterMs},
			);
		}
	}

	private normalizeIdempotencyKey(idempotencyKey: string): string {
		const normalized = idempotencyKey.trim();
		if (normalized.length === 0) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key header is required',
			);
		}
		return normalized;
	}

	private validateUpdaterPolicy(
		airGappedMode: boolean,
		autoUpdaterFeedUrl: string | undefined,
	): void {
		if (airGappedMode && autoUpdaterFeedUrl !== undefined) {
			throw new DomainHttpError(
				400,
				'AIR_GAP_UPDATER_FORBIDDEN',
				'Air-gapped desktop mode forbids external auto-updater feed URLs',
			);
		}
		if (autoUpdaterFeedUrl !== undefined) {
			assertSsrfSafeUrl(autoUpdaterFeedUrl);
		}
	}

	create(
		tenantId: string,
		actorId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<DesktopSyncPayload>; replayed: boolean} {
		this.enforceRateLimit(tenantId);
		const normalizedKey = this.normalizeIdempotencyKey(idempotencyKey);

		const parsed = CreateDesktopSyncSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid desktop sync state input',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;

		this.validateUpdaterPolicy(input.airGappedMode, input.autoUpdaterFeedUrl);

		const existing = this.adapter.findByIdempotencyKey(tenantId, normalizedKey);
		if (existing !== null) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Soft-deleted desktop sync state cannot be replayed',
				);
			}
			return {record: existing, replayed: true};
		}

		const encryptedVaultEnvelope = aes256GcmEncrypt(
			stableSerialize(input.pendingOps),
			this.vaultEncryptionSecret,
		);

		const coldLaunchSlaMet = input.coldLaunchMs < COLD_LAUNCH_SLA_MS;
		const idleRamSlaMet = input.idleRamMb < IDLE_RAM_SLA_MB;
		const nativeSlaMet = coldLaunchSlaMet && idleRamSlaMet;

		const status: DesktopSyncStatus = input.airGappedMode
			? 'AIR_GAPPED'
			: 'SYNCED';

		const syncDigestSha256 = canonicalSha256({
			tenantId,
			deviceId: input.deviceId,
			osPlatform: input.osPlatform,
			hardwareEncoder: input.hardwareEncoder,
			lastSeq: input.lastSeq,
			pendingOpsCount: input.pendingOps.length,
			encryptedVaultEnvelope,
			airGappedMode: input.airGappedMode,
			autoUpdaterFeedUrl: input.autoUpdaterFeedUrl ?? null,
		});

		const payload: DesktopSyncPayload = {
			deviceId: input.deviceId,
			osPlatform: input.osPlatform,
			hardwareEncoder: input.hardwareEncoder,
			lastSeq: input.lastSeq,
			pendingOpsCount: input.pendingOps.length,
			encryptedVaultEnvelope,
			airGappedMode: input.airGappedMode,
			...(input.autoUpdaterFeedUrl !== undefined
				? {autoUpdaterFeedUrl: input.autoUpdaterFeedUrl}
				: {}),
			coldLaunchMs: input.coldLaunchMs,
			idleRamMb: input.idleRamMb,
			coldLaunchSlaMet,
			idleRamSlaMet,
			nativeSlaMet,
			syncDigestSha256,
		};

		const record = this.adapter.insert({
			id: `dsk_${randomUUID()}`,
			tenantId,
			idempotencyKey: normalizedKey,
			status,
			payload,
		});

		this.store.recordUsage({
			tenantId,
			featureId: R09F39_FEATURE_ID,
			entityId: record.id,
			actorId,
			units: input.pendingOps.length,
			unitType: 'desktop_sync_ops',
			idempotencyKey: normalizedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F39_EVENT_TYPE,
			source: R09F39_SOURCE,
			tenantId,
			actorId,
			entityId: record.id,
			data: {
				action: 'create',
				status: record.status,
				version: record.version,
				deviceId: payload.deviceId,
				osPlatform: payload.osPlatform,
				hardwareEncoder: payload.hardwareEncoder,
				lastSeq: payload.lastSeq,
				pendingOpsCount: payload.pendingOpsCount,
				airGappedMode: payload.airGappedMode,
				coldLaunchSlaMet: payload.coldLaunchSlaMet,
				idleRamSlaMet: payload.idleRamSlaMet,
				nativeSlaMet: payload.nativeSlaMet,
				syncDigestSha256: payload.syncDigestSha256,
			},
		});

		return {record, replayed: false};
	}

	list(tenantId: string, limit = 50): EntityRecord<DesktopSyncPayload>[] {
		return this.adapter.listActive(tenantId, limit);
	}

	get(tenantId: string, id: string): EntityRecord<DesktopSyncPayload> {
		const raw = this.adapter.getRawById(id);
		if (raw === null) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Desktop sync state ${id} not found`,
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
				`Desktop sync state ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	update(
		tenantId: string,
		actorId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<DesktopSyncPayload> {
		this.enforceRateLimit(tenantId);

		const parsed = UpdateDesktopSyncSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid desktop sync state update input',
				{issues: parsed.error.issues},
			);
		}
		const updateInput = parsed.data;

		const existing = this.get(tenantId, id);

		if (
			updateInput.lastSeq !== undefined &&
			updateInput.lastSeq < existing.payload.lastSeq
		) {
			throw new DomainHttpError(
				409,
				'SYNC_SEQ_REGRESSION',
				'Desktop sync cursor sequence cannot regress',
			);
		}

		const nextAirGappedMode =
			updateInput.airGappedMode ?? existing.payload.airGappedMode;
		const nextAutoUpdaterFeedUrl =
			updateInput.autoUpdaterFeedUrl !== undefined
				? updateInput.autoUpdaterFeedUrl
				: existing.payload.autoUpdaterFeedUrl;

		this.validateUpdaterPolicy(nextAirGappedMode, nextAutoUpdaterFeedUrl);

		const nextLastSeq = updateInput.lastSeq ?? existing.payload.lastSeq;
		const nextColdLaunchMs =
			updateInput.coldLaunchMs ?? existing.payload.coldLaunchMs;
		const nextIdleRamMb = updateInput.idleRamMb ?? existing.payload.idleRamMb;

		const encryptedVaultEnvelope =
			updateInput.pendingOps !== undefined
				? aes256GcmEncrypt(
						stableSerialize(updateInput.pendingOps),
						this.vaultEncryptionSecret,
					)
				: existing.payload.encryptedVaultEnvelope;
		const nextPendingOpsCount =
			updateInput.pendingOps !== undefined
				? updateInput.pendingOps.length
				: existing.payload.pendingOpsCount;

		const coldLaunchSlaMet = nextColdLaunchMs < COLD_LAUNCH_SLA_MS;
		const idleRamSlaMet = nextIdleRamMb < IDLE_RAM_SLA_MB;
		const nativeSlaMet = coldLaunchSlaMet && idleRamSlaMet;

		const nextStatus: DesktopSyncStatus =
			updateInput.status ??
			(nextAirGappedMode
				? 'AIR_GAPPED'
				: (existing.status as DesktopSyncStatus));

		const syncDigestSha256 = canonicalSha256({
			tenantId,
			deviceId: existing.payload.deviceId,
			osPlatform: existing.payload.osPlatform,
			hardwareEncoder: existing.payload.hardwareEncoder,
			lastSeq: nextLastSeq,
			pendingOpsCount: nextPendingOpsCount,
			encryptedVaultEnvelope,
			airGappedMode: nextAirGappedMode,
			autoUpdaterFeedUrl: nextAutoUpdaterFeedUrl ?? null,
		});

		const nextPayload: DesktopSyncPayload = {
			...existing.payload,
			lastSeq: nextLastSeq,
			pendingOpsCount: nextPendingOpsCount,
			encryptedVaultEnvelope,
			airGappedMode: nextAirGappedMode,
			...(nextAutoUpdaterFeedUrl !== undefined
				? {autoUpdaterFeedUrl: nextAutoUpdaterFeedUrl}
				: {}),
			coldLaunchMs: nextColdLaunchMs,
			idleRamMb: nextIdleRamMb,
			coldLaunchSlaMet,
			idleRamSlaMet,
			nativeSlaMet,
			syncDigestSha256,
		};

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId,
			expectedVersion: updateInput.expectedVersion,
			status: nextStatus,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F39_EVENT_TYPE,
			source: R09F39_SOURCE,
			tenantId,
			actorId,
			entityId: updated.id,
			data: {
				action: 'update',
				status: updated.status,
				version: updated.version,
				deviceId: updated.payload.deviceId,
				lastSeq: updated.payload.lastSeq,
				pendingOpsCount: updated.payload.pendingOpsCount,
				airGappedMode: updated.payload.airGappedMode,
				coldLaunchSlaMet: updated.payload.coldLaunchSlaMet,
				idleRamSlaMet: updated.payload.idleRamSlaMet,
				nativeSlaMet: updated.payload.nativeSlaMet,
				syncDigestSha256: updated.payload.syncDigestSha256,
			},
		});

		return updated;
	}

	remove(
		tenantId: string,
		actorId: string,
		id: string,
	): EntityRecord<DesktopSyncPayload> {
		this.enforceRateLimit(tenantId);

		const deleted = this.adapter.softDelete(tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F39_EVENT_TYPE,
			source: R09F39_SOURCE,
			tenantId,
			actorId,
			entityId: deleted.id,
			data: {
				action: 'delete',
				status: deleted.status,
				version: deleted.version,
				deletedAt: deleted.deletedAt,
			},
		});

		return deleted;
	}
}
