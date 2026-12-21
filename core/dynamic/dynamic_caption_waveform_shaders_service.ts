import {randomUUID} from 'node:crypto';
import {
	assertSsrfSafeUrl,
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	hmacSha256Sign,
	type R09Batch1Database,
	stableSerialize,
	TenantCircuitBreaker,
} from '../database/r09_batch1_store';
import {DynamicCaptionWaveformAdapter} from './dynamic_caption_waveform_shaders_adapter';
import {
	type CaptionShaderPayload,
	CreateCaptionShaderInputSchema,
	type GroundedCaptionCue,
	R09F04_EVENT_TYPE,
	type ShaderPreset,
	type TranscriptSegment,
	UpdateCaptionShaderInputSchema,
	type WaveformShaderUniforms,
} from './dynamic_caption_waveform_shaders_schema';

const FEATURE_ID = 'R09-F04';
const AUDIT_SOURCE = '/remotion/core/r09-f04/dynamic-caption-waveform-shaders';

export type DynamicCaptionContext = {
	tenantId: string;
	actorId: string;
};

type PresetShaderConfig = {
	barCount: number;
	accentColor: string;
	smoothingFactor: number;
	shaderLanguage: 'wgsl' | 'glsl';
};

const PRESET_CONFIGS: Record<ShaderPreset, PresetShaderConfig> = {
	karaoke_glow: {
		barCount: 32,
		accentColor: '#00F5D4',
		smoothingFactor: 0.78,
		shaderLanguage: 'wgsl',
	},
	kinetic_pop: {
		barCount: 24,
		accentColor: '#FF3366',
		smoothingFactor: 0.72,
		shaderLanguage: 'wgsl',
	},
	minimal_bar: {
		barCount: 16,
		accentColor: '#F8FAFC',
		smoothingFactor: 0.88,
		shaderLanguage: 'glsl',
	},
	spectrum_wave: {
		barCount: 64,
		accentColor: '#7C3AED',
		smoothingFactor: 0.82,
		shaderLanguage: 'wgsl',
	},
};

function round4(value: number): number {
	return Math.round(value * 10_000) / 10_000;
}

function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}

function hexToNormalizedRgb(hex: string): [number, number, number] {
	const cleaned = hex.replace('#', '');
	const r = Number.parseInt(cleaned.slice(0, 2), 16) / 255;
	const g = Number.parseInt(cleaned.slice(2, 4), 16) / 255;
	const b = Number.parseInt(cleaned.slice(4, 6), 16) / 255;
	return [round4(r), round4(g), round4(b)];
}

export class DynamicCaptionWaveformService {
	private readonly store: R09Batch1Database;
	private readonly adapter: DynamicCaptionWaveformAdapter;
	private readonly webhookSigningSecret: string;
	private readonly circuitBreaker: TenantCircuitBreaker;

	constructor(store: R09Batch1Database, webhookSigningSecret: string) {
		this.store = store;
		this.adapter = new DynamicCaptionWaveformAdapter(store);
		this.webhookSigningSecret = webhookSigningSecret;
		this.circuitBreaker = new TenantCircuitBreaker(5, 30_000, 30_000);
	}

	getCircuitState(tenantId: string): 'CLOSED' | 'OPEN' | 'HALF_OPEN' {
		return this.circuitBreaker.getState(tenantId);
	}

	private enforceRateLimit(tenantId: string): void {
		const decision = this.store.consumeRateLimit(tenantId, FEATURE_ID);
		if (!decision.allowed) {
			throw new DomainHttpError(
				429,
				'RATE_LIMITED',
				'Tenant rate limit exceeded for R09-F04',
				{
					featureId: FEATURE_ID,
					retryAfterMs: decision.retryAfterMs,
				},
			);
		}
	}

	private validateSegments(segments: readonly TranscriptSegment[]): void {
		for (let i = 0; i < segments.length; i++) {
			const seg = segments[i]!;
			if (seg.endMs <= seg.startMs) {
				throw new DomainHttpError(
					400,
					'INVALID_SEGMENT_RANGE',
					`Segment ${i} has endMs (${seg.endMs}) <= startMs (${seg.startMs})`,
					{
						segmentIndex: i,
						startMs: seg.startMs,
						endMs: seg.endMs,
					},
				);
			}
		}
	}

