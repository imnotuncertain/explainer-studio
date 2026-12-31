// Cut-paper reels. The Motion Designer describes pieces of paper and what they do on which spoken word; this file
// checks that description, puts it on the clock of the recording, and has HyperFrames draw it. No agent code ever runs.
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {ROOT} from './config.mjs';
import {LIBRARY, arr, int, num, obj, str, whenSaid} from './schemas.mjs';

export const COLOURS = {ink: '#1d1a2f', cream: '#fff4dc', white: '#fffaf0', grey: '#9aa0ad', red: '#f03434', tomato: '#ff6a3d', orange: '#ff9b21', yellow: '#ffc531', green: '#19b36b', teal: '#0f9d8f', sky: '#8fd3ff', blue: '#1c49e0', purple: '#7b2ff2', pink: '#ff8fb0', berry: '#e8345c', brown: '#8a5a3c', tan: '#e0a878'};
const colour = {enum: Object.keys(COLOURS)};
const piece = obj({
	id: str, on_piece: str, x: num, y: num, scale: num, turn: num, anchor: {enum: ['center', 'top', 'bottom', 'left', 'right']},
	shapes: arr(obj({kind: {enum: ['rect', 'circle', 'path', 'star', 'burst', 'text', 'map']}, x: num, y: num, w: num, h: num, r: num, d: str, text: str, size: num, countries: arr(str), fill: colour, line: colour, width: num}, ['kind']), 1),
	enter: {enum: ['here', 'drop', 'rise', 'left', 'right', 'pop', 'slap', 'grow']}, on: str,
	acts: arr(obj({on: str, do: {enum: ['move', 'turn', 'size', 'shake', 'jump', 'squash', 'fall', 'fly', 'hide']}, x: num, y: num, turn: num, sx: num, sy: num, side: {enum: ['left', 'right', 'up']}, pace: {enum: ['quick', 'normal', 'slow']}}, ['on', 'do'])),
}, ['id', 'x', 'y', 'shapes', 'enter', 'on', 'acts']);
const scene = obj({
	first_beat: int, last_beat: int, shows: str, ground: colour, arrive: {enum: ['left', 'right', 'top', 'bottom', 'cut']}, hot: arr(str), pieces: arr(piece, 1),
	cues: arr(obj({on: str, sound: {enum: Object.keys(LIBRARY)}, level: {enum: ['soft', 'normal', 'strong']}, why: str}), 0, 3),
});
export const paperSchemas = {
	film: obj({scenes: arr(scene, 2)}),
	review: obj({verdict: {enum: ['good', 'fix']}, problems: arr(str), scenes: arr(obj({index: int, scene}))}),
	cover: obj({options: arr(obj({text: str, accent: str, ground: colour, pieces: arr(piece, 1), why: str}), 1, 1)}),
};

