import {noise2D} from '@remotion/noise';
import {
	evolvePath,
	getLength,
	getPointAtLength,
	interpolatePath,
} from '@remotion/paths';
import {makeSpark} from '@remotion/shapes';
import {Easing, interpolateColors, spring} from 'remotion';
import {paintSpectrum} from './ornament-spectrum';

const width = 1600;
const height = 900;
const linearRange = (v: number) => Math.max(0, Math.min(1, v));
const ease = Easing.inOut(Easing.cubic);
const tau = Math.PI * 2;
const ivory = '#f3e4cd';
const cyan = '#82dee0';

const petalPoint = 'M0 40 C-56 12 -52 -29 0 -100 C48 -29 55 12 0 40 Z';
const petalBell =
	'M0 40 C-67 7 -54 -47 -16 -78 C-9 -82 -4 -98 0 -107 C8 -91 13 -83 21 -76 C56 -43 60 6 0 40 Z';
const filament =
	'M-427 260 C-411 127 -316 91 -228 109 C-118 132 -111 84 -89 37 C-49 -35 -135 -188 -21 -239 C71 -282 123 -220 132 -173 C153 -57 292 -68 379 -35';
const wireLength = getLength(filament);
const signalTravel = Array.from({length: 121}, (_, i) =>
	getPointAtLength(filament, (i * wireLength) / 120),
);
const shapeControl = makeSpark({
	width: 82,
	height: 82,
	edgeRoundness: 0.52,
	cornerRadius: 1.3,
}).path;
const cachedPetals = new Map<number, Path2D>();
let spark: Path2D | null = null;
let filamentPath: Path2D | null = null;
let mineral: HTMLCanvasElement | null = null;

const petals = [
	['#2a382f', '#51a283', '#9fd0a4', '#669185'],
	['#382121', '#8a5148', '#bd7764', '#b98c77'],
	['#172c2d', '#387a75', '#8fccbc', '#82bfb1'],
	['#693c29', '#ce8a51', '#f0bd76', '#e6bd82'],
];

function fill(
	ctx: CanvasRenderingContext2D,
	brush: string | CanvasGradient | CanvasPattern,
) {
	ctx.fillStyle = brush;
	ctx.fillRect(0, 0, width, height);
}

function line(
	ctx: CanvasRenderingContext2D,
	points: ReadonlyArray<readonly [number, number]>,
	color: string,
	thickness = 1,
) {
	ctx.beginPath();
	points.forEach(([x, y], i) =>
		i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y),
	);
	ctx.lineWidth = thickness;
	ctx.strokeStyle = color;
	ctx.stroke();
}

function circle(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	radius: number,
	color: string | CanvasGradient,
) {
	ctx.beginPath();
	ctx.arc(x, y, radius, 0, tau);
	ctx.fillStyle = color;
	ctx.fill();
}

function label(
	ctx: CanvasRenderingContext2D,
	text: string,
	x: number,
	y: number,
	color: string,
	size = 15,
) {
	ctx.font = `600 ${size}px sans-serif`;
	ctx.textAlign = 'left';
	ctx.fillStyle = color;
	ctx.fillText(text, x, y);
}

function mineralSurface() {
	if (mineral) return mineral;
	const tile = document.createElement('canvas');
	tile.width = 820;
	tile.height = 540;
	const ctx = tile.getContext('2d');
	if (!ctx) throw new Error('Could not create the inlay stone surface.');
	const image = ctx.createImageData(tile.width, tile.height);
	for (let y = 0; y < tile.height; y++) {
		for (let x = 0; x < tile.width; x++) {
			const phase =
				x * 0.024 +
				y * 0.028 +
				noise2D('director-mineral', x * 0.006, y * 0.006) * 6.3;
			const cloud =
				noise2D('director-mineral', x * 0.026, y * 0.027) +
				noise2D('director-fine', x * 0.08, y * 0.085) * 0.4;
			const vein = Math.pow(1 - Math.abs(Math.sin(phase)), 16);
			const grit = ((x * 1693 + y * 36731) % 73) / 73;
			const light = 192 + 21 * cloud - 32 * vein + 6 * grit;
			const offset = 4 * (y * tile.width + x);
			image.data[offset] = light + 14;
			image.data[offset + 1] = light + 4;
			image.data[offset + 2] = light - 11;
			image.data[offset + 3] = 255;
		}
	}
	ctx.putImageData(image, 0, 0);
	mineral = tile;
	return tile;
}

