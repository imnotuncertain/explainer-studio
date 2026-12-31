// Every picture in a video is one of these: a function that places N points of light.
// Shapes fit a box about 4.4 wide and 2.7 high, centred on 0,0,0. tint: 0 the palette's two world colours, 1 its hot colour, 2 faint dust.
import {feature} from 'topojson-client';
import palettes from './palettes.json';
import land from 'world-atlas/land-110m.json';

export const N = 130000;
export const FONT = '"Hanken Grotesk"';
const rng = (s) => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
const TAU = Math.PI * 2;
const gauss = (r) => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(TAU * r());
const dust = (r) => [(r() - 0.5) * 16, (r() - 0.5) * 8, (r() - 0.5) * 12 - 2, 2];

// Points spread evenly along a set of 3D polylines: [{pts:[[x,y,z]…], tint, w}]
const along = (lines) => {
	const segs = [];
	let total = 0;
	for (const l of lines) for (let i = 1; i < l.pts.length; i++) {
		const a = l.pts[i - 1], b = l.pts[i], d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * (l.w || 1);
		if (d > 0) segs.push([(total += d), a, b, l.tint || 0]);
	}
	return (u) => {
		const t = u * total;
		let lo = 0, hi = segs.length - 1;
		while (lo < hi) { const m = (lo + hi) >> 1; if (segs[m][0] < t) lo = m + 1; else hi = m; }
		const [end, a, b, tint] = segs[lo], start = lo ? segs[lo - 1][0] : 0, k = (t - start) / (end - start);
		return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, tint];
	};
};
const jit = (r, p, s) => [p[0] + gauss(r) * s, p[1] + gauss(r) * s, p[2] + gauss(r) * s, p[3]];

let mask;
const isLand = (lon, lat) => {
	if (!mask) {
		const c = document.createElement('canvas');
		c.width = 1440; c.height = 720;
		const g = c.getContext('2d');
		const f = feature(land, land.objects.land);
		for (const ft of f.features || [f]) for (const poly of ft.geometry.type === 'Polygon' ? [ft.geometry.coordinates] : ft.geometry.coordinates) {
			g.beginPath();
			for (const ring of poly) ring.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo']((x + 180) * 4, (90 - y) * 4));
			g.fill('evenodd');
		}
		mask = g.getImageData(0, 0, 1440, 720).data;
	}
	const x = Math.min(1439, Math.max(0, Math.floor((lon + 180) * 4))), y = Math.min(719, Math.max(0, Math.floor((90 - lat) * 4)));
	return mask[(y * 1440 + x) * 4 + 3] > 100;
};

