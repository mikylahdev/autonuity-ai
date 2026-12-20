"""North Star, the AUTONUITY Simulator: the website's side of the programme.

The Headquarters writes, reviews and supplies the curriculum: the modules, the scenarios and the assessments
(founder directive, Dec 8, 2026: "Do not independently develop conflicting versions of North Star"). The website
renders them. Both sides follow one shared format, northstar/0.1 (docs/18-north-star-specification.md), and this
module enforces it, so a package that breaks it stops the build instead of reaching a learner.

The curriculum has eight modules, as the Master Organizational Overview (December 2026) sets them out, and the
founder's four-question demonstration (the Human Oversight Simulator) comes from the same document, word for word.

The simulator itself runs in the browser (static/js/northstar.js): no account, nothing sent anywhere, progress kept
only in the learner's own browser.
"""
from __future__ import annotations

import json
from typing import Any, Dict, List

from .icons import icon
from .layout import Ctx, chip
from .util import esc

SPEC = "northstar/0.1"
QUALITIES = ("best", "acceptable", "unsafe")
STATUSES = ("sample", "pilot", "released")


def _check_items(where: str, items: List[Dict[str, Any]], modules: set, out: List[str], titled: bool = False) -> None:
    for it in items:
        here = f"{where} {it.get('id')}"
        if it.get("module") not in modules:
            out.append(f"{here}: unknown module {it.get('module')!r}")
        ids = [o.get("id") for o in it.get("options", [])]
        if not 2 <= len(ids) <= 5 or len(set(ids)) != len(ids) or not all(o.get("text") for o in it.get("options", [])):
            out.append(f"{here}: needs 2 to 5 options, each with its own id and text")
        if it.get("answer") not in ids:
            out.append(f"{here}: its answer is not one of its options")
        if not it.get("prompt") or not it.get("explanation"):
            out.append(f"{here}: needs a prompt and an explanation")
        if titled and not it.get("title"):
            out.append(f"{here}: needs a title")


def _scenario_nodes(where: str, s: Dict[str, Any], out: List[str]) -> None:
    """A scenario's own rules, shared by the curriculum and the free simulations: fictional, every node reachable,
    every choice with feedback and a next node, at least one strong choice at each decision, an ending with a
    debrief."""
    if s.get("synthetic") is not True:
        out.append(f"{where}: must be marked synthetic (fictional settings and simulated tools only)")
    nodes = s.get("nodes") or {}
    if s.get("start") not in nodes:
        out.append(f"{where}: its start node is missing")
    reachable, todo = set(), [s.get("start")]
    while todo:
        nid = todo.pop()
        if nid in reachable or nid not in nodes:
            continue
        reachable.add(nid)
        node = nodes[nid]
        if node.get("end"):
            if not node.get("debrief"):
                out.append(f"{where}, {nid}: an ending needs a debrief")
            continue
        choices = node.get("choices") or []
        if not node.get("situation") or not node.get("question") or not 2 <= len(choices) <= 4:
            out.append(f"{where}, {nid}: needs a situation, a question and 2 to 4 choices")
        if not any(c.get("quality") == "best" for c in choices):
            out.append(f"{where}, {nid}: needs at least one choice of quality \"best\"")
        for c in choices:
            if c.get("quality") not in QUALITIES:
                out.append(f"{where}, {nid}: choice {c.get('id')} has quality {c.get('quality')!r}")
            if not c.get("feedback"):
                out.append(f"{where}, {nid}: choice {c.get('id')} has no feedback")
            if c.get("next") not in nodes:
                out.append(f"{where}, {nid}: choice {c.get('id')} leads to a missing node {c.get('next')!r}")
            todo.append(c.get("next"))
    if not any(nodes[n].get("end") for n in reachable if n in nodes):
        out.append(f"{where}: no ending can be reached")
    for nid in nodes:
        if nid not in reachable:
            out.append(f"{where}: node {nid} can never be reached")


