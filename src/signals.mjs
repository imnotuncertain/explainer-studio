// Measured demand. Numbers come from here, never from an agent's guess.
import {config} from './config.mjs';

const UA = {'user-agent': 'explainer-studio/0.1'};
const get = async (url) => { const r = await fetch(url, {headers: UA, signal: AbortSignal.timeout(15000)}); if (!r.ok) throw new Error(`${new URL(url).hostname} answered ${r.status}`); return r; };
const unxml = (s) => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export function parseTrends(xml) {
	return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, x]) => {
		const tag = (t) => unxml(x.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`))?.[1] || '');
		return {search: tag('title'), traffic: tag('ht:approx_traffic'), headline: tag('ht:news_item_title')};
	});
}
export async function googleTrends() {
	const r = await Promise.allSettled(config.trendRegions.map(async (g) => parseTrends(await (await get(`https://trends.google.com/trending/rss?geo=${g}`)).text()).map((t) => ({region: g, ...t}))));
	return r.flatMap((x) => (x.status === 'fulfilled' ? x.value : []));
}

/** Last 7 days of page views against the 28 days before. growth 2 = twice the usual interest. */
export function growthOf(views) {
	const avg = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
	const recent = views.slice(-7), before = views.slice(-35, -7);
	if (recent.length < 7 || before.length < 14) return null;
	return {perDay: Math.round(avg(recent)), growth: +(avg(recent) / Math.max(1, avg(before))).toFixed(2)};
}
export async function wikipedia(title) {
	const d = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10).replace(/-/g, '');
	try {
		const r = await get(`https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/${encodeURIComponent(title.replace(/ /g, '_'))}/daily/${d(37)}/${d(1)}`);
		return growthOf((await r.json()).items.map((i) => i.views));
	} catch { return null; }
}

/** Optional: with YOUTUBE_API_KEY, finds recent videos that beat their channel's size. */
export async function youtube(query) {
	const key = process.env.YOUTUBE_API_KEY;
	if (!key) return null;
	try {
		const api = async (p, q) => (await get(`https://www.googleapis.com/youtube/v3/${p}?${new URLSearchParams({...q, key})}`)).json();
		const s = await api('search', {part: 'snippet', type: 'video', order: 'viewCount', maxResults: 10, q: query, publishedAfter: new Date(Date.now() - 30 * 864e5).toISOString()});
		if (!s.items?.length) return {videos: 0};
		const v = await api('videos', {part: 'statistics,snippet', id: s.items.map((i) => i.id.videoId).join()});
		const c = await api('channels', {part: 'statistics', id: [...new Set(v.items.map((i) => i.snippet.channelId))].join()});
		const subs = Object.fromEntries(c.items.map((i) => [i.id, +i.statistics.subscriberCount || 0]));
		const top = v.items.map((i) => ({title: i.snippet.title, views: +i.statistics.viewCount || 0, subscribers: subs[i.snippet.channelId]}));
		return {videos: top.length, beatTheirChannel: top.filter((t) => t.subscribers && t.views > t.subscribers).length, top: top.slice(0, 5)};
	} catch { return null; }
}
export const measure = async ({wikipedia: title, topic}) => ({wikipedia: title ? await wikipedia(title) : null, youtube: await youtube(topic)});
