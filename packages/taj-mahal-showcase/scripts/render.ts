import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {
	existsSync,
	readFileSync,
	renameSync,
	statSync,
	writeFileSync,
} from 'node:fs';
import {mkdir} from 'node:fs/promises';
import {availableParallelism, totalmem} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {bundle} from '@remotion/bundler';
import {serializeSrt} from '@remotion/captions';
import {
	openBrowser,
	renderMedia,
	renderStill,
	selectComposition,
} from '@remotion/renderer';
import {captionLines, type Production} from '../src/production';
import {films, FPS, variants} from '../src/stories';
import {renderKeyframes} from './keyframe-export';

const script = fileURLToPath(import.meta.url);
const root = resolve(dirname(script), '..');
const out = resolve(
	process.env.TAJ_OUTPUT_DIR ?? join(root, '../../out/taj-mahal'),
);
const mode = process.argv[2];
const requested = process.argv[3];
if (!['previews', 'finals', 'stills', 'benchmark'].includes(mode)) {
	throw new Error(
		'Usage: bun scripts/render.ts <previews|finals|stills|benchmark> [composition ID]',
	);
}

const browserExecutable = process.env.CHROMIUM_PATH ?? '/usr/bin/chromium';
const concurrency = Math.max(
	1,
	Math.min(3, availableParallelism() - 1, Math.floor(totalmem() / 3e9)),
);
const finalScale = Number(process.env.TAJ_FINAL_SCALE ?? 1);
const engine = process.env.TAJ_FINAL_ENGINE ?? 'browser';
if (!['browser', 'keyframes'].includes(engine))
	throw new Error('TAJ_FINAL_ENGINE must be browser or keyframes');
if (![0.5, 1].includes(finalScale)) {
	throw new Error('TAJ_FINAL_SCALE must be 1 or 0.5');
}
if (!existsSync(browserExecutable)) {
	throw new Error(
		`Chromium is missing at ${browserExecutable}. Set CHROMIUM_PATH.`,
	);
}
const data = JSON.parse(
	readFileSync(join(root, 'public/production.json'), 'utf8'),
) as Record<string, Production>;
const wrapped = films.flatMap((film) => [
	{id: film.id, film},
	...(film === films[5]
		? variants.map(({suffix}) => ({id: `${film.id}-${suffix}`, film}))
		: []),
]);
const jobs = wrapped.filter(({id, film}) =>
	requested ? id === requested : mode === 'finals' || id === film.id,
);
if (!jobs.length) {
	throw new Error(`No composition matches ${requested}`);
}

await Promise.all(
	['previews', 'thumbnails', 'frames', 'subtitles', '.cache'].map((dir) =>
		mkdir(join(out, dir), {recursive: true}),
	),
);

const renderSet = async (name: string, enableCaching = true) => {
	const before = performance.now();
	const serveUrl = await bundle({
		entryPoint: join(root, 'src/index.tsx'),
		enableCaching,
	});
	console.log(
		`Bundle ${name}: ${((performance.now() - before) / 1000).toFixed(2)}s`,
	);
	return {serveUrl, bundleSeconds: (performance.now() - before) / 1000};
};

const build = await renderSet('workspace', mode !== 'benchmark');
const browser = await openBrowser('chrome', {browserExecutable});
const cachePath = join(out, '.cache/renders.json');
const manifestPath = join(out, 'render-performance.json');
type Timing = {
	engine?: string;
	id: string;
	mode: string;
	seconds: number;
	bundleSeconds: number;
	frames: number;
	width: number;
	height: number;
};
const cache: Record<string, string> = existsSync(cachePath)
	? JSON.parse(readFileSync(cachePath, 'utf8'))
	: {};
const timings: Timing[] = existsSync(manifestPath)
	? JSON.parse(readFileSync(manifestPath, 'utf8'))
	: [];
const source = createHash('sha256');
for (const name of [
	'film.tsx',
	'index.tsx',
	'monument.tsx',
	'production.ts',
	'stories.ts',
]) {
	source.update(readFileSync(join(root, 'src', name), 'utf8'));
}
source.update(readFileSync(script, 'utf8'));
source.update(readFileSync(join(root, 'scripts/keyframe-export.ts'), 'utf8'));
source.update(readFileSync(join(root, '../../bun.lock'), 'utf8'));
const codeHash = source.digest('hex');

function saveJson(path: string, value: unknown) {
	writeFileSync(path + '.tmp', JSON.stringify(value, null, 2) + '\n');
	renameSync(path + '.tmp', path);
}

function subtitles(id: string, production: Production) {
	const srt = serializeSrt({
		lines: production.scenes.flatMap((scene) => captionLines(scene.words)),
	});
	writeFileSync(join(out, 'subtitles', id + '.srt'), srt + '\n');
	writeFileSync(
		join(out, 'subtitles', id + '.vtt'),
		'WEBVTT\n\n' + srt.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2') + '\n',
	);
	saveJson(
		join(out, 'subtitles', id + '.json'),
		production.scenes.flatMap(({words}) => words),
	);
}

