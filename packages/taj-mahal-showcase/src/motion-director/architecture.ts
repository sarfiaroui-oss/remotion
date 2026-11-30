import {noise2D} from '@remotion/noise';
import {Easing, interpolateColors} from 'remotion';
import {
	ACESFilmicToneMapping,
	AmbientLight,
	BoxGeometry,
	Color,
	CylinderGeometry,
	DirectionalLight,
	FogExp2,
	Group,
	HemisphereLight,
	InstancedMesh,
	LatheGeometry,
	Matrix4,
	Mesh,
	MeshStandardMaterial,
	PerspectiveCamera,
	PlaneGeometry,
	Scene,
	ShaderMaterial,
	Vector2,
	Vector3,
	WebGLRenderer,
} from 'three';
import {Reflector} from 'three/addons/objects/Reflector.js';
import {river} from '../motion/art';
import {createMonument} from './architecture-mesh';

const width = 1600;
const height = 900;
const renderWidth = 1280;
const renderHeight = 720;

type XYZ = readonly [number, number, number];

type Shot = {
	from: XYZ;
	to: XYZ;
	aimFrom: XYZ;
	aimTo: XYZ;
	fov: readonly [number, number];
	palette: keyof typeof atmospheres;
	bank?: number;
};

const atmospheres = {
	dawn: {
		top: '#051423',
		mid: '#365260',
		horizon: '#e09469',
		land: '#283d45',
		tint: '#ffbc80',
		shade: '#748cbd',
		water: '#41656b',
		terrain: '#273d38',
		power: 3.35,
	},
	night: {
		top: '#060d20',
		mid: '#202b57',
		horizon: '#b85c61',
		land: '#192649',
		tint: '#f8808a',
		shade: '#677fd5',
		water: '#284258',
		terrain: '#242535',
		power: 2.15,
	},
	noon: {
		top: '#103a57',
		mid: '#5c939a',
		horizon: '#f1c396',
		land: '#486867',
		tint: '#ffd9a2',
		shade: '#9caecd',
		water: '#527d7f',
		terrain: '#466149',
		power: 4.0,
	},
	amber: {
		top: '#182740',
		mid: '#775561',
		horizon: '#ffc28b',
		land: '#464557',
		tint: '#ff9d64',
		shade: '#878cc2',
		water: '#674f68',
		terrain: '#373c3d',
		power: 3.5,
	},
	teal: {
		top: '#041a29',
		mid: '#216571',
		horizon: '#99c4b6',
		land: '#315565',
		tint: '#ffdfa0',
		shade: '#68bace',
		water: '#2e6670',
		terrain: '#38564b',
		power: 3.3,
	},
} as const;
type Atmosphere = {
	[Key in keyof typeof atmospheres.dawn]: Key extends 'power' ? number : string;
};