def problems(data: Dict[str, Any]) -> List[str]:
    """Everything that breaks the shared format. An empty list means the package can be shown to learners."""
    out: List[str] = []
    if data.get("spec") != SPEC:
        return [f"content/northstar.json: spec must be \"{SPEC}\" (found {data.get('spec')!r})"]
    prog = data.get("programme") or {}
    for key in ("id", "title", "subtitle", "description", "notice", "version", "status", "storage_key"):
        if not prog.get(key):
            out.append(f"North Star programme: missing {key}")
    if prog.get("status") not in STATUSES:
        out.append(f"North Star programme: status must be one of {', '.join(STATUSES)}")

    mods = data.get("modules") or []
    modules = {m.get("id") for m in mods}
    if not mods:
        out.append("North Star: no modules")
    if len(modules) != len(mods):
        out.append("North Star: two modules share an id")
    for m in mods:
        if not (m.get("number") and m.get("title") and m.get("objective")):
            out.append(f"North Star module {m.get('id')}: needs a number, a title and a learning objective")

    item_ids: List[str] = []
    demo = data.get("demonstration")
    if demo is not None:
        if not demo.get("title") or not demo.get("items"):
            out.append("North Star demonstration: needs a title and its questions")
        _check_items("North Star demonstration question", demo.get("items", []), modules, out, titled=True)
        item_ids += [i.get("id") for i in demo.get("items", [])]
    for kind in ("baseline", "post"):
        a = (data.get("assessments") or {}).get(kind)
        if not a or not a.get("items"):
            out.append(f"North Star: the {kind} assessment has no questions")
            continue
        _check_items(f"North Star {kind} question", a["items"], modules, out)
        item_ids += [i.get("id") for i in a["items"]]
    if len(set(item_ids)) != len(item_ids):
        out.append("North Star: every question needs its own id (the post-training assessment must use separate "
                   "questions from the baseline)")

    seen = set()
    for s in data.get("scenarios", []):
        where = f"North Star scenario {s.get('id')}"
        if s.get("id") in seen:
            out.append(f"{where}: duplicate id")
        seen.add(s.get("id"))
        if s.get("module") not in modules:
            out.append(f"{where}: unknown module {s.get('module')!r}")
        _scenario_nodes(where, s, out)
    if not data.get("scenarios"):
        out.append("North Star: no scenarios")
    return out


def launch_problems(data: Dict[str, Any]) -> List[str]:
    """What must be true before North Star reaches the public: reviewed content from the Headquarters, never samples."""
    prog = data.get("programme") or {}
    out = []
    if prog.get("status") == "sample":
        out.append("North Star still holds sample content: the reviewed scenarios and assessments must replace it "
                   "(content/northstar.json, docs/18)")
    reviews = prog.get("reviews") or {}
    for kind in ("technical", "ethics"):
        if not reviews.get(kind):
            out.append(f"North Star has no recorded {kind} review (programme.reviews.{kind} in content/northstar.json); "
                       "the strategy requires technical and ethics review before public release")
    return out


def data_for_page(data: Dict[str, Any]) -> str:
    """The programme as the page carries it: JSON in a data block, which a browser never runs as a script."""
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")


def module_label(data: Dict[str, Any], module_id: str) -> str:
    m = next(x for x in data["modules"] if x["id"] == module_id)
    return f'Module {m["number"]} · {m["title"]}'


def static_demo(data: Dict[str, Any]) -> str:
    """The demonstration as plain text, the way the overview prints it: the questions, then the key."""
    demo = data.get("demonstration")
    if not demo:
        return ""
    qs = "".join(
        f'<li><b>{esc(it["title"])}.</b> {esc(it["prompt"])}<ol class="ns-letters">'
        + "".join(f'<li>{esc(o["text"])}</li>' for o in it["options"]) + '</ol></li>' for it in demo["items"])
    key = "".join(
        f'<li><b>{esc(it["answer"].upper())}</b>: {esc(it["explanation"])}</li>' for it in demo["items"])
    return (f'<h3>{esc(demo["title"])}: the demonstration</h3><ol class="ns-plain">{qs}</ol>'
            f'<details class="ns-key"><summary>Show the answer key</summary><ol class="ns-plain">{key}</ol></details>')


