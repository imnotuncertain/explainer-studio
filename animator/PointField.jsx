import React, {useLayoutEffect, useMemo, useRef} from 'react';
import {Easing, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import * as THREE from 'three';
import {FONT, makeShape, N, paletteOf} from './shapes';

export const ICE = '#f2f6fb', NIGHT = '#04070c';
export const slow = Easing.bezier(0.45, 0, 0.15, 1);
export const tw = (t, a, b, x = 0, y = 1) => interpolate(t, [a, b], [x, y], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: slow});
const mix = (a, b, k) => a + (b - a) * k;
const morph = (s, tall) => (tall ? 0.5 : s.hook ? 0.7 : 1.3); // seconds one picture takes to become the next; the hook snaps together
// strength of a cue's movement right now: hits on its word, then fades
const kick = (scenes, t, move) => scenes.reduce((a, s) => a + (s.cues || []).reduce((b, c) => b + (c.move === move && t >= c.at && t < c.at + 2 ? Math.exp(-(t - c.at) * 4) * Math.min(1, (t - c.at) * 30 + 0.3) : 0), 0), 0);

// Where a scene's shape sits, how far it has turned, and where the camera is, `t` seconds into the scene.
const pose = (s, t, tall) => {
	const p = t / Math.max(4, s.end - s.start), move = s.camera;
	const deep = s.shape.type === 'room', flat = s.shape.type === 'image';
	const o = deep || flat ? [0, 0] : tall ? [0, 0.95] : s.layout === 'side' ? [1.5, 0] : [0, 0.32];
	return {
		o, turn: deep ? 0 : flat ? mix(-0.05, 0.05, p) : move === 'orbit' ? mix(-0.38, 0.38, p) : mix(-0.13, 0.05, p),
		cam: [move === 'drift' ? mix(-0.35, 0.35, p) : 0.12 * Math.sin(t / 3), move === 'rise' ? mix(-0.55, 0.45, p) : 0.12, (move === 'push' ? mix(6.6, 5.7, p) : 6.2) - (deep ? t * 0.3 : 0)],
	};
};

export const stateAt = (scenes, t, tall) => {
	let i = scenes.findIndex((s) => t < s.end);
	if (i < 0) i = scenes.length - 1;
	const cur = scenes[i], last = scenes.at(-1), prev = i ? scenes[i - 1] : tall ? last : {shape: {type: 'dust'}, start: 0, end: 4, camera: 'push', layout: 'center'};
	const k = interpolate(t - cur.start, [0, morph(cur, tall)], [0, 1], {extrapolateRight: 'clamp'});
	const e = slow(k), a = pose(prev, i ? t - prev.start : tall ? last.end - last.start + t : 0, tall), b = pose(cur, t - cur.start, tall);
	return {i, k, a, b, cur, prev, cam: a.cam.map((v, j) => mix(v, b.cam[j], e))};
};

const VERT = `attribute vec3 b,ca,cb; attribute float s;
uniform vec3 oa,ob; uniform float ra,rb,k,ga,gb,sa,sb,za,zb,pulse,time,size; varying vec4 c;
vec3 turn(vec3 p,float a){ return vec3(p.x*cos(a)+p.z*sin(a),p.y,p.z*cos(a)-p.x*sin(a)); }
void main(){
	float q = smoothstep(0.,1.,clamp(k*1.6-s*.6,0.,1.));
	vec3 A = turn(position,ra), B = turn(b,rb);
	float back = mix(mix(1.,smoothstep(-.1,.35,A.z),sa), mix(1.,smoothstep(-.1,.35,B.z),sb), q);
	vec3 p = mix(A+oa,B+ob,q);
	p += sin(q*3.14159)*vec3(sin(s*61.),cos(s*137.),sin(s*91.))*(.35+fract(s*77.)*.9);
	p += pulse*.22*normalize(p-mix(oa,ob,q)+.001)*(.3+fract(s*53.));
	p += .012*vec3(sin(time*.7+s*90.),cos(time*.6+s*70.),0.);
	vec4 v = modelViewMatrix*vec4(p,1.); float d=-v.z, coc=abs(d-6.2)/6.2;
	gl_PointSize = clamp(size*mix(za,zb,q)*(1.+pulse*.7)*(17.+coc*24.)/d,2.,44.);
	gl_Position = projectionMatrix*v;
	vec3 col = mix(ca,cb,q)*(1.12+pulse*.6);
	c = vec4(col, min(1.15,mix(ga,gb,q)*.7+.75)*back*(.85+.15*sin(time*2.+s*300.))*exp(-max(0.,d-6.)*.05)/(1.+coc*coc*1.6)*smoothstep(.25,1.1,d));
}`;
const FRAG = `varying vec4 c; void main(){ float r=length(gl_PointCoord-.5)*2.; gl_FragColor=vec4(c.rgb*min(1.,c.a*smoothstep(1.,.4,r)),1.); }`;

