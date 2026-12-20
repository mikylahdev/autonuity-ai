"""Every public page.

Structured pages live in content/pages/*.json as a hero plus a list of typed sections
(the block renderers below). Long-form pages (privacy, methodology, …) are Markdown in
content/pages/*.md. Resources, insights and publications are generated from their
collections. Adding a page is a content change, not a code change.
"""
from __future__ import annotations

from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

from .forms import render_form
from .icons import icon
from .northstar import b_northstar, b_ns_curriculum, b_ns_programmes, b_ns_try
from . import catalogue
from . import pricing as pricing_blocks
from . import retired
from .academy_pages import (academy_pages, b_academy_app, b_academy_classroom, b_academy_credentials, b_academy_glance, b_academy_guides, b_academy_map,
                            b_academy_modules, b_academy_programmes, b_academy_read)
from . import chapters as ch
from . import check as check_page
from . import workshop_pages
from . import platform_pages
import math
import re

from .layout import (Ctx, actions, breadcrumbs, btn, card, chip, compass_picture, document, eyebrow, notice, orbit_deco,
                     page_hero, picture, scenery, section, section_head, status_flag, text_link, ticks)
from .layout import scene_art_compass, scene_band, scene_hero, scene_link
from .layout import moving_scenery
from .layout import AMBIENT, hero_layer, slogan
from .util import STATIC, attrs, esc, fmt_date, iso_date, strip_tags, truncate

Crumbs = Optional[List[Tuple[str, Optional[str]]]]


def crumbs_of(page: Dict[str, Any]) -> Crumbs:
    return [(c[0], c[1]) for c in page.get("crumbs", [])] or None


# ---------------------------------------------------------------- structured data
def org_ld(ctx: Ctx) -> Dict[str, Any]:
    site = ctx.s.site
    org = site["organisation"]
    data: Dict[str, Any] = {
        "@type": "Organization", "@id": ctx.base + "/#organization", "name": site["name"],
        "url": ctx.base + "/", "logo": ctx.base + "/static/icons/icon-512.png",
        "slogan": site["mission"], "description": site["what_we_are"],
        "address": {"@type": "PostalAddress", "addressLocality": org["city"],
                    "addressRegion": org["region"], "addressCountry": org["country"]},
        "founder": {"@id": ctx.base + "/about/founder/#person"},
    }
    same = [s["url"] for s in site["social"] if s.get("confirmed") and s.get("owner") == "company"]
    if same:
        data["sameAs"] = same
    return data


def person_ld(ctx: Ctx) -> Dict[str, Any]:
    f = ctx.s.site["founder"]
    data: Dict[str, Any] = {"@type": "Person", "@id": ctx.base + "/about/founder/#person", "name": f["name"],
                            "jobTitle": f["role"], "worksFor": {"@id": ctx.base + "/#organization"},
                            "url": ctx.base + "/about/founder/"}
    same = [s["url"] for s in ctx.s.site["social"] if s.get("confirmed") and s.get("owner") == "founder"]
    if same:
        data["sameAs"] = same
    return data


def website_ld(ctx: Ctx) -> Dict[str, Any]:
    return {"@type": "WebSite", "@id": ctx.base + "/#website", "url": ctx.base + "/", "name": ctx.s.site["name"],
            "inLanguage": "en-CA", "publisher": {"@id": ctx.base + "/#organization"},
            "potentialAction": {"@type": "SearchAction", "target": ctx.base + "/resources/?q={search_term_string}",
                                "query-input": "required name=search_term_string"}}


def article_ld(ctx: Ctx, item: Any, url: str) -> Dict[str, Any]:
    data: Dict[str, Any] = {"@type": "Article", "headline": item.title, "description": item.summary,
                            "inLanguage": "en-CA", "mainEntityOfPage": ctx.base + url,
                            "publisher": {"@id": ctx.base + "/#organization"}}
    if item.get("author_person"):
        data["author"] = {"@id": ctx.base + "/about/founder/#person"}
    else:
        data["author"] = {"@id": ctx.base + "/#organization"}
    if item.get("date") and not item.is_draft:
        data["datePublished"] = iso_date(item.get("date"))
    if item.get("updated") and not item.is_draft:
        data["dateModified"] = iso_date(item.get("updated"))
    return data


# ---------------------------------------------------------------- shared pieces
SR_TITLES = {"areas": "Research areas", "projects": "Projects", "publications": "Publications",
             "library": "All resources", "timeline": "Timeline",
             "contacts": "Ways to reach us"}


def wrap_block(ctx: Ctx, b: Dict[str, Any], inner: str, *, head: bool = True, wrap: str = "wrap") -> str:
    hid = f"{b['id']}-title" if b.get("id") and b.get("title") else None
    aside = text_link(b["link"]["href"], b["link"]["label"]) if b.get("link") else ""
    head_html = section_head(ctx, eyebrow_text=b.get("eyebrow"), title=b.get("title"), intro=b.get("intro"),
                             center=b.get("center", False), hid=hid, aside=aside) if head else ""
    # A section without a visible title still gets a heading for screen readers, so its h3s never
    # follow the page's h1 directly (no skipped heading levels).
    hidden_title = b.get("sr_title") or SR_TITLES.get(b.get("type", ""))
    if head and not b.get("title") and hidden_title:
        head_html = f'<h2 class="vh">{esc(hidden_title)}</h2>' + head_html
    return section(head_html + inner, sid=b.get("id"), band=b.get("band", False), tight=b.get("tight", False),
                   label_id=hid, wrap=wrap)


def labels_for(ctx: Ctx, item: Any) -> Tuple[str, str, str]:
    return (ctx.s.label("formats", item.get("format")), ctx.s.label("levels", item.get("level")),
            ctx.s.label("topics", item.get("topic")))


def source_status(src: Dict[str, Any]) -> str:
    if src.get("verified"):
        return f'<span class="source-status">{icon("check", 13)}Link checked {esc(fmt_date(src["verified"]))}</span>'
    return f'<span class="source-status source-status--pending">{icon("alert", 13)}Verification pending</span>'


def resource_card(ctx: Ctx, item: Any, delay: int = 0, library: bool = False) -> str:
    fmt, level, topic = labels_for(ctx, item)
    availability = item.get("availability", "available")
    planned = availability == "planned"
    external = availability == "external"
    facts: List[str] = []
    status = ""
    if external:
        src = item.sources[0] if item.sources else {}
        facts.append(esc(item.get("publisher") or src.get("publisher", "")))
        if item.get("year"):
            facts.append(esc(str(item.get("year"))))
        status = source_status(src)
        title_html = (f'<a href="{esc(item.url)}" rel="noopener noreferrer">{esc(item.title)}'
                      f'<span class="vh"> (external link)</span></a>')
    elif planned:
        status = chip("Planned", "plan")
        title_html = esc(item.title)
    elif availability == "link":
        facts.append(esc(item.get("note", "")))
        title_html = f'<a href="{esc(item.url)}">{esc(item.title)}</a>'
    else:
        if item.minutes:
            facts.append(f"{item.minutes} min read")
        facts.append(esc(ctx.s.label("evidence", item.get("evidence"))))
        if ctx.dev and item.is_draft:
            status = chip("Draft", "draft")
        title_html = f'<a href="{esc(item.url)}">{esc(item.title)}</a>'
    facts_html = '<ul class="facts">' + "".join(f"<li>{f}</li>" for f in facts if f) + "</ul>" if facts else "<span></span>"
    data = ""
    if library:
        hay = " ".join([item.title, item.summary, topic, level, fmt, " ".join(item.get("tags", []))])
        data = attrs(data_item=True, data_topic=item.get("topic"), data_level=item.get("level"),
                     data_format=item.get("format"), data_search=hay)
    cls = "card resource-card reveal" + (" card--planned" if planned else "")
    anchor = attrs(id=item.id if (external and not library) else None)
    return (f'<article{anchor} class="{cls}"{data}{attrs(data_delay=str(delay) if delay else None)}>'
            f'<p class="card-meta">{esc(fmt)} <span class="sep" aria-hidden="true"></span> {esc(level)}'
            f' <span class="sep" aria-hidden="true"></span> {esc(topic)}</p>'
            f'<h3>{title_html}</h3><p>{ctx.mdi(item.summary)}</p>'
            f'<div class="card-foot">{facts_html}{status}</div></article>')


def insight_card(ctx: Ctx, item: Any, delay: int = 0) -> str:
    kind = ctx.s.label("insight_types", item.get("type"))
    when = fmt_date(item.get("date")) if (item.get("date") and not item.is_draft) else ("Draft" if ctx.dev else "")
    chips_html = chip("Draft", "draft") if (ctx.dev and item.is_draft) else ""
    # An article in a series carries its series and episode number in place of its kind ("Making AUTONUITY · 01";
    # docs/22, W3). The article page names both.
    return card(ctx, title=item.title, text=item.summary, href=item.url, meta=[ch.series_label(ctx, item) or kind, when],
                chips=chips_html, delay=delay)


def ref(ctx: Ctx, path: str) -> Any:
    """Resolve 'research.areas'-style references so pages reuse shared data instead of copying it."""
    head, *rest = path.split(".")
    value: Any = {"research": ctx.s.research, "site": ctx.s.site,
                  "northstar": ctx.s.northstar, "impact": ctx.s.impact, "institutions": ctx.s.institutions}[head]
    for key in rest:
        value = value[key]
    return value


