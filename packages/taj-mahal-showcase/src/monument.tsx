import {evolvePath} from '@remotion/paths';
import type {ReactNode} from 'react';
import {interpolate} from 'remotion';

export type Color = {
	zenith: string;
	horizon: string;
	light: string;
	shade: string;
	ground: string;
	water: string;
	accent: string;
};

export const grades: Record<string, Color> = {
	dawn: {
		zenith: '#223648',
		horizon: '#d88d63',
		light: '#ffdfaf',
		shade: '#9b695c',
		ground: '#182d30',
		water: '#4d5b58',
		accent: '#ffca88',
	},
	ivory: {
		zenith: '#284e6e',
		horizon: '#aecad0',
		light: '#fff8d8',
		shade: '#b1ae9b',
		ground: '#234f40',
		water: '#417776',
		accent: '#f4d294',
	},
	emerald: {
		zenith: '#20474e',
		horizon: '#81966f',
		light: '#f6e4b7',
		shade: '#9c9a7b',
		ground: '#173b30',
		water: '#416460',
		accent: '#dfdf96',
	},
	ember: {
		zenith: '#252439',
		horizon: '#b96d55',
		light: '#ffd0a2',
		shade: '#895b5c',
		ground: '#262d35',
		water: '#444659',
		accent: '#ffc08d',
	},
	dusk: {
		zenith: '#091728',
		horizon: '#5e6586',
		light: '#b1b3d5',
		shade: '#635b86',
		ground: '#132235',
		water: '#263550',
		accent: '#cec7ef',
	},
	archive: {
		zenith: '#322c2b',
		horizon: '#8c7156',
		light: '#efdaa2',
		shade: '#927750',
		ground: '#3e392b',
		water: '#695c4a',
		accent: '#f3d18e',
	},
	blueprint: {
		zenith: '#061c2f',
		horizon: '#0c4054',
		light: '#c2efea',
		shade: '#4f93a5',
		ground: '#0b2539',
		water: '#1a5b6a',
		accent: '#82f2e3',
	},
	neutral: {
		zenith: '#304754',
		horizon: '#82939b',
		light: '#ddd7ca',
		shade: '#8c9290',
		ground: '#3b4a47',
		water: '#546c73',
		accent: '#eee7d8',
	},
};

export type View =
	| 'wide'
	| 'gate'
	| 'garden'
	| 'arch'
	| 'dome'
	| 'inlay'
	| 'plan';

const dome =
	'M377 239 C365 224 335 203 334 171 C332 133 363 110 398 86 Q407 79 410 66 Q413 79 422 86 C457 110 488 133 486 171 C485 203 455 224 443 239 Z';
const arch = (x: number, y: number, w: number, h: number) =>
	`M${x - w / 2} ${y + h} V${y + h * 0.51} Q${x - w / 2} ${y + h * 0.22} ${x} ${y} Q${x + w / 2} ${y + h * 0.22} ${x + w / 2} ${y + h * 0.51} V${y + h} Z`;

const Tower = ({x, y, scale}: {x: number; y: number; scale: number}) => (
	<g
		transform={`translate(${x} ${y}) scale(${scale})`}
		fill="url(#stone)"
		stroke="var(--edge)"
		strokeWidth="1.5"
	>
		<path d="M-13 0 -8 -182 H8 L13 0Z" />
		<path d="M-16 -25 H16 V-18 H-16Z M-14 -86 H14 V-79 H-14Z M-12 -141 H12 V-134 H-12Z" />
		<path d="M-9 -181 V-201 H9 V-181 M-13 -201 Q-13 -211 0 -222 Q13 -211 13 -201Z M0 -222 V-234" />
		<path d="M-2 -187 V-196 M0 -106 V-117 M0 -43 V-55" strokeWidth="3" />
	</g>
);

const Pavilion = ({x}: {x: number}) => (
	<g
		transform={`translate(${x} 0)`}
		stroke="var(--edge)"
		strokeWidth="1.5"
		fill="url(#stone)"
	>
		<path d="M-29 260 V231 H29 V260Z M-31 231 Q-40 210 -18 195 Q-5 186 0 176 Q5 186 18 195 Q40 210 31 231Z M0 176 V158" />
		<path d={arch(0, 233, 19, 27)} fill="url(#recess)" />
	</g>
);

