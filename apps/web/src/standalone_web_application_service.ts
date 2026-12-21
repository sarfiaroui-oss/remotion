import {randomUUID} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	hmacSha256Sign,
	stableSerialize,
} from '../../../core/database/r09_batch1_store';
import {type R09Batch8Database} from '../../../core/database/r09_batch8_store';
import {StandaloneWebAppAdapter} from './standalone_web_application_adapter';
import {
	CreateWebWorkspaceSessionSchema,
	R09F38_EVENT_TYPE,
	R09F38_FEATURE_ID,
	R09F38_RATE_LIMIT_KEY,
	STANDALONE_DEGRADED_BANNER,
	UpdateWebWorkspaceSessionSchema,
	WEB_VITALS_CLS_SLA_SCORE,
	WEB_VITALS_INP_SLA_MS,
	WEB_VITALS_LCP_SLA_MS,
	type WebWorkspaceRoute,
	type WebWorkspaceSessionPayload,
	type WebWorkspaceSessionStatus,
	type WebWorkspaceSsoProvider,
	type WebWorkspaceTier,
} from './standalone_web_application_schema';

const AUDIT_SOURCE = 'urn:atelier:remotion:r09-f38:standalone-web-application';

export type CreateWebWorkspaceSessionResult = {
	record: EntityRecord<WebWorkspaceSessionPayload>;
	replayed: boolean;
};

type BootstrapStateInput = {
	tenantId: string;
	userId: string;
	activeRoute: WebWorkspaceRoute;
	tier: WebWorkspaceTier;
	ssoProvider: WebWorkspaceSsoProvider;
	lcpMs: number;
	clsScore: number;
	inpMs: number;
	webVitalsSlaMet: boolean;
	wcagCriticalViolations: number;
	p5SiblingsOffline: boolean;
	standaloneOperable: boolean;
	degradedBanner: typeof STANDALONE_DEGRADED_BANNER | null;
	prefs: Record<string, unknown>;
};

export class StandaloneWebAppService {
	private readonly store: R09Batch8Database;
	private readonly adapter: StandaloneWebAppAdapter;
	private readonly signingSecret: string;

	constructor(store: R09Batch8Database, signingSecret: string) {
		this.store = store;
		this.adapter = new StandaloneWebAppAdapter(store);
		this.signingSecret = signingSecret;
	}

