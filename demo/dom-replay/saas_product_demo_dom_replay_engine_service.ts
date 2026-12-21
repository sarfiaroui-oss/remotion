import {randomUUID} from 'node:crypto';
import {
	aes256GcmEncrypt,
	assertSsrfSafeUrl,
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	hmacSha256Sign,
	TenantCircuitBreaker,
} from '../../core/database/r09_batch1_store';
import type {R09Batch11Database} from '../../core/database/r09_batch11_store';
import {DomReplayEngineAdapter} from './saas_product_demo_dom_replay_engine_adapter';
import {
	type CameraKeyframe,
	CreateDomReplayDemoInputSchema,
	type DomReplayDemoPayload,
	UpdateDomReplayDemoInputSchema,
} from './saas_product_demo_dom_replay_engine_schema';

function redactPiiText(
	text: string,
	policy: {
		redactEmails: boolean;
		redactPhones: boolean;
		redactCreditCards: boolean;
		redactBearerTokens: boolean;
	},
): {redacted: string; count: number} {
	let redacted = text;
	let count = 0;

	if (policy.redactEmails) {
		redacted = redacted.replace(
			/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,
			() => {
				count += 1;
				return '[REDACTED_EMAIL]';
			},
		);
	}
	if (policy.redactBearerTokens) {
		redacted = redacted.replace(
			/\b(Bearer\s+[A-Za-z0-9._-]{12,}|sk_[A-Za-z0-9]{12,})\b/g,
			() => {
				count += 1;
				return '[REDACTED_TOKEN]';
			},
		);
	}
	if (policy.redactCreditCards) {
		redacted = redacted.replace(/\b(?:\d[ -]*?){13,16}\b/g, () => {
			count += 1;
			return '[REDACTED_CARD]';
		});
	}
	if (policy.redactPhones) {
		redacted = redacted.replace(
			/\b(?:\+?\d{1,3}[-.\s]?)?(?:\(\d{3}\)|\d{3})[-.\s]?\d{3}[-.\s]?\d{4}\b/g,
			() => {
				count += 1;
				return '[REDACTED_PHONE]';
			},
		);
	}

	return {redacted, count};
}

export class DomReplayEngineService {
	private readonly adapter: DomReplayEngineAdapter;
	private readonly breaker = new TenantCircuitBreaker(5, 30_000, 30_000);

	constructor(
		private readonly store: R09Batch11Database,
		private readonly signingSecret: string,
	) {
		if (signingSecret.length < 32) {
			throw new Error(
				'DomReplayEngineService signingSecret must be >= 32 characters',
			);
		}
		this.adapter = new DomReplayEngineAdapter(store);
	}

