// Each video is one folder with one video.json. Plain files, so you can read or fix anything by hand.
import fs from 'node:fs';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {DATA, config} from './config.mjs';

const DIR = path.join(DATA, 'videos');
fs.mkdirSync(DIR, {recursive: true});
export const bus = new EventEmitter();
bus.setMaxListeners(100);
export const videos = new Map();
export const log = [];
export const agents = Object.fromEntries(['scout', 'reelscout', 'judge', 'scriptwriter', 'checker', 'voice', 'animator', 'designer', 'thumbnail'].map((a) => [a, {name: a, busy: false, video: null, task: '', activity: '', progress: null, since: null}]));

const write = (f, d) => { fs.writeFileSync(f + '.tmp', d); fs.renameSync(f + '.tmp', f); };
export const dir = (id) => path.join(DIR, id);
export const pub = (id) => path.join(dir(id), 'public');
export const saveJson = (id, name, d) => write(path.join(dir(id), name), JSON.stringify(d, null, 2));
export const saveText = (id, name, d) => write(path.join(dir(id), name), d);

const SET = path.join(DATA, 'settings.json');
export const settings = {channel: '', watch: config.reel.watch};
try { Object.assign(settings, JSON.parse(fs.readFileSync(SET, 'utf8'))); } catch {}
export const saveSettings = (s) => { Object.assign(settings, s); write(SET, JSON.stringify(settings, null, 2)); bus.emit('change'); };

export function save(v) { v.updated = Date.now(); saveJson(v.id, 'video.json', v); bus.emit('change'); }
/** The folder name: up to four telling words of the title, easy to find in Finder. */
const SMALL = new Set('a an and are as at be been but by for from has have in into is it its of on or that the their this to was were why will with you your'.split(' '));
export function shortName(title) {
	const words = title.toLowerCase().normalize('NFKD').replace(/['’\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(Boolean), good = words.filter((w) => !SMALL.has(w));
	let name = '';
	for (const w of (good.length ? good : words).slice(0, 4)) { if (name && name.length + w.length > 31) break; name += (name && '-') + w.slice(0, 32); }
	return name || 'video';
}
export function create(idea, extra = {}) {
	const name = shortName(idea.title);
	let id = name;
	for (let n = 2; videos.has(id) || fs.existsSync(dir(id)); n++) id = `${name}-${n}`;
	fs.mkdirSync(pub(id), {recursive: true});
	const v = {id, idea, title: idea.title, minutes: 5, stage: 'judge', state: 'queued', created: Date.now(), ...extra};
	videos.set(id, v);
	save(v);
	return v;
}
export function note(agent, text, video) {
	log.push({at: Date.now(), agent, text, video: video?.id || null});
	if (log.length > 300) log.shift();
	try { fs.appendFileSync(path.join(DATA, 'events.jsonl'), JSON.stringify(log.at(-1)) + '\n'); } catch {}
	bus.emit('change');
}
export function load() {
	for (const id of fs.readdirSync(DIR)) {
		try {
			const v = JSON.parse(fs.readFileSync(path.join(DIR, id, 'video.json'), 'utf8'));
			if (v.state === 'working') { v.state = 'failed'; v.error = 'The studio was closed while this step was running. Press Try again.'; }
			videos.set(v.id, v);
		} catch {}
	}
	try { log.push(...fs.readFileSync(path.join(DATA, 'events.jsonl'), 'utf8').trim().split('\n').slice(-100).map((l) => JSON.parse(l))); } catch {}
}
