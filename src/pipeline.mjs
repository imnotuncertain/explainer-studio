// The production line. One job runs at a time, which keeps the Mac and the Claude plan limits comfortable.
//   judge → (you approve) → script: write, edit, fact-check, correct → (you approve) → voice → storyboard → sound → render → thumbnail → ready
// Voice comes before pictures: every scene, caption and sound is placed on the finished recording's clock.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {ROOT, config} from './config.mjs';
import {agents, bus, create, dir, note, pub, save, saveJson, saveSettings, saveText, settings, videos} from './store.mjs';
import * as claude from './claude.mjs';
import * as signals from './signals.mjs';
import {ACCOUNT, mix, outliers, paint, ready, record, srt} from './tools.mjs';
import * as paper from './paper.mjs';
import * as render from './render.mjs';
import {LIBRARY, MOODS, endProblems, place, reelProblems, repeatProblems, sceneProblems, schemas, total} from './schemas.mjs';

// Tests swap these for fakes.
export const io = {runAgent: claude.runAgent, googleTrends: signals.googleTrends, measure: signals.measure, record, paint, mix, outliers, look: paper.look, renderReel: paper.renderReel, renderCover: paper.renderCover, pictures: ready.pictures, renderVideo: render.renderVideo, renderStills: render.renderStills};
const today = () => new Date().toISOString().slice(0, 10);
const WPM = 150;
let current = null; // {agent, videoId, abort}
let scoutQueued = null; // {focus, reels}

async function work(agent, video, task, fn) {
	const a = agents[agent], abort = new AbortController();
	Object.assign(a, {busy: true, video: video?.id || null, task, activity: '', progress: null, since: Date.now()});
	current = {agent, videoId: video?.id || null, abort};
	note(agent, task, video);
	let last = 0;
	const tell = (activity, progress = null) => { a.activity = activity; a.progress = progress; if (Date.now() - last > 250) { last = Date.now(); bus.emit('change'); } };
	try { return await fn({tell, signal: abort.signal}); } catch (e) { e.agent = agent; throw e; } finally {
		Object.assign(a, {busy: false, video: null, task: '', activity: '', progress: null, since: null});
		current = null;
		bus.emit('change');
	}
}

export async function scout(focus = '') {
	const ideas = await work('scout', null, focus ? `Looking for rising topics about ${focus}` : 'Looking for topics about to take off', async ({tell, signal}) => {
		tell('Reading Google Trends');
		const trends = await io.googleTrends();
		const known = [...videos.values()].map((v) => v.title);
		const r = await io.runAgent({agent: 'scout', schema: schemas.scout, web: true, signal, onActivity: tell, prompt: `Today is ${today()}. Find 5 ideas.${focus ? `\nThe owner wants ideas about: ${focus}` : ''}\n\nAlready covered or suggested, do not repeat:\n${known.join('\n') || 'nothing yet'}\n\nGoogle Trends right now:\n${JSON.stringify(trends)}`});
		return r.ideas;
	});
	const made = ideas.map((i) => create(i));
	note('scout', `Found ${made.length} ideas`);
}

/** Ideas for reels start from what already does unusually well on Instagram and TikTok. */
export async function reelscout(focus = '') {
	const ideas = await work('reelscout', null, focus ? `Looking for reel ideas about ${focus}` : 'Looking for reel ideas people cannot scroll past', async ({tell, signal}) => {
		tell(`Reading ${settings.watch.length} public accounts, which takes a few minutes`);
		const [posts, trends] = await Promise.all([io.outliers(settings.watch, {tell, signal}), io.googleTrends()]);
		const unread = posts.filter((p) => p.error).map((p) => p.account);
		if (unread.length) note('reelscout', `Could not read ${unread.join(', ')}`);
		tell('Working out what makes the best ones work');
		const r = await io.runAgent({agent: 'reelscout', schema: schemas.reelscout, web: true, signal, onActivity: tell, prompt: `Today is ${today()}. Find 5 ideas.${focus ? `\nThe owner wants ideas about: ${focus}` : ''}\n\nAlready covered or suggested, do not repeat:\n${[...videos.values()].map((v) => v.title).join('\n') || 'nothing yet'}\n\nPosts that beat their account's usual:\n${JSON.stringify(posts.filter((p) => !p.error))}\n\nGoogle Trends right now:\n${JSON.stringify(trends)}`});
		return r.ideas;
	});
	const made = ideas.map((i) => create(i, {format: 'reel', minutes: 0.55}));
	note('reelscout', `Found ${made.length} reel ideas`);
}

