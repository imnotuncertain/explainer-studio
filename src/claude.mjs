// Runs one agent as a headless Claude Code call on the user's own login. No API key involved.
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {ROOT, config} from './config.mjs';

/** Agents get web tools at most: no shell, no files, no personal settings, memory or connectors. */
// what changes for a vertical short: agents/reels.md, one section per agent
const reelRules = (agent) => '\n\n' + (fs.readFileSync(path.join(ROOT, 'agents/reels.md'), 'utf8').split(/^## /m).find((x) => x.startsWith(agent + '\n')) || '').slice(agent.length + 1);
export function runAgent({agent, prompt, schema, web = false, fill = {}, reel = false, images = [], onActivity = () => {}, signal, timeoutMs = 12 * 60000}) {
	const system = (fs.readFileSync(path.join(ROOT, 'agents', agent + '.md'), 'utf8') + (reel ? reelRules(agent) : '')).replace(/\{\{(\w+)\}\}/g, (_, k) => fill[k] ?? '');
	const tools = web ? 'WebSearch,WebFetch' : '';
	const args = ['-p', '--safe-mode', '--strict-mcp-config', '--no-session-persistence', '--model', config.models[agent], '--system-prompt', system,
		'--tools', tools, ...(web ? ['--allowedTools', tools] : []), ...(images.length ? ['--input-format', 'stream-json'] : []), '--output-format', 'stream-json', '--verbose', '--json-schema', JSON.stringify(schema)];
	const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-')); // neutral folder: nothing private in view
	return new Promise((resolve, reject) => {
		const p = spawn(process.env.CLAUDE_BIN || 'claude', args, {cwd, stdio: ['pipe', 'pipe', 'pipe']});
		let buf = '', err = '', result, why;
		const stop = (m) => { why = m; p.kill('SIGTERM'); };
		const timer = setTimeout(() => stop(`${agent} took longer than ${timeoutMs / 60000} minutes`), timeoutMs);
		const abort = () => stop('Stopped by you');
		if (signal?.aborted) abort();
		signal?.addEventListener('abort', abort);
		const line = (l) => {
			let m;
			try { m = JSON.parse(l); } catch { return; }
			if (m.type === 'result') result = m;
			if (m.type === 'assistant') for (const c of m.message?.content || []) {
				if (c.type !== 'tool_use') continue;
				if (c.name === 'WebSearch') onActivity(`Searching: ${c.input.query}`);
				else if (c.name === 'WebFetch') { let h = 'a page'; try { h = new URL(c.input.url).hostname; } catch {} onActivity(`Reading ${h}`); }
				else if (c.name === 'StructuredOutput') onActivity('Writing up the result');
			}
		};
		p.stdout.setEncoding('utf8');
		p.stdout.on('data', (d) => { buf += d; const ls = buf.split('\n'); buf = ls.pop(); ls.forEach(line); });
		p.stderr.on('data', (d) => (err = (err + d).slice(-2000)));
		p.stdin.on('error', () => {});
		p.on('error', (e) => { why = e.code === 'ENOENT' ? 'Claude Code was not found. Set CLAUDE_BIN in .env to its full path.' : e.message; });
		p.on('close', () => {
			if (buf) line(buf);
			clearTimeout(timer);
			signal?.removeEventListener('abort', abort);
			fs.rmSync(cwd, {recursive: true, force: true});
			if (why) return reject(new Error(why));
			if (!result || result.is_error || !result.structured_output) return reject(new Error((result?.result || err || 'Claude Code returned no result').slice(0, 500)));
			resolve(result.structured_output);
		});
		p.stdin.end(images.length ? JSON.stringify({type: 'user', message: {role: 'user', content: [{type: 'text', text: prompt}, ...images.map((f) => ({type: 'image', source: {type: 'base64', media_type: 'image/png', data: fs.readFileSync(f).toString('base64')}}))]}}) + '\n' : prompt);
	});
}
