import {makeTransform, translateX, translateY} from '@remotion/animation-utils';
import {gridlines} from '@remotion/effects';
import {
	linearTiming,
	springTiming,
	TransitionSeries,
} from '@remotion/transitions';
import {fade} from '@remotion/transitions/fade';
import {slide} from '@remotion/transitions/slide';
import {useLayoutEffect, useMemo, useRef} from 'react';
import {
	AbsoluteFill,
	Easing,
	Html5Audio,
	interpolate,
	Solid,
	spring,
	staticFile,
	useCurrentFrame,
	useRemotionEnvironment,
	useVideoConfig,
} from 'remotion';
import {captionPages, type Production, type SceneTiming} from '../production';
import {FPS} from '../stories';
import {
	archive,
	construction,
	HEIGHT,
	inlay,
	plan,
	river,
	spectrum,
	WIDTH,
} from './art';
import {motionStory} from './story';

export const motionId = motionStory.id;
export const motionAudio = 'generated/motion/generated/taj-mahal-in-motion.wav';
export const motionData = 'generated/motion/production.json';
export const motionOutput = {
	width: 1920,
	height: 1080,
	fps: FPS,
	durationInFrames: motionStory.seconds * FPS,
};
const transitionFrames = 24;

export type MotionProps = {
	production: Production | null;
	includeAudio: boolean;
};

const blueprintShimmer = (frame: number) =>
	gridlines({
		gridSize: 56,
		lineWidth: 1.05,
		lineColor: '#467685',
		backgroundColor: '#102a37',
		offsetX: (frame * 0.28) % 56,
		offsetY: (frame * 0.12) % 56,
		rotation: 2 * Math.sin(frame / 84),
	});

const Shot = ({
	index,
	timing,
	signal,
}: {
	index: number;
	timing: SceneTiming;
	signal: Production['signal'];
}) => {
	const frame = useCurrentFrame();
	const ref = useRef<HTMLCanvasElement>(null);
	const mesh = useRef<HTMLCanvasElement | null>(null);
	const {width, height} = useVideoConfig();

	useLayoutEffect(() => {
		const canvas = ref.current;
		if (!canvas) return;
		const ctx = canvas.getContext('2d', {alpha: index === 4});
		if (!ctx)
			throw new Error('A Canvas 2D context is required for the motion film.');
		ctx.setTransform(width / WIDTH, 0, 0, height / HEIGHT, 0, 0);
		ctx.clearRect(0, 0, WIDTH, HEIGHT);
		if (index === 2 || index === 3) {
			construction(ctx, frame, timing.frames, index === 3);
		} else if (index === 4) {
			plan(ctx, frame, timing.frames);
		} else if (index === 6) {
			inlay(ctx, frame, timing.frames);
		} else if (index === 8) {
			archive(ctx, frame, timing.frames);
		} else if (index === 9) {
			spectrum(ctx, frame, timing.startFrame + frame, signal);
		} else {
			if (!mesh.current) {
				mesh.current = document.createElement('canvas');
				mesh.current.width = WIDTH;
				mesh.current.height = HEIGHT;
			}
			const meshContext = mesh.current.getContext('2d');
			if (!meshContext) throw new Error('Could not create the mesh layer.');
			river(ctx, meshContext, frame, timing.frames, index);
		}
	}, [frame, height, index, signal, timing.frames, timing.startFrame, width]);

	return (
		<AbsoluteFill>
			{index === 4 && (
				<Solid
					width={width}
					height={height}
					color="#102a37"
					pixelDensity={0.5}
					effects={[blueprintShimmer(frame)]}
				/>
			)}
			<canvas
				ref={ref}
				width={width}
				height={height}
				style={{position: 'absolute', inset: 0, width: '100%', height: '100%'}}
			/>
		</AbsoluteFill>
	);
};

