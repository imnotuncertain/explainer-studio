import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {ROOT, config} from './config.mjs';
import {agents, bus, dir, load, log, settings, videos} from './store.mjs';
import {actions, tick} from './pipeline.mjs';
import {ready} from './tools.mjs';

const TYPES = {'.html': 'text/html; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.mp4': 'video/mp4', '.wav': 'audio/wav', '.txt': 'text/plain; charset=utf-8', '.srt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2'};
const FILES = /^(video\.mp4|thumb-[123]\.png|description\.txt|captions\.srt|timeline\.json|public\/(narration|mix)\.wav)$/;
const state = () => JSON.stringify({agents: Object.values(agents), videos: [...videos.values()].sort((a, b) => b.created - a.created), log: log.slice(-60), minScore: config.minScore, channel: settings.channel, watch: settings.watch, ready: {voice: ready.voice(), pictures: ready.pictures()}});

function file(req, res, f, download) {
	let st;
	try { st = fs.statSync(f); } catch { res.writeHead(404).end(); return; }
	const h = {'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'no-cache', ...(download && {'content-disposition': `attachment; filename="${download}"`})};
	const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
	if (m && (m[1] || m[2])) {
		const a = m[1] ? +m[1] : Math.max(0, st.size - +m[2]), b = m[1] && m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1;
		if (a > b) { res.writeHead(416, {'content-range': `bytes */${st.size}`}).end(); return; }
		res.writeHead(206, {...h, 'content-range': `bytes ${a}-${b}/${st.size}`, 'content-length': b - a + 1});
		fs.createReadStream(f, {start: a, end: b}).on('error', () => res.destroy()).pipe(res);
	} else { res.writeHead(200, {...h, 'content-length': st.size}); fs.createReadStream(f).on('error', () => res.destroy()).pipe(res); }
}

export const server = http.createServer(async (req, res) => {
	const port = server.address().port, hosts = [`localhost:${port}`, `127.0.0.1:${port}`];
	// only this Mac's own dashboard may talk to the studio, not other websites open in the browser
	if (!hosts.includes(req.headers.host) || (req.headers.origin && !hosts.includes(req.headers.origin.replace('http://', '')))) return res.writeHead(403).end();
	const url = new URL(req.url, 'http://localhost');
	if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
		const act = url.pathname.slice(5);
		const reply = (code, d) => res.writeHead(code, {'content-type': 'application/json'}).end(JSON.stringify(d));
		if (!Object.hasOwn(actions, act) || !req.headers['content-type']?.startsWith('application/json')) return reply(400, {error: 'Unknown action'});
		let b = '';
		for await (const c of req) { b += c; if (b.length > 20000) return reply(413, {error: 'Too long'}); }
		try { actions[act](JSON.parse(b || '{}')); bus.emit('change'); reply(200, {ok: true}); tick(); } catch (e) { reply(400, {error: e.message}); }
		return;
	}
	if (req.method !== 'GET') return res.writeHead(405).end();
	if (url.pathname === '/') return file(req, res, path.join(ROOT, 'dashboard/index.html'));
	const font = /^\/font-(300|500)\.woff2$/.exec(url.pathname);
	if (font) return file(req, res, path.join(ROOT, `node_modules/@fontsource/hanken-grotesk/files/hanken-grotesk-latin-${font[1]}-normal.woff2`));
	if (url.pathname === '/events') {
		res.writeHead(200, {'content-type': 'text/event-stream', 'cache-control': 'no-cache'});
		let timer = null;
		const send = () => { timer ??= setTimeout(() => { timer = null; res.write(`data: ${state()}\n\n`); }, 120); };
		const beat = setInterval(() => res.write(': still here\n\n'), 20000);
		send();
		bus.on('change', send);
		req.on('close', () => { bus.off('change', send); clearInterval(beat); clearTimeout(timer); });
		return;
	}
	const m = /^\/files\/([a-z0-9-]+)\/(.+)$/.exec(url.pathname);
	if (m && videos.has(m[1]) && FILES.test(m[2])) return file(req, res, path.join(dir(m[1]), m[2]), url.searchParams.has('download') && `${m[1]}-${path.basename(m[2])}`);
	res.writeHead(404).end();
});

if (import.meta.main) {
	load();
	server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${config.port} is busy: the studio may already be open at http://localhost:${config.port}` : e.message); process.exit(1); });
	server.listen(config.port, '127.0.0.1', () => { console.log(`Explainer Studio: http://localhost:${config.port}`); tick(); });
}
