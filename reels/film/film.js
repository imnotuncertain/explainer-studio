// Plays a cut-paper film: window.FILM, checked and timed by src/paper.mjs. The picture at any moment depends only on
// the time, so every frame can be drawn on its own. Twelve pictures a second, each nudged a little, like real stop-motion.
const F = window.FILM, NS = 'http://www.w3.org/2000/svg', svg = document.getElementById('s'), HZ = 12;
const el = (p, n, a = {}) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); p.append(e); return e; };
const defs = el(svg, 'defs');
const rnd = (n) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v) - 0.5; };
const ray = (x, y, r, inner, n) => 'M' + Array.from({length: n * 2}, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / n, q = i % 2 ? r * inner : r; return `${(x + Math.cos(a) * q).toFixed(1)} ${(y + Math.sin(a) * q).toFixed(1)}`; }).join('L') + 'Z';

// torn white edge, paper grain and a soft shadow; finer for small pieces
let filters = 0;
function paper(box, size) {
	const id = 'f' + filters++, [f, d, e, blur] = size < 130 ? [0.05, 5, 3, 4] : size < 300 ? [0.03, 9, 5, 6] : [0.022, 12, 7, 9], m = 60;
	const x = el(defs, 'filter', {id, filterUnits: 'userSpaceOnUse', x: box.x - m, y: box.y - m, width: box.width + 2 * m, height: box.height + 2 * m, 'color-interpolation-filters': 'sRGB'});
	x.innerHTML = `<feTurbulence type="fractalNoise" baseFrequency="${f}" numOctaves="3" seed="${filters % 9 + 1}" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="${d}" xChannelSelector="R" yChannelSelector="G" result="a"/><feMorphology in="SourceAlpha" operator="dilate" radius="${e}" result="m"/><feDisplacementMap in="m" in2="n" scale="${d * 2}" xChannelSelector="G" yChannelSelector="R" result="e"/><feFlood flood-color="#fffaf0"/><feComposite in2="e" operator="in" result="w"/><feTurbulence type="fractalNoise" baseFrequency=".5" numOctaves="2" seed="9" result="g"/><feColorMatrix in="g" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  .5 .5 0 0 -.47" result="gg"/><feComposite in="gg" in2="a" operator="in" result="gr"/><feMerge result="all"><feMergeNode in="w"/><feMergeNode in="a"/><feMergeNode in="gr"/></feMerge><feDropShadow in="all" dx="${blur}" dy="${blur * 1.7}" stdDeviation="${blur}" flood-color="#1d1030" flood-opacity=".42"/>`;
	return id;
}
el(defs, 'filter', {id: 'sheet', x: '-5%', y: '-3%', width: '110%', height: '106%', 'color-interpolation-filters': 'sRGB'}).innerHTML = '<feTurbulence type="fractalNoise" baseFrequency=".5" numOctaves="2" seed="2"/><feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  .4 .4 0 0 -.39" result="g"/><feComposite in="g" in2="SourceGraphic" operator="in" result="q"/><feMerge result="z"><feMergeNode in="SourceGraphic"/><feMergeNode in="q"/></feMerge><feDropShadow in="z" dx="0" dy="0" stdDeviation="16" flood-color="#1d1030" flood-opacity=".5"/>';