const FilmGraphics = ({production}: {production: Production}) => {
	const frame = useCurrentFrame();
	const {width, fps} = useVideoConfig();
	const unit = width / 1600;
	const index = Math.max(
		0,
		production.scenes.findLastIndex(({startFrame}) => startFrame <= frame),
	);
	const scene = production.scenes[index];
	const local = frame - scene.startFrame;
	const [chapter, title] = motionStory.scenes[index];
	const pages = useMemo(() => captionPages(scene.words), [scene.words]);
	const now = (frame / fps) * 1000;
	const visible = pages.find(
		(page) => page.startMs <= now && now < page.tokens.at(-1)!.toMs + 110,
	);
	const enter = spring({
		frame: local - 7,
		fps,
		config: {damping: 20, stiffness: 112, mass: 0.86},
		durationInFrames: 32,
	});
	const intro = index === 0 && local < 145;
	const outro = index === 11 && local > scene.frames - 118;
	const headline = intro
		? 'Taj Mahal'
		: outro
			? 'The silhouette remains'
			: title;
	const opacity = interpolate(local, [0, 15, 120, 153], [0, 1, 1, 0], {
		extrapolateLeft: 'clamp',
		extrapolateRight: 'clamp',
		easing: Easing.inOut(Easing.quad),
	});
	const informationStyle = {
		color: '#f8e7ca',
		fontFamily: 'sans-serif',
		fontSize: 15 * unit,
		letterSpacing: 2.7 * unit,
		fontWeight: 690,
		textShadow: `0 ${2 * unit}px ${9 * unit}px #101c29`,
	};
	return (
		<AbsoluteFill style={{pointerEvents: 'none'}}>
			<AbsoluteFill
				style={{
					background:
						'linear-gradient(180deg, rgba(5,13,24,.58) 0%, rgba(5,13,24,0) 25%, rgba(5,13,24,0) 54%, rgba(7,15,28,.84) 100%)',
				}}
			/>
			<div
				style={{
					position: 'absolute',
					top: 47 * unit,
					left: 79 * unit,
					...informationStyle,
					transform: makeTransform([translateX(-13 * unit * (1 - enter))]),
				}}
			>
				AGRA · INDIA
			</div>
			<div
				style={{
					position: 'absolute',
					top: 47 * unit,
					right: 79 * unit,
					...informationStyle,
					textAlign: 'right',
				}}
			>
				{chapter.toUpperCase()}
			</div>
			<div
				style={{
					position: 'absolute',
					left: 80 * unit,
					bottom: 179 * unit,
					right: 80 * unit,
					transform: makeTransform([translateY(24 * unit * (1 - enter))]),
					opacity: outro ? 1 : opacity,
					color: '#fae9cc',
					textShadow: `0 ${2 * unit}px ${18 * unit}px #111521`,
				}}
			>
				{intro && (
					<div
						style={{
							...informationStyle,
							color: '#f5c58f',
							marginBottom: 14 * unit,
						}}
					>
						A FILM IN TWELVE MOVEMENTS
					</div>
				)}
				<div
					style={{
						fontFamily: 'Georgia, serif',
						fontSize: (intro ? 111 : outro ? 72 : 61) * unit,
						letterSpacing: -1.8 * unit,
						lineHeight: 1.04,
					}}
				>
					{headline}
				</div>
			</div>
			{visible && (
				<div
					style={{
						position: 'absolute',
						left: width * 0.16,
						width: width * 0.68,
						bottom: 94 * unit,
						textAlign: 'center',
						color: '#fff7e6',
						fontFamily: 'sans-serif',
						fontSize: 35 * unit,
						fontWeight: 620,
						lineHeight: 1.18,
						textShadow: `0 ${2 * unit}px ${11 * unit}px #030b14,0 ${2 * unit}px ${3 * unit}px #030b14`,
					}}
				>
					{visible.tokens.map((token, i) => (
						<span
							key={i}
							style={{
								color:
									now >= token.fromMs && now < token.toMs
										? '#ffc689'
										: '#fff4e1',
							}}
						>
							{token.text}
						</span>
					))}
				</div>
			)}
			<div
				style={{
					position: 'absolute',
					bottom: 41 * unit,
					left: 80 * unit,
					...informationStyle,
					fontSize: 12 * unit,
					color: '#ead6b5',
				}}
			>
				ARTISTIC VISUALIZATION
			</div>
			<div
				style={{
					position: 'absolute',
					bottom: 46 * unit,
					right: 80 * unit,
					display: 'flex',
					gap: 5 * unit,
				}}
			>
				{production.scenes.map((s, i) => (
					<div
						key={i}
						style={{
							width: 17 * unit,
							height: 2 * unit,
							background: frame >= s.startFrame ? '#f8c893' : '#8396a887',
						}}
					/>
				))}
			</div>
		</AbsoluteFill>
	);
};

export const MotionFilm = ({production, includeAudio}: MotionProps) => {
	const {isRendering} = useRemotionEnvironment();
	if (!production) {
		const message =
			'Run bun run motion:prepare to prepare the narration and timing.';
		if (isRendering) throw new Error(message);
		return (
			<AbsoluteFill
				style={{
					background: '#142536',
					color: '#fae9cc',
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
		<AbsoluteFill style={{background: '#102432'}}>
			{includeAudio && <Html5Audio src={staticFile(motionAudio)} />}
			<TransitionSeries>
				{production.scenes.flatMap((timing, index) => {
					const last = index === production.scenes.length - 1;
					const hardGeometry = [1, 3, 7].includes(index);
					return [
						<TransitionSeries.Sequence
							key={`scene-${index}`}
							name={motionStory.scenes[index][0]}
							durationInFrames={timing.frames + (last ? 0 : transitionFrames)}
						>
							<Shot index={index} timing={timing} signal={production.signal} />
						</TransitionSeries.Sequence>,
						...(last
							? []
							: [
									<TransitionSeries.Transition
										key={`transition-${index}`}
										presentation={
											hardGeometry
												? slide({
														direction: index === 3 ? 'from-top' : 'from-right',
													})
												: fade()
										}
										timing={
											hardGeometry
												? springTiming({
														durationInFrames: transitionFrames,
														config: {damping: 24},
													})
												: linearTiming({
														durationInFrames: transitionFrames,
														easing: Easing.inOut(Easing.cubic),
													})
										}
									/>,
								]),
					];
				})}
			</TransitionSeries>
			<FilmGraphics production={production} />
		</AbsoluteFill>
	);
};
