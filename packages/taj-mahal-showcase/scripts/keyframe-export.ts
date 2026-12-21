import {spawn} from 'node:child_process';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {renderStill, type RenderStillOptions} from '@remotion/renderer';
import {captionPages, type Production} from '../src/production';
import {FPS} from '../src/stories';

type ArtworkInput = Pick<
	RenderStillOptions,
	'serveUrl' | 'composition' | 'puppeteerInstance'
>;
type Options = ArtworkInput & {
	audio: string;
	output: string;
	production: Production;
	scale: number;
	index: number;
	onShot: (done: number, total: number) => void;
};

const runFfmpeg = (cwd: string, params: string[]) =>
	new Promise<void>((resolve, reject) => {
		const proc = spawn(
			'ffmpeg',
			['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', ...params],
			{cwd, stdio: 'inherit'},
		);
		proc.once('error', reject);
		proc.once('close', (exit) =>
			exit === 0
				? resolve()
				: reject(new Error(`FFmpeg exited with code ${exit}`)),
		);
	});

const time = (centiseconds: number) => {
	const n = Math.max(0, centiseconds);
	const integer = (value: number) =>
		Math.floor(value).toString().padStart(2, '0');
	return `${Math.floor(n / 360000)}:${integer((n / 6000) % 60)}:${integer((n / 100) % 60)}.${integer(n % 100)}`;
};
const assText = (text: string) =>
	text.replaceAll('\\', '＼').replaceAll('{', '｛').replaceAll('}', '｝');

