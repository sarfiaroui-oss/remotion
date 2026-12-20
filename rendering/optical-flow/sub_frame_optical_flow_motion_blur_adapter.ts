import {
	canonicalSha256,
	DomainHttpError,
} from '../../core/database/r09_batch1_store';
import type {OpticalFlowCreateInput} from './sub_frame_optical_flow_motion_blur_schema';

export type OpticalFlowPlanResult = {
	effectiveShutterAngleDeg: number;
	artifactMitigationApplied: boolean;
	renderBackend: 'wgsl_optical_flow' | 'cpu_box_blur_fallback';
	gpuCostSlaMet: boolean;
	shaderPlanHash: string;
	wgslKernelEntry: string;
	auditSummary: string;
};

export function planOpticalFlowMotionBlur(
	input: OpticalFlowCreateInput,
): OpticalFlowPlanResult {
	if (input.shutterAngleDeg > 360 || input.shutterAngleDeg < 0) {
		throw new DomainHttpError(
			400,
			'INVALID_SHUTTER_ANGLE',
			'Shutter angle must be between 0 and 360 degrees',
		);
	}

	const artifactMitigationApplied =
		input.edgeArtifactDetected && input.shutterAngleDeg > 90;
	const effectiveShutterAngleDeg = artifactMitigationApplied
		? Math.min(90, Math.round(input.shutterAngleDeg * 0.5))
		: input.shutterAngleDeg;

	const renderBackend: 'wgsl_optical_flow' | 'cpu_box_blur_fallback' =
		input.gpuAvailable ? 'wgsl_optical_flow' : 'cpu_box_blur_fallback';
	const gpuCostSlaMet = input.gpuCostPerFrameMs < 4;
	const wgslKernelEntry =
		renderBackend === 'wgsl_optical_flow'
			? `cs_optical_flow_${input.velocityBufferFormat}_s${input.subFrameSamples}`
			: 'cpu_temporal_box_fallback';

	const shaderPlanHash = canonicalSha256({
		compositionId: input.compositionId,
		fps: input.fps,
		subFrameSamples: input.subFrameSamples,
		effectiveShutterAngleDeg,
		velocityBufferFormat: input.velocityBufferFormat,
		renderBackend,
		wgslKernelEntry,
	});

	const auditSummary = `${renderBackend} @ ${effectiveShutterAngleDeg}deg (${input.subFrameSamples} samples, ${input.gpuCostPerFrameMs.toFixed(2)}ms/frame${artifactMitigationApplied ? ', artifact-clamped' : ''})`;

	return {
		effectiveShutterAngleDeg,
		artifactMitigationApplied,
		renderBackend,
		gpuCostSlaMet,
		shaderPlanHash,
		wgslKernelEntry,
		auditSummary,
	};
}
