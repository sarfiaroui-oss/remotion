#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
repository="$(cd ../.. && pwd)"
mode="${1:-all}"
standard_output="$repository/out/taj-mahal"
if [[ "$mode" == motion-prepare ]]; then
  export TAJ_OUTPUT_DIR="${TAJ_MOTION_OUTPUT_DIR:-$repository/out/taj-mahal-motion}"
  tools_base="$standard_output"
else
  export TAJ_OUTPUT_DIR="${TAJ_OUTPUT_DIR:-$standard_output}"
  tools_base="$TAJ_OUTPUT_DIR"
fi
mkdir -p "$TAJ_OUTPUT_DIR"
TAJ_OUTPUT_DIR="$(cd "$TAJ_OUTPUT_DIR" && pwd)"
export XDG_CACHE_HOME="${XDG_CACHE_HOME:-$TAJ_OUTPUT_DIR/.cache/xdg}"
mkdir -p "$XDG_CACHE_HOME"
tools="${TAJ_TOOLS_DIR:-$tools_base/.tools}"
chromium="${CHROMIUM_PATH:-/usr/bin/chromium}"
composition="${2:-}"

case "$mode" in
  all|prepare|motion-prepare|previews|stills|finals|benchmark|verify) ;;
  *) printf 'Usage: bun run produce [all|prepare|motion-prepare|previews|stills|finals|benchmark|verify] [composition ID]\n' >&2; exit 2 ;;
esac

for program in bun node python3 ffmpeg ffprobe curl sha256sum flock; do
  command -v "$program" >/dev/null
done
test -x "$chromium"
exec 9>"$TAJ_OUTPUT_DIR/.production.lock"
flock -n 9 || { printf "Another production job is using this output directory.\n" >&2; exit 1; }

download_model() {
  local name="$1" expected="$2" target="$tools/models/$1"
  if [[ -f "$target" ]] && printf '%s  %s\n' "$expected" "$target" | sha256sum --check --status; then
    return
  fi
  curl --fail --location --retry 2 --silent --show-error --output "$target.part" \
    "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/$name"
  printf '%s  %s\n' "$expected" "$target.part" | sha256sum --check
  mv "$target.part" "$target"
}

prepare_tools() {
  mkdir -p "$tools/models" "$TAJ_OUTPUT_DIR/.cache"
  if [[ ! -x "$tools/venv/bin/python" ]]; then
    python3 -m venv "$tools/venv"
  fi
  "$tools/venv/bin/python" -m pip install -r scripts/requirements.txt
  download_model kokoro-v1.0.onnx 7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5
  download_model voices-v1.0.bin bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d
}

prepare() {
  prepare_tools
  bun -e 'import {films} from "./src/stories"; console.log(JSON.stringify(films))' > "$TAJ_OUTPUT_DIR/.cache/stories.json"
  "$tools/venv/bin/python" scripts/narrate.py "$TAJ_OUTPUT_DIR/.cache/stories.json" "$TAJ_OUTPUT_DIR" "$PWD/public" "$tools/models"
  cp asset-attribution.json "$TAJ_OUTPUT_DIR/asset-attribution.json"
}

prepare_motion() {
  prepare_tools
  bun -e 'import {motionStory} from "./src/motion/story"; console.log(JSON.stringify([{...motionStory,signal:true}]))' > "$TAJ_OUTPUT_DIR/stories.json"
  "$tools/venv/bin/python" scripts/narrate.py "$TAJ_OUTPUT_DIR/stories.json" "$TAJ_OUTPUT_DIR" "$PWD/public/generated/motion" "$tools/models"
}

render() {
  if [[ -n "$composition" ]]; then
    bun scripts/render.ts "$1" "$composition"
  else
    bun scripts/render.ts "$1"
  fi
}

case "$mode" in
  prepare) prepare ;;
  motion-prepare) prepare_motion ;;
  verify) python3 scripts/verify.py "$TAJ_OUTPUT_DIR" "$PWD/public/production.json" finals "$composition" ;;
  all)
    prepare
    bun run check
    bun run test
    render previews
    render stills
    python3 scripts/verify.py "$TAJ_OUTPUT_DIR" "$PWD/public/production.json" previews "$composition"
    render finals
    python3 scripts/verify.py "$TAJ_OUTPUT_DIR" "$PWD/public/production.json" finals "$composition"
    render benchmark
    ;;
  *) render "$mode" ;;
esac
