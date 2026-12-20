import {createHash, createHmac} from 'node:crypto';
import {DomainHttpError} from '../../core/database/r09_batch1_store';
import {
	FrameMeteringPayloadSchema,
	type FrameMeteringCapState,
	type FrameMeteringCreateInput,
	type FrameMeteringPayload,
	type FrameMeteringResolution,
} from './enterprise_quota_per_frame_metering_schema';

export const RESOLUTION_MULTIPLIERS: Record<FrameMeteringResolution, number> = {
	'720p': 1,
	'1080p': 1.5,
	'4k': 3,
};

export const METER_LAG_RESERVE_RATIO = 0.1;

export function getResolutionMultiplier(
	resolution: FrameMeteringResolution,
): number {
	return RESOLUTION_MULTIPLIERS[resolution];
}

export function computeBillableCents(
	framesRequested: number,
	resolution: FrameMeteringResolution,
	ratePerThousandFramesCents: number,
): number {
	const multiplier = getResolutionMultiplier(resolution);
	const rawCents =
		(framesRequested / 1000) * multiplier * ratePerThousandFramesCents;
	return Math.ceil(rawCents);
}

export function sha256Hex(canonicalPayload: string): string {
	return createHash('sha256').update(canonicalPayload, 'utf8').digest('hex');
}

export function hmacSha256Hex(message: string, signingSecret: string): string {
	if (signingSecret.length < 32) {
		throw new DomainHttpError(
			500,
			'INVALID_SIGNING_SECRET',
			'Signing secret must be at least 32 characters',
		);
	}
	return createHmac('sha256', signingSecret)
		.update(message, 'utf8')
		.digest('hex');
}

export function evaluateFrameMetering(
	tenantId: string,
	input: FrameMeteringCreateInput,
	signingSecret: string,
): FrameMeteringPayload {
	const resolutionMultiplier = getResolutionMultiplier(input.resolution);
	const projectedTotalFrames = input.framesAlreadyUsed + input.framesRequested;
	const hardCapLimit = input.monthlyFrameQuota * (input.hardCapPct / 100);
	const utilizationPct = Number(
		((projectedTotalFrames / input.monthlyFrameQuota) * 100).toFixed(4),
	);

	if (projectedTotalFrames > hardCapLimit) {
		throw new DomainHttpError(
			429,
			'HARD_QUOTA_EXCEEDED',
			`Hard quota circuit break triggered: projected ${projectedTotalFrames} frames exceeds limit ${Math.floor(hardCapLimit)} (${input.hardCapPct}% of ${input.monthlyFrameQuota})`,
			{
				tenantId,
				planTier: input.planTier,
				resolution: input.resolution,
				framesAlreadyUsed: input.framesAlreadyUsed,
				framesRequested: input.framesRequested,
				projectedTotalFrames,
				monthlyFrameQuota: input.monthlyFrameQuota,
				hardCapPct: input.hardCapPct,
				hardCapLimit,
				utilizationPct,
				capState: 'hard_cap_circuit_break',
				unbilledOveragePct: 0,
			},
		);
	}

	let capState: FrameMeteringCapState = 'ok';
	let conservativeReserveFrames = 0;

	if (input.simulateMeterLag && utilizationPct >= input.softCapPct) {
		capState = 'soft_cap_warning';
		conservativeReserveFrames = Math.ceil(
			input.framesRequested * METER_LAG_RESERVE_RATIO,
		);
	} else if (utilizationPct >= input.softCapPct) {
		capState = 'soft_cap_warning';
	}

	const billableCents = computeBillableCents(
		input.framesRequested,
		input.resolution,
		input.ratePerThousandFramesCents,
	);

	const canonicalEventMaterial = JSON.stringify({
		tenantId,
		name: input.name,
		planTier: input.planTier,
		resolution: input.resolution,
		resolutionMultiplier,
		framesRequested: input.framesRequested,
		framesAlreadyUsed: input.framesAlreadyUsed,
		monthlyFrameQuota: input.monthlyFrameQuota,
		projectedTotalFrames,
		conservativeReserveFrames,
		softCapPct: input.softCapPct,
		hardCapPct: input.hardCapPct,
		simulateMeterLag: input.simulateMeterLag,
		ratePerThousandFramesCents: input.ratePerThousandFramesCents,
		utilizationPct,
		billableCents,
		capState,
		unbilledOveragePct: 0,
	});

	const meterEventHash = sha256Hex(canonicalEventMaterial);
	const signatureHex = hmacSha256Hex(
		`${tenantId}:${meterEventHash}:${billableCents}`,
		signingSecret,
	);

	const reserveNote =
		conservativeReserveFrames > 0
			? ` conservativeReserveFrames=${conservativeReserveFrames}`
			: '';
	const auditSummary = `tenant=${tenantId} tier=${input.planTier} res=${input.resolution}(x${resolutionMultiplier}) projected=${projectedTotalFrames}/${input.monthlyFrameQuota} (${utilizationPct}%) state=${capState} billableCents=${billableCents} unbilledOveragePct=0${reserveNote}`;

	return FrameMeteringPayloadSchema.parse({
		name: input.name,
		planTier: input.planTier,
		resolution: input.resolution,
		resolutionMultiplier,
		framesRequested: input.framesRequested,
		monthlyFrameQuota: input.monthlyFrameQuota,
		framesAlreadyUsed: input.framesAlreadyUsed,
		softCapPct: input.softCapPct,
		hardCapPct: input.hardCapPct,
		simulateMeterLag: input.simulateMeterLag,
		ratePerThousandFramesCents: input.ratePerThousandFramesCents,
		projectedTotalFrames,
		conservativeReserveFrames,
		utilizationPct,
		billableCents,
		capState,
		unbilledOveragePct: 0,
		meterEventHash,
		signatureHex,
		auditSummary,
	});
}
