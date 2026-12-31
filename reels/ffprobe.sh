#!/bin/sh
# Remotion's ffprobe needs to be told where its own libraries are.
D="$(cd "$(dirname "$0")/../node_modules/@remotion/compositor-darwin-arm64" && pwd)"
DYLD_LIBRARY_PATH="$D" exec "$D/ffprobe" "$@"