const Palace = () => (
	<g stroke="var(--edge)" strokeWidth="1.7">
		<Tower x={175} y={411} scale={0.84} />
		<Tower x={645} y={411} scale={0.84} />
		<Pavilion x={293} />
		<Pavilion x={527} />
		<path d={dome} fill="url(#stone)" />
		<path
			d="M410 65 V36 M404 46 H416 M407 57 H413 M369 237 H451 V260 H369Z"
			fill="url(#stone)"
		/>
		<path d="M236 403 V269 L270 251 H550 L584 269 V403Z" fill="url(#stone)" />
		<path
			d="M270 252 V403 M550 252 V403 M238 282 H582 M240 396 H580"
			fill="none"
		/>
		<path d="M340 403 V256 H480 V403" fill="url(#stone)" />
		<path d={arch(410, 271, 109, 132)} fill="url(#recess)" />
		<path d={arch(410, 285, 82, 118)} fill="url(#stone)" opacity=".77" />
		<path d={arch(410, 316, 50, 87)} fill="url(#recess)" />
		<path
			d="M349 258 V394 M471 258 V394 M348 264 H472"
			fill="none"
			strokeDasharray="1 3"
			strokeWidth="2.7"
		/>
		{[260, 301, 519, 560].map((x) => (
			<g key={x}>
				<path d={arch(x, 290, 24, 39)} fill="url(#recess)" />
				<path d={arch(x, 344, 27, 45)} fill="url(#recess)" />
				<path
					d={`M${x - 13} 333 H${x + 13} M${x - 14} 392 H${x + 14}`}
					fill="none"
				/>
			</g>
		))}
		<path
			d="M156 403 H664 V416 H156Z M135 416 H685 V428 H135Z"
			fill="url(#stone)"
		/>
		<Tower x={136} y={418} scale={1} />
		<Tower x={684} y={418} scale={1} />
		<path d="M130 425 H690 L714 437 H106Z" fill="url(#stone)" />
	</g>
);

const lowerGarden = 'M0 430 H820 V520 H0Z';
const cypress =
	'M0 0 C-16 -4 -13 -22 -8 -41 Q-3 -58 0 -73 Q3 -58 8 -41 C13 -22 16 -4 0 0Z';

