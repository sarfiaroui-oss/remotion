import {renderMediaOnWeb} from '@remotion/web-renderer';
import type {ComponentType} from 'react';
import {
	MotionFilm,
	motionId,
	motionOutput,
	type MotionProps,
} from '../src/motion/film';
import type {Production} from '../src/production';

export async function renderClip(
	range: [number, number] | null,
	id: string,
	component: ComponentType<MotionProps>,
	videoBitrate: number,
) {
	const response = await fetch('/production.json');
	if (!response.ok) throw new Error('Motion production data is unavailable.');
	const production = ((await response.json()) as Record<string, Production>)[
		id
	];
	if (!production) throw new Error(`Missing production data for ${id}.`);
	const props: MotionProps = {production, includeAudio: false};
	const started = performance.now();
	let nextReport = 0;
	const {getBlob} = await renderMediaOnWeb({
		composition: {
			component,
			id,
			...motionOutput,
			durationInFrames: production.frames,
			defaultProps: props,
		},
		inputProps: props,
		container: 'mp4',
		videoCodec: 'h264',
		videoBitrate,
		keyframeIntervalInSeconds: 2,
		muted: true,
		frameRange: range,
		hardwareAcceleration: 'prefer-software',
		pageResponsiveness: 'disabled',
		onProgress: ({encodedFrames}) => {
			if (encodedFrames >= nextReport) {
				console.log(`Encoded ${encodedFrames} frames`);
				nextReport = encodedFrames + 180;
			}
		},
	});
	const blob = await getBlob();
	const sent = await fetch('/output', {method: 'POST', body: blob});
	if (!sent.ok) throw new Error('Could not save rendered frames.');
	return {seconds: (performance.now() - started) / 1000, bytes: blob.size};
}

export const renderMotion = (range: [number, number] | null) =>
	renderClip(range, motionId, MotionFilm, 9_500_000);
