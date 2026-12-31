import fs from 'node:fs';
import path from 'node:path';
import {ROOT} from './config.mjs';

export const str = {type: 'string'}, num = {type: 'number'}, int = {type: 'integer'};
export const obj = (properties, required = Object.keys(properties)) => ({type: 'object', properties, required, additionalProperties: false});
export const arr = (items, minItems, maxItems) => ({type: 'array', items, ...(minItems != null && {minItems}), ...(maxItems != null && {maxItems})});

export const TYPES = ['room', 'columns', 'line', 'share', 'people', 'globe', 'network', 'city', 'terrain', 'chip', 'helix', 'galaxy', 'dust', 'text', 'draw', 'image'];
export const PALETTES = ['ice', 'ember', 'ultra', 'reef', 'forest', 'solar'];
export const MOODS = ['mystery', 'tension', 'wonder', 'drive', 'hope', 'calm'];
export const LIBRARY = JSON.parse(fs.readFileSync(path.join(ROOT, 'sounds/library.json'), 'utf8')).sounds;
const shape = obj({
	type: {enum: TYPES},
	values: arr(obj({label: str, value: num, display: str}, ['label', 'value'])), highlight: int,
	percent: num, of: int, lit: int, text: str, link: {type: 'boolean'},
	markers: arr(obj({lat: num, lon: num, label: str})), paths: arr(str), accent: arr(int), prompt: str,
}, ['type']);

export const schemas = {
	scout: obj({ideas: arr(obj({topic: str, title: str, angle: str, why_now: str, wikipedia: str, sources: arr(str, 1)}), 3, 8)}),
	reelscout: obj({ideas: arr(obj({kind: {enum: ['trend', 'explain', 'list']}, topic: str, title: str, angle: str, why_now: str, wikipedia: str, sources: arr(str, 1)}), 3, 8)}),
	judge: obj({scores: arr(obj({id: str, curiosity: num, timing: num, audience: num, gap: num, visual: num, verdict: str, sharper_title: str}))}),
	script: obj({titles: arr(str, 3, 3), hooks: arr(obj({say: str, facts: str}), 3, 3), beats: arr(obj({say: str, facts: str, pause: num}), 4), chapters: arr(obj({beat: int, title: str, mood: {enum: MOODS}}), 1), closing_line: str, pronunciations: arr(obj({word: str, say: str})), description: str, tags: arr(str, 3, 15), sources: arr(obj({title: str, url: str}))}),
	check: obj({claims: arr(obj({where: str, claim: str, verdict: {enum: ['right', 'wrong', 'unclear']}, evidence: str, url: str, fix: str}))}),
	listen: obj({opening_works: {type: 'boolean'}, ending_works: {type: 'boolean'}, problems: arr(obj({line: str, problem: str, better: str}))}),
	scenes: obj({scenes: arr(obj({shows: str, shape, layout: {enum: ['side', 'center']}, camera: {enum: ['push', 'orbit', 'drift', 'rise']}, palette: {enum: PALETTES}, caption: str, caption_on: str, cues: arr(obj({on: str, move: {enum: ['pulse', 'punch', 'shake', 'none']}, sound: {enum: [...Object.keys(LIBRARY), 'none']}, level: {enum: ['soft', 'normal', 'strong']}, why: str}), 0, 2), stat: {anyOf: [{type: 'null'}, obj({value: str, unit: str, label: str})]}, source: str}))}),
	thumbs: obj({options: arr(obj({picture: str, words: {enum: ['left', 'right', 'bottom']}, text: str, accent: str, palette: {enum: PALETTES}, why: str}), 3, 3)}),
};

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
/** Returns what is wrong with a shape, or null. The renderer only ever sees shapes that pass. */
export function shapeProblem(s) {
	const t = s?.type;
	if (!TYPES.includes(t)) return `unknown shape type ${t}`;
	if (t === 'columns' || t === 'line') {
		const [lo, hi] = t === 'columns' ? [2, 6] : [3, 12];
		if (!Array.isArray(s.values) || s.values.length < lo || s.values.length > hi) return `${t} needs ${lo} to ${hi} values`;
		if (!s.values.every((v) => isNum(v.value) && v.value >= 0) || !s.values.some((v) => v.value > 0)) return `${t} values must be zero or more, with at least one above zero`;
		if (s.highlight != null && !(s.highlight >= 0 && s.highlight < s.values.length)) return 'highlight is outside the values';
	}
	if (t === 'share' && !(isNum(s.percent) && s.percent >= 0 && s.percent <= 100)) return 'share needs percent from 0 to 100';
	if (t === 'people' && !(s.of >= 2 && s.of <= 60 && s.lit >= 0 && s.lit <= s.of)) return 'people needs of (2 to 60) and lit (0 to of)';
	if (t === 'text' && !(s.text?.trim() && s.text.length <= 14)) return 'text needs 1 to 14 characters';
	if (t === 'globe' && s.markers && (s.markers.length > 5 || !s.markers.every((m) => Math.abs(m.lat) <= 90 && Math.abs(m.lon) <= 180))) return 'globe takes at most 5 markers with real coordinates';
	if (t === 'image' && !(s.prompt?.trim().length >= 20 && s.prompt.length <= 1500)) return 'image needs a prompt of 20 to 1500 characters';
	if (t === 'draw') {
		if (!Array.isArray(s.paths) || !s.paths.length || s.paths.length > 14) return 'draw needs 1 to 14 paths';
		for (const p of s.paths) {
			if (!/^\s*[Mm][MmLlHhVvCcSsQqTtAaZz0-9\s.,eE+-]+$/.test(p) || p.length > 3000 || !/[LlHhVvCcSsQqTtAa]/.test(p)) return 'a draw path is not valid SVG path data';
			for (const n of p.replace(/[Aa][^MmLlHhVvCcSsQqTtZz]*/g, '').matchAll(/([MLCSQT])([^A-Za-z]*)/g)) if ((n[2].match(/-?\d*\.?\d+/g) || []).some((v) => +v < -15 || +v > 115)) return 'a draw path leaves the 100 x 60 box';
		}
	}
	return null;
}

