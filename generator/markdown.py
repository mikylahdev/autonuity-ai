"""A safe Markdown subset for editorial content.

Security by construction: every character of source text is HTML-escaped, and only the
constructs below produce markup. Raw HTML in content is shown as text, never executed:
so a content package from the HQ (or anyone) cannot inject scripts, iframes or tracking.

Supported: ## to #### headings (with anchors and a table of contents), paragraphs,
**bold**, *italic*, `code`, [links](https://…), citations [^1] that point to the item's
numbered sources, bullet / numbered / task lists (one nesting level), > quotes,
> [!NOTE] / [!TIP] / [!WARNING] callouts, pipe tables, fenced code, --- rules, and images on a
line of their own, only from /static/img/content/ and only with alt text: ![What it shows](/static/img/content/…).
"""
from __future__ import annotations

import re
from typing import Dict, List, Tuple

from .util import esc, slugify

SAFE_URL = re.compile(r"^(https?://|mailto:|/|#)", re.I)
CALLOUT = re.compile(r"^\[!(NOTE|TIP|WARNING|IMPORTANT)\]\s*(.*)$", re.I)
LIST_ITEM = re.compile(r"^(\s*)([-*+]|\d+[.)])\s+(.*)$")
HEADING = re.compile(r"^(#{1,4})\s+(.+?)\s*#*\s*$")
IMAGE = re.compile(r"^!\[([^\]]+)\]\((/static/img/content/[a-z0-9][a-z0-9/_-]*\.(?:jpg|jpeg|png))\)$")
TABLE_SEP = re.compile(r"^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$")
EXTERNAL_ICON = ('<svg class="ext" aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" '
                 'stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">'
                 '<path d="M7 17 17 7M9 7h8v8"/></svg>')


