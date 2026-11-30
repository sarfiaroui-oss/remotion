import {noise2D} from '@remotion/noise';
import {
	evolvePath,
	getLength,
	getPointAtLength,
	interpolatePath,
} from '@remotion/paths';
import {makeSpark} from '@remotion/shapes';
import {Easing, interpolate, interpolateColors, spring} from 'remotion';
import {fullPose, paintMonument} from './monument-mesh';

export const WIDTH = 1600;
export const HEIGHT = 900;
const TAU = Math.PI * 2;
const ease = Easing.inOut(Easing.cubic);
const paper = '#f9e7c9';
const ink = '#102637';
const ice = '#79dfdc';

type Palette = {
	sky: string;
	horizon: string;
	hill: string;
	water: string;
	glow: string;
	marble: readonly [number, number, number];
};
const palettes: Palette[] = [
	{
		sky: '#121b37',
		horizon: '#bc756b',
		hill: '#393347',
		water: '#142c3b',
		glow: '#ffb779',
		marble: [254, 209, 169],
	},
	{
		sky: '#17243a',
		horizon: '#697b87',
		hill: '#253d43',
		water: '#152d3b',
		glow: '#edd5b1',
		marble: [240, 218, 179],
	},
	{
		sky: '#215178',
		horizon: '#a0cdcf',
		hill: '#3c6a61',
		water: '#123e45',
		glow: '#f2e4b8',
		marble: [252, 238, 199],
	},
	{
		sky: '#221c40',
		horizon: '#eb986b',
		hill: '#5a4652',
		water: '#242744',
		glow: '#f6ae7a',
		marble: [255, 211, 183],
	},
	{
		sky: '#0c1533',
		horizon: '#4a5383',
		hill: '#32395a',
		water: '#111f3c',
		glow: '#a4bddf',
		marble: [170, 174, 226],
	},
];

export function fill(
	ctx: CanvasRenderingContext2D,
	color: string,
	x = 0,
	y = 0,
	w = WIDTH,
	h = HEIGHT,
) {
	ctx.fillStyle = color;
	ctx.fillRect(x, y, w, h);
}
export function line(
	ctx: CanvasRenderingContext2D,
	points: readonly (readonly [number, number])[],
	color: string,
	width = 1,
) {
	ctx.beginPath();
	ctx.moveTo(points[0][0], points[0][1]);
	for (const [x, y] of points.slice(1)) ctx.lineTo(x, y);
	ctx.lineWidth = width;
	ctx.strokeStyle = color;
	ctx.stroke();
}
function circle(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	r: number,
	color: string,
) {
	ctx.beginPath();
	ctx.arc(x, y, r, 0, TAU);
	ctx.fillStyle = color;
	ctx.fill();
}
export function text(
	ctx: CanvasRenderingContext2D,
	value: string,
	x: number,
	y: number,
	{
		size = 20,
		color = paper,
		font = 'sans-serif',
		weight = 500,
		align = 'left',
	}: {
		size?: number;
		color?: string;
		font?: string;
		weight?: number;
		align?: CanvasTextAlign;
	} = {},
) {
	ctx.font = `${weight} ${size}px ${font}`;
	ctx.textAlign = align;
	ctx.fillStyle = color;
	ctx.fillText(value, x, y);
}

function paletteAt(time: number): Palette {
	const p = Math.max(0, Math.min(3.9999, time));
	const a = palettes[Math.floor(p)],
		b = palettes[Math.floor(p) + 1];
	const t = ease(p - Math.floor(p));
	return {
		sky: interpolateColors(t, [0, 1], [a.sky, b.sky]),
		horizon: interpolateColors(t, [0, 1], [a.horizon, b.horizon]),
		hill: interpolateColors(t, [0, 1], [a.hill, b.hill]),
		water: interpolateColors(t, [0, 1], [a.water, b.water]),
		glow: interpolateColors(t, [0, 1], [a.glow, b.glow]),
		marble: [0, 1, 2].map((i) =>
			interpolate(t, [0, 1], [a.marble[i], b.marble[i]]),
		) as unknown as Palette['marble'],
	};
}

