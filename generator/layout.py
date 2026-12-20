"""The page shell (head, header, navigation, footer, search) and shared components.

Markup conventions match static/css/site.css and static/js/site.js. Generated pages
contain no inline styles and exactly one inline script (hashed in the CSP), so the
production Content-Security-Policy can forbid everything else.
"""
from __future__ import annotations

import hashlib
import json
import re
from datetime import date
from typing import Any, Dict, Iterable, List, Optional, Sequence, Set, Tuple

from . import markdown
from .icons import icon
from .util import STATIC, attrs, esc, sha256_file

# Runs before anything renders: marks JavaScript as available, applies the saved background-motion setting
# (Full, Calm or Off; Off by default when the device asks for reduced motion), decides whether the home page's
# opening sequence plays (once per browser session; never with motion off), and quietly ends a page transition
# the browser had to skip (otherwise it reports the skip as an error in the console).
HEAD_SCRIPT = ("(function(d){d.className='js';var m=null,s=1;"
               "try{m=localStorage.getItem('eai-ambience')}catch(e){}"
               "if(m!=='full'&&m!=='calm'&&m!=='off')m=matchMedia('(prefers-reduced-motion: reduce)').matches?'off':'full';"
               "d.setAttribute('data-ambience',m);"
               "if(d.hasAttribute('data-launch')&&m!=='off'){try{s=sessionStorage.getItem('eai-launch');sessionStorage.setItem('eai-launch','1')}catch(e){}"
               "if(!s||/[?&]launch\\b/.test(location.search))d.classList.add('is-launching')}"
               "})(document.documentElement);"
               "addEventListener('pagereveal',function(e){var t=e.viewTransition;if(t)t.ready.catch(function(){})})")
# The official symbol's responsive sizes on the home page; the opening sequence uses the same, so it loads once.
HERO_SIZES = "(max-width: 420px) 88vw, (max-width: 900px) 74vw, 414px"
SITE_NAME = "AUTONUITY"


class Ctx:
    """Everything a page needs while rendering, plus the registry of pages produced."""

    def __init__(self, site: Any, mode: str, base_url: str, versions: Dict[str, str]) -> None:
        self.s = site
        self.mode = mode
        self.dev = mode != "production"
        # The private development phase (founder directive, Dec 8, 2026): until the founder authorizes the public launch
        # by setting "phase" to "public" in content/site.json (and approving that file), every build, production included,
        # keeps all pages out of search engines. A missing value counts as private.
        self.private = site.site.get("phase") != "public"
        self.base = base_url.rstrip("/")
        self.v = versions
        self.files: Dict[str, str] = {}
        self.search: List[Dict[str, Any]] = []
        self.sitemap: List[Tuple[str, str]] = []
        self.texts: Dict[str, str] = {}
        # The catalogue offers each page shows (offer id -> pages): a production build stops on any the founder has
        # not approved for display (generator/catalogue.py, shown_unapproved).
        self.shown_offers: Dict[str, Set[str]] = {}
        # Offers shown as coming, with Notify me (the founder's 2027 roadmap): display only, never a request or sale.
        self.coming_offers: Dict[str, Set[str]] = {}
        # Exact strings a page may show that the publication checks would otherwise stop (page url -> strings),
        # each listed with its reason in the content it comes from (content/check.json, publication_allow).
        self.lint_allow: Dict[str, List[str]] = {}
        # Workshop request forms per page address (generator/workshop_pages.py; checks.workshop_routes).
        self.enquiry_forms: Dict[str, int] = {}
        # Retired addresses and their pages (generator/retired.py), written to worker/retired.json
        self.retired: Dict[str, Any] = {}
        self.today = date.today().isoformat()

    # ----- registry -----
    def add(self, url: str, html: str, *, search: Optional[Dict[str, Any]] = None,
            sitemap: bool = True, lastmod: Optional[str] = None) -> None:
        if url.endswith("/"):
            path = url.lstrip("/") + "index.html"
        else:
            path = url.lstrip("/")
        if path in self.files:
            raise ValueError(f"two pages want the same address: {url}")
        self.files[path] = html
        if search:
            entry = {"t": search["t"], "u": url, "k": search.get("k", "Page"), "s": search.get("s", "")}
            for key in ("g", "x", "w"):
                if search.get(key):
                    entry[key] = search[key]
            self.search.append(entry)
        if sitemap:
            self.sitemap.append((url, lastmod or ""))

    # ----- helpers -----
    def md(self, text: Optional[str]) -> str:
        return markdown.render(text or "")[0]

    def mdi(self, text: Optional[str]) -> str:
        return markdown.Renderer().inline(text or "")

    def show(self, entry: Dict[str, Any]) -> bool:
        """Unconfirmed details (social handles, addresses) appear only in development builds."""
        return self.dev or bool(entry.get("confirmed"))

    def asset(self, path: str) -> str:
        if path == "/static/css/site.css":
            return f"{path}?v={self.v['css']}"
        if path == "/static/js/site.js":
            return f"{path}?v={self.v['js']}"
        if path.startswith("/static/js/academy-") and path.endswith(".js"):
            # AUTONUITY Academy's modules import one another, so they share one fingerprint (outputs.write_all adds
            # it to their imports too): a change to any of them reaches every visitor despite year-long caching.
            if "academy-js" not in self.v:
                self.v["academy-js"] = academy_js_version()
            return f"{path}?v={self.v['academy-js']}"
        if path.startswith("/static/") and path.endswith((".css", ".js")):
            # Any other script or style sheet (for example the North Star simulator's) gets its own fingerprint.
            if path not in self.v:
                self.v[path] = sha256_file(STATIC / path[len("/static/"):])[:10]
            return f"{path}?v={self.v[path]}"
        return path


