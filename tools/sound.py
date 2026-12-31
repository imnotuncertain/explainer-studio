"""Voice, timing and sound. Called by the studio with one JSON job; prints JSON lines.

  sound.py record job.json    speak every beat, process it, align every word, write narration.wav + timeline
  sound.py mix job.json       narration + effects + music -> master, measured
  sound.py audition job.json  the same script in several voices
Everything is timed from the finished recordings, never guessed from the text.
"""
import difflib, hashlib, json, os, re, subprocess, sys, unicodedata, urllib.request
import numpy as np
import soundfile as sf
from scipy.ndimage import maximum_filter1d, uniform_filter1d
from scipy.signal import butter, fftconvolve, resample_poly, sosfilt

SR = 48000
MODELS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "models")
TTS, ALIGN, HEAR = (os.path.join(MODELS, m) for m in ("Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit", "Qwen3-ForcedAligner-0.6B-8bit", "whisper-small.en-mlx"))


def tell(**k):
    print(json.dumps(k), flush=True)


def ffmpeg(*a, data=None):
    import imageio_ffmpeg
    r = subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-hide_banner", "-nostdin" if data is None else "-y", *a], input=data, capture_output=True)
    if r.returncode:
        raise RuntimeError("ffmpeg: " + r.stderr.decode()[-300:])
    return r


def sha(b):
    return hashlib.sha256(b).hexdigest()[:16]


def file_sha(p):
    with open(p, "rb") as f:
        return sha(f.read())


def db(x):
    return 10 ** (x / 20)


# ---------- words ----------
NUM = set("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million billion trillion point percent first second third fourth fifth sixth seventh eighth ninth tenth oh and a".split())


def token(w):
    return "".join(c for c in w if c == "'" or unicodedata.category(c)[0] in "LN")


def tokens(text):
    return [w for w in text.split() if token(w)]


def bare(w):
    return re.sub(r"[^a-z]", "", token(w).lower().replace("'", ""))


def heard_ratio(want, got):
    """How much of the script was really spoken. Numbers are skipped: '2027' and 'twenty twenty-seven' are the same."""
    f = lambda t: [bare(w) for w in re.split(r"[\s\-]+", t) if bare(w) and bare(w) not in NUM and not re.search(r"\d", w)]
    a, b = f(want), f(got)
    if not a:
        return 1.0
    # compare letters, so 'glasscloth' and 'glass cloth' count as equal
    return difflib.SequenceMatcher(None, " ".join(a).replace(" ", ""), " ".join(b).replace(" ", ""), autojunk=False).ratio()


# ---------- processing ----------
def envelope(x, sr, ms=10):
    n = int(sr * ms / 1000)
    k = len(x) // n
    return np.sqrt((x[: k * n].reshape(k, n) ** 2).mean(1) + 1e-12), n


def tidy(x, sr, longest, tail=0.12):
    """Trim the ends and shorten pauses over `longest` seconds. Cuts only in the middle of real silence, never in a word."""
    e, n = envelope(x, sr)
    quiet = e < max(np.percentile(e, 95) * db(-34), 1e-4)
    on = np.where(~quiet)[0]
    if not len(on):
        raise RuntimeError("The voice came out silent")
    a, b = max(0, on[0] - 4), min(len(e), on[-1] + int(tail * 100))
    keep, i, fade = [], a, int(sr * 0.008)
    j = a
    while j < b:
        if quiet[j]:
            k = j
            while k < b and quiet[k]:
                k += 1
            if k < b and (k - j) * 0.01 > longest:
                half = int(longest * 50)
                keep.append((i * n, (j + half) * n))
                i = k - half
            j = k
        else:
            j += 1
    keep.append((i * n, min(len(x), b * n)))
    out = x[keep[0][0]: keep[0][1]].copy()
    ramp = np.linspace(0, 1, fade)
    for s, t in keep[1:]:
        p = x[s:t].copy()
        out[-fade:] = out[-fade:] * (1 - ramp) + p[:fade] * ramp
        out = np.concatenate([out, p[fade:]])
    out[:fade] *= ramp
    out[-fade:] *= ramp[::-1]
    return out


