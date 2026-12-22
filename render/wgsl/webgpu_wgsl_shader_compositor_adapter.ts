import {
	validateAcyclicDag,
	hmacSha256Sign,
	stableSerialize,
} from '../../core/database/r09_batch1_store';
import {fail, type Context} from '../../core/platform/domain';
import {
	CreateWgslCompositorSchema,
	shaders,
	type Pipeline,
} from './webgpu_wgsl_shader_compositor_schema';
export function newer(a: Pipeline['clock'], b: Pipeline['clock']) {
	return a.lamportClock !== b.lamportClock
		? a.lamportClock > b.lamportClock
		: a.clientId !== b.clientId
			? a.clientId > b.clientId
			: a.opId > b.opId;
}
export function graph(raw: unknown) {
	const config = CreateWgslCompositorSchema.parse(raw),
		g = config.passGraph;
	const order = validateAcyclicDag(g, 16).map(
		(id) => g.find((x) => x.id === id)!,
	);
	const used = new Set(order.flatMap((x) => x.dependsOn));
	if (
		order.filter((n) => !used.has(n.id)).length !== 1 ||
		order.some((n) => new Set(n.dependsOn).size !== n.dependsOn.length)
	)
		fail(400, 'AMBIGUOUS_OUTPUT');
	const height = {'540p': 540, '1080p': 1080, '1440p': 1440, '4K': 2160}[
			config.resolution
		],
		width = (height * 16) / 9;
	if (width * height * config.subFrameSamples * order.length > 150000000)
		fail(400, 'GPU_BUDGET');
	return {
		config,
		order,
		width,
		height,
		shaderIndex: shaders.indexOf(config.wgslSource),
	};
}
export function build(
	c: Context,
	raw: unknown,
	clock: Pipeline['clock'],
): Pipeline {
	const plan = graph(raw),
		{config, order, width, height} = plan;
	const {subFrameSamples: n, velocityPx: v, shutterAngleDeg: angle} = config;
	const effectiveAngle =
		Math.abs(v) * angle > 360 * 32 && angle > 90
			? Math.min(90, Math.round(angle / 2))
			: angle;
	const offsets = Array.from(
		{length: n},
		(_, i) =>
			Math.round(
				v * (clock.frame + (((i + 0.5) / n - 0.5) * effectiveAngle) / 360),
			) % width,
	);
	const passes = order.map((p, i) => {
		const values = p.dependsOn.map(
			(id) => 'v' + order.findIndex((q) => q.id === id),
		);
		const base = !values.length
			? 'pixel'
			: values.length === 1
				? values[0]
				: '((' + values.join(' + ') + ') / 2u)';
		const expr = {
			copy: base,
			invert: 'vec3u(255u) - ' + base,
			swap: '(' + base + ').bgr',
			shade: 'shade(' + base + ')',
		}[p.effect];
		return 'let v' + i + ' = ' + expr + ';';
	});
	const source = `@group(0) @binding(0) var<storage, read> src: array<u32>;
 @group(0) @binding(1) var<storage, read_write> dst: array<u32>;
 ${config.wgslSource}
 @compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) xy: vec3u) {
 if (xy.x >= ${width}u || xy.y >= ${height}u) {return;}
 let offsets=array<i32,${n}>(${offsets.join(',')});
 var total=vec3u(0u);
 for(var i=0u; i<${n}u;i++){
 let x=clamp(i32(xy.x)-offsets[i],0,${width - 1});
 let a=src[xy.y*${width}u+u32(x)];
 let pixel=vec3u(a & 255u,(a>>8u)&255u,(a>>16u)&255u);
 ${passes.join('\n')}
 total+=v${order.length - 1};
 }
 let rgb=total/${n}u;
 dst[xy.y*${width}u+xy.x]=rgb.r|(rgb.g<<8u)|(rgb.b<<16u)|0xff000000u;
 }`;
	const model = {...plan, source, offsets, clock, effectiveAngle};
	return {
		...model,
		signature: hmacSha256Sign(
			stableSerialize([c.tenant, c.id, model]),
			c.secret,
		),
	};
}
