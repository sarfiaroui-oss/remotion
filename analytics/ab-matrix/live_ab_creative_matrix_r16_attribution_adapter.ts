import {
	canonicalSha256,
	DomainHttpError,
	hmacSha256Sign,
} from '../../core/database/r09_batch1_store';
import type {
	AbCreativeMatrixDecisionStatus,
	AbCreativeMatrixPayload,
	CreateAbCreativeMatrixInput,
	CreativeVariantMetric,
	EvaluatedCreativeVariant,
	MatrixVariantCell,
} from './live_ab_creative_matrix_r16_attribution_schema';

const FORBIDDEN_PII_KEYS = new Set<string>([
	'email',
	'phone',
	'ip',
	'ip_address',
	'user_id',
	'userid',
	'ssn',
	'cookie',
]);

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_PATTERN =
	/(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]?\d{3,4}[\s.-]?\d{3,4}\b/;

/**
 * Complementary error function approximation (Abramowitz & Stegun 7.1.26).
 * Deterministic and bounded to max error ~1.5e-7.
 */
function erfc(x: number): number {
	const z = Math.abs(x);
	const t = 1 / (1 + 0.5 * z);
	const ans =
		t *
		Math.exp(
			-z * z -
				1.26551223 +
				t *
					(1.00002368 +
						t *
							(0.37409196 +
								t *
									(0.09678418 +
										t *
											(-0.18628806 +
												t *
													(0.27886807 +
														t *
															(-1.13520398 +
																t *
																	(1.48851587 +
																		t * (-0.82215223 + t * 0.17087277)))))))),
		);
	return x >= 0 ? ans : 2 - ans;
}

function normalCdf(z: number): number {
	return 0.5 * erfc(-z / Math.SQRT2);
}

function roundTo(value: number, decimals: number): number {
	const factor = 10 ** decimals;
	return Math.round(value * factor) / factor;
}

function isPiiKey(key: string): boolean {
	const normalized = key.trim().toLowerCase();
	if (FORBIDDEN_PII_KEYS.has(normalized)) {
		return true;
	}
	const compact = normalized.replace(/[-\s]/g, '_');
	return FORBIDDEN_PII_KEYS.has(compact);
}

function containsPiiValue(value: string): boolean {
	return EMAIL_PATTERN.test(value) || PHONE_PATTERN.test(value);
}

export function assertNoPiiInAttributionMetrics(
	variantMetrics: CreativeVariantMetric[],
): void {
	for (const metric of variantMetrics) {
		if (containsPiiValue(metric.variantKey)) {
			throw new DomainHttpError(
				400,
				'PII_IN_ATTRIBUTION_FORBIDDEN',
				`Potential PII detected in variantKey "${metric.variantKey}"`,
			);
		}
		if (metric.conversions > metric.impressions) {
			throw new DomainHttpError(
				400,
				'INVALID_METRIC_BOUNDS',
				`Conversions (${metric.conversions}) cannot exceed impressions (${metric.impressions}) for variant "${metric.variantKey}"`,
			);
		}
		if (metric.metadata) {
			for (const [key, value] of Object.entries(metric.metadata)) {
				if (isPiiKey(key)) {
					throw new DomainHttpError(
						400,
						'PII_IN_ATTRIBUTION_FORBIDDEN',
						`Forbidden PII metadata key "${key}" detected in variant "${metric.variantKey}"`,
					);
				}
				if (typeof value === 'string' && containsPiiValue(value)) {
					throw new DomainHttpError(
						400,
						'PII_IN_ATTRIBUTION_FORBIDDEN',
						`Potential PII value detected in metadata key "${key}" for variant "${metric.variantKey}"`,
					);
				}
			}
		}
	}
}

export function buildCartesianPropMatrix(
	compositionId: string,
	hooks: string[],
	ctas: string[],
): {
	matrixVariants: MatrixVariantCell[];
	totalMatrixVariants: number;
	matrixFingerprintSha256: string;
} {
	const matrixVariants: MatrixVariantCell[] = [];
	for (let hi = 0; hi < hooks.length; hi += 1) {
		for (let ci = 0; ci < ctas.length; ci += 1) {
			matrixVariants.push({
				variantKey: `h${hi + 1}_c${ci + 1}`,
				hook: hooks[hi],
				cta: ctas[ci],
			});
		}
	}
	const totalMatrixVariants = hooks.length * ctas.length;
	const matrixFingerprintSha256 = canonicalSha256({
		compositionId,
		hooks,
		ctas,
		matrixVariants,
	});
	return {
		matrixVariants,
		totalMatrixVariants,
		matrixFingerprintSha256,
	};
}

