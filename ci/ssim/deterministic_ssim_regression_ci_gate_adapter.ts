import {
	assertSsrfSafeUrl,
	canonicalSha256,
	DomainHttpError,
	hmacSha256Sign,
	stableSerialize,
} from '../../core/database/r09_batch1_store';
import type {
	CreateSsimGateInput,
	SsimGatePayload,
} from './deterministic_ssim_regression_ci_gate_schema';

const PARITY_SSIM_THRESHOLD = 0.9999;
const PARITY_PSNR_THRESHOLD_DB = 45;

export function evaluateSsimRegressionGate(
	tenantId: string,
	input: CreateSsimGateInput,
	signingSecret: string,
): {status: 'PASSED' | 'REGRESSION_BLOCKED'; payload: SsimGatePayload} {
	if (input.piiDetected) {
		throw new DomainHttpError(
			400,
			'GOLDEN_FRAME_PII_FORBIDDEN',
			'Golden regression frames must not contain PII',
		);
	}

	assertSsrfSafeUrl(input.goldenArtifactUrl);

	const paritySlaMet =
		input.ssimScore >= PARITY_SSIM_THRESHOLD &&
		input.psnrDb >= PARITY_PSNR_THRESHOLD_DB;
	const status: 'PASSED' | 'REGRESSION_BLOCKED' = paritySlaMet
		? 'PASSED'
		: 'REGRESSION_BLOCKED';

	const canonicalGate = {
		tenantId,
		compositionId: input.compositionId,
		commitSha: input.commitSha,
		fontBundleSha256: input.fontBundleSha256,
		ssimScore: input.ssimScore,
		psnrDb: input.psnrDb,
		framesChecked: input.framesChecked,
		status,
	};
	const gateDigest = canonicalSha256(canonicalGate);
	const attestationSignature = hmacSha256Sign(
		stableSerialize(canonicalGate),
		signingSecret,
	);

	return {
		status,
		payload: {
			compositionId: input.compositionId,
			commitSha: input.commitSha,
			goldenArtifactUrl: input.goldenArtifactUrl,
			fontBundleSha256: input.fontBundleSha256,
			ssimScore: input.ssimScore,
			psnrDb: input.psnrDb,
			framesChecked: input.framesChecked,
			paritySlaMet,
			gateDigest,
			attestationSignature,
		},
	};
}
