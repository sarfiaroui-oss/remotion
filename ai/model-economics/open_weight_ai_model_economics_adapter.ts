import {createHash, createHmac} from 'node:crypto';
import {DomainHttpError} from '../../core/database/r09_batch1_store';
import type {
	OpenWeightEconomicsCreateInput,
	OpenWeightEconomicsPayload,
} from './open_weight_ai_model_economics_schema';

const TARGET_COGS_SLA_USD = 0.08;

type QuarantinedEntry = {
	pattern: string;
	reason: string;
};

const QUARANTINED_MODELS: readonly QuarantinedEntry[] = [
	{
		pattern: 'ltx-2',
		reason: 'Quarantined license: $10M revenue cap and no-compete restriction',
	},
	{
		pattern: 'ltx-2.5',
		reason: 'Quarantined license: $10M revenue cap and no-compete restriction',
	},
	{
		pattern: 'hunyuanvideo 1.5',
		reason: 'Quarantined license: territorial exclusion (EU/UK/SK)',
	},
	{
		pattern: 'hunyuanvideo-1.5',
		reason: 'Quarantined license: territorial exclusion (EU/UK/SK)',
	},
	{
		pattern: 'seamlessexpressive',
		reason: 'Quarantined license: non-commercial weights only',
	},
	{
		pattern: 'seamlessstreaming',
		reason: 'Quarantined license: non-commercial weights only',
	},
];

type ApprovedModelSpec = {
	canonicalName: string;
	license: 'Apache-2.0' | 'MIT' | 'BSD-2-Clause';
	weightFactor: number;
};

const APPROVED_MODEL_CATALOG: ReadonlyMap<string, ApprovedModelSpec> = new Map([
	[
		'qwen3-coder-30b-a3b-instruct',
		{
			canonicalName: 'Qwen3-Coder-30B-A3B-Instruct',
			license: 'Apache-2.0',
			weightFactor: 0.96,
		},
	],
	[
		'qwen3-coder-480b-a35b-instruct',
		{
			canonicalName: 'Qwen3-Coder-480B-A35B-Instruct',
			license: 'Apache-2.0',
			weightFactor: 1.08,
		},
	],
	[
		'qwen3-vl-8b',
		{
			canonicalName: 'Qwen3-VL-8B',
			license: 'Apache-2.0',
			weightFactor: 0.94,
		},
	],
	[
		'wan2.2-ti2v-5b',
		{
			canonicalName: 'Wan2.2-TI2V-5B',
			license: 'Apache-2.0',
			weightFactor: 0.98,
		},
	],
	[
		'wan2.2-27b-moe',
		{
			canonicalName: 'Wan2.2-27B-MoE',
			license: 'Apache-2.0',
			weightFactor: 1.05,
		},
	],
	[
		'wan2.1-1.3b-t2v',
		{
			canonicalName: 'Wan2.1-1.3B-T2V',
			license: 'Apache-2.0',
			weightFactor: 0.92,
		},
	],
	[
		'whisperx',
		{
			canonicalName: 'WhisperX',
			license: 'BSD-2-Clause',
			weightFactor: 0.9,
		},
	],
	[
		'qwen3-forcedaligner-0.6b',
		{
			canonicalName: 'Qwen3-ForcedAligner-0.6B',
			license: 'Apache-2.0',
			weightFactor: 0.88,
		},
	],
]);

const TIER_GPU_MINUTES_PER_HD_MIN: Record<
	OpenWeightEconomicsCreateInput['comboTier'],
	number
> = {
	budget: 2.95,
	balanced: 3.45,
	enterprise: 4.1,
};

function round4(value: number): number {
	return Math.round(value * 10_000) / 10_000;
}

function round2(value: number): number {
	return Math.round(value * 100) / 100;
}

function sha256Hex(value: string): string {
	return createHash('sha256').update(value).digest('hex');
}