async function judge(list) {
	const r = await work('judge', list.length === 1 ? list[0] : null, list.length === 1 ? `Scoring “${list[0].title}”` : `Scoring ${list.length} ideas`, async ({tell, signal}) => {
		for (const v of list) { tell(`Measuring interest in ${v.idea.topic}`); v.signals = await io.measure(v.idea); }
		tell('Comparing the ideas');
		return io.runAgent({agent: 'judge', schema: schemas.judge, signal, onActivity: tell, prompt: `Today is ${today()}. Score every idea; use its id.\n\n${JSON.stringify(list.map((v) => ({id: v.id, ...v.idea, measured: v.signals})), null, 1)}`});
	});
	for (const v of list) {
		const s = r.scores.find((x) => x.id === v.id);
		if (!s) { fail(v, 'judge', new Error('The judge skipped this idea')); continue; }
		v.score = {...s, total: total(s)};
		v.state = 'waiting';
		save(v);
		note('judge', `${v.score.total}/100 for “${v.title}”`, v);
	}
}

const steps = {
	async script(v) {
		const words = Math.round(v.minutes * WPM), reel = isReel(v), size = reel ? 'a reel of 80 to 105 words (25 to 40 seconds)' : `a script of about ${words} words (${v.minutes} minutes)`;
		const go = (agent, prompt, tell, signal, web) => io.runAgent({agent, schema: agent === 'checker' ? schemas.check : schemas.script, web, reel, signal, onActivity: tell, prompt: `Today is ${today()}. ${prompt}`});
		const fit = async (r, tell, signal) => {
			const wrong = () => [...(reel ? reelProblems(r) : []), ...endProblems(r)];
			for (let n = 0; wrong().length; n++) {
				if (n > 2) throw new Error(`The script does not fit: ${wrong().slice(0, 2).join('; ')}`);
				tell('Fixing its length and its ending');
				r = await go('scriptwriter', `This draft does not fit. It must be ${size}. Problems: ${wrong().join('; ')}. Fix only this and return everything. The facts are already checked.\n${JSON.stringify(r)}`, tell, signal);
			}
			return tidy(r);
		};
		// fresh ears: someone who only hears how it opens and how it stops. `heard` is the wording they accepted.
		let heard = null;
		const edges = (r) => JSON.stringify([r.hooks.map((h) => h.say), r.beats[1].say, r.beats.slice(-3).map((b) => b.say)]);
		const hear = async (r, repairs, tell, signal) => {
			for (let n = 0; heard !== edges(r); n++) {
				tell('Listening to the first and last line on their own');
				const ears = await io.runAgent({agent: 'listener', schema: schemas.listen, signal, onActivity: tell, prompt: `First lines to choose from:\n${r.hooks.map((h) => h.say).join('\n')}\n\nThe line after it:\n${r.beats[1].say}\n\nThe last three lines:\n${r.beats.slice(-3).map((b) => b.say).join('\n')}`});
				if (ears.opening_works && ears.ending_works) { heard = edges(r); break; }
				if (n >= repairs) break;
				tell('Rewriting the opening or the ending');
				r = await fit(await go('scriptwriter', `Someone who heard only the opening and the ending was left confused. Repair those lines, and the lines around them if that is needed for a natural flow. Keep every fact as it is, add none, and keep it ${size}. \`hooks[0]\` stays identical to beat 0.\n\nProblems:\n${JSON.stringify(ears.problems, null, 1)}\n\nScript:\n${JSON.stringify(r)}`, tell, signal), tell, signal);
			}
			return r;
		};
		let r = await work('scriptwriter', v, `Researching and writing “${v.title}”`, async ({tell, signal}) => {
			const redo = v.changes && v.script ? `\n\nThis is a rewrite. The owner asked for these changes:\n${v.changes}\n\nPrevious version:\n${JSON.stringify(v.script)}` : '';
			const draft = await go('scriptwriter', `Write ${size}.\n\nIdea:\n${JSON.stringify(v.idea, null, 1)}\n\nThe judge suggests this title: ${v.score?.sharper_title || 'none'}\nThe judge’s note: ${v.score?.verdict || 'none'}${redo}`, tell, signal, true);
			tell('Reading it aloud and making it sound human');
			return hear(await fit(await go('editor', `The script must stay ${size}.${v.changes ? `\nThe owner asked for: ${v.changes}` : ''}\n\n${JSON.stringify(tidy(draft))}`, tell, signal), tell, signal), 2, tell, signal);
		});
		// The owner does not check facts: the checker looks up every claim, and the writer repairs what does not hold.
		const seen = new Map();
		let open = [];
		for (let round = 0, fixes = 0, polish = 0; ; round++) {
			const changed = lines(r).filter(([k, t]) => seen.get(k) !== t);
			if (changed.length) {
				const c = await work('checker', v, round ? `Checking the corrected lines of “${v.title}”` : `Checking every claim in “${v.title}”`, ({tell, signal}) => go('checker', `Check ${round ? 'only these corrected lines' : 'these lines'}:\n${changed.map(([k, t]) => `${k}: ${t}`).join('\n')}\n\nThe whole script, for context:\n${r.beats.map((b) => b.say).join(' ')}\n\nThe writer’s sources:\n${r.sources.map((x) => `${x.title}: ${x.url}`).join('\n')}`, tell, signal, true));
				const again = new Set(changed.map(([k]) => k));
				open = [...open.filter((x) => !again.has(x.where)), ...c.claims.map((x) => ({...x, where: x.where.toLowerCase().match(/(beat|hook|title) \d+|description/)?.[0].replace(/^hook 1$/, 'beat 0') || x.where}))];
				for (const [k, t] of changed) seen.set(k, t);
			}
			const bad = open.filter((x) => x.verdict !== 'right');
			if (bad.length && fixes === 3) break;
			if (!bad.length) { // a correction may have spoiled the ending: hear the final wording, and check what that changes
				if (heard === edges(r) || polish === 3) break;
				polish++;
				const next = await work('scriptwriter', v, `Listening to how “${v.title}” opens and ends`, ({tell, signal}) => hear(r, polish === 3 ? 0 : 1, tell, signal));
				if (next === r) break;
				r = next;
				continue;
			}
			fixes++;
			note('checker', `${bad.length} ${bad.length === 1 ? 'claim' : 'claims'} sent back for “${v.title}”`, v);
			r = await work('scriptwriter', v, `Correcting “${v.title}”`, async ({tell, signal}) => fit(await go('scriptwriter', `The fact checker found problems in your script. ${fixes > 2 ? 'Remove these claims' : 'Repair only the affected lines, using the wording in `fix`, or remove the claim'}, everywhere it appears (beats, facts, hooks, titles, description). Keep the number and order of the beats, keep it ${size}, and leave every other line exactly as it is. It must still sound like a person talking. If the last line changes, it must still be a natural, complete closing sentence that a listener understands alone; prefer a simpler true sentence over one packed with conditions. Add the checker’s page to \`sources\` where it supports a line.\n\nProblems:\n${JSON.stringify(bad, null, 1)}\n\nScript:\n${JSON.stringify(r)}`, tell, signal), tell, signal));
		}
		if (heard !== edges(r)) note('scriptwriter', `The opening or ending of “${v.title}” could still be clearer`, v);
		v.check = {at: Date.now(), claims: open};
		Object.assign(v, {script: r, title: r.titles[0], changes: null, state: 'waiting'});
	},
	async voice(v) {
		v.timing = await work('voice', v, `Recording the narration for “${v.title}”`, ({tell, signal}) => io.record(v.script, path.join(dir(v.id), 'audio'), path.join(pub(v.id), 'narration.wav'), {tell, signal}, isReel(v)));
		saveText(v.id, 'captions.srt', srt(v.timing));
		// a new take of the same words keeps its scenes: only their timing is worked out again
		const fits = v.scenes && v.scenesFor === said(v) && (isPaper(v) ? !paper.paperProblems(v.scenes, v.timing, v.script).length : !isReel(v) && !sceneProblems(v.scenes, v.timing.beats, pictures(v)).length);
		if (fits) { v.scenes = isPaper(v) ? paper.placePaper(v.scenes, v.timing) : place(v.scenes, v.timing); next(v, 'sound'); } else next(v, 'storyboard');
	},
	async storyboard(v) {
		if (!v.timing?.narrationHash) return next(v, 'voice'); // made before word timing existed
		if (isReel(v)) return design(v);
		const beats = v.script.beats.map((b, i) => ({beat: i, seconds: +(v.timing.beats[i].end - v.timing.beats[i].start).toFixed(1), chapter: v.script.chapters.filter((c) => c.beat <= i).at(-1)?.title, say: b.say, facts: b.facts}));
		const max = io.pictures() ? pictures(v) : 0;
		const scenes = await work('animator', v, `Designing the scenes of “${v.title}”`, async ({tell, signal}) => {
			let extra = '', scenes;
			for (let go = 0; !scenes; go++) {
				tell(go ? 'Fixing scenes that do not fit' : `Choosing a picture for each of ${beats.length} beats`);
				const fill = {PICTURES: max, SOUNDS: Object.entries(LIBRARY).map(([k, s]) => `${k} (${s.use})`).join('; ')};
				const r = await io.runAgent({agent: 'animator', schema: schemas.scenes, fill, signal, onActivity: tell, prompt: `Title: ${v.title}\n\nBeats:\n${JSON.stringify(beats, null, 1)}${extra}`});
				const bad = sceneProblems(r.scenes, v.timing.beats, max);
				const dull = repeatProblems(r.scenes, v.timing.beats); // worth another try, not worth stopping the video
				if (!bad.length && (!dull.length || go > 1)) scenes = r.scenes;
				else if (go > 1) throw new Error(`The storyboard has mistakes: ${bad.slice(0, 3).join('; ')}`);
				else extra = `\n\nYour last version has problems. Fix these and return all scenes again:\n${[...bad, ...dull].join('\n')}\n\nLast version:\n${JSON.stringify(r.scenes)}`;
			}
			const jobs = scenes.filter((s) => s.shape.type === 'image').map((s) => { s.shape.file = `pic-${hash(s.shape.prompt)}.png`; return {prompt: s.shape.prompt, out: path.join(pub(v.id), s.shape.file), width: 960, height: 544}; });
			await io.paint(jobs.filter((j) => !fs.existsSync(j.out)), {tell, signal});
			return scenes;
		});
		v.scenes = place(scenes, v.timing);
		v.scenesFor = said(v);
		next(v, 'sound');
	},
	async sound(v) {
		if (!v.timing?.narrationHash) return next(v, 'voice');
		const scenes = v.scenes, sceneOf = (i) => (isPaper(v) ? scenes.find((s) => i >= s.first_beat && i <= s.last_beat) : scenes[i]);
		const chapters = v.script.chapters.length && v.script.chapters[0].beat === 0 ? v.script.chapters : [{beat: 0, mood: 'mystery'}, ...v.script.chapters];
		const acts = chapters.map((c, i) => ({mood: MOODS.includes(c.mood) ? c.mood : 'mystery', start: v.timing.beats[c.beat].start, end: chapters[i + 1] ? v.timing.beats[chapters[i + 1].beat].start : v.timing.duration}))
			.filter((a) => a.end > a.start).map((a) => ({...a, file: ownMusic(a.mood)}));
		if (isPaper(v)) acts.splice(0, acts.length, {mood: 'groove', start: 0, end: v.timing.duration, file: ownMusic('groove')});
		const cues = v.scenes.flatMap((s, i) => s.cues.filter((c) => c.sound !== 'none').map((c) => ({beat: i, word: c.on, at: c.at, frame: c.frame, move: c.move, sound: c.sound, level: c.level, why: c.why})));
		v.mix = await work('voice', v, `Mixing music and sound for “${v.title}”`, ({tell, signal}) => io.mix({
			narration: path.join(pub(v.id), 'narration.wav'), narrationHash: v.timing.narrationHash, out: path.join(pub(v.id), 'mix.wav'), acts, speech: v.timing.beats.map((b) => b.speech),
			silences: v.script.beats.flatMap((b, i) => (i && b.pause >= 0.4 ? [[v.timing.beats[i - 1].speech[1], v.timing.beats[i].speech[0]]] : [])),
			musicBelow: isPaper(v) ? config.reel.musicBelow : config.sound.musicBelow, duck: config.sound.duck,
			cues: cues.map((c) => ({at: c.at, file: path.join(ROOT, 'sounds', LIBRARY[c.sound].file), hit: LIBRARY[c.sound].hit, below: config.sound.effects[c.level]})),
		}, {tell, signal}));
		v.mix.narrationHash = v.timing.narrationHash;
		saveJson(v.id, 'timeline.json', {fps: v.timing.fps, sampleRate: v.timing.sampleRate, duration: v.timing.duration, narrationHash: v.timing.narrationHash, mixHash: v.mix.hash, music: acts, cues,
			beats: v.timing.beats.map((b, i) => ({id: i, ...b, ...(isPaper(v) ? {picture: sceneOf(i).shows} : {picture: scenes[i].shape.file || scenes[i].shape.type, palette: scenes[i].palette, captionFrame: Math.round(scenes[i].captionAt * v.timing.fps)})}))});
		next(v, 'render');
	},
	async render(v) {
		if (!v.timing?.narrationHash) return next(v, 'voice');
		if (v.scenesFor !== said(v)) return next(v, 'storyboard');
		if (v.mix?.narrationHash !== v.timing.narrationHash) return next(v, 'sound'); // never show old timing over a new recording
		const last = v.timing.beats.at(-1).end, name = settings.channel;
		if (isPaper(v)) {
			await work('designer', v, `Animating “${v.title}”`, ({tell, signal}) => {
				tell('Cutting out the paper', 0);
				return io.renderReel({folder: path.join(dir(v.id), 'reel'), film: film(v, v.scenes), audio: path.join(pub(v.id), 'mix.wav'), out: path.join(dir(v.id), 'video.mp4'), signal, onProgress: (p) => tell(`Photographing the paper, ${Math.round(p * 100)}%`, p)});
			});
			return rendered(v);
		}
		const card = {start: last, end: v.timing.duration, outro: true, layout: 'center', camera: 'push', palette: v.scenes[0].palette, shape: name ? {type: 'text', text: name, wide: 1.5} : {type: 'dust'}, caption: v.script.closing_line || '', captionAt: last + 0.8, cues: [], stat: null, source: ''};
		await work('animator', v, `Animating “${v.title}”`, ({tell, signal}) => {
			tell('Loading the points of light', 0);
			return io.renderVideo({publicDir: pub(v.id), out: path.join(dir(v.id), 'video.mp4'), signal, props: {...(isReel(v) ? {reel: true, scenes: v.scenes, words: v.timing.beats.flatMap((b) => b.lines.flatMap((l) => l.words)).map(({w, start, end}) => ({w, start, end}))} : {scenes: [...v.scenes, card]}), duration: v.timing.duration, audio: 'mix.wav', channel: name}, onProgress: (p) => tell(`Drawing frame ${Math.round(p * v.timing.duration * 30)} of ${Math.round(v.timing.duration * 30)}`, p)});
		});
		rendered(v);
	},
	async thumbnail(v) {
		v.thumbs = await work('thumbnail', v, `Designing thumbnails for “${v.title}”`, async ({tell, signal}) => {
			if (isReel(v)) return cover(v, tell, signal);
			tell('Sketching three ideas');
			const r = await io.runAgent({agent: 'thumbnail', schema: schemas.thumbs, signal, onActivity: tell, prompt: `Title: ${v.title}\nOther titles: ${v.script.titles.join(' | ')}\n\nScript:\n${v.script.beats.map((b) => b.say + (b.facts ? ` [${b.facts}]` : '')).join('\n')}`});
			const options = r.options.map((o) => ({...o, file: `thumb-${hash(o.picture)}.png`}));
			await io.paint(options.map((o) => ({prompt: o.picture, out: path.join(pub(v.id), o.file), width: 1280, height: 720})), {tell, signal});
			await io.renderStills({publicDir: pub(v.id), onProgress: (i, n) => tell(`Setting the words on option ${i + 1} of ${n}`, i / n), jobs: options.map((o, i) => ({id: 'Thumb', props: {text: o.text, accent: o.accent, words: o.words, palette: o.palette, file: o.file}, out: path.join(dir(v.id), `thumb-${i + 1}.png`)}))});
			return options;
		});
		v.thumbsFor = said(v);
		finish(v);
	},
};
const rendered = (v) => { v.rendered = Date.now(); if (v.thumbs && v.thumbsFor === said(v)) finish(v); else next(v, 'thumbnail'); }; // same words, same covers: painting takes minutes
const film = (v, scenes) => ({duration: v.timing.duration, channel: settings.channel, words: v.timing.beats.flatMap((b) => b.lines.flatMap((l) => l.words)).map(({w, start, end}) => ({w, start, end})), scenes});

