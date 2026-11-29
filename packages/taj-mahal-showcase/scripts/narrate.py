"""Generate Kokoro narration, forced alignment, stereo mixes and cue sheets."""

import hashlib
import json
import math
import os
import re
import subprocess
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
import soundfile as sf
from kokoro_onnx import Kokoro
from pocketsphinx import Decoder

FPS = 30
SPEED = 0.96
SAMPLE_RATE = 48000
RELEASE = "model-files-v1.0"
PRONUNCIATIONS = {
    "agra": "AA G R AH", "jahan": "JH AH HH AA N", "mahal": "M AH HH AA L",
    "mughal": "M UW G AH L", "mumtaz": "M UH M T AA Z", "taj": "T AA JH",
    "unesco": "Y UW N EH S K OW", "uttar": "UH T AH R",
    "pradesh": "P R AH D EH SH", "yamuna": "Y AH M UH N AH",
    "stonework": "S T OW N W ER K", "soundscape": "S AW N D S K EY P",
}


def ffmpeg(*args):
    return subprocess.run(
        ["ffmpeg", "-hide_banner", "-nostdin", "-y", *map(str, args)],
        check=True, capture_output=True,
    )


def resample_for_alignment(audio, rate):
    result = subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "f32le", "-ar", str(rate), "-ac", "1",
         "-i", "-", "-ar", "16000", "-f", "s16le", "-"],
        input=audio.astype("<f4").tobytes(), capture_output=True, check=True,
    )
    return result.stdout


def align(decoder, text, audio, rate):
    display = re.findall(r"[A-Za-z]+(?:['’-][A-Za-z]+)*[.,?!:;]?", text)
    words = [re.sub(r"[.,?!:;]$", "", token.lower().replace("’", "'")) for token in display]
    # Treat compound year and adjective forms as separate acoustic words.
    entries = [(word, token) for word, token in zip(words, display) if word]
    source = []
    labels = []
    for word, label in entries:
        parts = word.split("-")
        source.extend(parts)
        labels.extend([label] if len(parts) == 1 else label.split("-"))
    for word in source:
        if not decoder.lookup_word(word):
            # Fail explicitly for any name lacking a documented pronunciation.
            decoder.add_word(word, PRONUNCIATIONS[word], False)
    decoder.set_align_text(" ".join(source))
    decoder.start_utt()
    decoder.process_raw(resample_for_alignment(audio, rate), full_utt=True)
    decoder.end_utt()
    segments = [seg for seg in decoder.seg() if not seg.word.startswith(("<", "["))]
    recognized = [re.sub(r"\(\d+\)$", "", seg.word) for seg in segments]
    if recognized != source:
        raise ValueError(f"Forced alignment mismatch for {text}: {recognized}")
    return [
        {"text": " " + label, "startMs": seg.start_frame * 10,
         "endMs": min(round(len(audio) * 1000 / rate), (seg.end_frame + 1) * 10),
         "timestampMs": None, "confidence": None}
        for label, seg in zip(labels, segments)
    ]