	private assertTenantGate(tenantId: string): void {
		if (this.breaker.getState(tenantId) === 'OPEN') {
			throw new DomainHttpError(
				503,
				'CIRCUIT_OPEN',
				'Per-tenant circuit breaker is open',
			);
		}
		const rl = this.store.consumeRateLimit(tenantId, 'R09-F54');
		if (!rl.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMIT_EXCEEDED',
				'Per-tenant rate limit exceeded for R09-F54',
				{retryAfterMs: rl.retryAfterMs},
			);
		}
	}

	create(
		tenantId: string,
		actorId: string,
		idempotencyKey: string,
		rawInput: unknown,
	): {record: EntityRecord<DomReplayDemoPayload>; replayed: boolean} {
		this.assertTenantGate(tenantId);
		const existing = this.adapter.findByIdempotencyKey(
			tenantId,
			idempotencyKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'IDEMPOTENCY_KEY_DELETED',
					'Cannot resurrect a soft-deleted DOM replay demo via idempotency replay',
				);
			}
			return {record: existing, replayed: true};
		}

		const parsed = CreateDomReplayDemoInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F54 DOM replay demo payload',
				parsed.error.flatten(),
			);
		}

		const input = parsed.data;
		try {
			assertSsrfSafeUrl(input.targetAppUrl);

			let cursorFrame = 0;
			let totalRedactions = 0;
			let fallbackCount = 0;
			const cameraKeyframes: CameraKeyframe[] = input.steps.map((step) => {
				const frameCount = Math.max(
					1,
					Math.round((step.durationMs / 1000) * input.fps),
				);
				const frameStart = cursorFrame;
				const frameEnd = cursorFrame + frameCount;
				cursorFrame = frameEnd;

				const {redacted, count} = redactPiiText(
					step.narrationText,
					input.piiRedaction,
				);
				totalRedactions += count;
				if (step.fallbackTestId) {
					fallbackCount += 1;
				}

				const escapedName = step.accessibleName.replace(/"/g, '\\"');
				const ariaSelector = `role=${step.ariaRole}[name="${escapedName}"]`;
				return {
					stepId: step.stepId,
					frameStart,
					frameEnd,
					zoom: step.cameraZoom,
					panX: step.panTargetX,
					panY: step.panTargetY,
					ariaSelector,
					redactedNarration: redacted,
				};
			});

			const ariaResilienceScore = Number(
				Math.min(
					1.0,
					0.85 + 0.15 * (fallbackCount / Math.max(1, input.steps.length)),
				).toFixed(3),
			);

			const encryptedSessionAuth = input.ephemeralSessionAuthHeader
				? aes256GcmEncrypt(input.ephemeralSessionAuthHeader, this.signingSecret)
				: null;

			const replayBundleHash = canonicalSha256({
				tenantId,
				demoTitle: input.demoTitle,
				targetAppUrl: input.targetAppUrl,
				viewportWidth: input.viewportWidth,
				viewportHeight: input.viewportHeight,
				fps: input.fps,
				springDamping: input.springDamping,
				r02VoiceProfileId: input.r02VoiceProfileId,
				ciReleaseTag: input.ciReleaseTag,
				cameraKeyframes,
			});
			const replayBundleSignature = hmacSha256Sign(
				replayBundleHash,
				this.signingSecret,
			);

			const payload: DomReplayDemoPayload = {
				demoTitle: input.demoTitle,
				targetAppUrl: input.targetAppUrl,
				viewportWidth: input.viewportWidth,
				viewportHeight: input.viewportHeight,
				fps: input.fps,
				springDamping: input.springDamping,
				r02VoiceProfileId: input.r02VoiceProfileId,
				ciReleaseTag: input.ciReleaseTag,
				piiRedaction: input.piiRedaction,
				redactionsAppliedCount: totalRedactions,
				ariaResilienceScore,
				totalDurationFrames: cursorFrame,
				cameraKeyframes,
				encryptedSessionAuth,
				replayBundleHash,
				replayBundleSignature,
			};

			const id = `f54_${randomUUID()}`;
			const record = this.adapter.insert({
				id,
				tenantId,
				idempotencyKey,
				status: 'COMPILED',
				payload,
			});

			this.store.recordUsage({
				tenantId,
				featureId: 'R09-F54',
				entityId: id,
				actorId,
				units: input.steps.length,
				unitType: 'dom_replay_steps',
				idempotencyKey,
			});
			this.store.appendAuditEvent({
				eventType: 'remotion.f54.dom_replay.created',
				source: '/api/v2/remotion/saas-product-demo-dom-replay-engine',
				tenantId,
				actorId,
				entityId: id,
				data: {
					demoTitle: input.demoTitle,
					totalDurationFrames: cursorFrame,
					redactionsAppliedCount: totalRedactions,
					replayBundleHash,
				},
			});

			this.breaker.recordSuccess(tenantId);
			return {record, replayed: false};
		} catch (err) {
			if (!(err instanceof DomainHttpError && err.status < 500)) {
				this.breaker.recordFailure(tenantId);
			}
			throw err;
		}
	}

	getById(tenantId: string, id: string): EntityRecord<DomReplayDemoPayload> {
		this.assertTenantGate(tenantId);
		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`DOM replay demo ${id} not found`,
			);
		}
		if (raw.tenantId !== tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant read is forbidden',
			);
		}
		if (raw.deletedAt !== null) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`DOM replay demo ${id} not found`,
			);
		}
		return raw;
	}

	list(tenantId: string, limit = 50): EntityRecord<DomReplayDemoPayload>[] {
		this.assertTenantGate(tenantId);
		return this.adapter.listActive(tenantId, limit);
	}

	update(
		tenantId: string,
		actorId: string,
		id: string,
		rawInput: unknown,
	): EntityRecord<DomReplayDemoPayload> {
		this.assertTenantGate(tenantId);
		const parsed = UpdateDomReplayDemoInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid R09-F54 update payload',
				parsed.error.flatten(),
			);
		}
		const current = this.adapter.getRawById(id);
		if (!current) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`DOM replay demo ${id} not found`,
			);
		}
		if (current.tenantId !== tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant mutation is forbidden',
			);
		}
		if (current.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				'Soft-deleted DOM replay demo cannot be modified',
			);
		}

		const nextStatus = parsed.data.status ?? current.status;
		const nextTag = parsed.data.ciReleaseTag ?? current.payload.ciReleaseTag;
		const nextDamping =
			parsed.data.springDamping ?? current.payload.springDamping;
		const nextVoice =
			parsed.data.r02VoiceProfileId ?? current.payload.r02VoiceProfileId;

		const nextHash = canonicalSha256({
			tenantId,
			demoTitle: current.payload.demoTitle,
			targetAppUrl: current.payload.targetAppUrl,
			viewportWidth: current.payload.viewportWidth,
			viewportHeight: current.payload.viewportHeight,
			fps: current.payload.fps,
			springDamping: nextDamping,
			r02VoiceProfileId: nextVoice,
			ciReleaseTag: nextTag,
			cameraKeyframes: current.payload.cameraKeyframes,
		});
		const nextPayload: DomReplayDemoPayload = {
			...current.payload,
			ciReleaseTag: nextTag,
			springDamping: nextDamping,
			r02VoiceProfileId: nextVoice,
			replayBundleHash: nextHash,
			replayBundleSignature: hmacSha256Sign(nextHash, this.signingSecret),
		};

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId,
			expectedVersion: parsed.data.expectedVersion,
			status: nextStatus,
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: 'remotion.f54.dom_replay.updated',
			source: '/api/v2/remotion/saas-product-demo-dom-replay-engine',
			tenantId,
			actorId,
			entityId: id,
			data: {
				status: nextStatus,
				ciReleaseTag: nextTag,
				version: updated.version,
				replayBundleHash: nextHash,
			},
		});
		return updated;
	}

	softDelete(
		tenantId: string,
		actorId: string,
		id: string,
	): EntityRecord<DomReplayDemoPayload> {
		this.assertTenantGate(tenantId);
		const deleted = this.adapter.softDelete(tenantId, id);
		this.store.appendAuditEvent({
			eventType: 'remotion.f54.dom_replay.deleted',
			source: '/api/v2/remotion/saas-product-demo-dom-replay-engine',
			tenantId,
			actorId,
			entityId: id,
			data: {deletedAt: deleted.deletedAt, version: deleted.version},
		});
		return deleted;
	}
}
