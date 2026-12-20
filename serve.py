#!/usr/bin/env python3
"""Local prototype server for autonuity.ai. Python 3.9+, nothing to install.

  python3 serve.py            build, serve http://127.0.0.1:4173 and rebuild when files change
  python3 serve.py --port 8000

What it adds to the static site, for the prototype only:
- POST /api/forms/<form>   validates with the same rules as the production function, applies the
                           spam checks, and stores the submission in data/submissions.sqlite3
                           (a local moderation queue). Nothing is emailed or sent anywhere.
                           No form records into the early interest registry any more: it was the
                           Global Summit's list and closed when the summit was retired (docs/28).
- /api/registry/unsubscribe  the registry's unsubscribe pages, as in production: leaving still works.
- /summit and below        retired addresses (worker/retired.json): 410 Gone with a page that says what
                           changed and where to go, as the Worker answers them.
- /api/academy/*           AUTONUITY Academy's records, run by the production Academy code under Node.js
                           (tools/academy_server.mjs on 127.0.0.1:4175, started here). Records go to
                           data/academy.sqlite3; certificate emails go to data/outbox/ and are never sent.
- /api/enquiries           workshop requests (workshop.enquiry.v1, docs/28), run by the production request code
                           in the same Node server: saved in data/academy.sqlite3, marked "local". Nothing is
                           emailed or passed on; tools/enquiries_admin.mjs lists and exports them.
- /_review/                the moderation queue: read, approve, decline or mark spam; /_review/registry
                           lists the local registry (entries made before it closed).
It listens on 127.0.0.1 only, so nothing is reachable from other devices. Everything in data/ is readable by
this Mac's user only.
"""
from __future__ import annotations

import argparse
import hashlib
import html
import json
import os
import secrets
import sqlite3
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import parse_qs, unquote, urlsplit

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from generator import forms as formlib  # noqa: E402
from generator import registry as reglib  # noqa: E402

DIST = ROOT / "dist"
DATA = ROOT / "data"
DB_PATH = DATA / "submissions.sqlite3"
REGISTRY_PATH = DATA / "registry.sqlite3"
RETIRED_PATH = ROOT / "worker" / "retired.json"
WATCH = [ROOT / "content", ROOT / "static", ROOT / "generator"]
MAX_BODY = 64 * 1024
RATE_LIMIT = (5, 600)  # five submissions per form, per visitor, per ten minutes
ACADEMY_PORT = int(os.environ.get("ACADEMY_PORT", 4175))
# Workshop requests (workshop.enquiry.v1, docs/28): answered by the production code in the local Node server, saved on
# this computer only and marked "local".
ENQUIRY_PATHS = ("/api/enquiries", "/api/enquiries/")
NODE_CANDIDATES = [Path.home() / ".autonuity-website-tools" / "node" / "bin" / "node"]
_rate: Dict[Tuple[str, str], List[float]] = {}
_lock = threading.Lock()


# ---------------------------------------------------------------- storage
def db() -> sqlite3.Connection:
    DATA.mkdir(exist_ok=True)
    if not DB_PATH.exists():
        os.close(os.open(DB_PATH, os.O_CREAT | os.O_WRONLY, 0o600))
    os.chmod(DB_PATH, 0o600)  # personal information: this Mac's user only
    conn = sqlite3.connect(DB_PATH)
    conn.execute("""CREATE TABLE IF NOT EXISTS submissions (
        id TEXT PRIMARY KEY, form TEXT NOT NULL, created TEXT NOT NULL, ip_hash TEXT,
        status TEXT NOT NULL DEFAULT 'new', spam_signals TEXT, payload TEXT NOT NULL, reviewed TEXT)""")
    return conn


def salt() -> bytes:
    path = DATA / ".salt"
    DATA.mkdir(exist_ok=True)
    if not path.exists():
        path.write_bytes(secrets.token_bytes(32))
        os.chmod(path, 0o600)
    return path.read_bytes()


def registry_secret() -> str:
    """The local stand-in for production's UNSUBSCRIBE_KEY secret: random, made once, this user only."""
    path = DATA / ".registry-key"
    DATA.mkdir(exist_ok=True)
    if not path.exists():
        path.write_text(secrets.token_hex(32), encoding="ascii")
        os.chmod(path, 0o600)
    return path.read_text(encoding="ascii").strip()