# ---------------------------------------------------------------- block renderers
def b_cards(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    cols = b.get("columns", 3)
    out = []
    items = b.get("items") or ref(ctx, b["source"])
    # A card with "opens" (a month of the founder's 2027 roadmap) is shown from Day 1, marked as coming until then.
    for it in items:
        if it.get("opens") and not catalogue.MONTH.match(str(it["opens"])):
            raise ValueError(f"{page.get('url')}: the card {it.get('title')} opens {it['opens']!r}; write it like 2027-04")
    now = catalogue.current(ctx.s.catalogue)
    for i, it in enumerate(items):
        label = it.get("chip") or b.get("chip")
        chips_html = chip(label, it.get("chip_kind") or b.get("chip_kind", "plain")) if label else ""
        if it.get("opens") and it["opens"] > now:
            chips_html = chip("Coming " + catalogue.month_label(it["opens"]), "plan")
        foot = ""
        if it.get("href") and it.get("cta"):
            foot = (f'<span class="text-link">{esc(it["cta"])}</span>'
                    f'<span class="arrow" aria-hidden="true">{icon("arrow", 15)}</span>')
        body_html = ticks(it["points"], ctx) if it.get("points") else ""
        out.append(card(ctx, title=it["title"], text=it.get("text", ""), href=it.get("href"), icon_name=it.get("icon"),
                        meta=it.get("meta"), chips=chips_html, planned=it.get("planned", b.get("planned", False)),
                        index=f"{i + 1:02d}" if b.get("numbered") else None, delay=(i % 4) * 70, foot=foot,
                        cls="card--feature" if b.get("feature") else "", body_html=body_html))
    return wrap_block(ctx, b, f'<div class="grid grid-{cols}">{"".join(out)}</div>')


# The master artwork's lettering, for its text alternative: the name and the definition of autonuity (Dec 12, 2026).
LOGO_FULL_ALT = ("The AUTONUITY logo: the North Star above the name AUTONUITY and the line \u201cThe ability to understand, "
                 "question and use autonomous technologies thoughtfully.\u201d")


def figcap(ctx: Ctx, a: Dict[str, Any]) -> str:
    """A logo's caption, only when the content gives one: the logos speak for themselves (the founder, Dec 12, 2026,
    on the caption under the logo on About: "that's not good"). The text alternative still names them."""
    return f'<figcaption>{ctx.mdi(a["caption"])}</figcaption>' if a.get("caption") else ""


def aside_html(ctx: Ctx, a: Dict[str, Any], level: int = 3) -> str:
    """A side panel. In a page hero it follows the h1, so its headings are h2 (level=2)."""
    kind = a["type"]
    h = f"h{level}"
    if kind == "definition":
        # About's opening (Round 2 revised review, Dec 15, 2026; docs/27): the compass floats on the quiet sky and the
        # definition is live text, so the boxed master artwork no longer competes with the wordmark in the header.
        term = a.get("term", "autonuity")
        return (f'<figure class="define">{compass_picture(sizes="(max-width: 900px) 112px, 176px", cls="define-compass")}'
                f'<figcaption><span class="define-term">{esc(term)}</span> <span class="define-kind">{esc(a.get("kind", "noun"))}</span>'
                f'<span class="define-text">{ctx.mdi(a["text"])}</span></figcaption></figure>')
    if kind == "logo-full":  # the master artwork, whole and large enough to read its definition (founder, Dec 12, 2026)
        return (f'<figure class="logo-tile logo-tile--full reveal">{picture("logo-full", alt=a.get("alt", LOGO_FULL_ALT), sizes="(max-width: 640px) 100vw, (max-width: 900px) 560px, 500px")}'
                f'{figcap(ctx, a)}</figure>')
    if kind == "ticks":
        title = f'<{h}>{esc(a["title"])}</{h}>' if a.get("title") else ""
        items = a.get("items") or ref(ctx, a["source"])
        return f'<div class="card reveal">{title}{ticks(items, ctx, a.get("negative", False))}</div>'
    if kind == "steps":
        items = "".join(f'<li><div><{h}>{esc(s["title"])}</{h}><p>{ctx.mdi(s["text"])}</p></div></li>' for s in a["items"])
        return f'<ol class="steps reveal">{items}</ol>'
    if kind == "card":
        chips_html = chip(a["chip"], a.get("chip_kind", "plain")) if a.get("chip") else ""
        return card(ctx, title=a["title"], text=a.get("text", ""), href=a.get("href"), icon_name=a.get("icon"),
                    chips=chips_html, body_html=ticks(a["points"], ctx) if a.get("points") else "", level=level)
    if kind == "notice":
        return notice(a.get("title", ""), ctx.mdi(a["text"]), a.get("kind", "warning"))
    if kind == "logo":  # the official logo: the founder's file of Dec 12, 2026, with AUTONUITY in its lettering
        return (f'<figure class="logo-tile reveal">{picture("wordmark", alt=a.get("alt", "The AUTONUITY logo: the North Star"), sizes="(max-width: 900px) 80vw, 420px")}'
                f'{figcap(ctx, a)}</figure>')
    if kind == "symbol":
        return (f'<figure class="logo-tile reveal">{picture("north-star", alt=a.get("alt", "The North Star symbol"), sizes="(max-width: 900px) 60vw, 380px")}'
                f'{figcap(ctx, a)}</figure>')
    if kind == "facts":
        rows = "".join(f'<div><dt>{esc(r["k"])}</dt><dd>{ctx.mdi(r["v"])}</dd></div>' for r in a["items"])
        title = f'<{h}>{esc(a["title"])}</{h}>' if a.get("title") else ""
        return f'<div class="card reveal">{title}<dl class="kv">{rows}</dl></div>'
    if kind == "form":
        return render_form(ctx, a["form"], heading=a.get("heading"), intro=a.get("intro"), heading_level=2)
    if kind == "html":
        return a["html"]
    raise ValueError(f"unknown aside type '{kind}'")


def b_split(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    hid = f"{b['id']}-title" if b.get("id") else None
    left = ('<div class="split-text">' + eyebrow(b.get("eyebrow"))
            + (f'<h2{attrs(id=hid)}>{slogan(b["title"]) if b["title"] == ctx.s.site["mission"] else ctx.mdi(b["title"])}</h2>'
               if b.get("title") else "")
            + (f'<div class="prose">{ctx.md(b["text"])}</div>' if b.get("text") else "")
            + actions(b.get("actions")) + '</div>')
    right = aside_html(ctx, b["aside"]) if b.get("aside") else ""
    cls = "split" + (" split--wide-left" if b.get("wide_left") else "")
    first, second = (right, left) if b.get("reverse") else (left, right)
    inner = f'<div class="{cls}"><div class="reveal">{first}</div><div>{second}</div></div>'
    return section(inner, sid=b.get("id"), band=b.get("band", False), tight=b.get("tight", False), label_id=hid)


def b_definition(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """Our philosophy, set as a dictionary entry (the facelift of Dec 12, 2026): the word large, its part of speech
    beside it, the definition word for word beneath it, then any further line as the example sentence. All of it stays
    real, selectable text."""
    hid = f"{b.get('id', 'philosophy')}-title"
    m = re.match(r"^(.*?)\s*(\([^)]*\))\s*$", b["title"])
    word, pos = (m.group(1), m.group(2)) if m else (b["title"], "")
    paras = [p.strip() for p in b.get("text", "").split("\n\n") if p.strip()]
    # A pronunciation, when the entry gives one, stands before the part of speech (the word-origin brief, Dec 16, 2026).
    if b.get("pron"):
        pos = f'{b["pron"]}\u00a0· {pos.strip("()")}' if pos else b["pron"]
    term = (f'<h2 class="definition-term"{attrs(id=hid)}><span class="definition-word">{esc(word)}</span>'
            + (f' <span class="definition-pos">{esc(pos)}</span>' if pos else "") + '</h2>')
    definition = f'<p class="definition-text">{ctx.mdi(paras[0])}</p>' if paras else ""
    # A further line reads as the entry's example sentence (Dec 13, 2026), as a dictionary sets it: in italic, labelled.
    notes = "".join(f'<p class="definition-example"><span class="definition-example-k">Example<span class="vh">:</span></span> '
                    f'<span class="definition-example-t">{ctx.mdi(p)}</span></p>' for p in paras[1:])
    orbit = ('<span class="definition-orbit" aria-hidden="true"><span class="ring ring--1"><i></i></span>'
             '<span class="ring ring--2"><i></i></span><span class="ring ring--3"></span></span>')
    link = f'<p class="definition-link">{text_link(b["link"]["href"], b["link"]["label"])}</p>' if b.get("link") else ""
    inner = f'<div class="definition reveal" data-anim>{orbit}{eyebrow(b.get("eyebrow"))}{term}{definition}{notes}{link}</div>'
    return section(inner, sid=b.get("id"), band=b.get("band", False), label_id=hid)


def curriculum_ref(ctx: Ctx, ref: str) -> Tuple[str, str]:
    """A module of the draft curriculum by reference, so a course code and its title come from the curriculum files and
    can never drift apart: "north-star:03" (the simulator's eight modules) or "<programme>:<n>" (an Academy programme's
    module n, for example "youth:2"). Returns the code ("Youth · 02") and the module's title."""
    group, _, n = ref.partition(":")
    if group == "north-star":
        mod = next((m for m in ctx.s.northstar["modules"] if m["number"] == n), None)
        if mod is None:
            raise ValueError(f"curriculum reference {ref!r}: North Star has no module {n}")
        return f"North Star · {mod['number']}", mod["title"]
    pkg = ctx.s.academy["programmes"].get(group)
    if pkg is None or not n.isdigit() or not 1 <= int(n) <= len(pkg["modules"]):
        raise ValueError(f"curriculum reference {ref!r}: no such programme or module")
    mod = pkg["modules"][int(n) - 1]
    return f"{pkg['programme']['short']} · {int(mod['number']):02d}", mod["title"]


def b_marquee(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """A slow band of topics (the facelift of Dec 12, 2026). It follows the ambience setting (slower in Calm, still
    when motion is off or reduced) and pauses on hover. Assistive technology reads the list once; its copy is hidden.
    Since Dec 13, 2026 an item may name a module of the draft curriculum ({"ref": ...}): it then shows the module's code
    and title, as a course catalogue does."""
    hid = f"{b.get('id', 'topics')}-label"

    def item(t: Any) -> str:
        if isinstance(t, dict):
            code, title = curriculum_ref(ctx, t["ref"])
            return (f'<li><span class="marquee-code">{esc(code)}</span><span class="vh">: </span>'
                    f'<span class="marquee-title">{esc(title)}</span></li>')
        return f"<li>{esc(t)}</li>"
    items = "".join(item(t) for t in b["items"])
    return (f'<section class="marquee"{attrs(id=b.get("id"), aria_labelledby=hid)} data-anim>'
            f'<p class="marquee-label"{attrs(id=hid)}>{esc(b["label"])}</p>'
            f'<div class="marquee-viewport"><div class="marquee-track"><ul class="marquee-list">{items}</ul>'
            f'<ul class="marquee-list" aria-hidden="true">{items}</ul></div></div></section>')


def b_steps(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    items = b.get("items") or ref(ctx, b["source"])
    # Shared questions keep their own words: North Star's demonstration (the overview's, word for word) names its
    # text "prompt", and the home page shows those prompts without their options or answers.
    items = [{"title": s["title"], "text": s["text"] if "text" in s else s["prompt"]} for s in items]
    return b_split(ctx, page, {**b, "aside": {"type": "steps", "items": items}})


def b_faq(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    items = b["items"]
    rows = "".join(f'<details><summary>{esc(q["q"])}</summary><div class="answer">{ctx.md(q["a"])}</div></details>'
                   for q in items)
    return wrap_block(ctx, b, f'<div class="faq reveal">{rows}</div>', wrap="wrap wrap--narrow")


def b_timeline(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """The HQ "road": the route is drawn when it scrolls into view. It shows plans and targets, never progress."""
    items = b["items"]
    stops = []
    for it in items:
        st = it.get("status")
        label = ctx.s.label("timeline_status", st) if st else ""
        key = st in ("target", "proposed")
        chip_html = chip(label, "target" if key else "plan") if label else ""
        cls = "stop" + (" is-key" if key else "") + (" is-later" if it.get("later") else "")
        stops.append(f'<li class="{cls}"><span class="stop-dot" aria-hidden="true"></span>'
                     f'<span class="when">{esc(it["when"])}</span>{chip_html}<h3>{esc(it["title"])}</h3>'
                     f'<p>{ctx.mdi(it["text"])}</p></li>')
    n = min(max(len(items), 2), 5)
    road = (f'<div class="road road--{n} reveal"><div class="road-track" aria-hidden="true"><i class="road-fill"></i></div>'
            f'<ol class="road-stops">{"".join(stops)}</ol></div>')
    note = f'<p class="small muted road-note reveal">{ctx.mdi(b["note"])}</p>' if b.get("note") else ""
    return wrap_block(ctx, b, road + note)


def b_statement(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    site = ctx.s.site
    if b.get("source") == "question":
        quote = f'<span class="q">{esc(site["question"])}</span>'
    else:
        a, c = site["statement_parts"]
        quote = f'{esc(a)} <span class="q">{esc(c)}</span>'
    principles = ""
    if b.get("principles"):
        principles = '<ul class="principles">' + "".join(
            f'<li class="principle reveal"{attrs(data_delay=str(i * 80) if i else None)}><span class="n">0{i + 1}</span>'
            f'<b>{esc(p["name"])}</b><span>{esc(p["text"])}</span></li>' for i, p in enumerate(site["principles"])) + "</ul>"
    body = (eyebrow(b.get("eyebrow")) + f'<blockquote class="reveal"><p>{quote}</p></blockquote>'
            + (f'<p class="attribution">{esc(b["attribution"])}</p>' if b.get("attribution") else "")
            + actions(b.get("actions")) + principles)
    return (f'<section class="section statement"{attrs(id=b.get("id"))}><div class="wrap">{body}</div></section>')


def b_divisions(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    lis = []
    for i, d in enumerate(ctx.s.site["divisions"]):
        lis.append(f'<li class="division reveal"{attrs(data_delay=str(i * 70) if i else None)}>'
                   f'<h3><a href="{esc(d["href"])}">{esc(d["name"])}</a></h3><p>{ctx.mdi(d["text"])}</p>'
                   f'{chip(d["status"], d["kind"])}</li>')
    return wrap_block(ctx, b, f'<ol class="divisions">{"".join(lis)}</ol>')


def b_newsletter(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    points = ticks(b["points"], ctx) if b.get("points") else ""
    left = (eyebrow(b.get("eyebrow", "Newsletter")) + f'<h2>{ctx.mdi(b["title"])}</h2>'
            + f'<p class="lede">{ctx.mdi(b["text"])}</p>' + points)
    form = render_form(ctx, "newsletter", variant="plain")
    inner = f'<div class="newsletter-panel reveal"><div class="stack">{left}</div><div>{form}</div></div>'
    return section(inner, sid=b.get("id", "newsletter"), tight=b.get("tight", False))


def b_cta(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    head = (f'<div class="section-head section-head--center reveal">{eyebrow(b.get("eyebrow"))}'
            f'<h2>{ctx.mdi(b["title"])}</h2>' + (f'<p class="lede">{ctx.mdi(b["text"])}</p>' if b.get("text") else "")
            + actions(b.get("actions")) + "</div>")
    return section(head, sid=b.get("id"), band=b.get("band", True), tight=b.get("tight", False))


def b_notice(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    return section(f'<div class="reveal">{notice(b.get("title", ""), ctx.mdi(b["text"]), b.get("kind", "warning"))}</div>',
                   tight=True, sid=b.get("id"))


def b_table(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    head = "".join(f'<th scope="col">{esc(c)}</th>' for c in b["columns"])
    rows = "".join("<tr>" + "".join(f"<td>{ctx.mdi(str(c))}</td>" for c in r) + "</tr>" for r in b["rows"])
    caption = f"<caption>{ctx.mdi(b['caption'])}</caption>" if b.get("caption") else ""
    table = f'<div class="table-wrap reveal"><table class="data-table">{caption}<thead><tr>{head}</tr></thead><tbody>{rows}</tbody></table></div>'
    return wrap_block(ctx, b, table)


def b_form(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    form_html = render_form(ctx, b["form"], heading=b.get("heading"), intro=b.get("form_intro"))
    if not (b.get("title") or b.get("text") or b.get("points")):
        return section(form_html, sid=b.get("id"), wrap="wrap wrap--narrow")
    hid = f"{b.get('id', b['form'])}-title"
    left = (eyebrow(b.get("eyebrow")) + (f'<h2 id="{esc(hid)}">{ctx.mdi(b["title"])}</h2>' if b.get("title") else "")
            + (f'<div class="prose">{ctx.md(b["text"])}</div>' if b.get("text") else "")
            + (ticks(b["points"], ctx) if b.get("points") else "")
            + (notice(b["notice"].get("title", ""), ctx.mdi(b["notice"]["text"]), b["notice"].get("kind", "info"))
               if b.get("notice") else ""))
    inner = f'<div class="split"><div class="stack reveal">{left}</div><div>{form_html}</div></div>'
    return section(inner, sid=b.get("id"), band=b.get("band", False), label_id=hid)


def tm(text: str) -> str:
    """Escape text and raise the trademark sign, as the header does."""
    return esc(text).replace("™", "<sup>™</sup>")


def b_resources(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    items: List[Any] = []
    if b.get("ids"):
        items = [r for r in (ctx.s.resource(i) for i in b["ids"]) if r]
    else:
        flt = b.get("filter", {})
        for r in ctx.s.resources:
            def value(k: str) -> Any:
                return r.get(k, "available" if k == "availability" else None)
            if all((value(k) in v) if isinstance(v, list) else (value(k) == v) for k, v in flt.items()):
                items.append(r)
    if not items:
        empty = b.get("empty", "Nothing here yet.")
        return wrap_block(ctx, b, f'<div class="empty-state reveal"><p>{ctx.mdi(empty)}</p></div>')
    cols = b.get("columns", 3)
    cards = "".join(resource_card(ctx, r, delay=(i % 3) * 70) for i, r in enumerate(items))
    return wrap_block(ctx, b, f'<div class="grid grid-{cols}">{cards}</div>')


def b_insights(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    items = ctx.s.insights[: b.get("limit", 99)]
    if not items:
        return wrap_block(ctx, b, f'<div class="empty-state reveal"><h3>No articles yet</h3><p>{ctx.mdi(b.get("empty", ""))}</p></div>')
    cards = "".join(insight_card(ctx, it, delay=(i % 3) * 70) for i, it in enumerate(items))
    return wrap_block(ctx, b, f'<div class="grid grid-{b.get("columns", 3)}">{cards}</div>')


def b_path(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    lis = []
    for step in b["steps"]:
        item = ctx.s.resource(step["id"]) if step.get("id") else None
        if item and item.has_page:
            meta = f"{item.minutes} min · {ctx.s.label('levels', item.get('level'))}"
            lis.append(f'<li><a href="{esc(item.url)}">{esc(step.get("label") or item.title)}</a><span>{esc(step.get("note") or meta)}</span></li>')
        elif step.get("href"):
            lis.append(f'<li><a href="{esc(step["href"])}">{esc(step["label"])}</a><span>{esc(step.get("note", ""))}</span></li>')
        else:
            lis.append(f'<li><b>{esc(step["label"])}</b><span>{esc(step.get("note", "Coming soon"))}</span></li>')
    return wrap_block(ctx, b, f'<ol class="path reveal">{"".join(lis)}</ol>')


def b_library(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    tax = ctx.s.tax
    topics = '<button class="topic-chip" type="button" data-filter-topic="all" aria-pressed="true">All topics</button>' + "".join(
        f'<button class="topic-chip" type="button" data-filter-topic="{esc(t["id"])}" aria-pressed="false">{esc(t["label"])}</button>'
        for t in tax["topics"] if any(r.get("topic") == t["id"] for r in ctx.s.resources))
    levels = '<option value="all">All levels</option>' + "".join(f'<option value="{esc(t["id"])}">{esc(t["label"])}</option>' for t in tax["levels"])
    formats = '<option value="all">All formats</option>' + "".join(
        f'<option value="{esc(t["id"])}">{esc(t["label"])}</option>' for t in tax["formats"]
        if any(r.get("format") == t["id"] for r in ctx.s.resources))
    in_hero = bool((page.get("hero") or {}).get("search"))
    search = "" if in_hero else f'''<div class="searchbar">{icon("search", 20)}<label class="vh" for="library-q">Search the library</label>
    <input id="library-q" type="search" placeholder="Search by title, topic or keyword" autocomplete="off" data-filter-q></div>'''
    tools = f'''<div class="library-tools{" library-tools--after-hero" if in_hero else ""} reveal" data-js-only>
  {search}
  <div class="filter-row">
    <div class="topic-chips" role="group" aria-label="Filter by topic">{topics}</div>
    <div class="selects">
      <div class="select-wrap"><label for="library-level">Level</label><select id="library-level" data-filter-level>{levels}</select></div>
      <div class="select-wrap"><label for="library-format">Format</label><select id="library-format" data-filter-format>{formats}</select></div>
    </div>
  </div>
</div>
<div class="results-bar"><p data-results-count aria-live="polite">Showing all {len(ctx.s.resources)} resources</p>
  <button type="button" class="btn btn-ghost btn-sm" data-filter-reset hidden>Clear filters</button></div>'''
    cards = "".join(resource_card(ctx, r, library=True) for r in ctx.s.resources)
    empty = ('<div class="empty-state" data-library-empty hidden><h3>No resources match those filters</h3>'
             '<p>Try a broader word or clear the filters. You can also <a href="/community/contribute/">suggest a resource</a>.</p></div>')
    return wrap_block(ctx, b, tools + f'<div class="grid grid-3" data-library>{cards}</div>' + empty)


def b_glossary(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    terms = sorted(ctx.s.glossary["terms"], key=lambda t: t["term"].lower())
    by_id = {t["id"]: t for t in terms}
    groups: Dict[str, List[Dict[str, Any]]] = {}
    for t in terms:
        groups.setdefault(t["term"][0].upper(), []).append(t)
    az = "".join(f'<li><a href="#letter-{L.lower()}">{L}</a></li>' if L in groups else f'<li><span>{L}</span></li>'
                 for L in "ABCDEFGHIJKLMNOPQRSTUVWXYZ")
    out = []
    for letter, items in groups.items():
        rows = []
        for t in items:
            see = ""
            if t.get("see"):
                links = ", ".join(f'<a href="#term-{esc(s)}">{esc(by_id[s]["term"])}</a>' for s in t["see"] if s in by_id)
                see = f'<span class="see">See also: {links}</span>' if links else ""
            src = ""
            if t.get("source"):
                src = f' <span class="see">Source: {ctx.mdi(t["source"])}</span>'
            rows.append(f'<div class="term" id="term-{esc(t["id"])}" data-term="{esc(t["term"])}"><dt>{esc(t["term"])}</dt>'
                        f'<dd>{ctx.mdi(t["def"])}{(" " + see) if see else ""}{src}</dd></div>')
        out.append(f'<section class="glossary-group" id="letter-{letter.lower()}" data-group aria-label="{letter}">'
                   f'<h2>{letter}</h2><dl>{"".join(rows)}</dl></section>')
    tools = (f'<div class="library-tools" data-js-only><div class="searchbar">{icon("search", 20)}'
             f'<label class="vh" for="glossary-q">Filter the glossary</label>'
             f'<input id="glossary-q" type="search" placeholder="Filter {len(terms)} terms" autocomplete="off" data-glossary-q></div>'
             f'<p class="small muted" data-glossary-count aria-live="polite"></p></div>')
    inner = tools + f'<ul class="az" aria-label="Jump to letter">{az}</ul><div data-glossary>{"".join(out)}</div>'
    return wrap_block(ctx, b, inner, wrap="wrap wrap--narrow")


def b_publications(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    pubs = ctx.s.publications
    if not pubs:
        inner = (f'<div class="empty-state reveal"><h3>{esc(b.get("empty_title", "No publications yet"))}</h3>'
                 f'<p>{ctx.mdi(b.get("empty", ""))}</p></div>')
        return wrap_block(ctx, b, inner)
    cards = []
    for i, p in enumerate(pubs):
        label = ctx.s.label("evidence", p.get("evidence"))
        when = fmt_date(p.get("date")) if p.get("date") else ""
        chips_html = chip(label, "ok" if p.get("evidence") == "peer-reviewed" else "plain")
        cards.append(card(ctx, title=p.title, text=p.summary, href=p.url, meta=[when], chips=chips_html, delay=(i % 3) * 70))
    return wrap_block(ctx, b, f'<div class="grid grid-3">{"".join(cards)}</div>')


def b_evidence(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    rows = "".join(f'<li><span>{chip(e["label"], e.get("chip", "plain"))}</span><span>{ctx.mdi(e["text"])}</span></li>'
                   for e in ctx.s.tax["evidence"] if (not b.get("only")) or e["id"] in b["only"])
    return wrap_block(ctx, b, f'<ul class="legend reveal">{rows}</ul>', wrap="wrap wrap--narrow")


def areas_map(ctx: Ctx, areas: Sequence[Dict[str, Any]]) -> str:
    """Six research areas around one question. The links work everywhere; the lines and pulses are decoration."""
    lines, nodes, labels = [], [], []
    for i, a in enumerate(areas):
        ang = math.radians(-90 + i * 360 / len(areas))
        x, y = round(300 + 210 * math.cos(ang), 1), round(300 + 210 * math.sin(ang), 1)
        aid = esc(a["id"])
        lines.append(f'<line class="am-link am-{aid}" x1="300" y1="300" x2="{x}" y2="{y}"/>'
                     f'<line class="am-flow am-f{i}" x1="300" y1="300" x2="{x}" y2="{y}" pathLength="100"/>')
        nodes.append(f'<circle class="am-node am-{aid}" cx="{x}" cy="{y}" r="9"/>'
                     f'<text class="am-num" x="{x}" y="{y}" dy=".35em">{i + 1:02d}</text>')
        labels.append(f'<li class="am-label am-pos-{i}"><a href="/research/areas/#{aid}" data-area="{aid}">'
                      f'<span class="n">{i + 1:02d}</span> {esc(a.get("short", a["title"]))}</a></li>')
    ring = " ".join(f'{round(300 + 210 * math.cos(math.radians(-90 + i * 60)), 1)},{round(300 + 210 * math.sin(math.radians(-90 + i * 60)), 1)}'
                    for i in range(6))
    svg = (f'<svg class="am-svg" viewBox="0 0 600 600" aria-hidden="true" focusable="false">'
           f'<circle class="am-orbit" cx="300" cy="300" r="210"/><circle class="am-orbit am-orbit--in" cx="300" cy="300" r="128"/>'
           f'<polygon class="am-ring" points="{ring}"/>{"".join(lines)}{"".join(nodes)}</svg>')
    core = (f'<div class="am-core"><span class="am-k">One question</span>'
            f'<p>{esc(ctx.s.site["question"])}</p></div>')
    return (f'<div class="areas-map reveal" data-areas-map data-anim>{svg}{core}'
            f'<ol class="am-labels" aria-label="Research areas">{"".join(labels)}</ol></div>')


def b_areas(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    out = []
    for i, a in enumerate(ctx.s.research["areas"]):
        qs = "".join(f"<li>{ctx.mdi(q)}</li>" for q in a.get("questions", [])) if b.get("questions") else ""
        body = f'<ul class="area-questions">{qs}</ul>' if qs else ""
        href = None if b.get("questions") else f"/research/areas/#{a['id']}"
        c = card(ctx, title=a["title"], text=a["summary"], icon_name=a.get("icon"), href=href, index=f"{i + 1:02d}",
                 delay=(i % 3) * 70, body_html=body)
        if b.get("questions"):
            c = c.replace('<article class="card', f'<article id="{esc(a["id"])}" class="card', 1)
        if b.get("map"):
            c = c.replace('class="card', f'data-area="{esc(a["id"])}" class="card', 1)
        out.append(c)
    grid = f'<div class="grid grid-{b.get("columns", 3)}">{"".join(out)}</div>'
    if b.get("map"):
        grid = areas_map(ctx, ctx.s.research["areas"]) + grid
    return wrap_block(ctx, b, grid)


def b_loop(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """An interactive diagram of the agent loop and the points where people stay in control.
    Without JavaScript every part is listed in order; with it, tabs show one part at a time."""
    d = ctx.s.diagrams["agent_loop"]
    parts = d["stages"] + d["checks"]
    labels = "".join(f'<span class="ln ln-{esc(s["id"])}"><b>{esc(s["n"])}</b>{esc(s["title"])}</span>' for s in d["stages"])
    figure = ('<div class="loop-figure" aria-hidden="true"><svg class="loop-svg" viewBox="0 0 400 400" focusable="false">'
              '<circle class="loop-track" cx="200" cy="200" r="150"/>'
              '<circle class="loop-flow" cx="200" cy="200" r="150" pathLength="100"/>'
              '<line class="loop-spoke" x1="200" y1="200" x2="306" y2="306"/></svg>'
              '<span class="loop-signal"><i></i></span><span class="loop-gate"><i></i></span>'
              f'<span class="loop-gate-label">{esc(d["gate_label"])}</span>'
              f'<span class="loop-core">{icon("user", 22)}<b>{esc(d["core_title"])}</b><span>{esc(d["core_text"])}</span></span>'
              f'{labels}</div>')
    tabs, views = [], []
    for i, p in enumerate(parts):
        pid = esc(p["id"])
        group = "stage" if i < len(d["stages"]) else "check"
        num = f'<b>{esc(p["n"])}</b>' if p.get("n") else icon("shield" if p["id"] == "approval" else ("log" if p["id"] == "records" else "pause"), 15)
        tabs.append(f'<button type="button" class="loop-tab loop-tab--{group}" role="tab" id="loop-tab-{pid}" aria-controls="loop-{pid}" '
                    f'aria-selected="{"true" if i == 0 else "false"}" tabindex="{0 if i == 0 else -1}" data-loop-tab="{pid}">{num} {esc(p["title"])}</button>')
        views.append(f'<div class="loop-view loop-view--{group}" id="loop-{pid}" data-loop-view="{pid}">'
                     f'<p class="loop-kicker">{esc(p["kicker"])}</p><h3>{esc(p["title"])}</h3><p>{ctx.mdi(p["text"])}</p></div>')
    split = len(d["stages"])
    tablist = (f'<div class="loop-tabs" role="tablist" aria-label="{esc(d["tabs_label"])}" data-js-only>'
               f'<span class="loop-group" aria-hidden="true">{esc(d["stages_label"])}</span>{"".join(tabs[:split])}'
               f'<span class="loop-group" aria-hidden="true">{esc(d["checks_label"])}</span>{"".join(tabs[split:])}</div>')
    chips_html = '<div class="chips">' + "".join(chip(c, "plain") for c in d.get("chips", [])) + "</div>"
    panel = f'<div class="loop-panel">{chips_html}{tablist}<div class="loop-views">{"".join(views)}</div>' \
            f'<p class="small muted loop-note">{ctx.mdi(d["note"])}</p></div>'
    blk = dict(b)
    for k in ("eyebrow", "title", "intro"):
        blk.setdefault(k, d.get(k))
    return wrap_block(ctx, blk, f'<div class="loop reveal" data-loop data-active="{esc(parts[0]["id"])}" data-anim>{figure}{panel}</div>')


def b_projects(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    out = []
    areas = {a["id"]: a["title"] for a in ctx.s.research["areas"]}
    for i, p in enumerate(ctx.s.research["projects"]):
        status = ctx.s.label("project_status", p["status"])
        chips_html = chip(status, "plan" if p["status"] in ("proposed", "planned") else "draft")
        facts = [{"k": "Research area", "v": areas.get(p["area"], p["area"])},
                 {"k": "Intended output", "v": p["output"]},
                 {"k": "Evidence type", "v": ctx.s.label("evidence", p["evidence"])}]
        rows = "".join(f'<div><dt>{esc(r["k"])}</dt><dd>{esc(r["v"])}</dd></div>' for r in facts)
        out.append(card(ctx, title=p["title"], text=p["summary"], chips=chips_html, planned=True, delay=(i % 2) * 70,
                        body_html=f'<dl class="kv">{rows}</dl>'))
    return wrap_block(ctx, b, f'<div class="grid grid-2">{"".join(out)}</div>')


def b_founder(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    f = ctx.s.site["founder"]
    socials = []
    for s in ctx.s.site["social"]:
        if s.get("owner") == "founder" and ctx.show(s):
            pending = "" if s.get("confirmed") else " " + chip("Handle to confirm", "draft")
            socials.append(f'<a href="{esc(s["url"])}" rel="me noopener">{icon(s["icon"], 18)}{esc(s["label"])} · {esc(s["handle"])}</a>{pending}')
    facts = "".join(f'<li><b>{esc(k["k"])}</b><span>{ctx.mdi(k["v"])}</span></li>' for k in f["facts"])
    portrait = (f'<div class="portrait reveal" role="img" aria-label="Portrait placeholder for {esc(f["name"])}">'
                f'<span class="ring ring--1"></span><span class="ring ring--2"></span>'
                f'<span class="initials" aria-hidden="true">{esc(f["initials"])}</span>'
                f'<span class="note">{esc(f["portrait_note"])}</span></div>')
    bio = "".join(f"<p>{ctx.mdi(p)}</p>" for p in f["bio"])
    draft = chip("Your biography of Dec 16, 2026 · two university names held until you release them", "draft") if ctx.dev else ""
    left = (f'<div class="stack">{eyebrow("Founder profile")}<h2 id="founder-title">{esc(f["name"])}</h2>'
            f'<p class="lede">{esc(f["headline"])}</p>{draft}<div class="prose">{bio}</div>'
            f'<ul class="profile-facts">{facts}</ul>'
            + (f'<div class="social-links">{"".join(socials)}</div>' if socials else "") + "</div>")
    inner = f'<div class="split split--wide-left"><div class="reveal">{left}</div><div>{portrait}</div></div>'
    return section(inner, sid="profile", label_id="founder-title")


def b_contacts(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    out = []
    for i, key in enumerate(b["keys"]):
        c = ctx.s.site["contacts"][key]
        pending = chip("Address being set up", "draft") if (ctx.dev and not c.get("confirmed")) else ""
        body = f'<p><a href="mailto:{esc(c["email"])}">{esc(c["email"])}</a></p>'
        out.append(card(ctx, title=c["label"], text=c["text"], icon_name=c.get("icon", "mail"), chips=pending,
                        body_html=body, delay=i * 70))
    return wrap_block(ctx, b, f'<div class="grid grid-{b.get("columns", 3)}">{"".join(out)}</div>')


def b_markdown(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    return wrap_block(ctx, b, f'<div class="prose reveal">{ctx.md(b["md"])}</div>', wrap="wrap wrap--read")


def b_impact(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """What our education achieves, verified. A metric shows a figure only with its date and source (checks.py
    refuses anything else); until then it says "Not yet reported". Internal targets never appear here."""
    imp = ctx.s.impact
    tiles = []
    for m in imp["metrics"]:
        if m.get("value") is not None:
            value = f'<p class="impact-value">{esc(str(m["value"]))}</p>'
            meta = (f'<p class="impact-meta">{icon("check", 13)}Verified {esc(fmt_date(m["as_of"]))} · '
                    f'{ctx.mdi(m["source"])}</p>')
        else:
            value = f'<p class="impact-value impact-value--empty">{esc(imp["empty"])}</p>'
            meta = ""
        tiles.append(f'<article class="card impact-tile reveal"><h3>{esc(m["label"])}</h3>{value}'
                     f'<p>{ctx.mdi(m["measure"])}</p>{meta}</article>')
    inner = f'<div class="grid grid-{b.get("columns", 3)} impact-grid">{"".join(tiles)}</div>'
    if b.get("principles", True):
        inner += (f'<div class="impact-principles reveal"><h3>{esc(b.get("principles_title", "How we report"))}</h3>'
                  f'{ticks(imp["principles"], ctx)}</div>')
    return wrap_block(ctx, {"title": imp["title"], "intro": imp["intro"], **b}, inner)


def b_audiences(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """The institutions we equip to deliver free education, each with its own page (institution_pages)."""
    inst = ctx.s.institutions
    items = [{"title": a["title"], "text": a["summary"], "icon": a["icon"], "href": f'{inst["hub_url"]}{a["id"]}/',
              "cta": b.get("cta", "See the resources")} for a in inst["audiences"]]
    return b_cards(ctx, page, {**b, "items": items, "columns": b.get("columns", 4)})


def gap_chart(ctx: Ctx, c: Dict[str, Any]) -> str:
    """The founding hypothesis drawn as a concept, never as data: two curves pulling apart, labelled in HTML so the
    words stay readable at every width, and described in words for screen readers."""
    svg = ('<svg viewBox="0 0 560 280" aria-hidden="true" focusable="false">'
           + "".join(f'<line class="gap-grid-line" x1="20" x2="540" y1="{y}" y2="{y}"/>' for y in (50, 110, 170, 230))
           + '<path class="gap-area" d="M20,250 C220,246 380,196 540,44 L540,196 C380,222 200,240 20,250 Z"/>'
           '<line class="gap-span" x1="470" x2="470" y1="104" y2="207"/>'
           '<path class="gap-human" d="M20,250 C200,240 380,222 540,196"/>'
           '<path class="gap-ai" d="M20,250 C220,246 380,196 540,44"/>'
           '<line class="gap-axis" x1="20" x2="540" y1="262" y2="262"/></svg>')
    legend = (f'<ul class="gap-legend"><li><span class="gap-key" aria-hidden="true"></span>{esc(c["ai"])}</li>'
              f'<li><span class="gap-key gap-key--human" aria-hidden="true"></span>{esc(c["human"])}</li>'
              f'<li><span class="gap-key gap-key--gap" aria-hidden="true"></span>{esc(c["gap"])}</li></ul>')
    return (f'<figure class="gap-figure reveal" aria-labelledby="gap-cap"><p class="vh">{esc(c["description"])}</p>{svg}'
            f'<p class="gap-time" aria-hidden="true">{esc(c["time"])} →</p>{legend}'
            f'<figcaption id="gap-cap">{esc(c["caption"])}</figcaption></figure>')


def b_gap(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """The Human Preparedness Gap ("Why it matters"; labelled the founding philosophy until Dec 12, 2026): the claim, the solution and the intended impact.
    The impact is labelled as intended; verified results live on /about/impact/ only."""
    g = ctx.s.site["gap"]
    hid = f'{b.get("id", "gap")}-title'
    a, c = g["claim"]
    head = (f'<div class="section-head section-head--center reveal">{eyebrow(b.get("eyebrow", g["eyebrow"]))}'
            f'<h2 id="{hid}">{esc(g["title"])}</h2></div>'
            f'<p class="gap-claim reveal">{esc(a)} <span class="q">{esc(c)}</span></p>')
    text = (f'<div class="reveal"><div class="prose gap-prose">{ctx.md(chr(10).join(p + chr(10) for p in g["body"]))}</div>'
            f'{actions(b.get("actions"))}</div>')
    body = (f'<div class="gap-grid">{text}{gap_chart(ctx, g["chart"])}</div>' if b.get("chart", True)
            else f'<div class="gap-grid gap-grid--single">{text}</div>')
    impact = ""
    if b.get("impact", True):
        items = "".join(f'<li class="reveal"{attrs(data_delay=str((i % 3) * 70) if i % 3 else None)}>{icon(t["icon"], 20)}'
                        f'<span>{esc(t["text"])}</span></li>' for i, t in enumerate(g["impact"]))
        impact = (f'<div class="gap-impact"><h3>{esc(g["impact_title"])}</h3><ul class="gap-impact-list">{items}</ul>'
                  f'<p class="gap-note">{ctx.mdi(g["impact_note"])}</p></div>')
    return section(head + body + impact, sid=b.get("id", "gap"), band=b.get("band", False), label_id=hid)


BLOCKS: Dict[str, Callable[[Ctx, Dict[str, Any], Dict[str, Any]], str]] = {
    "cards": b_cards, "split": b_split, "definition": b_definition, "marquee": b_marquee, "steps": b_steps, "faq": b_faq, "timeline": b_timeline,
    "statement": b_statement, "divisions": b_divisions, "newsletter": b_newsletter, "cta": b_cta,
    "notice": b_notice, "table": b_table, "form": b_form,
    "resources": b_resources, "insights": b_insights, "path": b_path, "library": b_library,
    "glossary": b_glossary, "publications": b_publications, "evidence": b_evidence, "areas": b_areas,
    "projects": b_projects, "founder": b_founder, "contacts": b_contacts, "markdown": b_markdown, "loop": b_loop,
    "gap": b_gap, "northstar": b_northstar, "ns-curriculum": b_ns_curriculum,
    "ns-try": b_ns_try, "ns-programmes": b_ns_programmes, "impact": b_impact, "audiences": b_audiences,
    "academy-programmes": b_academy_programmes, "academy-app": b_academy_app, "academy-glance": b_academy_glance,
    "academy-modules": b_academy_modules, "academy-read": b_academy_read, "academy-map": b_academy_map,
    "academy-classroom": b_academy_classroom,
    "academy-guides": b_academy_guides, "academy-credentials": b_academy_credentials,
    "moment": ch.b_moment, "chapters": ch.b_chapters, "pieces": ch.b_pieces,
    "check": check_page.b_check,
    **pricing_blocks.BLOCKS,
    **workshop_pages.BLOCKS,
    **platform_pages.BLOCKS,
}


def render_blocks(ctx: Ctx, page: Dict[str, Any]) -> str:
    out = []
    for b in page.get("sections", []):
        if b.get("dev_only") and not ctx.dev:
            continue
        renderer = BLOCKS.get(b["type"])
        if not renderer:
            raise ValueError(f"{page['url']}: unknown section type '{b['type']}'")
        out.append(renderer(ctx, page, b))
    return "\n".join(out)


# ---------------------------------------------------------------- heroes
def returning_line(r: Optional[Dict[str, Any]]) -> str:
    """The ways back in for people who already have a key or code (review of Dec 14, 2026): kept near the top and
    apart from the first-time route."""
    if not r:
        return ""
    # A space between items is the only place a line may wrap: each dot stays with the link before it.
    items = " ".join(f'<li><a href="{esc(x["href"])}">{esc(x["label"])}</a></li>' for x in r["links"])
    return (f'<nav class="hero-return" aria-label="{esc(r.get("label", "With a key or code"))}">'
            f'<span>{esc(r["text"])}</span> <ul>{items}</ul></nav>')


# The compass's sizes on the home page, matching .sky-star in site.css.
SKY_STAR_SIZES = "(max-width: 700px) 104px, (max-width: 1100px) 160px, 232px"


def live_note_attr(t: Dict[str, Any]) -> str:
    """A home task's note for when Mentor is open (static/js/gateway.js swaps it in when the server says so)."""
    return f' data-live-note="{esc(t["live_note"])}"' if t.get("live_note") else ""


def home_hero(ctx: Ctx, h: Dict[str, Any]) -> str:
    """The home page's first screen (Option 3, the founder's choice, Dec 14, 2026): one continuous night sky over a
    mountain lake, and on one vertical line the compass, the slogan, the only filled button and the lake's reflection.
    Every word is real text over the picture. The full public description, the ways back in and the five ways to
    explore follow on a solid surface below."""
    # The headline is chosen in content/pages/home.json ("headline": {"active": ...}); the earlier one stays one word away.
    head = h["headline"]["variants"][h["headline"]["active"]] if "headline" in h else h
    # A variant may start from another and change only its words ("base"; Dec 16, 2026, when the founder asked why
    # the first screen said senior workshops and one neighbourhood "as if that's all we do").
    if head.get("base"):
        head = {**h["headline"]["variants"][head["base"]], **{k: v for k, v in head.items() if k != "base"}}
    # A variant may bring its own introduction, actions, guide link and routes (the first quarter of 2027: host a
    # workshop, fund one or practise at home); whatever it leaves out comes from the hero itself.
    h = {**h, **{k: head[k] for k in ("intro", "actions", "guide", "explore") if k in head}}
    if head.get("wordmark"):
        # The glowing AUTONUITY™ wordmark as the page's heading, in Archivo like the header's (the single-screen
        # home, Fri Dec 18, 2026). Real text, never a picture of text.
        # No ™ on this wordmark (the founder, Sat Dec 19, 2026: "Wordmark only"; before, on Dec 18 night, "Add the ™
        # back"). The tab title, header, footer and certificate keep theirs. "sup" in a later word would still hang
        # right and take no width (static/css/site.css), so the letters stay centred under the compass.
        title = '<h1 id="hero-title" class="sky-wordmark"><span class="sky-wordmark-t">AUTONUITY</span></h1>'
    elif head.get("serif", True):
        *sans, serif = head["lines"]
        title = (f'<h1 id="hero-title" class="sky-title"><span class="st-sans">'
                 + " ".join(f'<span class="line">{esc(l)}</span>' for l in sans)
                 + f'</span> <span class="line st-serif">{esc(serif)}</span></h1>')
    else:
        # One line of DM Sans and no serif accent (the gateway, Prompt 03's visual guide, Dec 18, 2026)
        title = (f'<h1 id="hero-title" class="sky-title sky-title--one"><span class="st-sans">'
                 + " ".join(f'<span class="line">{esc(l)}</span>' for l in head["lines"]) + '</span></h1>')
    first, *more = h.get("actions") or [None]
    button = btn(first["href"], first["label"], "primary", "arrow", extra=' data-hero-primary') if first else ""
    # The only filled button stays the first (Option 3); any second way forward is a quiet link in the guide's style
    # (the 2027 brief: "Find my programme" and an obvious secondary route, "Explore workshops").
    routes = "".join(f'<a class="sky-guide" href="{esc(a["href"])}">{icon(a.get("icon", "arrow"), 22)}<span>{esc(a["label"])}</span></a>'
                     for a in more)
    g = h.get("guide")
    guide = routes + (f'<a class="sky-guide" href="{esc(g["href"])}">{icon(g.get("icon", "book-open"), 22)}<span>{esc(g["label"])}</span></a>'
                      if g else "")
    # The moving landscape from the founder’s screensaver when the hero names it ("scenery"; Dec 18, 2026), else the brand
    # guide’s still lake
    backdrop = moving_scenery(h["scenery"], ctx.s.json("sky-video.json")) if h.get("scenery") else scenery(eager=True)
    sky = (f'<div class="sky" aria-hidden="true">{backdrop}</div>'
           f'<div class="wrap sky-copy">{compass_picture(sizes=SKY_STAR_SIZES, eager=True, cls="sky-star")}'
           f'{eyebrow(head.get("eyebrow"))}{title}'
           + (f'<p class="sky-intro">{ctx.mdi(h["intro"])}</p>' if h.get("intro") else "")
           + (gateway_ask(h) or f'<div class="sky-actions">{button}{guide}</div>')
           # One quiet link for first-time visitors (the founder, Fri Dec 18, 2026, evening: "Add the link")
           + (f'<p class="sky-newcomer"><a href="{esc(h["newcomer"]["href"])}">{esc(h["newcomer"]["label"])}</a></p>'
              if h.get("newcomer") else "") + '</div>')
    if h.get("single"):
        # One screen and nothing below it (the founder's brief, Fri Dec 18, 2026, evening): what followed the first
        # screen is on /discover/ (b_discover_start), and the menu holds every destination.
        return ('<section class="hero hero--sky hero--gateway hero--app" aria-labelledby="hero-title">'
                f'<div class="sky-stage">{sky}</div></section>')
    explore = tiles_nav(ctx, h["explore"], "Explore AUTONUITY") if h.get("explore") else ""
    start = (f'<div class="home-start"><div class="wrap"><p class="lede home-lede">{ctx.mdi(h["lede"])}</p>'
             f'{returning_line(h.get("returning"))}{explore}</div></div>')
    # autonuity, the dictionary entry, below the featured workshop (the word-origin brief, Dec 16, 2026)
    entry_html = b_definition(ctx, {}, h["word"]) if h.get("word") else ""
    gateway = bool(h.get("ask"))
    return (f'<section class="hero hero--sky{" hero--gateway" if gateway else ""}" aria-labelledby="hero-title">'
            f'<div class="sky-stage">{sky}</div>{gateway_nav(ctx) if gateway else ""}'
            f'{home_campaign(ctx, h.get("campaign"))}{entry_html}{start}</section>')


def b_discover_start(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """What followed the home page's first screen until Fri Dec 18, 2026, moved unchanged to /discover/: the quarter's
    campaign (none now), the philosophy, the full description, the ways back in, the routes and the founder's panel."""
    explore = tiles_nav(ctx, b["explore"], "Explore AUTONUITY", page_url=page["url"]) if b.get("explore") else ""
    start = (f'<div class="home-start"><div class="wrap"><p class="lede home-lede">{ctx.mdi(b["lede"])}</p>'
             f'{returning_line(b.get("returning"))}{explore}</div></div>')
    entry_html = b_definition(ctx, {}, b["word"]) if b.get("word") else ""
    return (f'<div class="discover-start" id="{esc(b.get("id", "start"))}">{home_campaign(ctx, b.get("campaign"))}'
            f'{entry_html}{start}</div>')


BLOCKS["discover-start"] = b_discover_start

def gateway_ask(h: Dict[str, Any]) -> str:
    """The question box and the four ways to begin (Prompt 03, Dec 18, 2026). The box has no name, so the question never
    goes into an address: static/js/gateway.js keeps it in this tab and opens /mentor/, and without JavaScript the
    button simply opens /mentor/. Nothing is sent anywhere."""
    a = h.get("ask")
    if not a:
        return ""
    tasks = "".join(
        f'<li><a class="ask-task" href="{esc(t["href"])}">{icon(t.get("icon", "arrow"), 20)}'
        f'<span><span class="ask-task-t">{esc(t["label"])}</span>'
        + (f'<span class="ask-task-n"{live_note_attr(t)}>{esc(t["note"])}</span>' if t.get("note") else "") + "</span></a></li>"
        for t in h.get("tasks", []))
    return (f'<form class="ask" action="{esc(a["action"])}" method="get" aria-label="{esc(a["label"])}" data-ask '
            f'data-empty="{esc(a["empty"])}"><div class="ask-box"><label class="vh" for="ask-q">{esc(a["label"])}</label>'
            f'<textarea class="ask-input" id="ask-q" rows="2" maxlength="500" autocomplete="off" '
            f'placeholder="{esc(a["label"])}" aria-describedby="ask-note" data-ask-input></textarea>'
            f'<button class="ask-go" type="submit">{icon("arrow", 20)}<span class="vh">{esc(a["button"])}</span></button></div>'
            f'<p class="ask-note" id="ask-note">{esc(a["note"])}</p>'
            '<p class="ask-status" role="status" aria-live="polite" data-ask-status></p></form>'
            + (f'<ul class="ask-tasks" aria-label="{esc(a.get("tasks_label", "Ways to begin"))}">{tasks}</ul>' if tasks else ""))


def gateway_nav(ctx: Ctx) -> str:
    """The six main links below the sky (the visual guide, p. 3): the header shows no menu row on the home page."""
    links = "".join(f'<li><a href="{esc(e["href"])}">{esc(e["label"])}</a></li>' for e in ctx.s.site["nav"])
    return f'<nav class="sky-nav" aria-label="Main"><div class="wrap"><ul>{links}</ul></div></nav>'


def tiles_nav(ctx: Ctx, tiles: List[Dict[str, Any]], label: str, cls: str = "", page_url: str = "/") -> str:
    """Route tiles: the home page's ways to explore, and the quarter's campaign below its first screen. The founder's
    tile is a wide panel below the others (founder_panel)."""
    pairs = explore_tiles(ctx, tiles, page_url)
    items = "".join(
        f'<li><a class="explore-tile" href="{esc(t["href"])}"><span class="explore-icon" aria-hidden="true">{icon(t.get("icon", "arrow"), 20)}</span>'
        f'<span class="explore-k">{esc(t["label"])}</span> <span class="explore-go" aria-hidden="true">{icon("arrow", 15)}</span> '
        f'<span class="explore-d">{esc(text)}</span></a></li>' for t, text in pairs if not t.get("founder"))
    panel = "".join(founder_panel(ctx, t, text) for t, text in pairs if t.get("founder"))
    return f'<nav class="explore{cls}" aria-label="{esc(label)}"><ul class="explore-list">{items}</ul>{panel}</nav>'


def founder_panel(ctx: Ctx, t: Dict[str, Any], text: str) -> str:
    """The founder's bio in full on the front page (the founder, Thu Dec 17, 2026: their new bio, about 150 words, in
    a wide panel below the other route tiles rather than inside a tile of the grid), its paragraphs and emphasis as the
    founder wrote them. Only the label is a link, stretched over the panel: the whole panel opens the founder page,
    while a screen reader names the link "Meet the founder" and reads the bio as text."""
    paras = "".join(f"<p>{ctx.mdi(p.strip())}</p>" for p in text.split("\n\n") if p.strip())
    return (f'<div class="explore-tile explore-feature"><span class="explore-icon" aria-hidden="true">'
            f'{icon(t.get("icon", "arrow"), 20)}</span><a class="explore-k explore-link" href="{esc(t["href"])}">'
            f'{esc(t["label"])}</a> <span class="explore-go" aria-hidden="true">{icon("arrow", 15)}</span>'
            f'<div class="explore-d">{paras}</div></div>')


def home_campaign(ctx: Ctx, c: Any) -> str:
    """The quarter's campaign, right below the first screen (the founder, Dec 16, 2026: "Make this section adaptable to
    future quarterly campaigns"). Each entry names the month it starts ("from"); the build shows the latest entry that
    has started by the catalogue's current month, so the next quarter's campaign is one more entry in
    content/pages/home.json."""
    items = (c or {}).get("items") or []
    for it in items:
        if not catalogue.MONTH.match(str(it.get("from", ""))):
            raise ValueError(f"/: the campaign {it.get('title')!r} starts {it.get('from')!r}; write it like 2027-04")
    now = catalogue.current(ctx.s.catalogue)
    live = [it for it in items if it["from"] <= now]
    if not live:
        return ""
    it = max(live, key=lambda x: x["from"])
    routes = tiles_nav(ctx, it["routes"], it.get("label", "Ways to take part"), " campaign-routes")
    return wrap_block(ctx, {"type": "campaign", "id": "campaign", "eyebrow": it.get("eyebrow"), "title": it["title"],
                            "intro": it.get("intro"), "band": True}, routes)


def explore_tiles(ctx: Ctx, tiles: List[Dict[str, Any]], page_url: str = "/") -> List[Tuple[Dict[str, Any], str]]:
    """The routes below the home page's sky, each with its text as this build shows it. A route that names catalogue
    offers ("offers") shows their price in words from the catalogue in place of {price}, counts as showing them (so a
    public build stops until they are approved for display), says so while one is not yet available, and waits while
    any of them opens in a later quarter. A "founder" route shows the founder's bio as the facilitator pages do."""
    out = []
    for t in tiles:
        text = t.get("text", "")
        if t.get("offers"):
            offers = []
            for oid in t["offers"]:
                o = catalogue.resolve(ctx.s.catalogue, oid)
                if o is None:
                    raise ValueError(f"content/pages/home.json: the route {t['label']} names {oid}, which is not in "
                                     "content/catalogue.json")
                offers.append(o)
            if not all(catalogue.is_open(ctx.s.catalogue, o) for o in offers):
                continue
            workshop_pages.register(ctx, page_url, offers)
            text = text.replace("{price}", workshop_pages.span(offers))
            if any(o.get("status") == "disabled" for o in offers):
                text += " Not available yet."
        if t.get("founder"):
            # The front page has its own short form (founder.bios.home; the founder, Dec 16, 2026), else the bio in use.
            text = (ctx.s.site["founder"]["bios"].get("home") or {}).get("text") or workshop_pages.founder_bio(ctx)
        out.append((t, text))
    return out


def library_search() -> str:
    """Resources' search, in its opening (Round 2 revised review, Dec 15, 2026): a visible label, the library's own
    field and filter script, results counted in the live region below. It needs JavaScript, like the filters."""
    return ('<form class="scene-search" role="search" action="/resources/" method="get" data-js-only data-library-search>'
            '<label class="scene-search-l" for="library-q">Search the library</label>'
            f'<div class="searchbar">{icon("search", 20)}<input id="library-q" name="q" type="search" '
            'placeholder="Title, topic or keyword" autocomplete="off" data-filter-q></div></form>')


def scene_page_hero(ctx: Ctx, page: Dict[str, Any]) -> str:
    """A major introduction written in a page's content (hero kind "scene"): the Academy and Resources here, the six
    programmes from generator/academy_pages.py. The first action is the one filled button; any other is a quieter link.
    "facts" sit near the first decision; "band" is the solid row below; "intro" is the full description after it."""
    h = page["hero"]
    acts = h.get("actions") or []
    actions_html = ""
    if acts:
        actions_html = (btn(acts[0]["href"], acts[0]["label"], "primary", "arrow")
                        + "".join(scene_link(a["href"], a["label"]) for a in acts[1:]))
    facts = h.get("facts") or []
    facts_html = ('<p class="scene-facts">' + "".join(f"<span>{ctx.mdi(f)}</span>" for f in facts) + "</p>") if facts else ""
    extra = library_search() if h.get("search") else ""
    if h.get("guide"):
        g = h["guide"]
        extra += (f'<p class="scene-guide"><a href="{esc(g["href"])}">{icon(g.get("icon", "book-open"), 20)}'
                  f'<span>{esc(g["label"])}</span></a></p>')
    art = h.get("art_html") or (scene_art_compass() if h.get("art") == "compass" else "")
    band = ""
    if h.get("band"):
        b = h["band"]
        band = scene_band(b["label"], [(x["label"], x.get("href")) for x in b["items"]], nav=bool(b.get("nav")))
    after = (f'<div class="scene-after"><div class="wrap"><p class="lede">{ctx.mdi(h["intro"])}</p></div></div>'
             if h.get("intro") else "")
    hero = scene_hero(ctx, kind=h.get("scene", "lake"), title=h["title"], accent=h.get("accent", ""),
                      eyebrow_text=h.get("eyebrow"), lede=h.get("lede", ""), crumbs=crumbs_of(page),
                      actions_html=actions_html, facts_html=facts_html, extra=extra, art=art,
                      art_cls=h.get("art_cls", ""), band=band + after)
    if h.get("accent_inline"):
        hero = hero.replace('class="scene-title"', 'class="scene-title scene-title--inline"', 1)
    return hero


def standard_hero(ctx: Ctx, page: Dict[str, Any]) -> str:
    h = page["hero"]
    aside = aside_html(ctx, h["aside"], level=2) if h.get("aside") else ""
    chips_html = ""
    if h.get("chips"):
        chips_html = '<div class="chips">' + "".join(chip(c["text"], c.get("kind", "plain")) for c in h["chips"]) + "</div>"
    aside_type = h.get("aside", {}).get("type")
    return page_hero(ctx, title=h["title"], lede=h.get("lede", ""), eyebrow_text=h.get("eyebrow"),
                     subtitle=h.get("subtitle", ""), support=h.get("support", ""),
                     crumbs=crumbs_of(page), actions_html=actions(h.get("actions")) + returning_line(h.get("returning")),
                     aside=aside, extra=chips_html,
                     compact=bool(h.get("compact")), treatment=h.get("treatment", ""),
                     aside_cls="logo" if aside_type == "logo-full" else "define" if aside_type == "definition" else "")


def structured_page(ctx: Ctx, key: str, page: Dict[str, Any]) -> None:
    url = page["url"]
    kind = page["hero"].get("kind")
    hero = (home_hero(ctx, page["hero"]) if kind == "home" else scene_page_hero(ctx, page) if kind == "scene"
            else standard_hero(ctx, page))
    body = hero + render_blocks(ctx, page)
    ld: List[Dict[str, Any]] = []
    if url == "/":
        ld = [org_ld(ctx), website_ld(ctx)]
    elif url == "/about/":
        ld = [org_ld(ctx)]
    elif url == "/about/founder/":
        ld = [person_ld(ctx)]
    elif url == "/resources/glossary/":
        terms = ctx.s.glossary["terms"]
        ld = [{"@type": "DefinedTermSet", "@id": ctx.base + url + "#terms", "name": page["title"],
               "hasDefinedTerm": [{"@type": "DefinedTerm", "name": t["term"], "description": strip_tags(ctx.mdi(t["def"])),
                                   "url": ctx.base + url + "#term-" + t["id"]} for t in terms]}]
    og = page.get("og")
    if page.get("og_chapter"):
        # While a chapter is open, the page is shared with the chapter's card (docs/22, W6), and with its own after.
        chapter = ch.chapter(ctx, page["og_chapter"])
        if chapter.get("status") == "open" and chapter.get("home_og"):
            og = chapter["home_og"]
    html = document(ctx, url=url, title=page["title"], description=page["description"], body=body,
                    section_key=page.get("section"), crumbs=crumbs_of(page), jsonld=ld, og=og,
                    launch=url == "/", reading=bool(page.get("reading")), scripts=page.get("scripts", ()),
                    noindex=bool(page.get("noindex")))
    search = page.get("search", {})
    # A noindex page (such as the payment result page) is left out of the search index and the sitemap too.
    ctx.add(url, html, search=None if page.get("noindex") else {
        "t": page.get("search_title", page["title"]), "s": page["description"], "k": search.get("k", "Page"),
        "g": search.get("g"), "w": search.get("w", 2)}, sitemap=not page.get("noindex"))
    # The page's description is public too (search results and shared links), so the publication checks read it
    # with the page (it once called North Star free after the founder's word of Dec 13, 2026).
    ctx.texts[url] = page["description"] + "\n" + strip_tags(body)


def institution_pages(ctx: Ctx) -> None:
    """One page for each kind of institution (content/institutions.json), built from the same blocks as every other
    page: who it is for, what we offer and its status, how to start, and a way to get in touch."""
    inst = ctx.s.institutions
    statuses = inst["statuses"]
    for a in inst["audiences"]:
        offers = []
        for o in a["offers"]:
            label, kind = statuses[o["status"]]
            item = {"title": o["title"], "text": o["text"], "chip": label, "chip_kind": kind,
                    "planned": o["status"] == "planned"}
            if o.get("href"):
                item.update(href=o["href"], cta="Open")
            offers.append(item)
        page = {
            "url": f'{inst["hub_url"]}{a["id"]}/', "section": "academy", "title": a["title"],
            "description": f'{a["summary"]} Resources from AUTONUITY Academy, including North Star.',
            "crumbs": [["Academy", "/academy/"], ["For institutions", inst["hub_url"]], [a["title"], None]],
            "search": {"k": "For institutions", "w": 2},
            "hero": {"eyebrow": "For institutions", "title": a["title"], "lede": a["lede"],
                     "actions": [{"label": "Start a conversation",
                                  "href": "/community/partnerships/?interest=education#form-partnerships"},
                                 {"label": "About North Star", "href": "/academy/north-star/"}]},
            "sections": [
                {"type": "split", "eyebrow": "Who it is for", "title": a["who"], "text": a["why"],
                 "aside": {"type": "notice", "kind": "info", "text": inst["shared"]["free_note"]}},
                {"type": "cards", "id": "resources", "band": True, "eyebrow": "Resources", "title": "What we offer",
                 "columns": 2 if len(offers) == 4 else 3, "items": offers},
                {"type": "steps", "eyebrow": "Getting started", "title": "Three steps", "items": a["steps"]},
                {"type": "notice", "kind": "info", "text": inst["shared"]["honesty_note"]},
                {"type": "cta", "title": "Start a conversation",
                 "text": "Tell us about your setting and what your people need. We reply personally.",
                 "actions": [{"label": "Start a conversation",
                              "href": "/community/partnerships/?interest=education#form-partnerships"},
                             {"label": "All institutions", "href": inst["hub_url"]}]},
            ],
        }
        # Workshops for this kind of institution (docs/28, 28.5): its packages after "Who it is for", and the request
        # form in place of the general "Start a conversation" ending.
        extra = workshop_pages.institution_sections(ctx, page["url"])
        if extra:
            page["hero"]["actions"] = [extra["action"], {"label": "About North Star", "href": "/academy/north-star/"}]
            if extra["draft"]:
                page["hero"]["chips"] = [{"text": "Private preview", "kind": "draft"}]
            page["sections"] = page["sections"][:1] + extra["top"] + page["sections"][1:-1] + [extra["request"]]
        structured_page(ctx, f'institution-{a["id"]}', page)


# ---------------------------------------------------------------- long-form pages
def sources_html(ctx: Ctx, sources: Sequence[Dict[str, Any]]) -> str:
    if not sources:
        return ""
    lis = []
    for i, s in enumerate(sources, start=1):
        bits = [esc(s.get("publisher", ""))]
        if s.get("date"):
            bits.append(esc(s["date"]))
        meta = [ctx.s.label("source_types", s.get("type")) if s.get("type") else ""]
        status = source_status(s)
        lis.append(f'<li id="source-{i}"><a href="{esc(s["url"])}" rel="noopener noreferrer">{esc(s["title"])}'
                   f'<span class="vh"> (external link)</span></a>, {", ".join(b for b in bits if b)}.'
                   f'<span class="meta">{esc(" · ".join(m for m in meta if m))} {status}</span></li>')
    return f'<section class="sources" aria-labelledby="sources-title"><h2 id="sources-title">Sources</h2><ol>{"".join(lis)}</ol></section>'


def made_box(ctx: Ctx, item: Any) -> str:
    note = item.get("ai_assistance") or ctx.s.site["ai_note_default"]
    review = item.get("review_note") or ("Awaiting founder review." if item.is_draft else "Reviewed and approved for publication.")
    return (f'<aside class="made-box" aria-labelledby="made-{esc(item.id)}"><h2 id="made-{esc(item.id)}">How this was made</h2>'
            f'<p>{ctx.mdi(note)}</p><p>{ctx.mdi(review)} <a href="/about/editorial-standards/">Our editorial standards</a> · '
            f'<a href="/about/ai-transparency/">How we use AI</a></p></aside>')


def toc_html(toc: Sequence[Tuple[int, str, str]], extra: Sequence[Tuple[str, str]] = ()) -> str:
    entries = [(hid, text) for _, hid, text in toc] + list(extra)
    if len(entries) < 2:
        return ""
    lis = "".join(f'<li><a href="#{esc(h)}">{esc(t)}</a></li>' for h, t in entries)
    return f'<nav class="toc" aria-label="On this page"><p>On this page</p><ol>{lis}</ol></nav>'


def meta_row(items: Sequence[Tuple[str, str]]) -> str:
    cells = "".join(f"<div><b>{esc(k)}</b><span>{esc(v)}</span></div>" for k, v in items if v)
    return f'<div class="article-meta">{cells}</div>'


def article_page(ctx: Ctx, item: Any, *, url: str, section_key: Optional[str], crumbs: Crumbs, eyebrow_text: str,
                 meta: Sequence[Tuple[str, str]], after: str = "", search_kind: str = "Page",
                 ld: Optional[List[Dict[str, Any]]] = None, show_made: bool = True, og: Optional[str] = None) -> None:
    hero = page_hero(ctx, title=item.title, lede=item.summary, eyebrow_text=eyebrow_text, crumbs=crumbs,
                     extra=meta_row(meta), deco=False)
    extra_toc = [("sources-title", "Sources")] if item.sources else []
    article = (f'<article class="prose">{status_flag(ctx, item)}{item.html}{sources_html(ctx, item.sources)}'
               f'{made_box(ctx, item) if show_made else ""}</article>')
    toc = toc_html(item.toc, extra_toc)
    if toc:
        body = hero + section(f'<div class="article-layout">{article}{toc}</div>', tight=True) + after
    else:
        body = hero + section(article, tight=True, wrap="wrap wrap--read") + after
    html = document(ctx, url=url, title=item.title, description=item.summary, body=body, section_key=section_key,
                    crumbs=crumbs, jsonld=ld, og=og, og_type="article", reading=True)
    ctx.add(url, html, search={"t": item.title, "s": item.summary, "k": search_kind, "g": item.get("tags"),
                               "x": truncate(strip_tags(item.html), 700), "w": 3},
            lastmod=iso_date(item.get("updated") or item.get("date")))
    ctx.texts[url] = strip_tags(hero + article)


def prose_page(ctx: Ctx, item: Any) -> None:
    m = item.meta
    crumbs = [(c[0], c[1]) for c in m.get("crumbs", [])] or [(item.title, None)]
    meta = [("Status", "Draft · not legal advice" if m.get("legal") and item.is_draft else
             ("Draft" if item.is_draft else "Published")), ("Last updated", fmt_date(m.get("updated")))]
    article_page(ctx, item, url=m["url"], section_key=m.get("section"), crumbs=crumbs, eyebrow_text=m.get("eyebrow", ""),
                 meta=meta, show_made=False)


def resource_page(ctx: Ctx, item: Any) -> None:
    fmt, level, topic = labels_for(ctx, item)
    meta = [("Level", level), ("Reading time", f"{item.minutes} min"), ("Evidence", ctx.s.label("evidence", item.get("evidence"))),
            ("Last reviewed", fmt_date(item.get("updated")) if not item.is_draft else "Not yet reviewed")]
    related_ids = item.get("related", [])
    related = [r for r in (ctx.s.resource(i) for i in related_ids) if r]
    after = ""
    if related:
        cards = "".join(resource_card(ctx, r, delay=i * 70) for i, r in enumerate(related))
        after = section(section_head(ctx, eyebrow_text="Keep learning", title="Related resources")
                        + f'<div class="grid grid-3">{cards}</div>', band=True)
    crumbs = [("Resources", "/resources/"), (item.title, None)]
    article_page(ctx, item, url=item.url, section_key="resources", crumbs=crumbs, eyebrow_text=f"{fmt} · {topic}",
                 meta=meta, after=after, search_kind=fmt, ld=[article_ld(ctx, item, item.url)])


def insight_page(ctx: Ctx, item: Any) -> None:
    kind = ctx.s.label("insight_types", item.get("type"))
    when = fmt_date(item.get("date")) if (item.get("date") and not item.is_draft) else "Not yet published"
    meta = [("By", item.get("author", "")), ("Published", when), ("Reading time", f"{item.minutes} min"),
            ("Type", ctx.s.label("evidence", item.get("evidence")))]
    crumbs = [("Insights", "/insights/"), (item.title, None)]
    ch.check_quotes(ctx, item)
    series = ch.series_label(ctx, item)
    og = next((k for k, c in ctx.s.site["og_cards"].items() if c.get("insight") == item.id), None)
    article_page(ctx, item, url=item.url, section_key="insights", crumbs=crumbs,
                 eyebrow_text=f"{series} · {kind}" if series else kind, meta=meta, after=ch.series_after(ctx, item),
                 search_kind="Insight", ld=[article_ld(ctx, item, item.url)], og=og)


def publication_page(ctx: Ctx, item: Any) -> None:
    label = ctx.s.label("evidence", item.get("evidence"))
    meta = [("Type", label), ("Authors", ", ".join(item.get("authors", []))), ("Date", fmt_date(item.get("date"))),
            ("Status", item.get("venue", ""))]
    crumbs = [("Research", "/research/"), ("Publications", "/research/publications/"), (item.title, None)]
    article_page(ctx, item, url=item.url, section_key="research", crumbs=crumbs, eyebrow_text=label, meta=meta,
                 search_kind="Publication", ld=[article_ld(ctx, item, item.url)])


# ---------------------------------------------------------------- utility pages
def simple_page(ctx: Ctx, url: str, title: str, description: str, inner: str, *, sitemap: bool = True,
                noindex: bool = False) -> None:
    html = document(ctx, url=url, title=title, description=description, body=inner, noindex=noindex)
    ctx.add(url, html, sitemap=sitemap)


def utility_pages(ctx: Ctx) -> None:
    lost = (f'<section class="section lost lost--sky">{hero_layer("star")}<div class="wrap"><p class="code glow-text" aria-hidden="true">404</p>'
            f'<h1>This page drifted off course</h1><p class="lede">The address may be mistyped, or the page may have moved. '
            f'Try the search, or start from one of these.</p>'
            f'<div class="actions">{btn("/", "Home")}{btn("/resources/", "Resource library", "ghost")}{btn("/contact/", "Contact us", "ghost", "mail")}</div>'
            f'</div></section>')
    simple_page(ctx, "/404.html", "Page not found", "The page you were looking for could not be found.", lost,
                sitemap=False, noindex=True)
    # The development build is served only by serve.py on this computer, where a form is saved to the local review
    # queue and nothing is sent: say so first (review of Dec 14, 2026). The production build never carries this.
    local = ('<p class="fs-local" role="note"><strong>Private preview: nothing was sent.</strong> This request was saved '
             'only on this computer, in the local review queue. Nothing was emailed or added to any list.</p>') if ctx.dev else ""
    message = ('<p>We review every submission personally. If you asked to join the newsletter, please check your inbox for '
               'a confirmation email: you are only subscribed once you confirm.</p>')
    # In the private preview the only status is "Saved locally", and the launched site's message is a labelled example
    # (Round 2 revised review, Dec 15, 2026; docs/27). The production build shows the message itself.
    body = (f'{local}<h1>Saved locally</h1><div class="fs-example" role="group" aria-label="What customers will see after launch">'
            f'<p class="fs-example-k">What customers will see after launch</p><p class="fs-example-h">Thank you. We received it.</p>{message}</div>'
            if ctx.dev else f'<h1>Thank you. We received it.</h1>{message}')
    thanks = (f'<section class="section lost lost--sky">{hero_layer("star")}<div class="wrap wrap--narrow"><div class="form-success" role="status">'
              f'{body}<p class="small muted">You submitted a form without JavaScript; everything still works the same way.</p>'
              f'<div class="actions">{btn("/", "Back to home")}{btn("/resources/", "Explore resources", "ghost")}</div>'
              f'</div></div></section>')
    simple_page(ctx, "/thanks/", "Thank you", "Your submission was received.", thanks, sitemap=False, noindex=True)


def og_cards(ctx: Ctx) -> None:
    """Development only: 1200×630 social cards, captured to static/img/og/ by tools/snapshot.swift."""
    if not ctx.dev:
        return
    cards = ctx.s.site["og_cards"]
    for key, c in cards.items():
        style = c.get("style", "")
        eyebrow_text, title, path, extra = c.get("eyebrow", ""), c.get("title", ""), c.get("path", ""), ""
        logo = picture("wordmark", alt="", sizes="420px", eager=True)
        if style == "series":
            # Making AUTONUITY (docs/22, W3 and W6): the series and episode, the article's own title, the interval mark
            item = next((i for i in ctx.s.insights if i.id == c["insight"]), None)
            if item is None:
                raise ValueError(f"og_cards.{key}: no article {c['insight']!r}")
            eyebrow_text, title, path = ch.series_label(ctx, item), item.title, "/insights/"
            extra = '<p class="og-imark" aria-hidden="true"><i></i></p>'
        elif style == "chapter":
            # A chapter's card carries its thread: six ages on one line, broken at each by the interval mark
            stops = "".join(f'<li><span class="og-age">{esc(line["ages"])}</span><span class="og-code">{esc(line["code"])}</span>'
                            f'<span class="og-line"></span></li>' for line in ch.thread(ctx, ch.chapter(ctx, c["chapter"])))
            extra = f'<ol class="og-thread">{stops}</ol>'
            logo = picture("wordmark", alt="", sizes="260px", eager=True)
        sub = f'<p class="og-sub">{esc(c["sub"])}</p>' if c.get("sub") else ""
        copy = (f'<div class="og-copy"><p class="eyebrow">{esc(eyebrow_text)}</p><h1>{esc(title)}</h1>{sub}'
                + (extra if style == "series" else "")
                + f'<p class="og-mission">{slogan(ctx.s.site["mission"])}</p><p class="og-url">{esc(re.sub(r"^https?://", "", ctx.s.site["base_url"]).rstrip("/"))}{esc(path)}</p></div>')
        html = f'''<!DOCTYPE html><html lang="en-CA" class="js og-card"><head><meta charset="utf-8">
<meta name="robots" content="noindex, nofollow"><title>OG card · {esc(key)}</title>
<link rel="stylesheet" href="{ctx.asset("/static/css/site.css")}"><link rel="stylesheet" href="/static/css/og.css"></head>
<body class="og-body">{AMBIENT}
<main class="og-frame{f" og-frame--{esc(style)}" if style else ""}">
  {copy}
  <div class="og-logo">{logo}</div>{extra if style == "chapter" else ""}
</main></body></html>'''
        ctx.files[f"_og/{key}.html"] = html


def build_pages(ctx: Ctx) -> None:
    for key, page in ctx.s.pages.items():
        if page.get("dev_only") and not ctx.dev:
            continue
        if page.get("opens_with"):
            offer = catalogue.resolve(ctx.s.catalogue, page["opens_with"])
            if offer is None:
                raise ValueError(f"content/pages/{key}.json: opens_with names {page['opens_with']}, which is not in "
                                 "content/catalogue.json")
            if not catalogue.is_open(ctx.s.catalogue, offer):
                continue
        if page.get("chapter") and not ch.chapter_built(ctx, ch.chapter(ctx, page["chapter"])):
            continue
        structured_page(ctx, key, page)
    for item in ctx.s.prose.values():
        if ctx.mode == "production" and item.status != "published":
            continue
        prose_page(ctx, item)
    for item in ctx.s.resources:
        if item.has_page:
            resource_page(ctx, item)
    for item in ctx.s.insights:
        insight_page(ctx, item)
    for item in ctx.s.publications:
        publication_page(ctx, item)
    # search entries for things that live inside other pages
    for t in ctx.s.glossary["terms"]:
        ctx.search.append({"t": t["term"], "u": f"/resources/glossary/#term-{t['id']}", "k": "Glossary",
                           "s": truncate(strip_tags(ctx.mdi(t["def"])), 150), "w": 1})
    for a in ctx.s.research["areas"]:
        ctx.search.append({"t": a["title"], "u": f"/research/areas/#{a['id']}", "k": "Research area",
                           "s": truncate(a["summary"], 150), "w": 2})
    for r in ctx.s.resources:
        if r.get("availability") == "external":
            ctx.search.append({"t": r.title, "u": f"/resources/frameworks/#{r.id}", "k": "Reading list",
                               "s": truncate(r.summary, 150), "g": r.get("tags"), "w": 1})
    institution_pages(ctx)
    academy_pages(ctx)
    utility_pages(ctx)
    og_cards(ctx)
    check_page.card_page(ctx)
    ch.newsletter_previews(ctx)
    # Retired addresses (docs/28): their pages go to worker/retired.json, never to dist/.
    ctx.retired = retired.build(ctx)
