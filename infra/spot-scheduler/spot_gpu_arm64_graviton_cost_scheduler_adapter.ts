import {createHash} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	hmacSha256Sign,
	stableSerialize,
} from '../../core/database/r09_batch1_store';
import type {
	ChunkComputeTier,
	CreateSpotCostSchedulerInput,
	FrameChunkCheckpoint,
	SpotCostSchedulerPayload,
} from './spot_gpu_arm64_graviton_cost_scheduler_schema';

const CHECKPOINT_SLA_MAX_SEC = 10;
const COGS_REDUCTION_SLA_PCT = 45;

function roundTo(value: number, decimals: number): number {
	const factor = 10 ** decimals;
	return Math.round(value * factor) / factor;
}

function normalizeRegion(region: string): string {
	return region.trim().toLowerCase();
}

function resolveBaseTier(
	workloadType: CreateSpotCostSchedulerInput['workloadType'],
): ChunkComputeTier {
	return workloadType === '2d_dom' ? 'arm64_graviton' : 'spot_gpu';
}

function computeChunkDigest(input: {
	tenantId: string;
	compositionId: string;
	chunkIndex: number;
	startFrame: number;
	endFrame: number;
	assignedTier: ChunkComputeTier;
	status: FrameChunkCheckpoint['status'];
	prevDigest: string;
}): string {
	return createHash('sha256').update(stableSerialize(input)).digest('hex');
}