function sky(
	ctx: CanvasRenderingContext2D,
	palette: Palette,
	t: number,
	lapse: boolean,
) {
	const ground = 560;
	const gradient = ctx.createLinearGradient(0, 0, 0, ground + 30);
	gradient.addColorStop(0, palette.sky);
	gradient.addColorStop(0.9, palette.horizon);
	ctx.fillStyle = gradient;
	ctx.fillRect(0, 0, WIDTH, ground + 30);
	const sunX = lapse ? interpolate(t, [0, 1], [310, 1278]) : 1110 + t * 80;
	const sunY = lapse ? 590 - 383 * Math.sin(t * Math.PI) : 285 - t * 29;
	const halo = ctx.createRadialGradient(sunX, sunY, 14, sunX, sunY, 330);
	halo.addColorStop(0, '#ffcf94c3');
	halo.addColorStop(0.24, '#fec59255');
	halo.addColorStop(1, '#ffc58d00');
	ctx.fillStyle = halo;
	ctx.fillRect(sunX - 330, sunY - 330, 660, 660);
	circle(ctx, sunX, sunY, lapse ? 45 : 39, palette.glow);
	for (let layer = 0; layer < 3; layer++) {
		const y = ground - 75 + layer * 22;
		ctx.beginPath();
		ctx.moveTo(0, ground + 40);
		ctx.lineTo(0, y);
		for (let x = 0; x <= WIDTH; x += 40) {
			const height =
				noise2D('yamuna-' + layer, x / 660 + t * 0.12, y * 0.007) * 38 +
				15 * Math.sin(x * 0.012 + layer);
			ctx.lineTo(x, y + height);
		}
		ctx.lineTo(WIDTH, ground + 40);
		ctx.closePath();
		ctx.fillStyle = palette.hill;
		ctx.globalAlpha = 0.29 + layer * 0.22;
		ctx.fill();
	}
	ctx.globalAlpha = 1;
	const water = ctx.createLinearGradient(0, ground, 0, HEIGHT);
	water.addColorStop(0, palette.water);
	water.addColorStop(1, '#0a1729');
	ctx.fillStyle = water;
	ctx.fillRect(0, ground, WIDTH, HEIGHT - ground);
}

function waterLines(
	ctx: CanvasRenderingContext2D,
	frame: number,
	ground: number,
	extreme: boolean,
) {
	ctx.save();
	ctx.beginPath();
	ctx.rect(0, ground, WIDTH, HEIGHT - ground);
	ctx.clip();
	for (let i = 0; i < 64; i++) {
		const depth = (i % 23) / 22;
		const y =
			ground + 18 + depth ** 1.5 * 255 + Math.sin(frame * 0.041 + i) * 1.4;
		const dx = (i * 177 + frame * (0.42 + depth * 0.95)) % WIDTH;
		const span = 18 + (i % 9) * 14 + depth * 80;
		line(
			ctx,
			[
				[dx, y],
				[dx + span * 0.63, y],
				[dx + span, y + 0.7],
			],
			i % 4 === 0 ? '#edc197' : '#98becc',
			0.8 + depth,
		);
		ctx.globalAlpha = (extreme ? 0.23 : 0.14) * (1 - depth * 0.47);
	}
	ctx.restore();
}