	private extractEmphasisWords(
		text: string,
		rmsEnergy: number,
		heuristicOnly: boolean,
	): string[] {
		const tokens = text
			.split(/\s+/)
			.map((t) => t.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, ''))
			.filter((t) => t.length > 0);
		if (tokens.length === 0) {
			return [];
		}
		const maxWords = heuristicOnly ? 2 : 3;
		const scored = tokens.map((word, index) => {
			const lengthScore = Math.min(1, word.length / 8);
			const energyBoost = rmsEnergy >= 0.65 ? 0.25 : 0;
			const upperBoost =
				word.length >= 2 && word === word.toUpperCase() ? 0.35 : 0;
			return {
				word,
				index,
				score: lengthScore + energyBoost + upperBoost,
			};
		});
		scored.sort((a, b) => b.score - a.score || a.index - b.index);
		const selected: string[] = [];
		const seen = new Set<string>();
		for (const item of scored) {
			const key = item.word.toLowerCase();
			if (seen.has(key)) {
				continue;
			}
			seen.add(key);
			selected.push(item.word);
			if (selected.length >= maxWords) {
				break;
			}
		}
		return selected;
	}

	private buildUniforms(
		preset: ShaderPreset,
		fps: number,
		segments: readonly TranscriptSegment[],
	): WaveformShaderUniforms {
		const cfg = PRESET_CONFIGS[preset];
		let maxRms = 0;
		const energyEnvelope: number[] = [];
		const beatFrameSet = new Set<number>();
		let peakSegmentFrame = 0;

		for (const seg of segments) {
			energyEnvelope.push(round4(seg.rmsEnergy));
			const startFrame = Math.round((seg.startMs / 1000) * fps);
			if (seg.rmsEnergy > maxRms) {
				maxRms = seg.rmsEnergy;
				peakSegmentFrame = startFrame;
			}
			if (seg.rmsEnergy >= 0.65) {
				beatFrameSet.add(startFrame);
			}
		}

		if (beatFrameSet.size === 0 && segments.length > 0) {
			beatFrameSet.add(peakSegmentFrame);
		}

		const beatFrames = [...beatFrameSet].sort((a, b) => a - b);
		const peakDb =
			maxRms <= 0 ? -60 : round4(clamp(20 * Math.log10(maxRms), -60, 0));
		const [r, g, b] = hexToNormalizedRgb(cfg.accentColor);

		const wgslUniformBlock = [
			'struct WaveformUniforms {',
			`\tbar_count: u32, // ${cfg.barCount}`,
			`\tpeak_db: f32, // ${peakDb}`,
			`\tsmoothing_factor: f32, // ${cfg.smoothingFactor}`,
			`\tfps: f32, // ${fps}`,
			`\taccent_rgb: vec3<f32>, // vec3(${r}, ${g}, ${b})`,
			'};',
		].join('\n');

		const glslUniformBlock = [
			'layout(std140) uniform WaveformUniforms {',
			`\tint u_barCount; // ${cfg.barCount}`,
			`\tfloat u_peakDb; // ${peakDb}`,
			`\tfloat u_smoothingFactor; // ${cfg.smoothingFactor}`,
			`\tfloat u_fps; // ${fps}`,
			`\tvec3 u_accentRgb; // vec3(${r}, ${g}, ${b})`,
			'};',
		].join('\n');

		return {
			shaderLanguage: cfg.shaderLanguage,
			preset,
			barCount: cfg.barCount,
			peakDb,
			accentColor: cfg.accentColor,
			beatFrames,
			smoothingFactor: cfg.smoothingFactor,
			energyEnvelope,
			wgslUniformBlock,
			glslUniformBlock,
		};
	}

	private buildPayload(input: {
		entityId: string;
		tenantId: string;
		compositionId: string;
		shaderPreset: ShaderPreset;
		fps: number;
		segments: TranscriptSegment[];
		webhookUrl: string | null;
		simulateModelTimeout: boolean;
	}): CaptionShaderPayload {
		const startedAt = performance.now();
		const circuitState = this.circuitBreaker.getState(input.tenantId);

		let degraded = false;
		let engineMode: 'hybrid_r38_structured' | 'heuristic_fallback' =
			'hybrid_r38_structured';

		if (circuitState === 'OPEN') {
			degraded = true;
			engineMode = 'heuristic_fallback';
		} else if (input.simulateModelTimeout) {
			this.circuitBreaker.recordFailure(input.tenantId);
			degraded = true;
			engineMode = 'heuristic_fallback';
		} else {
			this.circuitBreaker.recordSuccess(input.tenantId);
		}

		const cues: GroundedCaptionCue[] = input.segments.map((seg, index) => {
			const durationSec = Math.max(0.001, (seg.endMs - seg.startMs) / 1000);
			const charsPerSec = seg.text.length / durationSec;
			const pacingPenalty = charsPerSec > 28 ? 0.08 : 0;
			const speakerBonus = seg.speaker !== null ? 0.03 : 0;
			const energySignal = clamp(seg.rmsEnergy, 0, 1) * 0.06;

			const baseConfidence = degraded ? 0.72 : 0.9;
			const rawConfidence =
				baseConfidence + energySignal + speakerBonus - pacingPenalty;
			const confidence = round4(
				degraded
					? clamp(rawConfidence, 0.55, 0.84)
					: clamp(rawConfidence, 0.78, 0.99),
			);

			const startFrame = Math.round((seg.startMs / 1000) * input.fps);
			const endFrame = Math.max(
				startFrame + 1,
				Math.round((seg.endMs / 1000) * input.fps),
			);

			const spanChecksum = canonicalSha256({
				compositionId: input.compositionId,
				sourceSegmentIndex: index,
				startMs: seg.startMs,
				endMs: seg.endMs,
				text: seg.text,
				speaker: seg.speaker,
				rmsEnergy: seg.rmsEnergy,
			});

			return {
				cueId: `cue_${index}_${spanChecksum.slice(0, 12)}`,
				sourceSegmentIndex: index,
				startMs: seg.startMs,
				endMs: seg.endMs,
				startFrame,
				endFrame,
				text: seg.text,
				speaker: seg.speaker,
				rmsEnergy: seg.rmsEnergy,
				emphasisWords: this.extractEmphasisWords(
					seg.text,
					seg.rmsEnergy,
					degraded,
				),
				confidence,
				spanChecksum,
			};
		});

		const averageConfidence = round4(
			cues.reduce((acc, cue) => acc + cue.confidence, 0) / cues.length,
		);

		const uniforms = this.buildUniforms(
			input.shaderPreset,
			input.fps,
			input.segments,
		);

		const manifestChecksum = canonicalSha256({
			compositionId: input.compositionId,
			shaderPreset: input.shaderPreset,
			fps: input.fps,
			engineMode,
			degraded,
			cueChecksums: cues.map((c) => c.spanChecksum),
			uniforms: {
				barCount: uniforms.barCount,
				peakDb: uniforms.peakDb,
				accentColor: uniforms.accentColor,
				beatFrames: uniforms.beatFrames,
			},
		});

		let normalizedWebhookUrl: string | null = null;
		let webhookTargetHost: string | null = null;
		let webhookSignatureHex: string | null = null;

		if (input.webhookUrl !== null) {
			const safeUrl = assertSsrfSafeUrl(input.webhookUrl);
			normalizedWebhookUrl = safeUrl.toString();
			webhookTargetHost = safeUrl.hostname;
			const callbackEnvelope = stableSerialize({
				eventType: R09F04_EVENT_TYPE,
				entityId: input.entityId,
				tenantId: input.tenantId,
				compositionId: input.compositionId,
				shaderPreset: input.shaderPreset,
				manifestChecksum,
			});
			webhookSignatureHex = hmacSha256Sign(
				callbackEnvelope,
				this.webhookSigningSecret,
			);
		}

		const generationLatencyMs = round4(
			Math.max(0.01, performance.now() - startedAt),
		);

		return {
			compositionId: input.compositionId,
			shaderPreset: input.shaderPreset,
			fps: input.fps,
			segments: input.segments,
			cues,
			uniforms,
			engineMode,
			degraded,
			averageConfidence,
			generationLatencyMs,
			webhookUrl: normalizedWebhookUrl,
			webhookTargetHost,
			webhookSignatureHex,
			manifestChecksum,
		};
	}

	create(
		ctx: DynamicCaptionContext,
		rawInput: unknown,
		idempotencyKey: string,
	): EntityRecord<CaptionShaderPayload> {
		this.enforceRateLimit(ctx.tenantId);

		const normalizedKey = idempotencyKey.trim();
		if (normalizedKey.length === 0 || normalizedKey.length > 256) {
			throw new DomainHttpError(
				400,
				'INVALID_IDEMPOTENCY_KEY',
				'Idempotency-Key must be between 1 and 256 characters',
			);
		}

		const existing = this.adapter.findByIdempotencyKey(
			ctx.tenantId,
			normalizedKey,
		);
		if (existing) {
			if (existing.deletedAt !== null) {
				throw new DomainHttpError(
					410,
					'ENTITY_DELETED',
					'Cannot replay Idempotency-Key for a soft-deleted caption shader entity',
				);
			}
			return existing;
		}

		const parsed = CreateCaptionShaderInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid dynamic caption waveform shader input',
				{issues: parsed.error.issues},
			);
		}

		const input = parsed.data;
		this.validateSegments(input.segments);

		const entityId = `dcws_${randomUUID()}`;
		const payload = this.buildPayload({
			entityId,
			tenantId: ctx.tenantId,
			compositionId: input.compositionId,
			shaderPreset: input.shaderPreset,
			fps: input.fps,
			segments: input.segments,
			webhookUrl: input.webhookUrl ?? null,
			simulateModelTimeout: input.simulateModelTimeout ?? false,
		});

		const record = this.adapter.insert({
			id: entityId,
			tenantId: ctx.tenantId,
			idempotencyKey: normalizedKey,
			status: payload.degraded ? 'DEGRADED' : 'ACTIVE',
			payload,
		});

		this.store.recordUsage({
			tenantId: ctx.tenantId,
			featureId: FEATURE_ID,
			entityId: record.id,
			actorId: ctx.actorId,
			units: input.segments.length,
			unitType: 'caption_segments',
			idempotencyKey: normalizedKey,
		});

		this.store.appendAuditEvent({
			eventType: R09F04_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: record.id,
			data: {
				action: 'created',
				compositionId: payload.compositionId,
				shaderPreset: payload.shaderPreset,
				engineMode: payload.engineMode,
				degraded: payload.degraded,
				cueCount: payload.cues.length,
				manifestChecksum: payload.manifestChecksum,
				webhookTargetHost: payload.webhookTargetHost,
			},
		});

		return record;
	}

	getById(
		ctx: DynamicCaptionContext,
		id: string,
	): EntityRecord<CaptionShaderPayload> {
		const raw = this.adapter.getRawById(id);
		if (!raw) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Caption shader entity ${id} not found`,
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
				'ENTITY_DELETED',
				`Caption shader entity ${id} has been soft-deleted`,
			);
		}
		return raw;
	}

	list(
		ctx: DynamicCaptionContext,
		limit = 50,
	): EntityRecord<CaptionShaderPayload>[] {
		return this.adapter.listActive(ctx.tenantId, limit);
	}

	update(
		ctx: DynamicCaptionContext,
		id: string,
		rawInput: unknown,
	): EntityRecord<CaptionShaderPayload> {
		this.enforceRateLimit(ctx.tenantId);

		const parsed = UpdateCaptionShaderInputSchema.safeParse(rawInput);
		if (!parsed.success) {
			throw new DomainHttpError(
				400,
				'VALIDATION_ERROR',
				'Invalid dynamic caption waveform shader update input',
				{issues: parsed.error.issues},
			);
		}

		const existing = this.adapter.getRawById(id);
		if (!existing) {
			throw new DomainHttpError(
				404,
				'NOT_FOUND',
				`Caption shader entity ${id} not found`,
			);
		}
		if (existing.tenantId !== ctx.tenantId) {
			throw new DomainHttpError(
				403,
				'TENANT_MISMATCH',
				'Cross-tenant mutation is forbidden',
			);
		}
		if (existing.deletedAt !== null) {
			throw new DomainHttpError(
				410,
				'ENTITY_DELETED',
				'Soft-deleted entities cannot be modified or resurrected',
			);
		}

		const input = parsed.data;
		const nextPreset = input.shaderPreset ?? existing.payload.shaderPreset;
		const nextSegments = input.segments ?? existing.payload.segments;
		const nextWebhookUrl =
			input.webhookUrl !== undefined
				? input.webhookUrl
				: existing.payload.webhookUrl;

		this.validateSegments(nextSegments);

		const nextPayload = this.buildPayload({
			entityId: existing.id,
			tenantId: ctx.tenantId,
			compositionId: existing.payload.compositionId,
			shaderPreset: nextPreset,
			fps: existing.payload.fps,
			segments: nextSegments,
			webhookUrl: nextWebhookUrl,
			simulateModelTimeout: false,
		});

		const updated = this.adapter.updateWithOptimisticLock({
			id,
			tenantId: ctx.tenantId,
			expectedVersion: input.expectedVersion,
			status: nextPayload.degraded ? 'DEGRADED' : 'ACTIVE',
			payload: nextPayload,
		});

		this.store.appendAuditEvent({
			eventType: R09F04_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: updated.id,
			data: {
				action: 'updated',
				version: updated.version,
				shaderPreset: nextPayload.shaderPreset,
				engineMode: nextPayload.engineMode,
				degraded: nextPayload.degraded,
				cueCount: nextPayload.cues.length,
				manifestChecksum: nextPayload.manifestChecksum,
				webhookTargetHost: nextPayload.webhookTargetHost,
			},
		});

		return updated;
	}

	remove(
		ctx: DynamicCaptionContext,
		id: string,
	): EntityRecord<CaptionShaderPayload> {
		this.enforceRateLimit(ctx.tenantId);

		const deleted = this.adapter.softDelete(ctx.tenantId, id);

		this.store.appendAuditEvent({
			eventType: R09F04_EVENT_TYPE,
			source: AUDIT_SOURCE,
			tenantId: ctx.tenantId,
			actorId: ctx.actorId,
			entityId: deleted.id,
			data: {
				action: 'deleted',
				version: deleted.version,
				deletedAt: deleted.deletedAt,
			},
		});

		return deleted;
	}
}