def b_northstar(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """The simulator. Without JavaScript, a fallback lists the learning path and prints the demonstration."""
    data = ctx.s.northstar
    prog = data["programme"]
    a = data["assessments"]
    sample = ""
    if prog["status"] == "sample":
        sample = (f'<p class="ns-sample">{icon("info", 16)}<span><b>Sample content.</b> {esc(prog["status_note"])}</span></p>')
    scen = "".join(f'<li>{esc(s["title"])} <span class="muted">({esc(module_label(data, s["module"]))})</span></li>'
                   for s in data["scenarios"])
    fallback = (
        '<div class="ns-view" data-ns-fallback>'
        '<h2 id="ns-app-title" tabindex="-1">Your learning path</h2>'
        '<p class="ns-lede">The simulator needs JavaScript, which is switched off or blocked in this browser. Everything '
        'else on this website works without it.</p>'
        '<ol class="ns-plain">'
        f'<li><b>{esc(a["baseline"]["title"])}</b>: {len(a["baseline"]["items"])} questions, your starting point.</li>'
        f'<li><b>Practice scenarios</b>, each a fictional situation with decisions to make:<ul>{scen}</ul></li>'
        f'<li><b>{esc(a["post"]["title"])}</b>: {len(a["post"]["items"])} new questions on the same modules.</li>'
        f'<li><b>Your record of completion</b>, to print or save.</li></ol>{static_demo(data)}</div>')
    return (
        f'<section class="section section--tight ns-section" id="{esc(b.get("id", "simulator"))}" aria-labelledby="ns-app-title">'
        '<div class="wrap"><div class="ns" data-northstar>'
        f'<div class="ns-bar"><p class="ns-brand"><span class="ns-brand-name">{esc(prog["title"])}</span> '
        f'<span class="ns-brand-sub">{esc(prog["subtitle"])}</span></p></div>{sample}'
        f'<div class="ns-body" data-ns-root>{fallback}</div>'
        '<p class="vh" aria-live="polite" data-ns-live></p>'
        f'<p class="ns-notice">{esc(prog["notice"])}</p></div>'
        f'<script type="application/json" id="ns-data">{data_for_page(data)}</script></div></section>')


def b_ns_curriculum(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """The curriculum as the overview sets it out: each module and its learning objective."""
    from .pages import wrap_block  # pages imports this module, so import late
    rows = "".join(f'<tr><th scope="row"><span class="ns-mod-n">{esc(m["number"])}</span> {esc(m["title"])}</th>'
                   f'<td>{esc(m["objective"])}</td></tr>' for m in ctx.s.northstar["modules"])
    caption = f'<caption class="vh">{esc(b.get("caption", "North Star modules and their learning objectives"))}</caption>'
    table = (f'<div class="table-wrap reveal"><table class="data-table ns-curriculum">{caption}<thead><tr>'
             f'<th scope="col">Module</th><th scope="col">Learning objective</th></tr></thead><tbody>{rows}</tbody></table></div>')
    return wrap_block(ctx, b, table)


# ------------------------------------------------------------------------------------------------------------------
# North Star's public layer (the founder's North Star strategic repositioning brief, Wed Dec 16, 2026): the free
# simulations anyone can try with no account, and the scenarios planned for each of the six Academy programmes.
# content/northstar-public.json holds them; the shared curriculum package above is untouched.
# ------------------------------------------------------------------------------------------------------------------
PUBLIC_FORMAT = "northstar-public/0.1"
TRY_URL = "/academy/north-star/try/"
QUALITY_LABELS = {"best": ("ok", "Strong choice"), "acceptable": ("mid", "Acceptable, with risks"),
                  "unsafe": ("risk", "Unsafe choice")}


def public_problems(pub: Dict[str, Any], tiers: set) -> List[str]:
    """What breaks the public layer's format. An empty list means it can be shown."""
    if pub.get("format") != PUBLIC_FORMAT:
        return [f"content/northstar-public.json: format must be \"{PUBLIC_FORMAT}\" (found {pub.get('format')!r})"]
    out: List[str] = []
    seen = set()
    for s in pub.get("free", []):
        where = f"North Star free simulation {s.get('id')}"
        if s.get("id") in seen:
            out.append(f"{where}: duplicate id")
        seen.add(s.get("id"))
        if s.get("programme") not in tiers:
            out.append(f"{where}: unknown programme {s.get('programme')!r}")
        if s.get("status") not in STATUSES:
            out.append(f"{where}: status must be one of {', '.join(STATUSES)}")
        for key in ("title", "role"):
            if not s.get(key):
                out.append(f"{where}: missing {key}")
        for nid, node in (s.get("nodes") or {}).items():
            if not node.get("end") and not node.get("label"):
                out.append(f"{where}, {nid}: needs a label, the name of the decision")
        _scenario_nodes(where, s, out)
    ids = [p.get("id") for p in pub.get("programmes", [])]
    if sorted(ids) != sorted(tiers):
        out.append("content/northstar-public.json: programmes must list each Academy programme once")
    for p in pub.get("programmes", []):
        if not p.get("scenarios"):
            out.append(f"content/northstar-public.json: no scenarios listed for {p.get('id')}")
    return out


def public_launch_problems(pub: Dict[str, Any]) -> List[str]:
    """A free simulation is a draft until it is reviewed: a public build waits for that review."""
    return [f"North Star free simulation {s.get('id')} is still a draft (status {s.get('status')!r}): it needs its "
            "review before a public build (content/northstar-public.json)"
            for s in pub.get("free", []) if s.get("status") != "released"]


def _reading_order(s: Dict[str, Any]) -> List[str]:
    """The decisions in the order a reader meets them, for the text version."""
    order: List[str] = []
    todo, seen = [s["start"]], set()
    while todo:
        nid = todo.pop(0)
        if nid in seen or nid not in s["nodes"]:
            continue
        seen.add(nid)
        node = s["nodes"][nid]
        if node.get("end"):
            continue
        order.append(nid)
        todo += [c["next"] for c in node["choices"]]
    return order


def _call_list(lines: List[Dict[str, str]]) -> str:
    return ('<ol class="ns-call">' + "".join(
        f'<li><span class="ns-call-who">{esc(l["who"])}</span> <span class="ns-call-says">{esc(l["says"])}</span></li>'
        for l in lines) + "</ol>")


def text_version(s: Dict[str, Any]) -> str:
    """The whole simulation as text: the accessible alternative, and what a browser without JavaScript shows."""
    parts = []
    for i, nid in enumerate(_reading_order(s), 1):
        n = s["nodes"][nid]
        choices = "".join(
            f'<li><b>{esc(c["text"])}</b> <span class="ns-q ns-q--{QUALITY_LABELS[c["quality"]][0]}">'
            f'{QUALITY_LABELS[c["quality"]][1]}.</span> {esc(c["feedback"])}</li>' for c in n["choices"])
        call = (f'<div class="ns-log-wrap"><h4>What you hear</h4>{_call_list(n["call"])}</div>' if n.get("call") else "")
        parts.append(f'<li class="ns-text-part"><h3>Part {i}: {esc(n["label"])}</h3>'
                     f'<p class="ns-situation">{esc(n["situation"])}</p>{call}'
                     f'<p class="ns-text-q"><b>{esc(n["question"])}</b></p><ul class="ns-text-choices">{choices}</ul></li>')
    end = next(n for n in s["nodes"].values() if n.get("end"))
    take = "".join(f"<li>{esc(d)}</li>" for d in end["debrief"])
    return ('<details class="ns-text" id="text-version"><summary>Read the whole simulation as text</summary>'
            '<p class="ns-lede">Every part, every choice and every explanation, in reading order. In the interactive '
            'version, your choices decide which parts you see.</p>'
            f'<ol class="ns-text-parts">{"".join(parts)}</ol><h3>What to take away</h3><ul class="ticks">{take}</ul>'
            '</details>')


def b_ns_try(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """A free simulation (static/js/northstar-try.js): decisions, feedback, a retry, a summary, larger text and higher
    contrast. Nothing is saved or sent. Without JavaScript, the text version carries all of it."""
    from .academy_pages import PROGRAMME_URL  # late: academy_pages imports the page modules
    pub = ctx.s.ns_public
    s = next(x for x in pub["free"] if x["id"] == b.get("scenario"))
    tier = s["programme"]
    short = ctx.s.academy["programmes"][tier]["programme"]["short"]
    # Where to get help, from the free check's numbers (checked at their source, content/check.json): the emergency
    # number and the national fraud line only, so the page names no city.
    hp = ctx.s.check.get("help") or {}
    help_items = []
    if hp.get("danger"):
        help_items.append({"label": hp["danger"]["label"], "number": hp["danger"]["number"],
                           "tel": hp["danger"]["number"]})
    for c in hp.get("contacts", []):
        if "Anti-Fraud" in c.get("label", ""):
            help_items.append({"label": c["label"], "number": c["number"], "tel": c.get("tel") or c["number"]})
    numbers = {h["number"] for h in help_items}
    allow = [a["text"] for a in ctx.s.check.get("publication_allow") or [] if a.get("text") in numbers]
    if allow:
        ctx.lint_allow.setdefault(page["url"], []).extend(allow)
    payload = {
        "scenario": s,
        "intro_title": "Before you begin",
        "intro": ("Read what happens, choose what you would do, and see why right away. You can try any decision "
                  "again, and start over at the end."),
        "programme_label": f"Written for {short}",
        "meta": f"About {s['minutes']} minutes · fictional · nothing is saved",
        "call_heading": "What you hear",
        "help_title": "If this happens for real",
        "help": help_items,
        "help_note": "Or contact your local police.",
        "after": [{"label": "Take the five-question check", "href": "/check/"},
                  {"label": f"Explore the {short} programme", "href": PROGRAMME_URL.format(tier), "kind": "ghost"}],
    }
    sample = ""
    if s.get("status") == "sample":
        sample = (f'<p class="ns-sample">{icon("info", 16)}<span><b>Draft scenario.</b> Written for this demonstration '
                  'and waiting for review before any public release.</span></p>')
    opts = ('<div class="ns-display" role="group" aria-label="Display options" data-js-only>'
            '<button type="button" class="btn btn-line btn-sm" aria-pressed="false" data-ns-opt="large">Larger text</button>'
            '<button type="button" class="btn btn-line btn-sm" aria-pressed="false" data-ns-opt="contrast">Higher contrast'
            '</button></div>')
    fallback = ('<h2 id="ns-try-title" tabindex="-1">The interactive simulation</h2>'
                '<p class="ns-lede">It needs JavaScript, which is switched off or blocked in this browser. The text '
                'version below has every part, every choice and every explanation.</p>')
    return (f'<section class="section section--tight ns-section" id="{esc(b.get("id", "simulation"))}" '
            'aria-labelledby="ns-try-title"><div class="wrap"><div class="ns ns-try" data-ns-try>'
            '<div class="ns-bar"><p class="ns-brand"><span class="ns-brand-name">North Star</span> '
            f'<span class="ns-brand-sub">Free simulation · {esc(short)}</span></p>{opts}</div>{sample}'
            f'<div class="ns-body" data-ns-try-root>{fallback}</div>'
            '<p class="vh" aria-live="polite" data-ns-live></p>'
            f'{text_version(s)}'
            '<p class="ns-notice">Educational prototype · Fictional throughout · Nothing you choose is saved '
            'or sent</p></div>'
            f'<script type="application/json" id="ns-try-data">{data_for_page(payload)}</script></div></section>')


def _status(ctx: Ctx, tier: str) -> Dict[str, str]:
    """Where a programme's scenarios stand, from the free simulations and the catalogue's release months."""
    from . import catalogue
    free = [s for s in ctx.s.ns_public.get("free", []) if s.get("programme") == tier]
    month = catalogue.programme_release(ctx.s.catalogue, tier)
    is_open = catalogue.programme_open(ctx.s.catalogue, tier)
    when = catalogue.month_label(month) if month else "a later month"
    return {"free_title": free[0]["title"] if free else "", "open": "yes" if is_open else "",
            "when": when}


def b_ns_programmes(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """North Star across the six programmes: each programme's scenarios, and where they stand."""
    from .pages import wrap_block  # late: pages imports this module
    from .academy_pages import PROGRAMME_URL
    from .layout import text_link
    pub = ctx.s.ns_public
    cards = []
    for p in pub["programmes"]:
        tier = p["id"]
        meta = ctx.s.academy["programmes"][tier]["programme"]
        st = _status(ctx, tier)
        if st["free_title"]:
            chips_html = chip("Available now" if st["open"] else f'Coming {st["when"]}', "live" if st["open"] else "plan")
            status = (f'The first scenario is open to everyone: <a href="{TRY_URL}">{esc(st["free_title"])}</a> '
                      'The others are in development.')
            link = text_link(TRY_URL, "Try the free simulation")
        else:
            chips_html = chip(f'Coming {st["when"]}', "plan")
            status = "In development. Scenarios join the programme once each has been reviewed."
            link = text_link(PROGRAMME_URL.format(tier), f'About {meta["short"]}')
        items = "".join(f"<li>{esc(x)}</li>" for x in p["scenarios"])
        cards.append(f'<li class="ns-prog card reveal"><div class="chips">{chips_html}</div>'
                     f'<h3>{esc(meta["short"])} <span class="ns-prog-ages">{esc(meta["audience"])}</span></h3>'
                     f'<ul class="ticks ns-prog-list">{items}</ul><p class="ns-prog-status">{status}</p>'
                     f'<p class="ns-prog-link">{link}</p></li>')
    future = pub.get("future") or []
    note = ""
    if future:
        listed = ", ".join(future[:-1]) + (" and other " + future[-1] if len(future) > 1 else future[0])
        note = (f'<p class="ns-progs-note">Built to grow: the same simulator can take in {esc(listed)} as they reach '
                "people’s lives.</p>")
    return wrap_block(ctx, b, f'<ul class="ns-progs">{"".join(cards)}</ul>{note}')


def programme_section(ctx: Ctx, tier: str) -> Dict[str, Any]:
    """The programme page's North Star section: its scenarios and where they stand (empty when none are listed)."""
    pub = getattr(ctx.s, "ns_public", None) or {}
    p = next((x for x in pub.get("programmes", []) if x.get("id") == tier), None)
    if not p:
        return {}
    meta = ctx.s.academy["programmes"][tier]["programme"]
    st = _status(ctx, tier)
    if st["free_title"]:
        status = (f'The first is open to everyone now, with no account: [{st["free_title"]}]({TRY_URL}), a free '
                  "simulation. The others are in development and join the programme as each is reviewed and released.")
        actions = [{"label": "Try a Free Simulation", "href": TRY_URL},
                   {"label": "About North Star", "href": "/academy/north-star/", "kind": "ghost"}]
    else:
        status = (f'These scenarios are in development. They join the programme once each has been reviewed; the '
                  f'programme opens in {st["when"]}.')
        actions = [{"label": "About North Star", "href": "/academy/north-star/"}]
    return {"type": "split", "id": "north-star", "eyebrow": "Practise in North Star",
            "title": "Realistic, fictional scenarios",
            "text": (f'North Star, the AUTONUITY Simulator, is shared by all six programmes. For {meta["short"]}, its '
                     f'scenarios use language, accessibility and difficulty suited to {meta["audience"].lower()}, '
                     "with feedback on every decision and the chance to try again.\n\n" + status),
            "actions": actions,
            "aside": {"type": "ticks", "title": "What learners will practise", "items": p["scenarios"]}}
