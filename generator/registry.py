"""The early interest registry in Python (the Global Summit's list until the summit was retired on Dec 15, 2026; no form
records into it now, and leaving it keeps working): used by the local prototype (serve.py), the export tool
(tools/registry_export.py), the build's checks and the tests.

worker/registry.js is the production twin. Both apply the tables in worker/migrations/ and run the queries in
worker/registry_sql.json, so the prototype, the tests and production run the same SQL, make the same fingerprints
and accept the same unsubscribe links (tools/worker-tests/ compares the two).
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import html
import json
import os
import re
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from . import markdown

ROOT = Path(__file__).resolve().parent.parent
MIGRATIONS = ROOT / "worker" / "migrations"
SQL: Dict[str, str] = {k: v for k, v in json.loads((ROOT / "worker" / "registry_sql.json").read_text(encoding="utf-8")).items()
                       if not k.startswith("_")}
UNSUBSCRIBE_PATH = "/api/registry/unsubscribe"
# \Z, not $: in Python $ also accepts a final line break, which worker/registry.js (JavaScript's $) refuses.
REFERENCE = re.compile(r"^EAA-[A-HJ-NP-Z2-9]{6}\Z")
TOKEN = re.compile(r"^[A-Za-z0-9_-]{43}\Z")

# The form fields the registry stores, in its own columns (worker/migrations/0001_registry.sql). The build stops if
# the registry form gains or loses a field, so nothing a visitor types can go unstored, or be stored unannounced.
FIELDS = ("first_name", "last_name", "email", "country", "affiliation", "interest", "consent")


def check_form(forms: Dict[str, Any]) -> List[str]:
    """Problems with the registry form, for the build's checks (an empty list when all is well)."""
    problems = []
    registry_forms = {fid: f for fid, f in forms["forms"].items() if f.get("destination") == "registry"}
    for fid, form in registry_forms.items():
        names = tuple(f["name"] for f in form["fields"])
        if sorted(names) != sorted(FIELDS):
            problems.append(f"content/forms.json: the {fid} form's fields ({', '.join(names)}) no longer match the "
                            f"registry's columns ({', '.join(FIELDS)}): change worker/migrations, worker/registry.js and "
                            "generator/registry.py together with the form")
        consents = [f for f in form["fields"] if f["type"] == "consent"]
        if len(consents) != 1 or not consents[0].get("casl") or not consents[0].get("required"):
            problems.append(f"content/forms.json: the {fid} form needs exactly one required consent with \"casl\": true")
    if registry_forms and "registry" not in forms:
        problems.append('content/forms.json: the "registry" texts (unsubscribe pages) are missing')
    # The registry was the Global Summit's list. It closed when the summit was retired (docs/28): leaving it keeps
    # working, but no form may record into it again.
    for fid in registry_forms:
        problems.append(f"content/forms.json: the {fid} form records into the early interest registry, which closed "
                        "when the Global Summit was retired (docs/28)")
    if "registry" not in forms:
        problems.append('content/forms.json: the "registry" texts are missing: the unsubscribe pages still need them')
    return problems


# ---------------------------------------------------------------- storage

def now() -> str:
    """UTC, as JavaScript's toISOString() writes it (milliseconds and a Z), so both sides sort alike."""
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def connect(path: Path) -> sqlite3.Connection:
    """Open (or create) a registry database file readable by this user only, with every migration applied."""
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        fd = os.open(path, os.O_CREAT | os.O_WRONLY, 0o600)
        os.close(fd)
    os.chmod(path, 0o600)
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    migrate(conn)
    return conn


def migrate(conn: sqlite3.Connection) -> List[str]:
    """Apply the migrations not yet applied, tracked like Wrangler does (a d1_migrations table)."""
    conn.execute("CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, "
                 "applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)")
    done = {row[0] for row in conn.execute("SELECT name FROM d1_migrations")}
    applied = []
    for file in sorted(MIGRATIONS.glob("*.sql")):
        if file.name in done:
            continue
        with conn:
            conn.executescript(file.read_text(encoding="utf-8"))
            conn.execute("INSERT INTO d1_migrations (name) VALUES (?)", (file.name,))
        applied.append(file.name)
    return applied


def plain(text: str) -> str:
    """Markdown as plain text, as worker/shared.js plain() does: bold dropped, links as "text (address)"."""
    return re.sub(r"\[([^\]]+)\]\(([^)]+)\)", r"\1 (\2)", text.replace("**", ""))


def sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def email_fingerprint(email: str) -> str:
    return sha256(email.strip().lower())


def _sign(secret: str, reference: str) -> bytes:
    return hmac.new(secret.encode("utf-8"), f"registry-unsubscribe:{reference}".encode("utf-8"), hashlib.sha256).digest()


def unsubscribe_token(secret: str, reference: str) -> str:
    return base64.urlsafe_b64encode(_sign(secret, reference)).decode("ascii").rstrip("=")


def unsubscribe_link(secret: str, reference: str) -> str:
    return f"{UNSUBSCRIBE_PATH}?r={reference}&t={unsubscribe_token(secret, reference)}"


def token_is_valid(secret: str, reference: str, token: str) -> bool:
    if not REFERENCE.match(reference or "") or not TOKEN.match(token or ""):
        return False
    try:
        given = base64.urlsafe_b64decode(token + "=")
    except (ValueError, TypeError):
        return False
    return len(given) == 32 and hmac.compare_digest(given, _sign(secret, reference))