def academy_js_version() -> str:
    """One fingerprint for all of AUTONUITY Academy's JavaScript modules (static/js/academy-*.js)."""
    digest = hashlib.sha256()
    for f in sorted((STATIC / "js").glob("academy-*.js")):
        digest.update(f.name.encode("utf-8") + b"\0" + f.read_bytes())
    return digest.hexdigest()[:10]


def cur(a: str, b: str) -> str:
    return ' aria-current="page"' if a == b else ""


# ---------------------------------------------------------------- components
def chip(text: str, kind: str = "plain") -> str:
    return f'<span class="chip chip--{esc(kind)}">{esc(text)}</span>'


def eyebrow(text: Optional[str], idx: Optional[str] = None, star: bool = False) -> str:
    if not text:
        return ""
    lead = f'<span class="idx">{esc(idx)}</span> · ' if idx else ""
    if star:
        # An opening's label: the brand's compass, small, in place of the section number (Round 2 revised, docs/27)
        return f'<p class="eyebrow eyebrow--star">{STAR_MARK}{lead}{esc(text)}</p>'
    return f'<p class="eyebrow">{lead}{esc(text)}</p>'


def btn(href: str, label: str, kind: str = "primary", icon_name: Optional[str] = "arrow",
        small: bool = False, extra: str = "") -> str:
    cls = f"btn btn-{kind}" + (" btn-sm" if small else "")
    ic = icon(icon_name, 16) if icon_name else ""
    return f'<a class="{cls}" href="{esc(href)}"{extra}>{esc(label)}{ic}</a>'


def actions(items: Optional[Sequence[Dict[str, Any]]]) -> str:
    if not items:
        return ""
    out = []
    for i, a in enumerate(items):
        kind = a.get("kind") or ("primary" if i == 0 else "ghost")
        extra = attrs(data_preselect=a.get("preselect"))
        out.append(btn(a["href"], a["label"], kind, a.get("icon", "arrow"), extra=extra))
    return f'<div class="actions">{"".join(out)}</div>'


def text_link(href: str, label: str) -> str:
    return f'<a class="text-link" href="{esc(href)}">{esc(label)}{icon("arrow", 16)}</a>'


def notice(title: str, body_html: str, kind: str = "warning") -> str:
    cls = "notice" + (" notice--info" if kind == "info" else "")
    ic = icon("info" if kind == "info" else "alert", 20)
    head = f"<strong>{esc(title)}</strong> " if title else ""
    return f'<div class="{cls}" role="note">{ic}<div><p>{head}{body_html}</p></div></div>'


def orbit_deco() -> str:
    return ('<div class="orbit-deco" aria-hidden="true"><span class="ring ring--1"><i></i></span>'
            '<span class="ring ring--2"><i></i></span><span class="ring ring--3"></span></div>')


def breadcrumbs(crumbs: Optional[Sequence[Tuple[str, Optional[str]]]]) -> str:
    if not crumbs:
        return ""
    items = ['<li><a href="/">Home</a></li>']
    for label, href in crumbs:
        if href:
            items.append(f'<li><a href="{esc(href)}">{esc(label)}</a></li>')
        else:
            items.append(f'<li aria-current="page">{esc(label)}</li>')
    return f'<nav class="breadcrumbs" aria-label="Breadcrumb"><ol>{"".join(items)}</ol></nav>'


def section(inner: str, *, sid: Optional[str] = None, band: bool = False, tight: bool = False,
            label_id: Optional[str] = None, wrap: str = "wrap") -> str:
    cls = "section" + (" band" if band else "") + (" section--tight" if tight else "")
    return (f'<section class="{cls}"{attrs(id=sid, aria_labelledby=label_id)}>'
            f'<div class="{wrap}">{inner}</div></section>')


def section_head(ctx: Ctx, *, eyebrow_text: Optional[str] = None, title: Optional[str] = None,
                 intro: Optional[str] = None, center: bool = False, hid: Optional[str] = None,
                 aside: str = "", level: int = 2) -> str:
    if not (title or eyebrow_text or intro):
        return ""
    cls = "section-head" + (" section-head--center" if center else "") + (" section-head--split" if aside else "")
    title_html = f"<h{level}{attrs(id=hid)}>{ctx.mdi(title)}</h{level}>" if title else ""
    intro_html = f'<p class="lede">{ctx.mdi(intro)}</p>' if intro else ""
    core = eyebrow(eyebrow_text) + title_html + intro_html
    if aside:
        return f'<div class="{cls} reveal"><div>{core}</div>{aside}</div>'
    return f'<div class="{cls} reveal">{core}</div>'


def card(ctx: Ctx, *, title: str, text: str = "", href: Optional[str] = None, icon_name: Optional[str] = None,
         meta: Optional[Sequence[str]] = None, chips: str = "", index: Optional[str] = None,
         foot: str = "", cls: str = "", planned: bool = False, delay: int = 0, level: int = 3,
         body_html: str = "") -> str:
    classes = "card reveal" + (" card--planned" if planned else "") + (f" {cls}" if cls else "")
    parts = []
    if index:
        parts.append(f'<span class="card-index" aria-hidden="true">{esc(index)}</span>')
    if icon_name:
        parts.append(f'<span class="card-icon" aria-hidden="true">{icon(icon_name, 22)}</span>')
    if meta:
        sep = ' <span class="sep" aria-hidden="true"></span> '
        parts.append(f'<p class="card-meta">{sep.join(esc(m) for m in meta if m)}</p>')
    if chips:
        parts.append(f'<div class="chips">{chips}</div>')
    parts.append(f"<h{level}>{ctx.mdi(title)}</h{level}>")
    if text:
        parts.append(f"<p>{ctx.mdi(text)}</p>")
    if body_html:
        parts.append(body_html)
    if href and not foot:
        foot = '<span class="arrow" aria-hidden="true">' + icon("arrow", 15) + "</span>"
    if foot:
        parts.append(f'<div class="card-foot">{foot}</div>')
    delay_attr = attrs(data_delay=str(delay) if delay else None)
    # A space between the parts: a linked card is read as one name, and its parts are separate boxes.
    if href:
        return f'<a class="{classes}" href="{esc(href)}"{delay_attr}>{" ".join(parts)}</a>'
    return f'<article class="{classes}"{delay_attr}>{" ".join(parts)}</article>'


