"""Verify the animated master and measure changing picture content in each chapter."""

import json
import os
import subprocess
import sys
from itertools import groupby
from pathlib import Path

from verify import check_cues, run, validate

ROOT = Path(__file__).resolve().parents[1]
DIRECTOR = len(sys.argv) > 1 and sys.argv[1] == "director"
OUTPUT = Path(os.environ.get(
    "TAJ_DIRECTOR_OUTPUT_DIR" if DIRECTOR else "TAJ_MOTION_OUTPUT_DIR",
    ROOT.parents[1] / "out" / ("taj-mahal-director" if DIRECTOR else "taj-mahal-motion"),
))
ID = "taj-mahal-in-motion"


def check_motion(path, production):
    """Compare decoded picture pixels above the subtitle region at 30 FPS."""
    width, height = 160, 58
    raster = subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-v", "error", "-nostdin", "-threads", "2",
            "-i", str(path), "-map", "0:v:0",
            "-vf", f"crop=iw:ih*65/100:0:ih*8/100,scale={width}:{height}:flags=area,format=gray",
            "-f", "rawvideo", "-",
        ],
        check=True, capture_output=True,
    ).stdout
    frame_size = width * height
    assert len(raster) == production["frames"] * frame_size, "Incomplete picture decode"
    view = memoryview(raster)
    result = []
    for scene in production["scenes"]:
        first = scene["startFrame"]
        last = first + scene["frames"]
        differences = []
        for frame in range(first + 1, last):
            offset = frame * frame_size
            differences.append(view[offset:offset + frame_size] != view[offset - frame_size:offset])
        fraction = sum(differences) / len(differences)
        longest_hold = max(
            (1 + sum(1 for _ in group) for changed, group in groupby(differences) if not changed),
            default=1,
        )
        assert longest_hold < 30, f"A picture hold lasts one second near frame {first}"
        deltas = []
        for frame in range(first + 30, last, 30):
            offset = frame * frame_size
            prior = offset - frame_size * 30
            deltas.append(sum(abs(a - b) for a, b in zip(view[offset:offset + frame_size],
                                                        view[prior:prior + frame_size])) / frame_size)
        mean_delta = sum(deltas) / len(deltas)
        assert fraction >= .75 and mean_delta > .4, f"Low picture motion near frame {first}"
        result.append({
            "startFrame": first, "frameCount": scene["frames"],
            "changedAdjacentPictureFrames": sum(differences),
            "adjacentPictureFrames": len(differences),
            "changedFraction": round(fraction, 5),
            "longestRepeatedPictureFrames": longest_hold,
            "meanOneSecondLumaChange": round(mean_delta, 3),
        })
    return result


def main():
    production_file = OUTPUT / "director-production.json" if DIRECTOR else ROOT / "public/generated/motion/production.json"
    production = json.loads(production_file.read_text())[ID]
    check_cues(production)
    assert production["frames"] >= 5400 and len(production["signal"]) == production["frames"]
    video = OUTPUT / ("taj-mahal-director-cut.mp4" if DIRECTOR else ID + ".mp4")
    media = validate(video, production, (1920, 1080), previews=False)
    timing = json.loads(run([
        "ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
        "stream=avg_frame_rate,pix_fmt", "-of", "json", str(video)
    ]).stdout)["streams"][0]
    assert timing["avg_frame_rate"] == "30/1", timing
    assert timing["pix_fmt"] in {"yuv420p", "yuvj420p"}, timing
    chapters = check_motion(video, production)
    report = {"verified": media, "videoTiming": timing, "pictureMotionByChapter": chapters}
    (OUTPUT / "quality.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