export const Landmark = ({
	color,
	view,
	movement,
	portrait,
	marker,
	blueprint,
	animate,
}: {
	color: Color;
	view: View;
	movement: number;
	portrait: boolean;
	marker: boolean;
	blueprint: boolean;
	animate: number;
}) => {
	const camera: Record<View, [number, number, number]> = {
		wide: [410, 292, 1],
		gate: [410, 286, 1.03],
		garden: [410, 334, 1.13],
		arch: [412, 312, 1.66],
		dome: [421, 161, 1.54],
		inlay: [410, 285, 1.1],
		plan: [410, 260, 1],
	};
	const [x, y, zoom] = camera[view];
	const drift = movement * (view === 'arch' ? 36 : 18);
	const scale = zoom * (portrait ? 0.83 : 1) * (1 + movement * 0.12);
	const transform = `translate(410 258) scale(${scale}) translate(${-x + drift} ${-y + movement * 12})`;
	const grid =
		'M410 31 V488 M85 425 H735 M133 445 V469 M687 445 V469 M133 458 H687';
	const {strokeDasharray, strokeDashoffset} = evolvePath(animate, grid);
	const target =
		view === 'dome'
			? [410, 86, 'CENTRAL DOME']
			: view === 'arch'
				? [410, 273, 'CENTRAL ARCH']
				: view === 'garden'
					? [410, 473, 'REFLECTING CHANNEL']
					: [136, 228, 'MINARET'];
	return (
		<svg
			viewBox={portrait ? '115 0 590 520' : '0 0 820 520'}
			preserveAspectRatio="xMidYMid slice"
			style={
				{
					width: '100%',
					height: '100%',
					display: 'block',
					'--edge': blueprint ? color.accent : color.shade,
				} as React.CSSProperties
			}
		>
			<defs>
				<linearGradient
					id="sky"
					x2="0"
					y2="1"
					gradientUnits="objectBoundingBox"
				>
					<stop stopColor={color.zenith} />
					<stop offset="100%" stopColor={color.horizon} />
				</linearGradient>
				<linearGradient
					id="stone"
					x2="1"
					y2=".32"
					gradientUnits="objectBoundingBox"
				>
					<stop stopColor={blueprint ? color.zenith : color.shade} />
					<stop
						offset="47%"
						stopColor={blueprint ? color.zenith : color.light}
					/>
					<stop
						offset="100%"
						stopColor={blueprint ? color.zenith : color.shade}
					/>
				</linearGradient>
				<linearGradient
					id="recess"
					x2="0"
					y2="1"
					gradientUnits="objectBoundingBox"
				>
					<stop stopColor={color.ground} />
					<stop offset="100%" stopColor={color.shade} />
				</linearGradient>
				<radialGradient id="solar">
					<stop stopColor={color.accent} stopOpacity=".70" />
					<stop offset="100%" stopColor={color.accent} stopOpacity="0" />
				</radialGradient>
				<linearGradient
					id="reflection-fade"
					x2="0"
					y2="1"
					gradientUnits="objectBoundingBox"
				>
					<stop stopColor="white" />
					<stop offset="100%" stopColor="black" />
				</linearGradient>
				<mask id="water-mask">
					<path d="M319 437 H501 L611 555 H209Z" fill="url(#reflection-fade)" />
				</mask>
				<linearGradient id="gate">
					<stop stopColor="#15171e" />
					<stop offset="100%" stopColor={color.ground} />
				</linearGradient>
				<pattern id="grid" width="25" height="25" patternUnits="userSpaceOnUse">
					<path
						d="M25 0H0V25"
						fill="none"
						stroke={color.accent}
						strokeWidth=".7"
						opacity=".22"
					/>
				</pattern>
			</defs>
			<rect x="-500" y="-520" width="1820" height="1560" fill="url(#sky)" />
			<rect width="820" height="520" fill="url(#sky)" />
			{!blueprint && (
				<ellipse
					cx={545 - movement * 70}
					cy="205"
					rx="295"
					ry="174"
					fill="url(#solar)"
				/>
			)}
			{blueprint && <rect width="820" height="520" fill="url(#grid)" />}
			<g transform={transform}>
				{view === 'plan' ? (
					<GardenPlan accent={color.accent} progress={animate} />
				) : view === 'inlay' ? (
					<Inlay
						accent={color.accent}
						shade={color.shade}
						progress={movement}
					/>
				) : (
					<>
						<path
							d="M-300 355 Q135 325 260 360 Q393 313 630 357 Q753 328 1120 352 V530 H-300Z"
							fill={color.water}
							opacity=".42"
						/>
						<path d={lowerGarden} fill={color.ground} />
						<path d="M319 437 H501 L611 555 H209Z" fill={color.water} />
						{!blueprint && (
							<g mask="url(#water-mask)" opacity=".34">
								<g transform="translate(0 874) scale(1 -1)">
									<Palace />
								</g>
							</g>
						)}
						{Array.from({length: 8}, (_, i) => {
							const depth = i / 7;
							const offset = 110 + 179 * depth;
							const h = 437 + 82 * depth;
							return (
								<g
									key={i}
									opacity={0.42 + depth * 0.36}
									fill={color.ground}
									stroke={color.shade}
									strokeWidth=".6"
								>
									<path
										d={cypress}
										transform={`translate(${410 - offset} ${h}) scale(${0.36 + depth * 0.83})`}
									/>
									<path
										d={cypress}
										transform={`translate(${410 + offset} ${h}) scale(${0.36 + depth * 0.83})`}
									/>
								</g>
							);
						})}
						<Palace />
						{Array.from({length: 9}, (_, i) => (
							<path
								key={i}
								d={`M${350 - i * 11 + movement * 14} ${444 + i * 8} h${112 + i * 20}`}
								stroke={color.light}
								strokeWidth={i * 0.19 + 0.45}
								opacity={0.15 + i * 0.012}
							/>
						))}
						{blueprint && (
							<path
								d={grid}
								stroke={color.accent}
								strokeWidth="1.4"
								strokeDasharray={strokeDasharray}
								strokeDashoffset={strokeDashoffset}
								fill="none"
							/>
						)}
						{marker && (
							<g
								transform={`translate(${target[0]} ${target[1]})`}
								opacity={Math.min(1, animate * 2)}
							>
								<circle
									r="8"
									fill="none"
									stroke={color.accent}
									strokeWidth="1.4"
								/>
								<circle r="2.1" fill={color.accent} />
								<path
									d="M5 -6 L23 -27 H36"
									fill="none"
									stroke={color.accent}
									strokeWidth="1.3"
								/>
								<rect
									x="36"
									y="-38"
									width="112"
									height="19"
									rx="2"
									fill="#121e25"
								/>
								<text
									x="43"
									y="-25"
									fill={color.accent}
									fontSize="8"
									fontFamily="sans-serif"
									letterSpacing="1"
								>
									{target[2]}
								</text>
							</g>
						)}
					</>
				)}
			</g>
			{view === 'gate' && (
				<path
					fill="url(#gate)"
					fillRule="evenodd"
					opacity=".89"
					d={`M-300 -300 H1120 V850 H-300Z ${arch(410, 62 - movement * 16, 507 + movement * 75, 516)}`}
				/>
			)}
		</svg>
	);
};

