#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
repository="$(cd ../.. && pwd)"
source="${TAJ_MOTION_OUTPUT_DIR:-$repository/out/taj-mahal-motion}"
destination="${TAJ_DIRECTOR_OUTPUT_DIR:-$repository/out/taj-mahal-director}"
tools="${TAJ_TOOLS_DIR:-$repository/out/taj-mahal/.tools}"
narration="$source/narration/taj-mahal-in-motion.wav"
timing="$PWD/public/generated/motion/production.json"
if [[ ! -s "$narration" || ! -s "$timing" || ! -x "$tools/venv/bin/python" ]]; then
  TAJ_TOOLS_DIR="$tools" bun run motion:prepare
fi
"$tools/venv/bin/python" -B scripts/director-sound.py --narration "$narration" --production "$timing" --output "$destination"
mkdir -p public/generated/motion-director
cp -- "$destination/director-mix.wav" "$destination/director-production.json" public/generated/motion-director/
