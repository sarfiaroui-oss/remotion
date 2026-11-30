import {renderMediaOnWeb} from '@remotion/web-renderer';
import {
	MotionFilm,
	motionId,
	motionOutput,
	type MotionProps,
} from '../src/motion/film';
import type {Production} from '../src/production';

export async function renderMotion(range: [number, number] | null) {
	const response = await fetch('/production.json');
	if (!response.ok) throw new Error('Motion production data is unavailable.');
	const production = ((await response.json()) as Record<string, Production>)[
		motionId
	];
	const props: MotionProps = {production, includeAudio: false};
	const started = performance.now();
	let nextReport = 0;
	const {getBlob} = await renderMediaOnWeb({
		composition: {
			component: MotionFilm,
			id: motionId,
			...motionOutput,
			durationInFrames: production.frames,
			defaultProps: props,
		},
		inputProps: props,
		container: 'mp4',
		videoCodec: 'h264',
		videoBitrate: 9_500_000,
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
