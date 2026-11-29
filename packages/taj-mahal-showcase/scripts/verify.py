"""Decode the outputs and verify frame count, format, audio and subtitle intervals."""

import json
import math
import os
import re
import subprocess
import sys
from pathlib import Path

VARIANTS = {"-landscape": (3840, 2160), "-square": (1080, 1080), "-portrait-4x5": (1080, 1350)}
VERTICAL = "06-taj-mahal-in-60-seconds"
FPS = 30


def run(args):
    return subprocess.run(args, check=True, capture_output=True, text=True)


def probe(path, expected, frame_total):
    metadata = json.loads(run([
        "ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)
    ]).stdout)
    video = next(stream for stream in metadata["streams"] if stream["codec_type"] == "video")
    audio = next(stream for stream in metadata["streams"] if stream["codec_type"] == "audio")
    assert (video["width"], video["height"]) == expected, f"Incorrect dimensions: {video}"
    assert video["r_frame_rate"] == "30/1", f"Unexpected frame rate: {video['r_frame_rate']}"
    assert int(video["nb_frames"]) == frame_total, "Missing or extra video frames"
    assert video["codec_name"] == "h264" and audio["codec_name"] == "aac", "Unexpected codecs"
    assert audio["channels"] == 2 and int(audio["sample_rate"]) == 48000, "Unexpected audio format"
    duration = float(metadata["format"]["duration"])
    assert abs(duration - frame_total/FPS) < .09, f"Unexpected duration: {duration}"
    return metadata, duration


def decode(path):
    return run([
        "ffmpeg", "-hide_banner", "-nostdin", "-threads", "2", "-xerror", "-i", str(path),
        "-vf", "scale=320:-2,blackdetect=d=0.27:pix_th=0.10:pic_th=0.98",
        "-af", "loudnorm=I=-14:TP=-1:LRA=8:print_format=json",
        "-f", "null", "-",
    ]).stderr


def check_cues(production):
    cursor = 0
    for scene in production["scenes"]:
        assert scene["startFrame"] == cursor, "Scene gap or overlap"
        scene_start = 1000 * cursor / FPS
        cursor += scene["frames"]
        scene_end = 1000 * cursor / FPS
        words = scene["words"]
        assert words, "Missing forced alignment"
        previous = scene_start
        for word in words:
            assert previous <= word["startMs"] < word["endMs"] <= scene_end, f"Invalid cue: {word}"
            previous = word["endMs"]
    assert cursor == production["frames"], "Timing and metadata mismatch"


def validate(path, production, expected, previews):
    frames = 3 * FPS if previews else production["frames"]
    if previews:
        expected = tuple(round(dimension / 6) for dimension in expected)
    metadata, duration = probe(path, expected, frames)
    log = decode(path)
    assert not re.search(r"black_start:", log), "Unexpected sustained black frames"
    stats = json.loads(re.search(r"\{[^{}]+\}", log)[0])
    integrated, peak = float(stats["input_i"]), float(stats["input_tp"])
    assert math.isfinite(integrated) and math.isfinite(peak), "Audio is silent"
    assert peak <= -1, f"True peak exceeds -1 dBTP: {peak}"
    if not previews:
        assert abs(integrated + 14) <= 1.5, f"Unexpected integrated loudness: {integrated}"
    return {
        "path": str(path), "durationSeconds": duration, "width": expected[0], "height": expected[1],
        "bytes": int(metadata["format"]["size"]), "frames": frames, "fps": FPS,
        "videoCodec": "h264", "audioCodec": "aac", "integratedLufs": integrated, "truePeakDbtp": peak,
        "wordCues": sum(len(scene["words"]) for scene in production["scenes"]),
    }


def main():
    output, data_file, mode, selected = sys.argv[1:]
    out = Path(output)
    previews = mode == "previews"
    data = json.loads(Path(data_file).read_text())
    scale = float(os.environ.get("TAJ_FINAL_SCALE", "1"))
    jobs = {}
    for name, production in data.items():
        check_cues(production)
        wh = (1080, 1920) if name == VERTICAL else (3840, 2160)
        if not previews and name != VERTICAL:
            wh = tuple(round(dimension * scale) for dimension in wh)
        jobs[name] = (production, wh)
    if not previews:
        for suffix, (width, height) in VARIANTS.items():
            ratio = scale if suffix == "-landscape" else 1
            jobs[VERTICAL + suffix] = (data[VERTICAL], (round(width * ratio), round(height * ratio)))

    report = {"verified": {}, "failures": {}}
    for name, (production, expected) in jobs.items():
        if selected and name != selected:
            continue
        path = out / ("previews" if previews else "") / f"{name}.mp4"
        try:
            report["verified"][name] = validate(path, production, expected, previews)
            print(f"PASS {name}: {expected}", flush=True)
        except (AssertionError, AttributeError, KeyError, StopIteration, subprocess.CalledProcessError) as error:
            report["failures"][name] = str(error)
            print(f"FAIL {name}: {error}", file=sys.stderr, flush=True)
    if not report["verified"] and not report["failures"]:
        raise SystemExit(f"No video matches {selected!r}")
    report_path = out / f"quality-{mode}{'-' + selected if selected else ''}.json"
    report_path.write_text(json.dumps(report, indent=2) + "\n")
    if not previews and not selected:
        films = json.loads((out / ".cache/stories.json").read_text())
        voices = {film["id"]: film["voice"] for film in films}
        manifest = [
            {"composition": name, **info,
             "voice": voices[name if name in voices else VERTICAL]}
            for name, info in report["verified"].items()
        ]
        (out / "generation-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    raise SystemExit(bool(report["failures"]))


if __name__ == "__main__":
    main()