const clamp = (v) => Math.max(0, Math.min(1, v));
const EASE = {in: (k) => k * k * k, out: (k) => 1 - (1 - k) ** 3, both: (k) => k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2, back: (k) => 1 + 2.4 * (k - 1) ** 3 + 1.4 * (k - 1) ** 2, line: (k) => k};
const PACE = {quick: 0.22, normal: 0.4, slow: 0.95};
/** One moving value: starts at `base`, then every step takes over from wherever the value is at that moment. */
function track(base) {
	const steps = [];
	const at = (t) => { let v = base; for (const s of steps) { if (t < s.t) break; v = s.from + (s.to - s.from) * (s.d ? EASE[s.ease](clamp((t - s.t) / s.d)) : 1); } return v; };
	return {at, go: (t, d, to, ease, from) => { steps.push({t, d, to, ease, from: from ?? at(t)}); }};
}
function build(p, parent, shake) {
	const outer = el(parent, 'g'), inner = el(outer, 'g');
	for (const s of p.shapes) {
		const c = {fill: s.fill || 'none', ...(s.line && {stroke: s.line, 'stroke-width': s.width || 10, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'})};
		if (s.kind === 'rect') el(inner, 'rect', {x: s.x, y: s.y, width: s.w, height: s.h, rx: s.r || 0, ...c});
		else if (s.kind === 'circle') el(inner, 'circle', {cx: s.x, cy: s.y, r: s.r, ...c});
		else if (s.kind === 'star') el(inner, 'path', {d: ray(s.x, s.y, s.r, 0.42, 5), ...c});
		else if (s.kind === 'burst') el(inner, 'path', {d: ray(s.x, s.y, s.r, 0.76, 16), ...c});
		else if (s.kind === 'text') { const t = el(inner, 'text', {x: s.x, y: s.y + s.size * 0.35, ...c}); t.style.fontSize = s.size + 'px'; t.textContent = s.text; }
		else el(inner, 'path', {d: s.d, ...c});
	}
	const b = inner.getBBox(), line = Math.max(0, ...p.shapes.map((s) => (s.line ? s.width || 10 : 0))), box = {x: b.x - line, y: b.y - line, width: b.width + 2 * line, height: b.height + 2 * line};
	inner.setAttribute('filter', `url(#${paper(box, Math.max(b.width, b.height) * (p.scale || 1))})`);
	const ax = b.x + b.width * ({left: 0, right: 1}[p.anchor] ?? 0.5), ay = b.y + b.height * ({top: 0, bottom: 1}[p.anchor] ?? 0.5);
	const k = p.scale || 1, m = {x: track(p.x), y: track(p.y), sx: track(k), sy: track(k), r: track(p.turn || 0), o: track(p.enter === 'here' ? 1 : 0)}, fx = [];
	const t = p.at;
	if (p.enter !== 'here') m.o.go(t, 0, 1);
	if (p.enter === 'drop') m.y.go(t, 0.38, p.y, 'back', p.y - 1800);
	if (p.enter === 'rise') m.y.go(t, 0.38, p.y, 'back', p.y + 1800);
	if (p.enter === 'left') m.x.go(t, 0.36, p.x, 'back', p.x - 1300);
	if (p.enter === 'right') m.x.go(t, 0.36, p.x, 'back', p.x + 1300);
	if (['drop', 'rise', 'left', 'right'].includes(p.enter)) m.r.go(t, 0.42, p.turn || 0, 'out', (p.turn || 0) + (p.enter === 'left' ? -16 : 16));
	if (p.enter === 'pop' || p.enter === 'slap') for (const s of ['sx', 'sy']) m[s].go(t, p.enter === 'pop' ? 0.3 : 0.17, k, p.enter === 'pop' ? 'back' : 'in', p.enter === 'pop' ? 0.05 : k * 2.2);
	if (p.enter === 'grow') { const s = ['left', 'right'].includes(p.anchor) ? 'sx' : 'sy'; m[s].go(t, 0.45, k, 'back', 0.02); }
	for (const a of p.acts) {
		const d = PACE[a.pace] || PACE.normal, T = a.at;
		if (a.do === 'move') { if (a.x != null) m.x.go(T, d, a.x, 'both'); if (a.y != null) m.y.go(T, d, a.y, 'both'); }
		if (a.do === 'turn') m.r.go(T, d, a.turn ?? 0, 'back');
		if (a.do === 'size') { m.sx.go(T, d, k * (a.sx ?? 1), 'both'); m.sy.go(T, d, k * (a.sy ?? 1), 'both'); }
		if (a.do === 'fall') { m.y.go(T, 0.6, p.y + 2100, 'in'); m.r.go(T, 0.6, m.r.at(T) + (rnd(p.x + T) > 0 ? 75 : -75), 'line'); }
		if (a.do === 'fly') { const s = a.side || 'up'; if (s === 'up') m.y.go(T, 0.45, p.y - 2100, 'in'); else m.x.go(T, 0.45, p.x + (s === 'left' ? -1500 : 1500), 'in'); m.r.go(T, 0.45, m.r.at(T) + (s === 'left' ? -50 : 50), 'line'); }
		if (a.do === 'hide') m.o.go(T, 0, 0);
		if (['shake', 'jump', 'squash'].includes(a.do)) fx.push([a.do, T, a.do === 'shake' ? 0.6 : 0.42]);
	}
	return {id: p.id, outer, draw: (t, f, i) => {
		let x = m.x.at(t), y = m.y.at(t), sx = m.sx.at(t), sy = m.sy.at(t), r = m.r.at(t);
		for (const [w, T, d] of fx) { const q = (t - T) / d; if (q < 0 || q >= 1) continue; const s = Math.sin(q * Math.PI);
			if (w === 'shake') { x += (f % 2 ? 1 : -1) * 16 * (1 - q); r += (f % 2 ? 1 : -1) * 4 * (1 - q); }
			if (w === 'jump') y -= 130 * s;
			if (w === 'squash') { sy *= 1 - 0.26 * s; sx *= 1 + 0.14 * s; } }
		outer.style.display = m.o.at(t) ? '' : 'none';
		outer.setAttribute('transform', `translate(${(x + ax).toFixed(2)} ${(y + ay).toFixed(2)}) rotate(${r.toFixed(2)}) scale(${sx.toFixed(4)} ${sy.toFixed(4)}) translate(${-ax} ${-ay})`);
		inner.setAttribute('transform', `translate(${(rnd(f * 3.1 + i) * shake * 5).toFixed(2)} ${(rnd(f * 5.7 + i) * shake * 5).toFixed(2)}) rotate(${(rnd(f * 7.3 + i) * shake * 1.1).toFixed(3)} ${ax} ${ay})`);
	}};
}
const scenes = F.scenes.map((s) => {
	const g = el(svg, 'g'), pieces = [];
	el(g, 'rect', {x: -60, y: -60, width: 1200, height: 2040, fill: s.ground, filter: 'url(#sheet)'});
	for (const p of s.pieces) { const on = pieces.find((x) => x.id === p.on_piece); pieces.push(build(p, on ? on.outer : g, on ? 0.45 : 1)); }
	const from = {left: [-1200, 0], right: [1200, 0], top: [0, -2050], bottom: [0, 2050]}[s.arrive] || [0, 0];
	return {...s, g, draw: (t, f, slide = clamp((t - s.start) / 0.27)) => {
		const k = 1 - EASE.out(slide);
		g.setAttribute('transform', `translate(${(from[0] * k).toFixed(1)} ${(from[1] * k).toFixed(1)})`);
		pieces.forEach((p, i) => p.draw(t, f, i * 17 + s.start * 3));
	}};
});

// the spoken words, up to three at a time
const caps = document.getElementById('caps'), groups = [];
for (const w of F.words || []) {
	const g = groups.at(-1), last = g?.at(-1);
	if (!g || g.length === 3 || g.map((x) => x.w).join(' ').length + w.w.length > 17 || /[.,!?;:]["'”’]?$/.test(last.w) || w.start - last.end > 0.35) groups.push([w]); else g.push(w);
}
const bare = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const rows = groups.map((g, i) => {
	const row = document.createElement('div'); row.className = 'cap'; caps.append(row);
	const spans = g.map((w) => { const s = document.createElement('span'), sc = F.scenes.findLast((x) => x.start <= w.start + 0.01); s.textContent = w.w; if (sc?.hot.some((h) => h.split(/\s+/).map(bare).includes(bare(w.w)))) s.className = 'hot'; row.append(s); return [s, w.start - 0.05]; });
	return {row, spans, from: Math.max(0, g[0].start - 0.05), to: groups[i + 1] ? groups[i + 1][0].start - 0.05 : F.duration};
});
if (F.channel) { const b = document.createElement('b'); b.textContent = F.channel; document.getElementById('name').append(b); }
if (F.cover) { const d = document.createElement('div'); d.className = 'big'; F.cover.text.split(/\s+/).forEach((w) => { const s = document.createElement('span'); s.textContent = w; if (bare(w) === bare(F.cover.accent || '')) s.className = 'hot'; d.append(s); }); document.getElementById('root').append(d); }

let shown = -1;
function draw(time) {
	const f = Math.floor(time * HZ + 1e-3);
	if (f === shown) return;
	shown = f;
	const t = f / HZ, n = F.cover ? 0 : Math.max(0, scenes.findLastIndex((s) => s.start <= t));
	scenes.forEach((s, i) => {
		// the sheet underneath stays while the next one slides over it
		const on = i === n || (i === n - 1 && t < scenes[n].start + 0.3);
		s.g.style.display = on ? '' : 'none';
		if (!on) return;
		s.draw(F.cover ? 99 : t, f, i === 0 ? 1 : undefined);
	});
	for (const r of rows) {
		const on = t >= r.from - 1e-3 && t < r.to;
		r.row.style.display = on ? 'flex' : 'none';
		if (on) for (const [s, at] of r.spans) { const k = clamp((t - at + 0.04) / 0.12); s.style.visibility = t >= at - 0.02 ? 'visible' : 'hidden'; s.style.transform = `scale(${0.7 + 0.3 * k})`; }
	}
}
const tl = gsap.timeline({paused: true});
tl.to({k: 0}, {k: 1, duration: F.duration, ease: 'none'}, 0);
tl.eventCallback('onUpdate', () => draw(tl.time()));
window.__timelines = window.__timelines || {};
window.__timelines.main = tl;
draw(0);
