import {noise2D} from '@remotion/noise';
import {evolvePath, getLength, getPointAtLength} from '@remotion/paths';
import {makeCircle, makeRect} from '@remotion/shapes';
import {Easing, interpolate, spring} from 'remotion';
import {fullPose, paintMonument} from '../motion/monument-mesh';

type Point = readonly [number, number];
type Ctx = CanvasRenderingContext2D;

const W = 1600;
const H = 900;
const ice = '#a5f7f4';
const pale = '#dff8f4';
const bronze = '#ffb365';
const ruler = '#5d949b';
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const phase = (t: number, a: number, b: number) =>
	interpolate(t, [a, b], [0, 1], {
		extrapolateLeft: 'clamp',
		extrapolateRight: 'clamp',
		easing: Easing.inOut(Easing.cubic),
	});
const rise = (frame: number, start: number, durationInFrames = 51) =>
	spring({
		frame: Math.max(0, frame - start),
		fps: 30,
		durationInFrames,
		config: {mass: 0.76, damping: 22, stiffness: 145},
	});

function poly(
	ctx: Ctx,
	points: readonly Point[],
	fill: string | null,
	stroke: string | null,
	size = 1,
) {
	ctx.beginPath();
	ctx.moveTo(...points[0]);
	for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i]);
	if (fill) {
		ctx.closePath();
		ctx.fillStyle = fill;
		ctx.fill();
	}
	if (stroke) {
		ctx.lineWidth = size;
		ctx.strokeStyle = stroke;
		ctx.stroke();
	}
}

function label(
	ctx: Ctx,
	copy: string,
	x: number,
	y: number,
	size: number,
	color = pale,
	font = 'monospace',
) {
	ctx.font = `${size}px ${font}`;
	ctx.fillStyle = color;
	ctx.textAlign = 'left';
	ctx.textBaseline = 'alphabetic';
	ctx.fillText(copy, x, y);
}

function rect(
	ctx: Ctx,
	color: string,
	x: number,
	y: number,
	w: number,
	h: number,
) {
	ctx.fillStyle = color;
	ctx.fillRect(x, y, w, h);
}

function pulse(ctx: Ctx, x: number, y: number, radius: number, color: string) {
	ctx.beginPath();
	ctx.arc(x, y, radius, 0, Math.PI * 2);
	ctx.fillStyle = color;
	ctx.fill();
}

function backing(ctx: Ctx, frame: number, fog: boolean) {
	const color = ctx.createRadialGradient(1060, 387, 8, 1060, 387, 1080);
	color.addColorStop(0, fog ? '#21455460' : '#133544');
	color.addColorStop(0.59, fog ? '#0a2b3960' : '#08212f');
	color.addColorStop(1, fog ? '#071621c4' : '#06131f');
	ctx.fillStyle = color;
	ctx.fillRect(0, 0, W, H);
	if (fog) return;

	ctx.beginPath();
	for (let x = 65; x < W; x += 38) {
		ctx.moveTo(x, 0);
		ctx.lineTo(x, 774);
	}
	for (let y = (frame * 0.13) % 38; y < 775; y += 38) {
		ctx.moveTo(0, y);
		ctx.lineTo(W, y);
	}
	ctx.strokeStyle = '#73d1d313';
	ctx.lineWidth = 1;
	ctx.stroke();
	for (let i = 0; i < 11; i++) {
		const x = (137 * i + frame * (0.52 + (i % 3) * 0.13)) % W;
		const y =
			112 +
			593 * (0.5 + 0.5 * noise2D('workshop haze', i * 0.37, frame * 0.005));
		pulse(ctx, x, y, 1.5 + (i % 3) * 0.45, '#c6faf64a');
	}
}