class Renderer:
    def __init__(self, source_count: int = 0) -> None:
        self.toc: List[Tuple[int, str, str]] = []
        self.ids: Dict[str, int] = {}
        self.source_count = source_count
        self.cites: Dict[int, int] = {}

    # ---------- inline ----------
    def inline(self, text: str) -> str:
        codes: List[str] = []

        def keep_code(m: "re.Match[str]") -> str:
            codes.append("<code>" + esc(m.group(1)) + "</code>")
            return f"\u0000{len(codes) - 1}\u0000"

        text = re.sub(r"`([^`]+)`", keep_code, text)
        text = re.sub(r"!(\[[^\]]+\]\([^)\s]+\))", r"\1", text)  # images elsewhere become plain links
        out = esc(text).replace("&#x27;", "’")

        def link(m: "re.Match[str]") -> str:
            label, url = m.group(1), m.group(2)
            raw_url = url.replace("&amp;", "&")
            if not SAFE_URL.match(raw_url):
                return label
            external = raw_url.lower().startswith(("http://", "https://")) and "autonuity.ai" not in raw_url.lower()
            if external:
                return (f'<a href="{url}" rel="noopener noreferrer">{label}{EXTERNAL_ICON}'
                        f'<span class="vh"> (external link)</span></a>')
            return f'<a href="{url}">{label}</a>'

        out = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", link, out)

        def cite(m: "re.Match[str]") -> str:
            n = int(m.group(1))
            if self.source_count and not 1 <= n <= self.source_count:
                raise ValueError(f"citation [^{n}] has no matching source")
            self.cites[n] = self.cites.get(n, 0) + 1
            return (f'<sup><a href="#source-{n}" id="cite-{n}-{self.cites[n]}" '
                    f'aria-label="Source {n}">[{n}]</a></sup>')

        out = re.sub(r"\[\^(\d+)\]", cite, out)
        out = re.sub(r"\*\*(?=\S)(.+?)(?<=\S)\*\*", r"<strong>\1</strong>", out)
        out = re.sub(r"(?<![\*\w])\*(?=\S)(.+?)(?<=\S)\*(?![\*\w])", r"<em>\1</em>", out)
        out = out.replace(" -- ", " – ")
        out = re.sub("\u0000(\\d+)\u0000", lambda m: codes[int(m.group(1))], out)
        return out

    # ---------- blocks ----------
    def heading_id(self, text: str) -> str:
        base = slugify(re.sub(r"[*`\[\]]", "", text))
        n = self.ids.get(base, 0)
        self.ids[base] = n + 1
        return base if n == 0 else f"{base}-{n + 1}"

    def render(self, md: str) -> str:
        lines = md.replace("\r\n", "\n").replace("\t", "    ").split("\n")
        return self.blocks(lines)

    def blocks(self, lines: List[str]) -> str:
        out: List[str] = []
        para: List[str] = []
        i = 0

        def flush() -> None:
            if para:
                out.append("<p>" + self.inline(" ".join(s.strip() for s in para)) + "</p>")
                para.clear()

        while i < len(lines):
            line = lines[i]
            stripped = line.strip()
            if not stripped:
                flush()
                i += 1
                continue
            if stripped.startswith("```"):
                flush()
                code: List[str] = []
                i += 1
                while i < len(lines) and not lines[i].strip().startswith("```"):
                    code.append(lines[i])
                    i += 1
                i += 1
                out.append("<pre><code>" + esc("\n".join(code)) + "</code></pre>")
                continue
            m = HEADING.match(stripped)
            if m:
                flush()
                level = max(2, len(m.group(1)))
                text = m.group(2)
                hid = self.heading_id(text)
                if level == 2:
                    self.toc.append((level, hid, re.sub(r"[*`]", "", text)))
                out.append(f'<h{level} id="{hid}">{self.inline(text)}'
                           f'<a class="heading-anchor" href="#{hid}" aria-label="Link to this section">#</a></h{level}>')
                i += 1
                continue
            im = IMAGE.match(stripped)
            if im:
                flush()
                out.append(f'<figure class="prose-figure"><img src="{esc(im.group(2))}" alt="{esc(im.group(1))}" '
                           f'loading="lazy" decoding="async"></figure>')
                i += 1
                continue
            if re.match(r"^(-{3,}|\*{3,})$", stripped):
                flush()
                out.append("<hr>")
                i += 1
                continue
            if stripped.startswith(">"):
                flush()
                quote: List[str] = []
                while i < len(lines) and lines[i].strip().startswith(">"):
                    quote.append(re.sub(r"^\s*>\s?", "", lines[i]))
                    i += 1
                cm = CALLOUT.match(quote[0].strip()) if quote else None
                if cm:
                    kind = cm.group(1).lower()
                    title = cm.group(2).strip() or {"note": "Note", "tip": "Tip", "warning": "Important",
                                                     "important": "Important"}[kind]
                    css = "callout callout--warning" if kind in ("warning", "important") else "callout"
                    inner = self.blocks(quote[1:])
                    out.append(f'<aside class="{css}"><span class="callout-title">{self.inline(title)}</span>{inner}</aside>')
                else:
                    out.append("<blockquote>" + self.blocks(quote) + "</blockquote>")
                continue
            if stripped.startswith("|") and i + 1 < len(lines) and TABLE_SEP.match(lines[i + 1]):
                flush()
                rows: List[List[str]] = []
                header = self.cells(stripped)
                i += 2
                while i < len(lines) and lines[i].strip().startswith("|"):
                    rows.append(self.cells(lines[i].strip()))
                    i += 1
                head_html = "".join(f'<th scope="col">{self.inline(c)}</th>' for c in header)
                body_html = "".join("<tr>" + "".join(f"<td>{self.inline(c)}</td>" for c in r) + "</tr>" for r in rows)
                out.append(f"<table><thead><tr>{head_html}</tr></thead><tbody>{body_html}</tbody></table>")
                continue
            if LIST_ITEM.match(line):
                flush()
                block: List[str] = []
                while i < len(lines) and (LIST_ITEM.match(lines[i]) or (lines[i].startswith("  ") and lines[i].strip() and block)):
                    block.append(lines[i])
                    i += 1
                out.append(self.list_block(block))
                continue
            para.append(line)
            i += 1
        flush()
        return "\n".join(out)

    @staticmethod
    def cells(row: str) -> List[str]:
        row = row.strip()
        if row.startswith("|"):
            row = row[1:]
        if row.endswith("|"):
            row = row[:-1]
        return [c.strip() for c in row.split("|")]

    def list_block(self, block: List[str]) -> str:
        items: List[Tuple[str, List[str]]] = []
        ordered = bool(re.match(r"^\s*\d", block[0]))
        base_indent = len(LIST_ITEM.match(block[0]).group(1))  # type: ignore[union-attr]
        for line in block:
            m = LIST_ITEM.match(line)
            if m and len(m.group(1)) <= base_indent:
                items.append((m.group(3), []))
            elif items:
                items[-1][1].append(line[base_indent + 2:] if len(line) > base_indent + 2 else line.strip())
        task = all(re.match(r"^\[[ xX]\]\s", text) for text, _ in items)
        parts = []
        for text, children in items:
            if task:
                text = re.sub(r"^\[[ xX]\]\s", "", text)
            child_html = self.list_block(children) if children and LIST_ITEM.match(children[0]) else (
                " " + self.inline(" ".join(c.strip() for c in children)) if children else "")
            parts.append(f"<li>{self.inline(text)}{child_html}</li>")
        tag = "ol" if ordered else "ul"
        cls = ' class="checklist"' if task else ""
        return f"<{tag}{cls}>" + "".join(parts) + f"</{tag}>"


def render(md: str, source_count: int = 0) -> Tuple[str, List[Tuple[int, str, str]]]:
    r = Renderer(source_count)
    html_out = r.render(md)
    return html_out, r.toc