def load_site() -> Dict[str, Any]:
    with (ROOT / "content" / "site.json").open(encoding="utf-8") as fh:
        return json.load(fh)


def ip_hash(ip: str) -> str:
    return hashlib.sha256(salt() + ip.encode()).hexdigest()[:16]


def load_forms() -> Dict[str, Any]:
    with (ROOT / "content" / "forms.json").open(encoding="utf-8") as fh:
        return json.load(fh)


def now() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


# ---------------------------------------------------------------- build + watch
def run_build() -> None:
    result = subprocess.run([sys.executable, str(ROOT / "build.py"), "--quiet"], cwd=ROOT,
                            capture_output=True, text=True)
    out = (result.stdout + result.stderr).strip()
    print(f"[{time.strftime('%H:%M:%S')}] {out}", flush=True)


def snapshot() -> Dict[str, float]:
    stamps: Dict[str, float] = {}
    for base in WATCH:
        for path in base.rglob("*"):
            if path.is_file() and "__pycache__" not in path.parts and not path.name.startswith("."):
                stamps[str(path)] = path.stat().st_mtime
    return stamps


def watch() -> None:
    last = snapshot()
    while True:
        time.sleep(0.8)
        current = snapshot()
        if current != last:
            last = current
            run_build()


# ---------------------------------------------------------------- headers
def security_headers() -> List[Tuple[str, str]]:
    """The production headers from dist/_headers, minus the two that only make sense over HTTPS."""
    headers: List[Tuple[str, str]] = []
    try:
        lines = (DIST / "_headers").read_text(encoding="utf-8").splitlines()
    except OSError:
        return headers
    in_global = False
    for line in lines:
        if not line.strip() or line.startswith("#"):
            in_global = False if not line.strip() else in_global
            continue
        if not line.startswith(" "):
            in_global = line.strip() == "/*"
            continue
        if in_global and ":" in line:
            name, value = line.strip().split(":", 1)
            value = value.strip()
            if name == "Strict-Transport-Security":
                continue
            if name == "Content-Security-Policy":
                value = "; ".join(p for p in value.split("; ") if p != "upgrade-insecure-requests")
            headers.append((name, value))
    return headers


REDIRECTS: Dict[str, str] = {}


def load_redirects() -> None:
    REDIRECTS.clear()
    try:
        for line in (DIST / "_redirects").read_text(encoding="utf-8").splitlines():
            parts = line.split()
            if len(parts) >= 2 and not line.startswith("#"):
                REDIRECTS[parts[0]] = parts[1]
    except OSError:
        pass


# ---------------------------------------------------------------- review page
STATUS_LABELS = {"new": ("New", "live"), "approved": ("Approved", "ok"), "declined": ("Declined", "plan"),
                 "spam": ("Spam", "draft"), "archived": ("Archived", "plain")}