function assSubtitles(
	scene: Production['scenes'][number],
	from: number,
	frames: number,
	width: number,
	height: number,
	index: number,
) {
	const vertical = width < height * 1.2;
	const rail = !vertical && [1, 9].includes(index);
	const unit = Math.min(width / 100, height / 59);
	const fontSize = Math.round(unit * (vertical ? 4.1 : 2.65));
	const margin = Math.round(width * (vertical ? 0.09 : rail ? 0.15 : 0.22));
	const x = rail ? Math.round(width * 0.35) : Math.round(width * 0.5);
	const y = height - Math.round(height * (vertical ? 0.115 : 0.106));
	const accent = [
		'88CAFF',
		'E3F282',
		'96DFDF',
		'8ED1F3',
		'8DC0FF',
		'88CAFF',
		'96DFDF',
		'EFC7CE',
		'94D2F4',
		'EFC7CE',
	][index];
	const header = `[Script Info]
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Captions,DejaVu Sans,${fontSize},&H00EAF8FF,&H00${accent},&H0017120B,&H78000000,${[5, 6].includes(index) ? -1 : 0},0,0,0,100,100,0,0,1,${Math.round(unit * 0.105)},${Math.round(unit * 0.07)},2,${margin},${margin},0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
	const startMs = (from / FPS) * 1000;
	const endMs = ((from + frames) / FPS) * 1000;
	const events: string[] = [];
	for (const page of captionPages(scene.words)) {
		const pageEnd = page.tokens.at(-1)!.toMs;
		const breaks = Array.from(
			new Set(page.tokens.flatMap(({fromMs, toMs}) => [fromMs, toMs])),
		).sort((a, b) => a - b);
		for (const [i, breakpoint] of breaks.slice(0, -1).entries()) {
			const end = Math.min(endMs, breaks[i + 1], pageEnd);
			const start = Math.max(startMs, breakpoint);
			const startTime = Math.round((start - startMs) / 10);
			const endTime = Math.round((end - startMs) / 10);
			if (endTime <= startTime) continue;
			const text = page.tokens
				.map(({text: token, fromMs, toMs}) => {
					const value = assText(token);
					return fromMs <= breakpoint && toMs > breakpoint
						? `{\\c&H${accent}&}${value}{\\c}`
						: value;
				})
				.join('')
				.trimStart();
			events.push(
				`Dialogue: 0,${time(startTime)},${time(endTime)},Captions,,0,0,0,,{\\pos(${x},${y})}${text}`,
			);
		}
	}
	return header + events.join('\n') + '\n';
}

export async function renderKeyframes({
	audio,
	output,
	production,
	scale,
	index,
	onShot,
	serveUrl,
	composition,
	puppeteerInstance,
}: Options) {
	const directory = await mkdtemp(join(tmpdir(), 'taj-shots-'));
	const {width, height} = composition;
	const w = Math.round(width * scale);
	const h = Math.round(height * scale);
	const shots = production.scenes.flatMap((scene, sceneIndex) => {
		const first = Math.min(96, Math.ceil(scene.frames * 0.39));
		return [
			{
				scene,
				sceneIndex,
				part: 0,
				from: scene.startFrame,
				frames: first,
				pose: scene.startFrame + Math.min(42, first - 1),
			},
			{
				scene,
				sceneIndex,
				part: 1,
				from: scene.startFrame + first,
				frames: scene.frames - first,
				pose: scene.startFrame + Math.floor(scene.frames * 0.58),
			},
		];
	});
	try {
		const artwork = {
			...composition,
			props: {...composition.props, artworkOnly: true},
		};
		const segments: string[] = [];
		for (const [position, shot] of shots.entries()) {
			const image = join(directory, 'shot.jpg');
			await renderStill({
				serveUrl,
				composition: artwork,
				puppeteerInstance,
				output: image,
				frame: shot.pose,
				scale,
				imageFormat: 'jpeg',
				jpegQuality: 94,
			});
			await writeFile(
				join(directory, 'caption.ass'),
				assSubtitles(shot.scene, shot.from, shot.frames, w, h, index),
			);
			const drift = (shot.sceneIndex + shot.part) % 2 === 0 ? 1 : -1;
			const direction = shot.part === 0 ? 1 : -1;
			const local = `on/${Math.max(1, shot.frames - 1)}`;
			const zoom = `1.014+0.032*${direction === 1 ? local : `(1-${local})`}`;
			const dimension = `${w}x${h}`;
			const base = `zoompan=z='${zoom}':x='iw/2-iw/zoom/2+${drift}*iw*.005*sin(${local}*PI)':y='ih/2-ih/zoom/2-ih*.003*sin(${local}*PI)':d=${shot.frames}:s=${dimension}:fps=${FPS},setsar=1,format=yuv420p`;
			const filename = `segment-${position}.mp4`;
			const args = [
				'-filter_threads',
				'1',
				'-filter_complex_threads',
				'1',
				'-i',
				image,
			];
			if (index === 7) {
				const span = (shot.frames / FPS).toFixed(9);
				args.push(
					'-ss',
					(shot.from / FPS).toFixed(9),
					'-t',
					span,
					'-i',
					audio,
					'-filter_complex',
					`[0:v]${base}[background];[1:a]aformat=channel_layouts=mono,showwaves=s=${Math.floor(w * 0.8)}x${Math.floor(h * 0.096)}:mode=line:r=30:colors=0xDAD1FB,format=yuva420p,colorkey=0x000000:0.06:0.16[wave];[background][wave]overlay=(W-w)/2:H*.76:repeatlast=0,ass=caption.ass[video]`,
					'-map',
					'[video]',
				);
			} else {
				args.push('-vf', `${base},ass=caption.ass`);
			}
			args.push(
				'-an',
				'-frames:v',
				String(shot.frames),
				'-c:v',
				'libx264',
				'-threads',
				'3',
				'-preset',
				'ultrafast',
				'-crf',
				'18',
				'-pix_fmt',
				'yuv420p',
				'-colorspace',
				'bt709',
				'-color_primaries',
				'bt709',
				'-color_trc',
				'bt709',
				filename,
			);
			await runFfmpeg(directory, args);
			segments.push(`file '${filename}'`);
			onShot(position + 1, shots.length);
		}
		await writeFile(join(directory, 'shots.txt'), segments.join('\n') + '\n');
		await runFfmpeg(directory, [
			'-f',
			'concat',
			'-safe',
			'0',
			'-i',
			'shots.txt',
			'-i',
			audio,
			'-map',
			'0:v',
			'-map',
			'1:a',
			'-c:v',
			'copy',
			'-c:a',
			'aac',
			'-ar',
			'48000',
			'-ac',
			'2',
			'-b:a',
			'192k',
			'-movflags',
			'+faststart',
			output,
		]);
	} finally {
		await rm(directory, {recursive: true, force: true});
	}
}
