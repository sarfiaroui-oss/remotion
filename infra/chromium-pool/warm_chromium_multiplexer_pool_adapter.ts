import {
	canonicalSha256,
	DomainHttpError,
	hmacSha256Sign,
} from '../../core/database/r09_batch1_store';
import type {
	ChromiumPoolPayload,
	CreateChromiumPoolInput,
} from './warm_chromium_multiplexer_pool_schema';

const CHROMIUM_BASE_OVERHEAD_MB = 320;

export function buildChromiumPoolCore(
	tenantId: string,
	input: CreateChromiumPoolInput,
) {
	return {
		tenantId,
		poolName: input.poolName,
		region: input.region,
		warmTabsPerContainer: input.warmTabsPerContainer,
		containerCount: input.containerCount,
		ramLimitMbPerContainer: input.ramLimitMbPerContainer,
		estimatedTabRamMb: input.estimatedTabRamMb,
		maxJobsBeforeRecycle: input.maxJobsBeforeRecycle,
		strictOriginCookieWipe: input.strictOriginCookieWipe,
		observedWarmStartMs: input.observedWarmStartMs,
		coldBootBaselineMs: input.coldBootBaselineMs,
		jobsExecutedSinceRecycle: input.jobsExecutedSinceRecycle,
	};
}

export function planChromiumMultiplexerPool(
	tenantId: string,
	input: CreateChromiumPoolInput,
	signingSecret: string,
): ChromiumPoolPayload {
	if (!input.strictOriginCookieWipe) {
		throw new DomainHttpError(
			403,
			'STRICT_ORIGIN_WIPE_REQUIRED',
			'Warm Chromium Multiplexer Pool requires strict origin, cookie, and storage wipe between tenant jobs',
		);
	}

	const projectedContainerRamMb =
		CHROMIUM_BASE_OVERHEAD_MB +
		input.warmTabsPerContainer * input.estimatedTabRamMb;
	if (projectedContainerRamMb > input.ramLimitMbPerContainer) {
		throw new DomainHttpError(
			400,
			'RAM_GUARD_EXCEEDED',
			`Projected container RAM (${projectedContainerRamMb}MB) exceeds RAM guard limit (${input.ramLimitMbPerContainer}MB)`,
		);
	}

	const effectiveRecycleCap = Math.min(input.maxJobsBeforeRecycle, 50);
	const autoRecycleTriggered =
		input.jobsExecutedSinceRecycle >= effectiveRecycleCap;
	const recycleReason = autoRecycleTriggered
		? `Auto-recycle triggered at ${input.jobsExecutedSinceRecycle}/${effectiveRecycleCap} jobs to prevent Chromium memory leaks`
		: null;

	const totalWarmTabs = input.warmTabsPerContainer * input.containerCount;
	const densityMultiplier = Number((input.warmTabsPerContainer / 1).toFixed(2));
	const densityTargetMet = densityMultiplier >= 4;
	const sub200msStartSlaMet = input.observedWarmStartMs < 200;
	const bootCostSavingsPct = Number(
		Math.max(
			0,
			((input.coldBootBaselineMs - input.observedWarmStartMs) /
				input.coldBootBaselineMs) *
				100,
		).toFixed(2),
	);

	const core = buildChromiumPoolCore(tenantId, input);
	const poolPlanDigestSha256 = canonicalSha256(core);
	const poolAttestationHmac = hmacSha256Sign(
		poolPlanDigestSha256,
		signingSecret,
	);

	return {
		...input,
		totalWarmTabs,
		projectedContainerRamMb,
		ramGuardSafe: projectedContainerRamMb <= input.ramLimitMbPerContainer,
		densityMultiplier,
		densityTargetMet,
		sub200msStartSlaMet,
		bootCostSavingsPct,
		autoRecycleTriggered,
		recycleReason,
		poolPlanDigestSha256,
		poolAttestationHmac,
	};
}
