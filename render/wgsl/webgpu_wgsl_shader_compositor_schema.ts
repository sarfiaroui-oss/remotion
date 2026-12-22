import {z} from 'zod';
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,48}$/);
export const ShaderPassNodeSchema = z.strictObject({
	id,
	dependsOn: z.array(id).max(2),
	effect: z.enum(['shade', 'invert', 'copy', 'swap']).default('shade'),
});
// Accept only fully specified, side-effect-free scalar/vector expressions.
// Resources, workgroup sizes, sampling bounds and entry points belong to the host.
export const expressions = ['p', 'p.bgr', 'vec3u(255u) - p', 'p / 2u'] as const;
export const shaders = expressions.map(
	(body) => 'fn shade(p: vec3u) -> vec3u { return ' + body + '; }',
);
export const CreateWgslCompositorSchema = z.strictObject({
	pipelineName: z.string().trim().min(2).max(100),
	wgslSource: z
		.string()
		.max(256)
		.refine((v) => shaders.includes(v)),
	passGraph: z.array(ShaderPassNodeSchema).min(1).max(16),
	resolution: z.enum(['540p', '1080p', '1440p', '4K']),
	targetFps: z.int().min(12).max(120).default(60),
	shutterAngleDeg: z.int().min(0).max(360).default(180),
	subFrameSamples: z.int().min(1).max(16).default(4),
	velocityPx: z.int().min(-100).max(100).default(12),
});
export const delta = z.strictObject({
	lamportClock: z.int().positive(),
	opId: id,
	frame: z.int().nonnegative().max(864000),
});
export const pipeline = z.strictObject({
	config: CreateWgslCompositorSchema,
	order: z.array(ShaderPassNodeSchema).min(1).max(16),
	shaderIndex: z.int().min(0).max(3),
	width: z.int().positive(),
	height: z.int().positive(),
	clock: delta.extend({clientId: z.string()}),
	offsets: z.array(z.int()).min(1).max(16),
	effectiveAngle: z.int(),
	source: z.string(),
	signature: z.hash('sha256'),
});
export type Pipeline = z.infer<typeof pipeline>;
export const sample = {
	pipelineName: 'Motion study',
	resolution: '4K',
	passGraph: [
		{id: 'source', dependsOn: []},
		{id: 'finish', dependsOn: ['source'], effect: 'swap'},
	],
	wgslSource: shaders[2],
	velocityPx: 12,
	subFrameSamples: 4,
	shutterAngleDeg: 180,
};