function titlePanel(
	ctx: Ctx,
	frame: number,
	detail: string,
	title: readonly [string, string],
	copy: string,
) {
	const enter = rise(frame, 4);
	ctx.save();
	ctx.translate(0, 16 * (1 - enter));
	ctx.globalAlpha = enter;
	label(ctx, detail, 106, 228, 19, bronze);
	poly(
		ctx,
		[
			[108, 247],
			[246 + 70 * enter, 247],
		],
		null,
		'#f2a564',
		1.5,
	);
	label(ctx, title[0], 105, 316, 68, pale, 'Georgia,serif');
	label(ctx, title[1], 105, 388, 68, pale, 'Georgia,serif');
	label(ctx, copy, 108, 430, 17, '#a1c1c7', 'sans-serif');
	ctx.restore();
}

function bracket(ctx: Ctx, a: Point, b: Point, note: string, progress: number) {
	const end: Point = [
		a[0] + (b[0] - a[0]) * progress,
		a[1] + (b[1] - a[1]) * progress,
	];
	poly(ctx, [a, end], null, '#9ce5e6ce', 1.15);
	if (progress < 0.93) return;
	for (const p of [a, b]) {
		poly(
			ctx,
			[
				[p[0] - 7, p[1] - 8],
				[p[0] + 7, p[1] + 8],
			],
			null,
			bronze,
			1.7,
		);
	}
	label(ctx, note, a[0] + 11, a[1] - 13, 16, pale);
}

function construction(ctx: Ctx, frame: number, span: number) {
	backing(ctx, frame, false);
	const t = clamp(frame / span);
	const angle = -0.61 + 1.28 * t + Math.sin(t * Math.PI * 2) * 0.2;
	const origin: Point = [
		1033 + 55 * Math.sin(t * 3.55),
		562 - 37 * Math.sin(t * 4),
	];
	const size = 76 + 16 * Math.sin(t * 4.45);
	const project = (x: number, depth: number, height: number): Point => {
		const side = x * Math.cos(angle) - depth * Math.sin(angle);
		const back = x * Math.sin(angle) + depth * Math.cos(angle);
		return [
			origin[0] + side * size,
			origin[1] + back * size * 0.4 - height * size,
		];
	};
	const floor = [
		project(-5.2, -3.2, 0),
		project(5.2, -3.2, 0),
		project(5.2, 3.2, 0),
		project(-5.2, 3.2, 0),
		project(-5.2, -3.2, 0),
	];
	ctx.save();
	ctx.beginPath();
	ctx.rect(506, 105, 1094, 635);
	ctx.clip();
	ctx.lineJoin = 'round';
	for (let line = -7; line <= 7; line++) {
		poly(ctx, [project(line, -5, 0), project(line, 5, 0)], null, '#64949d35');
		poly(ctx, [project(-6, line, 0), project(6, line, 0)], null, '#64949d35');
	}
	ctx.setLineDash([6, 9]);
	poly(ctx, floor, '#4caab319', '#72d0d879', 1.25);
	ctx.setLineDash([]);
	for (const [x, d] of [
		[-4.7, -2.65],
		[-4.7, 2.65],
		[4.7, -2.65],
		[4.7, 2.65],
	]) {
		const p = project(x, d, 0.07);
		poly(
			ctx,
			[p, project(x, d, 2.75 + 1.15 * Math.sin(t * 5))],
			null,
			'#73d9d68c',
			1,
		);
		pulse(ctx, p[0], p[1], 5, bronze);
	}
	const end = phase(t, 0.58, 0.77);
	if (end < 1) {
		ctx.globalAlpha = 1 - end;
		for (let tier = 0; tier < 4; tier++) {
			const appear = rise(frame, tier * 12 + 5, 68);
			const drop = phase(t, 0.21 + tier * 0.043, 0.63 + tier * 0.044);
			const top =
				0.14 + tier * 0.2 + (2.66 - tier * 0.28) * appear * (1 - drop);
			const lower = top - 0.13;
			const halfX = 5.04 - tier * 0.37;
			const halfD = 2.93 - tier * 0.32;
			const a = project(-halfX, -halfD, top),
				b = project(halfX, -halfD, top);
			const c = project(halfX, halfD, top),
				d = project(-halfX, halfD, top);
			const a2 = project(-halfX, -halfD, lower),
				c2 = project(halfX, halfD, lower);
			const d2 = project(-halfX, halfD, lower);
			poly(ctx, [d, c, c2, d2, d], '#1c505b', '#73c7cd', 1.45);
			poly(ctx, [a, d, d2, a2, a], '#17414f', '#528b99', 1.2);
			poly(
				ctx,
				[a, b, c, d, a],
				tier % 2 === 0 ? '#34777f' : '#266476',
				'#b1f1e9',
				1.9,
			);
			const lineCount = 9;
			for (let j = 1; j < lineCount; j++) {
				const x = -halfX + (2 * halfX * j) / lineCount;
				poly(
					ctx,
					[project(x, -halfD, top), project(x, halfD, top)],
					null,
					'#9debdf42',
					0.85,
				);
			}
		}
	}
	if (end > 0) {
		ctx.globalAlpha = end;
		paintMonument(ctx, {
			angle: angle * 0.57,
			distance: 23 - 4.8 * end,
			elevation: 7.7 + 3 * end,
			targetHeight: 3,
			centerX: origin[0],
			centerY: 429 - 62 * end,
			marble: [214, 246, 234],
			pose: {
				...fullPose,
				terrace: 1,
				walls: rise(frame, span * 0.62),
				dome: rise(frame, span * 0.77),
				towers: rise(frame, span * 0.71),
				detail: rise(frame, span * 0.86),
			},
			wire: true,
		});
	}
	ctx.restore();
	const cut =
		t < 0.55
			? (['The terrace', 'takes shape'] as const)
			: (['Four corners', 'frame the sky'] as const);
	const cardFrame = t < 0.55 ? frame : frame - span * 0.55;
	titlePanel(
		ctx,
		cardFrame,
		t < 0.55 ? 'TERRACE / EXPLODED STUDY' : 'MINARETS / CORNER DATUM',
		cut,
		t < 0.55
			? 'Schematic layers align on one raised platform.'
			: 'The four positions open a frame around the dome.',
	);
	const b = project(-4.6, 2.75, 0.13);
	bracket(
		ctx,
		[542, 680],
		[Math.max(666, b[0]), 680],
		'RAISED PLATFORM',
		phase(t, 0.08, 0.45),
	);
}