const shots: Record<number, readonly Shot[]> = {
	0: [
		{
			from: [11.8, 1.8, 29],
			to: [3.4, 3.1, 22.7],
			aimFrom: [0, 3.6, 0],
			aimTo: [0.1, 3.7, 0],
			fov: [31, 32],
			palette: 'dawn',
			bank: -1.8,
		},
		{
			from: [-4.6, 4.4, 12.2],
			to: [2.5, 4.7, 14.8],
			aimFrom: [0, 5.0, 1.5],
			aimTo: [0.05, 5.35, 1.2],
			fov: [35, 34],
			palette: 'amber',
			bank: 1.6,
		},
		{
			from: [8.3, 4.55, 21.8],
			to: [10.8, 6.85, 26],
			aimFrom: [0.1, 3.85, 0.1],
			aimTo: [0, 3.55, 0.1],
			fov: [34, 33],
			palette: 'dawn',
			bank: 1.1,
		},
	],
	1: [
		{
			from: [-5.9, 3.1, 20],
			to: [2.7, 2.45, 15.4],
			aimFrom: [0, 3.2, 3],
			aimTo: [0, 3.1, 2.5],
			fov: [39, 39],
			palette: 'amber',
			bank: 2.1,
		},
		{
			from: [7.7, 3.7, 14.4],
			to: [1.6, 5.95, 10.6],
			aimFrom: [0, 4.2, 2.0],
			aimTo: [-0.35, 4.5, 2.1],
			fov: [38, 35],
			palette: 'dawn',
			bank: -1.45,
		},
		{
			from: [-12.8, 4.5, 20.7],
			to: [-9.0, 5.95, 25.0],
			aimFrom: [0, 3.5, 0],
			aimTo: [1.2, 3.45, 0],
			fov: [33, 35],
			palette: 'night',
			bank: -0.6,
		},
	],
	5: [
		{
			from: [-2.1, 0.8, 44],
			to: [1.65, 2.35, 28.7],
			aimFrom: [0, 2.1, -0.7],
			aimTo: [0, 3.76, -0.7],
			fov: [47, 39],
			palette: 'teal',
			bank: -0.95,
		},
		{
			from: [-2.55, 5.8, 28.2],
			to: [3.75, 3.95, 20.25],
			aimFrom: [0, 3.5, 1.0],
			aimTo: [0, 3.95, 0.7],
			fov: [38, 38],
			palette: 'noon',
			bank: 1.4,
		},
		{
			from: [2.1, 2.2, 19.8],
			to: [1.1, 4.25, 13.6],
			aimFrom: [0, 3.75, 0.3],
			aimTo: [0, 4.65, 0.6],
			fov: [38, 39],
			palette: 'teal',
			bank: -0.46,
		},
	],
	7: [
		{
			from: [-8.9, 0.91, 27.7],
			to: [3.0, 1.3, 22.2],
			aimFrom: [0, 2.3, 1.3],
			aimTo: [0, 2.65, 0.2],
			fov: [36, 36],
			palette: 'teal',
			bank: 0.95,
		},
		{
			from: [10.9, 1.75, 24.7],
			to: [8.0, 3.4, 20.9],
			aimFrom: [0, 2.95, 0.3],
			aimTo: [0.0, 2.43, 0.9],
			fov: [32, 37],
			palette: 'noon',
			bank: -1.3,
		},
		{
			from: [1.0, 1.15, 26.3],
			to: [-4.0, 2.1, 29],
			aimFrom: [0, 1.1, 1.0],
			aimTo: [-0.1, 2.65, 0.1],
			fov: [38, 35],
			palette: 'dawn',
			bank: 0.8,
		},
	],
	10: [
		{
			from: [1.65, 4.1, 18.2],
			to: [10.9, 7.1, 18.0],
			aimFrom: [0, 3.65, 0.5],
			aimTo: [0, 4.25, 0.35],
			fov: [39, 35],
			palette: 'dawn',
			bank: -0.9,
		},
		{
			from: [-10.3, 5.25, 21],
			to: [2.4, 6.4, 18.6],
			aimFrom: [0, 4.15, 0.5],
			aimTo: [0, 4.3, 0.1],
			fov: [39, 35],
			palette: 'noon',
			bank: 1.1,
		},
		{
			from: [0.5, 2.05, 23.7],
			to: [-9.75, 3.45, 24.6],
			aimFrom: [0, 3.5, 0],
			aimTo: [0, 3.25, 0],
			fov: [36, 35],
			palette: 'amber',
			bank: -1.0,
		},
	],
	11: [
		{
			from: [-8.1, 5.2, 13.8],
			to: [-5.8, 6.1, 17.4],
			aimFrom: [0, 4.5, 0.8],
			aimTo: [0, 4.3, 0],
			fov: [34, 36],
			palette: 'night',
			bank: 1.3,
		},
		{
			from: [7.7, 3.55, 21.8],
			to: [4.1, 7.9, 29.2],
			aimFrom: [0.0, 3.39, 0.4],
			aimTo: [0.0, 3.42, 0],
			fov: [34, 33],
			palette: 'teal',
			bank: -1.4,
		},
		{
			from: [4.0, 4.5, 24.4],
			to: [-4.8, 8.4, 31.2],
			aimFrom: [0, 3.6, 0],
			aimTo: [0, 3.6, -0.1],
			fov: [33, 34],
			palette: 'dawn',
			bank: 0.3,
		},
	],
};