/** A reel's pictures: the designer builds them, looks at its own frames like a viewer would, and repairs what is weak. */
async function design(v) {
	const beats = v.script.beats.map((b, i) => ({beat: i, starts: +v.timing.beats[i].start.toFixed(2), ends: +v.timing.beats[i].end.toFixed(2), say: b.say, facts: b.facts}));
	const fill = {SOUNDS: Object.entries(LIBRARY).map(([k, s]) => `${k} (${s.use})`).join('; ')}, about = `Title: ${v.title}\n\nBeats:\n${JSON.stringify(beats, null, 1)}`;
	await work('designer', v, `Designing the paper scenes of “${v.title}”`, async ({tell, signal}) => {
		const ask = (prompt, schema, images = []) => io.runAgent({agent: 'designer', schema, fill, signal, images, onActivity: tell, timeoutMs: 20 * 60000, prompt: `${about}\n\n${prompt}`});
		const repair = async (scenes) => {
			for (let go = 0; ; go++) {
				const bad = paper.paperProblems(scenes, v.timing, v.script);
				if (!bad.length) return scenes;
				if (go > 2) throw new Error(`The paper scenes have mistakes: ${bad.slice(0, 3).join('; ')}`);
				tell('Fixing pieces that do not fit');
				({scenes} = await ask(`Your film has problems. Fix them and return all scenes again.\n${bad.join('\n')}\n\nYour film:\n${JSON.stringify(scenes)}`, paper.paperSchemas.film));
			}
		};
		tell('Working out what the paper should do on each word');
		let scenes = await repair((await ask('Design the reel.', paper.paperSchemas.film)).scenes);
		const review = [];
		for (let round = 0; round < 2; round++) {
			tell('Looking at its own pictures');
			const placed = paper.placePaper(scenes, v.timing), times = paper.moments(placed);
			const images = await io.look({folder: path.join(dir(v.id), 'reel'), film: film(v, placed), times, signal});
			const r = await ask(`These are frames of your film, left to right and top to bottom, twelve to a sheet:\n${times.map((t) => `${t}s: scene ${placed.findLastIndex((s) => s.start <= t)}`).join('\n')}\n\nLook at every frame. Can a stranger tell what each object is within half a second, without the words? Does the picture show what is being said? Is the hero big, in the frame, and clear against its ground? Do pieces overlap by accident, float apart, hang in the wrong place, cover the captions, or leave the frame half empty? If all is well, say good and return no scenes. Otherwise say fix, name the problems, and return each scene you improve, complete, with its index. Keep its first_beat and last_beat.\n\nYour film:\n${JSON.stringify(scenes)}`, paper.paperSchemas.review, images);
			review.push({verdict: r.verdict, problems: r.problems});
			if (r.verdict === 'good' || !r.scenes.length) break;
			tell(`Improving ${r.scenes.length} ${r.scenes.length === 1 ? 'scene' : 'scenes'}`);
			scenes = await repair(scenes.map((s, i) => { const n = r.scenes.find((x) => x.index === i)?.scene; return n ? {...n, first_beat: s.first_beat, last_beat: s.last_beat} : s; }));
		}
		Object.assign(v, {look: 'paper', review, scenes: paper.placePaper(scenes, v.timing)});
	});
	v.scenesFor = said(v);
	next(v, 'sound');
}
async function cover(v, tell, signal) {
	tell('Cutting out the cover');
	let extra = '';
	for (let go = 0; ; go++) {
		const r = await io.runAgent({agent: 'thumbnail', schema: paper.paperSchemas.cover, reel: true, signal, onActivity: tell, prompt: `Title: ${v.title}\n\nScript:\n${v.script.beats.map((b) => b.say + (b.facts ? ` [${b.facts}]` : '')).join('\n')}\n\nThe reel's own pieces:\n${JSON.stringify(isPaper(v) ? v.scenes.map((s) => ({shows: s.shows, ground: s.ground, pieces: s.pieces.map(({id, on_piece, x, y, scale, turn, shapes}) => ({id, on_piece, x, y, scale, turn, shapes}))})) : [])}${extra}`});
		const bad = paper.coverProblems(r.options[0]);
		if (!bad.length) { await io.renderCover({folder: path.join(dir(v.id), 'cover'), option: r.options[0], out: path.join(dir(v.id), 'thumb-1.png'), signal}); return r.options; }
		if (go > 1) throw new Error(`The cover has mistakes: ${bad.slice(0, 3).join('; ')}`);
		extra = `\n\nYour last cover has problems. Fix them:\n${bad.join('\n')}\n\nLast version:\n${JSON.stringify(r.options[0])}`;
	}
}
const tidy = (r) => {
	r.chapters = r.chapters.filter((c) => c.beat >= 0 && c.beat < r.beats.length).sort((a, b) => a.beat - b.beat);
	r.beats[0] = {...r.beats[0], ...r.hooks[0]};
	return r;
};
/** Everything the public will read or hear, named the way the checker refers to it. */
const lines = (r) => [...r.beats.map((b, i) => [`beat ${i}`, b.say + (b.facts ? ` [on screen: ${b.facts}]` : '')]), ...r.hooks.slice(1).map((h, i) => [`hook ${i + 2}`, h.say + (h.facts ? ` [on screen: ${h.facts}]` : '')]), ...r.titles.map((t, i) => [`title ${i + 1}`, t]), ['description', r.description]];
function finish(v) {
	saveText(v.id, 'description.txt', description(v));
	Object.assign(v, {stage: 'ready', state: 'done'});
	note('thumbnail', `“${v.title}” is ready to upload`, v);
}
const isReel = (v) => v.format === 'reel';
const isPaper = (v) => v.look === 'paper'; // reels from before the paper look keep their points of light until they are redesigned
const pictures = (v) => Math.max(3, Math.round(v.minutes * config.picturesPerMinute));
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 12);
const said = (v) => hash(JSON.stringify(v.script.beats.map((b) => b.say)));
/** Your own licensed track wins over the composed one: music/tension.mp3 and so on. */
const ownMusic = (mood) => ['.mp3', '.wav', '.m4a', '.flac'].map((x) => path.join(ROOT, 'music', mood + x)).find((f) => fs.existsSync(f)) || null;

