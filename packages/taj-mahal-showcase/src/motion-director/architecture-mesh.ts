import {
	BoxGeometry,
	BufferGeometry,
	CatmullRomCurve3,
	ExtrudeGeometry,
	Float32BufferAttribute,
	Group,
	LatheGeometry,
	Matrix4,
	Mesh,
	Path,
	Shape,
	ShapeGeometry,
	Vector2,
	Vector3,
	type Material,
} from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

type MonumentMaterials = {
	marble: Material;
	shade: Material;
	ornament: Material;
	recess: Material;
	gold: Material;
};

type Pigment = keyof MonumentMaterials;
type Opening = {
	x: number;
	y: number;
	width: number;
	height: number;
	depth: number;
};

function pointedArch(opening: Opening) {
	const {x, y, width, height} = opening;
	const half = width / 2;
	const shoulder = y + height * 0.52;
	const path = new Shape();
	path.moveTo(x - half, y);
	path.lineTo(x + half, y);
	path.lineTo(x + half, shoulder);
	path.bezierCurveTo(
		x + half,
		y + height * 0.74,
		x + width * 0.13,
		y + height * 0.87,
		x,
		y + height,
	);
	path.bezierCurveTo(
		x - width * 0.13,
		y + height * 0.87,
		x - half,
		y + height * 0.74,
		x - half,
		shoulder,
	);
	path.closePath();
	return path;
}

function rectangle(left: number, bottom: number, right: number, top: number) {
	const shape = new Shape();
	shape.moveTo(left, bottom);
	shape.lineTo(right, bottom);
	shape.lineTo(right, top);
	shape.lineTo(left, top);
	shape.closePath();
	return shape;
}

function perforate(shape: Shape, opening: Opening) {
	shape.holes.push(new Path(pointedArch(opening).getPoints(8).reverse()));
	return shape;
}

const onionProfile = [
	[0.0, 0.59],
	[0.13, 0.61],
	[0.29, 0.72],
	[0.52, 0.94],
	[0.76, 1.12],
	[1.02, 1.17],
	[1.25, 1.1],
	[1.5, 0.92],
	[1.73, 0.65],
	[1.94, 0.33],
	[2.13, 0.12],
	[2.2, 0.015],
] as const;

