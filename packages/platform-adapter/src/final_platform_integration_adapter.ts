import {
	canonicalSha256,
	DomainHttpError,
	hmacSha256Sign,
	stableSerialize,
	validateAcyclicDag,
} from '../../../core/database/r09_batch1_store';
import type {
	CreatePlatformIntegrationInput,
	PlatformIntegrationPayload,
} from './final_platform_integration_schema';

export function buildPlatformIntegrationBinding(
	tenantId: string,
	input: CreatePlatformIntegrationInput,
	signingSecret: string,
): {
	status: 'BOUND' | 'STANDALONE_FALLBACK';
	payload: PlatformIntegrationPayload;
} {
	if (!input.standaloneCapable) {
		throw new DomainHttpError(
			400,
			'STANDALONE_INDEPENDENCE_REQUIRED',
			'Remotion v4 platform bindings must preserve 100% standalone L1 independence',
		);
	}

	const topologicalOrder = validateAcyclicDag(input.workflowDag, 32);
	const hopSlaMet = input.hopOverheadMs < 25;
	const fallbackSlaMet = input.fallbackLatencyMs < 500;
	const status: 'BOUND' | 'STANDALONE_FALLBACK' = input.simulatePeerOutage
		? 'STANDALONE_FALLBACK'
		: 'BOUND';
	const fallbackReason = input.simulatePeerOutage
		? 'OWNxx_PROVIDER_UNAVAILABLE'
		: null;

	const zedTokenDigest = canonicalSha256({
		tenantId,
		platformId: input.platformId,
		zedToken: input.zedToken,
	});

	const canonicalBinding = {
		tenantId,
		platformId: input.platformId,
		sdkContractVersion: input.sdkContractVersion,
		participatingRepos: input.participatingRepos,
		topologicalOrder,
		zedTokenDigest,
		status,
	};
	const bindingSignature = hmacSha256Sign(
		stableSerialize(canonicalBinding),
		signingSecret,
	);

	return {
		status,
		payload: {
			platformId: input.platformId,
			sdkContractVersion: input.sdkContractVersion,
			participatingRepos: input.participatingRepos,
			topologicalOrder,
			workflowDag: input.workflowDag,
			zedTokenDigest,
			hopOverheadMs: input.hopOverheadMs,
			fallbackLatencyMs: input.fallbackLatencyMs,
			hopSlaMet,
			fallbackSlaMet,
			standaloneCapable: true,
			fallbackReason,
			bindingSignature,
		},
	};
}