def review_page(status_filter: Optional[str]) -> str:
    forms = load_forms()["forms"]
    conn = db()
    if status_filter in STATUS_LABELS:
        rows = conn.execute("SELECT id, form, created, status, spam_signals, payload FROM submissions WHERE status = ? "
                            "ORDER BY created DESC", (status_filter,)).fetchall()
    else:
        rows = conn.execute("SELECT id, form, created, status, spam_signals, payload FROM submissions "
                            "ORDER BY created DESC LIMIT 200").fetchall()
    counts = dict(conn.execute("SELECT status, COUNT(*) FROM submissions GROUP BY status").fetchall())
    conn.close()
    esc = html.escape
    tabs = ['<a class="topic-chip" href="/_review/"' + (' aria-pressed="true"' if not status_filter else "") + ">All</a>"]
    for key, (label, _) in STATUS_LABELS.items():
        pressed = ' aria-pressed="true"' if status_filter == key else ""
        tabs.append(f'<a class="topic-chip" href="/_review/?status={key}"{pressed}>{label} ({counts.get(key, 0)})</a>')
    body_rows = []
    for sid, form_id, created, status, spam, payload in rows:
        data = json.loads(payload)
        title = forms.get(form_id, {}).get("title", form_id)
        labels = {f["name"]: f.get("label", f["name"]) for f in forms.get(form_id, {}).get("fields", [])}

        def shown(v: Any) -> str:
            if isinstance(v, bool):
                return "Yes" if v else "No"
            return ", ".join(v) if isinstance(v, list) else str(v)

        fields = "".join(f"<dt>{esc(labels.get(k, k))}</dt><dd>{esc(shown(v))}</dd>" for k, v in data.items())
        label, kind = STATUS_LABELS.get(status, (status, "plain"))
        spam_html = f'<p class="small" role="note">Spam signals: {esc(spam)}</p>' if spam else ""
        buttons = "".join(
            f'<form method="post" action="/_review/{esc(sid)}/{action}"><button class="btn btn-ghost btn-sm" type="submit">{verb}</button></form>'
            for action, verb in (("approved", "Approve"), ("declined", "Decline"), ("spam", "Mark spam"), ("archived", "Archive"))
            if action != status)
        body_rows.append(
            f'<article class="card"><p class="card-meta">{esc(title)}<span class="sep"></span>{esc(created)}</p>'
            f'<h3>{esc(sid)} <span class="chip chip--{kind}">{label}</span></h3>{spam_html}'
            f'<dl class="kv">{fields.replace("<dt>", "<div><dt>").replace("</dd>", "</dd></div>")}</dl>'
            f'<div class="actions">{buttons}</div></article>')
    listing = "".join(body_rows) or '<div class="empty-state"><h3>Nothing here</h3><p>Submit a form on the site to see it arrive.</p></div>'
    return f'''<!DOCTYPE html><html lang="en-CA" class="no-js"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">
<title>Moderation queue — local prototype</title><link rel="icon" href="/favicon.ico">
<link rel="stylesheet" href="/static/css/site.css"></head>
<body><div class="proto-bar" role="note">Local prototype · moderation queue<span> · stored only on this computer in data/submissions.sqlite3</span></div>
<main id="main"><section class="page-hero"><div class="wrap">
<p class="eyebrow">Moderation</p><h1>Submissions</h1>
<p class="lede">Every form on the site lands here first. Nothing is published, emailed or added to a mailing list from the prototype. In production, newsletter sign-ups go to the newsletter provider (with double opt-in) and other forms arrive in the company inbox for review.</p>
<div class="topic-chips">{"".join(tabs)}<a class="topic-chip" href="/_review/registry">Early Interest Registry</a></div></div></section>
<section class="section section--tight"><div class="wrap"><div class="grid grid-2">{listing}</div></div></section></main></body></html>'''


def registry_review_page() -> str:
    conn = reglib.connect(REGISTRY_PATH)
    entries = conn.execute("SELECT ref, created_at, email, first_name, last_name, country, affiliation, interest, page, "
                           "review, withdrawn_at FROM registry ORDER BY created_at DESC LIMIT 200").fetchall()
    log = conn.execute("SELECT ref, event, at, method FROM consent_log ORDER BY id DESC LIMIT 200").fetchall()
    conn.close()
    esc = html.escape
    cards = []
    for e in entries:
        if e["withdrawn_at"]:
            chip = '<span class="chip chip--plan">Left the registry</span>'
        elif e["review"] == "spam":
            chip = '<span class="chip chip--draft">Flagged as likely spam</span>'
        else:
            chip = '<span class="chip chip--ok">Active</span>'
        name = " ".join(x for x in (e["first_name"], e["last_name"]) if x) or "(details deleted)"
        rows = [("Name", name), ("Email", e["email"] or "(deleted)"), ("Country", e["country"] or ""),
                ("Affiliation", e["affiliation"] or ""), ("Primary interest", e["interest"] or ""),
                ("Page", e["page"] or ""), ("Left", e["withdrawn_at"] or "")]
        fields = "".join(f"<div><dt>{esc(k)}</dt><dd>{esc(v)}</dd></div>" for k, v in rows if v)
        cards.append(f'<article class="card"><p class="card-meta">{esc(e["created_at"])}</p><h3>{esc(e["ref"])} {chip}</h3>'
                     f'<dl class="kv">{fields}</dl></article>')
    listing = "".join(cards) or ('<div class="empty-state"><h3>Nothing here</h3><p>The registry closed when the Global Summit was '
                                 'retired (Dec 15, 2026), so no new entries arrive. Leaving still works.</p></div>')
    log_rows = "".join(f"<tr><td>{esc(r['ref'])}</td><td>{esc(r['event'])}</td><td>{esc(r['at'])}</td><td>{esc(r['method'])}</td></tr>"
                       for r in log)
    return f'''<!DOCTYPE html><html lang="en-CA" class="no-js"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">
<title>Early Interest Registry — local prototype</title><link rel="icon" href="/favicon.ico">
<link rel="stylesheet" href="/static/css/site.css"></head>
<body><div class="proto-bar" role="note">Local prototype · Early Interest Registry<span> · stored only on this computer in data/registry.sqlite3</span></div>
<main id="main"><section class="page-hero"><div class="wrap">
<p class="eyebrow">Moderation</p><h1>Early Interest Registry</h1>
<p class="lede">Entries made before the registry closed with the Global Summit (Dec 15, 2026), as production keeps them. Nothing here is emailed or shared. In production the registry is read only through <code>tools/registry_export.py</code>, with a typed approval.</p>
<div class="topic-chips"><a class="topic-chip" href="/_review/">Other forms</a><a class="topic-chip" href="/_review/registry" aria-pressed="true">Registry</a></div></div></section>
<section class="section section--tight"><div class="wrap"><div class="grid grid-2">{listing}</div>
<h2>Consent log</h2><div class="table-wrap"><table><thead><tr><th scope="col">Reference</th><th scope="col">Event</th><th scope="col">When (UTC)</th><th scope="col">How</th></tr></thead>
<tbody>{log_rows}</tbody></table></div></div></section></main></body></html>'''


