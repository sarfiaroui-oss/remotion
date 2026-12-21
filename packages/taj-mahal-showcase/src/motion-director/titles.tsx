import {makeTransform, scale, translateY} from '@remotion/animation-utils';
import {Trail} from '@remotion/motion-blur';
import {useMemo, type CSSProperties} from 'react';
import {
	AbsoluteFill,
	Easing,
	interpolate,
	Sequence,
	spring,
	useCurrentFrame,
	useVideoConfig,
} from 'remotion';
import {motionStory} from '../motion/story';
import {captionPages, type Production, type SceneTiming} from '../production';

export const accents = [
	'#efb882',
	'#efbe9a',
	'#83e4ea',
	'#a2e8ee',
	'#b6e6bc',
	'#e6b67a',
	'#ed9b83',
	'#9bdef2',
	'#f0c395',
	'#b5ede6',
	'#fde0a0',
	'#efbc91',
];

const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
const serif = '"Latin Modern Roman", "Georgia", serif';
const sans = '"Open Sans", "Arial", sans-serif';
const ink = '#fff0dc';

const small = (size: number, color = ink): CSSProperties => ({
	color,
	fontSize: size,
	fontFamily: sans,
	fontWeight: 700,
	letterSpacing: '0.19em',
	lineHeight: 1.12,
	textTransform: 'uppercase',
});

const mainTitles = [
	['Taj Mahal', 'Stone · Light · Time'],
	['In memory', 'The commission'],
	['From the ground', 'The marble plinth'],
	['A curve in space', 'The central dome'],
	['The garden axis', 'Geometry of the site'],
	['Into perspective', 'The approach'],
	['Stone in bloom', 'The art of inlay'],
	['A second horizon', 'The reflection'],
	['The centuries', 'Time and preservation'],
	['A visible rhythm', 'Rhythm study'],
	['Gold into blue', 'A study in light'],
	['Back to the river', 'The closing view'],
];

function TitleLetters({
	text,
	emphasis,
	color,
	opening,
}: {
	text: string;
	emphasis: string;
	color: string;
	opening: boolean;
}) {
	const frame = useCurrentFrame();
	const {fps} = useVideoConfig();
	const overall = interpolate(
		frame,
		[1, 15, opening ? 113 : 62, opening ? 148 : 91],
		[0, 1, 1, 0],
		clamp,
	);
	const line = spring({
		frame,
		fps,
		config: {damping: 24, stiffness: 145},
		durationInFrames: 28,
	});
	const words = text.split(' ');
	return (
		<div
			style={{
				opacity: overall,
				transform: makeTransform([
					translateY(30 * (1 - line)),
					scale(0.99 + 0.01 * line),
				]),
			}}
		>
			<div style={{display: 'flex', alignItems: 'center', gap: 15}}>
				<div
					style={{
						height: 1,
						width: opening ? 100 * line : 42 * line,
						background: color,
					}}
				/>
				<div
					style={{
						...small(opening ? 18 : 14, color),
						transform: makeTransform([translateY(9 * (1 - line))]),
					}}
				>
					{emphasis}
				</div>
			</div>
			<div
				style={{
					fontFamily: serif,
					fontSize: opening ? 166 : 84,
					letterSpacing: opening ? -7 : -2.5,
					color: ink,
					fontWeight: 400,
					lineHeight: 0.98,
					marginTop: opening ? 13 : 10,
					whiteSpace: 'nowrap',
					textShadow: '0 3px 36px #030b1c, 0 2px 4px #06111d',
				}}
			>
				{words.map((word, i) => {
					const eased = interpolate(frame - i * 3, [2, 26], [0, 1], {
						...clamp,
						easing: Easing.out(Easing.cubic),
					});
					return (
						<span
							key={word + i}
							style={{
								display: 'inline-block',
								transform: makeTransform([translateY(36 * (1 - eased))]),
								opacity: eased,
								marginRight: i === words.length - 1 ? 0 : opening ? 32 : 18,
							}}
						>
							{word}
						</span>
					);
				})}
			</div>
		</div>
	);
}

function Title({index}: {index: number}) {
	const frame = useCurrentFrame();
	const [text, emphasis] = mainTitles[index];
	const color = accents[index];
	const content = (
		<TitleLetters
			text={text}
			emphasis={emphasis}
			color={color}
			opening={index === 0}
		/>
	);
	return (
		<div
			style={{
				position: 'absolute',
				left: 105,
				bottom: index === 0 ? 238 : 210,
				right: 72,
				height: index === 0 ? 205 : 114,
			}}
		>
			{frame < 31 ? (
				<Trail layers={3} lagInFrames={2} trailOpacity={0.24}>
					{content}
				</Trail>
			) : (
				content
			)}
		</div>
	);
}