const DOME_EDGE =
	'M0 -237 C19 -206 71 -177 116 -151 C209 -98 211 33 146 108 C128 130 108 142 104 165';
const DOME_MIRROR =
	'M0 -237 C-19 -206 -71 -177 -116 -151 C-209 -98 -211 33 -146 108 C-128 130 -108 142 -104 165';
const DOME_LENGTH = getLength(DOME_EDGE);
const CURVE = Array.from({length: 29}, (_, i) => {
	const v = getPointAtLength(DOME_EDGE, (DOME_LENGTH * i) / 28)!;
	return [v.x, v.y] as Point;
});
const DOME_SHAPE =
	DOME_EDGE +
	' L-104 165 C-108 142 -128 130 -146 108 C-211 33 -209 -98 -116 -151 C-71 -177 -19 -206 0 -237 Z';
const TRACER_CIRCLE = makeCircle({radius: 7}).path;
let outline: Path2D | null = null;
let contour: Path2D | null = null;
let tracerCircle: Path2D | null = null;

function dome(ctx: Ctx, frame: number, frames: number) {
	backing(ctx, frame, false);
	const t = clamp(frame / frames);
	const panel = t < 0.59;
	titlePanel(
		ctx,
		t < 0.59 ? frame : frame - frames * 0.59,
		panel ? 'DOME / RADIAL SECTION' : 'DOME / THREE SCALES',
		panel ? ['From a line', 'to a volume'] : ['A form', 'repeated'],
		panel
			? 'Rotate the section to resolve the full shape.'
			: 'The small pavilions echo the central dome.',
	);
	outline ??= new Path2D(DOME_SHAPE);
	contour ??= new Path2D(DOME_EDGE + ' ' + DOME_MIRROR);
	tracerCircle ??= new Path2D(TRACER_CIRCLE);
	const drawing = phase(t, 0.012, 0.34);
	const echo = phase(t, 0.57, 0.83);
	const dx = 1055 + 104 * Math.sin(t * 4.78);
	const dy = 450 + 35 * Math.sin(t * 6);
	const size = 1.23 + 0.4 * Math.sin(t * 4.8);
	const axis = 16 * Math.sin(t * Math.PI * 3);
	ctx.save();
	ctx.translate(dx, dy);
	ctx.rotate(0.043 * Math.sin(t * 6));
	ctx.scale(size, size);
	const body = ctx.createLinearGradient(-180, 0, 180, 0);
	body.addColorStop(0, '#0d35432e');
	body.addColorStop(0.52, '#258d944a');
	body.addColorStop(1, '#83d8c442');
	ctx.fillStyle = body;
	ctx.globalAlpha = drawing;
	ctx.fill(outline);
	for (let i = 0; i < CURVE.length; i++) {
		const [radius, y] = CURVE[i];
		if (i / 28 > drawing || radius < 1) continue;
		ctx.beginPath();
		ctx.ellipse(
			0,
			y,
			radius,
			4.1 + radius * (0.085 + 0.034 * Math.cos(t * 7)),
			(axis * Math.PI) / 1800,
			0,
			Math.PI * 2,
		);
		ctx.strokeStyle = i % 4 === 0 ? '#8de6cfcc' : '#8de6cf50';
		ctx.lineWidth = i % 4 === 0 ? 1.2 : 0.68;
		ctx.stroke();
	}
	for (let i = 0; i < 12; i++) {
		const swing = Math.cos((i * Math.PI) / 12 + t * 2.42);
		const sampled = CURVE.filter((_, j) => j / 28 <= drawing).map(
			([x, y]) => [x * swing, y] as Point,
		);
		if (sampled.length > 1) poly(ctx, sampled, null, '#81d9d05b', 0.72);
	}
	const traced = evolvePath(drawing, DOME_EDGE);
	ctx.setLineDash(traced.strokeDasharray.split(' ').map(Number));
	ctx.lineDashOffset = traced.strokeDashoffset;
	ctx.lineWidth = 2;
	ctx.strokeStyle = ice;
	ctx.stroke(contour);
	ctx.setLineDash([]);
	ctx.lineDashOffset = 0;
	ctx.globalAlpha = 1;
	const point = getPointAtLength(DOME_EDGE, DOME_LENGTH * drawing);
	if (point && drawing > 0.01 && drawing < 0.997) {
		ctx.save();
		ctx.translate(point.x - 7, point.y - 7);
		ctx.fillStyle = bronze;
		ctx.fill(tracerCircle);
		ctx.restore();
	}
	const level = Math.round(phase(t, 0.28, 0.94) * 27);
	const [r, y] = CURVE[level];
	ctx.beginPath();
	ctx.ellipse(0, y, r || 1, Math.max(2, r * 0.16), 0, 0, Math.PI * 2);
	ctx.lineWidth = 2.6;
	ctx.strokeStyle = bronze;
	ctx.stroke();
	poly(
		ctx,
		[
			[r, y],
			[r + 26, y],
			[r + 54, y - 27],
			[r + 93, y - 27],
		],
		null,
		'#ffc882',
		1.1,
	);
	label(ctx, 'SECTION', r + 62, y - 36, 12, bronze);
	ctx.restore();
	if (echo > 0) {
		for (const [n, ox, oy, s] of [
			[0, -310, 180, 0.5],
			[1, 268, 180, 0.43],
		]) {
			const reveal = rise(frame, frames * (0.62 + n * 0.09));
			ctx.save();
			ctx.translate(dx + ox * echo, dy + oy + 60 * (1 - reveal));
			ctx.scale(s * reveal, s * reveal);
			ctx.lineWidth = 3;
			ctx.strokeStyle = ice;
			ctx.globalAlpha = echo * 0.8;
			ctx.stroke(contour);
			for (let row = 6; row < 28; row += 4) {
				const [rad, levelY] = CURVE[row];
				ctx.beginPath();
				ctx.ellipse(0, levelY, rad, rad * 0.12, 0, 0, Math.PI * 2);
				ctx.strokeStyle = '#75cfbc86';
				ctx.stroke();
			}
			ctx.restore();
		}
	}
}

