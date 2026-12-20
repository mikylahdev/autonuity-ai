"""Chapters and series: the creative direction "One Moment" (docs/22), built at the founder's word on Sun Dec 13, 2026
("Yes, build them").

A chapter is a campaign that opens and closes. Chapter One, One Moment, lives in content/site.json ("chapters"): its
thread is six lines quoted from the draft curriculum, one for each programme. Each line names its lesson by reference
("kids:5.1": the programme, the module, the lesson), the lesson-level form of the course codes in the topics band, so a
line on the site can never drift from its lesson: the build stops if a quoted line, or the words of its key, are no
longer in the lesson's own text. The ages, the course code and the lesson's title come from the curriculum files.

- W1  the home page's section, "Six ages. One moment." (b_moment)
- W2  Chapters, the founder's video series, on the founder page. It shows only once episodes are listed, and the build
      stops if episodes are listed while the channel is still unconfirmed (b_chapters)
- W3  the Insights series "Making AUTONUITY": a series label and an episode number on each card and article, and the
      series at the end of each article (series_label, series_after)
- W4  the newsletter, each issue an episode of the chapter: a development-only preview of each issue, which is never
      sent from here (newsletter_previews)
- W5  the chapter's own page, /one-moment/, which lists the pieces as they are published and stays as the chapter's
      archive when it closes (b_pieces). A production build leaves it out while the chapter is only planned.
- W6  the social cards are drawn by pages.og_cards from content/site.json ("og_cards", styles "chapter" and "series").
"""
from __future__ import annotations

import re
from typing import Any, Dict, List, Optional

from .academy_pages import lesson_url
from .icons import icon
from .layout import Ctx, chip, section, section_head
from .util import esc, fmt_date, strip_tags

QUOTE_MARKS = str.maketrans({"‘": "'", "’": "'", "“": '"', "”": '"', " ": " "})
INLINE_TAGS = re.compile(r"</?(?:strong|em|b|i|a|span|code|mark|abbr|q|small)\b[^>]*>", re.I)


# ---------------------------------------------------------------------------------------------- the curriculum's words
def flat(html_text: str) -> str:
    """The visible text of some lesson HTML, for comparison: inline tags are removed in place, so a word in bold stays
    part of its sentence, and quotation marks and spaces are made plain."""
    return re.sub(r"\s+", " ", strip_tags(INLINE_TAGS.sub("", html_text or ""))).translate(QUOTE_MARKS).strip()


NOT_TEXT = {"id", "type", "art", "next", "answer", "layout", "view", "notes", "spec", "version", "status", "kind", "start",
            "settings_ids", "critical", "correct", "tempo", "evidence", "minutes"}


def words_of(value: Any, out: List[str]) -> None:
    """Every learner-facing string in a part of a lesson, including its activities (a story's panels, a question's
    options and feedback, a song's lines), each kept separate."""
    if isinstance(value, dict):
        for k, v in value.items():
            if k not in NOT_TEXT:
                words_of(v, out)
    elif isinstance(value, list):
        for v in value:
            words_of(v, out)
    elif isinstance(value, str) and value.strip():
        out.append(flat(value))


def lesson_text(unit: Dict[str, Any], module: Optional[Dict[str, Any]] = None) -> str:
    """Everything a lesson says, as plain text: its module's aim, its objectives, then every part, in order. A quoted
    line must sit within one of them, so the separator is a character no line of the curriculum uses."""
    out: List[str] = [flat(module["objective"])] if module and module.get("objective") else []
    words_of(unit.get("objectives", []), out)
    words_of(unit.get("intro", []), out)
    for sec in unit.get("sections", []):
        words_of(sec.get("parts", []), out)
    return " \u2016 ".join(out)