function hmacHex(payload: string, secret: string): string {
	if (secret.length < 32) {
		throw new DomainHttpError(
			500,
			'INVALID_SIGNING_SECRET',
			'Signing secret must be at least 32 characters',
		);
	}
	return createHmac('sha256', secret).update(payload).digest('hex');
}

function resolveModelSpec(rawModelName: string): ApprovedModelSpec {
	const normalized = rawModelName.trim().toLowerCase();

	for (const trap of QUARANTINED_MODELS) {
		if (normalized === trap.pattern || normalized.includes(trap.pattern)) {
			throw new DomainHttpError(
				403,
				'QUARANTINED_MODEL_LICENSE',
				`Model '${rawModelName}' is blocked. ${trap.reason}.`,
				{modelName: rawModelName, quarantinedPattern: trap.pattern},
			);
		}
	}

	const approved = APPROVED_MODEL_CATALOG.get(normalized);
	if (!approved) {
		throw new DomainHttpError(
			400,
			'UNAPPROVED_MODEL_LICENSE',
			`Model '${rawModelName}' is not in the approved Apache-2.0 / MIT / BSD-2-Clause catalog`,
			{modelName: rawModelName},
		);
	}

	return approved;
}

export function evaluateOpenWeightEconomics(
	tenantId: string,
	input: OpenWeightEconomicsCreateInput,
	signingSecret: string,
): OpenWeightEconomicsPayload {
	const spec = resolveModelSpec(input.modelName);
	const baseGpuMinutes = TIER_GPU_MINUTES_PER_HD_MIN[input.comboTier];
	const effectiveGpuHoursPerHdMin = (baseGpuMinutes * spec.weightFactor) / 60;
	const estimatedCogsPerHdMinUsd = round4(
		input.gpuHourlyUsd * effectiveGpuHoursPerHdMin,
	);
	const grossMarginPct = round2(
		((input.pricePerHdMinuteUsd - estimatedCogsPerHdMinUsd) /
			input.pricePerHdMinuteUsd) *
			100,
	);
	const targetCogsSlaMet = estimatedCogsPerHdMinUsd <= TARGET_COGS_SLA_USD;

	const economicsHashSha256 = sha256Hex(
		JSON.stringify({
			tenantId,
			name: input.name,
			modelName: spec.canonicalName,
			comboTier: input.comboTier,
			renderedHdMinutes: input.renderedHdMinutes,
			gpuHourlyUsd: input.gpuHourlyUsd,
			pricePerHdMinuteUsd: input.pricePerHdMinuteUsd,
			weightLicense: spec.license,
			estimatedCogsPerHdMinUsd,
			grossMarginPct,
			targetCogsSlaMet,
		}),
	);

	const signatureHex = hmacHex(
		`${tenantId}:${economicsHashSha256}`,
		signingSecret,
	);

	const auditSummary = [
		`model=${spec.canonicalName}`,
		`license=${spec.license}`,
		`tier=${input.comboTier}`,
		`cogs_usd_per_hd_min=${estimatedCogsPerHdMinUsd.toFixed(4)}`,
		`gross_margin_pct=${grossMarginPct.toFixed(2)}`,
		`sla_met=${String(targetCogsSlaMet)}`,
	].join('; ');

	return {
		name: input.name,
		modelName: spec.canonicalName,
		comboTier: input.comboTier,
		renderedHdMinutes: input.renderedHdMinutes,
		gpuHourlyUsd: input.gpuHourlyUsd,
		pricePerHdMinuteUsd: input.pricePerHdMinuteUsd,
		weightLicense: spec.license,
		estimatedCogsPerHdMinUsd,
		grossMarginPct,
		targetCogsSlaMet,
		economicsHashSha256,
		signatureHex,
		auditSummary,
	};
}

export function listApprovedOpenWeightModels(): ReadonlyArray<{
	modelName: string;
	license: 'Apache-2.0' | 'MIT' | 'BSD-2-Clause';
}> {
	return Array.from(APPROVED_MODEL_CATALOG.values()).map((spec) => ({
		modelName: spec.canonicalName,
		license: spec.license,
	}));
}
