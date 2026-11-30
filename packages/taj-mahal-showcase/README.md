# Taj Mahal documentary showcase

Ten independently renderable Remotion films. The illustrations, schematic
plans, original score and simulated river ambience are generated from source.
Every film identifies its visuals as illustrations. Narrative source
references and asset credits are in [asset-attribution.json](asset-attribution.json).

## Director’s cut

[Taj Mahal — Stone, Light & Time](videos/taj-mahal-director-cut.mp4) is a
three-minute motion film at 1920×1080 and 30 FPS. The twelve chapters combine
continuous camera movement and procedural graphics with an
original score, narration and word-timed captions.

| Sequence                                                          | Features used in the film                                                                                                                                                     |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| River, commission, garden approach, reflection, light, and return | Lit Three.js architecture, animated perspective camera, procedural marble, parallax, atmospheric sky, planar reflections and water shaders                                    |
| Terrace, dome, and site plan                                      | Staggered Remotion springs and eased interpolation, projected wire geometry, tracer paths, shape constructors and the animated `gridlines()` shader                           |
| Inlay and history                                                 | Spring-driven assembly, path evolution and morphing, moving layers, procedural materials and editorial type                                                                   |
| Sound                                                             | Three-dimensional wire shape, moving peak trace and three frequency bands driven by the mastered mix                                                                          |
| Titles, cuts, and export                                          | `Trail` motion blur, transform helpers, `TransitionSeries` with push cuts, iris, wipes, slides and dissolves, `lightLeak()` effects, timed captions, and `renderMediaOnWeb()` |

The score uses scene-specific arrangements, synced cut accents, positional
reflections and speech-keyed ducking. The director render keeps verified
chapter segments for retries and joins the native 30 FPS frames before adding
the stereo master. No external media downloads are required at render time.

Run from `packages/taj-mahal-showcase` after the workspace build below.
Chromium with H.264 WebCodecs and WebGL is required for the full visual render.

```sh
bun run director:prepare
bun run director:render preview
bun run director:render
bun run director:verify
```

Studio lists the composition as `taj-mahal-director-cut`. By default, the
master, SRT and QA report go to `out/taj-mahal-director/`. Use
`bun run director:render preview 5` to render a short sample around a
particular chapter's opening.

## Taj Mahal in Motion

[Taj Mahal in Motion](videos/taj-mahal-in-motion.mp4) is a three-minute film
rendered at 1920×1080 and 30 FPS. Twelve chapters follow the Yamuna, examine
the architecture and garden, and follow the changing light back to the river.
The monument uses a procedural mesh with an orbiting perspective camera.
The reflection is redrawn from that moving mesh and displaced in bands by a
frame-based wave. The film includes original local narration, music,
and word-aligned captions.

| Sequences                    | Remotion features in the finished film                                                                                      |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| River, approach, and closing | `useCurrentFrame()`, easing, deterministic `noise2D()`, camera projection and layered parallax                              |
| Plinth and dome              | `spring()` animates the assembly, with callouts anchored to the moving mesh                                                 |
| Garden and inlay             | `gridlines()` on a moving `Solid` effect layer, `evolvePath()`, `getPointAtLength()`, `interpolatePath()` and `makeSpark()` |
| History, sound, and light    | Keyframed timeline motion, waveform and FFT bands computed from the mix, and `interpolateColors()`                          |
| Whole film                   | `TransitionSeries` with fades and spring slides, `makeTransform()`, `createTikTokStyleCaptions()`, and `renderMediaOnWeb()` |

Run from `packages/taj-mahal-showcase` after the workspace install and filtered
build below. Chromium needs H.264 WebCodecs encoding and WebGL support for the
garden grid. The renderer launches an isolated local Chromium instance.

```sh
bun run motion:prepare
bun run motion:render preview
bun run motion:render
bun run motion:verify
```

The composition is selectable in Studio as `taj-mahal-in-motion`. The browser
renderer draws all frames, including fades and slides. FFmpeg attaches the
normalized stereo soundtrack and verifies the master. The default output is
`out/taj-mahal-motion/` from the repository root, with the MP4, SRT, render
timings and QA. The QA decodes the film and measures adjacent-frame changes
above the subtitle region in each chapter.

## Reproduce the collection

Use Linux with Bun 1.4.3, a maintained Node release, Python 3.12 with venv,
FFmpeg, FFprobe, Chromium and enough temporary space for local rendering.
The workspace CLI, bundler and renderer packages must be built.

```sh
# From the repository root
bun install --frozen-lockfile --filter remotion-monorepo --filter '@remotion/taj-mahal-showcase...'
bun run build --filter='@remotion/taj-mahal-showcase...' --filter='!@remotion/example-videos' --only --concurrency=1

cd packages/taj-mahal-showcase
bun run produce
```

