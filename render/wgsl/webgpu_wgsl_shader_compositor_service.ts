import {z} from 'zod';
import {R09Batch9EntityRepository} from '../../core/database/r09_batch9_store';
import {defineDomain, fail, operator} from '../../core/platform/domain';
import {preview} from './preview';
import {build, newer} from './webgpu_wgsl_shader_compositor_adapter';
import {
	delta,
	pipeline,
	sample,
	type Pipeline,
} from './webgpu_wgsl_shader_compositor_schema';
export default defineDomain<Pipeline>({
	event: 'com.atelier.r09.webgpu_wgsl_shader_compositor.v1',
	repo: (s) =>
		new R09Batch9EntityRepository<Pipeline>(
			s,
			'remotion_wgsl_shader_pipelines_f41',
		),
	schema: pipeline,
	create(c, data) {
		return {
			payload: build(c, data, {
				clientId: c.actor,
				opId: 'create',
				lamportClock: 1,
				frame: 0,
			}),
			status: 'VALIDATED',
			lane: null,
		};
	},
	edit(c, row, raw) {
		const d = z.strictObject({advance: z.literal(1)}).safeParse(raw);
		const clock = {
			...delta.parse(
				d.success
					? {
							lamportClock: row.payload.clock.lamportClock + 1,
							opId: crypto.randomUUID(),
							frame: row.payload.clock.frame + 1,
						}
					: raw,
			),
			clientId: c.actor,
		};
		if (!newer(clock, row.payload.clock)) fail(409, 'STALE_PREVIEW');
		return {
			payload: build(c, row.payload.config, clock),
			status: 'VALIDATED',
			lane: null,
		};
	},
	archive: operator,
	ui: {
		browser: 'render/wgsl/domain.e2e.ts',
		sample,
		description:
			'Compile a bounded shader. Load a frame, compare GPU and CPU pixels or export PNG. The server validates the plan. The browser reports the actual device result.',
		actions: {'Next frame': {advance: 1}},
		script: "previews['R09-F41']=" + preview.toString() + ';',
	},
});
