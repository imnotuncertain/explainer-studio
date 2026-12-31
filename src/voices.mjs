// npm run voices: the same 30-second script in several voices, saved in data/voices, to choose by ear.
import path from 'node:path';
import {DATA, config} from './config.mjs';
import {run} from './tools.mjs';

const text = 'The most advanced chips on Earth are waiting for a weaver. In twenty twenty-four, one company in Japan, Nittobo, made about ninety percent of the special glass cloth they sit on. Ninety percent. And here is the strange part: the company began by spinning silk, more than a hundred years ago. Nobody planned this. So what happens when the whole world suddenly wants the same piece of fabric?';
const base = {...config.voice, engine: 'qwen'};
const calm = 'A calm, intimate documentary narrator late at night. Low, unhurried, quietly amazed.';
const voices = [
	{...base, name: '1-ryan-engaging', speaker: 'Ryan'},
	{...base, name: '2-ryan-calm', speaker: 'Ryan', style: calm},
	{...base, name: '3-aiden-engaging', speaker: 'Aiden'},
	{...base, name: '4-aiden-calm', speaker: 'Aiden', style: calm},
];
await run('sound', ['audition'], {folder: path.join(DATA, 'voices'), text, pronunciations: {Nittobo: 'Nee-toe-boh'}, voices}, {onLine: (m) => m.name && console.log(m.name, m.seconds + 's', `accuracy ${m.accuracy}`, '\n  heard:', m.heard)});
