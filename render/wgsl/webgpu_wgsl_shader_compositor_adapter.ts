import {
	canonicalSha256,
	DomainHttpError,
	hmacSha256Sign,
	stableSerialize,
	validateAcyclicDag,
} from '../../core/database/r09_batch1_store';
import type {
	CreateWgslCompositorInput,
	WgslCompositorPayload,
} from './webgpu_wgsl_shader_compositor_schema';

const FORBIDDEN_WGSL_PATTERNS = [
	/\beval\s*\(/i,
	/\bfetch\s*\(/i,
	/\bunsafe_ptr\b/i,
	/\bwhile\s*\(\s*true\s*\)/i,
] as const;

export function assertSafeWgslSource(source: string): void {
	for (const pattern of FORBIDDEN_WGSL_PATTERNS) {
		if (pattern.test(source)) {
			throw new DomainHttpError(
				400,
				'UNSAFE_WGSL_SHADER',
				'WGSL shader failed local GPU sandbox safety validation',
			);
		}
	}
}

export function compileWgslCompositorPlan(
	tenantId: string,
	input: CreateWgslCompositorInput,
	signingSecret: string,
): {status: 'COMPILED' | 'DEGRADED'; payload: WgslCompositorPayload} {
	assertSafeWgslSource(input.wgslSource);
	const topologicalOrder = validateAcyclicDag(input.passGraph, 32);

	const wgslSha256 = canonicalSha256({
		tenantId,
		pipelineName: input.pipelineName,
		wgslSource: input.wgslSource,
	});
	const rendererBackend: 'WEBGPU_WGSL' | 'CPU_SKIA_FALLBACK' =
		input.simulateGpuDriverFault ? 'CPU_SKIA_FALLBACK' : 'WEBGPU_WGSL';
	const status: 'COMPILED' | 'DEGRADED' = input.simulateGpuDriverFault
		? 'DEGRADED'
		: 'COMPILED';
	const fps4kSlaMet =
		input.targetFps >= 60 &&
		input.frameRenderMs <= 16.67 &&
		rendererBackend === 'WEBGPU_WGSL';

	const pipelineSignature = hmacSha256Sign(
		stableSerialize({
			tenantId,
			pipelineName: input.pipelineName,
			wgslSha256,
			topologicalOrder,
			resolution: input.resolution,
			rendererBackend,
		}),
		signingSecret,
	);

	return {
		status,
		payload: {
			pipelineName: input.pipelineName,
			wgslSource: input.wgslSource,
			wgslSha256,
			passGraph: input.passGraph,
			topologicalOrder,
			resolution: input.resolution,
			targetFps: input.targetFps,
			frameRenderMs: input.frameRenderMs,
			fps4kSlaMet,
			rendererBackend,
			pipelineSignature,
		},
	};
}