function petalPath(value: number) {
	const step = Math.round(60 * linearRange(value));
	const existing = cachedPetals.get(step);
	if (existing) return existing;
	const next = new Path2D(interpolatePath(step / 60, petalPoint, petalBell));
	cachedPetals.set(step, next);
	return next;
}

function gem(
	ctx: CanvasRenderingContext2D,
	shape: Path2D,
	tone: number,
	gleam: number,
) {
	const [deep, body, bevel, specular] = petals[tone % petals.length];
	ctx.translate(0, 3);
	ctx.fillStyle = '#21171975';
	ctx.fill(shape);
	ctx.translate(0, -3);
	const light = ctx.createLinearGradient(-57 + gleam, -49, 52 + gleam, 42);
	light.addColorStop(0, deep);
	light.addColorStop(0.38, body);
	light.addColorStop(0.47, bevel);
	light.addColorStop(0.53, body);
	light.addColorStop(1, deep);
	ctx.fillStyle = light;
	ctx.fill(shape);
	ctx.lineWidth = 0.9;
	ctx.strokeStyle = specular;
	ctx.stroke(shape);
	ctx.save();
	ctx.clip(shape);
	const grain = ctx.createLinearGradient(-20, -100, 50, 45);
	grain.addColorStop(0, '#234f4800');
	grain.addColorStop(0.6, '#102a2b70');
	grain.addColorStop(1, '#1d302000');
	ctx.fillStyle = grain;
	ctx.fillRect(-75, -112, 150, 160);
	ctx.beginPath();
	ctx.moveTo(-17, 27);
	ctx.quadraticCurveTo(19, -8, -6, -67);
	ctx.strokeStyle = '#e1d9b149';
	ctx.lineWidth = 1.55;
	ctx.stroke();
	ctx.restore();
}