def lesson_ref(ctx: Ctx, ref: str) -> Dict[str, str]:
    """A lesson of the draft curriculum by reference: "kids:5.1" is North Star Kids, module 5, lesson 1."""
    tier, _, rest = ref.partition(":")
    m, _, n = rest.partition(".")
    pkg = ctx.s.academy["programmes"].get(tier)
    if pkg is None or not (m.isdigit() and n.isdigit()) or not 1 <= int(m) <= len(pkg["modules"]):
        raise ValueError(f"lesson reference {ref!r}: no such programme or module")
    mod = pkg["modules"][int(m) - 1]
    if not 1 <= int(n) <= len(mod["lessons"]):
        raise ValueError(f"lesson reference {ref!r}: module {m} has no lesson {n}")
    lesson = mod["lessons"][int(n) - 1]
    p = pkg["programme"]
    low, high = p["ages"]
    return {"ages": f"{low} and over" if high is None else f"{low} to {high}",
            "code": f"{p['short']} · {int(mod['number']):02d}", "number": f"{int(mod['number']):02d}.{int(n)}",
            "title": lesson["title"], "url": lesson_url(ctx, tier, lesson["id"]), "text": lesson_text(lesson, mod)}


def plain_quote(quote: str) -> str:
    return re.sub(r"\s+", " ", quote.translate(QUOTE_MARKS)).strip()


def check_line(ref: str, lesson: Dict[str, str], quote: str, key: str) -> None:
    """A quoted line must stand word for word in its lesson, and its key's words in the same order (the key may leave
    words out: "Pause · check · decide" stands for "pause, check the source, then decide")."""
    if plain_quote(quote) not in lesson["text"]:
        raise ValueError(f"One Moment, {ref}: the quoted line is no longer word for word in the lesson "
                         f"\"{lesson['title']}\": {quote!r}. Quote the lesson as it now reads (content/site.json, chapters).")
    words = [w for w in re.split(r"[\s·,]+", key.lower()) if w and w != "and"]
    pattern = r"\b" + r"\W+(?:\w+\W+){0,3}?".join(re.escape(w) for w in words) + r"\b"
    if not re.search(pattern, lesson["text"], re.I):
        raise ValueError(f"One Moment, {ref}: the key {key!r} is not in the words of the lesson \"{lesson['title']}\"")


def check_quotes(ctx: Ctx, item: Any) -> None:
    """An article that quotes the curriculum lists each line in its front matter ("curriculum_quotes": the lesson by
    reference and the line). The build stops if a line is no longer word for word in its lesson, or no longer in the
    article, so a quotation can't drift from its lesson unnoticed (docs/22, W3)."""
    body = flat(item.html)
    for q in item.get("curriculum_quotes", []):
        lesson = lesson_ref(ctx, q["ref"])
        if plain_quote(q["quote"]) not in lesson["text"]:
            raise ValueError(f"{item.id}: the line quoted from {q['ref']} (\"{lesson['title']}\") is no longer word for word "
                             f"in the lesson: {q['quote']!r}. Quote the lesson as it now reads.")
        if plain_quote(q["quote"]) not in body:
            raise ValueError(f"{item.id}: curriculum_quotes lists {q['quote']!r}, but the article no longer quotes it. "
                             "Keep the list and the article in step.")


def chapter(ctx: Ctx, cid: str) -> Dict[str, Any]:
    ch = ctx.s.site.get("chapters", {}).get(cid)
    if ch is None:
        raise ValueError(f"unknown chapter {cid!r} (content/site.json, chapters)")
    return ch


def thread(ctx: Ctx, ch: Dict[str, Any]) -> List[Dict[str, str]]:
    out = []
    for line in ch["thread"]:
        lesson = lesson_ref(ctx, line["ref"])
        check_line(line["ref"], lesson, line["quote"], line["key"])
        out.append({**lesson, "quote": line["quote"], "key": line["key"]})
    return out


def chapter_built(ctx: Ctx, ch: Dict[str, Any]) -> bool:
    """A production build includes a chapter's page only once the chapter opens (status "open", later "closed")."""
    return ctx.dev or ch.get("status") in ("open", "closed")


