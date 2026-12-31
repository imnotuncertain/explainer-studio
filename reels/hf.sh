#!/bin/sh
# Runs the pinned HyperFrames with tracking, update checks, skill installs and sign-in features off.
cd "$(dirname "$0")" || exit 1
export HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1 HYPERFRAMES_NO_UPDATE_CHECK=1 HYPERFRAMES_NO_AUTO_INSTALL=1 HYPERFRAMES_SKIP_SKILLS=1 HYPERFRAMES_NO_OPTIONAL_INSTALL=1 HYPERFRAMES_NO_CAPTURE_DOTENV=1
export HYPERFRAMES_FFPROBE_PATH="$PWD/ffprobe.sh"
export HYPERFRAMES_FFMPEG_PATH="$(ls "$PWD"/../tools/voice-env/lib/python*/site-packages/imageio_ffmpeg/binaries/ffmpeg-* | head -1)"
unset HEYGEN_API_KEY GEMINI_API_KEY OPENROUTER_API_KEY
exec ./node_modules/.bin/hyperframes "$@"
