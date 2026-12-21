"""Score the Taj Mahal director's cut against the existing voice and frame timings."""

import argparse
import json
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import soundfile as sf

RATE = 48000
FPS = 30
FILM = "taj-mahal-in-motion"
LOUDNESS = "loudnorm=I=-14:TP=-1.8:LRA=8"

# Open voicings leave space for the narrator in the middle octave.
HARMONY = {
    "Dm": (38, 50, 57, 65, 69),
    "Bb": (34, 46, 53, 62, 65),
    "F": (41, 53, 60, 65, 69),
    "C": (36, 48, 55, 64, 67),
    "Gm": (43, 55, 62, 70, 74),
    "A": (33, 45, 52, 61, 64),
}


@dataclass(frozen=True)
class Chapter:
    chords: tuple[str, ...]
    bpm: int
    strings: float
    plucks: float
    drums: float
    atmosphere: float


CHAPTERS = (
    Chapter(("Dm", "Bb", "Dm"), 64, .95, .58, .00, 1.00),
    Chapter(("Dm", "F", "Bb", "A"), 62, 1.00, .45, .00, .38),
    Chapter(("Dm", "Gm", "Dm"), 93, .65, .57, .88, .30),
    Chapter(("F", "C", "Bb", "A"), 74, 1.02, .63, .27, .40),
    Chapter(("Bb", "F", "C", "Dm"), 91, .65, 1.00, .45, .62),
    Chapter(("Dm", "F", "Gm", "A"), 98, .86, .76, .85, .44),
    Chapter(("F", "Bb", "Gm", "A"), 83, .58, 1.00, .20, .26),
    Chapter(("Dm", "Bb", "F"), 67, 1.00, .45, .04, 1.00),
    Chapter(("Gm", "Dm", "Bb", "A"), 77, .73, .50, .41, .43),
    Chapter(("Dm", "C", "Bb", "A"), 102, .56, .78, 1.00, .25),
    Chapter(("F", "Bb", "Gm", "Dm"), 80, 1.05, .65, .52, .66),
    Chapter(("Dm", "Bb", "A", "Dm"), 69, 1.07, .54, .15, .76),
)


def ffmpeg(*args):
    result = subprocess.run(
        ["ffmpeg", "-hide_banner", "-nostdin", "-y", *map(str, args)],
        capture_output=True,
    )
    if result.returncode:
        raise RuntimeError(result.stderr.decode(errors="replace"))
    return result


def frequency(note):
    return 440.0 * 2 ** ((note - 69) / 12)


def seconds(duration):
    return np.arange(round(duration * RATE), dtype=np.float32) / RATE


def add(mix, start, samples, gain, pan=0.0):
    first = round(start * RATE)
    skip = max(0, -first)
    first = max(first, 0)
    length = min(len(samples) - skip, len(mix) - first)
    if length <= 0:
        return
    signal = samples[skip:skip + length] * gain
    angle = (pan + 1) * np.pi / 4
    mix[first:first + length, 0] += np.cos(angle) * signal
    mix[first:first + length, 1] += np.sin(angle) * signal


def envelope(t, duration, attack, release):
    rise = np.sin(np.minimum(t / attack, 1.0) * np.pi / 2) ** 2
    fall = np.sin(np.minimum(np.maximum(duration - t, 0) / release, 1.0) * np.pi / 2) ** 2
    return rise * fall


def pad(t, note, seed):
    f = frequency(note)
    phase = 2 * np.pi * f * t
    flutter = .22 * np.sin(2 * np.pi * (4.4 + seed * .13) * t)
    flutter += .18 * np.sin(2 * np.pi * .47 * t + seed * .27)
    body = np.sin(phase + flutter) + .24 * np.sin(phase * 2 + flutter * 2)
    body += .085 * np.sin(phase * 3 + flutter * 3 + .7)
    bow = .85 + .15 * np.sin(2 * np.pi * .32 * t + seed * 1.11)
    return body * bow


def pluck(note, duration=.92, bright=False):
    t = seconds(duration)
    phase = 2 * np.pi * frequency(note) * t
    signal = np.zeros(len(t), np.float32)
    for partial in range(1, 8 if bright else 6):
        pitch = partial * (1 + partial ** 2 * (.0004 if bright else .00004))
        weight = np.sin(partial * .71) / partial ** 1.2
        decay = np.exp(-(2.9 + .62 * partial) * t)
        signal += weight * decay * np.sin(phase * pitch + partial * .43)
    return signal * envelope(t, duration, .006, .14)


def flute(note, duration):
    t = seconds(duration)
    phase = 2 * np.pi * frequency(note) * t + .2 * np.sin(2 * np.pi * 4.7 * t)
    body = np.sin(phase) + .16 * np.sin(phase * 2) + .052 * np.sin(phase * 3)
    return body * envelope(t, duration, .18, .35)


