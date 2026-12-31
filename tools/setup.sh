#!/bin/sh
# Installs the local voice and image tools (about 10 GB, free, no account). Safe to run again: it continues where it stopped.
set -e
cd "$(dirname "$0")/.."
[ "$(uname -sm)" = "Darwin arm64" ] || { echo "The voice and image tools need a Mac with Apple silicon (M1 or newer)."; exit 1; }
for t in node uv git claude; do command -v $t >/dev/null || { echo "Missing: $t. See Requirements in README.md."; exit 1; }; done
[ -d node_modules ] || npm ci --no-fund
export UV_HTTP_TIMEOUT=120
[ -d tools/voice-env ] || uv venv -q --python 3.12 tools/voice-env
[ -d tools/image-env ] || uv venv -q --python 3.12 tools/image-env
uv pip install -q --python tools/voice-env/bin/python mlx-audio==0.6.13 soundfile pyloudnorm scipy imageio-ffmpeg numba tiktoken more-itertools tqdm regex requests
uv pip install -q --python tools/voice-env/bin/python --no-deps mlx-whisper # its torch dependency is only for converting models
uv pip install -q --python tools/image-env/bin/python mflux==0.25.0
tools/voice-env/bin/python tools/download.py voice image

# Reels: the reviewed, version-locked paper renderer, and the trend tool in its own space
(cd reels && npm ci --ignore-scripts --no-fund && ./hf.sh browser ensure)
[ -d tools/trend-env ] || uv venv -q --python 3.12 tools/trend-env
uv pip install -q --no-config --python tools/trend-env/bin/python --require-hashes --only-binary :all: -r tools/trends/pinned.txt
uv pip install -q --no-config --python tools/trend-env/bin/python --no-deps --no-build-isolation "git+https://github.com/Isha0206/open-social-research-skills@9ed42fb3f6cb864529c701faf2dd39f93595970e"