function inlay(ctx: CanvasRenderingContext2D, frame: number, frames: number) {
	const progress = linearRange(frame / frames);
	const sweep = ease(linearRange((progress - 0.19) / 0.62));
	const angle = 0.21 - 0.46 * sweep;
	const zoom =
		1.16 +
		1.38 * (1 - ease(linearRange(progress / 0.65))) +
		Math.sin(progress * Math.PI) * 0.18;
	const centerX = 1030 - 198 * sweep;
	const centerY = 445 + Math.sin(progress * Math.PI) * 23;

	fill(ctx, '#251b1b');
	ctx.save();
	ctx.translate(800, 450);
	ctx.rotate(angle * 0.54);
	const stone = mineralSurface();
	ctx.drawImage(stone, -1120 + 124 * sweep, -670, 2240, 1370);
	ctx.restore();

	const optical = ctx.createLinearGradient(110, 50, 1380, 812);
	optical.addColorStop(0, '#041b21ec');
	optical.addColorStop(0.35, '#1d2b31bb');
	optical.addColorStop(0.56, '#98794e26');
	optical.addColorStop(0.69, '#d2ab6f66');
	optical.addColorStop(1, '#10232bc9');
	fill(ctx, optical);
	const vignette = ctx.createRadialGradient(
		centerX,
		centerY,
		117,
		800,
		420,
		880,
	);
	vignette.addColorStop(0, '#120c0b00');
	vignette.addColorStop(0.68, '#130e1723');
	vignette.addColorStop(1, '#0b161de7');
	fill(ctx, vignette);

	ctx.save();
	ctx.translate(centerX, centerY);
	ctx.rotate(angle);
	ctx.scale(zoom, zoom);
	const contourAmount = linearRange((progress - 0.05) * 2.65);
	const contour = evolvePath(contourAmount, filament);
	const shape = petalPath(
		0.27 + 0.47 * (0.5 + 0.5 * Math.sin(progress * tau * 1.18)),
	);
	filamentPath ??= new Path2D(filament);
	ctx.setLineDash(contour.strokeDasharray.split(' ').map(Number));
	ctx.lineDashOffset = contour.strokeDashoffset;
	ctx.strokeStyle = '#233434';
	ctx.lineWidth = 3.5;
	ctx.stroke(filamentPath);
	ctx.strokeStyle = '#fae0ae93';
	ctx.lineWidth = 1.05;
	ctx.stroke(filamentPath);
	ctx.setLineDash([]);
	ctx.lineDashOffset = 0;

	for (let i = 0; i < 5; i++) {
		const pos = signalTravel[11 + i * 23];
		if (!pos) continue;
		const arrive = spring({
			frame: frame - 32 - i * 16,
			fps: 30,
			durationInFrames: 74,
			config: {damping: 20},
		});
		ctx.save();
		ctx.globalAlpha = linearRange(arrive) * 0.85;
		ctx.translate(pos.x, pos.y);
		ctx.rotate((i % 2 ? -1 : 1) * (1.1 + (1 - arrive) * 0.45));
		ctx.scale(0.55 * arrive, 0.59 * arrive);
		gem(ctx, shape, (i + 2) % 4, 24 * Math.sin(frame * 0.029 + i));
		ctx.restore();
	}

	const flowerTurn = -0.46 * Math.sin(progress * Math.PI);
	for (let ring = 0; ring < 3; ring++) {
		const count = 8 - ring;
		ctx.save();
		ctx.rotate(flowerTurn + ring * 0.23);
		for (let i = 0; i < count; i++) {
			const local = frame - 10 - i * 4 - ring * 31;
			const enter = spring({
				fps: 30,
				frame: local,
				durationInFrames: 69,
				config: {damping: 19, mass: 0.85},
			});
			const pulse = Math.sin(frame * 0.034 + i * 0.79) * (3 + ring * 2);
			ctx.save();
			ctx.rotate(i * (tau / count) - (1 - enter) * 0.57);
			ctx.translate(0, -124 + ring * 41 + (1 - enter) * 118 + pulse);
			ctx.scale(1.04 - ring * 0.21, 1.17 - ring * 0.3);
			ctx.globalAlpha = linearRange(enter);
			gem(
				ctx,
				shape,
				ring === 2 ? 3 : (i + ring) % 3,
				Math.sin(frame * 0.024 + i * 0.52) * 37,
			);
			ctx.restore();
		}
		ctx.restore();
	}
	spark ??= new Path2D(shapeControl);
	circle(ctx, 0, 0, 31, '#242629');
	ctx.save();
	ctx.rotate(-frame * 0.008);
	ctx.translate(-41, -41);
	ctx.fillStyle = '#c69b5d';
	ctx.fill(spark);
	ctx.strokeStyle = '#f9d597';
	ctx.lineWidth = 1.3;
	ctx.stroke(spark);
	ctx.restore();
	circle(ctx, 0, 0, 7.5, '#ffdfaa');
	ctx.restore();

	const highlight = ctx.createRadialGradient(
		centerX + Math.cos(progress * tau) * 275,
		centerY - 85,
		47,
		centerX,
		centerY - 82,
		500,
	);
	highlight.addColorStop(0, '#ffb87512');
	highlight.addColorStop(0.52, '#f3d28b03');
	highlight.addColorStop(1, '#f3d28b00');
	fill(ctx, highlight);

	const indexFade = ease(linearRange((progress - 0.25) / 0.17));
	ctx.save();
	ctx.globalAlpha = indexFade;
	label(ctx, 'STONE INLAY', 135, 290, '#e1c3a0', 16);
	line(
		ctx,
		[
			[135, 313],
			[292, 313],
		],
		'#d3ab78a6',
		1.2,
	);
	ctx.textAlign = 'left';
	ctx.font = 'italic 400 55px Georgia, serif';
	ctx.fillStyle = ivory;
	ctx.fillText('Color cut', 130, 391);
	ctx.fillText('into marble', 130, 453);
	ctx.restore();

	for (let i = 0; i < 18; i++) {
		const x = ((i * 151.83 + frame * (0.28 + (i % 3) * 0.16)) % 1382) + 109;
		const y = 130 + ((i * 99.65) % 530) + 10 * Math.sin(frame * 0.028 + i);
		circle(ctx, x, y, 0.55 + (i % 3) * 0.43, '#ffe2b663');
	}
}