const GardenPlan = ({accent, progress}: {accent: string; progress: number}) => (
	<g stroke={accent} fill="none">
		<path d="M150 65 H670 M180 86 H640 V451 H180Z" strokeWidth="2" />
		<path d="M186 70 C276 39 310 96 404 65 S540 76 644 51" opacity=".45" />
		<path
			d="M376 108 H444 V172 H376Z M350 99 H470 V180 H350Z"
			strokeWidth="2"
			fill="#11394b"
		/>
		{[354, 466].flatMap((x) =>
			[104, 175].map((y) => (
				<circle key={`${x}-${y}`} cx={x} cy={y} r="5" fill={accent} />
			)),
		)}
		{[198, 431].flatMap((x) =>
			[203, 331].map((y) => (
				<g key={`${x}-${y}`}>
					<rect
						x={x}
						y={y}
						width="190"
						height="108"
						fill="#114857"
						fillOpacity=".75"
					/>
					<path
						d={`M${x + 12} ${y + 11} h166 v86 h-166Z M${x + 95} ${y + 11} v86 M${x + 12} ${y + 54} h166`}
						opacity=".38"
					/>
				</g>
			)),
		)}
		<line
			x1="410"
			y1="452"
			x2="410"
			y2={452 - 280 * progress}
			strokeWidth="4"
		/>
		<g
			fill={accent}
			stroke="none"
			textAnchor="middle"
			fontFamily="system-ui"
			fontSize="11"
			letterSpacing="3"
		>
			<text x="410" y="55">
				YAMUNA RIVER
			</text>
			<text x="410" y="475">
				SOUTH GATE
			</text>
		</g>
	</g>
);

export const Inlay = ({
	accent,
	shade,
	progress,
}: {
	accent: string;
	shade: string;
	progress: number;
}) => {
	const rosettes: ReactNode[] = [];
	for (let row = 0; row < 3; row++) {
		for (let column = 0; column < 5; column++) {
			const x = column * 190 - 25 + row * 50;
			const y = row * 180 + 80;
			rosettes.push(
				<g
					key={`${row}-${column}`}
					transform={`translate(${x} ${y}) rotate(${row * 19 + progress * 21})`}
				>
					{Array.from({length: 8}, (_, i) => (
						<ellipse
							key={i}
							cy="-42"
							rx="14"
							ry="34"
							transform={`rotate(${i * 45})`}
							fill={i % 2 ? '#612f41' : '#2e6258'}
							stroke={accent}
							strokeWidth="1.4"
						/>
					))}
					<circle r="19" fill={shade} stroke={accent} />
					<circle r="7" fill={accent} />
					<circle r="85" fill="none" stroke={accent} strokeDasharray="2 7" />
				</g>,
			);
		}
	}
	return (
		<g>
			<rect x="-150" y="-260" width="1120" height="1030" fill="#242538" />
			{rosettes}
		</g>
	);
};

export const Sparkles = ({frame, accent}: {frame: number; accent: string}) => (
	<svg
		viewBox="0 0 820 520"
		preserveAspectRatio="none"
		style={{width: '100%', height: '100%', position: 'absolute', inset: 0}}
	>
		{Array.from({length: 29}, (_, i) => {
			const y = (i * 127 + 590 - frame * (0.16 + (i % 4) * 0.12)) % 520;
			const alpha = interpolate(
				Math.sin(frame / 37 + i),
				[-1, 1],
				[0.08, 0.34],
			);
			return (
				<circle
					key={i}
					cx={(i * 173 + frame * 0.21) % 820}
					cy={y}
					r={0.55 + (i % 5) * 0.24}
					fill={accent}
					opacity={alpha}
				/>
			);
		})}
	</svg>
);
