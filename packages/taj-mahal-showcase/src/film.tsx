import {springTiming} from '@remotion/transitions';
import {useMemo} from 'react';
import {
	AbsoluteFill,
	Easing,
	Html5Audio,
	interpolate,
	interpolateColors,
	staticFile,
	useCurrentFrame,
	useVideoConfig,
} from 'remotion';
import {grades, Landmark, Sparkles, type Color, type View} from './monument';
import {captionPages, type FilmProps} from './production';
import {films} from './stories';

type Design = {
	label: string;
	views: View[];
	palettes: string[];
	layout: 'center' | 'left' | 'rail' | 'social' | 'editorial' | 'signal';
};
const designs: Design[] = [
	{
		label: 'HISTORY / 01',
		views: ['wide', 'gate', 'arch', 'dome', 'inlay', 'garden'],
		palettes: ['dawn', 'archive', 'ember', 'ivory', 'ember', 'dusk'],
		layout: 'center',
	},
	{
		label: 'FIELD NOTES / 02',
		views: ['plan', 'dome', 'wide', 'inlay', 'plan'],
		palettes: ['blueprint'],
		layout: 'rail',
	},
	{
		label: 'THE APPROACH / 03',
		views: ['gate', 'garden', 'arch', 'dome', 'inlay'],
		palettes: ['emerald', 'dawn', 'ivory'],
		layout: 'left',
	},
	{
		label: 'ARCHIVE / 04',
		views: ['garden', 'arch', 'dome', 'wide', 'gate', 'inlay'],
		palettes: ['archive', 'ember', 'archive', 'ivory', 'archive', 'dusk'],
		layout: 'editorial',
	},
	{
		label: 'LIGHT STUDY / 05',
		views: ['garden', 'arch', 'wide', 'gate', 'dome'],
		palettes: ['dusk', 'dawn', 'ivory', 'emerald', 'ember'],
		layout: 'left',
	},
	{
		label: 'AGRA / 06',
		views: ['wide', 'gate', 'garden', 'dome', 'inlay', 'arch'],
		palettes: ['dawn', 'ivory', 'emerald', 'dusk', 'ember', 'ivory'],
		layout: 'social',
	},
	{
		label: 'EXPLAINER / 07',
		views: [
			'wide',
			'gate',
			'arch',
			'garden',
			'dome',
			'plan',
			'inlay',
			'plan',
			'arch',
			'wide',
		],
		palettes: ['emerald', 'ivory', 'blueprint', 'dawn'],
		layout: 'editorial',
	},
	{
		label: 'SOUND STUDY / 08',
		views: ['garden', 'wide', 'gate', 'dome', 'garden'],
		palettes: ['dusk', 'emerald', 'ember', 'blueprint', 'dusk'],
		layout: 'signal',
	},
	{
		label: 'AGRA, INDIA / 09',
		views: ['wide', 'gate', 'garden', 'dome', 'inlay', 'plan', 'arch', 'wide'],
		palettes: [
			'dusk',
			'dawn',
			'emerald',
			'ivory',
			'ember',
			'archive',
			'ivory',
			'dusk',
		],
		layout: 'center',
	},
	{
		label: 'TIME STUDY / 10',
		views: ['wide', 'dome', 'garden', 'wide', 'arch', 'wide'],
		palettes: ['dusk', 'dawn', 'emerald', 'ivory', 'ember', 'dusk'],
		layout: 'rail',
	},
];

const entry = springTiming({
	durationInFrames: 23,
	config: {damping: 19, mass: 0.68},
});
const move = Easing.bezier(0.35, 0.07, 0.36, 0.99);
const years = ['1600s', '1631', '1632', '1653', '1983', 'TODAY'];

const equalizer = (signal: number[][], frame: number) => {
	const pulse = signal[frame]?.[1] ?? 0;
	const previous = signal[frame - 3]?.[1] ?? pulse;
	return {beat: Math.max(0, pulse - previous) * 19, low: pulse};
};

