import {Matrix4, PerspectiveCamera} from 'three';

type Vertex = readonly [x: number, y: number, z: number];
type Marble = readonly [red: number, green: number, blue: number];
type Stage = 'terrace' | 'walls' | 'dome' | 'towers' | 'detail';
type Surface = {
	verts: Vertex[];
	shade: number;
	stage: Stage;
	base: number;
	pigment: 'marble' | 'recess' | 'bronze';
};
type Face = Surface & {details: Surface[]};
type Pose = Record<Stage, number>;
type Pixel = {x: number; y: number; z: number};

const faces: Face[] = [];
const add = (
	verts: Vertex[],
	shade: number,
	stage: Stage,
	base: number,
	pigment: Face['pigment'] = 'marble',
) => {
	const face: Face = {verts, shade, stage, base, pigment, details: []};
	faces.push(face);
	return face;
};

function box(
	x: number,
	z: number,
	width: number,
	depth: number,
	low: number,
	high: number,
	stage: Stage,
) {
	const a = x - width / 2,
		b = x + width / 2,
		c = z - depth / 2,
		d = z + depth / 2;
	const front = add(
		[
			[a, low, d],
			[b, low, d],
			[b, high, d],
			[a, high, d],
		],
		1,
		stage,
		low,
	);
	add(
		[
			[b, low, c],
			[a, low, c],
			[a, high, c],
			[b, high, c],
		],
		0.73,
		stage,
		low,
	);
	add(
		[
			[a, low, c],
			[a, low, d],
			[a, high, d],
			[a, high, c],
		],
		0.8,
		stage,
		low,
	);
	add(
		[
			[b, low, d],
			[b, low, c],
			[b, high, c],
			[b, high, d],
		],
		0.68,
		stage,
		low,
	);
	add(
		[
			[a, high, d],
			[b, high, d],
			[b, high, c],
			[a, high, c],
		],
		1.09,
		stage,
		low,
	);
	return front;
}

function lathe(
	x: number,
	z: number,
	base: number,
	profile: readonly (readonly [number, number])[],
	stage: Stage,
	radials: number,
	pigment: Face['pigment'] = 'marble',
) {
	const rings = profile.map(([y, r]) =>
		Array.from({length: radials}, (_, i): Vertex => {
			const angle = (i * 2 * Math.PI) / radials;
			return [x + Math.cos(angle) * r, base + y, z + Math.sin(angle) * r];
		}),
	);
	for (let i = 0; i < radials; i++) {
		const next = (i + 1) % radials;
		const light =
			0.8 + 0.23 * Math.cos(((i + 0.5) * 2 * Math.PI) / radials - 2.08);
		for (let y = 1; y < rings.length; y++) {
			add(
				[rings[y - 1][i], rings[y][i], rings[y][next], rings[y - 1][next]],
				light + y * 0.012,
				stage,
				base,
				pigment,
			);
		}
	}
}

const domeProfile = [
	[0, 0.7],
	[0.14, 0.7],
	[0.22, 0.79],
	[0.4, 0.99],
	[0.62, 1.13],
	[0.87, 1.17],
	[1.12, 1.11],
	[1.37, 0.93],
	[1.61, 0.66],
	[1.86, 0.34],
	[2.06, 0.12],
	[2.18, 0.015],
] as const;

function dome(x: number, z: number, y: number, scale: number, radials: number) {
	lathe(
		x,
		z,
		y,
		domeProfile.map(([h, r]) => [h * scale, r * scale]),
		'dome',
		radials,
	);
	lathe(
		x,
		z,
		y + scale * 2.03,
		[
			[0, 0.04 * scale],
			[0.36 * scale, 0.03 * scale],
			[0.55 * scale, 0],
		],
		'dome',
		8,
		'bronze',
	);
}

function arch(
	host: Face,
	x: number,
	z: number,
	y: number,
	width: number,
	height: number,
	depth: number,
	pigment: Surface['pigment'] = 'recess',
) {
	const points: Vertex[] = [
		[x - width / 2, y, z],
		[x + width / 2, y, z],
		[x + width / 2, y + height * 0.5, z],
	];
	for (let i = 0; i <= 14; i++) {
		const t = i / 14;
		points.push([
			x + (Math.cos(t * Math.PI) * width) / 2,
			y + height * (0.5 + 0.5 * Math.sin(t * Math.PI) ** 0.68),
			z,
		]);
	}
	points.push([x - width / 2, y, z]);
	host.details.push({
		verts: points,
		shade: depth,
		stage: 'detail',
		base: y,
		pigment,
	});
}

