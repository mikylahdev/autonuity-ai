"""Workshops, the second of AUTONUITY's two offerings (courses and workshops; the summit was retired on Dec 15, 2026). Since Mon Dec 14,
2026 they live inside the programmes, at the founder's word ("Fold into programmes"; docs/23): there is no separate
Workshops page. The page built on Dec 13 is kept in archive/2026-12-14-before-workshops-folded/.

A workshop is some of one programme's lessons, taught to a group in one guided session, built around the lesson that
carries One Moment for its age (docs/22), the moment a person stops and checks. Each programme's page shows its workshop
as a card in "Teach it with a group" (academy_pages.programme_pages), at the anchor #workshop.

content/workshops.json defines each one by references alone: "kids:5.1" is North Star Kids, module 5, lesson 1, and
"kids:5" is module 5 itself (for a title). Everything a card shows is read from the curriculum files: its title, each
lesson's number, title and design-target time, and the total. So a card can never disagree with the lessons. The build
stops if a reference no longer resolves, if a workshop mixes programmes or takes its title from another, if a programme
has two, or if a workshop no longer includes its age's One Moment lesson, which the Academy page says each is built around.

Price, length, format and group size are the founder's decisions (docs/23, 23.4). Until a workshop has them it is
"Planned", and its card is dashed, as planned offers are elsewhere on the site.
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

from .academy_pages import lesson_url
from .chapters import chapter
from .icons import icon
from .layout import Ctx, chip
from .util import esc

SOURCE = "content/workshops.json"
COUNT = {1: "One", 2: "Two", 3: "Three", 4: "Four", 5: "Five", 6: "Six", 7: "Seven", 8: "Eight", 9: "Nine"}
Unit = Tuple[Dict[str, Any], Dict[str, Any], Optional[Dict[str, Any]]]


def unit(ctx: Ctx, ref: str) -> Unit:
    """A module ("kids:5") or a lesson ("kids:5.1") of the curriculum: (programme package, module, lesson or None)."""
    tier, _, rest = ref.partition(":")
    m, _, n = rest.partition(".")
    pkg = ctx.s.academy["programmes"].get(tier)
    if pkg is None or not m.isdigit() or not 1 <= int(m) <= len(pkg["modules"]):
        raise ValueError(f"Workshops: {ref!r} names no programme or module of the curriculum ({SOURCE})")
    mod = pkg["modules"][int(m) - 1]
    if not n:
        return pkg, mod, None
    if not n.isdigit() or not 1 <= int(n) <= len(mod["lessons"]):
        raise ValueError(f"Workshops: {ref!r}: module {m} of {tier} has no lesson {n} ({SOURCE})")
    return pkg, mod, mod["lessons"][int(n) - 1]


def moments(ctx: Ctx, cid: Optional[str]) -> Dict[str, Dict[str, str]]:
    """One Moment's lesson and key for each programme, from the chapter's thread (content/site.json, chapters)."""
    if not cid:
        return {}
    return {line["ref"].partition(":")[0]: line for line in chapter(ctx, cid)["thread"]}


def resolve(ctx: Ctx) -> Dict[str, Dict[str, Any]]:
    """Each programme's workshop, checked against the curriculum: {programme id: the workshop, with what it shows}."""
    data = ctx.s.workshops
    moment = moments(ctx, data.get("moment"))
    order = ctx.s.academy["config"]["order"]
    out: Dict[str, Dict[str, Any]] = {}
    for i, w in enumerate(data["items"], 1):
        units = [unit(ctx, ref) for ref in w.get("lessons", [])]
        if not units or any(lesson is None for _, _, lesson in units) or len({id(pkg) for pkg, _, _ in units}) != 1:
            raise ValueError(f"Workshops, item {i}: list its lessons (\"kids:5.1\"), all from one programme ({SOURCE})")
        pkg = units[0][0]
        p = pkg["programme"]
        if p["id"] in out:
            raise ValueError(f"Workshops: {p['title']} has two workshops, but its page shows one ({SOURCE})")
        if p["id"] not in order:
            raise ValueError(f"Workshops: {p['title']} has no page in the Academy, so its workshop would show nowhere ({SOURCE})")
        title_pkg, title_mod, title_lesson = unit(ctx, w["title_from"])
        if title_pkg is not pkg:
            raise ValueError(f"Workshops, {p['title']}: its title must come from its own programme ({SOURCE})")
        line = moment.get(p["id"])
        if moment and (line is None or line["ref"] not in w["lessons"]):
            raise ValueError(f"Workshops, {p['title']}: the Academy page says each workshop is built around its age's "
                             f"One Moment lesson, but this one no longer includes it "
                             f"({line['ref'] if line else 'none for ' + p['id']}). Add it back, or change that page "
                             f"(content/pages/academy.json, section workshops) ({SOURCE})")
        out[p["id"]] = {**w, "pkg": pkg, "units": units, "title": (title_lesson or title_mod)["title"], "moment": line}
    return out


def card(ctx: Ctx, w: Dict[str, Any]) -> str:
    """The workshop's card: the aside of "Teach it with a group" on its programme's page, at the anchor #workshop."""
    p = w["pkg"]["programme"]
    line = w["moment"]
    rows: List[str] = []
    for ref, (_, mod, lesson) in zip(w["lessons"], w["units"]):
        number = f'{int(mod["number"]):02d}.{ref.partition(".")[2]}'
        tag = ' <span class="ws-tag">The moment</span>' if line and ref == line["ref"] else ""
        # The lesson's place in its programme: the reading page with fees off, the curriculum line on this page with
        # fees on (pay to begin, Dec 14, 2026).
        rows.append(f'<li class="ws-lesson"><span class="ws-lt"><a href="{esc(lesson_url(ctx, p["id"], lesson["id"]))}">'
                    f'<span class="ws-n">{number}</span> {esc(lesson["title"])}</a>{tag}</span>'
                    f'<span class="ws-min">{esc(lesson["minutes"])} min</span></li>')
    n = len(w["units"])
    minutes = sum(int(lesson["minutes"]) for _, _, lesson in w["units"])
    title = esc(w["title"])
    key = f'<p class="ws-key"><span class="ws-key-k">The moment</span> {esc(line["key"])}</p>' if line else ""
    note = ("None is scheduled yet. Workshops for children and young people run only after the curriculum’s review, "
            "including child safeguarding." if w.get("children") else
            "None is scheduled yet. Its price, length and format will be shown before anything is booked.")
    audience = "Workshop" + (f' · {esc(w["for"])}' if w.get("for") else "")
    return (
        f'<article class="card card--planned reveal ac-card ws-card ac-theme-{esc(p["id"])}" id="workshop" '
        f'aria-labelledby="workshop-title"><p class="ac-card-audience">{audience}</p>'
        f'<h3 id="workshop-title">{title}</h3>'
        f'<p>{COUNT.get(n, str(n))} of this programme’s lessons, taught to a group in one guided session.</p>{key}'
        f'<ol class="ws-lessons" aria-label="The workshop’s lessons">{"".join(rows)}</ol>'
        f'<ul class="ac-card-facts"><li>{icon("clock", 15)}<span>{minutes} minutes of lessons</span></li></ul>'
        f'<div class="chips">{chip("Planned", "plan")}</div><p class="ws-note">{note}</p>'
        f'<p class="ac-card-actions"><a class="text-link" href="{esc(ctx.s.workshops["form"])}">Ask about this workshop'
        f'<span class="vh">: {title}</span></a></p></article>')