const waveShader = {
	name: 'YamunaWater',
	uniforms: {
		color: {value: new Color()},
		tDiffuse: {value: null},
		textureMatrix: {value: null},
		horizon: {value: new Color()},
		light: {value: new Color()},
		time: {value: 0},
		waveScale: {value: 1},
	},
	vertexShader: /* glsl */ `
		uniform mat4 textureMatrix;
		varying vec4 mirrorUv;
		varying vec3 waterPosition;
		void main() {
			waterPosition = (modelMatrix * vec4(position, 1.0)).xyz;
			mirrorUv = textureMatrix * vec4(position, 1.0);
			gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
		}
	`,
	fragmentShader: /* glsl */ `
		uniform sampler2D tDiffuse;
		uniform vec3 color;
		uniform vec3 horizon;
		uniform vec3 light;
		uniform float time;
		uniform float waveScale;
		varying vec4 mirrorUv;
		varying vec3 waterPosition;
		void main() {
			vec2 p = waterPosition.xz;
			float a = sin(p.y * 4.4 - time * 2.8 + sin(p.x * 1.8 + time * 0.56) * 1.6);
			float b = sin(p.y * 13.8 + p.x * 4.1 + time * 3.4);
			float c = sin(p.y * 26.2 - p.x * 1.2 - time * 4.1);
			vec2 uv = mirrorUv.xy / mirrorUv.w + vec2(a * .006, b * .0024 + a * .0013) * waveScale;
			vec4 reflected = texture2D(tDiffuse, clamp(uv, 0.001, .999));
			float fresnel = pow(1. - abs(normalize(cameraPosition - waterPosition).y), 2.8);
			vec3 background = mix(color * .40, horizon * .35, fresnel);
			vec3 water = mix(background, reflected.rgb * .82, reflected.a * (.63 + .31 * fresnel));
			float caustic = pow(max(0., a * .86 + b * .13 + c * .08), 18.);
			float glints = pow(max(0., b * .6 + a * .32 + c * .08), 15.);
			water += light * (caustic * .105 + glints * .23) * (.28 + .72 * fresnel);
			gl_FragColor = vec4(water, 1.0);
			#include <tonemapping_fragment>
			#include <colorspace_fragment>
		}
	`,
};

function interpolate(from: number, to: number, progress: number) {
	return from + (to - from) * progress;
}

function setPosition(target: Vector3, from: XYZ, to: XYZ, progress: number) {
	target.set(
		interpolate(from[0], to[0], progress),
		interpolate(from[1], to[1], progress),
		interpolate(from[2], to[2], progress),
	);
}

function mixAtmosphere(
	first: Atmosphere,
	second: Atmosphere,
	progress: number,
): Atmosphere {
	const mix = (a: string, b: string) =>
		interpolateColors(progress, [0, 1], [a, b]);
	return {
		top: mix(first.top, second.top),
		mid: mix(first.mid, second.mid),
		horizon: mix(first.horizon, second.horizon),
		land: mix(first.land, second.land),
		tint: mix(first.tint, second.tint),
		shade: mix(first.shade, second.shade),
		water: mix(first.water, second.water),
		terrain: mix(first.terrain, second.terrain),
		power: interpolate(first.power, second.power, progress),
	};
}

function marbleTexture(material: MeshStandardMaterial, strength: number) {
	material.customProgramCacheKey = () => `taj-marble-${strength}`;
	material.onBeforeCompile = (shader) => {
		shader.vertexShader = shader.vertexShader
			.replace(
				'#include <common>',
				'#include <common>\nvarying vec3 vStoneWorld;',
			)
			.replace(
				'#include <begin_vertex>',
				'#include <begin_vertex>\nvStoneWorld = (modelMatrix * vec4(position, 1.0)).xyz;',
			);
		shader.fragmentShader = shader.fragmentShader
			.replace(
				'#include <common>',
				'#include <common>\nvarying vec3 vStoneWorld;',
			)
			.replace(
				'#include <color_fragment>',
				/* glsl */ `
					#include <color_fragment>
					vec3 p = vStoneWorld;
					float bed = sin(p.y * 42.0 + .7 * sin(p.x * 17.6 + p.z * 13.0));
					float cloud = sin(p.x * 4.7 + p.y * 8.9 + p.z * 3.2)
						* sin(p.z * 9.3 + p.x * 6.9 + p.y * 3.3);
					float flow = sin(p.y * 44.0 + p.x * 9.7 + p.z * 7.1 + cloud * 2.4);
					float vein = pow(max(0., flow), 24.0) * (.30 + .70 * max(0., cloud));
					diffuseColor.rgb *= 1.0 - ${strength.toFixed(2)} * (0.023 + 0.026 * bed + 0.036 * cloud + vein * 0.23);
				`,
			);
	};
}

