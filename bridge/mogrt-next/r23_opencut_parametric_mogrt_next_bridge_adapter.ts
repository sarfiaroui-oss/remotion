import {
	canonicalSha256,
	ed25519Sign,
	ed25519Verify,
	generateEd25519KeyPair,
	type Ed25519KeyPair,
	stableSerialize,
	validateAcyclicDag,
} from '../../core/database/r09_batch1_store';
import type {
	CreateMogrtNextBridgeInput,
	MogrtNextBridgePayload,
	MogrtNextPackageManifest,
	MogrtNextPreRenderCacheMode,
} from './r23_opencut_parametric_mogrt_next_bridge_schema';

const MAX_MOGRT_PROPS = 64;

export function buildCanonicalMogrtNextManifest(params: {
	templateName: string;
	compositionId: string;
	r23ProjectId: string;
	targetFps: number;
	estimatedFrameRenderMs: number;
	frameBudgetMs: number;
	proxy60fpsSlaMet: boolean;
	preRenderCacheMode: MogrtNextPreRenderCacheMode;
	wasmRuntimeVersion: string;
	props: CreateMogrtNextBridgeInput['props'];
	topologicalPropOrder: string[];
}): MogrtNextPackageManifest {
	return {
		schemaVersion: 'r09-f59.v1',
		templateName: params.templateName,
		compositionId: params.compositionId,
		r23ProjectId: params.r23ProjectId,
		targetFps: params.targetFps,
		estimatedFrameRenderMs: params.estimatedFrameRenderMs,
		frameBudgetMs: params.frameBudgetMs,
		proxy60fpsSlaMet: params.proxy60fpsSlaMet,
		preRenderCacheMode: params.preRenderCacheMode,
		wasmRuntimeVersion: params.wasmRuntimeVersion,
		props: params.props.map((prop) => ({
			id: prop.id,
			label: prop.label,
			kind: prop.kind,
			defaultValue: prop.defaultValue,
			dependsOn: [...prop.dependsOn].sort(),
		})),
		topologicalPropOrder: [...params.topologicalPropOrder],
	};
}

export function buildMogrtNextBridgePayload(
	input: CreateMogrtNextBridgeInput,
	keyPair: Ed25519KeyPair = generateEd25519KeyPair(),
): MogrtNextBridgePayload {
	const topologicalPropOrder = validateAcyclicDag(
		input.props.map((prop) => ({
			id: prop.id,
			dependsOn: prop.dependsOn,
		})),
		MAX_MOGRT_PROPS,
	);

	const frameBudgetMs = 1000 / input.targetFps;
	const proxy60fpsSlaMet = input.estimatedFrameRenderMs <= frameBudgetMs;
	const preRenderCacheMode: MogrtNextPreRenderCacheMode =
		input.estimatedFrameRenderMs > frameBudgetMs
			? 'R23_AUTO_PRERENDER_CACHE'
			: 'LIVE_WASM_PROXY';

	const manifest = buildCanonicalMogrtNextManifest({
		templateName: input.templateName,
		compositionId: input.compositionId,
		r23ProjectId: input.r23ProjectId,
		targetFps: input.targetFps,
		estimatedFrameRenderMs: input.estimatedFrameRenderMs,
		frameBudgetMs,
		proxy60fpsSlaMet,
		preRenderCacheMode,
		wasmRuntimeVersion: input.wasmRuntimeVersion,
		props: input.props,
		topologicalPropOrder,
	});

	const serializedManifest = stableSerialize(manifest);
	const packageDigestSha256 = canonicalSha256(serializedManifest);
	const packageSignatureB64Url = ed25519Sign(
		serializedManifest,
		keyPair.privateKeyPem,
	);

	return {
		templateName: input.templateName,
		compositionId: input.compositionId,
		targetFps: input.targetFps,
		estimatedFrameRenderMs: input.estimatedFrameRenderMs,
		frameBudgetMs,
		proxy60fpsSlaMet,
		preRenderCacheMode,
		wasmRuntimeVersion: input.wasmRuntimeVersion,
		props: manifest.props,
		topologicalPropOrder,
		r23ProjectId: input.r23ProjectId,
		packageDigestSha256,
		packageSignatureB64Url,
		publicKeyPem: keyPair.publicKeyPem,
		signingKeyId: keyPair.keyId,
	};
}

export function verifyMogrtNextPackageSignature(
	payload: MogrtNextBridgePayload,
): boolean {
	const manifest = buildCanonicalMogrtNextManifest({
		templateName: payload.templateName,
		compositionId: payload.compositionId,
		r23ProjectId: payload.r23ProjectId,
		targetFps: payload.targetFps,
		estimatedFrameRenderMs: payload.estimatedFrameRenderMs,
		frameBudgetMs: payload.frameBudgetMs,
		proxy60fpsSlaMet: payload.proxy60fpsSlaMet,
		preRenderCacheMode: payload.preRenderCacheMode,
		wasmRuntimeVersion: payload.wasmRuntimeVersion,
		props: payload.props,
		topologicalPropOrder: payload.topologicalPropOrder,
	});

	const serializedManifest = stableSerialize(manifest);
	const expectedDigest = canonicalSha256(serializedManifest);
	if (expectedDigest !== payload.packageDigestSha256) {
		return false;
	}

	return ed25519Verify(
		serializedManifest,
		payload.packageSignatureB64Url,
		payload.publicKeyPem,
	);
}
