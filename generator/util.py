"""Small helpers shared by the generator, the dev server and the tools."""
from __future__ import annotations

import base64
import hashlib
import html
import json
import re
import unicodedata
from datetime import date, datetime
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
STATIC = ROOT / "static"
DIST = ROOT / "dist"
DATA = ROOT / "data"

MONTHS = ["January", "February", "March", "April", "May", "June", "July",
          "August", "September", "October", "November", "December"]


def esc(value: Any) -> str:
    """Escape text for HTML element content and quoted attribute values."""
    if value is None:
        return ""
    return html.escape(str(value), quote=True)


def attrs(**kwargs: Any) -> str:
    """Build an attribute string. None/False are skipped; True renders a bare attribute.
    Use a trailing underscore for reserved words (class_) and underscores for dashes (aria_label)."""
    out = []
    for key, value in kwargs.items():
        if value is None or value is False:
            continue
        name = key.rstrip("_").replace("_", "-")
        if value is True:
            out.append(name)
        else:
            out.append(f'{name}="{esc(value)}"')
    return (" " + " ".join(out)) if out else ""


def slugify(text: str) -> str:
    text = unicodedata.normalize("NFKD", str(text)).encode("ascii", "ignore").decode("ascii")
    text = re.sub(r"[^a-zA-Z0-9]+", "-", text).strip("-").lower()
    return text or "section"


def read_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def parse_front_matter(text: str, source: str = "") -> Tuple[Dict[str, Any], str]:
    """Markdown files start with a JSON object between two '---' lines."""
    if not text.startswith("---"):
        raise ValueError(f"{source}: missing '---' front matter")
    parts = text.split("\n---", 1)
    head = parts[0][3:].strip()
    body = parts[1].lstrip("\n") if len(parts) > 1 else ""
    if body.startswith("-"):
        body = body.lstrip("-").lstrip("\n")
    try:
        meta = json.loads(head)
    except json.JSONDecodeError as exc:
        raise ValueError(f"{source}: front matter is not valid JSON ({exc})") from exc
    return meta, body


def fmt_date(value: Optional[str]) -> str:
    """'2026-12-07' -> 'December 7, 2026' (Canadian English, long form)."""
    if not value:
        return ""
    try:
        d = date.fromisoformat(str(value)[:10])
    except ValueError:
        return str(value)
    return f"{MONTHS[d.month - 1]} {d.day}, {d.year}"


def iso_date(value: Optional[str]) -> str:
    return str(value)[:10] if value else ""


def rfc822(value: str) -> str:
    d = datetime.fromisoformat(str(value)[:10] + "T09:00:00")
    days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    return f"{days[d.weekday()]}, {d.day:02d} {months[d.month - 1]} {d.year} 09:00:00 -0500"


def reading_minutes(text: str) -> int:
    words = len(re.findall(r"\w+", text))
    return max(1, round(words / 225))


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    return sha256_bytes(path.read_bytes())


def csp_hash(script: str) -> str:
    digest = hashlib.sha256(script.encode("utf-8")).digest()
    return "'sha256-" + base64.b64encode(digest).decode("ascii") + "'"


def write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


BLOCK_TAG = re.compile(r"</?(?:p|div|li|ul|ol|dl|dt|dd|h[1-6]|section|article|aside|header|footer|nav|main|table|"
                       r"thead|tbody|tr|td|th|blockquote|figure|figcaption|form|fieldset|legend|label|button|"
                       r"option|select|textarea|summary|details|pre|br|hr)\b[^>]*>", re.I)


def strip_tags(markup: str) -> str:
    """Visible text of some HTML. Block elements end with a line break, so text from separate
    elements (a list item and the next one) is never read as one sentence."""
    text = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", markup, flags=re.S | re.I)
    text = BLOCK_TAG.sub("\n", text)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"[ \t\r\f\v\u00a0]+", " ", html.unescape(text))
    return re.sub(r" ?\n\s*", "\n", text).strip()


def truncate(text: str, limit: int) -> str:
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) <= limit:
        return text
    cut = text[:limit].rsplit(" ", 1)[0]
    return cut.rstrip(",.;:") + "…"