function Captions({
	timing,
	now,
	accent,
}: {
	timing: SceneTiming;
	now: number;
	accent: string;
}) {
	const pages = useMemo(() => captionPages(timing.words), [timing.words]);
	const active = pages.find(
		(page) => page.startMs <= now && now < page.tokens.at(-1)!.toMs + 115,
	);
	if (!active) return null;
	const enter = interpolate(now - active.startMs, [0, 115], [0.66, 1], clamp);
	return (
		<div
			style={{
				position: 'absolute',
				bottom: 80,
				left: 350,
				width: 1220,
				display: 'flex',
				justifyContent: 'center',
				opacity: enter,
			}}
		>
			<div
				style={{
					fontFamily: sans,
					fontSize: 32,
					letterSpacing: -0.18,
					fontWeight: 650,
					lineHeight: 1.21,
					textAlign: 'center',
					color: ink,
					background: '#09131dcb',
					borderRadius: 10,
					padding: '11px 26px 12px',
					boxShadow: '0 9px 28px #03071222',
				}}
			>
				{active.tokens.map((word, i) => (
					<span
						key={i}
						style={{
							color: now >= word.fromMs && now < word.toMs ? accent : ink,
						}}
					>
						{word.text}
					</span>
				))}
			</div>
		</div>
	);
}

export function DirectorGraphics({production}: {production: Production}) {
	const frame = useCurrentFrame();
	const index = Math.max(
		0,
		production.scenes.findLastIndex((scene) => frame >= scene.startFrame),
	);
	const timing = production.scenes[index];
	const local = frame - timing.startFrame;
	const color = accents[index];
	const chapter = motionStory.scenes[index][0].split(' / ')[1];
	const ending = index === 11 && local >= timing.frames - 108;
	const endingAlpha = interpolate(
		local,
		[
			timing.frames - 108,
			timing.frames - 77,
			timing.frames - 16,
			timing.frames - 1,
		],
		[0, 1, 1, 0],
		clamp,
	);
	return (
		<AbsoluteFill style={{pointerEvents: 'none'}}>
			<AbsoluteFill
				style={{
					background:
						'linear-gradient(180deg, #050c19cc 0%, #0713214f 11%, #07132100 23%, #07132100 54%, #08142060 76%, #040b16d9 100%)',
				}}
			/>
			<div
				style={{
					position: 'absolute',
					left: 105,
					top: 59,
					right: 105,
					display: 'flex',
					justifyContent: 'space-between',
					alignItems: 'center',
				}}
			>
				<div
					style={{display: 'flex', alignItems: 'center', gap: 13, ...small(13)}}
				>
					<div
						style={{
							width: 7,
							height: 7,
							background: color,
							transform: 'rotate(45deg)',
						}}
					/>{' '}
					Agra · India
				</div>
				<div
					style={{display: 'flex', alignItems: 'center', gap: 13, ...small(13)}}
				>
					<span style={{color}}>{String(index + 1).padStart(2, '0')}</span>
					<div style={{width: 27, height: 1, background: '#fff0dc77'}} />
					{chapter}
				</div>
			</div>
			{production.scenes.map((scene, i) =>
				i >= 2 && i <= 4 ? null : (
					<Sequence
						key={i}
						from={scene.startFrame}
						durationInFrames={Math.min(scene.frames, i === 0 ? 149 : 98)}
						name={mainTitles[i][0]}
					>
						<Title index={i} />
					</Sequence>
				),
			)}
			{ending && (
				<div
					style={{
						position: 'absolute',
						left: 0,
						right: 0,
						bottom: 238,
						textAlign: 'center',
						opacity: endingAlpha,
					}}
				>
					<div
						style={{
							fontFamily: serif,
							fontSize: 88,
							color: ink,
							textShadow: '0 2px 26px #050d19',
						}}
					>
						Taj Mahal
					</div>
					<div style={small(16, color)}>Yamuna riverfront · Agra</div>
				</div>
			)}
			<Captions timing={timing} now={(frame / 30) * 1000} accent={color} />
			<div
				style={{
					position: 'absolute',
					left: 105,
					bottom: 35,
					...small(11, '#eedcc78c'),
				}}
			>
				Artistic visualization
			</div>
			<div
				style={{
					position: 'absolute',
					right: 105,
					bottom: 43,
					display: 'flex',
					gap: 5,
				}}
			>
				{production.scenes.map((_, i) => (
					<div key={i} style={{width: 16, height: 2, background: '#fff0dc30'}}>
						<div
							style={{
								width:
									i < index ? 16 : i > index ? 0 : (16 * local) / timing.frames,
								height: 2,
								background: accents[i],
							}}
						/>
					</div>
				))}
			</div>
		</AbsoluteFill>
	);
}
