// Runs the two local tools (tools/sound.py, tools/picture.py) and relays what they are doing.
import {spawn} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {DATA, ROOT, config} from './config.mjs';

/** A model is usable when its weights are there and nothing is still arriving. */
export function complete(dir) {
	const files = fs.existsSync(dir) ? fs.readdirSync(dir, {recursive: true}).map(String) : [];
	return files.some((f) => /\.(safetensors|npz)$/.test(f)) && !files.some((f) => /\.(part|pieces)$/.test(f));
}
const model = (m) => complete(path.join(ROOT, 'models', m));
export const IMAGE_MODEL = 'Z-Image-Turbo-mflux-4bit';
export const ready = {
	voice: () => (usesElevenLabs() || model('Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit')) && model('Qwen3-ForcedAligner-0.6B-8bit') && model('whisper-small.en-mlx'),
	pictures: () => model(IMAGE_MODEL),
};
export const usesElevenLabs = () => config.voice.engine === 'elevenlabs' && Boolean(process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_VOICE_ID);

export function run(tool, args, job, {tell = () => {}, signal, onLine = () => {}, timeoutMs = 90 * 60000} = {}) {
	const kind = tool === 'sound' ? 'voice' : 'image';
	fs.mkdirSync(path.join(DATA, 'jobs'), {recursive: true});
	const file = path.join(DATA, 'jobs', `${tool}-${crypto.randomUUID()}.json`);
	fs.writeFileSync(file, JSON.stringify(job));
	return new Promise((resolve, reject) => {
		const p = spawn(path.join(ROOT, `tools/${kind}-env/bin/python`), [path.join(ROOT, `tools/${tool}.py`), ...args, file], {env: {...process.env, HF_HUB_OFFLINE: '1', PYTHONUNBUFFERED: '1'}});
		let buf = '', err = '', result, why;
		const stop = (m) => { why = m; p.kill('SIGTERM'); }, abort = () => stop('Stopped by you');
		const timer = setTimeout(() => stop('This step took too long'), timeoutMs);
		if (signal?.aborted) abort();
		signal?.addEventListener('abort', abort);
		p.stdout.setEncoding('utf8');
		p.stdout.on('data', (d) => {
			buf += d;
			const ls = buf.split('\n');
			buf = ls.pop();
			for (const l of ls) {
				let m;
				try { m = JSON.parse(l); } catch { continue; }
				if (m.activity) tell(m.activity, m.progress ?? null);
				if (m.result) result = m.result;
				if (m.error) why ??= m.error;
				onLine(m);
			}
		});
		p.stderr.on('data', (d) => (err = (err + d).slice(-1500)));
		p.on('error', () => { why = 'The local voice and image tools are not installed. Run npm run setup.'; });
		p.on('close', () => {
			clearTimeout(timer);
			signal?.removeEventListener('abort', abort);
			fs.rmSync(file, {force: true});
			if (why || !result) reject(new Error(why || err.trim().split('\n').at(-1) || `${tool} stopped without a result`)); else resolve(result);
		});
	});
}

const voiceSettings = () => { const {ending, ...voice} = config.voice; return usesElevenLabs() ? {...voice, engine: 'elevenlabs', voice: process.env.ELEVENLABS_VOICE_ID} : {...voice, engine: 'qwen'}; }; // the ending is not part of a beat's cache key
/** One sentence per caption line; sentences that end in decimals, initials or abbreviations stay whole. */
export function sentences(text) {
	const out = [];
	let cur = '';
	for (const w of text.trim().split(/\s+/)) {
		cur += (cur ? ' ' : '') + w;
		if (/[.!?…]["')\]”’]*$/.test(w) && !/^(?:[A-Z]\.|(?:Mr|Mrs|Ms|Dr|St|vs|etc|e\.g|i\.e|U\.S|U\.K|No|approx)\.)$/i.test(w)) { out.push(cur); cur = ''; }
	}
	if (cur) out.push(cur);
	return out;
}
export async function record(script, folder, out, opts, reel = false) {
	if (!ready.voice()) throw new Error('The voice is still downloading. Run npm run setup, then press Try again.');
	const own = JSON.parse(fs.readFileSync(path.join(ROOT, 'pronunciations.json'), 'utf8'));
	return run('sound', ['record'], {folder, out, fps: 30, lead: reel ? 0.12 : 0.35, gap: 0.42, outro: reel ? 0 : 7, ending: config.voice.ending, oneTake: reel, voice: {...voiceSettings(), ...(reel && {tempo: config.reel.tempo, pace: config.reel.wordsPerSecond, maxPause: 0.32})},
		pronunciations: {...Object.fromEntries((script.pronunciations || []).map((p) => [p.word, p.say])), ...own},
		beats: script.beats.map((b) => ({lines: reel ? [b.say.trim()] : sentences(b.say), pause: Math.max(0, Math.min(1.5, b.pause || 0))}))}, opts);
}
/** pictures: [{prompt, out, width, height}] */
export async function paint(pictures, opts) {
	if (!pictures.length) return;
	if (!ready.pictures()) throw new Error('The image model is still downloading. Run npm run setup, then press Try again.');
	await run('picture', [], {model: path.join(ROOT, 'models', IMAGE_MODEL), pictures}, opts);
}
export const mix = (job, opts) => run('sound', ['mix'], job, opts);

const stamp = (s) => { const ms = Math.round(s * 1000), p = (v, l = 2) => String(v).padStart(l, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
export const srt = (timing) => timing.beats.flatMap((b) => b.lines).map((l, i) => `${i + 1}\n${stamp(l.start)} --> ${stamp(l.end)}\n${l.text}\n`).join('\n');

export const ACCOUNT = /^(instagram|tiktok):[\w.]{1,40}$/;
/** Posts that beat their own account's usual numbers. Public pages only: the tool gets no login, no keys and an empty home. */
export function outliers(accounts, {tell = () => {}, signal} = {}) {
	const home = path.join(DATA, 'trends'), py = path.join(ROOT, 'tools/trend-env/bin/python');
	fs.mkdirSync(home, {recursive: true});
	let done = 0;
	const one = (a) => new Promise((resolve, reject) => {
		const p = spawn(py, [path.join(ROOT, 'tools/trends/scan.py'), a], {env: {PATH: '/usr/bin:/bin', HOME: home, SOCIALFETCH_CACHE_DIR: path.join(home, 'cache')}, stdio: ['ignore', 'pipe', 'ignore']});
		let out = '';
		const stop = () => p.kill('SIGTERM'), timer = setTimeout(stop, 4 * 60000);
		if (signal?.aborted) stop();
		signal?.addEventListener('abort', stop);
		p.stdout.on('data', (d) => (out += d));
		p.on('error', () => {});
		p.on('close', () => {
			clearTimeout(timer);
			signal?.removeEventListener('abort', stop);
			if (signal?.aborted) return reject(new Error('Stopped by you'));
			tell(`Read ${++done} of ${accounts.length} accounts`, done / accounts.length);
			try { resolve(JSON.parse(out)[0]); } catch { resolve({account: a, error: 'could not be read'}); }
		});
	});
	// one account at a time per site, so the sites are not hurried
	const line = async (list) => { const r = []; for (const a of list) r.push(await one(a)); return r; };
	return Promise.all(['instagram', 'tiktok'].map((s) => line(accounts.filter((a) => a.startsWith(s + ':'))))).then((r) => r.flat());
}