def process(raw, sr, v):
    x = tidy(raw, sr, v["maxPause"], v.get("tail", 0.12))
    r = ffmpeg("-f", "f32le", "-ar", str(sr), "-ac", "1", "-i", "pipe:0", "-af", f"highpass=f=65,atempo={v['tempo']},aresample={SR}", "-f", "f32le", "-ac", "1", "pipe:1", data=x.astype("<f4").tobytes())
    y = np.frombuffer(r.stdout, "<f4").copy()
    e, _ = envelope(y, SR)
    return y * (db(-20) / np.sqrt((e[e > e.max() * 0.1] ** 2).mean()))  # same speaking level for every beat


# ---------- models, loaded once ----------
class Voice:
    def __init__(self, v):
        self.v, self.model, self.aligner = v, None, None

    def speak(self, text, seed):
        if self.v["engine"] == "elevenlabs":
            req = urllib.request.Request(
                f"https://api.elevenlabs.io/v1/text-to-speech/{os.environ['ELEVENLABS_VOICE_ID']}?output_format=pcm_24000",
                json.dumps({"text": text, "model_id": "eleven_multilingual_v2", "seed": seed}).encode(),
                {"xi-api-key": os.environ["ELEVENLABS_API_KEY"], "content-type": "application/json"})
            with urllib.request.urlopen(req, timeout=90) as r:
                return np.frombuffer(r.read(), "<i2").astype(np.float32) / 32768, 24000
        import mlx.core as mx
        if self.model is None:
            from mlx_audio.tts.utils import load_model
            tell(activity="Warming up the voice")
            self.model = load_model(TTS)
        mx.random.seed(seed)
        parts = [np.array(r.audio, dtype=np.float32).reshape(-1) for r in self.model.generate_custom_voice(
            text=text, speaker=self.v["speaker"], language="english", instruct=self.v["style"], temperature=self.v["temperature"],
            max_tokens=int(200 + len(text.split()) * 14))]
        return np.concatenate(parts), self.model.sample_rate

    def hear(self, y):
        import mlx_whisper
        r = mlx_whisper.transcribe(resample_poly(y, 1, 3).astype(np.float32), path_or_hf_repo=HEAR, word_timestamps=True, condition_on_previous_text=False, language="en")
        return r["text"], [w for s in r["segments"] for w in s["words"]]

    def align(self, y, text):
        if self.aligner is None:
            from mlx_audio.stt import load
            self.aligner = load(ALIGN)
        r = self.aligner.generate(audio=resample_poly(y, 1, 3).astype(np.float32), text=text, language="English")
        return [(i.text, float(i.start_time), float(i.end_time)) for i in r]


def number_phrases(ws):
    link, out, i = {"and", "a", "oh"}, [], 0
    num = [bool(re.search(r"\d", w)) or any(p in NUM for p in re.split(r"[\s\-]+", re.sub(r"[^a-z\- ]", "", w.lower())) if p) for w in ws]
    while i < len(ws):
        j = i
        while j < len(ws) and num[j]:
            j += 1
        run = [k for k in range(i, j) if bare(ws[k]) not in link]
        if run:
            out.append((run[0], run[-1]))
        i = max(j, i + 1)
    return out


def check_words(words, heard, length):
    """A word is verified when its time is sane AND a second, independent listener put it in the same place."""
    a, b = [bare(w[0]) for w in words], [bare(w["word"]) for w in heard]
    near, blocks = {}, difflib.SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks()
    for m in blocks:
        for k in range(m.size):
            near[m.a + k] = heard[m.b + k]
    # '390 million' and 'three hundred and ninety million' are one phrase: confirm it as a whole when both start and end agree
    mine, theirs, group = number_phrases([w[0] for w in words]), number_phrases([w["word"] for w in heard]), set()
    if len(mine) == len(theirs):
        for (i, j), (k, n) in zip(mine, theirs):
            if abs(words[i][1] - heard[k]["start"]) < 0.35 and abs(words[j][2] - heard[n]["end"]) < 0.35:
                group |= set(range(i, j + 1))
    ok = []
    for i, (_, s, e) in enumerate(words):
        sane = 0 <= s <= e <= length + 0.1 and (i == 0 or s >= words[i - 1][1] - 0.02) and (i + 1 == len(words) or e <= words[i + 1][1] + 0.05) and e - s < 2
        ok.append(bool(sane and (i in group or (i in near and abs(near[i]["start"] - s) < 0.35))))
    return ok