# ---------------------------------------------------------------------------------------------- W1 · six ages, one moment
def stop_html(line: Dict[str, str]) -> str:
    # Our quotation marks go around the lesson's words, so a quotation inside them takes single marks.
    quote = line["quote"].replace("“", "‘").replace("”", "’")
    return (f'<li class="moment-stop"><h3 class="moment-ages"><span class="vh">Ages </span>{esc(line["ages"])}</h3>'
            f'<p class="moment-code">{esc(line["code"])}</p><span class="moment-line" aria-hidden="true"></span>'
            f'<p class="moment-key">{esc(line["key"])}</p>'
            f'<figure class="moment-quote"><blockquote><p>“{esc(quote)}”</p></blockquote>'
            f'<figcaption><a href="{esc(line["url"])}"><span class="vh">From the lesson </span>'
            f'<span class="moment-n">{esc(line["number"])}</span> {esc(line["title"])}</a></figcaption></figure></li>')


def b_moment(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """Six stops on one line, each with its ages, course code, key, the lesson's own words and the lesson itself. The
    line breaks at each stop with the interval mark (a gap between two ticks). It draws once as the section arrives,
    holding at each mark, and stays still when motion is off or reduced (static/css/site.css, "One Moment")."""
    ch = chapter(ctx, b["chapter"])
    hid = f'{b.get("id", "one-moment")}-title'
    head = section_head(ctx, eyebrow_text=b.get("eyebrow"), title=b.get("title", ch["line"]),
                        intro=b.get("intro", ch.get("intro")), hid=hid)
    stops = "".join(stop_html(line) for line in thread(ctx, ch))
    closing = f'<p class="moment-closing reveal">{esc(ch["closing"])}</p>' if ch.get("closing") else ""
    note = (f'<p class="cmap-note moment-note"><span class="cmap-note-k">Draft</span> {esc(ch["note"])}</p>'
            if ch.get("note") else "")
    return section(head + f'<ol class="moment reveal">{stops}</ol>' + closing + note, sid=b.get("id"),
                   band=b.get("band", False), label_id=hid)


# ---------------------------------------------------------------------------------------------- W2 · Chapters
def b_chapters(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """The founder's video series, one chapter at a time. Added only once the channel is confirmed and the first
    episodes exist (docs/22, W2): with no episodes listed it renders nothing at all."""
    items = b.get("items") or []
    if not items:
        return ""
    name = b.get("channel", "YouTube")
    channel = next((s for s in ctx.s.site.get("social", []) if s.get("label") == name), None)
    if not channel or not channel.get("confirmed"):
        raise ValueError(f"{page['url']}: Chapters lists episodes, but the {name} channel is not confirmed yet "
                         "(content/site.json, social). Confirm the channel first (docs/22, W2).")
    hid = f'{b.get("id", "chapters")}-title'
    head = section_head(ctx, eyebrow_text=b.get("eyebrow"), title=b.get("title"), intro=b.get("intro"), hid=hid)
    rows = []
    for ep in items:
        href = ep["href"]
        if not href.startswith("https://"):
            raise ValueError(f"{page['url']}: episode {ep.get('title')!r} needs an https link")
        label = ep.get("label") or f'{ep["series"]} · {int(ep["episode"]):02d}'
        when = fmt_date(ep["date"]) if ep.get("date") else ""
        frame = (f'<img src="{esc(ep["image"])}" alt="" width="1280" height="720" loading="lazy">' if ep.get("image")
                 else '<span class="ch-mark"><i></i></span>')
        rows.append(f'<li class="ch-item reveal"><a class="ch-link" href="{esc(href)}" rel="noopener">'
                    f'<span class="ch-frame" aria-hidden="true">{frame}<span class="ch-play">{icon("play", 18)}</span></span>'
                    f'<span class="ch-text"><span class="ch-label">{esc(label)}</span>'
                    f'<span class="ch-title">{esc(ep["title"])}</span>'
                    f'<span class="ch-meta">{esc(when)}{" · " if when else ""}{esc(name)}'
                    f'<span class="vh"> (opens {esc(name)})</span>{icon("external", 13)}</span></span></a></li>')
    return section(head + f'<ol class="ch-list">{"".join(rows)}</ol>', sid=b.get("id"), band=b.get("band", False),
                   label_id=hid)


# ---------------------------------------------------------------------------------------------- W3 · the series
def series_of(ctx: Ctx, item: Any) -> Optional[Dict[str, Any]]:
    sid = item.get("series")
    if not sid:
        return None
    s = ctx.s.site.get("series", {}).get(sid)
    if s is None:
        raise ValueError(f"{item.id}: unknown series {sid!r} (content/site.json, series)")
    return {**s, "id": sid}


def series_label(ctx: Ctx, item: Any) -> str:
    s = series_of(ctx, item)
    return f'{s["name"]} · {int(item.get("episode")):02d}' if s else ""


def series_items(ctx: Ctx, sid: str) -> List[Any]:
    return sorted((it for it in ctx.s.insights if it.get("series") == sid), key=lambda it: int(it.get("episode", 0)))


def series_after(ctx: Ctx, item: Any) -> str:
    """At the end of an article in a series: every episode in order, this one marked, and the chapter it belongs to."""
    s = series_of(ctx, item)
    if not s:
        return ""
    rows = []
    for it in series_items(ctx, s["id"]):
        n = f'{int(it.get("episode")):02d}'
        flag = chip("Draft", "draft") if (ctx.dev and it.is_draft) else ""
        if it.id == item.id:
            rows.append(f'<li class="series-item is-current" aria-current="page"><span class="series-n">{n}</span>'
                        f'<span class="series-t">{esc(it.title)}<span class="series-here">You are reading this</span></span>{flag}</li>')
        else:
            rows.append(f'<li class="series-item"><span class="series-n">{n}</span><a class="series-t" href="{esc(it.url)}">'
                        f'{esc(it.title)}</a>{flag}</li>')
    more = ""
    if s.get("chapter"):
        ch = chapter(ctx, s["chapter"])
        if chapter_built(ctx, ch):
            more = (f'<p class="series-chapter">Part of Chapter {esc(ch["number_word"])}: <a href="{esc(ch["url"])}">{esc(ch["name"])}</a>'
                    f'. {esc(ch["line"])}</p>')
    head = section_head(ctx, eyebrow_text=s["name"], title="In this series", intro=s.get("summary"), hid="series-title")
    return section(head + f'<ol class="series-list reveal">{"".join(rows)}</ol>{more}', band=True, label_id="series-title")


# ---------------------------------------------------------------------------------------------- W5 · the chapter's pieces
def b_pieces(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """Every piece of the chapter as it is published, in the chapter's order. An article is listed once it exists in
    this build (drafts only in development, labelled); any other piece once it is marked published."""
    ch = chapter(ctx, b["chapter"])
    rows = []
    for p in ch.get("pieces", []):
        if p.get("insight"):
            it = next((i for i in ctx.s.insights if i.id == p["insight"]), None)
            if it is None:
                continue
            title, href, kind, external = it.title, it.url, series_label(ctx, it) or "Article", False
            when = fmt_date(it.get("date")) if (it.get("date") and not it.is_draft) else ""
            flag = chip("Draft", "draft") if (ctx.dev and it.is_draft) else ""
        else:
            if not p.get("published"):
                continue
            title, href, kind, external = p["title"], p.get("href", ""), p.get("kind", ""), str(p.get("href", "")).startswith("http")
            when, flag = (fmt_date(p["date"]) if p.get("date") else ""), ""
        rel = ' rel="noopener"' if external else ""
        ext = icon("external", 13) if external else ""
        link = f'<a href="{esc(href)}"{rel}>{esc(title)}{ext}</a>' if href else esc(title)
        rows.append(f'<li class="piece reveal"><span class="piece-n">{int(p["number"]):02d}</span>'
                    f'<span class="piece-kind">{esc(kind)}</span><span class="piece-t">{link}</span>'
                    f'<span class="piece-when">{esc(when)}</span>{flag}</li>')
    hid = f'{b.get("id", "pieces")}-title'
    head = section_head(ctx, eyebrow_text=b.get("eyebrow"), title=b.get("title"), intro=b.get("intro"), hid=hid)
    body = (f'<ol class="pieces">{"".join(rows)}</ol>' if rows
            else f'<div class="empty-state reveal"><p>{ctx.mdi(b.get("empty", ""))}</p></div>')
    return section(head + body, sid=b.get("id"), band=b.get("band", False), label_id=hid)


# ---------------------------------------------------------------------------------------------- W4 · the newsletter
def newsletter_previews(ctx: Ctx) -> None:
    """Development only: each newsletter issue drawn as an email at /_newsletter/<id>.html, for the founder to read.
    Nothing here sends anything: sending stays off until the founder authorizes it and a newsletter provider is chosen
    (docs/22, W4). The issue's stylesheet, static/css/newsletter-issue.css, is left out of production builds."""
    if not ctx.dev:
        return
    from .forms import sender_line
    from .layout import picture
    site = ctx.s.site
    for issue in ctx.s.issues:
        ch = chapter(ctx, issue.get("chapter"))
        rows = []
        for it in issue.get("items", []):
            if it.get("insight"):
                art = next((i for i in ctx.s.insights if i.id == it["insight"]), None)
                if art is None:
                    raise ValueError(f"{issue.id}: no article {it['insight']!r}")
                title, href, note = art.title, art.url, art.summary
            else:
                title, href, note = it["title"], it.get("href"), it.get("note", "")
            link = f'<a href="{esc(href)}">{esc(title)}</a>' if href else esc(title)
            rows.append(f'<li><p class="ni-k">{esc(it["label"])}</p><p class="ni-t">{link}</p>'
                        + (f'<p class="ni-n">{ctx.mdi(note)}</p>' if note else "") + '</li>')
        draft = ('<p class="ni-draft">Draft, not sent: sending stays off until the founder authorizes it</p>'
                 if issue.is_draft else "")
        html = f'''<!DOCTYPE html><html lang="en-CA"><head><meta charset="utf-8">
<meta name="robots" content="noindex, nofollow"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Newsletter · {esc(issue.title)}</title><link rel="stylesheet" href="/static/css/newsletter-issue.css"></head>
<body>{draft}<main class="ni" aria-label="Newsletter issue">
  <header class="ni-head"><span class="ni-brand">{picture("north-star", alt="", sizes="40px")}<span>AUTONUITY\u2122</span></span><span class="ni-chapter">Chapter {esc(ch["number_word"])}</span></header>
  <p class="ni-kicker">Chapter {esc(ch["number_word"])} · Issue {int(issue.get("issue"))}</p>
  <h1 class="ni-title">{esc(issue.title)}</h1>
  <p class="ni-mark" aria-hidden="true"><i></i></p>
  <div class="ni-open">{issue.html}</div>
  <p class="ni-fortnight">{ctx.mdi(issue.get("fortnight", ""))}</p>
  <ul class="ni-items">{"".join(rows)}</ul>
  <footer class="ni-foot"><p class="ni-slogan">{esc(site["mission"])}</p><p>{sender_line(ctx)}</p>
  <p><span class="chip chip--draft">Launch gate: the one-click unsubscribe link, added by the newsletter provider once sending is authorized</span></p></footer>
</main></body></html>'''
        ctx.files[f"_newsletter/{issue.id}.html"] = html
