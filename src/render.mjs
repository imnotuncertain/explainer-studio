import path from 'node:path';
import {bundle} from '@remotion/bundler';
import {renderMedia, renderStill, selectComposition} from '@remotion/renderer';
import {ROOT, config} from './config.mjs';

const chromiumOptions = {gl: 'angle'};
const open = (publicDir) => bundle({entryPoint: path.join(ROOT, 'animator/index.jsx'), publicDir});

export async function renderVideo({publicDir, props, out, onProgress, signal}) {
	const serveUrl = await open(publicDir);
	const cancelSignal = signal && ((cb) => signal.addEventListener('abort', cb));
	const composition = await selectComposition({serveUrl, id: 'Video', inputProps: props, chromiumOptions});
	await renderMedia({serveUrl, composition, inputProps: props, codec: 'h264', crf: 21, outputLocation: out, concurrency: config.renderConcurrency, chromiumOptions, cancelSignal, onProgress: (p) => onProgress?.(p.progress)});
}
export async function renderStills({publicDir, jobs, onProgress}) {
	const serveUrl = await open(publicDir);
	for (const [i, j] of jobs.entries()) {
		onProgress?.(i, jobs.length);
		const composition = await selectComposition({serveUrl, id: j.id || 'Thumb', inputProps: j.props, chromiumOptions});
		await renderStill({serveUrl, composition, inputProps: j.props, output: j.out, frame: j.frame || 0, chromiumOptions});
	}
}