function cypresses(ctx: CanvasRenderingContext2D, t: number, horizon: number) {
	ctx.save();
	const path = ctx.createLinearGradient(0, horizon, 0, HEIGHT);
	path.addColorStop(0, '#38564a');
	path.addColorStop(1, '#142824');
	ctx.fillStyle = path;
	ctx.beginPath();
	ctx.moveTo(0, horizon + 26);
	ctx.lineTo(WIDTH, horizon + 26);
	ctx.lineTo(WIDTH, HEIGHT);
	ctx.lineTo(0, HEIGHT);
	ctx.fill();
	ctx.fillStyle = '#71827a';
	ctx.beginPath();
	ctx.moveTo(756, horizon + 3);
	ctx.lineTo(844, horizon + 3);
	ctx.lineTo(1160, 900);
	ctx.lineTo(440, 900);
	ctx.closePath();
	ctx.fill();
	ctx.fillStyle = '#355b68';
	ctx.beginPath();
	ctx.moveTo(783, horizon + 3);
	ctx.lineTo(817, horizon + 3);
	ctx.lineTo(959, 900);
	ctx.lineTo(641, 900);
	ctx.closePath();
	ctx.fill();
	for (let i = 17; i >= 1; i--) {
		const z = (i + 2 - ((t * 6) % 1)) * 0.66;
		const scale = 1 / (z + 0.2);
		const x = 1300 * scale;
		const y = horizon + 775 * scale;
		for (const side of [-1, 1]) {
			const xx = 800 + side * x;
			const h = 400 * scale,
				w = 81 * scale;
			ctx.beginPath();
			ctx.moveTo(xx, y - h);
			ctx.bezierCurveTo(
				xx - w * 0.58,
				y - h * 0.42,
				xx - w * 0.66,
				y - h * 0.04,
				xx,
				y,
			);
			ctx.bezierCurveTo(
				xx + w * 0.64,
				y - h * 0.04,
				xx + w * 0.49,
				y - h * 0.54,
				xx,
				y - h,
			);
			ctx.fillStyle = i % 2 ? '#152e2b' : '#1f3f36';
			ctx.fill();
			line(
				ctx,
				[
					[xx, y - h * 0.1],
					[xx, y + 8 * scale],
				],
				'#9a8359',
				5 * scale,
			);
		}
	}
	ctx.restore();
}