async function renderMovie(
	{id, film}: (typeof jobs)[number],
	renderMode: string,
	set: Awaited<ReturnType<typeof renderSet>>,
) {
	const production = data[film.id];
	const preview = renderMode !== 'finals';
	const scale = preview
		? 1 / 6
		: id === films[5].id ||
			  id.endsWith('-square') ||
			  id.endsWith('-portrait-4x5')
			? 1
			: finalScale;
	const output = join(
		out,
		preview ? 'previews' : '',
		id +
			(renderMode === 'previews' || !preview ? '' : '-' + renderMode) +
			'.mp4',
	);
	const key = createHash('sha256')
		.update(
			JSON.stringify([codeHash, id, production, scale, renderMode, engine]),
		)
		.update(
			Uint8Array.from(
				readFileSync(join(root, 'public/generated', film.id + '.wav')),
			),
		)
		.digest('hex');
	if (
		!renderMode.startsWith('benchmark') &&
		cache[output] === key &&
		existsSync(output) &&
		statSync(output).size > 0
	) {
		console.log(`Resume ${id}: already rendered`);
		return;
	}
	const composition = await selectComposition({
		serveUrl: set.serveUrl,
		id,
		puppeteerInstance: browser,
	});
	// The preview shows the opening hook. The stills pass covers every subsequent scene.
	const frames = preview ? 3 * FPS : composition.durationInFrames;
	const temporary = output.replace(/\.mp4$/, '.partial.mp4');
	const before = performance.now();
	let reported = -1;
	if (!preview && engine === 'keyframes') {
		await renderKeyframes({
			serveUrl: set.serveUrl,
			composition,
			puppeteerInstance: browser,
			audio: join(root, 'public/generated', film.id + '.wav'),
			output: temporary,
			production,
			scale,
			index: films.indexOf(film),
			onShot: (done, total) =>
				console.log(`${id} keyframes ${done}/${total} shots`),
		});
	} else {
		await renderMedia({
			serveUrl: set.serveUrl,
			composition,
			puppeteerInstance: browser,
			codec: 'h264',
			audioCodec: 'aac',
			audioBitrate: '192k',
			outputLocation: temporary,
			scale,
			concurrency,
			imageFormat: 'jpeg',
			jpegQuality: 89,
			x264Preset: 'ultrafast',
			crf: preview ? 23 : 18,
			colorSpace: 'bt709',
			frameRange: preview ? [0, frames - 1] : null,
			onProgress: ({progress}) => {
				const step = Math.floor(progress * 10);
				if (step > reported) {
					reported = step;
					console.log(`${id} ${renderMode} ${step * 10}%`);
				}
			},
		});
	}
	renameSync(temporary, output);
	cache[output] = key;
	saveJson(cachePath, cache);
	const seconds = (performance.now() - before) / 1000;
	timings.push({
		id,
		mode: renderMode,
		engine: preview ? 'browser' : engine,
		seconds,
		bundleSeconds: set.bundleSeconds,
		frames,
		width: Math.round(composition.width * scale),
		height: Math.round(composition.height * scale),
	});
	saveJson(manifestPath, timings);
	console.log(`${id} ${renderMode} done in ${seconds.toFixed(2)}s`);
}

try {
	if (mode === 'stills') {
		for (const {id, film} of jobs) {
			const production = data[film.id];
			subtitles(id, production);
			const composition = await selectComposition({
				serveUrl: build.serveUrl,
				id,
				puppeteerInstance: browser,
			});
			for (const [scene, timing] of production.scenes.entries()) {
				await renderStill({
					serveUrl: build.serveUrl,
					composition,
					puppeteerInstance: browser,
					frame: timing.startFrame + Math.min(45, timing.frames - 1),
					scale: 1 / 4,
					imageFormat: 'jpeg',
					output: join(
						out,
						'frames',
						`${id}-${String(scene + 1).padStart(2, '0')}.jpg`,
					),
				});
			}
			await renderStill({
				serveUrl: build.serveUrl,
				composition,
				puppeteerInstance: browser,
				frame: 29,
				scale: 1 / 3,
				imageFormat: 'jpeg',
				output: join(out, 'thumbnails', id + '.jpg'),
			});
			console.log(`${id}: stills and subtitle exports complete`);
		}
		if (!requested || requested === films[9].id) {
			const id = films[9].id;
			const composition = await selectComposition({
				serveUrl: build.serveUrl,
				id: id + '-neutral',
				puppeteerInstance: browser,
			});
			const paths: string[] = [];
			for (const index of [0, 1, 3, 4]) {
				const suffix = String(index + 1).padStart(2, '0');
				const output = join(out, 'frames', id + '-neutral-' + suffix + '.jpg');
				await renderStill({
					serveUrl: build.serveUrl,
					composition,
					puppeteerInstance: browser,
					frame: data[id].scenes[index].startFrame + 45,
					scale: 1 / 4,
					imageFormat: 'jpeg',
					output,
				});
				paths.push(output, join(out, 'frames', id + '-' + suffix + '.jpg'));
			}
			const ff = spawnSync(
				'ffmpeg',
				[
					'-v',
					'error',
					'-y',
					...paths.flatMap((p) => ['-i', p]),
					'-filter_complex',
					'xstack=inputs=8:layout=0_0|w0_0|0_h0|w0_h0|0_h0+h2|w0_h0+h2|0_h0+h2+h4|w0_h0+h2+h4',
					'-frames:v',
					'1',
					'-update',
					'1',
					join(out, 'sunrise-to-sunset-comparison.jpg'),
				],
				{stdio: 'inherit'},
			);
			if (ff.status !== 0) {
				throw new Error('Could not create the visual comparison contact sheet');
			}
		}
	} else if (mode === 'benchmark') {
		const item = wrapped.find(({film}) => film === films[3])!;
		await renderMovie(item, 'benchmark-cold', build);
		const warm = await renderSet('warm');
		await renderMovie(item, 'benchmark-warm', warm);
	} else {
		for (const job of jobs) {
			await renderMovie(job, mode, build);
		}
	}
} finally {
	await browser.close({silent: true});
}