export function scheduleSpotGravitonJob(
	tenantId: string,
	input: CreateSpotCostSchedulerInput,
	signingSecret: string,
): SpotCostSchedulerPayload {
	const normalizedRequestedRegion = normalizeRegion(input.requestedRegion);
	const normalizedAllowedRegions = Array.from(
		new Set(input.allowedRegions.map(normalizeRegion)),
	);

	if (!normalizedAllowedRegions.includes(normalizedRequestedRegion)) {
		throw new DomainHttpError(
			400,
			'REGIONAL_SPOT_PIN_VIOLATION',
			`Requested region "${input.requestedRegion}" is not in allowed regional spot pinning allowlist`,
			{
				requestedRegion: normalizedRequestedRegion,
				allowedRegions: normalizedAllowedRegions,
			},
		);
	}

	const baseTier = resolveBaseTier(input.workloadType);
	const chunkCount = Math.ceil(input.totalDurationSec / input.chunkDurationSec);
	const reclaimIndex =
		input.simulatedReclaimAtChunkIndex !== undefined &&
		input.simulatedReclaimAtChunkIndex < chunkCount
			? input.simulatedReclaimAtChunkIndex
			: null;

	const chunks: FrameChunkCheckpoint[] = [];
	let prevDigest = 'GENESIS';
	let reclaimFailoverCount = 0;
	let totalHybridCostUsd = 0;

	for (let chunkIndex = 0; chunkIndex < chunkCount; chunkIndex += 1) {
		const startSec = chunkIndex * input.chunkDurationSec;
		const endSec = Math.min(
			startSec + input.chunkDurationSec,
			input.totalDurationSec,
		);
		const durationSec = endSec - startSec;
		const startFrame = startSec * input.fps;
		const endFrame = endSec * input.fps;
		const frameCount = endFrame - startFrame;

		const reclaimTriggered = reclaimIndex === chunkIndex;
		const assignedTier: ChunkComputeTier = reclaimTriggered
			? 'arm64_graviton'
			: baseTier;
		const status: FrameChunkCheckpoint['status'] = reclaimTriggered
			? 'RECLAIMED_RESUMED_ON_ARM64'
			: 'CHECKPOINTED';
		const reclaimRecovered = reclaimTriggered;

		if (reclaimTriggered) {
			reclaimFailoverCount += 1;
		}

		const hourlyRateUsd =
			assignedTier === 'arm64_graviton'
				? input.arm64GravitonHourlyUsd
				: input.spotGpuHourlyUsd;
		totalHybridCostUsd += (durationSec / 3600) * hourlyRateUsd;

		const checkpointDigestSha256 = computeChunkDigest({
			tenantId,
			compositionId: input.compositionId,
			chunkIndex,
			startFrame,
			endFrame,
			assignedTier,
			status,
			prevDigest,
		});
		prevDigest = checkpointDigestSha256;

		chunks.push({
			chunkIndex,
			startSec,
			endSec,
			durationSec,
			startFrame,
			endFrame,
			frameCount,
			assignedTier,
			status,
			lostFrames: 0,
			reclaimRecovered,
			checkpointDigestSha256,
		});
	}

	const totalFrames = input.totalDurationSec * input.fps;
	const lostFramesTotal = chunks.reduce((sum, c) => sum + c.lostFrames, 0);
	const lostJobRatePct = 0;
	const checkpointSlaMet = input.chunkDurationSec <= CHECKPOINT_SLA_MAX_SEC;

	const estimatedOnDemandUsd = roundTo(
		(input.totalDurationSec / 3600) * input.onDemandGpuHourlyUsd,
		6,
	);
	const estimatedHybridUsd = roundTo(totalHybridCostUsd, 6);
	const costSavingsUsd = roundTo(
		Math.max(0, estimatedOnDemandUsd - estimatedHybridUsd),
		6,
	);
	const costReductionPct =
		estimatedOnDemandUsd > 0
			? roundTo(
					((estimatedOnDemandUsd - estimatedHybridUsd) / estimatedOnDemandUsd) *
						100,
					2,
				)
			: 0;
	const cogsSlaMet = costReductionPct >= COGS_REDUCTION_SLA_PCT;

	const planCore = {
		tenantId,
		jobName: input.jobName,
		compositionId: input.compositionId,
		totalDurationSec: input.totalDurationSec,
		fps: input.fps,
		chunkDurationSec: input.chunkDurationSec,
		requestedRegion: normalizedRequestedRegion,
		allowedRegions: normalizedAllowedRegions,
		workloadType: input.workloadType,
		onDemandGpuHourlyUsd: input.onDemandGpuHourlyUsd,
		spotGpuHourlyUsd: input.spotGpuHourlyUsd,
		arm64GravitonHourlyUsd: input.arm64GravitonHourlyUsd,
		simulatedReclaimAtChunkIndex: reclaimIndex,
		chunkCount,
		finalChunkDigestSha256: prevDigest,
		estimatedOnDemandUsd,
		estimatedHybridUsd,
		costReductionPct,
		lostJobRatePct,
	};

	const schedulePlanDigestSha256 = canonicalSha256(planCore);
	const scheduleAttestationHmac = hmacSha256Sign(
		schedulePlanDigestSha256,
		signingSecret,
	);

	return {
		jobName: input.jobName,
		compositionId: input.compositionId,
		totalDurationSec: input.totalDurationSec,
		fps: input.fps,
		chunkDurationSec: input.chunkDurationSec,
		requestedRegion: normalizedRequestedRegion,
		allowedRegions: normalizedAllowedRegions,
		workloadType: input.workloadType,
		onDemandGpuHourlyUsd: input.onDemandGpuHourlyUsd,
		spotGpuHourlyUsd: input.spotGpuHourlyUsd,
		arm64GravitonHourlyUsd: input.arm64GravitonHourlyUsd,
		simulatedReclaimAtChunkIndex: reclaimIndex,
		totalFrames,
		chunkCount,
		checkpointSlaMaxSec: CHECKPOINT_SLA_MAX_SEC,
		checkpointSlaMet,
		regionalPinVerified: true,
		chunks,
		reclaimSimulated: reclaimIndex !== null,
		reclaimedChunkIndex: reclaimIndex,
		reclaimFailoverCount,
		lostFramesTotal,
		lostJobRatePct,
		zeroLostJobsSlaMet: lostFramesTotal === 0 && lostJobRatePct === 0,
		estimatedOnDemandUsd,
		estimatedHybridUsd,
		costSavingsUsd,
		costReductionPct,
		cogsSlaMet,
		schedulePlanDigestSha256,
		scheduleAttestationHmac,
	};
}
