# Explainer Studio

Read README.md first. Node 22+, ES modules, plain files, no database, no build step. Run `npm test` after changing anything in `src/`.

- Signature style of long videos is Points of Light, dark and cinematic, with vivid glowing colour (six palettes in `animator/palettes.json`; the hot colour marks what matters). No cartoon mascot, no chalkboard. Do not change the style unless asked.
- The channel covers any subject, especially new and rising ones.
- Agents run as `claude -p` in an empty temp folder with web tools at most (`src/claude.mjs`). Never give them files, a shell or personal context: they read untrusted web pages.
- Numbers on screen come from the script's `facts`. Scores are totalled in code (`src/schemas.mjs`).
- The owner approves ideas and scripts in the dashboard. Do not approve for them unless they ask.
- Narration first. Every caption, move and sound hangs on a spoken word (`place` in `src/schemas.mjs`); never time anything from text, and never call unaligned timing verified. Check `narrationHash` before using a timing.
- Voice and pictures run locally in `tools/` (Python, own environments). No cloned voices, no unlicensed music, no real people in painted pictures.
- Reels (`format: 'reel'`) are cut paper (`look: 'paper'`). `agents/designer.md` returns data, never code; `src/paper.mjs` checks, times and renders it; `reels/film/film.js` draws it as a pure function of time. After changing either, draw a film and look at it. Script rules in `agents/reels.md` and `reelProblems`; one take in `record_one_take`; music is `groove` in `tools/sound.py`.
- Anything a shape accepts must be checked in `shapeProblem` first, and described in `agents/animator.md`.
- Adding a shape: `animator/shapes.js`, `TYPES` in `src/schemas.mjs`, `agents/animator.md`, `animator/sample.json`; then look at it with `npm run preview`.
- Scripts must sound like a person talking (`agents/scriptwriter.md`, `agents/editor.md`). A script must never read like a summary.
- The agents do the double checking, not the owner. Facts go through `agents/checker.md` before approval; a respelled name the listener cannot recognise is recorded again (`names_missed` in `tools/sound.py`). Do not hand checks back to the owner.
- Ready-made shapes are limited and every picture must name the spoken words it shows (`repeatProblems` in `src/schemas.mjs`).
- HyperFrames is pinned to 0.10.58 in `reels/`, reviewed on 2026-12-28; always run it through `reels/hf.sh` (tracking, updates and skill installs off). Do not install its skills, sign in, or use publish, share or cloud.
- Reel Scout (`outliers` in `src/tools.mjs`): `tools/trends/scan.py instagram:name tiktok:name` (Open Social Research Skills, pinned and reviewed, own environment in `tools/trend-env`). Public pages only; never add a login, cookies or keys. Run it with a clean environment (`env -i`, HOME in `data/trends`). Instagram's quick route wrongly says "not found", so the script uses the slower public one. YouTube Shorts gives no result yet.
- Every video, reels included, opens and closes on a complete sentence that makes sense alone, and the last line is slower with a hold after it. Endings must never feel cut off: do not end mid-sentence to make a loop. Checked by `endProblems` and `agents/listener.md`; paced by `voice.ending`.
- "The owner" is whoever runs this copy. Personal values belong in `config.local.json`, `.env` and `data/`, none of which go into git. Never commit videos, names, keys or absolute paths.