def ticks(items: Iterable[str], ctx: Ctx, negative: bool = False) -> str:
    cls = "ticks" + (" ticks--no" if negative else "")
    return f'<ul class="{cls}">' + "".join(f"<li>{ctx.mdi(i)}</li>" for i in items) + "</ul>"


def picture(kind: str, *, alt: str, sizes: str, eager: bool = False, cls: str = "") -> str:
    """The official logo files, compressed only (never redrawn). kind: 'wordmark' (the logo: the North Star and AUTONUITY),
    'logo-full' (the master artwork, which adds the definition of autonuity; Dec 12, 2026) or 'north-star' (the symbol)."""
    widths = {"wordmark": [480, 720, 960], "logo-full": [480, 720, 960, 1254]}.get(kind, [320, 640])
    full = widths[-1]
    avif = ", ".join(f"/static/img/brand/{kind}-{w}.avif {w}w" for w in widths)
    jpg = ", ".join(f"/static/img/brand/{kind}-{w}.jpg {w}w" for w in widths)
    fallback = f"/static/img/brand/{kind}-{widths[1] if len(widths) > 2 else widths[0]}.jpg"
    loading = ' fetchpriority="high"' if eager else ' loading="lazy"'
    return (f'<picture{attrs(class_=cls or None)}><source type="image/avif" srcset="{avif}" sizes="{esc(sizes)}">'
            f'<img src="{fallback}" srcset="{jpg}" sizes="{esc(sizes)}" width="{full}" height="{full}" '
            f'alt="{esc(alt)}" decoding="async"{loading}></picture>')


def scenery(*, eager: bool = False, cls: str = "sky-img", portrait: bool = True) -> str:
    """The mountain lake at night from the founder's brand guide (Option 3, Dec 14, 2026), behind every opening since Dec 16, 2026.
    Decoration, so its alt text is empty and no words are ever part of the picture. Portrait windows get the portrait
    scene; the browser fetches one JPEG of one size (tools/scenery_assets.sh). JPEG only since Dec 16, 2026: the Claude
    app's Chromium browser loaded the scenery AVIFs but drew nothing (the compass AVIFs draw), so the founder saw no sky.
    The AVIF files stay in static/img/scenery/ for a re-encode.
    portrait=False keeps the landscape everywhere: a slim horizon or a side crop shows the mountains, never the portrait's
    tall empty sky (Round 2 revised, Dec 15, 2026)."""
    def srcset(kind: str, widths: Sequence[int], ext: str) -> str:
        return ", ".join(f"/static/img/scenery/landscape-{kind}-{w}.{ext} {w}w" for w in widths)
    tall, wide = (430, 645, 863), (960, 1280, 1586)
    portrait, keep_portrait = "(max-aspect-ratio: 4/5)", portrait
    loading = ' fetchpriority="high"' if eager else ' loading="lazy"'
    tall_sources = (f'<source media="{portrait}" type="image/jpeg" srcset="{srcset("mobile", tall, "jpg")}" sizes="100vw">'
                    if keep_portrait else "")
    return (f'<picture class="{esc(cls)}">{tall_sources}'
            f'<img src="/static/img/scenery/landscape-desktop-1280.jpg" srcset="{srcset("desktop", wide, "jpg")}" sizes="100vw" '
            f'width="1586" height="992" alt="" decoding="async"{loading}></picture>')


def moving_scenery(name: str, made: Dict[str, Any]) -> str:
    """The home page’s moving landscape (Fri Dec 18, 2026, at the founder’s request): their screensaver’s mountain
    lake, the aurora drifting and the water rippling while the mountains, the stars and the page’s own compass and
    wordmark stay still. The screensaver’s painted compass and wordmark are taken out (tools/sky_video.swift), and
    content/sky-video.json (made) lists what the tool wrote. The still picture is the video’s first frame: it shows first,
    and it stays with Reduce motion, the site’s Off setting, Save-Data, a slow connection or forced colours
    (static/js/sky-video.js plays the video only when motion is welcome, fading it in over that same frame, so nothing
    jumps). Decoration: hidden from assistive technology by its .sky, with no controls and no sound."""
    wide, tall = made["stills"]["desktop"], made["stills"]["mobile"]

    def srcset(kind: str, widths: Sequence[int]) -> str:
        return ", ".join(f"/static/img/scenery/{name}-{kind}-{w}.jpg {w}w" for w in widths)
    still = (f'<picture class="sky-img"><source media="(max-aspect-ratio: 4/5)" type="image/jpeg" '
             f'srcset="{srcset("mobile", tall["widths"])}" sizes="100vw">'
             f'<img src="/static/img/scenery/{name}-desktop-1280.jpg" srcset="{srcset("desktop", wide["widths"])}" sizes="100vw" '
             f'width="{wide["width"]}" height="{wide["height"]}" alt="" decoding="async" fetchpriority="high"></picture>')
    # A browser plays the first source it can: the phones’ portrait crop first, and HEVC (smaller) before H.264 in each
    # pair. Each address carries its file’s fingerprint, so a new encoding reaches visitors despite long caching.
    sources = "".join(f'<source{attrs(media=v["media"] or None)} src="{esc(v["src"])}?v={sha256_file(STATIC / v["src"][len("/static/"):])[:10]}" '
                      f'type="{esc(v["type"])}">' for v in made["videos"])
    return (still + '<video class="sky-img sky-video" muted loop playsinline preload="none" disablepictureinpicture '
            f'disableremoteplayback data-sky-video>{sources}</video>')