const AudioScope = ({
	signal,
	frame,
	accent,
}: {
	signal: number[][];
	frame: number;
	accent: string;
}) => {
	const bars = Array.from(
		{length: 60},
		(_, i) => signal[Math.max(0, frame - 59 + i)]?.[0] ?? 0,
	);
	const columns = signal[frame]?.slice(1) ?? [0, 0, 0];
	const {beat} = equalizer(signal, frame);
	return (
		<svg viewBox="0 0 840 105" style={{width: '100%', height: '100%'}}>
			<path d="M0 52.5 H840" stroke={accent} opacity=".3" />
			{bars.map((height, i) => (
				<line
					key={i}
					x1={i * 11 + 6}
					x2={i * 11 + 6}
					y1={52.5 - height * 43}
					y2={52.5 + height * 43}
					stroke={accent}
					strokeWidth="3"
					opacity={0.26 + i / 100}
				/>
			))}
			{columns.map((height, i) => (
				<rect
					key={i}
					x={690 + i * 38}
					y={95 - height * 600}
					width="24"
					height={height * 600}
					rx="3"
					fill={accent}
				/>
			))}
			<circle cx="653" cy="52.5" r={4 + Math.min(12, beat * 8)} fill={accent} />
		</svg>
	);
};

const textShadow = '0 .04em .16em #11171a, 0 .08em .55em #101a24';

