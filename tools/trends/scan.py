"""Which recent posts beat their own account's usual numbers? Prints one JSON object.

  scan.py instagram:nasa tiktok:nasa youtube:kurzgesagt

Uses the reviewed, pinned Open Social Research Skills package. Public pages only: no login, no cookies, no keys.
"""
import datetime, json, os, sys
for k in ("SOCIALFETCH_COOKIES_FROM_BROWSER", "SOCIALFETCH_IG_SESSION_USER", "META_ACCESS_TOKEN", "IMPERSONATE_API_KEY"):
    os.environ.pop(k, None)
os.environ.update(NETRC=os.devnull, YTDLP_NO_PLUGINS="1", DENO_NO_UPDATE_CHECK="1")
from socialfetch.analysis import analyze
from socialfetch.backends import instagram, tiktok, youtube
from socialfetch.errors import SocialFetchError
from socialfetch.net import HttpClient

http, out = HttpClient(), []
for arg in sys.argv[1:]:
    site, _, name = arg.partition(":")
    try:
        # Instagram answers its quick route with "not found" for accounts that exist, so go straight to the public page.
        b = (instagram._fetch_with_instaloader(name.lower(), 12, None, http) if site == "instagram"
             else tiktok.fetch_profile(name, http=http, posts=20) if site == "tiktok"
             else youtube.fetch_channel(name, limit=20, shorts=True, http=http))
        # Pinned posts can be years old: judge only what is recent (YouTube lists Shorts without dates, newest first).
        since = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=90)).isoformat()
        b.posts = [p for p in b.posts if not p.timestamp or str(p.timestamp) >= since]
        a = analyze(b, keywords=[])
        out.append({"account": arg, "followers": b.profile.followers if b.profile else None, "posts": len(b.posts), "baselines": a["outliers"]["baselines"],
                    "outliers": [{k: o.get(k) for k in ("url", "timestamp", "metric", "value", "lift", "caption_start")} for o in a["outliers"]["outliers"][:4]]})
    except SocialFetchError as e:
        out.append({"account": arg, "error": e.code, "message": e.message[:200]})
print(json.dumps(out, ensure_ascii=False, indent=1))