const ROUTE =
	'M0 294 C0 249 0 234 0 199 L0 95 L0 17 C0 -13 0 -42 0 -71 L0 -149 L0 -227';
const ROUTE_LENGTH = getLength(ROUTE);
const GARDEN_BORDER = makeRect({width: 556, height: 622, cornerRadius: 5}).path;
const GARDEN_BED = makeRect({width: 202, height: 154, cornerRadius: 16}).path;
let planBorder: Path2D | null = null;
let gardenBed: Path2D | null = null;
let planRoute: Path2D | null = null;

function garden(ctx: Ctx, frame: number, frames: number) {
	backing(ctx, frame, true);
	const t = clamp(frame / frames);
	const travel = phase(t, 0.06, 0.89);
	const drawn = evolvePath(travel, ROUTE);
	planBorder ??= new Path2D(GARDEN_BORDER);
	gardenBed ??= new Path2D(GARDEN_BED);
	planRoute ??= new Path2D(ROUTE);
	const angle = -0.21 + 0.39 * phase(t, 0, 0.52) - 0.3 * phase(t, 0.56, 1);
	const zoom = 0.74 + 0.39 * phase(t, 0.14, 0.57) - 0.31 * phase(t, 0.62, 1);
	const bank = ctx.createLinearGradient(480, 90, 1400, 760);
	bank.addColorStop(0, '#00121e9e');
	bank.addColorStop(0.55, '#104454bf');
	bank.addColorStop(1, '#051925b0');
	ctx.save();
	ctx.beginPath();
	ctx.rect(497, 94, 1103, 648);
	ctx.clip();
	ctx.translate(
		1080 + 105 * Math.sin(t * 5),
		432 + 42 * phase(t, 0.29, 0.63) - 14 * phase(t, 0.7, 1),
	);
	ctx.rotate(angle);
	ctx.scale(zoom, zoom * (0.82 + 0.2 * phase(t, 0, 0.5)));
	ctx.save();
	ctx.translate(-278, -303);
	ctx.fillStyle = bank;
	ctx.fill(planBorder);
	ctx.strokeStyle = '#9ff8e6';
	ctx.lineWidth = 2;
	ctx.stroke(planBorder);
	ctx.restore();
	const river = ctx.createLinearGradient(0, -394, 0, -287);
	river.addColorStop(0, '#163e54');
	river.addColorStop(1, '#176d83');
	ctx.beginPath();
	ctx.moveTo(-381, -363);
	ctx.bezierCurveTo(-248, -322, -120, -403, 42, -367);
	ctx.bezierCurveTo(207, -328, 283, -389, 384, -361);
	ctx.lineTo(384, -295);
	ctx.bezierCurveTo(283, -322, 207, -263, 42, -300);
	ctx.bezierCurveTo(-120, -331, -248, -267, -381, -295);
	ctx.closePath();
	ctx.fillStyle = river;
	ctx.fill();
	ctx.strokeStyle = '#5be6dfbd';
	ctx.lineWidth = 1.55;
	ctx.stroke();
	for (let i = 0; i < 12; i++) {
		const x = ((i * 85 + frame * (0.6 + (i % 4) * 0.2)) % 748) - 367;
		const y = -323 + 12 * Math.sin(x * 0.008) + (i % 4) * 10;
		poly(
			ctx,
			[
				[x, y - 1],
				[x + 24 + (i % 5) * 4, y],
			],
			null,
			'#b9fbf577',
			0.9,
		);
	}
	label(ctx, 'YAMUNA', -45, -375, 18, ice);
	for (let bed = 0; bed < 4; bed++) {
		const x = bed % 2 ? 40 : -242;
		const y = bed > 1 ? 106 : -94;
		const spread = rise(frame, 9 + bed * 13);
		ctx.save();
		ctx.translate(x + 101, y + 77);
		ctx.scale(spread, spread);
		ctx.translate(-101, -77);
		const turf = ctx.createLinearGradient(0, 0, 202, 154);
		turf.addColorStop(0, '#2f6a59');
		turf.addColorStop(1, '#155562');
		ctx.fillStyle = turf;
		ctx.fill(gardenBed);
		ctx.lineWidth = 1.5;
		ctx.strokeStyle = '#83cbad';
		ctx.stroke(gardenBed);
		for (let row = 0; row < 4; row++)
			for (let col = 0; col < 6; col++) {
				const cx = 22 + col * 31.5,
					cy = 22 + row * 36;
				pulse(ctx, cx, cy, 6, '#285841');
				pulse(ctx, cx - 1.7, cy - 1.5, 4.3, '#79a478');
			}
		ctx.restore();
	}
	rect(ctx, '#75c8ba', -255, 80, 510, 9);
	rect(ctx, '#67bcb8', -12, -137, 24, 433);
	rect(ctx, '#296c7a', -8, -137, 16, 433);
	rect(ctx, '#bed3bc', -99, -260, 198, 114);
	rect(ctx, '#5fa6a2', -65, -244, 130, 79);
	rect(ctx, '#e9bf85', -48, -231, 96, 52);
	for (const x of [-83, 83])
		for (const y of [-246, -163]) pulse(ctx, x, y, 6, bronze);
	ctx.setLineDash(drawn.strokeDasharray.split(' ').map(Number));
	ctx.lineDashOffset = drawn.strokeDashoffset;
	ctx.strokeStyle = bronze;
	ctx.lineWidth = 5.5;
	ctx.stroke(planRoute);
	ctx.setLineDash([]);
	ctx.lineDashOffset = 0;
	const position = getPointAtLength(ROUTE, ROUTE_LENGTH * travel);
	if (position) {
		const {x, y} = position;
		pulse(ctx, x, y, 23 + 7 * Math.sin(frame * 0.17), '#ffd59747');
		pulse(ctx, x, y, 8, '#ffe7c2');
		poly(
			ctx,
			[
				[x + 9, y],
				[x + 65, y],
				[x + 97, y - 25],
			],
			null,
			'#ffe4bc',
			1.15,
		);
		label(ctx, 'AXIS', x + 66, y - 33, 13, pale);
	}
	ctx.restore();
	const panel = t < 0.62;
	titlePanel(
		ctx,
		panel ? frame : frame - 0.62 * frames,
		panel ? 'GARDEN / APPROACH' : 'PLAN / RIVERFRONT',
		panel ? ['Follow the', 'water axis'] : ['An axis ends', 'at a river'],
		panel
			? 'The water channel divides the central walk.'
			: 'Four garden quarters lead to the north terrace.',
	);
	bracket(
		ctx,
		[107, 572],
		[430, 572],
		panel ? 'SOUTH GATE / YAMUNA' : 'FOUR GARDEN QUARTERS',
		phase(t, 0.03, 0.27),
	);
}

/** Schematic visualizations of the terrace, dome and garden. */
export function paintSchematics(
	ctx: Ctx,
	frame: number,
	frames: number,
	chapter: number,
) {
	ctx.save();
	if (chapter === 2) construction(ctx, frame, frames);
	else if (chapter === 3) dome(ctx, frame, frames);
	else if (chapter === 4) garden(ctx, frame, frames);
	ctx.restore();
}
