"""Downloads the voice and image models in small checked pieces. Safe to stop and run again.   python3 tools/download.py [voice|image]"""
import concurrent.futures as cf, hashlib, json, os, sys, time, urllib.request

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "models")
MODELS = {"voice": ["mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit", "mlx-community/whisper-small.en-mlx", "mlx-community/Qwen3-ForcedAligner-0.6B-8bit"], "image": ["filipstrand/Z-Image-Turbo-mflux-4bit"]}
PIECE = 4 << 20


def get(url, a=None, b=None):
    for go in range(400):
        try:
            h = {"user-agent": "studio-downloader"}
            if a is not None:
                h["range"] = f"bytes={a}-{b}"
            with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=25) as r:
                d = r.read()
            if a is None or len(d) == b - a + 1:
                return d
        except Exception:
            pass
        time.sleep(min(10, 1 + go * 0.5))
    raise SystemExit("No connection: run this again later")


def fetch(repo, f):
    out = os.path.join(ROOT, repo.split("/")[1], f["rfilename"])
    size, sha = f["size"], (f.get("lfs") or {}).get("sha256")
    if os.path.exists(out) and os.path.getsize(out) == size:
        return
    os.makedirs(os.path.dirname(out), exist_ok=True)
    url = f"https://huggingface.co/{repo}/resolve/main/{f['rfilename']}"
    part, note = out + ".part", out + ".pieces"
    done = set(json.load(open(note))) if os.path.exists(note) and os.path.exists(part) else set()
    if os.path.exists(note + '8'):
        done |= {a + PIECE for a in done}; os.remove(note + '8')
    if not os.path.exists(part):
        open(part, "wb").truncate(size)
    todo = [a for a in range(0, size, PIECE) if a not in done]
    with open(part, "r+b") as w, cf.ThreadPoolExecutor(8) as ex:
        jobs = {ex.submit(get, url, a, min(size, a + PIECE) - 1): a for a in todo}
        for j in cf.as_completed(jobs):
            w.seek(jobs[j]); w.write(j.result()); w.flush()
            done.add(jobs[j])
            json.dump(sorted(done), open(note, "w"))
            print(f"{repo.split('/')[1]}/{f['rfilename']} {len(done) * PIECE / 1e6:.0f} of {size / 1e6:.0f} MB", flush=True)
    if sha:
        h = hashlib.sha256()
        with open(part, "rb") as r:
            while b := r.read(1 << 22):
                h.update(b)
        if h.hexdigest() != sha:
            os.remove(part); os.remove(note)
            raise SystemExit(f"{f['rfilename']} arrived damaged: run this again")
    os.replace(part, out)
    if os.path.exists(note):
        os.remove(note)


for kind in sys.argv[1:] or MODELS:
    for repo in MODELS[kind]:
        for f in json.loads(get(f"https://huggingface.co/api/models/{repo}?blobs=true"))["siblings"]:
            if f.get("size") and not f["rfilename"].endswith((".md", ".jpg", ".png", ".gitattributes")):
                fetch(repo, f)
    print(kind.upper(), "READY", flush=True)