export const PointField = ({scenes, tall = false}) => {
	const f = useCurrentFrame(), {fps, width: W, height: H} = useVideoConfig(), t = f / fps;
	const ref = useRef(), bloom = useRef(), st = useRef(), cache = useRef(new Map());
	const S = stateAt(scenes, t, tall), lens = (s) => (tall ? (s.shape.type === 'line' ? 76 : 67) : 42), FOV = lens(S.prev) + (lens(S.cur) - lens(S.prev)) * slow(S.k); // a phone frame is narrow: a wider lens keeps the shapes whole
	const shape = (spec, pal) => {
		const id = JSON.stringify([spec, pal]), m = cache.current;
		if (!m.has(id)) { m.set(id, makeShape(spec, pal)); if (m.size > 4) m.delete(m.keys().next().value); }
		return m.get(id);
	};
	useLayoutEffect(() => {
		if (!st.current) {
			const r = new THREE.WebGLRenderer({canvas: ref.current, antialias: true, preserveDrawingBuffer: true});
			r.setSize(W, H, false);
			const g = new THREE.BufferGeometry(), seed = new Float32Array(N);
			for (let i = 0, s = 99; i < N; i++) { s = (s * 16807) % 2147483647; seed[i] = s / 2147483647; }
			g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
			g.setAttribute('b', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
			for (const n of ['ca', 'cb']) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(N * 3), 3));
			g.setAttribute('s', new THREE.BufferAttribute(seed, 1));
			const u = {oa: {value: new THREE.Vector3()}, ob: {value: new THREE.Vector3()}};
			for (const n of ['ra', 'rb', 'k', 'ga', 'gb', 'sa', 'sb', 'za', 'zb', 'pulse', 'time', 'size']) u[n] = {value: 0};
			const m = new THREE.ShaderMaterial({uniforms: u, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor}); // keeps the brightest point, so colours stay vivid instead of burning out to white
			const pts = new THREE.Points(g, m), scene = new THREE.Scene();
			pts.frustumCulled = false;
			// two slow clouds of the palette's glow behind everything
			const sky = new THREE.ShaderMaterial({depthTest: false, depthWrite: false, uniforms: {g: {value: new THREE.Color()}, time: u.time, ar: {value: W / H}}, vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,1.,1.); }', fragmentShader: `varying vec2 v; uniform vec3 g; uniform float time,ar; void main(){ vec2 p=(v-.5)*vec2(ar,1.); float a=exp(-3.2*dot(p-vec2(.42+.1*sin(time*.11),.05+.08*cos(time*.13)),p-vec2(.42+.1*sin(time*.11),.05+.08*cos(time*.13)))); float b=exp(-5.*dot(p+vec2(.55,.22+.06*sin(time*.17)),p+vec2(.55,.22+.06*sin(time*.17)))); gl_FragColor=vec4(vec3(.012,.02,.035)+g*(a*.75+b*.45),1.); }`});
			sky.toneMapped = false;
			const back = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), sky);
			back.frustumCulled = false; back.renderOrder = -1;
			scene.add(back, pts);
			r.outputColorSpace = THREE.LinearSRGBColorSpace;
			st.current = {r, g, u, sky, scene, camera: new THREE.PerspectiveCamera(FOV, W / H, 0.05, 80), loaded: -1};
		}
		const {r, g, u, sky, scene, camera} = st.current;
		const A = shape(S.prev.shape, S.prev.palette), B = shape(S.cur.shape, S.cur.palette);
		if (st.current.loaded !== S.i) {
			g.attributes.position.array.set(A.pos); g.attributes.b.array.set(B.pos);
			g.attributes.ca.array.set(A.col); g.attributes.cb.array.set(B.col);
			for (const n of ['position', 'b', 'ca', 'cb']) g.attributes[n].needsUpdate = true;
			st.current.loaded = S.i;
		}
		u.oa.value.set(...S.a.o, 0); u.ob.value.set(...S.b.o, 0);
		u.ra.value = S.a.turn; u.rb.value = S.b.turn; u.k.value = S.k; u.time.value = t; u.size.value = tall ? 1.1 : H / 1080;
		u.ga.value = A.gain; u.gb.value = B.gain; u.sa.value = A.solid; u.sb.value = B.solid; u.za.value = A.size; u.zb.value = B.size;
		const glow = (p) => new THREE.Color().setStyle(paletteOf(p).glow, THREE.LinearSRGBColorSpace), punch = kick(scenes, t, 'punch'), shake = kick(scenes, t, 'shake');
		sky.uniforms.g.value.copy(glow(S.prev.palette)).lerp(glow(S.cur.palette), slow(S.k)).multiplyScalar(1 + punch * 0.5);
		u.pulse.value = kick(scenes, t, 'pulse');
		if (camera.fov !== FOV) { camera.fov = FOV; camera.updateProjectionMatrix(); }
		camera.position.set(S.cam[0] + shake * Math.sin(t * 71) * 0.06, S.cam[1] + shake * Math.cos(t * 83) * 0.05, S.cam[2] - punch * 0.45);
		camera.lookAt(S.cam[0] * 0.5, 0, S.cam[2] - 7);
		r.render(scene, camera);
		// bloom: a small blurred copy laid back over the picture as light
		const b = bloom.current.getContext('2d');
		b.globalCompositeOperation = 'copy';
		b.filter = 'blur(7px) brightness(1.25) saturate(1.5)';
		b.drawImage(ref.current, 0, 0, W / 4, H / 4);
	});

	// labels sit on the shape, so they use the same camera and the same turn
	const labels = useMemo(() => shape(S.cur.shape, S.cur.palette).anchors, [S.i]);
	const cam = new THREE.PerspectiveCamera(FOV, W / H, 0.05, 80);
	cam.position.set(...S.cam); cam.lookAt(S.cam[0] * 0.5, 0, S.cam[2] - 7); cam.updateMatrixWorld();
	const px = ([x, y, z]) => { const a = S.b.turn, v = new THREE.Vector3(x * Math.cos(a) + z * Math.sin(a) + S.b.o[0], y + S.b.o[1], z * Math.cos(a) - x * Math.sin(a)).project(cam); return [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H]; };
	const inT = t - S.cur.start, show = tw(inT, tall ? 0.4 : 1.1, tall ? 0.8 : 1.9) * tw(t, S.cur.end - 0.45, S.cur.end - 0.05, 1, 0);
	const crowded = labels.length > 4, z = tall ? 1.1 : H / 1080;
	// place names close together on the globe: keep the order, open up the gaps
	const lift = {};
	let floor = -1e9;
	labels.map((l, i) => [px(l.p), i]).filter(([, i]) => labels[i].small).sort((a, b) => a[0][1] - b[0][1]).forEach(([[, y], i]) => { const at = Math.max(y, floor); lift[i] = at - y; floor = at + 46 * z; });
	return (
		<>
			<canvas ref={ref} width={W} height={H} style={{position: 'absolute', inset: 0, width: W, height: H}} />
			<canvas ref={bloom} width={W / 4} height={H / 4} style={{position: 'absolute', inset: 0, width: W, height: H, mixBlendMode: 'screen', opacity: 0.6}} />
			{labels.map((l, i) => {
				const [x, y] = px(l.p), foot = l.foot && px(l.foot);
				const box = {position: 'absolute', width: 420 * z, marginLeft: -210 * z, textAlign: 'center', fontFamily: FONT, opacity: show, textShadow: `0 0 14px ${NIGHT}, 0 0 5px ${NIGHT}, 0 0 5px ${NIGHT}, 0 0 9px ${NIGHT}`};
				return (
					<React.Fragment key={i}>
						<div style={{...box, left: x, top: y + (lift[i] || 0) - (l.center ? 62 : l.small ? 56 : crowded ? 58 : 82) * z, fontSize: (l.center ? 104 : l.small ? 38 : crowded ? 38 : 56) * z, lineHeight: 1.2, color: l.hot ? paletteOf(S.cur.palette).hot : ICE, fontWeight: l.hot || l.small ? 500 : 300}}>{l.text}</div>
						{foot && l.sub && <div style={{...box, left: foot[0], top: foot[1] + 14 * z, fontSize: (crowded ? 25 : 30) * z, color: ICE, fontWeight: 300}}>{l.sub}</div>}
					</React.Fragment>
				);
			})}
		</>
	);
};