export const TajFilm = ({
	filmId,
	production,
	enhanced,
	artworkOnly,
}: FilmProps) => {
	const frame = useCurrentFrame();
	const {width, height, fps} = useVideoConfig();
	const index = films.findIndex((item) => item.id === filmId);
	const film = films[index];
	const design = designs[index];
	const sceneIndex = Math.max(
		0,
		production?.scenes.findLastIndex((item) => item.startFrame <= frame) ?? 0,
	);
	const timing = production?.scenes[sceneIndex];
	const [chapter, headline] = film.scenes[sceneIndex];
	const pages = useMemo(() => captionPages(timing?.words ?? []), [timing]);
	const local = frame - (timing?.startFrame ?? 0);
	const end = timing?.frames ?? 90;
	const progress = Math.min(1, local / end);
	const movement = move(progress);
	const animate = Math.min(1, local / 45);
	const enter = Math.min(1, entry.getProgress({fps, frame: local}));
	const portrait = width < height * 1.2;
	const unit = Math.min(width / 100, height / 59);
	const landscapeRail = !portrait && design.layout === 'rail';
	const view = design.views[sceneIndex] ?? 'wide';
	const palette = grades[design.palettes[sceneIndex % design.palettes.length]];
	const next =
		grades[design.palettes[(sceneIndex + 1) % design.palettes.length]];
	const color =
		index === 9
			? enhanced
				? (Object.fromEntries(
						Object.entries(palette).map(([key, value]) => [
							key,
							interpolateColors(
								movement,
								[0, 1],
								[value, next[key as keyof Color]],
							),
						]),
					) as Color)
				: grades.neutral
			: palette;
	const now = (frame * 1000) / fps;
	const caption =
		!artworkOnly &&
		pages.find(
			(page) =>
				page.startMs <= now && now < (page.tokens.at(-1)?.toMs ?? 0) + 130,
		);
	const textLeft =
		!portrait &&
		(design.layout === 'left' ||
			design.layout === 'editorial' ||
			design.layout === 'signal');
	const announce = local < Math.min(end - 5, Math.round(fps * 3.25));
	const low = production?.signal?.[frame]?.[0] ?? 0;
	const progressWidth = (100 * (frame + 1)) / (production?.frames ?? 90);
	const strong = index === 5 || index === 6;
	const captionWidth = portrait ? '85%' : strong ? '66%' : '54%';
	const titleSize = unit * (portrait ? 7.3 : index === 6 ? 5.6 : 6.25);

	return (
		<AbsoluteFill
			style={{
				backgroundColor: color.zenith,
				color: '#fff6e4',
				fontFamily: 'system-ui, sans-serif',
			}}
		>
			{production && !artworkOnly && (
				<Html5Audio src={staticFile(`generated/${film.id}.wav`)} />
			)}
			<AbsoluteFill style={{right: landscapeRail ? '29%' : 0, width: 'auto'}}>
				<Landmark
					color={color}
					view={view}
					movement={sceneIndex % 2 ? 1 - movement : movement}
					portrait={portrait}
					animate={animate}
					blueprint={color === grades.blueprint}
					marker={index === 2 && [1, 2, 3].includes(sceneIndex)}
				/>
				{index === 4 && (
					<>
						<AbsoluteFill
							style={{
								background: `radial-gradient(ellipse at ${60 - progress * 21}% 34%, ${color.accent}35 0%, transparent 52%)`,
							}}
						/>
						<Sparkles frame={frame} accent={color.accent} />
					</>
				)}
				<AbsoluteFill
					style={{
						background: textLeft
							? 'linear-gradient(90deg,#08121be6 0%,#07131b82 30%,transparent 71%),linear-gradient(0deg,#07121cf0,transparent 38%)'
							: 'linear-gradient(180deg,#08111dbb 0%,transparent 30%,transparent 50%,#08121bf2 100%)',
					}}
				/>
			</AbsoluteFill>
			{landscapeRail && (
				<div
					style={{
						position: 'absolute',
						inset: '0 0 0 71%',
						padding: `${unit * 9}px ${unit * 2.4}px`,
						background: color.zenith,
						borderLeft: `2px solid ${color.accent}60`,
						display: 'flex',
						flexDirection: 'column',
						justifyContent: 'center',
						gap: unit * 1.3,
					}}
				>
					<span
						style={{
							fontSize: unit * 1.1,
							letterSpacing: '.21em',
							color: color.accent,
							textTransform: 'uppercase',
						}}
					>
						{index === 1 ? 'Schematic drawing' : 'Artistic visualization'}
					</span>
					<span
						style={{
							fontFamily: 'Georgia, serif',
							fontSize: unit * 3.8,
							lineHeight: 1.04,
							opacity: enter,
							transform: `translateY(${(1 - enter) * unit}px)`,
						}}
					>
						{headline}
					</span>
					<div
						style={{
							height: 2,
							width: `${Math.max(4, animate * 76)}%`,
							background: color.accent,
						}}
					/>
					<span
						style={{
							fontFamily: 'monospace',
							fontSize: unit * 0.95,
							letterSpacing: '.1em',
						}}
					>
						{chapter}
					</span>
				</div>
			)}
			<div
				style={{
					position: 'absolute',
					top: portrait ? '5.5%' : '6.3%',
					left: '6%',
					right: '6%',
					display: 'flex',
					justifyContent: 'space-between',
					alignItems: 'flex-start',
					textShadow,
					fontSize: unit * (portrait ? 2.6 : 1.08),
					fontWeight: 650,
					letterSpacing: '.16em',
					textTransform: 'uppercase',
				}}
			>
				<span>{design.label}</span>
				{!landscapeRail && (
					<span style={{color: color.accent, textAlign: 'right'}}>
						{chapter}
					</span>
				)}
			</div>
			{index === 6 && !portrait && (
				<div
					style={{
						position: 'absolute',
						right: '7%',
						top: '19%',
						fontWeight: 750,
						fontFamily: 'monospace',
						fontSize: unit * 10,
						color: color.accent,
						opacity: enter * 0.83,
						lineHeight: 1,
					}}
				>
					{String(sceneIndex + 1).padStart(2, '0')}
					<span style={{fontSize: unit * 2.2}}>/10</span>
				</div>
			)}
			{index === 3 && (
				<div
					style={{
						position: 'absolute',
						top: portrait ? '21%' : '24%',
						right: '7%',
						fontFamily: 'monospace',
						fontSize: unit * (portrait ? 5.4 : 4.3),
						letterSpacing: '-.09em',
						color: color.accent,
						opacity: enter,
					}}
				>
					{years[sceneIndex]}
				</div>
			)}
			{!landscapeRail && announce && (
				<div
					style={{
						position: 'absolute',
						left: textLeft ? '6%' : '8%',
						right: textLeft ? '49%' : '8%',
						top: portrait ? '20%' : textLeft ? '29%' : '61%',
						textAlign: textLeft ? 'left' : 'center',
						opacity: enter,
						transform: `translateY(${(1 - enter) * unit * 1.35}px)`,
						textShadow,
					}}
				>
					<div
						style={{
							fontSize: unit * (portrait ? 2.2 : 1.2),
							fontWeight: 700,
							letterSpacing: '.22em',
							textTransform: 'uppercase',
							color: color.accent,
							marginBottom: unit * 0.7,
						}}
					>
						{sceneIndex === 0 ? 'The Taj Mahal' : chapter.split(' / ')[1]}
					</div>
					<div
						style={{
							fontFamily:
								index === 5 ? 'system-ui, sans-serif' : 'Georgia, serif',
							fontWeight: index === 5 ? 780 : 400,
							fontSize: titleSize,
							lineHeight: 0.99,
							letterSpacing: '-.042em',
							textWrap: 'balance',
						}}
					>
						{sceneIndex === 0 && index !== 5 ? film.title : headline}
					</div>
				</div>
			)}
			{index === 7 && production?.signal && !artworkOnly && (
				<div
					style={{
						position: 'absolute',
						bottom: portrait ? '20%' : '17%',
						left: '10%',
						width: '80%',
						height: unit * 7.5,
						opacity: interpolate(low, [0, 0.2], [0.48, 0.95], {
							extrapolateRight: 'clamp',
						}),
					}}
				>
					<AudioScope
						signal={production.signal}
						frame={frame}
						accent={color.accent}
					/>
				</div>
			)}
			{index === 3 && !portrait && (
				<div
					style={{
						display: 'flex',
						position: 'absolute',
						top: '14%',
						right: '7%',
						gap: unit * 0.9,
					}}
				>
					{years.map((year, i) => (
						<span
							key={year}
							style={{
								fontSize: unit * 0.84,
								color: color.accent,
								opacity: i === sceneIndex ? 1 : 0.47,
								borderTop: `2px solid ${color.accent}`,
								paddingTop: unit * 0.4,
							}}
						>
							{year}
						</span>
					))}
				</div>
			)}
			{caption && (
				<div
					style={{
						position: 'absolute',
						bottom: portrait ? '11.5%' : '10.6%',
						left: landscapeRail
							? '9%'
							: `${(100 - Number.parseFloat(captionWidth)) / 2}%`,
						width: landscapeRail ? '53%' : captionWidth,
						textAlign: 'center',
						fontSize: unit * (portrait ? 4.1 : 2.65),
						lineHeight: 1.2,
						fontWeight: strong ? 700 : 535,
						textShadow,
						textWrap: 'balance',
					}}
				>
					{caption.tokens.map((token, i) => (
						<span
							key={i}
							style={{
								color:
									now >= token.fromMs && now < token.toMs
										? color.accent
										: '#fff8ea',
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
					bottom: '5%',
					left: '6%',
					right: '6%',
					display: 'flex',
					justifyContent: 'space-between',
					color: '#f4eadacc',
					fontSize: unit * (portrait ? 1.8 : 0.8),
					fontWeight: 650,
					letterSpacing: '.19em',
					textShadow,
				}}
			>
				<span>
					{index === 1 ? 'SCHEMATIC ILLUSTRATION' : 'ARTISTIC VISUALIZATION'}
				</span>
				<span>27.175° N / 78.042° E</span>
			</div>
			<div
				style={{
					position: 'absolute',
					left: 0,
					right: 0,
					bottom: 0,
					height: Math.max(2, unit * 0.12),
					background: '#eee2c94f',
				}}
			>
				<div
					style={{
						width: artworkOnly ? '0%' : `${progressWidth}%`,
						height: '100%',
						background: color.accent,
					}}
				/>
			</div>
			<AbsoluteFill
				style={{
					background: color.accent,
					opacity: sceneIndex === 0 ? 0 : Math.max(0, 1 - local / 11) * 0.22,
				}}
			/>
		</AbsoluteFill>
	);
};