def new_reference() -> str:
    from .forms import new_reference as make  # one alphabet for every form reference
    return make()


def record(conn: sqlite3.Connection, forms: Dict[str, Any], form_id: str, clean: Dict[str, Any], *, secret: str,
           page: Optional[str], flagged: bool, at: Optional[str] = None) -> Dict[str, Any]:
    """Store one entry and its consent record in one transaction, as worker/registry.js recordInterest() does."""
    form = forms["forms"][form_id]
    consent = next(f for f in form["fields"] if f["type"] == "consent" and f.get("casl"))
    wording = plain(forms["consent_texts"][consent["text"]])
    recorded = at or now()
    key, consent_hash = email_fingerprint(clean["email"]), sha256(wording)

    def value(name: str) -> Optional[str]:
        v = clean.get(name)
        return None if v in (None, "") else str(v)

    for attempt in range(3):
        reference = new_reference()
        try:
            with conn:
                conn.execute(SQL["add_wording"], (consent_hash, wording, recorded))
                conn.execute(SQL["add_entry"], (reference, recorded, clean["email"], key, value("first_name"),
                                                value("last_name"), value("country"), value("affiliation"),
                                                value("interest"), consent_hash, page, "spam" if flagged else "ok"))
                conn.execute(SQL["log_given"], (reference, key, recorded, consent_hash, "web form", page))
        except sqlite3.IntegrityError as error:
            if attempt < 2 and "registry.ref" in str(error):
                continue
            raise
        return {"reference": reference, "recorded": recorded, "flagged": flagged,
                "unsubscribe": unsubscribe_link(secret, reference)}
    raise RuntimeError("no free reference")  # not reached


def withdraw(conn: sqlite3.Connection, reference: str, how: str, at: Optional[str] = None) -> str:
    """Withdraw consent for the address behind a reference: "done", or "missing" when there is no such entry."""
    row = conn.execute(SQL["find_entry"], (reference,)).fetchone()
    if row is None:
        return "missing"
    if int(row["active"]) > 0:
        when = at or now()
        with conn:
            conn.execute(SQL["withdraw"], (row["email_key"], when))
            conn.execute(SQL["log_withdrawn"], (reference, row["email_key"], when, how))
    return "done"


def rows(conn: sqlite3.Connection, key: str) -> List[Dict[str, Any]]:
    return [dict(r) for r in conn.execute(SQL[key])]


def export(rows_for: Any) -> Dict[str, Any]:
    """The export for the Headquarters, from a function that runs one named query (local or remote):
    each person once (their latest active entry), the withdrawals (to suppress), and the consent records."""
    active = rows_for("export_active")
    latest: Dict[str, Dict[str, Any]] = {}
    for entry in active:  # oldest first, so a later entry for the same address replaces an earlier one
        latest[entry["email_key"]] = entry
    people = sorted(latest.values(), key=lambda e: (e["created_at"], e["ref"]))
    withdrawn = rows_for("export_withdrawn")
    return {
        "records": [{k: v for k, v in e.items() if k != "email_key"} | {"email_sha256": e["email_key"]} for e in people],
        "withdrawals": [{"ref": w["ref"], "email_sha256": w["email_key"], "withdrawn_at": w["withdrawn_at"]} for w in withdrawn],
        "consent_wordings": rows_for("export_wordings"),
        "consent_log": [{k: v for k, v in e.items() if k != "email_key"} | {"email_sha256": e["email_key"]}
                        for e in rows_for("export_log")],
        "counts": {"people": len(people), "active_entries": len(active), "withdrawn_entries": len(withdrawn),
                   "by_review": rows_for("counts")},
    }


# ---------------------------------------------------------------- pages (the local twin of worker/registry.js)

def _inline(text: str) -> str:
    return markdown.Renderer().inline(text)


def page(title: str, inner: str) -> str:
    return (f'<!DOCTYPE html><html lang="en-CA"><head><meta charset="utf-8">\n'
            f'<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">\n'
            f'<title>{html.escape(title)} · AUTONUITY</title><link rel="stylesheet" href="/static/css/site.css"></head>\n'
            f'<body><main id="main" class="section"><div class="wrap wrap--narrow">{inner}</div></main></body></html>')


def unsubscribe_page(texts: Dict[str, Any], kind: str, sender: str, action: str = "") -> str:
    """kind: confirm, done, invalid or unavailable."""
    u = texts["unsubscribe"]
    sender_html = f'<p class="small muted">{html.escape(sender)}</p>' if sender else ""
    if kind == "confirm":
        return page(u["title"], f'<div class="form-card"><h1>{html.escape(u["title"])}</h1><p class="lede">{_inline(u["lede"])}</p>'
                    f'<form method="post" action="{html.escape(action, quote=True)}"><button class="btn btn-primary" type="submit">'
                    f'{html.escape(u["button"])}</button></form><p class="small muted">{_inline(u["keep"])}</p>{sender_html}</div>')
    if kind == "done":
        return page(u["done_title"], f'<div class="form-card"><h1>{html.escape(u["done_title"])}</h1><p>{_inline(u["done"])}</p>'
                    f'<p>{_inline(u["rejoin"])}</p>{sender_html}</div>')
    title, body = (u["invalid_title"], u["invalid"]) if kind == "invalid" else (u["unavailable_title"], u["unavailable"])
    return page(title, f'<div class="form-card"><h1>{html.escape(title)}</h1><p>{_inline(body)}</p>{sender_html}</div>')
