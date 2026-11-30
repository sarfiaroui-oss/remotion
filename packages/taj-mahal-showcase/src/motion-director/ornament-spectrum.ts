import {Easing, interpolate} from 'remotion';

const TAU = Math.PI * 2;
const angularSamples = 84;
const rings = 16;
const width = 1600;
const height = 900;
const ringAngles = Array.from({length: angularSamples + 1}, (_, i) => {
	const angle = (TAU * i) / angularSamples;
	return {angle, sin: Math.sin(angle), cos: Math.cos(angle)};
});

const bands = [
	{label: 'LOW', color: '#ffb37a', ceiling: 0.072},
	{label: 'MID', color: '#79efe0', ceiling: 0.085},
	{label: 'HIGH', color: '#89bff6', ceiling: 0.027},
] as const;

const bounded = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

function level(value: number, ceiling: number) {
	return Math.min(1, Math.sqrt(Math.max(0, value) / ceiling));
}

export function paintSpectrum(
	ctx: CanvasRenderingContext2D,
	frame: number,
	frames: number,
	absoluteFrame: number,
	signal: number[][] | null,
): void {
	const previousFrame = (lag: number) =>
		signal?.[Math.max(0, absoluteFrame - lag)];
	const current = previousFrame(0);
	const recent = previousFrame(3);
	const strength = bands.map(({ceiling}, i) =>
		level(
			(current?.[i + 1] ?? 0) * 0.73 + (recent?.[i + 1] ?? 0) * 0.27,
			ceiling,
		),
	);
	const bass = strength[0];
	const mid = strength[1];
	const high = strength[2];
	const seconds = frame / 30;
	const progress = Math.min(1, Math.max(0, frame / frames));
	const entrance = interpolate(frame, [0, 33], [0, 1], {
		...bounded,
		easing: Easing.out(Easing.cubic),
	});
	const shapeChange = interpolate(progress, [0.48, 0.89], [0.03, 1], {
		...bounded,
		easing: Easing.inOut(Easing.cubic),
	});
	const centerX = 1000 + Math.sin(seconds * 0.37) * 53;
	const centerY = 425 + Math.sin(seconds * 0.61) * 17;

	const background = ctx.createLinearGradient(210, 0, 1350, 860);
	background.addColorStop(0, '#030b15');
	background.addColorStop(0.5, '#071826');
	background.addColorStop(1, '#07111f');
	ctx.fillStyle = background;
	ctx.fillRect(0, 0, width, height);

	const tealLight = ctx.createRadialGradient(
		centerX,
		centerY,
		38,
		centerX,
		centerY,
		570,
	);
	tealLight.addColorStop(0, '#09665f62');
	tealLight.addColorStop(0.44, '#0b565452');
	tealLight.addColorStop(1, '#0b565400');
	ctx.fillStyle = tealLight;
	ctx.fillRect(0, 0, width, height);

	const emberX = centerX - 210 + Math.sin(seconds * 1.1) * 55;
	const ember = ctx.createRadialGradient(emberX, 650, 18, emberX, 650, 430);
	ember.addColorStop(0, '#b95b303a');
	ember.addColorStop(1, '#9d492200');
	ctx.fillStyle = ember;
	ctx.fillRect(245, 258, 1050, 642);

	ctx.save();
	ctx.lineWidth = 1;
	ctx.strokeStyle = '#83e7e317';
	ctx.beginPath();
	for (let i = -10; i < 11; i++) {
		ctx.moveTo(centerX + i * 18, 515);
		ctx.lineTo(centerX + i * 160 - (frame % 120) * 0.54, 835);
	}
	for (let i = 0; i < 10; i++) {
		const fraction = (i * 0.11 + seconds * 0.072) % 1;
		const y = 518 + fraction ** 2 * 305;
		ctx.moveTo(465 + (1 - fraction) * 400, y);
		ctx.lineTo(1555 - (1 - fraction) * 320, y);
	}
	ctx.stroke();
	ctx.restore();

	// The shape is projected from a revolving cross-section. Energy in each band
	// is read from the recorded stereo mix while the contour walks through its history.
	const yaw = seconds * (0.45 + 0.22 * progress);
	const pitch = -0.2 + 0.29 * Math.sin(seconds * 0.27);
	const roll = -0.18 + 0.19 * Math.cos(seconds * 0.29);
	const cosRoll = Math.cos(roll);
	const sinRoll = Math.sin(roll);
	const sinPitch = Math.sin(pitch);
	const cosPitch = Math.cos(pitch);
	const sinYaw = Math.sin(yaw);
	const cosYaw = Math.cos(yaw);

	const profile = Array.from({length: rings + 1}, (_, yIndex) => {
		const v = yIndex / rings;
		const y = (v - 0.5) * 445;
		const oval = Math.sin(v * Math.PI) ** 0.66;
		const onion = Math.sin(v ** 1.38 * Math.PI) ** 0.78;
		const breadth = oval * (1 - shapeChange) + onion * shapeChange;
		return ringAngles.map(({angle, sin, cos}, aIndex) => {
			const history = previousFrame(
				4 + (((aIndex % angularSamples) * 3 + yIndex * 5) % 120),
			);
			const wave = Math.min(1, (history?.[0] ?? 0) * 1.7);
			const ripple = Math.sin(3 * angle - seconds * 3.6 + v * 6.1);
			const treble = Math.sin(8 * angle + v * 9 + seconds * 2.8);
			const edge = Math.sin(v * Math.PI);
			const radius =
				breadth * (237 + bass * 27 + wave * 32) +
				edge * ripple * (15 + mid * 19) +
				edge * treble * high * 12;
			const x = radius * cos;
			const z = radius * sin;
			const turnX = x * cosYaw + z * sinYaw;
			const turnZ = z * cosYaw - x * sinYaw;
			const tiltY = y * cosPitch - turnZ * sinPitch;
			const tiltZ = y * sinPitch + turnZ * cosPitch;
			const camera = ((0.69 + 0.31 * entrance) * 920) / (920 - tiltZ);
			return {
				x: centerX + (turnX * cosRoll - tiltY * sinRoll) * camera,
				y: centerY + (turnX * sinRoll + tiltY * cosRoll) * camera,
				z: tiltZ,
			};
		});
	});
	const copperOrbit = ringAngles.map(({angle}, index) => {
		const position = 3 + (rings - 6) * (0.5 + 0.5 * Math.sin(angle + seconds));
		const lower = Math.floor(position);
		const weight = position - lower;
		const a = profile[lower][index];
		const b = profile[lower + 1][index];
		return {
			x: a.x + (b.x - a.x) * weight,
			y: a.y + (b.y - a.y) * weight,
			z: a.z + (b.z - a.z) * weight,
		};
	});

	for (const front of [false, true]) {
		ctx.save();
		ctx.globalAlpha = entrance * (front ? 1 : 0.42);
		ctx.lineCap = 'round';
		for (const [index, ring] of profile.entries()) {
			if (index === 0 || index === rings) continue;
			ctx.beginPath();
			for (let i = 1; i < ring.length; i++) {
				const a = ring[i - 1];
				const b = ring[i];
				if (a.z + b.z >= 0 !== front) continue;
				ctx.moveTo(a.x, a.y);
				ctx.lineTo(b.x, b.y);
			}
			const illuminated = (index + Math.floor(seconds * 5)) % 7 === 0;
			if (front && illuminated) {
				ctx.strokeStyle = '#6bffef20';
				ctx.lineWidth = 8;
				ctx.stroke();
			}
			ctx.strokeStyle = front
				? illuminated
					? '#a7fff1'
					: '#52d7ce89'
				: '#3a84b78a';
			ctx.lineWidth = illuminated ? 1.9 : 1.15;
			ctx.stroke();
		}

		ctx.beginPath();
		for (let i = 1; i < angularSamples; i += 3) {
			for (let j = 1; j < profile.length; j++) {
				const a = profile[j - 1][i];
				const b = profile[j][i];
				if (a.z + b.z >= 0 !== front) continue;
				ctx.moveTo(a.x, a.y);
				ctx.lineTo(b.x, b.y);
			}
		}
		ctx.strokeStyle = front ? '#6ce8d452' : '#4791b55c';
		ctx.lineWidth = 1;
		ctx.stroke();

		// A copper orbit travels across the actual wave-shaped surface.
		ctx.beginPath();
		for (let i = 1; i < copperOrbit.length; i++) {
			const a = copperOrbit[i - 1];
			const b = copperOrbit[i];
			if (a.z + b.z >= 0 !== front) continue;
			ctx.moveTo(a.x, a.y);
			ctx.lineTo(b.x, b.y);
		}
		ctx.strokeStyle = '#ff974730';
		ctx.lineWidth = 13;
		ctx.stroke();
		ctx.strokeStyle = '#ffd19d';
		ctx.lineWidth = 2;
		ctx.stroke();
		ctx.restore();
	}

	ctx.save();
	ctx.lineCap = 'round';
	for (let i = 0; i < 42; i++) {
		const angle = i * 2.399963 + seconds * (i % 2 ? 0.19 : -0.13);
		const orbit = 245 + ((i * 71) % 154) + mid * 17;
		const x = centerX + Math.cos(angle) * orbit;
		const y = centerY + Math.sin(angle) * orbit * 0.73;
		const filament = 1.6 + (i % 5) * 0.8 + high * 2;
		ctx.globalAlpha = entrance * (0.13 + ((i * 13) % 7) * 0.07);
		ctx.strokeStyle = i % 5 === 0 ? '#ffba87' : '#91f8eb';
		ctx.lineWidth = 1 + (i % 3) * 0.45;
		ctx.beginPath();
		ctx.moveTo(x, y);
		ctx.lineTo(x + Math.sin(angle) * filament, y - Math.cos(angle) * filament);
		ctx.stroke();
	}
	ctx.restore();

	ctx.save();
	ctx.globalAlpha = entrance;
	ctx.font = '600 17px sans-serif';
	ctx.fillStyle = '#9cf0e6';
	ctx.fillText(signal ? 'FROM THE FILM MIX' : 'FILM MIX', 119, 251);
	ctx.beginPath();
	ctx.strokeStyle = '#68cfc474';
	ctx.lineWidth = 1;
	ctx.moveTo(119, 265);
	ctx.lineTo(439, 265);
	ctx.stroke();

	for (const [index, band] of bands.entries()) {
		const top = 317 + 53 * index;
		ctx.strokeStyle = '#63a0aa35';
		ctx.lineWidth = 1;
		ctx.beginPath();
		ctx.moveTo(195, top - 5);
		ctx.lineTo(438, top - 5);
		ctx.stroke();
		ctx.strokeStyle = band.color;
		ctx.lineWidth = 2;
		ctx.beginPath();
		ctx.moveTo(195, top - 5);
		ctx.lineTo(195 + 243 * strength[index], top - 5);
		ctx.stroke();
		ctx.font = '500 14px sans-serif';
		ctx.fillStyle = band.color;
		ctx.fillText(band.label, 120, top);
	}

	// The short trace scrolls with frame-accurate peak samples.
	ctx.beginPath();
	for (let i = 0; i < 118; i++) {
		const sample = previousFrame(117 - i);
		const x = 119 + (320 * i) / 117;
		const amplitude = Math.min(1, (sample?.[0] ?? 0) * 1.7);
		const y = 548 - Math.sin((i + absoluteFrame) * 0.81) * amplitude * 45;
		if (i === 0) ctx.moveTo(x, y);
		else ctx.lineTo(x, y);
	}
	ctx.strokeStyle = '#9df0dd';
	ctx.lineWidth = 1.65;
	ctx.stroke();
	ctx.restore();
}