export function evaluateBayesianCreativeMatrix(
	tenantId: string,
	input: CreateAbCreativeMatrixInput,
	signingSecret: string,
): AbCreativeMatrixPayload {
	assertNoPiiInAttributionMetrics(input.variantMetrics);

	const {matrixVariants, totalMatrixVariants, matrixFingerprintSha256} =
		buildCartesianPropMatrix(input.compositionId, input.hooks, input.ctas);

	const preliminary = input.variantMetrics.map((metric) => {
		const alpha = metric.conversions + 1;
		const beta = metric.impressions - metric.conversions + 1;
		const total = alpha + beta;
		const posteriorMean = alpha / total;
		const posteriorVariance = (alpha * beta) / (total * total * (total + 1));
		const conversionRate =
			metric.impressions > 0 ? metric.conversions / metric.impressions : 0;
		const sampleSufficient = metric.impressions >= input.minSamplePerVariant;
		return {
			variantKey: metric.variantKey,
			impressions: metric.impressions,
			conversions: metric.conversions,
			conversionRate,
			posteriorAlpha: alpha,
			posteriorBeta: beta,
			posteriorMean,
			posteriorVariance,
			sampleSufficient,
		};
	});

	preliminary.sort((a, b) => {
		if (b.posteriorMean !== a.posteriorMean) {
			return b.posteriorMean - a.posteriorMean;
		}
		if (b.impressions !== a.impressions) {
			return b.impressions - a.impressions;
		}
		return a.variantKey.localeCompare(b.variantKey);
	});

	let winnerConfidence = 0;
	let runnerUpVariantKey: string | null = null;
	const evaluatedVariants: EvaluatedCreativeVariant[] = [];

	if (preliminary.length >= 2) {
		const top = preliminary[0];
		const runnerUp = preliminary[1];
		runnerUpVariantKey = runnerUp.variantKey;
		const topDiffStd = Math.sqrt(
			top.posteriorVariance + runnerUp.posteriorVariance,
		);
		winnerConfidence =
			topDiffStd > 0
				? normalCdf((top.posteriorMean - runnerUp.posteriorMean) / topDiffStd)
				: top.posteriorMean > runnerUp.posteriorMean
					? 1
					: 0.5;

		for (let i = 0; i < preliminary.length; i += 1) {
			const current = preliminary[i];
			let pBest: number;
			if (i === 0) {
				pBest = winnerConfidence;
			} else {
				const diffStd = Math.sqrt(
					current.posteriorVariance + top.posteriorVariance,
				);
				pBest =
					diffStd > 0
						? normalCdf((current.posteriorMean - top.posteriorMean) / diffStd)
						: current.posteriorMean < top.posteriorMean
							? 0
							: 0.5;
			}
			evaluatedVariants.push({
				variantKey: current.variantKey,
				impressions: current.impressions,
				conversions: current.conversions,
				conversionRate: roundTo(current.conversionRate, 6),
				posteriorAlpha: current.posteriorAlpha,
				posteriorBeta: current.posteriorBeta,
				posteriorMean: roundTo(current.posteriorMean, 6),
				posteriorVariance: roundTo(current.posteriorVariance, 8),
				pBest: roundTo(pBest, 6),
				sampleSufficient: current.sampleSufficient,
			});
		}
	} else if (preliminary.length === 1) {
		const only = preliminary[0];
		winnerConfidence = 0;
		evaluatedVariants.push({
			variantKey: only.variantKey,
			impressions: only.impressions,
			conversions: only.conversions,
			conversionRate: roundTo(only.conversionRate, 6),
			posteriorAlpha: only.posteriorAlpha,
			posteriorBeta: only.posteriorBeta,
			posteriorMean: roundTo(only.posteriorMean, 6),
			posteriorVariance: roundTo(only.posteriorVariance, 8),
			pBest: 1,
			sampleSufficient: only.sampleSufficient,
		});
	}

	const roundedWinnerConfidence = roundTo(winnerConfidence, 6);
	const allSamplesSufficient =
		evaluatedVariants.length >= 2 &&
		evaluatedVariants.every((variant) => variant.sampleSufficient);

	const bayesianGatePassed =
		allSamplesSufficient &&
		roundedWinnerConfidence >= input.confidenceThreshold;

	const decisionStatus: AbCreativeMatrixDecisionStatus = bayesianGatePassed
		? 'WINNER_DECLARED'
		: 'COLLECTING_SAMPLES';

	const winningVariantKey =
		bayesianGatePassed && evaluatedVariants.length > 0
			? evaluatedVariants[0].variantKey
			: null;

	const within48hSla = input.elapsedHours <= 48;

	const attributionCore = {
		tenantId,
		experimentName: input.experimentName,
		compositionId: input.compositionId,
		matrixFingerprintSha256,
		totalMatrixVariants,
		elapsedHours: input.elapsedHours,
		minSamplePerVariant: input.minSamplePerVariant,
		confidenceThreshold: input.confidenceThreshold,
		evaluatedVariants,
		winnerConfidence: roundedWinnerConfidence,
		bayesianGatePassed,
		decisionStatus,
		winningVariantKey,
		runnerUpVariantKey,
		within48hSla,
		piiCheckPassed: true,
	};

	const attributionDigestSha256 = canonicalSha256(attributionCore);
	const attributionSignatureHmac = hmacSha256Sign(
		attributionDigestSha256,
		signingSecret,
	);

	return {
		experimentName: input.experimentName,
		compositionId: input.compositionId,
		hooks: input.hooks,
		ctas: input.ctas,
		elapsedHours: input.elapsedHours,
		minSamplePerVariant: input.minSamplePerVariant,
		confidenceThreshold: input.confidenceThreshold,
		variantMetrics: input.variantMetrics,
		matrixVariants,
		totalMatrixVariants,
		matrixFingerprintSha256,
		evaluatedVariants,
		winnerConfidence: roundedWinnerConfidence,
		bayesianGatePassed,
		decisionStatus,
		winningVariantKey,
		runnerUpVariantKey,
		within48hSla,
		piiCheckPassed: true,
		attributionDigestSha256,
		attributionSignatureHmac,
	};
}