// ---- real countries, so no agent has to draw one from memory
const require = createRequire(import.meta.url);
let world;
const EU = ['Austria', 'Belgium', 'Bulgaria', 'Croatia', 'Cyprus', 'Czechia', 'Denmark', 'Estonia', 'Finland', 'France', 'Germany', 'Greece', 'Hungary', 'Ireland', 'Italy', 'Latvia', 'Lithuania', 'Luxembourg', 'Malta', 'Netherlands', 'Poland', 'Portugal', 'Romania', 'Slovakia', 'Slovenia', 'Spain', 'Sweden'];
function countries(names) {
	if (!world) { const w = require('world-atlas/countries-50m.json'); world = new Map(require('topojson-client').feature(w, w.objects.countries).features.map((f) => [f.properties.name.toLowerCase(), f])); }
	return names.flatMap((n) => (n === 'EU' ? EU : [n])).map((n) => [n, world.get(n.toLowerCase())]);
}
const size = (ring) => Math.abs(ring.reduce((a, p, i) => { const q = ring[(i + 1) % ring.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
const across = (ring, i) => Math.max(...ring.map((p) => p[i])) - Math.min(...ring.map((p) => p[i]));
/** One path, w wide and centred on x, y. Far-away territories are left out, so France is France. */
export function mapPath({countries: names, x = 0, y = 0, w = 700}) {
	const rings = countries(names).flatMap(([, f]) => {
		const all = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).map((p) => p[0]).sort((a, b) => size(b) - size(a));
		const mid = (r) => { const xs = r.map((p) => p[0]), ys = r.map((p) => p[1]); return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]; }, [cx, cy] = mid(all[0]);
		const wide = Math.max(14, 1.2 * across(all[0], 0)), tall = Math.max(6.5, across(all[0], 1));
		return all.filter((r) => { const [a, b] = mid(r); return size(r) > 0.2 * size(all[0]) || (Math.abs(a - cx) < wide && Math.abs(b - cy) < tall); });
	});
	const lat = rings.flat().map((p) => p[1]), k = Math.cos((Math.min(...lat) + Math.max(...lat)) / 2 * Math.PI / 180);
	const flat = rings.map((r) => r.map(([a, b]) => [a * k, -b])), xs = flat.flat().map((p) => p[0]), ys = flat.flat().map((p) => p[1]);
	const x0 = Math.min(...xs), y0 = Math.min(...ys), s = w / (Math.max(...xs) - x0), h = (Math.max(...ys) - y0) * s;
	return flat.map((r) => { let last = [1e9, 1e9]; return r.map(([a, b]) => [(a - x0) * s - w / 2 + x, (b - y0) * s - h / 2 + y]).filter((p) => Math.hypot(p[0] - last[0], p[1] - last[1]) > 2.5 && (last = p)); })
		.filter((r) => r.length > 3 && size(r) > 60).map((r) => 'M' + r.map((p) => p.map((v) => v.toFixed(1)).join(' ')).join('L') + 'Z').join('');
}

// ---- checks
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const near = (...v) => v.every((n) => n == null || (isNum(n) && Math.abs(n) <= 2200));
const digits = (s) => (String(s).match(/\d[\d.,]*/g) || []).map((n) => n.replace(/[.,]+$/, '').replace(/,/g, ''));
function shapeProblem(s) {
	if (!near(s.x, s.y, s.w, s.h, s.r, s.size, s.width)) return `a ${s.kind} has numbers that are missing or too large`;
	const need = {rect: ['x', 'y', 'w', 'h'], circle: ['x', 'y', 'r'], star: ['x', 'y', 'r'], burst: ['x', 'y', 'r'], text: ['x', 'y', 'size']}[s.kind] || [];
	const gone = need.filter((k) => !isNum(s[k]));
	if (gone.length) return `a ${s.kind} needs ${gone.join(', ')}`;
	if (['w', 'h', 'r', 'size', 'width'].some((k) => s[k] < 0)) return `a ${s.kind} has a negative size`;
	if (!s.fill && !s.line) return `a ${s.kind} needs a fill or a line colour`;
	if (s.kind === 'text' && !(s.text?.trim() && s.text.length <= 14 && s.size >= 44)) return 'text needs 1 to 14 characters and a size of at least 44';
	if (s.kind === 'path' && (!/^\s*M[MLHVCSQTAZmlhvcsqtaz0-9\s.,eE+-]+$/.test(s.d || '') || s.d.length > 4000)) return 'a path is not valid SVG path data starting with M';
	if (s.kind === 'map') { const bad = s.countries?.length ? countries(s.countries).filter(([, f]) => !f).map(([n]) => n) : ['no country']; if (bad.length) return `the map does not know: ${bad.join(', ')}. Use common English names, or EU`; }
	return null;
}
function pieceProblems(pieces) {
	const out = [], ids = new Set();
	if (pieces.length > 18) out.push('more than 18 pieces');
	for (const p of pieces) {
		const no = (m) => out.push(`piece "${p.id}": ${m}`);
		if (ids.has(p.id)) no('this id is used twice');
		if (p.on_piece && !ids.has(p.on_piece)) no(`on_piece "${p.on_piece}" must be an earlier piece`);
		ids.add(p.id);
		if (!near(p.x, p.y, p.turn) || (p.scale != null && !(p.scale > 0.05 && p.scale < 6))) no('position, turn or scale is out of range');
		if (!p.on_piece && !(p.x >= -80 && p.x <= 1160 && p.y >= 80 && p.y <= 1420)) no('its centre x, y is outside the picture');
		if (p.shapes.length > 40) no('more than 40 shapes');
		for (const s of p.shapes) { const e = shapeProblem(s); if (e) no(e); }
		for (const a of p.acts) if (!near(a.x, a.y, a.turn) || [a.sx, a.sy].some((v) => v != null && !(v >= 0 && v <= 8))) no(`its ${a.do} has numbers out of range`);
	}
	return out;
}
/** "battery #2" is the second time the word is spoken in the scene. */
const heard = (b, w) => { const [, text, n] = /^(.*?)(?:\s*#(\d))?$/s.exec(w); return whenSaid(b, text, +(n || 1)); };
const span = (s, beats) => ({lines: beats.slice(s.first_beat, s.last_beat + 1).flatMap((b) => b.lines), start: beats[s.first_beat].start});
/** Everything wrong with a film, in words the designer can act on. */
export function paperProblems(scenes, timing, script) {
	const beats = timing.beats, out = [];
	let want = 0;
	for (const [i, s] of scenes.entries()) {
		if (s.first_beat !== want || s.last_beat < s.first_beat) return [`scene ${i}: must start at beat ${want}; scenes follow each other without gaps`];
		want = s.last_beat + 1;
	}
	if (want !== beats.length) return [`the scenes must end with beat ${beats.length - 1}`];
	const known = new Set(script.beats.flatMap((b) => digits(b.say + ' ' + b.facts)));
	const placed = placePaper(scenes, timing);
	scenes.forEach((s, i) => {
		const b = span(s, beats), no = (m) => out.push(`scene ${i}: ${m}`), said = (w) => !w || heard(b, w) != null;
		if (s.last_beat - s.first_beat > 2) no('covers more than 3 beats');
		if (!s.shows?.trim() || !said(s.shows)) no(`"${s.shows}" in shows is not said in its beats; copy the exact words the picture shows`);
		if (i && s.ground === scenes[i - 1].ground) no('has the same ground colour as the scene before it');
		pieceProblems(s.pieces).forEach(no);
		for (const w of new Set([...s.pieces.flatMap((p) => [p.on, ...p.acts.map((a) => a.on)]), ...s.cues.map((c) => c.on)])) if (!said(w)) no(`"${w}" is not said in its beats`);
		for (const t of s.pieces.flatMap((p) => p.shapes.filter((x) => x.kind === 'text').map((x) => x.text))) for (const n of digits(t)) if (!known.has(n)) no(`the number ${n} is not in the script`);
		const moves = [...new Set([placed[i].start, ...placed[i].pieces.flatMap((p) => [...(p.enter === 'here' ? [] : [p.at]), ...p.acts.map((a) => a.at)]), placed[i].end])].sort((a, z) => a - z);
		moves.slice(1).forEach((t, k) => { if (t - moves[k] > (i === scenes.length - 1 && k === moves.length - 2 ? 3.6 : 2.1)) no(`nothing moves for ${(t - moves[k]).toFixed(1)} seconds after ${moves[k].toFixed(1)}s; let something happen on a word there`); });
	});
	if (!scenes[0].pieces.some((p) => p.enter === 'here')) out.push('scene 0: at least one big piece must be "here" already, because the first frame has to work on its own');
	return out;
}
/** Puts every piece and act on the clock of the finished recording. Run again whenever the recording changes. */
export function placePaper(scenes, timing) {
	return scenes.map((s, i) => {
		const b = span(s, timing.beats), start = i ? b.start - 0.06 : 0, at = (w) => Math.max(start, ((w ? heard(b, w) : null) ?? start) - 0.08);
		const next = scenes[i + 1] ? timing.beats[scenes[i + 1].first_beat].start - 0.06 : timing.duration;
		return {...s, start, end: next, pieces: s.pieces.map((p) => ({...p, at: at(p.on), acts: p.acts.map((a) => ({...a, at: at(a.on)})).sort((a, z) => a.at - z.at)})),
			cues: s.cues.map((c) => { const t = heard(b, c.on) ?? b.start; return {...c, at: t, frame: Math.round(t * timing.fps), move: 'none'}; })};
	});
}
/** The moments worth looking at: once a scene has settled, in its middle, and just before it leaves. */
export const moments = (placed) => placed.flatMap((s) => { const d = s.end - s.start; return (d > 2.6 ? [0.3, 0.62, 0.95] : [0.45, 0.93]).map((k) => +(s.start + d * k).toFixed(2)); });

export const coverProblems = (o) => [...pieceProblems(o.pieces), ...(o.text.trim() && o.text.length <= 26 ? [] : ['text needs 1 to 26 characters'])];

// ---- drawing
const paint = (pieces) => pieces.map((p) => ({...p, shapes: p.shapes.map((s) => ({...s, ...(s.kind === 'map' && {kind: 'path', d: mapPath(s)}), ...(s.fill && {fill: COLOURS[s.fill]}), ...(s.line && {line: COLOURS[s.line]})}))}));
export function writeFilm(folder, film) {
	fs.mkdirSync(folder, {recursive: true});
	const from = path.join(ROOT, 'reels');
	for (const f of ['reels/film/film.js', 'node_modules/gsap/dist/gsap.min.js', 'node_modules/@fontsource/hanken-grotesk/files/hanken-grotesk-latin-900-normal.woff2']) fs.copyFileSync(path.join(ROOT, f), path.join(folder, path.basename(f)));
	fs.writeFileSync(path.join(folder, 'index.html'), fs.readFileSync(path.join(from, 'film/index.html'), 'utf8').replace('__DURATION__', String(film.duration)));
	const ready = {...film, scenes: film.scenes.map((s) => ({...s, ground: COLOURS[s.ground], pieces: paint(s.pieces)}))};
	fs.writeFileSync(path.join(folder, 'data.js'), 'window.FILM = ' + JSON.stringify(ready).replace(/</g, '\\u003c') + ';\n');
}
const sh = (cmd, args, {signal, onText} = {}) => new Promise((resolve, reject) => {
	const p = spawn(cmd, args, {stdio: ['ignore', 'pipe', 'pipe']});
	let tail = '';
	const stop = () => p.kill('SIGTERM'), read = (d) => { tail = (tail + d).slice(-3000); onText?.(String(d)); };
	if (signal?.aborted) stop();
	signal?.addEventListener('abort', stop);
	p.stdout.on('data', read); p.stderr.on('data', read);
	p.on('error', reject);
	p.on('close', (code) => { signal?.removeEventListener('abort', stop); if (signal?.aborted) reject(new Error('Stopped by you')); else if (code) reject(new Error(tail.trim().split('\n').filter((l) => l.trim()).slice(-3).join(' ').slice(0, 400) || `${path.basename(cmd)} stopped`)); else resolve(tail); });
});
const hyper = (args, o) => sh(path.join(ROOT, 'reels/hf.sh'), args, o);
let ff;
const ffmpeg = (args, o) => { ff ??= fs.globSync(path.join(ROOT, 'tools/voice-env/lib/python*/site-packages/imageio_ffmpeg/binaries/ffmpeg-*'))[0]; if (!ff) throw new Error('The video tool is missing. Run npm run setup.'); return sh(ff, ['-v', 'error', '-y', ...args], o); };

/** Pictures of the film at these moments, on one or more sheets of 12. */
export async function look({folder, film, times, signal}) {
	writeFilm(folder, film);
	const out = path.join(folder, 'look');
	fs.rmSync(out, {recursive: true, force: true});
	await hyper(['snapshot', folder, '--at', times.join(','), '--no-end', '-o', out], {signal});
	await ffmpeg(['-pattern_type', 'glob', '-i', path.join(out, 'frame-*.png'), '-vf', 'scale=300:-1,tile=6x2:padding=8:color=black', path.join(out, 'sheet-%d.png')], {signal});
	return fs.readdirSync(out).filter((f) => /^sheet-\d+\.png$/.test(f)).sort((a, b) => parseInt(a.slice(6)) - parseInt(b.slice(6))).map((f) => path.join(out, f));
}
export async function renderReel({folder, film, audio, out, onProgress, signal}) {
	writeFilm(folder, film);
	const silent = path.join(folder, 'silent.mp4');
	await hyper(['render', folder, '-o', silent, '-f', '30', '-q', 'high'], {signal, onText: (t) => { const m = [...t.matchAll(/(\d{1,3})\s?%/g)].at(-1); if (m) onProgress?.(Math.min(1, m[1] / 100)); }});
	await ffmpeg(['-i', silent, '-i', audio, '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-crf', '19', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-t', String(film.duration), '-movflags', '+faststart', out], {signal});
	fs.rmSync(silent, {force: true});
}
/** The cover is the same paper, standing still. */
export async function renderCover({folder, option, out, signal}) {
	const film = {duration: 1, cover: {text: option.text, accent: option.accent}, scenes: [{start: 0, end: 1, ground: option.ground, arrive: 'cut', hot: [], pieces: option.pieces.map((p) => ({...p, enter: 'here', at: 0, acts: []}))}]};
	writeFilm(folder, film);
	const pics = path.join(folder, 'look');
	fs.rmSync(pics, {recursive: true, force: true});
	await hyper(['snapshot', folder, '--at', '0.5', '--no-end', '-o', pics], {signal});
	fs.copyFileSync(path.join(pics, fs.readdirSync(pics).find((f) => /^frame-.*\.png$/.test(f))), out);
}