const ages = [
	{
		date: '1630s',
		caption: 'Work begins in Agra',
		note: 'MUGHAL ENSEMBLE',
		color: '#f2a870',
		tone: '#673828',
	},
	{
		date: '1983',
		caption: 'Inscribed on the World Heritage List',
		note: 'UNESCO',
		color: '#85e0dd',
		tone: '#23525a',
	},
	{
		date: 'Today',
		caption: 'Conserving stone and garden',
		note: 'PRESERVATION',
		color: '#d9c899',
		tone: '#525043',
	},
];
const archOutline =
	'M-165 114 L-165 4 C-165 -62 -92 -97 0 -203 C92 -97 165 -62 165 4 L165 114 Z';
let archShape: Path2D | null = null;

function portal(
	ctx: CanvasRenderingContext2D,
	color: string,
	elapsed: number,
	index: number,
) {
	archShape ??= new Path2D(archOutline);
	const zoom =
		1.03 + 0.027 * elapsed + 0.048 * Math.sin(elapsed * 0.85 + index);
	ctx.save();
	ctx.translate(1190, 457);
	ctx.rotate((index - 1) * 0.09 + Math.cos(elapsed * 0.83) * 0.027);
	for (let i = 7; i >= 0; i--) {
		ctx.save();
		const current = zoom + i * 0.23;
		ctx.translate(-i * (18 + 2.5 * elapsed), i * 8);
		ctx.scale(current, current * 0.95);
		ctx.fillStyle = i % 2 ? '#03172143' : '#09242c3a';
		ctx.fill(archShape);
		ctx.strokeStyle = color;
		ctx.globalAlpha = 0.55 - i * 0.049;
		ctx.lineWidth = Math.max(0.75, 2.2 - i * 0.24);
		ctx.stroke(archShape);
		ctx.restore();
	}
	ctx.restore();
}