export function createMonument(materials: MonumentMaterials): Group {
	const buckets: Record<Pigment, BufferGeometry[]> = {
		marble: [],
		shade: [],
		ornament: [],
		recess: [],
		gold: [],
	};
	const facing = new Matrix4();

	const add = (geometry: BufferGeometry, pigment: Pigment) => {
		geometry.applyMatrix4(facing);
		if (geometry.index) {
			const expanded = geometry.toNonIndexed();
			geometry.dispose();
			buckets[pigment].push(expanded);
		} else {
			buckets[pigment].push(geometry);
		}
	};

	const box = (
		pigment: Pigment,
		x: number,
		y: number,
		z: number,
		w: number,
		h: number,
		d: number,
	) => {
		add(new BoxGeometry(w, h, d).translate(x, y + h / 2, z), pigment);
	};

	const slab = (
		pigment: Pigment,
		y: number,
		width: number,
		depth: number,
		height: number,
		chamfer: number,
	) => {
		const a = width / 2;
		const b = depth / 2;
		const beveled = new Shape([
			new Vector2(-a + chamfer, -b),
			new Vector2(a - chamfer, -b),
			new Vector2(a, -b + chamfer),
			new Vector2(a, b - chamfer),
			new Vector2(a - chamfer, b),
			new Vector2(-a + chamfer, b),
			new Vector2(-a, b - chamfer),
			new Vector2(-a, -b + chamfer),
		]);
		const geometry = new ExtrudeGeometry(beveled, {
			depth: height,
			bevelEnabled: false,
		});
		add(geometry.rotateX(-Math.PI / 2).translate(0, y, 0), pigment);
	};

	const lathe = (
		pigment: Pigment,
		x: number,
		y: number,
		z: number,
		profile: readonly (readonly [height: number, radius: number])[],
		segments: number,
	) => {
		const points = profile.map(
			([height, radius]) => new Vector2(radius, height),
		);
		add(new LatheGeometry(points, segments).translate(x, y, z), pigment);
	};

	const dome = (
		x: number,
		y: number,
		z: number,
		scale: number,
		large: boolean,
	) => {
		const radialSegments = large ? 48 : 20;
		const curve = new CatmullRomCurve3(
			onionProfile.map(([height, radius]) => new Vector3(radius, height, 0)),
			false,
			'centripetal',
		);
		const points = curve
			.getPoints(large ? 28 : 14)
			.map((p) => new Vector2(Math.max(0.012, p.x) * scale, p.y * scale));
		const shell = new LatheGeometry(points, radialSegments);
		const positions = shell.getAttribute('position');
		// A restrained radial modulation exposes fluting in a side-lit closeup.
		for (let i = 0; i < positions.count; i++) {
			const px = positions.getX(i);
			const py = positions.getY(i);
			const pz = positions.getZ(i);
			const ribs = large ? 16 : 10;
			const ridge = Math.cos(Math.atan2(px, pz) * ribs);
			const taper = Math.sin(Math.PI * (py / (2.2 * scale)));
			const fluting = 1 + 0.012 * Math.max(0, taper) * ridge;
			positions.setXYZ(i, px * fluting + x, py + y, pz * fluting + z);
		}
		shell.computeVertexNormals();
		add(shell, 'marble');
		lathe(
			'gold',
			x,
			y + scale * 2.16,
			z,
			[
				[0, scale * 0.075],
				[scale * 0.05, scale * 0.085],
				[scale * 0.075, scale * 0.038],
				[scale * 0.18, scale * 0.035],
				[scale * 0.23, scale * 0.052],
				[scale * 0.26, scale * 0.033],
				[scale * 0.43, 0.002],
			],
			12,
		);
	};

	const doorway = (opening: Opening, front: number, grand: boolean) => {
		// The facade has a hole. Close it behind the wall and shade the reveal
		// with actual extruded jambs, so a grazing camera sees a cavity.
		const outline = pointedArch(opening);
		const back = front - opening.depth;
		add(new ShapeGeometry(outline, 8).translate(0, 0, back), 'recess');
		const points = outline.getPoints(8);
		const positions: number[] = [];
		const uvs: number[] = [];
		for (let i = 1; i < points.length; i++) {
			const a = points[i - 1];
			const b = points[i];
			for (const [p, z] of [
				[a, front],
				[b, front],
				[a, back],
				[b, front],
				[b, back],
				[a, back],
			] as const) {
				positions.push(p.x, p.y, z);
				uvs.push(p.x, p.y);
			}
		}
		const reveal = new BufferGeometry();
		reveal.setAttribute('position', new Float32BufferAttribute(positions, 3));
		reveal.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
		reveal.computeVertexNormals();
		add(reveal, 'shade');

		const inset = grand ? 0.093 : 0.044;
		const outer = {
			...opening,
			y: opening.y - inset,
			width: opening.width + 2 * inset,
			height: opening.height + inset * 2.15,
		};
		const border = perforate(pointedArch(outer), opening);
		add(
			new ShapeGeometry(border, 12).translate(0, 0, front + 0.007),
			'ornament',
		);

		const rim = {
			...outer,
			y: outer.y - inset * 0.48,
			width: outer.width + inset * 0.96,
			height: outer.height + inset,
		};
		add(
			new ShapeGeometry(perforate(pointedArch(rim), outer), 12).translate(
				0,
				0,
				front + 0.012,
			),
			'marble',
		);
		if (grand) {
			const inner = {
				...opening,
				y: opening.y + 0.026,
				width: opening.width * 0.58,
				height: opening.height * 0.76,
			};
			add(
				new ShapeGeometry(pointedArch(inner), 10).translate(0, 0, back + 0.018),
				'shade',
			);
			for (let index = 0; index < 6; index++) {
				const x = opening.x + (index - 2.5) * 0.11;
				box('ornament', x, opening.y + 0.05, back + 0.024, 0.013, 0.61, 0.012);
			}
		}

		const sill = Math.max(0.14, opening.width + inset * 1.75);
		box(
			'marble',
			opening.x,
			opening.y - 0.06,
			front + 0.008,
			sill,
			0.06,
			0.095,
		);
	};

	slab('shade', 0.0, 12.56, 9.93, 0.12, 0.33);
	slab('marble', 0.12, 12.4, 9.8, 0.12, 0.31);
	slab('marble', 0.24, 12.21, 9.62, 0.29, 0.29);
	slab('ornament', 0.53, 12.24, 9.66, 0.03, 0.29);
	slab('marble', 0.56, 12.32, 9.74, 0.1, 0.3);
	slab('shade', 0.66, 7.07, 7.07, 0.08, 0.75);

	const front = 3.46;
	const faceWidth = 5.33;
	const floor = 0.74;
	const entablature = 3.82;
	const largeOpening = {x: 0, y: 0.83, width: 2.08, height: 2.68, depth: 0.57};
	const niches = [-1, 1].flatMap((sign) =>
		[1.62, 2.22].flatMap((x) => [
			{x: x * sign, y: 0.92, width: 0.42, height: 0.98, depth: 0.14},
			{x: x * sign, y: 2.14, width: 0.42, height: 0.97, depth: 0.14},
		]),
	);
	for (let side = 0; side < 4; side++) {
		facing.makeRotationY((side * Math.PI) / 2);
		const wall = rectangle(-faceWidth / 2, floor, faceWidth / 2, entablature);
		for (const niche of [largeOpening, ...niches]) perforate(wall, niche);
		add(new ShapeGeometry(wall, 12).translate(0, 0, front), 'marble');

		const portal = rectangle(-1.29, floor, 1.29, entablature - 0.09);
		add(
			new ShapeGeometry(perforate(portal, largeOpening), 12).translate(
				0,
				0,
				front + 0.1,
			),
			'marble',
		);
		for (const x of [-1.29, 1.29]) {
			box('shade', x, floor, front + 0.055, 0.066, 2.99, 0.114);
			box('marble', x, floor, front + 0.123, 0.046, 2.99, 0.05);
			box(
				'ornament',
				x * 0.966,
				floor + 0.17,
				front + 0.152,
				0.013,
				2.64,
				0.015,
			);
		}
		doorway(largeOpening, front + 0.1, true);
		for (const niche of niches) doorway(niche, front, false);
		for (const x of [-2.59, -1.29, 1.29, 2.59]) {
			box('marble', x, floor, front + 0.024, 0.06, 2.94, 0.048);
		}
		for (const y of [0.81, 1.99, 3.22]) {
			for (const x of [-1.96, 1.96]) {
				box('ornament', x, y, front + 0.025, 1.21, 0.018, 0.025);
				box('marble', x, y + 0.025, front + 0.029, 1.21, 0.037, 0.055);
			}
		}
		for (let dot = -20; dot <= 20; dot++) {
			const detail = new BoxGeometry(0.029, 0.029, 0.015)
				.rotateZ(Math.PI / 4)
				.translate(dot * 0.054, 3.63, front + 0.108);
			add(detail, dot % 4 === 0 ? 'gold' : 'ornament');
		}

		facing.makeRotationY((side * Math.PI) / 2 + Math.PI / 4);
		const clip = front - faceWidth / 2;
		const bevelWidth = clip * Math.SQRT2;
		const bevelDepth = (front * 2 - clip) / Math.SQRT2;
		const bevelNiche = {x: 0, y: 1.07, width: 0.58, height: 1.9, depth: 0.2};
		const bevel = rectangle(
			-bevelWidth / 2,
			floor,
			bevelWidth / 2,
			entablature,
		);
		add(
			new ShapeGeometry(perforate(bevel, bevelNiche), 12).translate(
				0,
				0,
				bevelDepth,
			),
			'marble',
		);
		doorway(bevelNiche, bevelDepth, false);
	}
	facing.identity();

	slab('ornament', 3.73, 7.04, 7.04, 0.055, 0.79);
	slab('marble', 3.785, 7.12, 7.12, 0.12, 0.79);
	slab('shade', 3.905, 6.96, 6.96, 0.06, 0.79);
	slab('marble', 3.965, 7.02, 7.02, 0.07, 0.79);
	slab('marble', 4.035, 6.72, 6.72, 0.1, 0.75);

	lathe(
		'marble',
		0,
		4.04,
		0,
		[
			[0, 1.17],
			[0.09, 1.17],
			[0.16, 1.07],
			[0.44, 1.07],
			[0.47, 1.13],
			[0.56, 1.13],
			[0.61, 1.03],
		],
		40,
	);
	lathe(
		'ornament',
		0,
		4.52,
		0,
		[
			[0, 1.135],
			[0.035, 1.135],
		],
		40,
	);
	dome(0, 4.62, 0, 1.255, true);

	for (const x of [-2.4, 2.4]) {
		for (const z of [-2.4, 2.4]) {
			box('shade', x, 4.03, z, 1.1, 0.13, 1.1);
			box('marble', x, 4.16, z, 0.98, 0.12, 0.98);
			for (const dx of [-0.34, 0.34]) {
				for (const dz of [-0.34, 0.34]) {
					lathe(
						'marble',
						x + dx,
						4.28,
						z + dz,
						[
							[0, 0.095],
							[0.065, 0.095],
							[0.1, 0.058],
							[0.61, 0.058],
							[0.66, 0.087],
							[0.71, 0.087],
						],
						8,
					);
				}
			}
			lathe(
				'marble',
				x,
				4.96,
				z,
				[
					[0, 0.58],
					[0.08, 0.58],
					[0.13, 0.49],
					[0.16, 0.39],
				],
				20,
			);
			dome(x, 5.11, z, 0.42, false);
		}
	}

	for (const x of [-5.06, 5.06]) {
		for (const z of [-3.77, 3.77]) {
			box('shade', x, 0.66, z, 0.78, 0.11, 0.78);
			box('marble', x, 0.77, z, 0.73, 0.08, 0.73);
			lathe(
				'marble',
				x,
				0.85,
				z,
				[
					[0, 0.36],
					[0.15, 0.36],
					[0.26, 0.29],
					[0.42, 0.267],
					[1.5, 0.235],
					[2.8, 0.197],
					[3.83, 0.162],
					[4.05, 0.157],
				],
				20,
			);
			for (const [y, r] of [
				[2.15, 0.245],
				[3.43, 0.207],
				[4.66, 0.17],
			]) {
				lathe(
					'shade',
					x,
					y - 0.065,
					z,
					[
						[0, r],
						[0.045, r * 1.2],
						[0.08, r * 1.35],
						[0.12, r * 1.35],
					],
					20,
				);
				lathe(
					'marble',
					x,
					y + 0.054,
					z,
					[
						[0, r * 1.39],
						[0.045, r * 1.39],
						[0.09, r * 1.3],
					],
					20,
				);
				lathe(
					'ornament',
					x,
					y + 0.13,
					z,
					[
						[0, r * 1.29],
						[0.023, r * 1.29],
					],
					20,
				);
			}
			for (let i = 0; i < 6; i++) {
				const angle = (i * Math.PI) / 3;
				lathe(
					'marble',
					x + Math.cos(angle) * 0.138,
					4.93,
					z + Math.sin(angle) * 0.138,
					[
						[0, 0.041],
						[0.05, 0.033],
						[0.34, 0.031],
						[0.39, 0.045],
					],
					8,
				);
			}
			lathe(
				'marble',
				x,
				5.28,
				z,
				[
					[0, 0.21],
					[0.06, 0.25],
					[0.1, 0.25],
					[0.14, 0.195],
					[0.165, 0.139],
				],
				18,
			);
			dome(x, 5.42, z, 0.164, false);
		}
	}

	const monument = new Group();
	for (const pigment of Object.keys(buckets) as Pigment[]) {
		const geometry = mergeGeometries(buckets[pigment]);
		for (const part of buckets[pigment]) part.dispose();
		if (!geometry)
			throw new Error(`Could not build the Taj Mahal's ${pigment} geometry.`);
		geometry.computeBoundingSphere();
		const mesh = new Mesh(geometry, materials[pigment]);
		mesh.castShadow = true;
		mesh.receiveShadow = true;
		monument.add(mesh);
	}
	return monument;
}