def drum(high):
    length = .43 if high else .58
    t = seconds(length)
    fundamental = 141 if high else 55
    decay = 12 if high else 8
    phase = 2 * np.pi * (fundamental * t + 5.5 * (1 - np.exp(-17 * t)))
    body = np.sin(phase) * np.exp(-decay * t)
    overtone = .26 * np.sin(phase * 2.27) * np.exp(-decay * 2.1 * t)
    knock = .12 * np.sin(phase * 5.1) * np.exp(-52 * t)
    return (body + overtone + knock) * envelope(t, length, .004, .13)


def ambience(t, rng, drift):
    """Band-shaped wind and river wash with a syllable-independent current."""
    steps = np.arange(0, len(t) + 621, 620)
    low = np.interp(np.arange(len(t)), steps, rng.normal(0, .68, len(steps)))
    detail_steps = np.arange(0, len(t) + 49, 48)
    surface = np.interp(np.arange(len(t)), detail_steps, rng.normal(0, .36, len(detail_steps)))
    swell = .54 + .24 * np.sin(2 * np.pi * .223 * t + drift)
    swell += .20 * np.sin(2 * np.pi * .371 * t - drift)
    return (low * .69 + surface * .31) * swell


def transition(rng, duration=.91):
    t = seconds(duration)
    control = np.arange(0, len(t) + 30, 29)
    air = np.interp(np.arange(len(t)), control, rng.normal(0, .7, len(control)))
    # Sweep upward into the cut, with a quiet pitched accent extending into the shot.
    phase = 2 * np.pi * (93 * t + 150 * t * t + 105 * t * t * t)
    tone = .23 * np.sin(phase)
    return (air + tone) * envelope(t, duration, duration * .62, duration * .38)