export function river(
	ctx: CanvasRenderingContext2D,
	model: CanvasRenderingContext2D,
	frame: number,
	span: number,
	chapter: number,
) {
	const raw = Math.min(1, frame / span);
	const p = ease(raw);
	const grading =
		chapter === 10
			? raw * 3.98
			: chapter === 11
				? interpolate(p, [0, 1], [3.7, 3.98])
				: chapter === 0
					? interpolate(p, [0, 1], [0.02, 0.78])
					: chapter === 7
						? interpolate(p, [0, 1], [1.77, 2.38])
						: interpolate(p, [0, 1], [0.75, 1.3]);
	const colors = paletteAt(grading);
	sky(ctx, colors, raw, chapter === 10);
	const reflection =
		chapter === 0 || chapter === 7 || chapter === 11 || chapter === 10;
	const route = chapter === 5;
	const wide = chapter === 11;
	model.clearRect(0, 0, WIDTH, HEIGHT);
	const angle = route
		? -0.1 + 0.2 * p
		: chapter === 7
			? 0.22 - 0.44 * p
			: (chapter === 1 ? 0.39 : -0.3) + p * (chapter === 1 ? -0.53 : 0.58);
	const distance = route
		? 29 - 10 * p
		: wide
			? 20 + 9 * p
			: chapter === 7
				? 22 - 2 * p
				: 23.5 - 4.4 * p;
	const origin = paintMonument(model, {
		angle,
		distance,
		elevation: route ? 4.1 : 6.25 + (wide ? 3 * p : 0),
		targetHeight: 3.43,
		centerX: 800,
		centerY: 435,
		marble: colors.marble,
		pose: fullPose,
		wire: false,
	});
	if (route) cypresses(ctx, raw, Math.min(581, origin.ground - 50));
	if (reflection) {
		const ground = Math.max(552, origin.ground - 13);
		ctx.save();
		ctx.beginPath();
		ctx.rect(0, ground, WIDTH, HEIGHT - ground);
		ctx.clip();
		ctx.globalAlpha = chapter === 7 ? 0.44 : 0.31;
		// Every strip samples the current projected mesh, under a moving wave field.
		for (let y = ground; y < 900; y += 12) {
			const source = ground - (y - ground) / 0.72 - 16;
			if (source < 0) continue;
			const dx =
				(2 + (y - ground) * 0.025) * Math.sin(frame * 0.12 + y * 0.047);
			ctx.save();
			ctx.translate(dx, y + 12);
			ctx.scale(1, -1);
			ctx.drawImage(model.canvas, 0, source, WIDTH, 17, 0, 0, WIDTH, 12);
			ctx.restore();
		}
		ctx.restore();
		waterLines(ctx, frame, ground, chapter === 7);
	}
	ctx.drawImage(model.canvas, 0, 0, WIDTH, HEIGHT);
	if (chapter === 1) {
		const extend = spring({
			frame,
			fps: 30,
			config: {damping: 21},
			durationInFrames: 65,
		});
		ctx.save();
		ctx.globalAlpha = extend;
		line(
			ctx,
			[
				[100, 630],
				[473, 630],
				[536, 534],
			],
			'#efbd84',
			2,
		);
		text(ctx, '1631', 106, 612, {size: 54, font: 'serif'});
		text(ctx, 'MUMTAZ MAHAL', 108, 662, {size: 19, color: '#ecbb9c'});
		ctx.restore();
	}
	if (chapter === 0 || chapter === 10 || chapter === 11) {
		ctx.save();
		for (let i = 0; i < 26; i++) {
			const x = (i * 103 + frame * (0.18 + (i % 3) * 0.2)) % WIDTH;
			const y = (105 + i * 97 + 25 * Math.sin(i + frame * 0.015)) % 650;
			ctx.globalAlpha = 0.12 + 0.13 * Math.sin(frame * 0.043 + i) ** 2;
			circle(ctx, x, y, 0.8 + (i % 4) * 0.55, '#ffc797');
		}
		ctx.restore();
	}
}

export function construction(
	ctx: CanvasRenderingContext2D,
	frame: number,
	span: number,
	focusDome: boolean,
) {
	fill(ctx, '#102330');
	const inset = 100;
	for (let x = inset; x < WIDTH - inset; x += 40)
		line(
			ctx,
			[
				[x, 126],
				[x, 742],
			],
			'#2d5360',
			0.77,
		);
	for (let y = 142; y < 744; y += 40)
		line(
			ctx,
			[
				[inset, y],
				[WIDTH - inset, y],
			],
			'#2d5360',
			0.77,
		);
	const rise = (start: number) =>
		spring({
			frame: Math.max(0, frame - start),
			fps: 30,
			durationInFrames: 73,
			config: {mass: 1.1, damping: 26, stiffness: 124},
			durationRestThreshold: 0.004,
		});
	const p = ease(Math.min(1, frame / span));
	const show = focusDome
		? {...fullPose, dome: rise(34)}
		: {
				terrace: rise(5),
				walls: rise(51),
				towers: rise(118),
				dome: rise(179),
				detail: rise(225),
			};
	const marker = paintMonument(ctx, {
		angle: focusDome ? -0.44 + 0.62 * p : 0.34 - 0.66 * p,
		distance: focusDome ? 13.8 - 1.6 * p : 24 - 2.5 * p,
		elevation: focusDome ? 8.5 : 7.6,
		targetHeight: focusDome ? 5.52 : 3.45,
		centerX: focusDome ? 1001 : 807,
		centerY: focusDome ? 410 : 424,
		marble: [218, 247, 241],
		pose: show,
		wire: true,
	});
	const start = focusDome ? ([205, 245] as const) : ([124, 646] as const);
	const target = focusDome ? marker.anchor : marker.front;
	const leader = ease(Math.min(1, frame / 56));
	line(
		ctx,
		[
			start,
			[start[0] + 175, start[1]],
			[
				start[0] + 175 + (target.x - start[0] - 175) * leader,
				start[1] + (target.y - start[1]) * leader,
			],
		],
		ice,
		1.65,
	);
	text(
		ctx,
		focusDome ? 'CURVED SECTION' : 'ELEVATED PLATFORM',
		start[0],
		start[1] - 14,
		{size: 17, color: ice},
	);
	if (leader === 1) circle(ctx, target.x, target.y, 4.6, ice);
	text(ctx, 'SCHEMATIC ELEVATION', 122, 146, {size: 15, color: '#9fd4d4'});
}