function archive(ctx: CanvasRenderingContext2D, frame: number, frames: number) {
	const progress = linearRange(frame / frames);
	const seconds = frame / 30;
	const landmarkOne = 0.343;
	const landmarkTwo = 0.691;
	const era = progress >= landmarkTwo ? 2 : progress >= landmarkOne ? 1 : 0;
	const first = era === 2 ? landmarkTwo : era === 1 ? landmarkOne : 0;
	const last = era === 2 ? 1 : era === 1 ? landmarkTwo : landmarkOne;
	const into = (progress - first) / (last - first);
	const blend = ease(linearRange(into * 5));
	const outgoing = Math.max(0, era - 1);
	const accent = interpolateColors(
		blend,
		[0, 1],
		[ages[outgoing].color, ages[era].color],
	);
	const accentBackdrop = interpolateColors(
		blend,
		[0, 1],
		[ages[outgoing].tone, ages[era].tone],
	);

	fill(ctx, '#071720');
	const radiance = ctx.createRadialGradient(
		1160 - 70 * Math.cos(seconds * 0.43),
		381,
		73,
		1050,
		435,
		1040,
	);
	radiance.addColorStop(0, accentBackdrop);
	radiance.addColorStop(0.66, '#111d29');
	radiance.addColorStop(1, '#071620');
	fill(ctx, radiance);

	ctx.save();
	for (let track = 0; track < 13; track++) {
		const beam = ((track * 198 + frame * (0.75 + track * 0.034)) % 1940) - 170;
		const fall = Math.min(440, 125 + beam * 0.22);
		line(
			ctx,
			[
				[beam, 102],
				[beam - fall, 780],
			],
			'rgba(195,213,199,.065)',
			track % 4 === 0 ? 2.9 : 0.9,
		);
		line(
			ctx,
			[
				[beam + 19, 133],
				[beam + 19 - fall, 715],
			],
			'rgba(195,213,199,.031)',
			5.5,
		);
	}
	portal(ctx, accent, seconds, era);

	const cameraShutter = (Math.sin(seconds * 0.85) * 0.5 + 0.5) * 460;
	const grad = ctx.createLinearGradient(
		930 - cameraShutter,
		0,
		1720 - cameraShutter,
		0,
	);
	grad.addColorStop(0, '#0c171700');
	grad.addColorStop(0.55, '#191c1757');
	grad.addColorStop(0.63, '#c9ae711e');
	grad.addColorStop(1, '#03212c00');
	fill(ctx, grad);

	const ramp = spring({
		fps: 30,
		frame: into * (last - first) * frames,
		durationInFrames: 29,
		config: {damping: 24},
	});
	const widthSweep = 450 * linearRange(into);
	ctx.save();
	ctx.beginPath();
	ctx.rect(110, 210, 822, 377);
	ctx.clip();
	ctx.translate(0, 70 * (1 - ramp));
	ctx.globalAlpha = 0.42 + 0.58 * linearRange(ramp);
	ctx.textAlign = 'left';
	ctx.font =
		era === 2 ? '400 184px Georgia, serif' : '400 225px Georgia, serif';
	ctx.fillStyle = ivory;
	ctx.fillText(ages[era].date, 116, 471);
	ctx.restore();
	line(
		ctx,
		[
			[129, 530],
			[665, 530],
		],
		'#d3a58353',
		1,
	);
	line(
		ctx,
		[
			[129, 530],
			[129 + Math.max(28, widthSweep), 530],
		],
		accent,
		2.4,
	);
	label(ctx, ages[era].note, 132, 285, accent, 18);
	label(ctx, ages[era].caption, 130, 570, '#e5dbcc', 23);

	const railStart = 131;
	const railRange = 617;
	line(
		ctx,
		[
			[railStart, 655],
			[railStart + railRange, 655],
		],
		'#9b928e5d',
		1.2,
	);
	for (let i = 0; i < 63; i++) {
		const x = railStart + (i * railRange) / 62;
		const marker = i % 9 === 0;
		const shimmer =
			1 +
			(noise2D('directed-history', i * 0.36, seconds * 0.33) + 1) *
				(x < railStart + progress * railRange ? 5.9 : 2);
		line(
			ctx,
			[
				[x, 655 + (marker ? 14 : 5) + shimmer],
				[x, 656],
			],
			x <= railStart + progress * railRange ? accent : '#b8cbc254',
			marker ? 2.1 : 1,
		);
	}
	const railDot = railStart + progress * railRange;
	circle(ctx, railDot, 655, 9 + 2 * Math.sin(seconds * 5), '#fce5b12b');
	circle(ctx, railDot, 655, 3.5, ivory);
	ctx.restore();

	const transition = Math.max(0, 1 - into * 11);
	if (era > 0 && transition > 0) {
		const x = -240 + (1 - transition) * 1810;
		const band = ctx.createLinearGradient(x - 290, 460, x + 330, 390);
		band.addColorStop(0, '#ffe8bf00');
		band.addColorStop(0.45, '#fa9c435a');
		band.addColorStop(0.55, '#fffddda3');
		band.addColorStop(1, '#7ff8ef00');
		fill(ctx, band);
	}
}

export function paintOrnament(
	ctx: CanvasRenderingContext2D,
	frame: number,
	frames: number,
	chapter: number,
	absoluteFrame: number,
	signal: number[][] | null,
) {
	ctx.save();
	if (chapter === 6) {
		inlay(ctx, frame, frames);
	} else if (chapter === 8) {
		archive(ctx, frame, frames);
	} else {
		paintSpectrum(ctx, frame, frames, absoluteFrame, signal);
	}
	ctx.restore();
}
