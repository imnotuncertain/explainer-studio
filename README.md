# Explainer Studio

AI agents that turn a trending topic into a finished, narrated explainer video, or a vertical reel in cut paper. You choose the ideas and approve the scripts in a dashboard on your own Mac.

The agents run through **Claude Code, on your own login and your own Claude plan**. There is no shared account and no key in this project. Voice, pictures and rendering run on your Mac, for free.

## Requirements

- A Mac with Apple silicon (M1 or newer), and about 15 GB of free disk space. Windows, Linux and Intel Macs do not work.
- [Claude Code](https://claude.com/claude-code), signed in with your own paid Claude plan. Run `claude` once and check with `/status` which account is active.
- [Node.js](https://nodejs.org) 22 or newer
- [uv](https://docs.astral.sh/uv/), which installs the Python tools: `brew install uv`
- git

## Set up

    git clone https://github.com/imnotuncertain/explainer-studio.git
    cd explainer-studio
    npm ci
    npm run setup    # once: downloads about 10 GB of voice and image models; continues if interrupted
    npm start        # then open http://localhost:4330

Then make it yours:

1. **Channel name:** type it in the dashboard and save. It becomes the watermark and end card. Until then, videos have none.
2. **Accounts for reel ideas:** change the list in the dashboard to public accounts in your own field.
3. **Narrator, models and other settings:** `cp config.local.example.json config.local.json`, keep only the lines you want to change, and restart. It overrides `config.json` and stays out of git.
4. **Optional keys:** `cp .env.example .env` for an ElevenLabs voice or YouTube numbers. Nothing needs them.

If `ANTHROPIC_API_KEY` is set in your terminal, Claude Code may bill that key instead of using your plan. Run `unset ANTHROPIC_API_KEY` before `npm start` to avoid that.

Everything you make stays in `data/` on your Mac and is ignored by git.

Other commands:

    npm test
    npm run voices   # the same 30-second script in four voices, saved in data/voices
    npm run preview  # look at every shape the animator can use

## The line

| Step | Agent | What happens |
|---|---|---|
| 1 | Trend Scout | Reads Google Trends, searches the web, brings back five sourced ideas |
| 2 | Viral Judge | Scores each idea using measured Wikipedia (and optional YouTube) interest |
| | **You** | Pick an idea and a length |
| 3 | Scriptwriter | Researches and writes the script with three opening hooks, then an editor pass (`agents/editor.md`) makes it sound like a person talking |
| | Fact Checker | Looks up every claim in the lines, titles and description. Wrong or unproven ones go back to the writer, up to three times; anything still open is shown before you approve |
| | **You** | Pick the first line and the title, approve, or send back with notes |
| 4 | Voice | Records the narration on this Mac (Qwen3-TTS), then times every word from the recording |
| 5 | Animator | Chooses a picture, a colour palette and sound cues for every beat |
| 6 | Voice | Mixes narration, music and effects, and measures the result |
| 7 | Animator | Renders everything on the recording's clock |
| 8 | Thumbnail | Paints three covers with a local image model and sets the words |

## Reels

Press *Find reel ideas*, or choose *Reel* as the length of any idea. A reel is a vertical video of 25 to 40 seconds in its own look: a stop-motion collage of torn, brightly coloured paper.

- **Reel Scout** reads public Instagram and TikTok accounts (your list, on the dashboard), finds posts that did far better than that account's usual, and brings back five ideas of our own: a trend, something explained, or a quick list or fact. No login is used. Reading six accounts takes a few minutes.
- **Scriptwriter, editor and Fact Checker** work as for a long video, with the rules in `agents/reels.md`: 80 to 105 words, and an ending that is a finished sentence. In every video a listener agent (`agents/listener.md`) hears only the opening and the ending and sends them back if they do not make sense alone; the last line is spoken slower, after a short silence, and the picture holds while the music fades (`voice.ending` in `config.json`).
- **Motion Designer** (`agents/designer.md`) decides which pieces of paper do what on which spoken word. The studio checks the plan (words, numbers, positions, no moment without movement), then the designer looks at pictures of its own reel and repairs what is unclear, up to twice.
- **Thumbnail** builds one cover from the same paper. **Voice** records in one take and mixes an upbeat beat of our own under it.

The paper is drawn by HyperFrames, version-locked in `reels/` and always run through `reels/hf.sh`, with tracking off.

One step runs at a time. A failed step keeps everything before it: press Try again. Uploading to YouTube is up to you.

## One clock

The narration is recorded first and nothing is timed from text. A forced aligner finds each word in the finished audio and a second speech model checks it; the dashboard shows how many words both agree on. Captions, camera moves and sounds are attached to a spoken word, so they land together. `timeline.json` in each video's folder holds the whole cue sheet: seconds, frames, samples, reasons, and hashes of every recording. If a line changes, only that beat is recorded again and everything after it moves. Old timing is never rendered over a new recording.

The mix aims for -14 LUFS with a true peak under -1 dBTP, music about 18 dB below the voice, effects about 21 dB below. These are measured, not heard: listen on your own speakers and phone before you upload.

## Change how it behaves

- `agents/*.md`: each agent's instructions, in plain English. Edits apply from the next step.
- The dashboard: your channel name, which becomes the watermark and the end card of new videos. For a finished video, press Update watermark.
- `config.local.json` (your changes to `config.json`): models, narrator (`speaker`, `style`, `tempo`, `maxPause`), mix levels, painted pictures per minute (each takes about two minutes to paint; three covers take about ten), port. Restart after changing it.
- `.env` (see `.env.example`): optional ElevenLabs voice and YouTube data.
- `pronunciations.json`: words the narrator should say differently, for every video: `{"Nittobo": "Nee-toe-boh"}`.
- `reels/film/film.js` and `src/paper.mjs`: how the paper looks, moves and is checked.
- `animator/palettes.json`: the six colour palettes.
- `animator/shapes.js`: the shape library. A shape is a function that places points.
- `sounds/library.json`: the effects and when to use them. All are CC0.
- `music/`: music is composed in code. To use a track you hold the rights to, save it here as `mystery`, `tension`, `wonder`, `drive`, `hope` or `calm` (.mp3 or .wav), or `groove` for reels.
- `data/videos/<id>/`: everything about one video, as plain files.

## Good to know

- Agent calls count towards your Claude plan's limits. To use less, set `scriptwriter`, `editor`, `checker`, `animator` and `designer` to `sonnet` in `config.json`.
- The viral score is an estimate, never a promise.
- Read the script and its sources before you approve it. The writer must cite what it claims, but it can still be wrong.
- YouTube does not pay for mass-produced, templated videos. Your choice of topics, edits to scripts and own angle are what keep a channel on the right side of that.

## Licence

The code of this project is under the MIT licence, see `LICENSE`.

## Licences of what it uses

This project does not contain these; the setup downloads them from their makers, under their own terms.

- **Remotion** (long videos): free for individuals and companies of up to three people. Larger companies need a paid licence.
- **HyperFrames** (reels): Apache 2.0.
- **GSAP**: its own free "standard" licence, https://gsap.com/standard-license.
- **Open Social Research Skills** (public posts for reel ideas): MIT. It reads public pages without a login. Instagram and TikTok restrict automated reading in their terms, so whether you use it is your decision. Everything else works without it.
- **Qwen3-TTS, Qwen3 aligner, Whisper, Z-Image-Turbo**: the original models are Apache 2.0. The converted Whisper and Z-Image copies do not state that clearly themselves.
- **Hanken Grotesk** font: SIL Open Font License. **three.js**: MIT.

Included here: the sound effects in `sounds/`, from the Sonic Pi sample set (CC0, public domain).
