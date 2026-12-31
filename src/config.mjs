import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
/** Lays your own values over the shared ones, so config.local.json only needs what you change. Lists are replaced whole. */
export const over = (a, b) => { const plain = (x) => x && typeof x === 'object' && !Array.isArray(x), r = {...a}; for (const k of Object.keys(b)) r[k] = plain(a[k]) && plain(b[k]) ? over(a[k], b[k]) : b[k]; return r; };
export const config = !process.env.STUDIO_DATA && fs.existsSync(path.join(ROOT, 'config.local.json')) ? over(read('config.json'), read('config.local.json')) : read('config.json');
export const DATA = process.env.STUDIO_DATA || path.join(ROOT, 'data');
if (process.env.PORT) config.port = Number(process.env.PORT);
