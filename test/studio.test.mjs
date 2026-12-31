import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

process.env.STUDIO_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-'));
const {endProblems, place, reelProblems, repeatProblems, shapeProblem, sceneProblems, total, whenSaid} = await import('../src/schemas.mjs');
const {growthOf, parseTrends} = await import('../src/signals.mjs');
const {mapPath, moments, paperProblems, placePaper} = await import('../src/paper.mjs');
const {complete, sentences, srt} = await import('../src/tools.mjs');
const {actions, description, io, tick} = await import('../src/pipeline.mjs');
const {agents, dir, pub, videos} = await import('../src/store.mjs');
const {server} = await import('../src/server.mjs');

test('sentences keep decimals and abbreviations whole', () => {
	assert.deepEqual(sentences('It rose 1.5 percent. Dr. Smith agreed! Why?'), ['It rose 1.5 percent.', 'Dr. Smith agreed!', 'Why?']);
});
test('shapes that cannot be drawn are refused', () => {
	assert.equal(shapeProblem({type: 'draw', paths: ['M10 10 C20 0 40 0 50 30 Z']}), null);
	for (const s of [{type: 'draw', paths: ['alert(1)']}, {type: 'draw', paths: ['M10 10 L900 20']}, {type: 'draw', paths: []}, {type: 'columns', values: [{label: 'a', value: 1}]}, {type: 'columns', values: [{label: 'a', value: -1}, {label: 'b', value: 2}]}, {type: 'share', percent: 140}, {type: 'people', of: 10, lit: 11}, {type: 'nope'}, {type: 'image'}, {type: 'image', prompt: 'short'}, {type: 'text', text: 'far too long for this'}]) assert.ok(shapeProblem(s), JSON.stringify(s));
	assert.equal(sceneProblems([{shape: {type: 'room'}}], [{lines: []}, {lines: []}]).length, 1);
});
test('ready-made shapes are not repeated and every picture shows something that is said', () => {
	const b = {lines: [{words: [{w: 'A', start: 0}, {w: 'laptop', start: 1}]}]}, of = (...t) => t.map((type) => ({shows: 'laptop', shape: {type}}));
	const check = (s) => repeatProblems(s, s.map(() => b));
	assert.deepEqual(check(of('network', 'draw', 'draw', 'network', 'image', 'image')), []);
	assert.match(check(of('network', 'draw', 'network', 'draw', 'network')).join(), /scene 4: network is used more than 2/);
	assert.match(check(of('city', 'city')).join(), /twice in a row/);
	assert.match(check([{shows: 'galaxy', shape: {type: 'galaxy'}}]).join(), /not said/);
});
test('score weights add up and growth compares with normal interest', () => {
	assert.equal(total({curiosity: 100, timing: 100, audience: 100, gap: 100, visual: 100}), 100);
	assert.equal(growthOf([...Array(28).fill(100), ...Array(7).fill(250)]).growth, 2.5);
	assert.equal(growthOf([1, 2, 3]), null);
	assert.deepEqual(parseTrends('<item><title>a &amp; b</title><ht:approx_traffic>500+</ht:approx_traffic></item>')[0], {search: 'a & b', traffic: '500+', headline: ''});
});
const beat = (start, words) => ({start, end: start + 3, speech: [start, start + 2.5], accuracy: 1, verified: 1, lines: [{text: words, start, end: start + 2, words: words.split(' ').map((w, i) => ({w, start: start + i * 0.5, end: start + i * 0.5 + 0.4, ok: true}))}]});
test('captions and cues land on the word that is spoken, and follow a new recording', () => {
	const scene = {shape: {type: 'room'}, caption_on: 'waiting', cues: [{on: 'a weaver', sound: 'boom', move: 'punch'}]};
	const one = {fps: 30, beats: [beat(0, 'Chips are waiting for a weaver.')]};
	assert.deepEqual(sceneProblems([scene], one.beats), []);
	const [s] = place([scene], one);
	assert.equal(s.captionAt, 1);
	assert.deepEqual([s.cues[0].at, s.cues[0].frame], [2, 60]);
	assert.equal(place([scene], {fps: 30, beats: [beat(1.3, 'Chips are waiting for a weaver.')]})[0].cues[0].frame, 99);
	assert.equal(whenSaid(one.beats[0], 'silk'), null);
	assert.match(sceneProblems([{...scene, caption_on: 'silk'}], one.beats)[0], /not said/);
	assert.match(srt(one), /1\n00:00:00,000 --> 00:00:02,000\nChips/);
});
test('a model counts as ready only when its weights have fully arrived', () => {
	const d = fs.mkdtempSync(path.join(process.env.STUDIO_DATA, 'model-'));
	assert.equal(complete(d), false);
	fs.writeFileSync(path.join(d, 'weights.npz'), '');
	assert.equal(complete(d), true);
	fs.writeFileSync(path.join(d, 'other.safetensors.part'), '');
	assert.equal(complete(d), false);
});
test('no more painted pictures than allowed', () => {
	const s = {shape: {type: 'image', prompt: 'x'.repeat(40)}}, b = {lines: []};
	assert.equal(sceneProblems([s, s], [b, b], 1).length, 1);
});