def compass_picture(*, sizes: str, eager: bool = False, cls: str = "") -> str:
    """The unboxed compass (the brand guide's display version of the North Star, Dec 14, 2026), scaled only. It stands
    on the sky by itself: no tile, halo, ring or motion. Decoration beside the name, so its alt text is empty."""
    widths = (240, 480, 720)
    avif = ", ".join(f"/static/img/brand/compass-{w}.avif {w}w" for w in widths)
    png = ", ".join(f"/static/img/brand/compass-{w}.png {w}w" for w in widths)
    loading = "" if eager else ' loading="lazy"'  # the scene keeps the high priority on the home page
    return (f'<picture{attrs(class_=cls or None)}><source type="image/avif" srcset="{avif}" sizes="{esc(sizes)}">'
            f'<img src="/static/img/brand/compass-480.png" srcset="{png}" sizes="{esc(sizes)}" width="720" height="720" '
            f'alt="" decoding="async"{loading}></picture>')


# The small star beside an opening's label: the brand's compass at its smallest size, scaled only, as decoration.
STAR_MARK = ('<img class="eyebrow-star" src="/static/img/brand/compass-64.png" width="64" height="64" alt="" '
             'decoding="async">')

# The three kinds of opening (Round 2 revised, Dec 15, 2026; docs/27). The home page keeps its full landscape. Major
# introductions (the Academy, its six programmes, Resources, Workshops) use scene_hero(): a shorter, asymmetric scene.
# Short introductions use page_hero() with a slim horizon, an off-centre ridge, a shallow strip or the compass on a quiet
# sky; every other page, and every working screen, a quiet opening with the small star. A new page inherits "star", or
# "quiet" if it is an app ("compact"), so it never needs a picture to look finished.
# Since Dec 16, 2026 every one of them also stands on the night sky (the founder: "I want the beautiful background to be
# implemented throughout all the pages not just the home page"): hero_layer() draws the landscape behind each opening,
# and a treatment now only shapes the opening (its padding, an aside's panels, the compass).
TREATMENTS = ("horizon", "ridge", "strip", "compass", "star", "quiet")


def hero_layer(treatment: str) -> str:
    """The night sky behind an opening (Dec 16, 2026): the home page's landscape, its mountains in a foot below the words
    (site.css, .page-hero--sky), plus the compass on the pages that had it. Decoration, hidden from assistive technology."""
    sky = (f'<div class="hero-scene hero-scene--sky" aria-hidden="true">'
           f'{scenery(eager=True, cls="hero-scene-img", portrait=False)}</div>')
    if treatment == "compass":
        return sky + (f'<div class="hero-sky" aria-hidden="true">'
                      f'{compass_picture(sizes="(max-width: 900px) 96px, 168px", cls="hero-sky-compass")}</div>')
    return sky


def scene_art_compass() -> str:
    """The compass on the lake's axis, inside two fine still rings: decoration beside the words."""
    return ('<span class="scene-ring scene-ring--outer"></span><span class="scene-ring scene-ring--inner"></span>'
            + compass_picture(sizes="(max-width: 900px) 120px, 176px", cls="scene-compass"))


def scene_band(label: str, items: Sequence[Tuple[str, Optional[str]]], *, nav: bool = False) -> str:
    """The solid band under a major introduction: the ways back in (a navigation) or the programme at a glance."""
    lis = "".join(f'<li><a href="{esc(h)}">{esc(t)}</a></li>' if h else f'<li>{esc(t)}</li>' for t, h in items)
    tag = "nav" if nav else "div"
    return (f'<{tag} class="scene-band" aria-label="{esc(label.rstrip("?"))}"><div class="wrap">'
            f'<p class="scene-band-k">{esc(label)}</p><ul>{lis}</ul></div></{tag}>')


def scene_hero(ctx: Ctx, *, kind: str, title: str, accent: str = "", eyebrow_text: Optional[str] = None,
               lede: str = "", crumbs: Optional[Sequence[Tuple[str, Optional[str]]]] = None, actions_html: str = "",
               facts_html: str = "", extra: str = "", art: str = "", art_cls: str = "", band: str = "") -> str:
    """A major introduction (Round 2 revised, Dec 15, 2026; docs/27): a shorter, asymmetric night scene than the home
    page's. The words stand on the dark side, one picture sits on the lake's axis, and a solid band follows. kind picks
    the crop: "lake" (a lower horizon) or "ridge" (a single ridge). Every word is real text; the scene and the art are
    decoration, hidden from assistive technology."""
    h1 = (f'<h1 id="hero-title" class="scene-title"><span class="st-sans">{ctx.mdi(title)}</span>'
          + (f' <span class="st-serif">{esc(accent)}</span>' if accent else "") + "</h1>")
    copy = (f'<div class="scene-copy">{breadcrumbs(crumbs)}{eyebrow(eyebrow_text)}{h1}'
            + (f'<p class="scene-lede">{ctx.mdi(lede)}</p>' if lede else "")
            + (f'<div class="scene-actions">{actions_html}</div>' if actions_html else "")
            + facts_html + extra + "</div>")
    art_html = (f'<div class="scene-art{" scene-art--" + art_cls if art_cls else ""}" aria-hidden="true">{art}</div>'
                if art else "")
    return (f'<section class="scene-hero scene-hero--{esc(kind)}" aria-labelledby="hero-title"><div class="scene-stage">'
            f'<div class="scene" aria-hidden="true">{scenery(eager=True, cls="scene-img")}</div>'
            f'<div class="wrap scene-grid">{copy}{art_html}</div></div>{band}</section>')