def pronounce(text, table):
    for k, v in table.items():
        text = re.sub(rf"(?<!\w){re.escape(k)}(?!\w)", lambda _: v, text)
    return text


def names_missed(names, got):
    """How many names a listener would not have written down as that name."""
    run = "".join(bare(w) for w in got.split())
    return sum(bare("".join(n.split())) not in run for n in names)


def record_beat(voice, lines, folder, table):
    v = voice.v
    respelled = [pronounce(l, table) for l in lines]
    names = [k for k in table if any(pronounce(l, {k: table[k]}) != l for l in lines)]
    # with a respelled name the plain spelling competes, because a respelling can also make it worse
    ways = [respelled, lines] if names else [respelled]
    key = sha(json.dumps([" ".join(respelled), v] + ([names, "names heard"] if names else []), sort_keys=True).encode())
    raw_f, proc_f, meta_f = (os.path.join(folder, d, key + x) for d, x in (("raw", ".wav"), ("processed", ".wav"), ("processed", ".json")))
    if all(os.path.exists(p) for p in (raw_f, proc_f, meta_f)):
        m = json.load(open(meta_f))
        if m["rawHash"] == file_sha(raw_f) and m["processedHash"] == file_sha(proc_f):
            return m, proc_f
    best, pace, said = None, v.get("pace"), sum(len(l.split()) for l in lines)
    for go in range(5 if pace else 4 if names else 3):  # a take where words were skipped or garbled is recorded again
        spoken = ways[go % len(ways)]
        text = " ".join(spoken)
        raw, sr = voice.speak(text, v["seed"] + go // len(ways))
        try:
            y = process(raw, sr, v)
        except RuntimeError:
            continue
        slow = 0
        if pace:  # some takes drag: speed up a little at most, and otherwise record again
            now = said / (len(y) / SR)
            k = min(1.15, max(0.92, pace / now))
            if abs(k - 1) > 0.02:
                r = ffmpeg("-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "pipe:0", "-af", f"atempo={k:.4f}", "-f", "f32le", "-ac", "1", "pipe:1", data=y.astype("<f4").tobytes())
                y = np.frombuffer(r.stdout, "<f4").copy()
            slow = max(0, round(1 - said / (len(y) / SR) / pace, 2) - 0.05)
        got, heard = voice.hear(y)
        missed = names_missed(names, got)
        ratio = heard_ratio(text, got)
        rank = (-missed, min(ratio, 0.94), -slow, ratio)
        if best is None or rank > best[0]:
            best = (rank, raw, sr, y, heard, got, go, spoken)
        if not missed and ratio >= 0.94 and not slow:
            break
    if best is None:
        raise RuntimeError(f"The voice could not say: {' '.join(lines)[:80]}")
    (missed, _, _, score), raw, sr, y, heard, got, go, spoken = best
    text = " ".join(spoken)
    sf.write(raw_f, raw, sr, subtype="PCM_24")
    sf.write(proc_f, y, SR, subtype="PCM_24")
    al = voice.align(y, text)
    ok = check_words(al, heard, len(y) / SR)
    counts = [len(tokens(s)) for s in spoken]
    matched = sum(counts) == len(al)
    out, i = [], 0
    for line, say, n in zip(lines, spoken, counts):
        orig = tokens(line)
        part = al[i:i + n] if matched else []
        out.append({"text": line, "start": part[0][1] if part else None, "end": part[-1][2] if part else None,
                    "words": [{"w": orig[k] if len(orig) == n else w, "start": round(s, 3), "end": round(e, 3), "ok": ok[i + k]} for k, (w, s, e) in enumerate(part)]})
        i += n
    if not matched:  # honest fallback: only the beat's own edges are known
        out = [{"text": " ".join(lines), "start": 0.0, "end": len(y) / SR, "words": []}]
    m = {"key": key, "lines": out, "length": len(y) / SR, "heard": got.strip(), "accuracy": round(score, 3), "take": go + 1, "namesMissed": -missed,
         "verified": round(sum(ok) / len(ok), 3) if ok and matched else 0.0, "rawHash": file_sha(raw_f), "processedHash": file_sha(proc_f)}
    json.dump(m, open(meta_f, "w"))
    return m, proc_f


def record(job):
    folder = job["folder"]
    for d in ("raw", "processed"):
        os.makedirs(os.path.join(folder, d), exist_ok=True)
    voice = Voice(job["voice"])
    if job.get("oneTake"):
        return record_one_take(job, voice, folder)
    fps, t, parts, beats = job["fps"], job["lead"], [], []
    for i, b in enumerate(job["beats"]):
        tell(activity=b["lines"][0], progress=i / len(job["beats"]))
        last = i == len(job["beats"]) - 1
        if last:  # the closing line: slower, after a silence, and never clipped
            v = voice.v
            voice.v = {**v, "tempo": round(v["tempo"] * job["ending"]["tempo"], 3), "tail": 0.3, "style": v["style"] + " This is the very last line of the film: slow down and let it settle, with a calm, final falling tone."}
        m, f = record_beat(voice, b["lines"], folder, job["pronunciations"])
        t += max(b.get("pause", 0), job["ending"]["pause"] if last else 0) if i else 0
        y, _ = sf.read(f, dtype="float32")
        at = round(t * SR)
        parts.append((at, y))
        s0 = at / SR
        lines = [{**l, "start": round(s0 + l["start"], 3), "end": round(s0 + l["end"], 3), "words": [{**w, "start": round(s0 + w["start"], 3), "end": round(s0 + w["end"], 3)} for w in l["words"]]} for l in m["lines"]]
        beats.append({"start": 0 if i == 0 else s0, "speech": [round(s0, 3), round(s0 + m["length"], 3)], "sample": at, "lines": lines,
                      **{k: m[k] for k in ("accuracy", "verified", "take", "heard", "rawHash", "processedHash")}})
        t = s0 + m["length"] + job["gap"]
    end = t - job["gap"]
    for i, b in enumerate(beats):  # shots start on whole frames, a touch before the voice
        b["start"] = 0 if i == 0 else round((b["start"] - 0.2) * fps) / fps
    for i, b in enumerate(beats):
        b["end"] = beats[i + 1]["start"] if i + 1 < len(beats) else round((end + job["ending"]["hold"]) * fps) / fps
        b["startFrame"], b["endFrame"] = round(b["start"] * fps), round(b["end"] * fps)
    duration = round((end + job["ending"]["hold"] + job["outro"]) * fps) / fps
    x = np.zeros(round(duration * SR), np.float32)
    for at, y in parts:
        x[at:at + len(y)] += y
    sf.write(job["out"], x, SR, subtype="PCM_24")
    tell(result={"fps": fps, "sampleRate": SR, "duration": duration, "speechEnd": round(end, 3), "beats": beats, "narrationHash": file_sha(job["out"])})


def slow_ending(y, m, ending):
    """The last line of a single take: a short silence before it, then spoken slower. Pitch stays the same."""
    if len(m["lines"]) < 2:
        return y, m
    before, line = m["lines"][-2]["words"][-1]["end"], m["lines"][-1]
    a, b = int(max(0, before - 0.02) * SR), int((line["words"][0]["start"] + 0.02) * SR)
    e, n = envelope(y[a:b], SR, 5) if b - a > SR // 50 else (np.ones(1), 0)
    cut = a + int(np.argmin(e)) * n + n // 2 if n else b  # the quietest moment between the two sentences
    head, tail = y[:cut].copy(), y[cut:]
    r = ffmpeg("-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "pipe:0", "-af", f"atempo={ending['tempo']}", "-f", "f32le", "-ac", "1", "pipe:1", data=tail.astype("<f4").tobytes())
    slow, k = np.frombuffer(r.stdout, "<f4").copy(), int(0.01 * SR)
    head[-k:] *= np.linspace(1, 0, k)
    slow[:k] *= np.linspace(0, 1, k)
    slow[-k:] *= np.linspace(1, 0, k)
    out = np.concatenate([head, np.zeros(int(ending["pause"] * SR), np.float32), slow])
    move = lambda t: round((cut / SR) + ending["pause"] + max(0, t - cut / SR) / ending["tempo"], 3)
    last = {**line, "start": move(line["start"]), "end": move(line["end"]), "words": [{**w, "start": move(w["start"]), "end": move(w["end"])} for w in line["words"]]}
    return out, {**m, "lines": m["lines"][:-1] + [last], "length": len(out) / SR}


def record_one_take(job, voice, folder):
    """A reel is spoken in one breath. The beats are cut out of that single take, at the silence or gap between two words."""
    fps, texts = job["fps"], [b["lines"][0] for b in job["beats"]]
    tell(activity="Recording the reel in one take", progress=0.2)
    voice.v = {**voice.v, "tail": 0.3}
    m, f = record_beat(voice, texts, folder, job["pronunciations"])
    if len(m["lines"]) != len(texts) or not all(l["words"] for l in m["lines"]):
        raise RuntimeError("The words of this take could not be timed. Press Try again.")
    y, _ = sf.read(f, dtype="float32")
    y, m = slow_ending(y, m, job["ending"])
    at = round(job["lead"] * SR)
    s0 = at / SR
    beats = []
    for l in m["lines"]:
        words = [{**w, "start": round(s0 + w["start"], 3), "end": round(s0 + w["end"], 3)} for w in l["words"]]
        beats.append({"speech": [words[0]["start"], words[-1]["end"]], "sample": round(words[0]["start"] * SR), "lines": [{"text": l["text"], "start": words[0]["start"], "end": words[-1]["end"], "words": words}],
                      "verified": round(sum(w["ok"] for w in words) / len(words), 3), **{k: m[k] for k in ("accuracy", "take", "heard", "rawHash", "processedHash")}})
    duration = round((s0 + m["length"] + job["ending"]["hold"]) * fps) / fps
    for i, b in enumerate(beats):
        b["start"] = 0 if i == 0 else round(max(beats[i - 1]["speech"][1], b["speech"][0] - 0.12) * fps) / fps
    for i, b in enumerate(beats):
        b["end"] = beats[i + 1]["start"] if i + 1 < len(beats) else duration
        b["startFrame"], b["endFrame"] = round(b["start"] * fps), round(b["end"] * fps)
    x = np.zeros(max(round(duration * SR), at + len(y)), np.float32)
    x[at:at + len(y)] += y
    sf.write(job["out"], x[:round(duration * SR)], SR, subtype="PCM_24")
    tell(result={"fps": fps, "sampleRate": SR, "duration": duration, "speechEnd": round(s0 + m["length"], 3), "beats": beats, "narrationHash": file_sha(job["out"])})


# ---------- music, composed here so the channel owns it ----------
MOODS = {  # chord roots as semitones from A1, brightness, plucked notes per bar, pulse
    "mystery": ([[0, 7, 12, 15, 22], [-4, 8, 12, 15, 19], [-2, 5, 10, 14, 17], [0, 7, 12, 14, 19]], 900, 2, 0.0),
    "tension": ([[0, 7, 12, 13, 19], [0, 6, 12, 15, 18], [-4, 3, 8, 12, 15], [-5, 7, 11, 14, 19]], 700, 4, 0.7),
    "wonder": ([[-4, 8, 12, 15, 19], [3, 10, 15, 19, 22], [-2, 10, 14, 17, 22], [-4, 8, 15, 19, 24]], 1700, 4, 0.15),
    "drive": ([[0, 7, 12, 15, 19], [-4, 8, 12, 15, 20], [3, 10, 15, 19, 22], [-2, 10, 14, 17, 22]], 1400, 8, 0.8),
    "hope": ([[3, 10, 15, 19, 22], [-2, 10, 14, 17, 22], [0, 7, 12, 15, 19], [-4, 8, 12, 15, 19]], 1900, 4, 0.2),
    "calm": ([[-4, 8, 12, 15, 19], [0, 7, 12, 15, 22], [3, 10, 15, 19, 22], [-2, 5, 10, 14, 17]], 1100, 1, 0.0),
}


def groove(seconds, seed):
    """An upbeat little beat of our own for reels, 120 to the minute."""
    r, n = np.random.default_rng(seed), int(seconds * SR)
    x = np.zeros((2, n + SR * 2))
    def put(w, t, gain, pan=0.0):
        i = int(t * SR)
        if i < n:
            for ch, g in ((0, 1 - max(0, pan)), (1, 1 + min(0, pan))):
                x[ch, i:i + len(w)] += w * gain * g
    t = np.arange(int(0.3 * SR)) / SR
    kick = np.sin(2 * np.pi * (48 * t + 9 * (1 - np.exp(-t * 30)))) * np.exp(-t * 13)
    t2 = np.arange(int(0.13 * SR)) / SR
    noise = lambda decay: np.diff(r.standard_normal(len(t2) + 1)) * np.exp(-t2 * decay)
    hat, clap = noise(70), noise(32)
    def tone(f, d, decay):
        q = np.arange(int(d * SR)) / SR
        return (np.sin(2 * np.pi * f * q) + 0.4 * np.sin(4 * np.pi * f * q) + 0.2 * np.sin(6 * np.pi * f * q)) * np.minimum(1, q * 200) * np.exp(-q * decay)
    roots, scale = [55, 55, 65.4, 49], [4, 4.5, 6, 6.75, 8]
    for b in range(int(np.ceil(seconds / 0.5))):
        at, f = b * 0.5, roots[(b // 4) % 4]
        rest = b % 32 in (30, 31)  # a breath every sixteen seconds
        if not rest:
            put(kick, at, 0.5)
        put(hat, at + 0.25, 0.05, 0.3)
        if b % 2:
            put(clap, at, 0.09, -0.2)
        for o, k in ((0, 1), (0.25, 2), (0.375, 1)):
            put(tone(f * k, 0.22, 5), at + o, 0.0 if rest else 0.16)
        if b >= 8 and r.random() < 0.6:
            put(tone(f * scale[r.integers(5)], 0.3, 11), at + 0.25 * r.integers(2), 0.05, float(r.uniform(-0.5, 0.5)))
    x = sosfilt(butter(2, 38, "high", fs=SR, output="sos"), x[:, :n], axis=1)
    return x / (np.sqrt((x ** 2).mean()) + 1e-9)


def compose(mood, seconds, seed):
    if mood == "groove":
        return groove(seconds, seed)
    chords, bright, notes, pulse = MOODS.get(mood, MOODS["mystery"])
    r, n, bar = np.random.default_rng(seed), int(seconds * SR), 6.0
    L, R = np.zeros(n + SR * 8), np.zeros(n + SR * 8)
    hz = lambda s: 55 * 2 ** (s / 12)
    for b in range(int(np.ceil(seconds / bar))):
        c, at = chords[b % 4], int(b * bar * SR)
        t = np.arange(int((bar + 2.5) * SR)) / SR
        env = np.minimum(1, t / 2.2) * np.clip((bar + 2.5 - t) / 2.5, 0, 1)
        for k, s in enumerate(c):
            for ch, det in ((L, 0.9985), (R, 1.0015)):
                f, ph = hz(s) * det, r.random() * 6.28
                w = sum(np.sin(2 * np.pi * f * h * t + ph * h) / h ** 1.5 for h in range(1, 7) if f * h < bright * 2.2)
                e = at + len(t)
                if at < len(ch):
                    ch[at:min(e, len(ch))] += (w * env * (0.5 if k == 0 else 0.26) * (1 + 0.15 * np.sin(2 * np.pi * 0.13 * t + k)))[: max(0, len(ch) - at)]
        for q in range(notes):
            if r.random() < 0.8:
                s, p = c[1 + r.integers(len(c) - 1)] + 12 * r.integers(1, 3), r.random()
                tt = np.arange(int(2.4 * SR)) / SR
                w = np.sin(2 * np.pi * hz(s) * tt + 1.4 * np.exp(-tt * 9) * np.sin(4 * np.pi * hz(s) * tt)) * np.exp(-tt * 2.4) * 0.2 * np.minimum(1, tt * 300)
                i = at + int(q * bar / notes * SR)
                for ch, g in ((L, 1 - p * 0.6), (R, 0.4 + p * 0.6)):
                    if i < len(ch):
                        ch[i:i + len(w)] += (w * g)[: len(ch) - i]
        if pulse:
            for q in range(8):
                tt = np.arange(int(0.5 * SR)) / SR
                w = np.sin(2 * np.pi * (hz(c[0]) * tt + 6 * (1 - np.exp(-tt * 30)) / 30)) * np.exp(-tt * 8) * np.minimum(1, tt * 200) * pulse * (0.55 if q % 2 else 0.8)
                i = at + int(q * bar / 8 * SR)
                for ch in (L, R):
                    if i < len(ch):
                        ch[i:i + len(w)] += w[: len(ch) - i]
    tail = np.arange(int(2.8 * SR)) / SR
    out = []
    for ch in (L, R):
        ir = r.standard_normal(len(tail)) * np.exp(-tail * 2.1)
        ir = sosfilt(butter(2, [180, 3800], "band", fs=SR, output="sos"), ir)
        ir /= np.sqrt((ir ** 2).sum())
        out.append((ch + 0.55 * fftconvolve(ch, ir)[: len(ch)])[:n])
    x = sosfilt(butter(2, 45, "high", fs=SR, output="sos"), np.stack(out), axis=1)
    return x / (np.sqrt((x ** 2).mean()) + 1e-9)


def load_stereo(path):
    r = ffmpeg("-i", path, "-f", "f32le", "-ac", "2", "-ar", str(SR), "pipe:1")
    return np.frombuffer(r.stdout, "<f4").reshape(-1, 2).T.copy()


def lufs(x):
    import pyloudnorm
    return pyloudnorm.Meter(SR).integrated_loudness(x.T)


def limit(x, ceiling):
    """Look-ahead limiter working on 4x oversampled peaks, so the ceiling holds between samples too."""
    pk = np.abs(resample_poly(x, 4, 1, axis=1)).max(0)
    pk = pk[: x.shape[1] * 4].reshape(-1, 4).max(1)
    need = np.minimum(1, ceiling / np.maximum(maximum_filter1d(pk, 481), 1e-9))
    return x * np.minimum(uniform_filter1d(need, 241), ceiling / np.maximum(pk, ceiling))


def measure(path):
    import re as _r
    t = ffmpeg("-i", path, "-af", "ebur128=peak=true", "-f", "null", "-").stderr.decode()
    t = t[t.rindex("Summary:"):]
    g = lambda k: float(_r.search(k + r":\s+(-?[\d.]+|-inf)", t).group(1))
    return {"lufs": g("I"), "truePeak": g("Peak"), "range": g("LRA")}


def mix(job):
    if file_sha(job["narration"]) != job["narrationHash"]:
        raise RuntimeError("The narration changed after it was timed. Record it again.")
    d, _ = sf.read(job["narration"], dtype="float32")
    n = len(d)
    voice = np.stack([d, d]).astype(np.float64)
    voice *= db(-16 - lufs(voice))
    tell(activity="Composing the music", progress=0.15)
    speaking = np.zeros(n)
    for a, b in job["speech"]:
        speaking[int((a - 0.15) * SR if a > 0.15 else 0): int((b + 0.25) * SR)] = 1
    speaking = uniform_filter1d(speaking, int(0.5 * SR))
    music, fade = np.zeros((2, n)), int(1.5 * SR)
    for k, act in enumerate(job["acts"]):
        a, b = int(act["start"] * SR), min(n, int(act["end"] * SR) + fade)
        if act.get("file"):
            m = load_stereo(act["file"])
            m = np.tile(m, (1, int(np.ceil((b - a) / m.shape[1]))))[:, : b - a]
            m /= np.sqrt((m ** 2).mean()) + 1e-9
        else:
            m = compose(act["mood"], (b - a) / SR, 11 + k)[:, : b - a]
        g = np.ones(m.shape[1])
        q = min(fade, len(g) // 2)
        g[:q] = np.sin(np.linspace(0, np.pi / 2, q))
        g[-q:] *= np.cos(np.linspace(0, np.pi / 2, q))
        music[:, a:a + m.shape[1]] += m * g
        tell(activity=f"Composing the music: {act['mood']}", progress=0.15 + 0.4 * (k + 1) / len(job["acts"]))
    for s in job["silences"]:  # deliberate silence: the music steps back completely
        w = np.ones(n)
        w[int(s[0] * SR): int(s[1] * SR)] = 0
        music *= uniform_filter1d(w, int(0.3 * SR))
    v = lufs(voice)
    music *= db(v - job["musicBelow"] - lufs(music)) * (1 + (db(job["duck"]) - 1) * (1 - speaking))
    tell(activity="Placing the sound effects", progress=0.65)
    fx, peak = np.zeros((2, n)), np.abs(voice).max()
    for c in job["cues"]:
        s = load_stereo(c["file"])
        s = s * peak * db(-c["below"]) / (np.abs(s).max() + 1e-9)
        a = round(c["at"] * SR) - int(np.argmax(np.abs(s).max(0)) if c.get("hit") else 0)
        if a < 0:
            s, a = s[:, -a:], 0
        s = s[:, : max(0, n - a)]
        fx[:, a:a + s.shape[1]] += s
    x = voice + music + fx
    fi, fo = int(0.02 * SR), int(1.6 * SR)
    x[:, :fi] *= np.linspace(0, 1, fi)
    x[:, -fo:] *= np.linspace(1, 0, fo) ** 1.5
    tell(activity="Mastering", progress=0.8)
    for _ in range(3):
        x = limit(x * db(-14 - lufs(x)), db(-1.6))
    sf.write(job["out"], x.T, SR, subtype="PCM_16")
    tell(result={**measure(job["out"]), "musicBelow": job["musicBelow"], "effects": len(job["cues"]), "hash": file_sha(job["out"])})


def audition(job):
    os.makedirs(job["folder"], exist_ok=True)
    voice = Voice({})
    for i, v in enumerate(job["voices"]):
        tell(activity=v["speaker"], progress=i / len(job["voices"]))
        voice.v = v
        raw, sr = voice.speak(pronounce(job["text"], job["pronunciations"]), v["seed"])
        y = process(raw, sr, v)
        got, _ = voice.hear(y)
        sf.write(os.path.join(job["folder"], v["name"] + ".wav"), y * db(4), SR, subtype="PCM_16")
        tell(name=v["name"], seconds=round(len(y) / SR, 1), accuracy=round(heard_ratio(job["text"], got), 3), heard=got.strip())
    tell(result={})


if __name__ == "__main__":
    try:
        {"record": record, "mix": mix, "audition": audition}[sys.argv[1]](json.load(open(sys.argv[2])))
    except Exception as e:
        import traceback
        traceback.print_exc()
        tell(error=str(e)[:400])
        sys.exit(1)
