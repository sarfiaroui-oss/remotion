import {test, expect} from 'bun:test';
import {harness} from '../../../core/platform/domain-harness';
import {sample} from '../webgpu_wgsl_shader_compositor_schema';
test('signed shader state, frame edits, stale deltas and tenant boundary', async () => {
	const h = harness('R09-F41');
	try {
		const uri = await h.exercise(sample);
		const edit = {opId: 'seek', frame: 1, lamportClock: 5};
		expect((await h.send('PATCH', uri, edit, h.outsider, 1)).status).toBe(404);
		const changed = await h.send('PATCH', uri, edit, h.admin, 1);
		expect(await changed.json()).toMatchObject({
			version: 2,
			payload: {
				clock: {clientId: 'sam', frame: 1},
				width: 3840,
				height: 2160,
				offsets: [10, 11, 13, 14],
			},
		});
		expect((await h.send('PATCH', uri, edit, h.admin, 2)).status).toBe(409);
		expect((await h.send('PATCH', uri, {advance: 1}, h.admin, 2)).status).toBe(
			200,
		);
		await h.archive(uri);
	} finally {
		await h.close();
	}
});
test('motion clamps and pass joins are generated from signed validated data only', async () => {
	const h = harness('R09-F41');
	try {
		const r = await h.send('POST', h.alias, {
			...sample,
			passGraph: [
				{id: 'a', dependsOn: []},
				{id: 'b', dependsOn: [], effect: 'copy'},
				{id: 'c', dependsOn: ['a', 'b']},
			],
			velocityPx: 100,
			shutterAngleDeg: 300,
		});
		const {payload} = (await r.json()) as {
			payload: {effectiveAngle: number; source: string};
		};
		expect(payload.effectiveAngle).toBe(90);
		expect(payload.source).toContain('v0 + v1');
	} finally {
		await h.close();
	}
});
