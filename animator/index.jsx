import React, {useEffect, useState} from 'react';
import {AbsoluteFill, Audio, Composition, continueRender, delayRender, Img, registerRoot, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import '@fontsource/hanken-grotesk/300.css';
import '@fontsource/hanken-grotesk/500.css';
import '@fontsource/hanken-grotesk/900.css';
import {ICE, NIGHT, PointField, stateAt, tw} from './PointField';
import {FONT, loadPictures, paletteOf} from './shapes';
import sample from './sample.json';

const Ready = ({files = [], children}) => {
	const [h] = useState(() => delayRender('fonts and pictures', {timeoutInMilliseconds: 60000}));
	const [ok, set] = useState(false);
	useEffect(() => { Promise.all([...[300, 500, 900].map((w) => document.fonts.load(`${w} 60px ${FONT}`)), loadPictures(files, staticFile)]).then(() => { set(true); continueRender(h); }); }, []);
	return <AbsoluteFill style={{background: NIGHT, overflow: 'hidden', fontFamily: FONT, color: ICE, fontWeight: 300}}>{ok && children}</AbsoluteFill>;
};

const Grain = ({amount = 0.12}) => {
	const f = useCurrentFrame(), {width, height} = useVideoConfig();
	return (
		<svg width={width} height={height} style={{position: 'absolute', inset: 0}}>
			<defs>
				<filter id="g" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="2" seed={(Math.floor(f / 2) % 9) + 1} /><feColorMatrix type="saturate" values="0" /></filter>
				<radialGradient id="v" r="72%"><stop offset=".5" stopOpacity="0" /><stop offset="1" stopOpacity=".6" /></radialGradient>
			</defs>
			<rect width={width} height={height} fill="url(#v)" />
			<rect width={width} height={height} filter="url(#g)" opacity={amount} style={{mixBlendMode: 'overlay'}} />
		</svg>
	);
};

const Words = ({scenes}) => {
	const t = useCurrentFrame() / useVideoConfig().fps;
	const {cur} = stateAt(scenes, t), at = cur.captionAt ?? cur.start + 0.5, fast = cur.hook ? 0.2 : 0.55;
	const i = tw(t, at - 0.06, at + fast), o = cur.outro ? 1 : tw(t, cur.end - 0.35, cur.end - 0.02, 1, 0);
	const {caption, stat, source} = cur, side = cur.layout === 'side', hot = paletteOf(cur.palette).hot;
	const soft = {opacity: i * o, filter: `blur(${(1 - i) * 8 + (1 - o) * 6}px)`, transform: `scale(${cur.hook ? 1.12 - 0.12 * i : 1 + (1 - i) * 0.03})`};
	return (
		<>
			{(caption || stat) && !side && <div style={{position: 'absolute', inset: 0, opacity: i * o, background: `linear-gradient(transparent ${cur.hook ? 45 : 60}%, rgba(4,7,12,.88) 90%)`}} />}
			{(caption || stat) && side && cur.shape.type === 'image' && <div style={{position: 'absolute', inset: 0, opacity: i * o, background: 'linear-gradient(90deg, rgba(4,7,12,.88) 22%, transparent 60%)'}} />}
			<div style={{position: 'absolute', ...soft, ...(side ? {left: 130, width: 700, top: 0, height: 1080, display: 'flex', flexDirection: 'column', justifyContent: 'center', transformOrigin: 'left'} : {left: 160, right: 160, bottom: 96, textAlign: 'center', transformOrigin: 'bottom'}), textWrap: 'balance', textShadow: '0 2px 24px rgba(4,7,12,.7)'}}>
				{stat && <div style={{fontSize: 34, opacity: 0.85}}>{stat.label}</div>}
				{stat && <div style={{fontSize: side ? Math.min(170, 1050 / (stat.value.length + stat.unit.length * 0.4 + 0.5)) : 120, lineHeight: 1.08, fontWeight: 900, letterSpacing: '-.02em', color: hot, whiteSpace: 'nowrap'}}>{stat.value} <span style={{fontSize: '.4em', fontWeight: 500, letterSpacing: 0}}>{stat.unit}</span></div>}
				{caption && <div style={{fontSize: cur.hook ? (side ? 104 : 112) : stat ? 46 : side ? 74 : 66, fontWeight: cur.hook ? 900 : 500, letterSpacing: cur.hook ? '-.03em' : '-.01em', lineHeight: cur.hook ? 1.02 : 1.16, marginTop: stat ? 18 : 0}}>{caption}</div>}
			</div>
			{source && <div style={{position: 'absolute', left: 130, bottom: 44, fontSize: 24, opacity: 0.65 * i * o}}>Source: {source}</div>}
		</>
	);
};

// Reels: the spoken words, two or three at a time, each lighting up as it is said. Kept clear of the app's own buttons.
const Spoken = ({words, scenes}) => {
	const t = useCurrentFrame() / useVideoConfig().fps, hot = paletteOf(stateAt(scenes, t, true).cur.palette).hot;
	const groups = [];
	for (const w of words) {
		const g = groups.at(-1), last = g?.at(-1);
		if (!g || g.length > 2 || /[.!?,:;]$/.test(last.w) || w.start - last.end > 0.35 || g.reduce((n, x) => n + x.w.length + 1, w.w.length) > 17) groups.push([w]); else g.push(w);
	}
	const i = groups.findLastIndex((g) => t >= g[0].start - 0.05), g = groups[i];
	if (!g || t > g.at(-1).end + 0.5) return null;
	const size = Math.min(118, 1330 / Math.max(...g.map((w) => w.w.length), 1)), pop = tw(t, g[0].start - 0.05, g[0].start + 0.1, 0.88, 1);
	return (
		<div style={{position: 'absolute', left: 110, right: 110, top: 1130, height: 270, display: 'flex', flexWrap: 'wrap', justifyContent: 'center', alignContent: 'center', columnGap: size * 0.24, fontSize: size, fontWeight: 900, letterSpacing: '-.03em', lineHeight: 1.04, transform: `scale(${pop})`, WebkitTextStroke: '10px rgba(4,7,12,.9)', paintOrder: 'stroke fill', textShadow: '0 6px 30px rgba(4,7,12,.9)'}}>
			{g.map((w, k) => <span key={k} style={{color: t >= w.start - 0.03 && (k === g.length - 1 || t < g[k + 1].start - 0.03) ? hot : '#fff'}}>{w.w}</span>)}
		</div>
	);
};
const ReelTop = ({name, scenes}) => {
	const t = useCurrentFrame() / useVideoConfig().fps, {cur} = stateAt(scenes, t, true), {stat} = cur, i = tw(t, cur.captionAt - 0.05, cur.captionAt + 0.25);
	return (
		<>
			{name && <div style={{position: 'absolute', left: 0, right: 0, top: 276, textAlign: 'center', fontSize: 34, fontWeight: 500, color: '#fff', opacity: 0.7, textShadow: '0 1px 10px #000, 0 0 4px #000'}}>{name}</div>}
			{stat && <div style={{position: 'absolute', left: 80, right: 80, top: 350, textAlign: 'center', opacity: i, transform: `scale(${0.85 + 0.15 * i})`, textShadow: '0 0 24px #04070c, 0 0 8px #04070c'}}>
				<div style={{fontSize: Math.min(190, 1250 / Math.max(3, stat.value.length)), lineHeight: 1, fontWeight: 900, letterSpacing: '-.03em', color: paletteOf(cur.palette).hot}}>{stat.value}</div>
				<div style={{fontSize: 46, fontWeight: 500}}>{stat.unit}</div>
			</div>}
		</>
	);
};

const Watermark = ({name, scenes}) => {
	const t = useCurrentFrame() / useVideoConfig().fps, last = scenes.at(-1);
	if (!name) return null;
	return <div style={{position: 'absolute', right: 56, bottom: 42, fontSize: 30, fontWeight: 500, color: '#fff', opacity: 0.55 * tw(t, 0.6, 1.4) * (last.outro ? tw(t, last.start, last.start + 0.6, 1, 0) : 1), textShadow: '0 1px 8px rgba(0,0,0,.8)'}}>{name}</div>;
};

const Video = ({scenes, duration, audio, channel, reel = false, words = []}) => {
	const t = useCurrentFrame() / useVideoConfig().fps;
	return (
		<Ready files={scenes.map((s) => s.shape.file)}>
			<PointField scenes={scenes} tall={reel} />
			<Grain />
			{reel && <div style={{position: 'absolute', inset: 0, background: 'linear-gradient(transparent 50%, rgba(4,7,12,.6) 66%, rgba(4,7,12,.35))'}} />}
			{reel ? <Spoken words={words} scenes={scenes} /> : <Words scenes={scenes} />}
			{reel ? <ReelTop name={channel} scenes={scenes} /> : <Watermark name={channel} scenes={scenes} />}
			{!reel && <div style={{position: 'absolute', inset: 0, background: '#000', opacity: Math.max(tw(t, 0, 0.15, 1, 0), tw(t, duration - 1.2, duration - 0.1))}} />}
			{audio && <Audio src={staticFile(audio)} />}
		</Ready>
	);
};

// Reel cover: words sit inside the part that a profile grid still shows
const Cover = ({text, accent, file, palette}) => {
	const key = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}%$×]/gu, ''), words = text.split(' '), size = Math.min(250, 1560 / Math.max(4, ...words.map((w) => w.length)), 900 / words.length);
	return (
		<Ready>
			<Img src={staticFile(file)} style={{position: 'absolute', inset: 0, width: 1080, height: 1920, objectFit: 'cover', filter: 'saturate(1.22) contrast(1.08)'}} />
			<div style={{position: 'absolute', inset: 0, background: 'linear-gradient(transparent 42%, rgba(2,4,9,.82) 72%, rgba(2,4,9,.9))'}} />
			<div style={{position: 'absolute', left: 60, right: 60, bottom: 330, textAlign: 'center', fontWeight: 900, fontSize: size, lineHeight: 0.94, letterSpacing: '-.04em', textShadow: '0 8px 40px rgba(0,0,0,.8), 0 2px 6px rgba(0,0,0,.6)'}}>
				{words.map((w, i) => <div key={i} style={{color: key(w) === key(accent || '') ? paletteOf(palette).hot : '#fff'}}>{w}</div>)}
			</div>
		</Ready>
	);
};