const routePath =
	'M800 706 C800 660 800 609 800 566 L800 399 C800 355 800 317 800 269 L800 221';
const routeLength = getLength(routePath);
const profileA =
	'M0 -92 C22 -70 93 -57 106 -5 C125 55 64 82 42 126 L-42 126 C-64 82 -125 55 -106 -5 C-93 -57 -22 -70 0 -92 Z';
const profileB =
	'M0 -136 C12 -90 52 -63 60 -11 C68 38 36 68 18 99 L-18 99 C-36 68 -68 38 -60 -11 C-52 -63 -12 -90 0 -136 Z';

export function plan(
	ctx: CanvasRenderingContext2D,
	frame: number,
	span: number,
) {
	const travel = ease(Math.min(1, frame / (span * 0.81)));
	const partial = evolvePath(Math.max(0.001, travel), routePath);
	ctx.save();
	ctx.translate(48 * Math.sin(frame * 0.006), -8 + 6 * Math.sin(frame * 0.011));
	fill(ctx, '#0b2733ce', 519, 132, 562, 590);
	ctx.strokeStyle = ice;
	ctx.lineWidth = 2;
	ctx.strokeRect(519, 132, 562, 590);
	text(ctx, 'YAMUNA RIVER', 800, 111, {size: 17, color: ice, align: 'center'});
	ctx.beginPath();
	ctx.moveTo(465, 132);
	ctx.bezierCurveTo(652, 76, 901, 168, 1140, 114);
	ctx.strokeStyle = '#57a7b2';
	ctx.lineWidth = 1.45;
	ctx.stroke();
	for (let i = 0; i < 4; i++) {
		const x = i % 2 ? 849 : 545,
			y = i > 1 ? 499 : 318;
		const show = spring({
			fps: 30,
			frame: Math.max(0, frame - 23 - i * 10),
			durationInFrames: 54,
			config: {damping: 21},
		});
		ctx.save();
		ctx.translate(x, y);
		ctx.scale(show, show);
		fill(ctx, i % 2 ? '#214f52' : '#255b58', 0, 0, 204, 151);
		ctx.strokeRect(0, 0, 204, 151);
		for (let row = 0; row < 4; row++)
			for (let col = 0; col < 6; col++) {
				circle(ctx, 20 + col * 32, 19 + row * 36, 3.1, '#70b8a1');
			}
		ctx.restore();
	}
	fill(ctx, '#287187', 782, 303, 36, 396);
	fill(ctx, '#327784', 553, 466, 495, 18);
	fill(ctx, '#d8d7b7', 708, 177, 184, 101);
	fill(ctx, '#196075', 754, 196, 92, 65);
	for (const x of [720, 880])
		for (const y of [187, 267]) circle(ctx, x, y, 6, '#f4e0ab');
	ctx.setLineDash(partial.strokeDasharray.split(' ').map(Number));
	ctx.lineDashOffset = partial.strokeDashoffset;
	ctx.strokeStyle = '#ffd889';
	ctx.lineWidth = 4;
	ctx.stroke(new Path2D(routePath));
	ctx.setLineDash([]);
	const dot = getPointAtLength(routePath, routeLength * travel);
	if (dot) {
		circle(ctx, dot.x, dot.y, 13, '#f5d29155');
		circle(ctx, dot.x, dot.y, 5, '#fff2b6');
	}
	ctx.restore();
	text(ctx, 'SITE PLAN', 1125, 225, {size: 20, color: ice});
	text(ctx, 'SCHEMATIC', 1125, 257, {size: 16, color: '#9dc3c8'});
	line(
		ctx,
		[
			[1124, 275],
			[1260, 275],
		],
		ice,
		1,
	);
}