def score_for(scenes, frames):
    mix = np.zeros((frames * (RATE // FPS), 2), np.float32)
    rng = np.random.default_rng(42813)
    low_drum, high_drum = drum(False), drum(True)
    for index, (scene, feel) in enumerate(zip(scenes, CHAPTERS, strict=True)):
        start = scene["startFrame"] / FPS
        length = scene["frames"] / FPS
        beat = 60 / feel.bpm
        t = seconds(length + 1.2)
        for side in (-1, 1):
            layer = ambience(t, rng, index + side)
            layer *= envelope(t, length + 1.2, .57, .69)
            add(mix, start - .52, layer, .018 * feel.atmosphere, side * .62)

        chord_length = length / len(feel.chords)
        for chord_index, symbol in enumerate(feel.chords):
            chord_at = start + chord_length * chord_index
            notes = HARMONY[symbol]
            held = chord_length + 1.12
            t = seconds(held)
            taper = envelope(t, held, .72, .89)
            for voice, (note, pan, gain) in enumerate(zip(
                notes, (-.08, -.24, .32, -.55, .55), (.043, .020, .017, .013, .010), strict=True
            )):
                texture = pad(t, note, voice + chord_index) * taper
                add(mix, chord_at - .47, texture, gain * feel.strings, pan)
                if voice >= 2:
                    detuned = pad(t, note + (.045 if voice % 2 else -.047), voice + index) * taper
                    add(mix, chord_at - .39, detuned, gain * feel.strings * .47, -pan)

        for count in range(int(length / beat) + 1):
            offset = beat * count
            if offset > length - .34:
                break
            notes = HARMONY[feel.chords[min(len(feel.chords) - 1, int(offset / chord_length))]]
            accent = 1.0 if count % 4 in (0, 3) else .66
            if feel.drums and count % 4 != 1:
                body = low_drum if count % 4 in (0, 2) else high_drum
                add(mix, start + offset + .042, body, .077 * feel.drums * accent, -.15 if body is low_drum else .29)

            if count % 4 != 1 or index in (4, 6, 9):
                note_index = (2, 4, 3, 4)[count % 4]
                note = notes[note_index] + (12 if index in (4, 6, 10) and count % 3 == 2 else 0)
                pan = (-.49, .36, .55, -.24)[count % 4]
                strike = pluck(note, bright=index in (4, 6, 9))
                add(mix, start + offset + .18 * beat, strike, .042 * feel.plucks * accent, pan)
                add(mix, start + offset + .40 * beat, strike, .013 * feel.plucks * accent, -pan)

        if index in (0, 1, 3, 7, 10, 11):
            notes = HARMONY[feel.chords[0]]
            for delay, note, span in [(1.02, notes[2], 1.22), (2.34, notes[4], 1.18), (3.61, notes[3], 2.02)]:
                add(mix, start + delay, flute(note, span), .026, .18)

        if index:
            rise = transition(rng)
            add(mix, start - .57, rise, .053 if index in (2, 4, 6, 8, 9, 10) else .035, -.41)
            add(mix, start - .46, rise, .032, .48)
            add(mix, start + .03, low_drum, .065, 0)

    # Early reflections broaden the synths while keeping the centered voice dry.
    dry = mix.copy()
    for delay, gain in [(.097, .16), (.173, .115), (.287, .08), (.397, .056)]:
        lag = round(delay * RATE)
        mix[lag:, 0] += gain * dry[:-lag, 1]
        mix[lag:, 1] += gain * dry[:-lag, 0]
    fade = round(.22 * RATE)
    mix[:fade] *= np.linspace(0, 1, fade, dtype=np.float32)[:, None]
    fade = round(1.3 * RATE)
    mix[-fade:] *= np.linspace(1, 0, fade, dtype=np.float32)[:, None]
    return mix


def measure(path):
    result = ffmpeg("-i", path, "-af", LOUDNESS + ":print_format=json", "-f", "null", "-")
    match = re.search(rb"\{[^{}]+\}", result.stderr)
    if not match:
        raise RuntimeError("FFmpeg did not report integrated loudness")
    return json.loads(match[0])


def mix_to(narration, scenes, frames, work, output):
    bed = work / "score.wav"
    raw = work / "premaster.wav"
    sf.write(bed, score_for(scenes, frames), RATE, subtype="FLOAT")
    ffmpeg(
        "-v", "error", "-i", narration, "-i", bed, "-filter_complex",
        "[0:a]aresample=48000,highpass=f=67,"
        "equalizer=f=240:t=q:w=1.15:g=-1.3,equalizer=f=2950:t=q:w=1.1:g=1.2,"
        "pan=stereo|c0=c0|c1=c0,asplit=2[narrator][key];"
        "[1:a][key]sidechaincompress=threshold=0.033:ratio=4.5:attack=22:release=285[bed];"
        "[narrator][bed]amix=inputs=2:normalize=0",
        "-c:a", "pcm_f32le", raw,
    )
    loud = measure(raw)
    target = (
        f"{LOUDNESS}:measured_I={loud['input_i']}:measured_LRA={loud['input_lra']}"
        f":measured_TP={loud['input_tp']}:measured_thresh={loud['input_thresh']}"
        f":offset={loud['target_offset']}:linear=true"
    )
    samples = frames * (RATE // FPS)
    ffmpeg(
        "-v", "error", "-i", raw, "-af", f"{target},aresample={RATE},"
        f"apad=whole_len={samples},atrim=end_sample={samples}",
        "-c:a", "pcm_s24le", output,
    )


def features(path, frames):
    samples, rate = sf.read(path, dtype="float32", always_2d=True)
    if rate != RATE or samples.shape != (frames * (RATE // FPS), 2):
        raise ValueError(f"Expected {frames / FPS:g} seconds of 48 kHz stereo.")
    mono = samples.mean(axis=1).reshape(frames, -1)
    peak = np.abs(mono).max(axis=1)
    spectrum = np.abs(np.fft.rfft(mono * np.hanning(mono.shape[1]), axis=1)) / mono.shape[1]
    bands = (spectrum[:, 1:5], spectrum[:, 5:28], spectrum[:, 28:120])
    return [
        [round(float(a), 3), *[round(float(value), 4) for value in values]]
        for a, *values in zip(peak, *(band.max(axis=1) for band in bands), strict=True)
    ]


def main():
    package = Path(__file__).resolve().parents[1]
    repo = package.parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--narration", type=Path, default=repo / "out/taj-mahal-motion/narration" / (FILM + ".wav"))
    parser.add_argument("--production", type=Path, default=package / "public/generated/motion/production.json")
    parser.add_argument("--output", type=Path, default=repo / "out/taj-mahal-director")
    args = parser.parse_args()

    production = json.loads(args.production.read_text())
    timing = production[FILM]
    scenes, frames = timing["scenes"], timing["frames"]
    voice = sf.info(args.narration)
    if len(scenes) != len(CHAPTERS) or frames != 180 * FPS or voice.duration != frames / FPS:
        raise ValueError("The score requires the original aligned 180-second narration and 12-scene timeline.")
    args.output.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".audio-", dir=args.output) as temporary:
        work = Path(temporary)
        audio = work / "director-mix.wav"
        mix_to(args.narration, scenes, frames, work, audio)
        loud = measure(audio)
        integrated, peak = float(loud["input_i"]), float(loud["input_tp"])
        if abs(integrated + 14) > .55 or peak > -1:
            raise ValueError(f"Master exceeded delivery limits ({integrated} LUFS, {peak} dBTP)")
        timing["signal"] = features(audio, frames)
        report = work / "director-production.json"
        report.write_text(json.dumps(production, separators=(",", ":")))
        audio.replace(args.output / audio.name)
        report.replace(args.output / report.name)
    print(f"180 seconds, 48 kHz stereo, {integrated:.2f} LUFS, {peak:.2f} dBTP; {frames} analyzed frames.")


if __name__ == "__main__":
    main()