// Thumbnails: one painted picture, a few huge words. Made to be read at the size of a stamp.
const Thumb = ({text, accent, file, words: side, palette}) => {
	const key = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}%$×]/gu, ''), words = text.split(' '), low = side === 'bottom';
	const longest = Math.max(...words.map((w) => w.length)), size = low ? Math.min(168, 2050 / text.length) : Math.min(words.length > 3 ? 148 : 190, 1040 / Math.max(4, longest));
	const dir = {left: '90deg', right: '270deg', bottom: '0deg'}[side];
	return (
		<Ready>
			<Img src={staticFile(file)} style={{position: 'absolute', inset: 0, width: 1280, height: 720, objectFit: 'cover', filter: 'saturate(1.22) contrast(1.08)'}} />
			<div style={{position: 'absolute', inset: 0, background: `linear-gradient(${dir}, rgba(2,4,9,.86) 0%, rgba(2,4,9,.6) ${low ? 24 : 34}%, transparent ${low ? 50 : 62}%)`}} />
			<div style={{position: 'absolute', fontWeight: 900, lineHeight: 0.94, letterSpacing: '-.04em', fontSize: size, textShadow: '0 6px 34px rgba(0,0,0,.75), 0 2px 5px rgba(0,0,0,.6)', ...(low ? {left: 40, right: 40, bottom: 40, textAlign: 'center'} : {[side]: 52, width: 640, top: 0, height: 720, display: 'flex', flexDirection: 'column', justifyContent: 'center', textAlign: side})}}>
				<div>{words.map((w, i) => <span key={i} style={{color: key(w) === key(accent || '') ? paletteOf(palette).hot : '#fff'}}>{w}{i < words.length - 1 ? (low ? ' ' : <br />) : ''}</span>)}</div>
			</div>
		</Ready>
	);
};

registerRoot(() => (
	<>
		<Composition id="Video" component={Video} width={1920} height={1080} fps={30} durationInFrames={300} defaultProps={sample} calculateMetadata={({props}) => ({durationInFrames: Math.max(1, Math.round(props.duration * 30)), ...(props.reel ? {width: 1080, height: 1920} : {width: 1920, height: 1080})})} />
		<Composition id="Cover" component={Cover} width={1080} height={1920} fps={30} durationInFrames={1} defaultProps={{text: 'It stops', accent: 'stops', palette: 'ice', file: ''}} />
		<Composition id="Thumb" component={Thumb} width={1280} height={720} fps={30} durationInFrames={1} defaultProps={{text: 'The hidden power bill', accent: 'power', words: 'left', palette: 'ice', file: ''}} />
	</>
));