const S = {
	// a long hall of machines
	room: () => ({gain: 1.5, fn: (r) => {
		const k = r(), z = 5.5 - r() * 46;
		if (k < 0.7) {
			const side = r() < 0.5 ? -1 : 1, rack = Math.floor(z / 0.95) * 0.95, amb = r() < 0.012 ? 1 : 0;
			return r() < 0.24 ? [side * 1.8, r() * 2.6 - 1.4, rack + (r() < 0.5 ? 0.02 : 0.9), 0] : [side * 1.8, Math.floor(r() * 24) / 9.6 - 1.34, rack + 0.08 + r() * 0.76, amb];
		}
		if (k < 0.88) { const g = r() < 0.5; const x = (r() - 0.5) * 3.6; return [g ? Math.round(x / 0.6) * 0.6 : x, -1.4, g ? z : Math.round(z / 0.6) * 0.6, 0]; }
		const t = Math.floor(r() * 5); return [-0.8 + t * 0.4, 1.55 + Math.sin(z * 1.4 + t) * 0.05, z, 0];
	}}),
	columns: ({values, highlight}) => {
		const max = Math.max(...values.map((v) => v.value)), n = values.length, w = Math.min(0.85, 2.6 / n), step = Math.min(1.5, 4.2 / n), hot = highlight ?? n - 1;
		const h = values.map((v) => (v.value / max) * 2.45), sum = h.reduce((a, b) => a + b + 0.15, 0);
		return {gain: 0.55, anchors: values.map((v, i) => ({p: [(i - (n - 1) / 2) * step, h[i] - 1.25, w / 2], text: v.display || String(v.value), sub: v.label, foot: [(i - (n - 1) / 2) * step, -1.25, w / 2], hot: i === hot})), fn: (r) => {
			if (r() < 0.08) return dust(r);
			let t = r() * sum, i = 0;
			while (i < n - 1 && t > h[i] + 0.15) t -= h[i++] + 0.15;
			const f = r(), u = (r() - 0.5) * w, y = Math.floor((r() * h[i]) / 0.05) * 0.05 - 1.25;
			const [x, z] = f < 0.5 ? [u, w / 2] : f < 0.75 ? [w / 2, u] : [-w / 2, u];
			return [x + (i - (n - 1) / 2) * step, y, z, i === hot ? 1 : 0];
		}};
	},
	line: ({values}) => {
		const max = Math.max(...values.map((v) => v.value)), n = values.length;
		const P = values.map((v, i) => [(i / (n - 1) - 0.5) * 4.2, (v.value / max) * 2.4 - 1.25]);
		return {gain: 0.6, anchors: [0, n - 1].map((i) => ({p: [P[i][0], P[i][1], 0], text: values[i].display || String(values[i].value), sub: values[i].label, foot: [P[i][0], -1.25, 0], hot: i > 0})), fn: (r) => {
			const u = r() * (n - 1), i = Math.min(n - 2, Math.floor(u)), k = u - i, x = P[i][0] + (P[i + 1][0] - P[i][0]) * k, y = P[i][1] + (P[i + 1][1] - P[i][1]) * k, q = r();
			if (q < 0.3) return [x, y + gauss(r) * 0.006, gauss(r) * 0.01, 1];
			if (q < 0.4) return [(r() - 0.5) * 4.2, -1.25, 0, 0];
			if (q < 0.48) return dust(r);
			return [Math.round(x / 0.06) * 0.06, -1.25 + (y + 1.25) * Math.sqrt(r()), 0, 0];
		}};
	},
	share: ({percent, text}) => ({gain: 0.6, anchors: [{p: [0, 0, 0], text: text || percent + '%', center: true, hot: true}], fn: (r) => {
		if (r() < 0.08) return dust(r);
		const u = r(), a = Math.PI / 2 - u * TAU, R = 1.02 + Math.floor(r() * 9) * 0.04;
		return [Math.cos(a) * R, Math.sin(a) * R, gauss(r) * 0.012, u * 100 < percent ? 1 : 0];
	}}),
	people: ({of, lit}) => {
		const cols = of <= 5 ? of : of <= 12 ? Math.ceil(of / 2) : Math.ceil(Math.sqrt(of * 2.2)), rows = Math.ceil(of / cols), s = Math.min(4.3 / cols, 2.7 / rows / 1.25);
		return {gain: of > 20 ? 0.5 : 0.65, fn: (r) => {
			const i = Math.floor(r() * of), cx = ((i % cols) - (cols - 1) / 2) * s, cy = ((rows - 1) / 2 - Math.floor(i / cols)) * s * 1.25, z = (Math.floor(r() * 3) - 1) * 0.05 * s, edge = r() < 0.5;
			if (r() < 0.3) { const a = r() * TAU, R = 0.15 * s * (edge ? 1 : Math.sqrt(r())); return [cx + Math.cos(a) * R, cy + 0.33 * s + Math.sin(a) * R, z, i < lit ? 1 : 0]; }
			const a = r() * Math.PI, q = edge ? 1 : Math.sqrt(r());
			return [cx + Math.cos(a) * 0.3 * s * q, cy - 0.42 * s + Math.sin(a) * 0.52 * s * q, z, i < lit ? 1 : 0];
		}};
	},
	globe: ({markers = [], link}) => {
		const R = 1.38, f = markers.length ? markers.reduce((a, m) => a + m.lon, 0) / markers.length : 10, tilt = markers.length ? Math.max(-0.7, Math.min(0.7, (markers.reduce((a, m) => a + m.lat, 0) / markers.length) * Math.PI / 180)) : 0.3;
		const at = (lon, lat, q = R) => { const l = ((lon - f) * Math.PI) / 180, p = (lat * Math.PI) / 180, x = Math.cos(p) * Math.sin(l) * q, y = Math.sin(p) * q, z = Math.cos(p) * Math.cos(l) * q; return [x, y * Math.cos(tilt) - z * Math.sin(tilt), y * Math.sin(tilt) + z * Math.cos(tilt)]; };
		const lines = markers.map((m) => ({pts: [at(m.lon, m.lat), at(m.lon, m.lat, R + 0.28)], tint: 1, w: 3}));
		if (link) for (let i = 1; i < markers.length; i++) {
			const a = at(markers[i - 1].lon, markers[i - 1].lat, 1), b = at(markers[i].lon, markers[i].lat, 1);
			const dist = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
			lines.push({tint: 1, pts: Array.from({length: 40}, (_, k) => { const t = k / 39, v = a.map((x, j) => x + (b[j] - x) * t), l = Math.hypot(...v) || 1, q = R * (1 + Math.sin(t * Math.PI) * dist * 0.2); return v.map((x) => (x / l) * q); })});
		}
		const walk = lines.length ? along(lines) : null;
		return {gain: 0.5, solid: 1, anchors: markers.filter((m) => m.label).map((m) => ({p: at(m.lon, m.lat, R + 0.33), text: m.label, small: true})), fn: (r) => {
			if (walk && r() < 0.06) return jit(r, walk(r()), 0.006);
			for (let t = 0; t < 40; t++) {
				const lon = r() * 360 - 180, lat = (Math.asin(r() * 2 - 1) * 180) / Math.PI, L = isLand(lon, lat);
				if (L || r() < 0.045) return [...at(lon, lat), 0];
			}
			return [...at(0, 0), 0];
		}};
	},
	network: () => {
		const q = rng(41), nodes = Array.from({length: 46}, () => { const a = q() * TAU, R = Math.sqrt(q()); return [Math.cos(a) * R * 2.1, Math.sin(a) * R * 1.25, (q() - 0.5) * 1.6]; }), lines = [];
		nodes.forEach((a, i) => nodes.map((b, j) => [Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), j]).sort((x, y) => x[0] - y[0]).slice(1, 4).forEach(([, j]) => j > i && lines.push({pts: [a, nodes[j]], tint: i % 9 === 0 ? 1 : 0})));
		const walk = along(lines);
		return {gain: 0.36, fn: (r) => { if (r() < 0.06) return dust(r); if (r() < 0.62) return jit(r, walk(r()), 0.003); const i = Math.floor(r() * nodes.length), s = 0.03 + (i % 5) * 0.012; return jit(r, [...nodes[i], i % 9 === 0 ? 1 : 0], s); }};
	},
	city: () => {
		const q = rng(17), B = [];
		for (let x = -8; x <= 8; x++) for (let z = -7; z <= 3; z++) if (q() < 0.8) { const c = Math.exp(-(x * x) / 14 - ((z + 2) ** 2) / 14); B.push([x * 0.31, z * 0.31, 0.11 + q() * 0.02, 0.12 + q() * 0.35 + c * q() * 2.1]); }
		const sum = B.reduce((a, b) => a + b[3] + 0.1, 0);
		return {gain: 0.6, fn: (r) => { let t = r() * sum, i = 0; while (i < B.length - 1 && t > B[i][3] + 0.1) t -= B[i++][3] + 0.1; const [x, z, w, h] = B[i], f = r(), u = (r() * 2 - 1) * w; const [a, b] = f < 0.55 ? [u, w] : f < 0.78 ? [w, u] : [-w, u]; return [x + Math.round(a / 0.035) * 0.035, Math.floor((r() * h) / 0.05) * 0.05 - 1.3, z + b, r() < 0.02 ? 1 : 0]; }};
	},
	terrain: () => ({gain: 0.9, fn: (r) => { const x = (r() - 0.5) * 11, z = Math.round((3 - r() * 13) / 0.13) * 0.13, y = Math.sin(x * 1.1 + z * 0.4) * 0.22 + Math.sin(x * 2.7 - z * 1.3) * 0.12 + Math.sin(z * 0.9) * 0.2 + Math.max(0, -z - 3) * 0.12; return [x, y - 0.8, z, y > 0.95 ? 1 : 0]; }}),
	chip: () => {
		const q = rng(23), lines = [];
		for (let i = 0; i < 72; i++) { const side = i % 4, t = (Math.floor(i / 4) / 17 - 0.5) * 1.05, L = 0.5 + q() * 0.5, bend = (q() - 0.5) * 0.5; const p = [[0.62, t], [0.62 + L * 0.5, t], [0.62 + L * 0.5 + Math.abs(bend), t + bend], [0.75 + L + Math.abs(bend), t + bend]]; lines.push({tint: i % 11 === 0 ? 1 : 0, pts: p.map(([a, b]) => { const v = side === 0 ? [a * 1.35, b] : side === 1 ? [-a * 1.35, b] : side === 2 ? [b * 1.2, a * 0.85] : [b * 1.2, -a * 0.85]; return [v[0], v[1], 0]; })}); }
		const walk = along(lines);
		return {gain: 0.6, fn: (r) => { if (r() < 0.45) return jit(r, walk(r()), 0.003); if (r() < 0.3) { const s = Math.floor(r() * 4), u = r() * 1.24 - 0.62; return s < 2 ? [u, s ? 0.52 : -0.52, 0.06, 0] : [s === 2 ? 0.62 : -0.62, u * 0.84, 0.06, 0]; } return [Math.round((r() * 1 - 0.5) / 0.05) * 0.05, Math.round((r() * 0.84 - 0.42) / 0.05) * 0.05, 0.06 + r() * 0.02, r() < 0.3 ? 1 : 0]; }};
	},
	helix: () => ({gain: 0.7, fn: (r) => { const u = r() * 4.4 - 2.2, a = u * 3.1, s = r() < 0.5 ? 0 : Math.PI; if (r() < 0.35) { const x = Math.round(u / 0.17) * 0.17, A = x * 3.1, k = r() * 2 - 1; return [x, Math.cos(A) * 0.75 * k, Math.sin(A) * 0.75 * k, 1]; } return jit(r, [u, Math.cos(a + s) * 0.75, Math.sin(a + s) * 0.75, 0], 0.02); }}),
	galaxy: () => ({gain: 0.9, fn: (r) => { const R = Math.pow(r(), 0.7) * 2.5, arm = Math.floor(r() * 3) * (TAU / 3), a = arm + R * 2.1 + gauss(r) * 0.28 / (0.4 + R * 0.5), x = Math.cos(a) * R, z = Math.sin(a) * R, y = gauss(r) * 0.09 * Math.exp(-R * 0.6) * 3; return [x, y + z * -0.45, z * 0.85, R < 0.55 ? 1 : 0]; }}),
	text: ({text, wide = 1}) => {
		const c = document.createElement('canvas'), g = c.getContext('2d', {willReadFrequently: true});
		c.width = 1600; c.height = 700;
		const rows = text.length > 11 && text.includes(' ') ? (() => { const w = text.split(' '), h = Math.ceil(w.length / 2); return [w.slice(0, h).join(' '), w.slice(h).join(' ')]; })() : [text];
		g.font = `500 200px ${FONT}`;
		const size = Math.min(rows.length > 1 ? 300 : 520, (200 * 1500) / Math.max(...rows.map((t) => g.measureText(t).width)));
		g.font = `500 ${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
		rows.forEach((t, i) => g.fillText(t, 800, 350 + (i - (rows.length - 1) / 2) * size * 1.05));
		const d = g.getImageData(0, 0, 1600, 700).data, on = [];
		for (let y = 0; y < 700; y += 2) for (let x = 0; x < 1600; x += 2) if (d[(y * 1600 + x) * 4 + 3] > 128) on.push([x, y]);
		return {gain: 0.3, fn: (r) => { if (r() < 0.12 || !on.length) return dust(r); const [x, y] = on[Math.floor(r() * on.length)]; return [((x + r() * 2 - 800) / 350) * wide, ((350 - y - r() * 2) / 350) * wide, (Math.floor(r() * 4) - 1.5) * (wide > 1 ? 0.015 : 0.05), 1]; }};
	},
	// anything else: outlines the animator agent draws itself, as SVG paths in a 100 x 60 box
	draw: ({paths, accent = []}) => {
		const lines = paths.map((d, i) => {
			const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
			p.setAttribute('d', d);
			const out = [];
			const L = p.getTotalLength(), n = Math.max(2, Math.min(600, Math.ceil(L * 3)));
			for (let k = 0; k <= n; k++) { const q = p.getPointAtLength((L * k) / n), m = p.getPointAtLength(Math.max(0, (L * k) / n - 0.01)); const v = [(q.x - 50) * 0.044, (30 - q.y) * 0.044, 0]; if (out.length && Math.hypot(q.x - m.x, q.y - m.y) > 0.2) v.jump = 1; out.push(v); }
			// lift the pen between subpaths
			const step = (L / n) * 0.044 * 1.6, parts = [[]];
			out.forEach((v, k) => { if (k && Math.hypot(v[0] - out[k - 1][0], v[1] - out[k - 1][1]) > step) parts.push([]); parts.at(-1).push(v); });
			return parts.filter((x) => x.length > 1).map((pts) => ({pts, tint: accent.includes(i) ? 1 : 0}));
		}).flat();
		const walk = along(lines);
		return {gain: 0.32, fn: (r) => { if (r() < 0.12) return dust(r); const p = walk(r()), l = Math.floor(r() * 5); return [p[0] + gauss(r) * 0.005, p[1] + gauss(r) * 0.005, (l - 2) * 0.07, p[3]]; }};
	},
	dust: () => ({gain: 0.8, fn: (r) => dust(r)}),
	// a painted picture rebuilt from points: each point takes its colour from the picture, bright parts come forward
	image: ({file}) => {
		const px = pictures.get(file);
		if (!px) return S.dust();
		const {d, w, h} = px, W = h > w ? 4.95 : 8, H = h > w ? 8.8 : 4.5;
		return {gain: 1, size: 1.5, full: 1, fn: (r) => {
			let x, y, i, l;
			for (let t = 0; t < 12; t++) { x = Math.floor(r() * w); y = Math.floor(r() * h); i = (y * w + x) * 4; l = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255; if (r() < 0.12 + l * 1.4) break; }
			return [((x + r()) / w - 0.5) * W, (0.5 - (y + r()) / h) * H, (l - 0.4) * 0.55, 0, d[i] / 255, d[i + 1] / 255, d[i + 2] / 255];
		}};
	},
};

const pictures = new Map();
/** Pictures must be in memory before the first frame is drawn. */
export const loadPictures = (files, url) => Promise.all(files.filter((f) => f && !pictures.has(f)).map(async (f) => {
	const im = new Image();
	im.crossOrigin = 'anonymous';
	im.src = url(f);
	await im.decode();
	const c = document.createElement('canvas');
	const tall = im.naturalHeight > im.naturalWidth, w = tall ? 540 : 960, h = tall ? 960 : 540;
	c.width = w; c.height = h;
	const g = c.getContext('2d', {willReadFrequently: true});
	g.drawImage(im, 0, 0, w, h);
	pictures.set(f, {d: g.getImageData(0, 0, w, h).data, w, h});
}));

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
export const paletteOf = (name) => palettes[name] || palettes.ice;
export const makeShape = (spec, palette) => {
	const s = (S[spec.type] || S.dust)(spec), r = rng(1234), q = rng(77), pos = new Float32Array(N * 3), col = new Float32Array(N * 3), p = paletteOf(palette), A = rgb(p.a), B = rgb(p.b), H = rgb(p.hot);
	for (let i = 0; i < N; i++) {
		const [x, y, z, t, cr, cg, cb] = s.fn(r);
		pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
		// the two world colours run diagonally through the shape, so it never looks like one flat tint
		const m = Math.min(1, Math.max(0, 0.5 + x * 0.17 + y * 0.24 + (q() - 0.5) * 0.35)), dim = t === 2 ? 0.45 : 1;
		const c = cr != null ? [cr, cg, cb] : t === 1 ? H : A.map((v, k) => (v + (B[k] - v) * m) * dim);
		col.set(c, i * 3);
	}
	return {pos, col, gain: s.gain, size: s.size || 1, full: s.full || 0, solid: s.solid || 0, anchors: s.anchors || []};
};