# ---------------------------------------------------------------- handler
class Handler(SimpleHTTPRequestHandler):
    server_version = "EAA-prototype"
    sys_version = ""
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".avif": "image/avif",
                      ".webmanifest": "application/manifest+json", ".js": "text/javascript; charset=utf-8",
                      ".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8",
                      ".json": "application/json; charset=utf-8", ".xml": "application/xml; charset=utf-8",
                      ".svg": "image/svg+xml", ".ico": "image/x-icon"}

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, directory=str(DIST), **kwargs)

    def log_message(self, fmt: str, *args: Any) -> None:  # quieter console
        if "/static/" in (args[0] if args else ""):
            return
        sys.stderr.write(f"  {self.command} {self.path} → {args[1] if len(args) > 1 else ''}\n")

    def send_response(self, code: int, message: Optional[str] = None) -> None:
        self._header_names: set = set()
        super().send_response(code, message)

    def send_header(self, keyword: str, value: str) -> None:
        getattr(self, "_header_names", set()).add(keyword.lower())
        super().send_header(keyword, value)

    def end_headers(self) -> None:
        # The site's headers, unless the response already set its own (the unsubscribe pages send no Referer)
        sent = set(getattr(self, "_header_names", set()))
        for name, value in security_headers():
            if name.lower() not in sent:
                self.send_header(name, value)
        if "cache-control" not in sent:
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def list_directory(self, path: Any) -> None:  # never show folder listings
        self.send_not_found()
        return None

    def send_not_found(self) -> None:
        page = DIST / "404.html"
        body = page.read_bytes() if page.exists() else b"Not found"
        self.send_response(HTTPStatus.NOT_FOUND)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def send_body(self, status: int, body: bytes, ctype: str, extra: Optional[Dict[str, str]] = None) -> None:
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def send_json(self, status: int, payload: Dict[str, Any]) -> None:
        self.send_body(status, json.dumps(payload).encode(), "application/json; charset=utf-8")

    # ----- GET -----
    def do_GET(self) -> None:  # noqa: N802
        parts = urlsplit(self.path)
        path = unquote(parts.path)
        if path == "/_review" or path == "/_review/":
            status = parse_qs(parts.query).get("status", [None])[0]
            return self.send_body(200, review_page(status).encode(), "text/html; charset=utf-8")
        if path == "/_review/registry":
            return self.send_body(200, registry_review_page().encode(), "text/html; charset=utf-8")
        if path in (reglib.UNSUBSCRIBE_PATH, reglib.UNSUBSCRIBE_PATH + "/"):
            return self.unsubscribe(parts.query)
        if path == "/api/academy" or path.startswith("/api/academy/") or path in ENQUIRY_PATHS:
            return self.academy_proxy()
        if self.send_retired(path):
            return None
        if path in ("/_headers", "/_redirects") or path.startswith("/api/"):
            return self.send_not_found()
        if not REDIRECTS:
            load_redirects()
        if path in REDIRECTS:
            return self.send_body(301, b"", "text/plain", {"Location": REDIRECTS[path]})
        target = DIST / path.lstrip("/")
        if path.endswith("/") and not (target / "index.html").exists():
            return self.send_not_found()
        if not path.endswith("/") and target.is_dir():
            return self.send_body(301, b"", "text/plain", {"Location": path + "/" + (f"?{parts.query}" if parts.query else "")})
        if not path.endswith("/") and not target.exists():
            return self.send_not_found()
        if self.headers.get("Range") and self.send_range():
            return None
        return super().do_GET()

    def send_range(self) -> bool:
        """One byte range of a file, as a static host answers it (RFC 9110, section 14). Safari and the other WebKit
        browsers load a video only from a server that answers ranges: the home page’s moving landscape (Fri Dec 18, 2026).
        False for anything it does not handle (several ranges, a folder, a missing file): the whole response follows."""
        spec = (self.headers.get("Range") or "").strip()
        if not spec.startswith("bytes=") or "," in spec:
            return False
        first, dash, last = spec[len("bytes="):].strip().partition("-")
        if dash != "-" or not (first.isdigit() or (not first and last.isdigit())) or (last and not last.isdigit()):
            return False
        file = Path(self.translate_path(self.path))
        try:
            if not file.resolve().is_relative_to(DIST.resolve()) or not file.is_file():
                return False
            size = file.stat().st_size
        except OSError:
            return False
        start, end = (int(first), min(int(last), size - 1) if last else size - 1) if first else (max(0, size - int(last)), size - 1)
        if start >= size or start > end:
            self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
            self.send_header("Content-Range", f"bytes */{size}")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return True
        self.send_response(HTTPStatus.PARTIAL_CONTENT)
        self.send_header("Content-Type", self.guess_type(str(file)))
        self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Last-Modified", self.date_time_string(int(file.stat().st_mtime)))
        self.end_headers()
        with file.open("rb") as f:
            f.seek(start)
            left = end - start + 1
            while left > 0:
                chunk = f.read(min(1 << 16, left))
                if not chunk:
                    break
                self.wfile.write(chunk)
                left -= len(chunk)
        return True

    # ----- POST -----
    def same_origin(self) -> bool:
        origin = self.headers.get("Origin")
        host = self.headers.get("Host", "")
        if origin and origin not in (f"http://{host}",):
            return False
        site = self.headers.get("Sec-Fetch-Site")
        return site in (None, "same-origin", "none")

    def read_payload(self) -> Tuple[Optional[Dict[str, Any]], bool]:
        length = int(self.headers.get("Content-Length") or 0)
        if length > MAX_BODY:
            return None, False
        raw = self.rfile.read(length) if length else b""
        ctype = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        if ctype == "application/json":
            try:
                data = json.loads(raw.decode("utf-8") or "{}")
            except (ValueError, UnicodeDecodeError):
                return None, True
            return (data if isinstance(data, dict) else None), True
        fields = parse_qs(raw.decode("utf-8", "replace"), keep_blank_values=True)
        return {k: (v if len(v) > 1 else v[0]) for k, v in fields.items()}, False

    # ----- AUTONUITY Academy: forwarded to the local Academy server, which checks origins and sessions itself -----
    def academy_proxy(self) -> None:
        import http.client
        length = int(self.headers.get("Content-Length") or 0)
        if length > MAX_BODY:
            return self.send_json(413, {"ok": False, "message": "That request is too large."})
        body = self.rfile.read(length) if length else None
        headers = {k: v for k, v in self.headers.items()
                   if k.lower() in ("content-type", "cookie", "origin", "accept", "sec-fetch-site", "user-agent", "referer")}
        headers["X-Forwarded-For"] = self.client_address[0]
        headers["X-Forwarded-Host"] = self.headers.get("Host", f"127.0.0.1:{self.server.server_address[1]}")
        try:
            conn = http.client.HTTPConnection("127.0.0.1", ACADEMY_PORT, timeout=60)
            conn.request(self.command, self.path, body=body, headers=headers)
            res = conn.getresponse()
            data = res.read()
        except OSError:
            return self.send_json(503, {"ok": False, "code": "not-running",
                                        "message": "The local Academy server isn't running (it needs Node.js; see docs/19)."})
        self.send_response(res.status)
        for name, value in res.getheaders():
            if name.lower() in ("connection", "transfer-encoding", "keep-alive", "date", "content-length"):
                continue
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)
        conn.close()

    def do_PATCH(self) -> None:  # noqa: N802
        if urlsplit(self.path).path.startswith("/api/academy/"):
            return self.academy_proxy()
        return self.send_not_found()

    def do_DELETE(self) -> None:  # noqa: N802
        if urlsplit(self.path).path.startswith("/api/academy/"):
            return self.academy_proxy()
        return self.send_not_found()

    def do_HEAD(self) -> None:  # noqa: N802
        if self.send_retired(unquote(urlsplit(self.path).path)):
            return None
        return super().do_HEAD()

    def send_retired(self, path: str) -> bool:
        """A retired address (docs/28), answered as the Worker answers it: its status and its page, never indexed."""
        try:
            retired = json.loads(RETIRED_PATH.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return False
        for route in retired.get("routes", []):
            if path == route["prefix"] or path.startswith(route["prefix"] + "/"):
                body = retired["pages"][route["page"]]["html"].encode()
                extra = {k: v for k, v in (retired.get("headers") or {}).items() if k.lower() == "x-robots-tag"}
                self.send_body(int(route["status"]), body, "text/html; charset=utf-8", extra or {"X-Robots-Tag": "noindex"})
                return True
        return False

    def do_POST(self) -> None:  # noqa: N802
        parts = urlsplit(self.path)
        path = parts.path
        if path == "/api/academy" or path.startswith("/api/academy/") or path in ENQUIRY_PATHS:
            return self.academy_proxy()  # workshop requests (docs/28) run in the same local Node server
        if self.send_retired(unquote(path)):
            return None
        if path in (reglib.UNSUBSCRIBE_PATH, reglib.UNSUBSCRIBE_PATH + "/"):
            return self.unsubscribe(parts.query)  # authorized by its token, and may come from an email program
        if not self.same_origin():
            return self.send_json(403, {"ok": False, "message": "This form only accepts submissions from this site."})
        if path.startswith("/_review/"):
            return self.review_action(path)
        if not path.startswith("/api/forms/"):
            return self.send_not_found()
        form_id = path[len("/api/forms/"):].strip("/")
        all_forms = load_forms()
        form = all_forms["forms"].get(form_id)
        if not form:
            return self.send_json(404, {"ok": False, "message": "Unknown form."})
        if form.get("destination") == "registry":
            # The early interest registry closed with the Global Summit (docs/28), as worker/forms.js refuses it.
            return self.send_json(410, {"ok": False, "retired": True, "message": "The early interest list closed when the "
                                        "Global Summit was retired. Nothing was recorded."})
        data, is_json = self.read_payload()
        if data is None:
            return self.send_json(400, {"ok": False, "message": "The submission could not be read."})
        visitor = ip_hash(self.client_address[0])
        with _lock:
            stamps = [t for t in _rate.get((visitor, form_id), []) if time.time() - t < RATE_LIMIT[1]]
            if len(stamps) >= RATE_LIMIT[0]:
                return self.send_json(429, {"ok": False, "message": "Too many attempts. Please wait a few minutes."})
            stamps.append(time.time())
            _rate[(visitor, form_id)] = stamps
        clean, errors = formlib.validate(form, data)
        if errors:
            if is_json:
                return self.send_json(400, {"ok": False, "errors": errors})
            labels = {f["name"]: f.get("label", f["name"]) for f in form["fields"]}
            items = "".join(f"<li><b>{html.escape(labels.get(k, k))}:</b> {html.escape(v)}</li>" for k, v in errors.items())
            referer = self.headers.get("Referer", "")
            back = referer if referer.startswith(f"http://{self.headers.get('Host', '')}/") else "/"
            page = (f'<!DOCTYPE html><html lang="en-CA"><head><meta charset="utf-8"><title>Please check the form</title>'
                    f'<link rel="stylesheet" href="/static/css/site.css"></head><body><main id="main" class="section">'
                    f'<div class="wrap wrap--narrow"><div class="error-summary"><h1>Please check the form</h1><ul>{items}</ul>'
                    f'<p><a href="{html.escape(back)}">Go back to the form</a> and try again.</p></div></div></main></body></html>')
            return self.send_body(400, page.encode(), "text/html; charset=utf-8")
        signals = formlib.spam_signals(data)
        reference = formlib.new_reference()
        conn = db()
        conn.execute("INSERT INTO submissions (id, form, created, ip_hash, status, spam_signals, payload) VALUES (?,?,?,?,?,?,?)",
                     (reference, form_id, now(), visitor, "spam" if signals else "new", "; ".join(signals),
                      json.dumps(clean, ensure_ascii=False)))
        conn.commit()
        conn.close()
        print(f"  ✓ {form_id} submission {reference}" + (f" (flagged: {', '.join(signals)})" if signals else ""), flush=True)
        if not is_json:
            return self.send_body(303, b"", "text/plain", {"Location": "/thanks/"})
        success = form["success"]
        return self.send_json(200, {"ok": True, "title": success["title"], "message": success["message"],
                                    "reference": reference, "local_only": True,
                                    "note": "Prototype: saved only to the local moderation queue (/_review/). Nothing was emailed or added to any list."})

    def unsubscribe(self, query: str) -> None:
        """As worker/registry.js handleUnsubscribe(): GET shows one button, POST withdraws consent."""
        texts = load_forms()["registry"]
        sender = formlib.sender_text(load_site())
        params = parse_qs(query)
        reference, token = params.get("r", [""])[0], params.get("t", [""])[0]
        no_referrer = {"Referrer-Policy": "no-referrer"}

        def answer(status: int, kind: str, action: str = "") -> None:
            body = reglib.unsubscribe_page(texts, kind, sender, action).encode()
            self.send_body(status, body, "text/html; charset=utf-8", no_referrer)

        if self.command == "POST":
            length = int(self.headers.get("Content-Length") or 0)
            raw = self.rfile.read(min(length, 4096)) if length else b""
        if not reglib.token_is_valid(registry_secret(), reference, token):
            return answer(400, "invalid")
        if self.command != "POST":
            return answer(200, "confirm", f"{reglib.UNSUBSCRIBE_PATH}?r={reference}&t={token}")
        how = "one-click unsubscribe" if b"List-Unsubscribe=One-Click" in raw else "unsubscribe page"
        try:
            conn = reglib.connect(REGISTRY_PATH)
            try:
                result = reglib.withdraw(conn, reference, how)
            finally:
                conn.close()
        except (OSError, sqlite3.Error):
            return answer(503, "unavailable")
        if result == "missing":
            return answer(404, "invalid")
        print(f"  ✓ registry: {reference} left the registry ({how})", flush=True)
        return answer(200, "done")

    def review_action(self, path: str) -> None:
        parts = path.strip("/").split("/")
        if len(parts) != 3 or parts[2] not in STATUS_LABELS:
            return self.send_not_found()
        _, sid, status = parts
        self.read_payload()
        conn = db()
        conn.execute("UPDATE submissions SET status = ?, reviewed = ? WHERE id = ?", (status, now(), sid))
        conn.commit()
        conn.close()
        return self.send_body(303, b"", "text/plain", {"Location": "/_review/"})


def main() -> int:
    parser = argparse.ArgumentParser(description="Serve the local prototype of autonuity.ai")
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", 4173)))
    parser.add_argument("--no-watch", action="store_true", help="do not rebuild when files change")
    args = parser.parse_args()
    run_build()
    load_redirects()
    if not args.no_watch:
        threading.Thread(target=watch, daemon=True).start()
    academy = start_academy(args.port)
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"AUTONUITY prototype → http://127.0.0.1:{args.port}/   (moderation queue: /_review/)", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        if academy:
            academy.terminate()
    return 0


def start_academy(port: int) -> Optional[subprocess.Popen]:
    """AUTONUITY Academy's local server (tools/academy_server.mjs), if Node.js is on this computer."""
    import shutil
    node = next((str(p) for p in NODE_CANDIDATES if p.exists()), None) or shutil.which("node")
    if not node:
        print("  AUTONUITY Academy: Node.js not found, so its records are off in this prototype (lessons still work).", flush=True)
        return None
    try:
        # ACADEMY_DB_PATH and ACADEMY_OUTBOX_PATH, when set, give a test run its own database and outbox (the
        # Academy's server reads them from the environment it inherits); otherwise data/academy.sqlite3 and data/outbox/.
        return subprocess.Popen([node, str(ROOT / "tools" / "academy_server.mjs"), "--port", str(ACADEMY_PORT),
                                 "--origin", f"http://127.0.0.1:{port}"], cwd=str(ROOT))
    except OSError as e:
        print(f"  AUTONUITY Academy: could not start its local server ({e}).", flush=True)
        return None


if __name__ == "__main__":
    sys.exit(main())