type Instance = readonly [
	x: number,
	y: number,
	z: number,
	sx: number,
	sy: number,
	sz: number,
];
function instanceSet(
	geometry: BoxGeometry | LatheGeometry | CylinderGeometry,
	material: MeshStandardMaterial,
	points: readonly Instance[],
) {
	const mesh = new InstancedMesh(geometry, material, points.length);
	const matrix = new Matrix4();
	for (const [i, [x, y, z, sx, sy, sz]] of points.entries()) {
		matrix.makeScale(sx, sy, sz).setPosition(x, y, z);
		mesh.setMatrixAt(i, matrix);
	}
	mesh.instanceMatrix.needsUpdate = true;
	mesh.computeBoundingSphere();
	return mesh;
}

function buildGarden() {
	const group = new Group();
	const slate = new MeshStandardMaterial({color: '#a58a72', roughness: 0.88});
	const curb = new MeshStandardMaterial({color: '#c5b09c', roughness: 0.77});
	const garden = new MeshStandardMaterial({color: '#395043', roughness: 0.93});
	const leaf = new MeshStandardMaterial({color: '#183a36', roughness: 0.87});
	const trunk = new MeshStandardMaterial({color: '#51393b', roughness: 0.9});
	const pulse = new MeshStandardMaterial({
		color: '#e6984a',
		emissive: '#c85524',
		emissiveIntensity: 0.55,
		roughness: 0.58,
	});
	const paths: Instance[] = [];
	const coping: Instance[] = [];
	const lawns: Instance[] = [];
	const foliage: Instance[] = [];
	const stems: Instance[] = [];
	const lanterns: Instance[] = [];
	for (const side of [-1, 1]) {
		for (let i = 0; i < 36; i++) {
			const z = 6 + i * 1.32;
			paths.push([side * 3.6, -0.036, z, 2.85, 0.07, 1.29]);
			paths.push([side * 1.49, -0.048, z, 0.18, 0.055, 1.29]);
			coping.push([side * 1.47, 0.009, z, 0.22, 0.07, 1.31]);
			if (i % 3 === 0) {
				const h = 2.7 + 0.53 * Math.sin(i * 5.73 + side);
				const x = side * (5.8 + Math.sin(i * 4.6) * 0.19);
				foliage.push([x, 0.44, z, 0.7, h, 0.68]);
				stems.push([x, 0.38, z, 0.112, 0.76, 0.112]);
			}
			if (i % 6 === 0) {
				const x = side * 1.76;
				coping.push([x, 0.14, z, 0.2, 0.37, 0.2]);
				lanterns.push([x, 0.36, z, 0.3, 0.09, 0.27]);
			}
		}
		for (let row = 0; row < 3; row++) {
			lawns.push([side * 10.5, -0.049, 12.5 + row * 14.45, 10.2, 0.08, 11.5]);
			for (let i = 0; i < 6; i++) {
				const h = 1.55 + 0.67 * Math.sin(row * 4.25 + i * 6.12);
				foliage.push([
					side * (7.2 + (i % 2) * 4.2),
					0.07,
					8.3 + row * 14.45 + i * 2.04,
					0.58,
					h,
					0.58,
				]);
			}
		}
	}
	const crown = new LatheGeometry(
		[
			[0.01, 0],
			[0.5, 0.1],
			[0.53, 0.28],
			[0.4, 0.51],
			[0.26, 0.74],
			[0.07, 0.96],
			[0, 1],
		].map(([x, y]) => new Vector2(x, y)),
		8,
	);
	const cube = new BoxGeometry();
	group.add(
		instanceSet(cube, slate, paths),
		instanceSet(cube, curb, coping),
		instanceSet(cube, garden, lawns),
		instanceSet(crown, leaf, foliage),
		instanceSet(new CylinderGeometry(0.62, 1, 1, 8), trunk, stems),
		instanceSet(cube, pulse, lanterns),
	);
	return group;
}

type World = ReturnType<typeof createWorld>;
let world: World | null | undefined;
let fallbackLayer: HTMLCanvasElement | undefined;
let cloudLayers: HTMLCanvasElement[] | undefined;