def scene_link(href: str, label: str) -> str:
    """The quieter way on, beside an opening's one filled button."""
    return f'<a class="scene-link" href="{esc(href)}"><span>{esc(label)}</span>{icon("arrow", 16)}</a>'


def status_flag(ctx: Ctx, item: Any) -> str:
    """Drafts are visibly labelled in development builds; production never contains them."""
    if not ctx.dev or not getattr(item, "is_draft", False):
        return ""
    labels = {"draft": "Draft", "review": "In review", "ready": "Ready for approval"}
    label = labels.get(item.status, item.status.title())
    return (f'<p class="draft-flag">{chip(label + " · not approved for publication", "draft")}</p>')


# ---------------------------------------------------------------- chrome
# The header's symbol (Option 3, Dec 14, 2026): the unboxed compass from the founder's brand guide, scaled only
# (tools/scenery_assets.sh). The boxed logo files stay as they are, for certificates and the opening sequence; the favicon and
# app icons come from the founder's app icon since Dec 18, 2026 (tools/app_icon_assets.sh).
BRAND_MARK = ('<img src="/static/img/brand/compass-64.png" srcset="/static/img/brand/compass-64.png 1x, '
              '/static/img/brand/compass-128.png 2x, /static/img/brand/compass-192.png 3x" width="40" height="40" alt="">')


def nav_sections(entry: Dict[str, Any]) -> List[str]:
    """The sections a menu stands for: its own, plus any it gathers (Research holds Technology, Resources holds
    Insights and About holds Community since Option 3, Dec 14, 2026), so the right menu shows as current."""
    return list(entry.get("sections") or [entry["key"]])


def header(ctx: Ctx, section_key: Optional[str], url: str) -> str:
    site = ctx.s.site
    nav_items = []
    for entry in site["nav"]:
        key = entry["key"]
        is_cur = section_key in nav_sections(entry)
        if entry.get("items"):
            pid = f"nav-panel-{key}"
            links = []
            for it in entry["items"]:
                sep = ' class="nav-sep"' if it.get("rule") else ""
                links.append(f'<li{sep}><a href="{esc(it["href"])}"{cur(it["href"], url)}><span class="t">{esc(it["label"])}</span> '
                             f'<span class="d">{esc(it.get("desc", ""))}</span></a></li>')
            groups = []
            for gi, g in enumerate(entry.get("groups", [])):
                gid = f"{pid}-g{gi + 1}"
                glinks = "".join(f'<li><a href="{esc(it["href"])}"{cur(it["href"], url)}><span class="t">{esc(it["label"])}</span> '
                                 f'<span class="d">{esc(it.get("desc", ""))}</span></a></li>' for it in g["items"])
                groups.append(f'<p class="nav-group" id="{gid}">{esc(g["title"])}</p><ul aria-labelledby="{gid}">{glinks}</ul>')
            wide = " nav-panel--groups" if groups else ""
            nav_items.append(
                f'<li class="nav-item{" is-current" if is_cur else ""}" data-nav-item>'
                f'<button class="nav-link" type="button" aria-expanded="false" aria-controls="{pid}" data-nav-toggle>'
                f'{esc(entry["label"])}{icon("chevron", 12)}</button>'
                f'<div class="nav-panel{wide}" id="{pid}"><ul>{"".join(links)}</ul>{"".join(groups)}</div></li>')
        else:
            nav_items.append(f'<li class="nav-item{" is-current" if is_cur else ""}"><a class="nav-link" href="{esc(entry["href"])}"'
                             f'{cur(entry["href"], url)}>{esc(entry["label"])}</a></li>')

    # Sign in and Get started (Prompt 03, Dec 18, 2026), in place of the workshop button
    acts = site["header_actions"]
    sign_in, start = acts["sign_in"], acts["get_started"]
    home = " is-home" if url == "/" else ""  # the home page is one screen: no menu row, only the menu button
    return f'''<header class="site-header{home}" data-header>
  <div class="wrap header-inner">
    <a class="brand" href="/">
      <span class="brand-mark">{BRAND_MARK}</span>
      <span class="brand-name">AUTONUITY<sup>™</sup></span><span class="vh"> home</span>
    </a>
    <nav class="primary-nav" aria-label="Main">
      <ul class="nav-list">{"".join(nav_items)}</ul>
    </nav>
    <div class="header-actions">
      <button class="icon-btn search-btn" type="button" data-search-open aria-label="Search the site">{icon("search", 20)}</button>
      <button class="icon-btn motion-btn" type="button" aria-pressed="false" aria-label="Pause background motion" title="Pause background motion" data-motion-toggle data-js-only><span class="mb-pause">{icon("pause", 18)}</span><span class="mb-play">{icon("resume", 18)}</span></button>
      <a class="header-signin" href="{esc(sign_in["href"])}"{cur(sign_in["href"], url)}>{esc(sign_in["label"])}</a>
      <a class="btn btn-primary btn-sm btn-subscribe" href="{esc(start["href"])}">{esc(start["label"])}</a>
      <button class="menu-btn" type="button" aria-expanded="false" aria-controls="mobile-nav" aria-label="Open menu" data-menu-toggle><span class="burger" aria-hidden="true"></span><span class="mw-open" aria-hidden="true">Menu</span><span class="mw-close" aria-hidden="true">Close</span></button>
      <a class="menu-link" href="/site-map/"><span class="burger" aria-hidden="true"></span>Menu</a>
    </div>
  </div>
</header>
{site_menu(ctx, url)}'''


