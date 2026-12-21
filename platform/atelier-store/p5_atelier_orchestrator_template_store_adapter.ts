import {
	canonicalSha256,
	DomainHttpError,
} from '../../core/database/r09_batch1_store';
import type {AtelierStoreCreateInput} from './p5_atelier_orchestrator_template_store_schema';

const MIN_F45_SSIM_THRESHOLD = 0.995;

export function validateAtelierTemplateListing(
	input: AtelierStoreCreateInput,
): {
	f45SsimGatePassed: boolean;
	creatorPayoutCents: number;
	platformFeeCents: number;
	ecosystemScaleSlaMet: boolean;
	storeManifestSha256: string;
	auditSummary: string;
} {
	if (!input.r22PayoutVerified) {
		throw new DomainHttpError(
			403,
			'PAYOUT_IDENTITY_UNVERIFIED',
			'R22 org and creator payout verification is required before publishing',
		);
	}
	if (input.ssimQualityScore < MIN_F45_SSIM_THRESHOLD) {
		throw new DomainHttpError(
			400,
			'F45_SSIM_GATE_FAILED',
			`Template SSIM score ${input.ssimQualityScore} below minimum ${MIN_F45_SSIM_THRESHOLD}`,
		);
	}
	const creatorPayoutCents = Math.round(
		input.priceUsdCents * (input.creatorRevSharePct / 100),
	);
	const platformFeeCents = input.priceUsdCents - creatorPayoutCents;
	const ecosystemScaleSlaMet = input.verifiedTemplateCount >= 500;
	const storeManifestSha256 = canonicalSha256({
		templateSlug: input.templateSlug,
		creatorOrgId: input.creatorOrgId,
		connectedRepos: input.connectedRepos,
		priceUsdCents: input.priceUsdCents,
		creatorPayoutCents,
		ssimQualityScore: input.ssimQualityScore,
	});
	return {
		f45SsimGatePassed: true,
		creatorPayoutCents,
		platformFeeCents,
		ecosystemScaleSlaMet,
		storeManifestSha256,
		auditSummary: `Published ${input.templateSlug} (SSIM ${input.ssimQualityScore}, creator payout ${creatorPayoutCents}c/${input.priceUsdCents}c)`,
	};
}