def get_scene(kokoro, decoder, scene, voice, cache):
    _, _, text = scene
    lang = "en-gb" if voice.startswith("b") else "en-us"
    key = hashlib.sha256(
        json.dumps([text, voice, lang, SPEED, RELEASE, "alignment-v1"]).encode()
    ).hexdigest()
    audio_path = cache / f"{key}.wav"
    cue_path = cache / f"{key}.json"
    if audio_path.is_file() and cue_path.is_file():
        samples, rate = sf.read(audio_path, dtype="float32")
        return samples, rate, json.loads(cue_path.read_text())

    samples, rate = kokoro.create(text, voice=voice, lang=lang, speed=SPEED)
    if not len(samples) or float(np.max(np.abs(samples))) < 0.01:
        raise ValueError(f"Kokoro generated empty or silent audio for {text!r}")
    cues = align(decoder, text, samples, rate)
    fade = min(round(rate * 0.012), len(samples) // 2)
    samples[:fade] *= np.linspace(0, 1, fade)
    samples[-fade:] *= np.linspace(1, 0, fade)
    sf.write(audio_path, samples, rate, subtype="FLOAT")
    cue_path.write_text(json.dumps(cues))
    return samples, rate, cues


def timed_scenes(film, kokoro, decoder, cache):
    scenes = [get_scene(kokoro, decoder, scene, film["voice"], cache) for scene in film["scenes"]]
    sample_rate = scenes[0][1]
    lengths = [math.ceil(len(samples) * FPS / rate) for samples, rate, _ in scenes]
    gap = max(0, film["seconds"] * FPS - sum(lengths) - len(scenes) * 14)
    # Allocate most held frames between lines and put the remaining frames on the last shot.
    tail = min(28, gap // len(scenes))
    start = 0
    metadata = []
    narration = []
    for index, ((samples, rate, cues), length) in enumerate(zip(scenes, lengths)):
        if rate != sample_rate:
            raise ValueError(f"Unexpected sample rate: {rate}")
        hold = 14 + gap // len(scenes)
        if index == len(scenes) - 1:
            hold += gap % len(scenes)
        frames = length + hold
        lead = 8 + tail // 2 if index == 0 else 7
        offset_samples = round((start + lead) * rate / FPS)
        end_samples = round((start + frames) * rate / FPS)
        narration.append((offset_samples, samples))
        offset_ms = round(offset_samples * 1000 / rate)
        metadata.append({
            "startFrame": start, "frames": frames,
            "words": [
                {**cue, "startMs": cue["startMs"] + offset_ms,
                 "endMs": cue["endMs"] + offset_ms}
                for cue in cues
            ],
        })
        start += frames
        if offset_samples + len(samples) > end_samples:
            raise ValueError("Narration exceeds scene duration")
    joined = np.zeros(round(start * sample_rate / FPS), np.float32)
    for offset, samples in narration:
        joined[offset:offset + len(samples)] = samples
    return joined, sample_rate, metadata, start


def music(frames, index):
    """A stereo original score with slow chord voicings, plucks and river ambience."""
    t = np.arange(frames * SAMPLE_RATE // FPS, dtype=np.float32) / SAMPLE_RATE
    rng = np.random.default_rng(410 + index)
    score = np.zeros((len(t), 2), np.float32)
    beat_length = 60 / (58 + 4 * (index % 5))
    bar = beat_length * 4
    roots = [45, 41, 48, 43] if index % 2 else [50, 46, 53, 48]
    for channel in range(2):
        for bar_index, start in enumerate(np.arange(-bar, t[-1] + bar, bar)):
            left = max(0, round(start * SAMPLE_RATE))
            right = min(len(t), round((start + bar * 1.2) * SAMPLE_RATE))
            if right <= left:
                continue
            span = t[left:right] - start
            root = roots[(bar_index + index) % 4]
            envelope = np.minimum(np.clip(span, 0, 1), np.clip((bar * 1.2 - span) / 1.3, 0, 1))
            for interval, gain in [(0, .053), (7, .024), (12, .021), (15, .008)]:
                f = 440 * 2 ** ((root + interval - 69) / 12)
                score[left:right, channel] += gain * envelope * np.sin(
                    2 * np.pi * (f * span + 0.14 * np.sin(span + channel / 3)) + channel / 7
                )
        phase = t % beat_length
        score[:, channel] += np.sin(2 * np.pi * (262 + channel * 0.3) * t) * (
            (1 - np.exp(-60 * phase)) * np.exp(-7 * phase) * .012
        )
        # Interpolated low-frequency noise and quiet water texture.
        noise = rng.normal(0, 1, len(t) // 42 + 2)
        texture = np.interp(t * SAMPLE_RATE / 42, np.arange(len(noise)), noise)
        score[:, channel] += texture * (.002 + .001 * np.sin(t * .9 + channel))
    envelope = np.minimum(np.clip(t / .55, 0, 1), np.clip((t[-1] - t) / 1.6, 0, 1))
    if index == 7:
        envelope *= 1 - .8 * np.clip((t - t[-1] + 9) / 4, 0, 1)
    return score * envelope[:, None]


def mix(narration, rate, work, output, frames, index):
    sf.write(work / "music.wav", music(frames, index), SAMPLE_RATE, subtype="FLOAT")
    mixed = work / "mixed.wav"
    ffmpeg("-v", "error", "-i", narration, "-i", work / "music.wav", "-filter_complex",
           "[0:a]aresample=48000,pan=stereo|c0=c0|c1=c0,asplit=2[voice][side];"
           "[1:a][side]sidechaincompress=threshold=0.018:ratio=7:attack=25:release=280[bed];"
           "[voice][bed]amix=inputs=2:normalize=0", "-ar", SAMPLE_RATE, "-c:a", "pcm_f32le", mixed)
    target = "loudnorm=I=-14:TP=-1.7:LRA=8"
    measured = ffmpeg("-i", mixed, "-af", target + ":print_format=json", "-f", "null", "-")
    stats = json.loads(re.search(rb'\{[^{}]+\}', measured.stderr)[0])
    norm = (
        f"{target}:measured_I={stats['input_i']}:measured_LRA={stats['input_lra']}"
        f":measured_TP={stats['input_tp']}:measured_thresh={stats['input_thresh']}"
        f":offset={stats['target_offset']}:linear=true"
    )
    ffmpeg("-v", "error", "-i", mixed, "-af", norm, "-ar", SAMPLE_RATE,
           "-c:a", "pcm_s16le", output)
    samples, _ = sf.read(output, dtype="float32")
    blocks = samples[:frames * (SAMPLE_RATE // FPS)].mean(axis=1).reshape(frames, -1)
    spectrum = np.abs(np.fft.rfft(blocks * np.hanning(blocks.shape[1]))) / blocks.shape[1]
    return [
        [round(float(np.max(np.abs(block))), 3),
         *[round(float(np.max(bin_values)), 4) for bin_values in bands]]
        for block, bands in zip(blocks, zip(spectrum[:, 1:5], spectrum[:, 5:28], spectrum[:, 28:120]))
    ]


def main():
    stories, out, public, models = map(Path, sys.argv[1:])
    voice_cache = out / ".cache" / "speech"
    generated = public / "generated"
    for directory in [voice_cache, generated, out / "narration", out / "scripts"]:
        directory.mkdir(parents=True, exist_ok=True)
    options = ort.SessionOptions()
    options.intra_op_num_threads = min(4, len(os.sched_getaffinity(0)))
    options.inter_op_num_threads = 1
    provider = os.environ.get("KOKORO_PROVIDER", "CPUExecutionProvider")
    if provider not in ort.get_available_providers():
        raise ValueError(f"ONNX Runtime provider unavailable: {provider}")
    session = ort.InferenceSession(models / "kokoro-v1.0.onnx", sess_options=options, providers=[provider])
    kokoro = Kokoro.from_session(session, str(models / "voices-v1.0.bin"))
    decoder = Decoder(loglevel="ERROR", samprate=16000)
    for word, phones in PRONUNCIATIONS.items():
        if not decoder.lookup_word(word):
            decoder.add_word(word, phones, False)

    result = {}
    films = json.loads(stories.read_text())
    for index, film in enumerate(films):
        name = film["id"]
        if film["voice"] not in kokoro.get_voices():
            raise ValueError(f"Voice not found: {film['voice']}")
        print(f"Preparing {name} ({film['voice']})", flush=True)
        work = out / ".cache" / name
        work.mkdir(exist_ok=True)
        narration_path = out / "narration" / f"{name}.wav"
        joined, rate, scenes, frames = timed_scenes(film, kokoro, decoder, voice_cache)
        sf.write(narration_path, joined, rate, subtype="PCM_16")
        output = generated / f"{name}.wav"
        signal = mix(narration_path, rate, work, output, frames, index) if index == 7 else None
        if signal is None:
            mix(narration_path, rate, work, output, frames, index)
        result[name] = {"frames": frames, "scenes": scenes, "signal": signal}
        script = "\n\n".join(f"## {label}\n\n{text}" for label, _, text in film["scenes"])
        (out / "scripts" / f"{name}.md").write_text(f"# {film['title']}\n\n{script}\n")
    path = public / "production.json"
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(result, separators=(",", ":")))
    temporary.replace(path)


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as error:
        sys.stderr.write(error.stderr.decode(errors="replace"))
        raise