def site_menu(ctx: Ctx, url: str) -> str:
    """The menu on every page (Fri Dec 18, 2026, the single-screen home): every destination in the groups of
    content/site.json ("menu"), with a field that narrows the list as you type, the first steps, the legal pages and
    the motion setting. Without JavaScript the header's Menu link opens the site map, which lists the same groups."""
    site = ctx.s.site
    menu = site["menu"]
    acts = site["header_actions"]
    sign_in, start = acts["sign_in"], acts["get_started"]
    groups = []
    for gi, g in enumerate(menu["groups"]):
        gid = f"menu-g{gi + 1}"
        links = "".join(f'<li><a href="{esc(it["href"])}"{cur(it["href"], url)}><span class="t">{esc(it["label"])}</span>'
                        f'<span class="d">{esc(it.get("desc", ""))}</span></a></li>' for it in g["items"])
        groups.append(f'<section class="menu-group" aria-labelledby="{gid}" data-menu-group>'
                      f'<h2 id="{gid}">{esc(g["title"])}</h2><ul>{links}</ul></section>')
    legal = "".join(f'<li><a href="{esc(l["href"])}"{cur(l["href"], url)}>{esc(l["label"])}</a></li>' for l in menu["legal"])
    # "What is AUTONUITY?" for first-time visitors, first in the menu (the founder, Sat Dec 19, 2026: moved here from
    # under the home page's four buttons). It stays visible while "Find a page" narrows the groups.
    nc = menu.get("newcomer")
    newcomer = (f'\n      <p class="menu-newcomer"><a href="{esc(nc["href"])}"{cur(nc["href"], url)}>{icon("info", 16)}'
                f'<span>{esc(nc["label"])}</span></a></p>' if nc else "")
    return f'''<div class="site-menu" id="mobile-nav" data-mobile-nav hidden>
  <div class="menu-inner">
    <div class="menu-top">
      <div class="menu-find" data-js-only>
        <label class="menu-find-l" for="menu-find">Find a page</label>
        <div class="menu-find-box">{icon("search", 18)}<input id="menu-find" type="search" autocomplete="off" spellcheck="false" placeholder="Glossary, certificate, pricing…" aria-describedby="menu-find-status" data-menu-find></div>
        <p class="menu-find-status" id="menu-find-status" role="status" aria-live="polite" data-menu-find-status></p>
      </div>
      <div class="menu-cta">
        <a class="btn btn-primary" href="{esc(start["href"])}">{esc(start["label"])}{icon("arrow", 16)}</a>
        <a class="btn btn-ghost" href="{esc(sign_in["href"])}">{icon("user", 16)}{esc(sign_in["label"])}</a>
        <button class="btn btn-ghost" type="button" data-search-open>{icon("search", 16)}Search the site</button>
      </div>{newcomer}
    </div>
    <nav class="menu-groups" aria-label="All pages">{"".join(groups)}</nav>
    <div class="menu-foot">
      <ul class="menu-legal"><li><a href="/"{cur("/", url)}>Home</a></li>{legal}</ul>
      {motion_setting("menu")}
      <p class="mobile-note">{slogan(site["mission"])}</p>
    </div>
  </div>
</div>'''


def footer(ctx: Ctx) -> str:
    site = ctx.s.site
    principles = "".join(
        f'<li class="principle"><span class="n">0{i + 1}</span><b>{esc(p["name"])}</b><span>{esc(p["short"])}</span></li>'
        for i, p in enumerate(site["principles"]))
    cols = []
    for i, col in enumerate(site["footer"]["columns"]):
        hid = f"footer-col-{i}"
        links = "".join(f'<li><a href="{esc(l["href"])}">{esc(l["label"])}</a></li>' for l in col["links"])
        cols.append(f'<nav class="footer-col" aria-labelledby="{hid}"><h2 id="{hid}">{esc(col["title"])}</h2><ul>{links}</ul></nav>')
    socials = []
    for s in site["social"]:
        if not ctx.show(s):
            continue
        flag = "" if s.get("confirmed") else ' <span class="vh">(handle to be confirmed)</span>'
        socials.append(f'<a href="{esc(s["url"])}" rel="me noopener">{icon(s["icon"], 18)}{esc(s["label"])}{flag}</a>')
    social_html = f'<div class="social-links">{"".join(socials)}</div>' if socials else ""
    legal = "".join(f'<li><a href="{esc(l["href"])}">{esc(l["label"])}</a></li>' for l in site["footer"]["legal"])
    year = date.today().year
    return f'''<footer class="site-footer">
  <div class="wrap">
    <section class="north-panel" aria-label="Mission and principles">
      <span class="north-mark"><img src="/static/img/brand/compass-128.png" srcset="/static/img/brand/compass-128.png 1x, /static/img/brand/compass-192.png 2x" width="64" height="64" alt="" loading="lazy" decoding="async"></span>
      <p class="mission">{slogan(site["mission"])}</p>
      <p class="statement-line">{esc(site["statement"])}</p>
      <ul class="principles">{principles}</ul>
    </section>
    <div class="footer-grid" id="site-map">
      <div class="footer-about">
        <a class="brand" href="/"><span class="brand-mark">{BRAND_MARK}</span><span class="brand-name">AUTONUITY<sup>™</sup></span><span class="vh"> home</span></a>
        <p>{esc(site["footer"]["about"])}</p>
        {social_html}
        {motion_setting("footer")}
      </div>
      {"".join(cols)}
    </div>
    <div class="footer-bottom">
      <p>© {year} {esc(site["legal_name"])}. {esc(site["footer"]["note"])}</p>
      <ul>{legal}</ul>
    </div>
  </div>
</footer>'''


