import {gridlines, lightLeak} from '@remotion/effects';
import {
	linearTiming,
	springTiming,
	TransitionSeries,
} from '@remotion/transitions';
import {clockWipe} from '@remotion/transitions/clock-wipe';
import {fade} from '@remotion/transitions/fade';
import {iris} from '@remotion/transitions/iris';
import {pushCut} from '@remotion/transitions/push-cut';
import {slide} from '@remotion/transitions/slide';
import {wipe} from '@remotion/transitions/wipe';
import {useLayoutEffect, useMemo, useRef} from 'react';
import {
	AbsoluteFill,
	Easing,
	Html5Audio,
	Sequence,
	Solid,
	staticFile,
	useCurrentFrame,
	useRemotionEnvironment,
	useVideoConfig,
} from 'remotion';
import type {MotionProps} from '../motion/film';
import {motionStory} from '../motion/story';
import type {Production, SceneTiming} from '../production';
import {paintArchitecture} from './architecture';
import {paintOrnament} from './ornament';
import {paintSchematics} from './schematics';
import {DirectorGraphics} from './titles';

export const directorId = 'taj-mahal-director-cut';
export const directorTitle = 'Taj Mahal — Stone, Light & Time';
export const directorData =
	'generated/motion-director/director-production.json';
export const directorAudio = 'generated/motion-director/director-mix.wav';
const cuts = [18, 28, 20, 27, 18, 25, 25, 20, 24, 26, 32];
const optical = [1, 2, 5, 7, 10, 11];

function Shot({
	index,
	timing,
	signal,
}: {
	index: number;
	timing: SceneTiming;
	signal: Production['signal'];
}) {
	const frame = useCurrentFrame();
	const {width, height} = useVideoConfig();
	const canvas = useRef<HTMLCanvasElement>(null);
	useLayoutEffect(() => {
		const ctx = canvas.current?.getContext('2d', {alpha: index === 4});
		if (!ctx) throw new Error('Canvas is unavailable for this shot.');
		ctx.setTransform(width / 1600, 0, 0, height / 900, 0, 0);
		ctx.clearRect(0, 0, 1600, 900);
		if (index >= 2 && index <= 4) {
			paintSchematics(ctx, frame, timing.frames, index);
		} else if (index === 6 || index === 8 || index === 9) {
			paintOrnament(
				ctx,
				frame,
				timing.frames,
				index,
				timing.startFrame + frame,
				signal,
			);
		} else {
			paintArchitecture(ctx, frame, timing.frames, index);
		}
	}, [frame, height, index, signal, timing, width]);
	return (
		<AbsoluteFill>
			{index === 4 && (
				<Solid
					width={width}
					height={height}
					color="#0b2436"
					pixelDensity={0.42}
					effects={[
						gridlines({
							gridSize: 61,
							lineWidth: 1.08,
							lineColor: '#34556f',
							offsetX: (frame * 0.95) % 61,
							offsetY: (frame * 0.39) % 61,
							rotation: 3 * Math.sin(frame / 84),
							backgroundColor: '#071825',
						}),
					]}
				/>
			)}
			<canvas
				ref={canvas}
				width={width}
				height={height}
				style={{position: 'absolute', width: '100%', height: '100%', inset: 0}}
			/>
		</AbsoluteFill>
	);
}

function Prism({chapter}: {chapter: number}) {
	const frame = useCurrentFrame();
	const {durationInFrames, width, height} = useVideoConfig();
	const t = frame / Math.max(1, durationInFrames - 1);
	const opacity = Math.sin(t * Math.PI) ** 2 * 0.56;
	return (
		<AbsoluteFill style={{opacity, mixBlendMode: 'screen'}}>
			<Solid
				width={width}
				height={height}
				color="transparent"
				pixelDensity={0.35}
				effects={[
					lightLeak({
						progress: t,
						seed: 118 + chapter * 7,
						hueShift: chapter === 2 ? 167 : chapter === 10 ? 35 : 7,
					}),
				]}
			/>
		</AbsoluteFill>
	);
}

function cut(index: number, width: number, height: number) {
	const durationInFrames = cuts[index];
	const curve = linearTiming({
		durationInFrames,
		easing: Easing.inOut(Easing.cubic),
	});
	const sprung = springTiming({
		durationInFrames,
		config: {stiffness: 132, damping: 24},
	});
	const key = `cut-${index}`;
	switch (index) {
		case 0:
		case 4:
		case 7:
			return (
				<TransitionSeries.Transition
					key={key}
					timing={curve}
					presentation={pushCut({
						cutProgress: 0.46,
						outgoingScale: 1.15,
						incomingStartScale: 1.095,
						incomingEndScale: 1.015,
						flashColor: '#f9e7ce',
						flashOpacity: 0.19,
						flashFrames: 2,
					})}
				/>
			);
		case 1:
		case 9:
			return (
				<TransitionSeries.Transition
					key={key}
					timing={sprung}
					presentation={iris({width, height})}
				/>
			);
		case 3:
		case 8:
			return (
				<TransitionSeries.Transition
					key={key}
					timing={curve}
					presentation={wipe({
						direction: index === 3 ? 'from-top-left' : 'from-right',
					})}
				/>
			);
		case 2:
			return (
				<TransitionSeries.Transition
					key={key}
					timing={sprung}
					presentation={slide({direction: 'from-bottom'})}
				/>
			);
		case 5:
			return (
				<TransitionSeries.Transition
					key={key}
					timing={curve}
					presentation={clockWipe({width, height})}
				/>
			);
		default:
			return (
				<TransitionSeries.Transition
					key={key}
					timing={curve}
					presentation={fade()}
				/>
			);
	}
}

function DirectorTimeline({
	production,
	includeAudio,
}: {
	production: Production;
	includeAudio: boolean;
}) {
	const {width, height} = useVideoConfig();
	const sequences = useMemo(
		() =>
			production.scenes.flatMap((timing, index) => [
				<TransitionSeries.Sequence
					key={`shot-${index}`}
					durationInFrames={timing.frames + (cuts[index] ?? 0)}
					name={motionStory.scenes[index][0]}
				>
					<Shot index={index} timing={timing} signal={production.signal} />
				</TransitionSeries.Sequence>,
				...(index < cuts.length ? [cut(index, width, height)] : []),
			]),
		[height, production, width],
	);
	return (
		<AbsoluteFill style={{background: '#06111d'}}>
			{includeAudio && <Html5Audio src={staticFile(directorAudio)} />}
			<TransitionSeries>{sequences}</TransitionSeries>
			{optical.map((chapter) => (
				<Sequence
					key={chapter}
					from={production.scenes[chapter].startFrame - 4}
					durationInFrames={23}
					name="Optical flash"
				>
					<Prism chapter={chapter} />
				</Sequence>
			))}
			<DirectorGraphics production={production} />
		</AbsoluteFill>
	);
}

export function DirectorFilm({production, includeAudio}: MotionProps) {
	const {isRendering} = useRemotionEnvironment();
	if (!production) {
		const message =
			'Run bun run director:prepare to prepare the soundtrack and timing.';
		if (isRendering) throw new Error(message);
		return (
			<AbsoluteFill
				style={{
					background: '#101a29',
					color: '#efdecb',
					fontFamily: 'sans-serif',
					fontSize: 32,
					alignItems: 'center',
					justifyContent: 'center',
				}}
			>
				{message}
			</AbsoluteFill>
		);
	}
	return (
		<DirectorTimeline production={production} includeAudio={includeAudio} />
	);
}