	private assertRateLimit(tenantId: string): void {
		const rate = this.store.consumeRateLimit(tenantId, R09F38_RATE_LIMIT_KEY);
		if (!rate.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				`Rate limit exceeded for ${R09F38_FEATURE_ID}`,
				{retryAfterMs: rate.retryAfterMs},
			);
		}
	}

	private assertWcagGate(wcagCriticalViolations: number): void {
		if (wcagCriticalViolations > 0) {
			throw new DomainHttpError(
				400,
				'WCAG_CRITICAL_VIOLATION',
				'WCAG 2.2 AA requires zero critical accessibility violations',
			);
		}
	}

	private buildPayload(input: {
		tenantId: string;
		userId: string;
		activeRoute: WebWorkspaceRoute;
		tier: WebWorkspaceTier;
		ssoProvider: WebWorkspaceSsoProvider;
		lcpMs: number;
		clsScore: number;
		inpMs: number;
		wcagCriticalViolations: number;
		p5SiblingsOffline: boolean;
		prefs: Record<string, unknown>;
	}): WebWorkspaceSessionPayload {
		const webVitalsSlaMet =
			input.lcpMs < WEB_VITALS_LCP_SLA_MS &&
			input.clsScore < WEB_VITALS_CLS_SLA_SCORE &&
			input.inpMs < WEB_VITALS_INP_SLA_MS;
		const standaloneOperable = true;
		const degradedBanner = input.p5SiblingsOffline
			? STANDALONE_DEGRADED_BANNER
			: null;

		const bootstrapState: BootstrapStateInput = {
			tenantId: input.tenantId,
			userId: input.userId,
			activeRoute: input.activeRoute,
			tier: input.tier,
			ssoProvider: input.ssoProvider,
			lcpMs: input.lcpMs,
			clsScore: input.clsScore,
			inpMs: input.inpMs,
			webVitalsSlaMet,
			wcagCriticalViolations: input.wcagCriticalViolations,
			p5SiblingsOffline: input.p5SiblingsOffline,
			standaloneOperable,
			degradedBanner,
			prefs: input.prefs,
		};

		const serializedBootstrap = stableSerialize(bootstrapState);
		const bootstrapSignature = hmacSha256Sign(
			serializedBootstrap,
			this.signingSecret,
		);
		const sessionDigest = canonicalSha256(bootstrapState);

		return {
			userId: input.userId,
			activeRoute: input.activeRoute,
			tier: input.tier,
			ssoProvider: input.ssoProvider,
			lcpMs: input.lcpMs,
			clsScore: input.clsScore,
			inpMs: input.inpMs,
			webVitalsSlaMet,
			wcagCriticalViolations: input.wcagCriticalViolations,
			p5SiblingsOffline: input.p5SiblingsOffline,
			standaloneOperable,
			degradedBanner,
			prefs: input.prefs,
			bootstrapSignature,
			sessionDigest,
		};
	}

	create(
		tenantId: string,
		actorId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): CreateWebWorkspaceSessionResult {
		if (!idempotencyKey || idempotencyKey.trim().length === 0) {
			throw new DomainHttpError(
				400,
				'MISSING_IDEMPOTENCY_KEY',
				'Idempotency-Key header is required',
			);
		}
		this.assertRateLimit(tenantId);

		const existing = this.adapter.findByIdempotencyKey(
			tenantId,
			idempotencyKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Idempotency key refers to a soft-deleted entity',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateWebWorkspaceSessionSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid web workspace session input',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;
		this.assertWcagGate(input.wcagCriticalViolations);

		const payload = this.buildPayload({
			tenantId,
			userId: input.userId,
			activeRoute: input.activeRoute,
			tier: input.tier,
			ssoProvider: input.ssoProvider,
			lcpMs: input.lcpMs,
			clsScore: input.clsScore,
			inpMs: input.inpMs,
			wcagCriticalViolations: input.wcagCriticalViolations,
			p5SiblingsOffline: input.p5SiblingsOffline,
			prefs: input.prefs,
		});

		const id = `websess_${randomUUID()}`;
		const status: WebWorkspaceSessionStatus = input.p5SiblingsOffline
			? 'DEGRADED'
			: 'READY';

		const tx = this.store.db.transaction(() => {
			const record = this.adapter.insert({
				id,
				tenantId,
				idempotencyKey,
				status,
				payload,
			});

			this.store.recordUsage({
				tenantId,
				featureId: R09F38_FEATURE_ID,
				entityId: record.id,
				actorId,
				units: 1,
				unitType: 'web_workspace_sessions',
				idempotencyKey,
			});

			this.store.appendAuditEvent({
				eventType: R09F38_EVENT_TYPE,
				source: AUDIT_SOURCE,
				tenantId,
				actorId,
				entityId: record.id,
				data: {
					action: 'CREATE',
					userId: payload.userId,
					activeRoute: payload.activeRoute,
					tier: payload.tier,
					ssoProvider: payload.ssoProvider,
					webVitalsSlaMet: payload.webVitalsSlaMet,
					p5SiblingsOffline: payload.p5SiblingsOffline,
					standaloneOperable: payload.standaloneOperable,
					degradedBanner: payload.degradedBanner,
					status: record.status,
					sessionDigest: payload.sessionDigest,
				},
			});

			return record;
		});

		return {record: tx(), replayed: false};
	}

	list(
		tenantId: string,
		limit = 50,
	): EntityRecord<WebWorkspaceSessionPayload>[] {
		return this.adapter.listActive(tenantId, limit);
	}

	get(tenantId: string, id: string): EntityRecord<WebWorkspaceSessionPayload> {
		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Web workspace session ${id} not found`,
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
				`Web workspace session ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	update(
		tenantId: string,
		actorId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<WebWorkspaceSessionPayload> {
		this.assertRateLimit(tenantId);

		const parsed = UpdateWebWorkspaceSessionSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid web workspace session update input',
				{issues: parsed.error.issues},
			);
		}
		const input = parsed.data;
		const existing = this.get(tenantId, id);

		const nextWcagViolations =
			input.wcagCriticalViolations ?? existing.payload.wcagCriticalViolations;
		this.assertWcagGate(nextWcagViolations);

		const nextP5Offline =
			input.p5SiblingsOffline ?? existing.payload.p5SiblingsOffline;
		const nextPayload = this.buildPayload({
			tenantId,
			userId: existing.payload.userId,
			activeRoute: input.activeRoute ?? existing.payload.activeRoute,
			tier: input.tier ?? existing.payload.tier,
			ssoProvider: existing.payload.ssoProvider,
			lcpMs: input.lcpMs ?? existing.payload.lcpMs,
			clsScore: input.clsScore ?? existing.payload.clsScore,
			inpMs: input.inpMs ?? existing.payload.inpMs,
			wcagCriticalViolations: nextWcagViolations,
			p5SiblingsOffline: nextP5Offline,
			prefs: input.prefs ?? existing.payload.prefs,
		});

		const nextStatus: WebWorkspaceSessionStatus =
			input.status ?? (nextP5Offline ? 'DEGRADED' : 'READY');

		const tx = this.store.db.transaction(() => {
			const updated = this.adapter.updateWithOptimisticLock({
				id,
				tenantId,
				expectedVersion: input.expectedVersion,
				status: nextStatus,
				payload: nextPayload,
			});

			this.store.appendAuditEvent({
				eventType: R09F38_EVENT_TYPE,
				source: AUDIT_SOURCE,
				tenantId,
				actorId,
				entityId: updated.id,
				data: {
					action: 'UPDATE',
					previousStatus: existing.status,
					status: updated.status,
					version: updated.version,
					activeRoute: updated.payload.activeRoute,
					tier: updated.payload.tier,
					webVitalsSlaMet: updated.payload.webVitalsSlaMet,
					p5SiblingsOffline: updated.payload.p5SiblingsOffline,
					standaloneOperable: updated.payload.standaloneOperable,
					degradedBanner: updated.payload.degradedBanner,
					sessionDigest: updated.payload.sessionDigest,
				},
			});

			return updated;
		});

		return tx();
	}

	remove(
		tenantId: string,
		actorId: string,
		id: string,
	): EntityRecord<WebWorkspaceSessionPayload> {
		this.assertRateLimit(tenantId);

		const tx = this.store.db.transaction(() => {
			const deleted = this.adapter.softDelete(tenantId, id);

			this.store.appendAuditEvent({
				eventType: R09F38_EVENT_TYPE,
				source: AUDIT_SOURCE,
				tenantId,
				actorId,
				entityId: deleted.id,
				data: {
					action: 'DELETE',
					status: deleted.status,
					version: deleted.version,
					deletedAt: deleted.deletedAt,
				},
			});

			return deleted;
		});

		return tx();
	}
}