function createWorld() {
	const canvas = document.createElement('canvas');
	const renderer = new WebGLRenderer({
		canvas,
		alpha: true,
		antialias: true,
		preserveDrawingBuffer: true,
		powerPreference: 'low-power',
	});
	renderer.setSize(renderWidth, renderHeight, false);
	renderer.setClearColor('#000000', 0);
	renderer.toneMapping = ACESFilmicToneMapping;
	renderer.toneMappingExposure = 1.12;
	const scene = new Scene();
	const fog = new FogExp2('#344e57', 0.0178);
	scene.fog = fog;
	const camera = new PerspectiveCamera(37, width / height, 0.13, 150);
	const aim = new Vector3();
	const key = new DirectionalLight('#ffd9ad', 3.25);
	const bounce = new HemisphereLight('#8dbdd8', '#674653', 0.82);
	const ambience = new AmbientLight('#b9c5dd', 0.14);
	const fill = new DirectionalLight('#9eddef', 0.82);
	fill.position.set(-17, 13, -15);
	const marble = new MeshStandardMaterial({
		color: '#eee4d0',
		roughness: 0.44,
		metalness: 0.03,
	});
	const shade = new MeshStandardMaterial({color: '#c7a892', roughness: 0.68});
	const ornament = new MeshStandardMaterial({
		color: '#a78265',
		roughness: 0.59,
		metalness: 0.12,
	});
	const recess = new MeshStandardMaterial({color: '#243042', roughness: 0.94});
	const gold = new MeshStandardMaterial({
		color: '#c99860',
		roughness: 0.3,
		metalness: 0.42,
	});
	marbleTexture(marble, 1);
	marbleTexture(shade, 0.7);
	marbleTexture(ornament, 0.35);
	const terrain = new MeshStandardMaterial({
		color: '#315151',
		roughness: 0.92,
		metalness: 0,
	});
	const ground = new Mesh(new PlaneGeometry(125, 120), terrain);
	ground.rotation.x = -Math.PI / 2;
	ground.position.set(0, -0.1, 9);
	const water = new Reflector(new PlaneGeometry(1, 1), {
		shader: waveShader,
		textureWidth: 576,
		textureHeight: 324,
		multisample: 0,
		clipBias: 0.002,
	});
	if (!(water.material instanceof ShaderMaterial)) {
		throw new Error('The reflection shader was not created.');
	}
	water.rotation.x = -Math.PI / 2;
	const garden = buildGarden();
	const sculpture = createMonument({marble, shade, ornament, recess, gold});
	scene.add(sculpture, key, bounce, ambience, fill, ground, water, garden);
	return {
		renderer,
		scene,
		camera,
		aim,
		key,
		bounce,
		fill,
		terrain,
		water,
		waterPaint: water.material.uniforms,
		garden,
		fog,
	};
}

function glow(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	radius: number,
	color: string,
	opacity: number,
) {
	const light = ctx.createRadialGradient(x, y, 0, x, y, radius);
	light.addColorStop(0, color);
	light.addColorStop(1, '#00000000');
	ctx.globalAlpha = opacity;
	ctx.fillStyle = light;
	ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
	ctx.globalAlpha = 1;
}

function makeClouds() {
	return Array.from({length: 4}, (_, layer) => {
		const canvas = document.createElement('canvas');
		canvas.width = 360;
		canvas.height = 96;
		const ctx = canvas.getContext('2d');
		if (!ctx)
			throw new Error('A Canvas 2D context is required for the atmosphere.');
		const image = ctx.createImageData(canvas.width, canvas.height);
		for (let y = 0; y < canvas.height; y++) {
			for (let x = 0; x < canvas.width; x++) {
				const u = x / canvas.width;
				const v = y / canvas.height;
				const drift = noise2D(`taj cloud low ${layer}`, u * 7.5, v * 2.4);
				const vapor = noise2D(`taj cloud middle ${layer}`, u * 18.9, v * 6.7);
				const fibers = noise2D(`taj cloud high ${layer}`, u * 51, v * 21);
				const envelope =
					Math.max(0, 1 - Math.abs(v - 0.43 - 0.16 * drift) * 2.35) ** 1.8;
				const density = Math.max(
					0,
					0.32 + 0.36 * drift + 0.22 * vapor + 0.08 * fibers,
				);
				const edge = Math.sin(Math.PI * u) ** 0.5;
				const offset = (y * canvas.width + x) * 4;
				image.data[offset] = 229 + Math.round(vapor * 15);
				image.data[offset + 1] = 215 + Math.round(vapor * 17);
				image.data[offset + 2] = 201 + Math.round(vapor * 19);
				image.data[offset + 3] = Math.round(
					density * envelope * edge * (199 - layer * 17),
				);
			}
		}
		ctx.putImageData(image, 0, 0);
		return canvas;
	});
}

