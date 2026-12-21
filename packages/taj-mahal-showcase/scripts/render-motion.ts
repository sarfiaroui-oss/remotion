import {spawn, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {
	copyFile,
	stat,
	mkdir,
	mkdtemp,
	rename,
	rm,
	writeFile,
} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {serializeSrt} from '@remotion/captions';
import {chromium} from 'playwright';
import {motionStory} from '../src/motion/story';
import {captionLines, type Production} from '../src/production';

const root = resolve(import.meta.dir, '..');
const director = process.argv[2] === 'director';
const mode = process.argv[director ? 3 : 2] ?? 'final';
const requestedScene =
	director && process.argv[4] !== undefined ? Number(process.argv[4]) : null;
if (
	(mode !== 'preview' && mode !== 'final') ||
	(requestedScene !== null &&
		(mode !== 'preview' ||
			!Number.isInteger(requestedScene) ||
			requestedScene < 1 ||
			requestedScene > 12))
) {
	throw new Error(
		'Usage: bun run motion:render [preview|final] or bun run director:render [preview [scene]|final]',
	);
}
const preview = mode === 'preview';
const id = director ? 'taj-mahal-director-cut' : motionStory.id;
const output = resolve(
	director
		? (process.env.TAJ_DIRECTOR_OUTPUT_DIR ??
				join(root, '../../out/taj-mahal-director'))
		: (process.env.TAJ_MOTION_OUTPUT_DIR ??
				join(root, '../../out/taj-mahal-motion')),
);
const publicRoot = join(root, 'public/generated/motion');
const productionFile = director
	? join(output, 'director-production.json')
	: join(publicRoot, 'production.json');
const preparedAudio = director
	? join(output, 'director-mix.wav')
	: join(publicRoot, 'generated', id + '.wav');
const data = (
	(await Bun.file(productionFile).json()) as Record<string, Production>
)[motionStory.id];
if (
	data.frames < 5400 ||
	data.signal?.length !== data.frames ||
	data.scenes.length !== motionStory.scenes.length
) {
	throw new Error(
		'Motion production requires three minutes of timed scenes and a per-frame audio signal.',
	);
}
await mkdir(output, {recursive: true});
const previewFile =
	requestedScene === null
		? 'motion-preview.mp4'
		: `motion-preview-${requestedScene}.mp4`;
const final = join(output, preview ? previewFile : id + '.mp4');
const build = await Bun.build({
	entrypoints: [
		join(
			root,
			director ? 'scripts/director-browser.ts' : 'scripts/motion-browser.ts',
		),
	],
	target: 'browser',
	minify: true,
	define: {'process.env.NODE_ENV': '"production"'},
});
if (!build.success) throw new Error(build.logs.map(String).join('\n'));
const renderDigest = createHash('sha256')
	.update(new Uint8Array(await build.outputs[0].arrayBuffer()))
	.update(JSON.stringify(data))
	.digest('hex');
const scratch = await mkdtemp(join(output, '.render-'));
const raw = join(scratch, 'video.mp4');
const partial = join(scratch, 'master.mp4');
const audio = join(scratch, 'mix.wav');
const productionJson = JSON.stringify({[id]: data});
const route = '/browser.js';
let saveAt = raw;
const server = Bun.serve({
	hostname: '127.0.0.1',
	port: 0,
	idleTimeout: 180,
	// A three-minute H.264 master can exceed the default 128 MiB body limit.
	maxRequestBodySize: 1024 ** 3,
	async fetch(request) {
		switch (new URL(request.url).pathname) {
			case '/':
				return new Response(
					'<!doctype html><meta charset="utf-8"><title>Taj Mahal motion render</title>',
					{headers: {'Content-Type': 'text/html'}},
				);
			case route:
				return new Response(build.outputs[0], {
					headers: {'Content-Type': 'text/javascript'},
				});
			case '/favicon.ico':
				return new Response(null, {status: 204});
			case '/production.json':
				return new Response(productionJson, {
					headers: {'Content-Type': 'application/json'},
				});
			case '/output':
				if (request.method !== 'POST' || !request.body)
					return new Response(null, {status: 405});
				await Bun.write(saveAt, new Response(request.body));
				return new Response(null, {status: 204});
			default:
				return new Response(null, {status: 404});
		}
	},
});

const concatTimeline = async (segments: string[]) => {
	const list = join(scratch, 'clips.txt');
	await writeFile(
		list,
		segments
			.map((path) => `file '${path.replaceAll("'", "'\\''")}'`)
			.join('\n') + '\n',
	);
	return ['-f', 'concat', '-safe', '0', '-i', list];
};

const verifySegment = (path: string, frames: number) => {
	const probe = spawnSync(
		'ffprobe',
		[
			'-v',
			'error',
			'-select_streams',
			'v:0',
			'-show_entries',
			'stream=codec_name,nb_frames,has_b_frames,width,height,r_frame_rate',
			'-of',
			'json',
			path,
		],
		{encoding: 'utf8'},
	);
	if (probe.status !== 0) return false;
	const stream = JSON.parse(probe.stdout).streams[0];
	return (
		stream?.codec_name === 'h264' &&
		Number(stream.nb_frames) === frames &&
		stream.has_b_frames === 0 &&
		stream.width === 1920 &&
		stream.height === 1080 &&
		stream.r_frame_rate === '30/1'
	);
};

const ffmpeg = (args: string[]) =>
	new Promise<void>((accept, reject) => {
		const command = spawn(
			'ffmpeg',
			['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', ...args],
			{stdio: 'inherit'},
		);
		command.once('error', reject);
		command.once('close', (code) =>
			code === 0 ? accept() : reject(new Error(`FFmpeg exited with ${code}`)),
		);
	});

try {
	if (!preview) await copyFile(preparedAudio, audio);
	const browser = await chromium.launch({
		executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
		headless: true,
		args: [
			'--enable-unsafe-swiftshader',
			'--disable-dev-shm-usage',
			'--disable-background-timer-throttling',
		],
	});
	try {
		const page = await browser.newPage({viewport: {width: 1920, height: 1080}});
		page.on('console', (message) => {
			if (message.type() === 'error' || message.text().startsWith('Encoded '))
				console.log(message.text());
		});
		page.on('pageerror', (error) => console.error(error.message));
		await page.goto(server.url.href);
		const render = async (
			frameRange: [number, number] | null,
			destination: string,
		) => {
			saveAt = destination;
			return page.evaluate(
				async ({url, range}) => {
					const {renderMotion} = (await import(
						url
					)) as typeof import('./motion-browser');
					return renderMotion(range);
				},
				{url: route, range: frameRange},
			);
		};
		const encodedTimeline = [];
		let elapsed = 0;
		let numBytes = 0;
		if (preview || director) {
			const selected =
				requestedScene !== null
					? [requestedScene - 1]
					: director
						? data.scenes.map((_, i) => i)
						: [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
			const cache = join(output, '.picture-cache', renderDigest);
			if (!preview) await mkdir(cache, {recursive: true});
			for (const index of selected) {
				const scene = data.scenes[index];
				const start = preview
					? director
						? Math.max(0, scene.startFrame - 10)
						: scene.startFrame + (index === 0 ? 32 : index === 2 ? 63 : 23)
					: scene.startFrame;
				const stop = preview
					? Math.min(data.frames - 1, start + (director ? 89 : 54))
					: scene.startFrame + scene.frames - 1;
				const name = `shot-${String(index + 1).padStart(2, '0')}.mp4`;
				const destination = join(preview ? scratch : cache, name);
				const segment = join(scratch, `render-${name}`);
				if (preview || !verifySegment(destination, stop - start + 1)) {
					const result = await render([start, stop], segment);
					if (!verifySegment(segment, stop - start + 1))
						throw new Error(`Invalid output for shot ${index + 1}`);
					await rename(segment, destination);
					elapsed += result.seconds;
					console.log(
						`${preview ? 'Preview' : 'Chapter'} ${index + 1} rendered in ${result.seconds.toFixed(2)}s`,
					);
				} else {
					console.log(`Reusing verified chapter ${index + 1}`);
				}
				numBytes += (await stat(destination)).size;
				encodedTimeline.push(destination);
			}
		}
		if (preview) {
			await ffmpeg([
				...(await concatTimeline(encodedTimeline)),
				'-map',
				'0:v:0',
				'-c:v',
				'copy',
				'-movflags',
				'+faststart',
				partial,
			]);
		} else {
			let videoInput;
			if (director) {
				videoInput = await concatTimeline(encodedTimeline);
			} else {
				const result = await render(null, raw);
				elapsed = result.seconds;
				numBytes = result.bytes;
				videoInput = ['-i', raw];
			}
			await ffmpeg([
				...videoInput,
				'-i',
				audio,
				'-map',
				'0:v:0',
				'-map',
				'1:a:0',
				'-c:v',
				'copy',
				...(director
					? ['-bsf:v', 'setts=pts=N/(30*TB):dts=N/(30*TB):duration=1/(30*TB)']
					: []),
				'-c:a',
				'aac',
				'-b:a',
				'192k',
				'-ar',
				'48000',
				'-ac',
				'2',
				'-movflags',
				'+faststart',
				partial,
			]);
			const caption = serializeSrt({
				lines: data.scenes.flatMap((scene) => captionLines(scene.words)),
			});
			await writeFile(join(output, id + '.srt'), caption + '\n');
			await writeFile(
				join(output, 'render.json'),
				JSON.stringify(
					{
						seconds: elapsed,
						bytes: numBytes,
						frames: data.frames,
						encodedSegments: director ? encodedTimeline.length : 1,
						encoder: '@remotion/web-renderer (H.264 WebCodecs)',
					},
					null,
					2,
				) + '\n',
			);
		}
		await rename(partial, final);
		console.log(final);
	} finally {
		await browser.close();
	}
} finally {
	server.stop();
	await rm(scratch, {recursive: true, force: true});
}
