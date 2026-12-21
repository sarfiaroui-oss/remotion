import {createHash, createHmac} from 'node:crypto';
import {DomainHttpError} from '../../core/database/r09_batch1_store';
import type {SovereignApplianceCreateInput} from './air_gapped_sovereign_render_appliance_schema';

export type SovereignApplianceEvaluation = {
	airGapCompliant: boolean;
	offlineParitySlaMet: boolean;
	ociDigestSha256: string;
	signatureHex: string;
	auditSummary: string;
};

function computeOciDigestSha256(input: SovereignApplianceCreateInput): string {
	const canonicalManifest = JSON.stringify({
		name: input.name,
		ociBundleVersion: input.ociBundleVersion,
		targetArch: input.targetArch,
		includesLocalR38Model: input.includesLocalR38Model,
		updateChannel: input.updateChannel,
	});
	return createHash('sha256').update(canonicalManifest).digest('hex');
}

function signBundleDigest(
	ociDigestSha256: string,
	signingSecret: string,
): string {
	if (signingSecret.length < 32) {
		throw new DomainHttpError(
			500,
			'INVALID_SIGNING_SECRET',
			'Signing secret must be at least 32 characters',
		);
	}
	return createHmac('sha256', signingSecret)
		.update(ociDigestSha256)
		.digest('hex');
}

export function evaluateSovereignAppliance(
	input: SovereignApplianceCreateInput,
	signingSecret: string,
): SovereignApplianceEvaluation {
	if (input.outboundInternetEnabled) {
		throw new DomainHttpError(
			400,
			'AIRGAP_VIOLATION',
			'Outbound internet must be disabled for air-gapped sovereign render appliances',
		);
	}
	if (input.updateChannel === 'online_registry') {
		throw new DomainHttpError(
			400,
			'AIRGAP_VIOLATION',
			'Online registry update channel is forbidden in air-gapped mode',
		);
	}
	if (!input.ociSignatureValid) {
		throw new DomainHttpError(
			403,
			'UNSIGNED_OCI_BUNDLE',
			'OCI bundle signature validation failed; unsigned bundles cannot be deployed',
		);
	}

	const airGapCompliant =
		!input.outboundInternetEnabled &&
		input.updateChannel === 'signed_airgap_pack' &&
		input.ociSignatureValid;
	const offlineParitySlaMet = input.offlineParityPct === 100;
	const ociDigestSha256 = computeOciDigestSha256(input);
	const signatureHex = signBundleDigest(ociDigestSha256, signingSecret);

	const auditSummary = [
		`arch=${input.targetArch}`,
		`bundle=${input.ociBundleVersion}`,
		`channel=${input.updateChannel}`,
		`r38=${input.includesLocalR38Model ? 'embedded' : 'excluded'}`,
		`parity=${input.offlineParityPct}%`,
		`sla=${offlineParitySlaMet ? 'met' : 'degraded'}`,
		`digest=${ociDigestSha256.slice(0, 12)}`,
	].join(' ');

	return {
		airGapCompliant,
		offlineParitySlaMet,
		ociDigestSha256,
		signatureHex,
		auditSummary,
	};
}