function sky(
	ctx: CanvasRenderingContext2D,
	atmosphere: Atmosphere,
	frame: number,
	chapter: number,
	sunX: number,
	sunY: number,
) {
	const light = ctx.createLinearGradient(0, 0, 0, height);
	light.addColorStop(0, atmosphere.top);
	light.addColorStop(0.34, atmosphere.mid);
	light.addColorStop(0.7, atmosphere.horizon);
	light.addColorStop(1, atmosphere.water);
	ctx.fillStyle = light;
	ctx.fillRect(0, 0, width, height);

	ctx.save();
	ctx.globalCompositeOperation = 'screen';
	glow(ctx, sunX, sunY, 525, atmosphere.tint, 0.3);
	glow(ctx, sunX, sunY, 181, atmosphere.tint, 0.38);
	glow(ctx, sunX, sunY, 63, '#ffdfb8', 0.6);
	ctx.fillStyle = chapter === 11 ? '#fff2da' : '#fff5d0';
	ctx.globalAlpha = 0.92;
	ctx.beginPath();
	ctx.ellipse(sunX, sunY, 23 + (chapter === 7 ? 5 : 0), 22, 0, 0, 2 * Math.PI);
	ctx.fill();
	ctx.restore();
	cloudLayers ??= makeClouds();
	ctx.save();
	ctx.globalCompositeOperation = 'screen';
	for (const [layer, cloud] of cloudLayers.entries()) {
		const x = -90 - layer * 219 + frame * (0.85 + layer * 0.3);
		const y = 38 + layer * 86 + Math.sin(frame * 0.006 + layer) * 22;
		const cloudWidth = 1815 + layer * 159;
		ctx.globalAlpha = 0.48 - layer * 0.069;
		ctx.drawImage(cloud, x, y, cloudWidth, 117 + layer * 16);
		if (x > 0) {
			ctx.drawImage(
				cloud,
				x - cloudWidth * 0.92,
				y - 32,
				cloudWidth,
				117 + layer * 16,
			);
		}
	}
	ctx.restore();
	for (let layer = 0; layer < 3; layer++) {
		const y = 527 + 37 * layer;
		ctx.beginPath();
		ctx.moveTo(-1, height);
		for (let x = -1; x <= width + 35; x += 24) {
			const drift = frame * (0.00072 + layer * 0.00063);
			const hill = noise2D(
				`taj-ridge ${layer}`,
				x / (360 + 55 * layer) + drift,
				11,
			);
			const py = y + (24 + layer * 10) * hill;
			ctx.lineTo(x, py);
		}
		ctx.lineTo(width + 35, height);
		ctx.closePath();
		ctx.fillStyle = atmosphere.land;
		ctx.globalAlpha = 0.24 + 0.1 * layer;
		ctx.fill();
	}
	ctx.globalAlpha = 1;
}

function lightFinish(
	ctx: CanvasRenderingContext2D,
	atmosphere: Atmosphere,
	frame: number,
	sunX: number,
	sunY: number,
) {
	ctx.save();
	ctx.globalCompositeOperation = 'screen';
	glow(ctx, sunX, sunY, 375, atmosphere.tint, 0.21);
	ctx.translate(sunX, sunY);
	ctx.rotate(-0.115);
	const flare = ctx.createLinearGradient(-540, 0, 540, 0);
	flare.addColorStop(0, '#ea986400');
	flare.addColorStop(0.46, '#efb17518');
	flare.addColorStop(0.51, '#ffdfa56d');
	flare.addColorStop(0.57, '#a55d471e');
	flare.addColorStop(1, '#bdaf7c00');
	ctx.fillStyle = flare;
	ctx.fillRect(-540, -2, 1080, 4);
	ctx.restore();

	ctx.save();
	ctx.globalCompositeOperation = 'screen';
	for (let i = 0; i < 72; i++) {
		const depth = 0.26 + (i % 9) * 0.13;
		const x = ((51.7 + i * 159.7 + frame * (1.4 + depth)) % (width + 55)) - 15;
		const y =
			(171 +
				i * 92.11 +
				12 * Math.sin(frame * 0.021 + i) -
				frame * 0.16 * depth) %
			height;
		const flicker = 0.34 + 0.24 * Math.sin(frame * 0.064 + 22 * i);
		ctx.globalAlpha = flicker * (0.28 + depth * 0.45);
		ctx.fillStyle = i % 3 === 0 ? atmosphere.tint : '#f2bc89';
		ctx.fillRect(x, y, depth * 2.2, depth * 1.32);
	}
	ctx.restore();

	const vignette = ctx.createRadialGradient(800, 440, 297, 800, 440, 938);
	vignette.addColorStop(0, '#030c1800');
	vignette.addColorStop(0.72, '#020b1a13');
	vignette.addColorStop(1, '#01061283');
	ctx.fillStyle = vignette;
	ctx.fillRect(0, 0, width, height);
	const foot = ctx.createLinearGradient(0, 645, 0, 900);
	foot.addColorStop(0, '#02081200');
	foot.addColorStop(1, '#0208129c');
	ctx.fillStyle = foot;
	ctx.fillRect(0, 638, width, height - 638);
}