const clock = (s) => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
export function description(v) {
	const ch = v.script.chapters.map((c) => ({at: c.beat === 0 ? 0 : v.timing.beats[c.beat].start, title: c.title}));
	if (ch[0]?.at !== 0) ch.unshift({at: 0, title: 'Intro'});
	// YouTube only shows chapters when there are three or more, each at least 10 seconds long
	const ok = ch.length >= 3 && ch.every((c, i) => (ch[i + 1]?.at ?? v.timing.duration) - c.at >= 10);
	return [v.script.description, ok && 'Chapters\n' + ch.map((c) => `${clock(c.at)} ${c.title}`).join('\n'), v.script.sources.length && 'Sources\n' + v.script.sources.map((s) => `${s.title}: ${s.url}`).join('\n'), v.scenes?.some((s) => s.cues?.some((c) => c.sound !== 'none')) && 'Sound effects: Sonic Pi sample set (CC0)'].filter(Boolean).join('\n\n') + '\n';
}

function next(v, stage) { Object.assign(v, {stage, state: 'queued', error: null}); }
function fail(v, agent, e) { v.state = 'failed'; v.error = e.message; save(v); note(agent, `Problem with “${v.title}”: ${e.message}`, v); }

let running = false;
export async function tick() {
	if (running) return;
	running = true;
	try {
		for (;;) {
			const queued = [...videos.values()].filter((v) => v.state === 'queued').sort((a, b) => a.created - b.created);
			const ideas = queued.filter((v) => v.stage === 'judge');
			// finish videos that are furthest along first
			const order = ['thumbnail', 'render', 'sound', 'storyboard', 'voice', 'script'];
			const v = queued.filter((x) => steps[x.stage]).sort((a, b) => order.indexOf(a.stage) - order.indexOf(b.stage))[0];
			if (ideas.length) {
				for (const x of ideas) { x.state = 'working'; save(x); }
				try { await judge(ideas); } catch (e) { for (const x of ideas) fail(x, 'judge', e); }
			} else if (v) {
				const stage = v.stage;
				v.state = 'working';
				save(v);
				try { await steps[stage](v); save(v); saveJson(v.id, `${stage}.json`, {script: v.script, voice: v.timing, storyboard: v.scenes, sound: v.mix, thumbnail: v.thumbs}[stage] || {}); }
				catch (e) { fail(v, {script: e.agent || 'scriptwriter', voice: 'voice', storyboard: isReel(v) ? 'designer' : 'animator', sound: 'voice', render: isPaper(v) ? 'designer' : 'animator', thumbnail: 'thumbnail'}[stage], e); }
			} else if (scoutQueued !== null) {
				const f = scoutQueued;
				scoutQueued = null;
				try { await (f.reels ? reelscout : scout)(f.focus); } catch (e) { note(f.reels ? 'reelscout' : 'scout', `Problem: ${e.message}`); }
			} else break;
		}
	} finally { running = false; }
}