def search_dialog() -> str:
    return f'''<dialog class="search-dialog" data-search-dialog aria-label="Search the site">
  <div class="search-head">
    {icon("search", 20)}
    <label class="vh" for="site-search">Search the site</label>
    <input id="site-search" type="search" placeholder="Search resources, research, the glossary…" autocomplete="off" spellcheck="false" aria-controls="site-search-results" aria-describedby="site-search-help">
    <button class="esc" type="button" data-search-close aria-label="Close search (Esc)">Esc</button>
  </div>
  <p class="search-hint" data-search-status></p>
  <ul class="search-results" id="site-search-results" data-search-results></ul>
  <p class="vh" aria-live="polite" data-search-live></p>
  <div class="search-foot" id="site-search-help"><span><kbd>↑</kbd> <kbd>↓</kbd> to move</span><span><kbd>Enter</kbd> to open</span><span><kbd>Esc</kbd> to close</span></div>
</dialog>'''


# The ambient background, ported from the HQ design system v1: decoration only, it never shows data.
# Static markup and no inline styles (the CSP forbids them); every value lives in site.css.
AMBIENT = ('<div class="ambient" aria-hidden="true"><div class="amb-base"></div>'
           '<div class="amb-hues"><i class="amb-hue a"></i><i class="amb-hue b"></i></div>'
           '<div class="amb-orbs">' + "".join(f'<i class="orb orb-{n}"></i>' for n in range(1, 7)) + '</div>'
           '<div class="amb-grid"><i></i></div><i class="amb-sweep"></i>'
           '<i class="amb-pulse amb-pulse-1"></i><i class="amb-pulse amb-pulse-2"></i>'
           '<div class="amb-particles">' + "<i></i>" * 30 + '</div><div class="amb-vignette"></div></div>')


def motion_setting(uid: str) -> str:
    """Full, Calm or Off for the background motion (needs JavaScript; hidden without it)."""
    return (f'<div class="motion-setting" data-js-only><span class="motion-label" id="motion-label-{uid}">Background motion</span>'
            f'<span class="seg" role="group" aria-labelledby="motion-label-{uid}" data-ambience-control>'
            '<button type="button" data-mode="full" aria-pressed="false">Full</button>'
            '<button type="button" data-mode="calm" aria-pressed="false">Calm</button>'
            '<button type="button" data-mode="off" aria-pressed="false">Off</button></span>'
            '<span class="motion-note" data-motion-note hidden>Your device asks for reduced motion, so the background stays still.</span></div>')


def slogan(text: str) -> str:
    """The slogan, for display: one span per sentence, kept together (.slogan-part is an inline-block), so where the
    whole slogan does not fit on one line it breaks between its sentences, never mid-sentence. Plain text everywhere
    else: titles, metadata, structured data and feeds."""
    parts = [p for p in re.split(r"(?<=\.)\s+", text.strip()) if p]
    return " ".join(f'<span class="slogan-part">{esc(p)}</span>' for p in parts)


def launch_screen(ctx: Ctx) -> str:
    """The home page's opening sequence (HQ design): the official AUTONUITY logo exactly as supplied (the founder's file of
    Dec 12, 2026), a halo behind it and a
    ring drawn around it, never on it. Shown only when the head script adds .is-launching; it hides itself even
    without site.js, and a click or any key skips it."""
    return ('<div class="launch" aria-hidden="true" data-launch-screen><div class="launch-stage"><span class="launch-halo"></span>'
            + picture("wordmark", alt="", sizes=HERO_SIZES, cls="launch-mark")
            + '<svg class="launch-ring" viewBox="0 0 100 100" focusable="false"><rect x=".5" y=".5" width="99" height="99" pathLength="100"/></svg></div>'
            f'<p class="launch-line">{slogan(ctx.s.site["mission"])}</p><div class="launch-bar"><i></i></div>'
            '<p class="launch-skip">Click or press any key to continue</p></div>')


def proto_bar(ctx: Ctx) -> str:
    if not ctx.dev:
        return ""
    return ('<div class="proto-bar" role="note">Local prototype · not public'
            '<span> · Drafts shown for review · Nothing here is published until the founder approves it</span></div>')


def og_image(key: Optional[str]) -> Tuple[str, int, int]:
    for name in (key, "default"):
        if name and (STATIC / "img" / "og" / f"{name}.jpg").exists():
            return f"/static/img/og/{name}.jpg", 1200, 630
    return "/static/img/brand/wordmark-960.jpg", 960, 960


# Pages on a calm, solid surface (Option 3, Dec 14, 2026): the Academy (placement, enrolment, checkout, lessons and
# certificate checks), research, and the free AI basics guide; long-form articles join them through reading=True.
QUIET_PATHS = ("/academy/", "/research/", "/resources/start-here/")