export function paintArchitecture(
	ctx: CanvasRenderingContext2D,
	frame: number,
	frames: number,
	chapter: number,
): void {
	if (world === undefined) {
		try {
			world = createWorld();
		} catch {
			world = null;
		}
	}

	if (!world || world.renderer.getContext().isContextLost()) {
		if (!fallbackLayer) {
			fallbackLayer = document.createElement('canvas');
			fallbackLayer.width = width;
			fallbackLayer.height = height;
		}
		const meshCanvas = fallbackLayer.getContext('2d');
		if (meshCanvas) river(ctx, meshCanvas, frame, frames, chapter);
		return;
	}

	const group = shots[chapter] ?? shots[0];
	const duration = Math.max(1, frames - 1);
	const phase = Math.min(0.99999, Math.max(0, frame / duration)) * group.length;
	const cut = Math.floor(phase);
	const local = phase - cut;
	const shot = group[cut];
	const progress = 0.27 * local + 0.73 * Easing.inOut(Easing.cubic)(local);
	const {
		camera,
		aim,
		renderer,
		scene,
		water,
		garden,
		terrain,
		fog,
		key,
		bounce,
		fill,
		waterPaint,
	} = world;

	const transition =
		chapter === 10
			? mixAtmosphere(
					atmospheres[shot.palette],
					atmospheres[cut === 2 ? 'night' : group[cut + 1].palette],
					local,
				)
			: atmospheres[shot.palette];
	setPosition(camera.position, shot.from, shot.to, progress);
	setPosition(aim, shot.aimFrom, shot.aimTo, progress);
	camera.position.y += Math.sin(frame * 0.042) * 0.045;
	camera.fov = interpolate(shot.fov[0], shot.fov[1], progress);
	camera.lookAt(aim);
	camera.rotateZ(
		(shot.bank ?? 0) * Math.sin(Math.PI * progress) * (Math.PI / 180),
	);
	camera.updateProjectionMatrix();
	camera.updateMatrixWorld();

	const solar = (cut % 2 === 0 ? -1 : 1) * (15 - 0.012 * frame);
	key.position.set(
		solar,
		chapter === 10 ? 11 + 13 * Math.sin((Math.PI * phase) / 3) : 11.5,
		14.8,
	);
	key.color.set(transition.tint);
	key.intensity = transition.power;
	bounce.color.set(transition.shade);
	bounce.groundColor.set(transition.terrain);
	fill.color.set(transition.horizon);
	terrain.color.set(transition.terrain);
	fog.color.set(transition.land);

	const walking = chapter === 5;
	garden.visible = walking;
	water.position.set(0, -0.076, walking ? 29.8 : 23.3);
	water.scale.set(walking ? 2.72 : 39.5, walking ? 46.0 : 36.4, 1);
	waterPaint.color.value.set(transition.water);
	waterPaint.horizon.value.set(transition.horizon);
	waterPaint.light.value.set(transition.tint);
	waterPaint.time.value = frame / 30;
	waterPaint.waveScale.value = chapter === 7 ? 1.6 : 0.9;

	const sunX = cut % 2 === 0 ? 1150 - progress * 261 : 425 + progress * 156;
	const sunY =
		chapter === 10
			? 346 - Math.sin((Math.PI * phase) / 3) * 190
			: 242 + progress * 31;
	sky(ctx, transition, frame, chapter, sunX, sunY);
	renderer.render(scene, camera);
	ctx.drawImage(renderer.domElement, 0, 0, width, height);
	lightFinish(ctx, transition, frame, sunX, sunY);
}