export function inlay(
	ctx: CanvasRenderingContext2D,
	frame: number,
	span: number,
) {
	const p = Math.min(1, frame / span);
	const root = ctx.createLinearGradient(0, 40, WIDTH, HEIGHT);
	root.addColorStop(0, '#33242b');
	root.addColorStop(0.42, '#72514a');
	root.addColorStop(1, '#172a33');
	ctx.fillStyle = root;
	ctx.fillRect(0, 0, WIDTH, HEIGHT);
	ctx.save();
	ctx.translate(1070 - 205 * ease(p), 436);
	ctx.rotate(-0.12 + p * 0.37);
	const morph = (Math.sin(p * Math.PI * 2 - 0.2) + 1) / 2;
	const petal = new Path2D(interpolatePath(morph, profileA, profileB));
	for (let i = 0; i < 12; i++) {
		const enter = spring({
			fps: 30,
			frame: Math.max(0, frame - i * 12),
			durationInFrames: 64,
			config: {damping: 25},
		});
		ctx.save();
		ctx.rotate((i * TAU) / 12);
		ctx.translate(0, -98 - 82 * enter);
		ctx.scale(enter, enter);
		const gradient = ctx.createLinearGradient(-94, -100, 92, 102);
		gradient.addColorStop(0, i % 2 ? '#75a48f' : '#cb826b');
		gradient.addColorStop(0.48, i % 2 ? '#2e6158' : '#864250');
		gradient.addColorStop(1, '#222e39');
		ctx.fillStyle = gradient;
		ctx.fill(petal);
		ctx.strokeStyle = '#e0b88d';
		ctx.lineWidth = 2;
		ctx.stroke(petal);
		ctx.beginPath();
		ctx.moveTo(0, -61);
		ctx.quadraticCurveTo(19, 13, 0, 93);
		ctx.strokeStyle = '#d8b68e8a';
		ctx.stroke();
		ctx.restore();
	}
	ctx.beginPath();
	ctx.arc(0, 0, 181, 0, TAU);
	ctx.setLineDash([1, 9]);
	ctx.strokeStyle = '#edc393';
	ctx.lineWidth = 2;
	ctx.stroke();
	ctx.setLineDash([]);
	const spark = new Path2D(
		makeSpark({width: 154, height: 154, edgeRoundness: 0.76}).path,
	);
	ctx.translate(-77, -77);
	ctx.fillStyle = '#dbba81';
	ctx.fill(spark);
	ctx.restore();
	text(ctx, 'INLAY STUDY', 105, 218, {size: 17, color: '#f4c59b'});
	text(ctx, 'Color set', 103, 294, {size: 55, font: 'serif'});
	text(ctx, 'into marble', 103, 354, {size: 55, font: 'serif'});
	line(
		ctx,
		[
			[105, 393],
			[298, 393],
		],
		'#f0bf92',
		2,
	);
}