def document(ctx: Ctx, *, url: str, title: str, description: str, body: str,
             section_key: Optional[str] = None, crumbs: Optional[Sequence[Tuple[str, Optional[str]]]] = None,
             jsonld: Optional[List[Dict[str, Any]]] = None, og: Optional[str] = None,
             noindex: bool = False, og_type: str = "website", launch: bool = False, reading: bool = False,
             scripts: Sequence[str] = ()) -> str:
    site = ctx.s.site
    full_title = site["home_title"] if url == "/" else f"{title} | {SITE_NAME}"
    canonical = ctx.base + url
    img, w, h = og_image(og)
    robots = '<meta name="robots" content="noindex, nofollow">' if (ctx.dev or ctx.private or noindex) else ""
    graph: List[Dict[str, Any]] = list(jsonld or [])
    if crumbs:
        trail = [{"@type": "ListItem", "position": 1, "name": "Home", "item": ctx.base + "/"}]
        for i, (label, href) in enumerate(crumbs, start=2):
            trail.append({"@type": "ListItem", "position": i, "name": label, "item": ctx.base + (href or url)})
        graph.append({"@type": "BreadcrumbList", "itemListElement": trail})
    ld = ""
    if graph:
        payload = {"@context": "https://schema.org", "@graph": graph}
        ld = '<script type="application/ld+json">' + json.dumps(payload, ensure_ascii=False).replace("</", "<\\/") + "</script>"
    card_type = "summary_large_image" if w > h else "summary"
    # "module:/static/js/x.js" loads a JavaScript module (deferred by default); anything else is a classic script.
    extra_scripts = "".join(f'<script type="module" src="{ctx.asset(s[len("module:"):])}"></script>\n' if s.startswith("module:")
                            else f'<script src="{ctx.asset(s)}" defer></script>\n' for s in scripts)
    # DM Sans sets every page's headings, copy and controls and Archivo the wordmark in the header (the brand guide's fonts,
    # Dec 14, 2026); the home page also preloads the Cormorant Garamond Italic its slogan ends in. Preloading them avoids
    # a visible change of font after the first paint.
    fonts = ["dm-sans-variable", "archivo-variable"] + (["cormorant-garamond-italic-variable"] if url == "/" else [])
    # Calm, solid surfaces where people learn, enrol, pay, verify or read at length (Option 3): no moving background.
    quiet = reading or url.startswith(QUIET_PATHS)
    # The home page is one screen with no footer (Fri Dec 18, 2026): every destination is in the menu.
    body_cls = " ".join(c for c in ("reading" if reading else "", "quiet" if quiet else "",
                                    "app-home" if url == "/" else "") if c)
    font_preloads = "".join(f'<link rel="preload" href="/static/fonts/{f}.woff2" as="font" type="font/woff2" crossorigin>\n'
                            for f in fonts)
    return f'''<!DOCTYPE html>
<html lang="en-CA" class="no-js"{" data-launch" if launch else ""}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{esc(full_title)}</title>
<meta name="description" content="{esc(description)}">
<link rel="canonical" href="{esc(canonical)}">
{robots}
<meta name="theme-color" content="#011021">
<meta name="color-scheme" content="dark">
<meta name="referrer" content="strict-origin-when-cross-origin">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" sizes="32x32" href="/static/icons/favicon-32.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="alternate" type="application/rss+xml" title="Insights | {esc(SITE_NAME)}" href="/insights/feed.xml">
<link rel="stylesheet" href="{ctx.asset("/static/css/site.css")}">
{font_preloads}<script>{HEAD_SCRIPT}</script>
<script src="{ctx.asset("/static/js/site.js")}" defer></script>
{extra_scripts}<meta property="og:site_name" content="{esc(SITE_NAME)}">
<meta property="og:type" content="{esc(og_type)}">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(description)}">
<meta property="og:url" content="{esc(canonical)}">
<meta property="og:image" content="{esc(ctx.base + img)}">
<meta property="og:image:width" content="{w}">
<meta property="og:image:height" content="{h}">
<meta property="og:image:alt" content="The AUTONUITY logo: the North Star">
<meta property="og:locale" content="en_CA">
<meta name="twitter:card" content="{card_type}">
{ld}
</head>
<body{f' class="{body_cls}"' if body_cls else ""}>
<a class="skip-link" href="#main">Skip to main content</a>
{AMBIENT}
{launch_screen(ctx) if launch else ""}
{proto_bar(ctx)}
{header(ctx, section_key, url)}
<main id="main" tabindex="-1">
{body}
</main>
{"" if url == "/" else footer(ctx)}
{search_dialog()}
</body>
</html>
'''


def page_hero(ctx: Ctx, *, title: str, lede: str = "", eyebrow_text: Optional[str] = None,
              crumbs: Optional[Sequence[Tuple[str, Optional[str]]]] = None, actions_html: str = "",
              aside: str = "", extra: str = "", deco: bool = True, compact: bool = False, aside_cls: str = "",
              treatment: str = "", subtitle: str = "", support: str = "") -> str:
    """A short or quiet opening (Round 2 revised, Dec 15, 2026; docs/27). treatment: "horizon", "ridge", "strip" or
    "compass" for a short introduction; "star" (the default) or "quiet" (the default for an app's compact opening) for
    every other page. Every opening stands on the night sky (Dec 16, 2026); deco=False leaves out the compass."""
    t = treatment if treatment in TREATMENTS else ("quiet" if compact else "star")
    core = (breadcrumbs(crumbs) + eyebrow(eyebrow_text, star=True) + f"<h1>{ctx.mdi(title)}</h1>"
            + (f'<p class="hero-sub"><span class="st-serif">{esc(subtitle)}</span></p>' if subtitle else "")
            + (f'<p class="lede">{ctx.mdi(lede)}</p>' if lede else "")
            + (f'<p class="lede lede--support">{ctx.mdi(support)}</p>' if support else "") + actions_html + extra)
    layer = hero_layer(t if deco else "star")
    mods = f" page-hero--{t} page-hero--sky" + (" page-hero--compact" if compact else "")
    if aside:
        # aside_cls "define": About's compass and definition, as live text (Round 2 revised, Dec 15, 2026)
        mod, amod = (f" page-hero--{aside_cls}", f" page-hero-aside--{aside_cls}") if aside_cls else ("", "")
        return (f'<section class="page-hero page-hero--split{mods}{mod}">{layer}<div class="wrap">'
                f'<div>{core}</div><div class="page-hero-aside{amod}">{aside}</div></div></section>')
    return f'<section class="page-hero{mods}">{layer}<div class="wrap">{core}</div></section>'
