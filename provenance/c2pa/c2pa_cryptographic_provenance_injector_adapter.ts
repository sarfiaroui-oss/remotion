import {
	assertSsrfSafeUrl,
	canonicalSha256,
	DomainHttpError,
	ed25519Sign,
	ed25519Verify,
	hmacSha256Sign,
	type Ed25519KeyPair,
} from '../../core/database/r09_batch1_store';
import type {
	C2paProvenancePayload,
	CreateC2paProvenanceInput,
} from './c2pa_cryptographic_provenance_injector_schema';

export function buildC2paManifestCore(
	tenantId: string,
	input: CreateC2paProvenanceInput,
) {
	return {
		tenantId,
		assetTitle: input.assetTitle,
		assetMediaUrl: input.assetMediaUrl,
		assetSha256Hex: input.assetSha256Hex.toLowerCase(),
		containerFormat: input.containerFormat,
		c2paSpecVersion: input.c2paSpecVersion,
		euAiActDisclosureRequired: input.euAiActDisclosureRequired,
		issuerOrganization: input.issuerOrganization,
		assertions: input.assertions,
	};
}

export function sealC2paProvenanceManifest(
	tenantId: string,
	input: CreateC2paProvenanceInput,
	keyPair: Ed25519KeyPair,
	watermarkSecret: string,
): C2paProvenancePayload {
	assertSsrfSafeUrl(input.assetMediaUrl);

	const hasAiDisclosure = input.assertions.some(
		(a) =>
			a.label === 'c2pa.ai_generated' ||
			a.label === 'c2pa.ai_assisted' ||
			a.label === 'eu.ai_act.transparency',
	);
	if (input.euAiActDisclosureRequired && !hasAiDisclosure) {
		throw new DomainHttpError(
			400,
			'EU_AI_ACT_DISCLOSURE_MISSING',
			'EU AI Act compliance requires at least one AI provenance or transparency assertion',
		);
	}

	const core = buildC2paManifestCore(tenantId, input);
	const manifestClaimDigestSha256 = canonicalSha256(core);
	const ed25519SignatureB64Url = ed25519Sign(
		manifestClaimDigestSha256,
		keyPair.privateKeyPem,
	);
	const c2paVerifyPass = ed25519Verify(
		manifestClaimDigestSha256,
		ed25519SignatureB64Url,
		keyPair.publicKeyPem,
	);

	const invisibleWatermarkSeedHex = input.enableInvisibleWatermarkBackup
		? hmacSha256Sign(
				`c2pa-watermark:${tenantId}:${input.assetSha256Hex.toLowerCase()}:${manifestClaimDigestSha256}`,
				watermarkSecret,
			)
		: null;

	return {
		assetTitle: input.assetTitle,
		assetMediaUrl: input.assetMediaUrl,
		assetSha256Hex: input.assetSha256Hex.toLowerCase(),
		containerFormat: input.containerFormat,
		c2paSpecVersion: input.c2paSpecVersion,
		euAiActDisclosureRequired: input.euAiActDisclosureRequired,
		euAiActCompliant: !input.euAiActDisclosureRequired || hasAiDisclosure,
		enableInvisibleWatermarkBackup: input.enableInvisibleWatermarkBackup,
		invisibleWatermarkSeedHex,
		issuerOrganization: input.issuerOrganization,
		assertions: input.assertions,
		manifestClaimDigestSha256,
		ed25519SignatureB64Url,
		ed25519PublicKeyPem: keyPair.publicKeyPem,
		c2paVerifyPass,
		socialStripRecoveryMode: input.enableInvisibleWatermarkBackup
			? 'INVISIBLE_WATERMARK_BACKUP'
			: 'NONE',
	};
}

export function verifyC2paProvenanceManifest(
	payload: C2paProvenancePayload,
): boolean {
	return ed25519Verify(
		payload.manifestClaimDigestSha256,
		payload.ed25519SignatureB64Url,
		payload.ed25519PublicKeyPem,
	);
}
