import {z} from 'zod';
import {validateAcyclicDag} from '../database/r09_batch1_store';
import {fail} from '../platform/domain';
const name = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
export const RenderDagStageSchema = z.strictObject({
	id: name,
	kind: z.enum(['bundle', 'chunk_render', 'audio_mix', 'stitch', 'publish']),
	dependsOn: z.array(name).max(32),
	frameStart: z.int().nonnegative(),
	frameEnd: z.int().nonnegative(),
});
export const pins = {
	US: ['us-east-1', 'us-west-2'],
	EU: ['eu-central-1', 'eu-west-1'],
	IN: ['ap-south-1'],
};
export const CreateRenderFarmJobInputSchema = z.strictObject({
	compositionId: name,
	provider: z.enum(['aws_lambda', 'gcp_cloudrun', 'hybrid']),
	geoPin: z.enum(['US', 'EU', 'IN']),
	region: z.string().max(32),
	codec: z.enum(['h264', 'h265', 'vp9', 'prores']),
	totalFrames: z.int().min(1).max(100000),
	framesPerChunk: z.int().min(1).max(5000),
	memoryMb: z.int().min(512).max(10240).default(2048),
	workload: z.enum(['2d_dom', 'gpu']).default('gpu'),
	stages: z.array(RenderDagStageSchema).min(1).max(256),
});
const chunk = RenderDagStageSchema.omit({dependsOn: true}).extend({
	index: z.int().nonnegative(),
});
export const Farm = z.strictObject({
	job: CreateRenderFarmJobInputSchema,
	chunks: z.array(chunk).min(1).max(512),
	completed: z.array(z.hash('sha256')).max(512),
	chain: z.hash('sha256'),
	tier: z.enum(['arm64_graviton', 'spot_gpu']),
	microUsd: z.int().nonnegative(),
	failovers: z.int().nonnegative(),
	failure: z.string().nullable(),
});
export type State = z.infer<typeof Farm>;
export function plan(raw: unknown) {
	const job = CreateRenderFarmJobInputSchema.parse(raw);
	if (!pins[job.geoPin].includes(job.region)) fail(400, 'GEO_PIN_VIOLATION');
	const chunks: State['chunks'] = [];
	for (const id of validateAcyclicDag(job.stages)) {
		const s = job.stages.find((v) => v.id === id)!;
		if (
			s.frameStart > s.frameEnd ||
			s.frameEnd >= job.totalFrames ||
			new Set(s.dependsOn).size !== s.dependsOn.length
		)
			fail(400, 'INVALID_RANGE_OR_EDGES');
		const size =
			s.kind === 'chunk_render' ? job.framesPerChunk : job.totalFrames;
		for (let start = s.frameStart; start <= s.frameEnd; start += size) {
			if (chunks.length >= 512) fail(400, 'CHUNK_LIMIT');
			chunks.push({
				id,
				kind: s.kind,
				index: chunks.length,
				frameStart: start,
				frameEnd: Math.min(start + size - 1, s.frameEnd),
			});
		}
	}
	const ranges = chunks
		.filter((x) => x.kind === 'chunk_render')
		.sort((a, b) => a.frameStart - b.frameStart);
	if (
		!ranges.length ||
		ranges.some(
			(x, i) => x.frameStart !== (i ? ranges[i - 1].frameEnd + 1 : 0),
		) ||
		ranges.at(-1)!.frameEnd !== job.totalFrames - 1
	)
		fail(400, 'FRAME_COVERAGE');
	return {job, chunks};
}
export const sample = {
	compositionId: 'Intro',
	provider: 'hybrid',
	geoPin: 'US',
	region: 'us-east-1',
	codec: 'h264',
	totalFrames: 30,
	framesPerChunk: 16,
	stages: [
		{
			id: 'main',
			dependsOn: [],
			kind: 'chunk_render',
			frameStart: 0,
			frameEnd: 29,
		},
	],
};