const until = async (ok) => { for (let i = 0; i < 300; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 10)); } throw new Error('timed out'); };
const script = {titles: ['A', 'B', 'C'], beats: [1, 2, 3].map((n) => ({say: `Beat ${n}.`, facts: '', pause: 0})), hooks: ['Beat 1.', 'Beat other.', 'Beat third.'].map((say) => ({say, facts: ''})), closing_line: 'Why?', pronunciations: [], chapters: [{beat: 0, title: 'Start', mood: 'mystery'}], description: 'About it.', tags: ['x', 'y', 'z'], sources: [{title: 'S', url: 'https://example.com'}]};
const checks = [], looks = [], heardEnds = [];
let designs = 0, scoutPrompt, reelFilm;
const paperPiece = (id, more = {}) => ({id, x: 540, y: 760, shapes: [{kind: 'rect', x: -200, y: -300, w: 400, h: 600, fill: 'red'}], enter: 'here', on: '', acts: [], ...more});
const paperScene = (a, b, ground) => ({first_beat: a, last_beat: b, shows: 'Beat', ground, arrive: 'left', hot: [], pieces: [paperPiece('shark', {acts: [{on: 'short', do: 'shake'}, {on: 'words', do: 'jump'}]}), ...Array.from({length: b - a}, (_, i) => paperPiece('p' + i, {enter: 'pop', on: `Beat ${a + i + 1}`, acts: [{on: `short #${i + 2}`, do: 'shake'}]}))], cues: [{on: 'Beat', sound: 'thud', level: 'normal', why: ''}]});
let drafts = 0, covers = 0, storyboards = 0, brokenRender = true, takes = 0, rendered, mixed;
Object.assign(io, {
	googleTrends: async () => [], measure: async () => ({wikipedia: null, youtube: null}),
	runAgent: async ({agent, prompt, signal, reel, images}) => {
		if (agent === 'editor') return JSON.parse(prompt.slice(prompt.indexOf('{"titles"')));
		if (agent === 'listener') { heardEnds.push(prompt); const ok = heardEnds.length > 1; return {opening_works: true, ending_works: ok, problems: ok ? [] : [{line: 'Beat 3.', problem: 'stops', better: 'Beat 3 ends.'}]}; }
		if (agent === 'scriptwriter' && prompt.includes('left confused')) { const s = JSON.parse(prompt.slice(prompt.indexOf('{"titles"'))); s.beats[1].say = 'Beat 2 now.'; return s; }
		if (agent === 'checker') { checks.push(prompt); return {claims: [{where: 'beat 2', claim: 'c', verdict: checks.length === 1 ? 'wrong' : 'right', evidence: 'e', url: 'https://example.com', fix: 'say 33'}]}; }
		if (agent === 'scriptwriter' && prompt.includes('fact checker found')) { const s = JSON.parse(prompt.slice(prompt.indexOf('{"titles"'))); s.beats[2].say = 'Beat 33.'; return s; }
		if (reel && agent === 'scriptwriter') { drafts++; return {...structuredClone(script), hooks: script.hooks.map(() => ({say: 'Beat 0 has six short words.', facts: ''})), beats: Array.from({length: drafts > 1 ? 10 : 4}, (_, i) => ({say: `Beat ${i} has six short words in it now.`, facts: '', pause: 0}))}; }
		if (agent === 'designer') {
			if (prompt.includes('These are frames')) { looks.push(images); return looks.length === 1 ? {verdict: 'fix', problems: ['The shark is small'], scenes: [{index: 1, scene: {...paperScene(2, 3, 'teal'), first_beat: 9}}]} : {verdict: 'good', problems: [], scenes: []}; }
			return {scenes: designs++ ? Array.from({length: 5}, (_, i) => paperScene(i * 2, i * 2 + 1, i % 2 ? 'blue' : 'yellow')) : [paperScene(0, 3, 'blue')]};
		}
		if (reel) return {options: [{text: 'Hi', accent: 'Hi', ground: 'blue', pieces: [paperPiece('shark')], why: ''}]};
		if (agent === 'reelscout') { scoutPrompt = prompt; return {ideas: [{kind: 'list', topic: 'octopus', title: 'Three hearts', angle: '', why_now: '', wikipedia: '', sources: ['x']}]}; }
		if (agent === 'scout') return {ideas: [{topic: 't', title: 'Found one', angle: '', why_now: '', wikipedia: '', sources: ['x']}]};
		if (agent === 'judge') return {scores: [...prompt.matchAll(/"id": "([^"]+)"/g)].map((m) => ({id: m[1], curiosity: 80, timing: 80, audience: 80, gap: 80, visual: 80, verdict: 'v', sharper_title: 's'}))};
		if (agent === 'scriptwriter') { if (prompt.includes('HANG')) return new Promise((_, no) => signal.addEventListener('abort', () => no(new Error('Stopped by you')))); return structuredClone(script); }
		if (agent === 'animator') return {scenes: script.beats.map(() => ({shape: storyboards++ ? {type: 'room'} : {type: 'share', percent: 500}, layout: 'center', camera: 'push', palette: 'ice', caption: '', caption_on: '', cues: [{on: 'Beat', move: 'punch', sound: 'boom', level: 'normal', why: ''}], stat: null, source: ''}))};
		return {options: [1, 2, 3].map(() => ({text: 'Hi', accent: 'Hi', words: 'left', palette: 'ice', picture: 'a picture', why: ''})), n: ++covers};
	},
	record: async (s, _f, _o, _p, reel) => { takes++; s.reel = reel; return {fps: 30, sampleRate: 48000, duration: Math.max(16, s.beats.length * 3), narrationHash: 'take' + takes, beats: s.beats.map((b, i) => beat(i * 3, b.say))}; },
	mix: async (job) => { mixed = job; return {lufs: -14, truePeak: -1.4, effects: job.cues.length, hash: 'm'}; }, paint: async () => {}, pictures: () => true,
	renderVideo: async ({props}) => { rendered = props; if (brokenRender) { brokenRender = false; throw new Error('no space left'); } }, renderStills: async () => {},
	outliers: async (list) => [{account: list[0], outliers: [{lift: 9, caption_start: 'Why octopuses'}]}, {account: 'tiktok:gone', error: 'not_found'}],
	look: async ({film}) => { reelFilm = film; return ['/sheet-1.png']; }, renderReel: async ({film}) => { reelFilm = film; }, renderCover: async () => {},
});
const only = (t) => [...videos.values()].find((v) => v.idea.topic === t);

test('a video goes from topic to ready, stopping for approval twice and surviving a failure', async () => {
	actions.idea({topic: 'cables'}); tick();
	await until(() => only('cables').state === 'waiting');
	assert.equal(only('cables').score.total, 80);
	actions.approve({id: only('cables').id, minutes: 3}); tick();
	await until(() => only('cables').stage === 'script' && only('cables').state === 'waiting');
	// fresh ears heard only the opening and the ending, and one repair followed
	assert.equal(heardEnds.length, 3); // heard, repaired and heard, and heard again after the fact correction
	assert.match(heardEnds[1], /Beat 2 now\./);
	// the wrong claim went back to the writer, and only the corrected line was looked up again
	assert.equal(checks.length, 2);
	assert.match(checks[1], /corrected lines:\nbeat 2: Beat 33\.\n\n/);
	assert.equal(only('cables').script.beats[2].say, 'Beat 33.');
	assert.deepEqual(only('cables').check.claims.map((c) => c.verdict), ['right']);
	actions.settings({channel: 'My Channel'});
	actions.approve({id: only('cables').id, title: 'B', hook: '1'}); tick();
	await until(() => only('cables').state === 'failed');
	assert.equal(only('cables').error, 'no space left');
	assert.equal(only('cables').title, 'B');
	actions.retry({id: only('cables').id}); tick();
	await until(() => only('cables').state === 'done');
	assert.match(fs.readFileSync(path.join(dir(only('cables').id), 'description.txt'), 'utf8'), /About it\.[\s\S]*S: https:\/\/example\.com/);
	assert.ok(Object.values(agents).every((a) => !a.busy));
	assert.throws(() => actions.approve({id: only('cables').id}), /moved on/);
	assert.equal(only('cables').script.beats[0].say, 'Beat other.');
	assert.equal(rendered.channel, 'My Channel');
	assert.equal(rendered.scenes.at(-1).caption, 'Why?');
	assert.ok(rendered.scenes[0].hook && rendered.scenes.at(-1).outro);
	assert.equal(mixed.cues.length, 3);
});
test('a new recording keeps the scenes but remixes, so old timing is never used', async () => {
	const boards = storyboards;
	actions.redo({id: only('cables').id, stage: 'voice'}); tick();
	await until(() => only('cables').state === 'done');
	assert.equal(storyboards, boards);
	assert.equal(covers, 1); // covers are not painted again for the same words
	assert.equal(mixed.narrationHash, 'take2');
	assert.equal(only('cables').mix.narrationHash, only('cables').timing.narrationHash);
	assert.ok(fs.existsSync(path.join(dir(only('cables').id), 'timeline.json')));
});
test('a video opens and closes on a finished sentence', () => {
	const s = (...say) => endProblems({beats: say.map((x) => ({say: x}))}).length;
	assert.equal(s('You can\'t open your phone.', 'So people gave up.', 'Now your phone opens again.'), 0);
	assert.equal(s('You can\'t open your phone.', 'It wears out.', 'And when that battery finally wears out,'), 1);
	assert.equal(s('You can\'t open your phone.', 'Which means that', 'your phone opens again.'), 2);
});
test('a reel must be short, quick and open fast', () => {
	const ten = 'one two three four five six seven', nine = ten + ' eight nine', ok = {beats: Array.from({length: 10}, () => ({say: nine})), hooks: [{say: ten}]};
	assert.deepEqual(reelProblems(ok), []);
	assert.equal(reelProblems({...ok, beats: ok.beats.slice(0, 5)}).length, 2);
	assert.equal(reelProblems({...ok, hooks: [{say: ten + ' ' + ten}]}).length, 1);
});
test('a reel is tightened to length, built in paper, looked at, improved, and has word captions and one cover', async () => {
	actions.idea({topic: 'sharks'}); tick();
	await until(() => only('sharks').state === 'waiting');
	actions.approve({id: only('sharks').id, minutes: 'reel'}); tick();
	await until(() => only('sharks').state === 'waiting');
	assert.equal(drafts, 2); // the first draft was too short and went back
	actions.approve({id: only('sharks').id}); tick();
	await until(() => ['done', 'failed'].includes(only('sharks').state));
	assert.equal(only('sharks').error ?? null, null);
	assert.ok(only('sharks').script.reel);
	assert.deepEqual(mixed.acts.map((a) => a.mood), ['groove']);
	assert.deepEqual(looks, [['/sheet-1.png'], ['/sheet-1.png']]);
	assert.equal(reelFilm.scenes.length, 5);
	assert.deepEqual([reelFilm.scenes[1].ground, reelFilm.scenes[1].first_beat], ['teal', 2]); // improved, but still in its place
	assert.equal(reelFilm.words[0].w, 'Beat');
	assert.equal(only('sharks').review.at(-1).verdict, 'good');
	assert.equal(only('sharks').thumbs.length, 1);
});
test('paper is refused when it does not fit the words, the page or the facts', () => {
	const timing = {fps: 30, duration: 6, beats: [beat(0, 'Beat one has six short words.'), beat(3, 'Beat two has six short words.')]}, text = {beats: [{say: 'Beat one', facts: '$2,500'}, {say: '', facts: ''}]};
	const ok = [paperScene(0, 0, 'blue'), paperScene(1, 1, 'red')], bad = (fn) => { const s = structuredClone(ok); fn(s); return paperProblems(s, timing, text).join(); };
	assert.equal(bad(() => {}), '');
	assert.match(bad((s) => { s[1].first_beat = 0; }), /must start at beat 1/);
	assert.match(bad((s) => { s[1].ground = 'blue'; }), /same ground/);
	assert.match(bad((s) => { s[0].pieces[0].acts = []; }), /nothing moves/);
	assert.match(bad((s) => { s[0].pieces[0].acts[0].on = 'galaxy'; }), /not said/);
	assert.match(bad((s) => { s[0].pieces[0].x = 3000; }), /out of range|outside/);
	assert.match(bad((s) => { s[0].pieces[0].shapes = [{kind: 'path', d: 'url(#x)', fill: 'red'}]; }), /not valid SVG/);
	assert.match(bad((s) => { s[0].pieces[0].shapes = [{kind: 'map', countries: ['Atlantis'], fill: 'red'}]; }), /Atlantis/);
	const price = (t) => bad((s) => { s[0].pieces[0].shapes = [{kind: 'text', x: 0, y: 0, size: 90, text: t, fill: 'ink'}]; });
	assert.equal(price('$2,500'), '');
	assert.match(price('$9,000'), /not in the script/);
	const placed = placePaper(ok, timing);
	assert.equal(placed[1].pieces[0].acts[0].at, 4.92); // "short" is spoken at 5.0
	assert.ok(moments(placed).every((t) => t < 6));
	assert.match(mapPath({countries: ['EU'], w: 600}), /^M[-\d. LMZ]+$/);
});
test('the reel scout works from posts that beat their usual, and its ideas are reels', async () => {
	assert.throws(() => actions.settings({watch: 'facebook:me'}), /instagram:natgeo/);
	actions.settings({watch: 'https://www.instagram.com/natgeo/, tiktok:nasa'});
	actions.scout({focus: '', reels: true}); tick();
	await until(() => only('octopus')?.state === 'waiting');
	assert.match(scoutPrompt, /instagram:natgeo.*Why octopuses/s);
	assert.equal(only('octopus').format, 'reel');
	actions.drop({id: only('octopus').id});
});
test('stopping a running agent leaves the video ready to retry', async () => {
	actions.idea({topic: 'HANG'}); tick();
	await until(() => only('HANG').state === 'waiting');
	actions.approve({id: only('HANG').id}); tick();
	await until(() => agents.scriptwriter.busy);
	actions.stop();
	await until(() => only('HANG').state === 'failed');
	assert.match(only('HANG').error, /Stopped by you/);
});
test('chapters appear only when YouTube would accept them', () => {
	const v = {script: {...script, chapters: [0, 1, 2].map((beat) => ({beat, title: 'c' + beat}))}, timing: {duration: 65, beats: [{start: 0}, {start: 20}, {start: 40}]}};
	assert.match(description(v), /0:00 c0\n0:20 c1\n0:40 c2/);
	v.timing.beats[2].start = 25;
	assert.doesNotMatch(description(v), /Chapters/);
});
test('the server refuses other websites and unknown files', async () => {
	await new Promise((r) => server.listen(0, '127.0.0.1', r));
	const base = `http://127.0.0.1:${server.address().port}`, id = only('cables').id;
	const post = (h, act = 'idea') => fetch(`${base}/api/${act}`, {method: 'POST', headers: {'content-type': 'application/json', ...h}, body: '{}'});
	assert.equal((await post({origin: 'https://evil.example'})).status, 403);
	assert.equal((await post({}, 'constructor')).status, 400);
	assert.equal((await fetch(`${base}/files/${id}/video.json`)).status, 404);
	assert.equal((await fetch(`${base}/files/${id}/..%2F..%2Fevents.jsonl`)).status, 404);
	const r = await fetch(`${base}/files/${id}/description.txt`, {headers: {range: 'bytes=0-4'}});
	assert.equal(r.status, 206);
	assert.equal(await r.text(), 'About');
	server.closeAllConnections(); server.close();
	fs.rmSync(process.env.STUDIO_DATA, {recursive: true, force: true});
});

test('folders get short names that stay unique', async () => {
	const {shortName, create, dir} = await import('../src/store.mjs');
	assert.equal(shortName('A Galaxy With No Visible Stars?'), 'galaxy-no-visible-stars');
	assert.equal(shortName("Why This Eclipse Can't Go Dark"), 'eclipse-cant-go-dark');
	assert.equal(shortName('¿?'), 'video');
	const made = [1, 2].map(() => create({title: 'Short Folder Names'}));
	assert.deepEqual(made.map((v) => v.id), ['short-folder-names', 'short-folder-names-2']);
	assert.ok(made.every((v) => path.dirname(dir(v.id)).startsWith(process.env.STUDIO_DATA)));
	for (const v of made) videos.delete(v.id);
});

test('your own config only changes what it names', async () => {
	const {over} = await import('../src/config.mjs');
	assert.deepEqual(over({a: 1, voice: {speaker: 'Ryan', tempo: 1}, list: [1, 2]}, {voice: {speaker: 'Aiden'}, list: [3]}), {a: 1, voice: {speaker: 'Aiden', tempo: 1}, list: [3]});
});