const bare = (w) => String(w).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');
/** When a word (or the first word of a phrase) is spoken in a beat, or null if the beat never says it. */
export function whenSaid(beat, word, time = 1) {
	const all = beat.lines.flatMap((l) => l.words || []), want = String(word).trim().split(/\s+/).map(bare).filter(Boolean);
	if (!want.length) return null;
	return all.filter((_, k) => want.every((w, j) => all[k + j] && bare(all[k + j].w) === w))[time - 1]?.start ?? null;
}
export const sceneProblems = (scenes, beats, pictures = 3) => [
	...(scenes.length === beats.length ? [] : [`expected ${beats.length} scenes, got ${scenes.length}`]),
	...scenes.flatMap((s, i) => {
		const p = shapeProblem(s.shape), b = beats[i], timed = b?.lines.some((l) => l.words?.length);
		return [p, ...(timed ? [s.caption_on, ...(s.cues || []).map((c) => c.on)].filter((w) => w && whenSaid(b, w) == null).map((w) => `"${w}" is not said in this beat`) : [])].filter(Boolean).map((x) => `scene ${i}: ${x}`);
	}),
	...(scenes.filter((s) => s.shape.type === 'image').length > pictures ? [`use image at most ${pictures} times`] : []),
];
const spoken = (beat, text) => { const all = new Set(beat.lines.flatMap((l) => l.words || []).map((w) => bare(w.w))), want = String(text || '').split(/\s+/).map(bare).filter(Boolean); return want.length > 0 && want.every((w) => all.has(w)); };
/** Generic shapes wear out quickly. Own drawings and paintings may come back, because each one is different. */
export function repeatProblems(scenes, beats) {
	const most = Math.max(2, Math.ceil(scenes.length / 14)), used = {}, free = ['draw', 'image'];
	return scenes.flatMap((s, i) => {
		const t = s.shape.type, out = [], b = beats[i];
		if (b?.lines.some((l) => l.words?.length) && !spoken(b, s.shows)) out.push(`"${s.shows || ''}" in shows is not said in this beat; copy the exact words the picture shows`);
		if (!free.includes(t)) {
			used[t] = (used[t] || 0) + 1;
			if (used[t] > most) out.push(`${t} is used more than ${most} times; draw the actual thing being talked about`);
			else if (scenes[i - 1]?.shape.type === t) out.push(`${t} twice in a row; draw something else`);
		}
		return out.map((x) => `scene ${i}: ${x}`);
	});
}
/** Puts every scene, caption and cue on the clock of the finished recording. Run again whenever the recording changes. */
export function place(scenes, timing) {
	return scenes.map((s, i) => {
		const b = timing.beats[i], at = (w) => (w ? whenSaid(b, w) : null) ?? b.start + 0.5;
		return {...s, hook: i === 0, start: b.start, end: b.end, captionAt: at(s.caption_on), cues: (s.cues || []).map((c) => ({...c, at: at(c.on), frame: Math.round(at(c.on) * timing.fps)}))};
	});
}
/** A reel only works when it is short and quick: checked in code, so the writer cannot drift. */
export function reelProblems(script) {
	const n = (t) => t.trim().split(/\s+/).length, b = script.beats, all = b.reduce((a, x) => a + n(x.say), 0);
	return [
		all < 76 || all > 112 ? `it has ${all} words; it needs 80 to 105` : null,
		b.length < 9 || b.length > 15 ? `it has ${b.length} beats; it needs 11 to 14` : null,
		...b.map((x, i) => (n(x.say) > 10 ? `beat ${i} has ${n(x.say)} words; 9 at most` : null)),
		...script.hooks.map((x, i) => (n(x.say) > 9 ? `hook ${i} has ${n(x.say)} words; 8 at most` : null)),
	].filter(Boolean);
}
/** Every video opens and closes on a finished sentence. Whether it also makes sense is up to agents/listener.md. */
export function endProblems(script) {
	const whole = (t) => /[.!?][\"'”’)]*$/.test(t.trim()), b = script.beats, last = b.at(-1).say, n = last.trim().split(/\s+/).length;
	return [
		whole(b[0].say) ? null : 'beat 0 is not a finished sentence',
		whole(last) && /^["'“‘]?[\p{Lu}\d]/u.test(last.trim()) ? null : 'the last beat is not a complete sentence of its own',
		whole(b.at(-2).say) ? null : 'the beat before the last one does not finish its sentence',
		n > 18 ? `the last beat has ${n} words; 15 at most` : null,
	].filter(Boolean);
}
const WEIGHTS = {curiosity: 0.3, timing: 0.25, audience: 0.2, gap: 0.15, visual: 0.1};
/** The total is worked out here, so every idea is weighed the same way. */
export const total = (s) => Math.round(Object.entries(WEIGHTS).reduce((a, [k, w]) => a + w * Math.max(0, Math.min(100, s[k])), 0));