export function archive(
	ctx: CanvasRenderingContext2D,
	frame: number,
	span: number,
) {
	fill(ctx, '#1e2432');
	const sheen = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
	sheen.addColorStop(0, '#5b49432e');
	sheen.addColorStop(1, '#b099591f');
	ctx.fillStyle = sheen;
	ctx.fillRect(0, 0, WIDTH, HEIGHT);
	const t = ease(Math.min(1, frame / span));
	const years = ['1631', '1632', '1650s', '1983', 'TODAY'];
	const labels = [
		'Dedication',
		'Work begins',
		'The complex takes shape',
		'World Heritage',
		'Conservation',
	];
	const x0 = 162,
		step = 315,
		y = 422;
	line(
		ctx,
		[
			[x0, y],
			[x0 + step * 4, y],
		],
		'#93776b',
		2,
	);
	line(
		ctx,
		[
			[x0, y],
			[x0 + step * 4 * t, y],
		],
		'#edbf8d',
		3,
	);
	years.forEach((year, i) => {
		const x = x0 + step * i;
		const active = ease(Math.min(1, Math.max(0, (t - i * 0.205) * 6)));
		ctx.save();
		ctx.globalAlpha = 0.28 + active * 0.72;
		ctx.translate(0, (1 - active) * 25);
		circle(ctx, x, y, 6.5 + (i === Math.floor(t * 5) ? 4 : 0), '#efc894');
		text(ctx, year, x, y - 46, {size: 64, font: 'serif', align: 'center'});
		text(ctx, labels[i], x, y + 61, {
			size: 18,
			color: '#e0c3ad',
			align: 'center',
		});
		ctx.restore();
	});
	const pathY = 630;
	for (let i = 0; i < 75; i++) {
		const x = 150 + i * 18;
		const h = 9 + Math.abs(noise2D('archive', i * 0.12, t * 0.4)) * 42;
		line(
			ctx,
			[
				[x, pathY - h],
				[x, pathY],
			],
			i % 5 === 0 ? '#b7a38b' : '#77655a',
			i % 5 === 0 ? 2 : 1,
		);
	}
	text(ctx, 'AN ARCHITECTURE THAT OUTLASTED ITS ERA', 800, 695, {
		size: 19,
		color: '#d9b98e',
		align: 'center',
	});
}

export function spectrum(
	ctx: CanvasRenderingContext2D,
	frame: number,
	absolute: number,
	signal: number[][] | null,
) {
	fill(ctx, ink);
	const bg = ctx.createRadialGradient(796, 452, 20, 796, 452, 880);
	bg.addColorStop(0, '#284e56');
	bg.addColorStop(1, '#102337');
	ctx.fillStyle = bg;
	ctx.fillRect(0, 0, WIDTH, HEIGHT);
	const low = signal?.[absolute]?.[1] ?? 0;
	const radius = 151 + low * 1380;
	for (let i = 4; i >= 0; i--) {
		ctx.beginPath();
		ctx.arc(800, 438, radius + i * 24, 0, TAU);
		ctx.strokeStyle = i ? '#72bfbc4f' : '#edcca9';
		ctx.lineWidth = i ? 1.2 : 3.2;
		ctx.stroke();
	}
	for (let i = 0; i < 142; i++) {
		const offset = absolute - 71 + i;
		const amp = signal?.[offset]?.[0] ?? 0;
		const x = 165 + i * 9;
		const height = 8 + amp * 267;
		line(
			ctx,
			[
				[x, 438 - height / 2],
				[x, 438 + height / 2],
			],
			i === 71 ? '#f5cf9b' : '#a6d9ce',
			i === 71 ? 3 : 2,
		);
	}
	const bands = signal?.[absolute]?.slice(1) ?? [0, 0, 0];
	for (const [i, band] of bands.entries()) {
		const x = 644 + i * 112;
		fill(ctx, '#385969', x, 622, 91, 7);
		fill(ctx, '#f2bd8b', x, 622, Math.min(91, band * 3400), 7);
		text(ctx, ['LOW', 'MID', 'HIGH'][i], x, 657, {size: 15, color: '#adcbcc'});
	}
	text(ctx, 'LIVE FROM THE FILM MIX', 800, 248, {
		size: 18,
		color: ice,
		align: 'center',
	});
	text(ctx, (frame / 30).toFixed(1) + 's', 800, 568, {
		size: 19,
		color: '#d9bfaa',
		align: 'center',
	});
}