const LENGTHS = [0.75, 3, 5, 8, 12];
const text = (s, max) => String(s || '').trim().slice(0, max);
export const actions = {
	scout: ({focus, reels}) => { scoutQueued = {focus: text(focus, 200), reels: Boolean(reels)}; },
	idea: ({topic}) => { const t = text(topic, 300); if (!t) throw new Error('Write a topic first'); create({topic: t, title: t, angle: '', why_now: 'Suggested by the channel owner', wikipedia: '', sources: []}); },
	approve: ({id, minutes, title, hook}) => {
		const v = get(id, 'waiting');
		if (v.stage === 'judge') { v.format = minutes === 'reel' ? 'reel' : 'long'; v.minutes = minutes === 'reel' ? 0.55 : LENGTHS.includes(+minutes) ? +minutes : 5; next(v, 'script'); } else { if (v.script.titles.includes(title)) v.title = title; const h = v.script.hooks?.[+hook]; if (h) v.script.beats[0] = {...v.script.beats[0], ...h}; next(v, 'voice'); }
		save(v);
	},
	changes: ({id, text: t}) => { const v = get(id, 'waiting'); if (v.stage !== 'script') throw new Error('Only a script can be sent back'); v.changes = text(t, 2000); if (!v.changes) throw new Error('Say what to change'); v.state = 'queued'; save(v); },
	drop: ({id}) => { const v = get(id, 'waiting', 'failed', 'queued'); v.state = 'dropped'; save(v); },
	restore: ({id}) => { const v = get(id, 'dropped'); v.state = v.stage === 'judge' && v.score ? 'waiting' : v.stage === 'script' && v.script ? 'waiting' : 'queued'; save(v); },
	retry: ({id}) => { const v = get(id, 'failed'); v.state = 'queued'; v.error = null; save(v); },
	redo: ({id, stage}) => { const v = get(id, 'done'); if (!['script', 'voice', 'storyboard', 'render', 'thumbnail'].includes(stage)) throw new Error('That step cannot be redone'); if (stage === 'script') v.changes = 'Tell it again from scratch so it sounds like a person talking, following your current instructions. Keep only the facts the story needs.'; next(v, stage); save(v); },
	settings: ({channel, watch}) => saveSettings({...(channel != null && {channel: text(channel, 40)}), ...(watch != null && {watch: accounts(watch)})}),
	stop: () => { current?.abort.abort(); },
};
/** "instagram:name, tiktok:name", also as pasted profile links. */
function accounts(s) {
	const list = [...new Set(String(s).slice(0, 2000).split(/[\s,]+/).filter(Boolean).map((x) => x.replace(/^https?:\/\/(?:www\.)?(instagram|tiktok)\.com\/@?([\w.]+).*$/i, '$1:$2').replace(':@', ':').toLowerCase()))];
	const bad = list.find((x) => !ACCOUNT.test(x));
	if (bad) throw new Error(`Write accounts like instagram:natgeo or tiktok:nasa, not “${bad.slice(0, 40)}”`);
	if (!list.length || list.length > 10) throw new Error('Give 1 to 10 accounts');
	return list;
}
function get(id, ...states) { const v = videos.get(id); if (!v) throw new Error('No such video'); if (!states.includes(v.state)) throw new Error('This video has moved on since. Look again.'); return v; }