box(0, 0, 12.15, 8.4, 0, 0.3, 'terrace');
box(0, 0, 11.83, 8.1, 0.3, 0.56, 'terrace');
box(0, 0, 11.55, 7.83, 0.56, 0.66, 'terrace');
const facade = box(0, 0, 6.83, 4.22, 0.66, 3.33, 'walls');
box(0, 0, 6.98, 4.38, 3.25, 3.43, 'walls');
const central = box(0, 2.12, 2.67, 0.6, 0.66, 3.47, 'walls');
box(0, 2.43, 2.83, 0.12, 3.39, 3.57, 'walls');
lathe(
	0,
	0,
	3.44,
	[
		[0, 0.84],
		[0.1, 0.86],
		[0.36, 0.84],
	],
	'dome',
	24,
);
dome(0, 0, 3.76, 1.45, 30);
for (const x of [-2.3, 2.3]) {
	for (const z of [-1.2, 1.2]) {
		box(x, z, 0.85, 0.85, 3.42, 3.76, 'walls');
		dome(x, z, 3.75, 0.54, 14);
	}
}
arch(central, 0, 2.425, 0.74, 2.13, 2.52, 0.63, 'bronze');
arch(central, 0, 2.425, 0.75, 1.92, 2.41, 0.81, 'marble');
arch(central, 0, 2.425, 0.78, 1.72, 2.27, 0.54);
arch(central, 0, 2.425, 0.79, 0.86, 1.56, 0.73);
for (const x of [-2.73, -1.83, 1.83, 2.73]) {
	arch(facade, x, 2.111, 0.79, 0.64, 1.02, 0.74, 'bronze');
	arch(facade, x, 2.111, 0.8, 0.55, 0.96, 0.62);
	arch(facade, x, 2.111, 1.97, 0.61, 0.95, 0.74, 'bronze');
	arch(facade, x, 2.111, 1.98, 0.52, 0.87, 0.8);
}
for (const x of [-2.78, -1.83, 1.83, 2.78]) {
	for (let row = 0; row < 2; row++) {
		const y = 1.88 + row * 1.09;
		facade.details.push({
			verts: [
				[x - 0.31, y, 2.111],
				[x + 0.31, y, 2.111],
				[x + 0.31, y + 0.045, 2.111],
				[x - 0.31, y + 0.045, 2.111],
			],
			stage: 'detail',
			base: y,
			shade: 0.84,
			pigment: 'bronze',
		});
	}
}
for (const x of [-5.22, 5.22]) {
	for (const z of [-3.28, 3.28]) {
		lathe(
			x,
			z,
			0.63,
			[
				[0, 0.32],
				[0.25, 0.32],
				[0.31, 0.24],
				[1.43, 0.2],
				[2.81, 0.17],
				[4.13, 0.135],
			],
			'towers',
			14,
		);
		for (const [h, r] of [
			[1.48, 0.265],
			[2.85, 0.227],
			[4.12, 0.196],
		]) {
			lathe(
				x,
				z,
				0.63 + h,
				[
					[0, r - 0.04],
					[0.075, r],
					[0.15, r],
					[0.18, r - 0.04],
				],
				'towers',
				14,
			);
		}
		lathe(
			x,
			z,
			4.82,
			[
				[0, 0.125],
				[0.21, 0.125],
				[0.24, 0.225],
				[0.34, 0.17],
				[0.47, 0.08],
				[0.51, 0.005],
			],
			'towers',
			14,
		);
	}
}

export const fullPose: Pose = {
	terrace: 1,
	walls: 1,
	towers: 1,
	dome: 1,
	detail: 1,
};

export function paintMonument(
	ctx: CanvasRenderingContext2D,
	{
		angle,
		distance,
		elevation,
		targetHeight,
		centerX,
		centerY,
		marble,
		pose,
		wire,
	}: {
		angle: number;
		distance: number;
		elevation: number;
		targetHeight: number;
		centerX: number;
		centerY: number;
		marble: Marble;
		pose: Pose;
		wire: boolean;
	},
) {
	const camera = new PerspectiveCamera(34, 16 / 9, 0.1, 140);
	camera.position.set(
		Math.sin(angle) * distance,
		elevation,
		Math.cos(angle) * distance,
	);
	camera.lookAt(0, targetHeight, 0);
	camera.updateMatrixWorld();
	const matrix = new Matrix4().multiplyMatrices(
		camera.projectionMatrix,
		camera.matrixWorldInverse,
	).elements;
	const project = ([x, y, z]: Vertex): Pixel => {
		const reciprocal =
			1 / (matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15]);
		return {
			x:
				centerX +
				800 *
					(matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12]) *
					reciprocal,
			y:
				centerY -
				450 *
					(matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13]) *
					reciprocal,
			z: reciprocal,
		};
	};
	const painted = faces
		.flatMap((face) => {
			const build = pose[face.stage];
			if (build < 0.018) return [];
			const verts = face.verts.map(([x, y, z]) =>
				project([x, face.base + (y - face.base) * build, z]),
			);
			const depth = verts.reduce((sum, p) => sum + p.z, 0) / verts.length;
			return [{...face, verts, depth}];
		})
		.sort((a, b) => a.depth - b.depth);
	ctx.lineJoin = 'round';
	const draw = (
		face: Pick<Surface, 'stage' | 'pigment' | 'shade'>,
		v: Pixel[],
	) => {
		ctx.beginPath();
		ctx.moveTo(v[0].x, v[0].y);
		for (let i = 1; i < v.length; i++) ctx.lineTo(v[i].x, v[i].y);
		ctx.closePath();
		if (wire) {
			ctx.fillStyle = face.pigment === 'recess' ? '#163441' : '#11303d';
			ctx.strokeStyle = face.stage === 'dome' ? '#7bdcd9' : '#3f8894';
			ctx.lineWidth = 1.15;
		} else {
			const [r, g, b] = face.pigment === 'bronze' ? [199, 150, 77] : marble;
			ctx.fillStyle =
				face.pigment === 'recess'
					? `rgb(${r * face.shade * 0.25} ${g * face.shade * 0.29} ${b * face.shade * 0.34})`
					: `rgb(${r * face.shade} ${g * face.shade} ${b * face.shade})`;
			ctx.strokeStyle = ctx.fillStyle;
			ctx.lineWidth = 0.7;
		}
		ctx.stroke();
		ctx.fill();
	};
	for (const face of painted) {
		draw(face, face.verts);
		const visibility = pose.detail;
		if (visibility > 0.018) {
			for (const detail of face.details) {
				draw(
					detail,
					detail.verts.map(([x, y, z]) =>
						project([x, detail.base + (y - detail.base) * visibility, z]),
					),
				);
			}
		}
	}
	return {
		ground: project([0, 0.06, 4.2]).y,
		anchor: project([0, 5.35, 0]),
		front: project([0, 0.48, 4.1]),
	};
}