The batch downloads the fixed Kokoro release assets from GitHub, installs a
Python virtual environment, generates and aligns narration, prepares the stereo
mix, renders opening previews and representative scene frames, runs QA, renders
the full collection, then measures the timeline preview with cold and warm
bundler caches. Source hashes, audio and render options determine whether a
completed video can be reused. A failed render leaves the prior successful
output in place. All generated output stays outside Git.

Set `CHROMIUM_PATH` if Chromium is installed elsewhere. `TAJ_TOOLS_DIR` and
`TAJ_OUTPUT_DIR` can relocate the virtual environment/model cache and output.
Default output is `out/taj-mahal/` from the repository root. The standard build
renders 3840×2160 for landscape and 1080×1920 for the primary social film.
If local 4K rendering exceeds the available resources, set
`TAJ_FINAL_SCALE=0.5` for 1920×1080 landscape, and use the same setting during
verification. The vertical, square and 4:5 outputs retain their native sizes.

The default engine renders every frame in Remotion. For CPU-constrained
machines, set `TAJ_FINAL_ENGINE=keyframes`. This mode captures two authored
Remotion poses per scene at output resolution, then uses FFmpeg for the
continuous pan and crop, word-level caption overlay, waveform on film 08
and H.264/AAC encoding. The resulting film uses the shot poses and timing
from the original composition. Studio and the browser engine retain the
continuous SVG effects, graph drawing and frame-based grade interpolation.

```sh
bun run produce prepare
bun run dev

# Preview, render and verify an individual composition
bun run produce previews 02-architectural-genius
bun run produce finals 02-architectural-genius
bun run produce verify 02-architectural-genius
```

Kokoro runs with the ONNX CPU execution provider by default. To use hardware
acceleration, install the compatible ONNX Runtime build in the production
environment and set `KOKORO_PROVIDER` to a provider reported by that build.
The narration cache incorporates text, voice, language, speed, the model
release and the alignment version. PocketSphinx aligns the known English
transcript to audio with an explicit pronunciation dictionary for proper names.
Timed JSON, SRT and VTT come from that acoustic alignment. Review proper names
and tight transitions by ear before distribution.

## Features exercised

| Film                     | Implemented demonstration                                                                                    |
| ------------------------ | ------------------------------------------------------------------------------------------------------------ |
| An Eternal Love Story    | Kokoro scene timing, deterministic camera moves, typography and timed chapter cuts                           |
| The Architectural Genius | `Easing.bezier()`, `springTiming()`, procedural SVG diagrams, `evolvePath()` and animated garden plan        |
| Exploring the Beauty     | SVG gate mask, parallax and labels placed at architectural coordinates in the same moving scene              |
| Through the Centuries    | Reusable shots, dated timeline, cold/warm bundle timings for the same opening, source-keyed output reuse     |
| A Cinematic Masterpiece  | Deterministic reflections, layered color gradients, animated light and atmospheric particles                 |
| Taj Mahal in 60 Seconds  | 9:16, 16:9, 1:1 and 4:5 layouts, separately composed camera crop, safe-area text and aligned word highlights |
| Ten Fascinating Facts    | Numbered segments, `createTikTokStyleCaptions()`, searchable text and `serializeSrt()` export                |
| The Sounds and Soul      | Rendered-audio peak and FFT data, low-band onset indicator, sidechain ducking and normalized stereo          |
| An Ultra HD Documentary  | Local Remotion render queue, frame concurrency, parallel encoding and progress                               |
| From Sunrise to Sunset   | Frame-interpolated grades, neutral and graded versions, same-frame comparison contact sheet                  |

Labels in Travel follow defined SVG points through the camera transform. The
pipeline uses authored framing, cuts and track positions. It does not claim
AI scene editing, learned object tracking or AI reframing. The project uses SVG
and CSS for visual effects. It does not claim use of a VFX node editor, WebGPU
shaders or camera stabilization. The measured cache tests use the existing
bundler, and resume skips complete outputs. No persistent intermediate frame
cache or distributed workers are configured. The grade comparison is a pair of
deterministic composition states, with versions managed as source in Git.

## Output and checks

- `*.mp4` contains the primary films and three social variants.
- `previews/`, `frames/` and `thumbnails/` hold opening previews, all scene samples and poster frames.
- `narration/`, `scripts/` and `subtitles/` hold source WAVs, the scene narration scripts, and synchronized cue exports.
- `asset-attribution.json`, `render-performance.json`, `quality-finals.json` and `generation-manifest.json` record provenance, timings, verification and output metadata.
- `sunrise-to-sunset-comparison.jpg` compares neutral (left) and graded (right) output.
- `bun run check` and `bun run test` validate the showcase TypeScript and cue grouping.

FFprobe verifies format, frame count, codec, stereo and dimensions. FFmpeg
decodes every final, checks for sustained near-black frames and measures
integrated loudness and true peaks. Automated checks verify that every word
cue is ordered and stays within its scene. Those checks complement playback
and visual review of the sampled frames.
