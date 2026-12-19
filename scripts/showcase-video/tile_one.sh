#!/bin/sh
# Capture one grid tile (DevLog-009-00). Usage: STAMP=<stamp> sh scripts/showcase-video/tile_one.sh <example id>
cd "$(dirname "$0")/../.." || exit 1
node scripts/showcase-video/capture.mjs --example "$1" --script tile --dsf 1 --crf 12 \
	--out "artifacts/showcase-video/tiles/$1.mp4" > "artifacts/showcase-video/logs/run-$1-${STAMP:-run}.out" 2>&1
echo "$1 exit $?"
