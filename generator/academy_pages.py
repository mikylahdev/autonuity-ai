"""AUTONUITY Academy pages: the programme cards, the six programme pages, a readable version of every lesson, the
public curriculum files the learning engine loads, and the mount points for the four Academy apps (start, learn,
institutions portal and verification). Content and its checks are in academy.py."""
from __future__ import annotations

import json
from typing import Any, Dict, List

from . import academy as A
from . import catalogue
from . import pricing
from .forms import sender_line
from .icons import icon
from .layout import Ctx, chip, notice, ticks
from .util import esc

PROGRAMME_URL = "/academy/programmes/{}/"
READ_URL = "/academy/programmes/{}/read/"
ENROL_URL = "/academy/enrolment/?programme={}#enrol"


def pay_to_begin(ctx: Ctx) -> bool:
    """With fees on, a learner pays (or holds a subsidized, sponsored or institution's place) before a programme begins:
    the founder, Mon Dec 14, 2026, "they need to pay to begin any program". The lessons then reach a learner only from
    the server, with a place, and no page reads them out for free. With fees off, every lesson stays readable."""
    return pricing.commerce_on(ctx.s.pricing)


def lesson_url(ctx: Ctx, tier: str, uid: str) -> str:
    """Where a lesson is linked from (One Moment, the workshop cards, the module lists): with fees off, its place in the
    programme's reading page; with fees on, its line in the curriculum on the programme's own page."""
    return f"{(PROGRAMME_URL if pay_to_begin(ctx) else READ_URL).format(tier)}#{uid}"


def fee_text(ctx: Ctx) -> str:
    """35 Canadian dollars, once: the standard fee, from content/pricing.json."""
    p = ctx.s.pricing
    return pricing.money(pricing.by_id(p, "standard")["amount"], p)
CREDENTIAL_LABEL = {"achievement": "Certificate of Achievement", "completion": "Certificate of Completion"}
ART = {"kids": ["nova-happy", "kid-a"], "junior": ["nova", "kid-c"], "youth": ["nova", "kid-b"],
       "foundations": ["laptop", "nova"], "professional": ["building", "nova"], "senior": ["elder", "phone"]}


# Each programme's opening (Round 2 revised review, Dec 15, 2026; PDF page 3, docs/27): the same layout for all six,
# with the founder's suggested short line and a picture made from the Academy's own illustrations and live text. The
# pictures show a question, never an answer, and use no wording from a graded item (checked by keyword, docs/27).
SCENE_LINES = {"kids": "Meet Nova.", "junior": "What will it predict?", "youth": "Would you share it?",
               "foundations": "What counts as evidence?", "professional": "Who approves the next step?",
               "senior": "Who would you call back?"}


def _use(name: str, cls: str) -> str:
    return (f'<svg class="{cls}" viewBox="0 0 64 64" aria-hidden="true" focusable="false">'
            f'<use href="/static/img/academy/art.svg#{esc(name)}"></use></svg>')


def programme_art(tier: str) -> str:
    """The picture in a programme's opening: decoration (its words are an example), hidden from assistive technology."""
    rings = '<span class="scene-ring scene-ring--outer"></span><span class="scene-ring scene-ring--inner"></span>'
    if tier == "kids":
        return rings + _use("nova-happy", "pa-nova")
    if tier == "junior":
        clues = "".join(f"<li>{_use(n, 'pa-i')}</li>" for n in ("apple", "ball", "moon"))
        return (f'{rings}<div class="pa-card"><p class="pa-k">Picture clues</p><ul class="pa-clues">{clues}'
                '<li class="pa-unseen"><span>?</span></li></ul><p class="pa-q">A new picture: what will it predict?</p></div>')
    if tier == "youth":
        return (f'{rings}<div class="pa-card"><p class="pa-k">Two messages, one event</p>'
                '<div class="pa-msg"><p>The school concert moves to Friday at 7 pm.</p>'
                '<span class="pa-src pa-src--named">Source: the school’s website</span></div>'
                '<div class="pa-msg"><p>CONCERT CANCELLED!! Send this to everyone now</p>'
                '<span class="pa-src">Forwarded many times · no source</span></div></div>')
    if tier == "foundations":
        return (f'{rings}<div class="pa-card"><p class="pa-k">Two outcomes</p>'
                '<div class="pa-row"><span>The agent reports</span><b>40 forms filed</b></div>'
                '<div class="pa-row"><span>The system shows</span><b>31 forms filed</b></div>'
                '<p class="pa-policy">Policy excerpt: “A task is complete when a person can check the result.”</p></div>')
    if tier == "professional":
        return (f'{rings}<div class="pa-card"><p class="pa-k">Handover</p><dl class="pa-dl">'
                '<div><dt>Decision</dt><dd>Send the agent’s draft letters to customers</dd></div>'
                '<div><dt>Owner</dt><dd>Customer service lead</dd></div>'
                '<div><dt>Status</dt><dd>Waiting for the owner’s approval</dd></div></dl></div>')
    if tier == "senior":
        return (f'{rings}<div class="pa-card pa-phone"><span class="pa-badge">Practice call</span>{_use("phone", "pa-i pa-i--big")}'
                '<p class="pa-call">Missed call, 10:42</p><p class="pa-q">Read aloud · Larger text</p></div>')
    return rings


def credential_text(pkg: Dict[str, Any], config: Dict[str, Any]) -> str:
    routes = config["credentials"][pkg["programme"]["id"]]["routes"]
    labels = []
    for r in routes:
        label = CREDENTIAL_LABEL[r["type"]]
        if label not in labels:
            labels.append(label)
    return " or ".join(labels)


def draft_notice(ctx: Ctx) -> str:
    return notice("Draft curriculum.", esc(ctx.s.academy["config"]["draft_note"]), "info")


# A programme guide shown in full on its page (patch 28; see programme_pages).
RESILIENCE_GUIDE = "digital-resilience-and-disruption-preparedness"


def coming_programme(ctx: Ctx, tier: str) -> Dict[str, str]:
    """A programme the founder's roadmap releases in a later month ("Q1 remains exclusively Senior 65+", Dec 16, 2026):
    when it opens and where to ask to be notified. Empty once it is open."""
    cat = ctx.s.catalogue
    if catalogue.programme_open(cat, tier):
        return {}
    month = catalogue.programme_release(cat, tier)
    found = catalogue.item_of(cat, programme=tier)
    return {"when": catalogue.month_label(month) if month else "a later month",
            "notify": catalogue.notify_href(found[1]["id"]) if found else "/academy/#notify"}


def programme_card(ctx: Ctx, pkg: Dict[str, Any]) -> str:
    p = pkg["programme"]
    config = ctx.s.academy["config"]
    lessons = sum(len(m["lessons"]) for m in pkg["modules"])
    art = A.art_svg(ART.get(p["id"], []), "ac-card-art")
    # Pay to begin (Dec 14, 2026): with fees on, the card says what a place costs, and its button enrols.
    fees = pay_to_begin(ctx)
    fee = f'<li>{icon("ticket", 15)}<span>{esc(fee_text(ctx))}, one-time</span></li>' if fees else ""
    # The playbook's sample activity for the programme (p. 62; docs/28, 28.6).
    try_it = ctx.s.panels["sample_activity"].get(p["id"])
    sample = (f'<p class="ac-card-try"><span class="ac-card-try-k">Sample activity</span> {esc(try_it)}</p>'
              if try_it else "")
    go = (f'<a class="btn btn-primary btn-sm" href="{esc(ENROL_URL.format(p["id"]))}">Enrol in {esc(p["short"])}'
          f'{icon("arrow", 14)}</a>' if fees else
          f'<a class="btn btn-primary btn-sm" href="/academy/start/?programme={esc(p["id"])}">Start {esc(p["short"])}'
          f'{icon("arrow", 14)}</a>')
    soon = coming_programme(ctx, p["id"])
    # Available or coming (the founder's brief, Thu Dec 17, 2026: "Clearly distinguish available programmes from
    # upcoming programmes"), in the words of the scope-and-sequence map below.
    badge = (f'<p class="pkg-status">{chip("Coming " + soon["when"], "plan")}</p>' if soon else
             f'<p class="pkg-status">{chip("Available now", "live")}</p>')
    if soon:
        go = (f'<a class="btn btn-primary btn-sm" href="{esc(soon["notify"])}">Notify me{icon("arrow", 14)}'
              f'<span class="vh">: {esc(p["title"])} opens in {esc(soon["when"])}</span></a>')
    return (
        f'<article class="card reveal ac-card ac-theme-{esc(p["id"])}">{art}'
        f'<p class="ac-card-audience">{esc(p["audience"])}</p>{badge}'
        f'<h3><a href="{PROGRAMME_URL.format(esc(p["id"]))}">{esc(p["title"])}</a></h3>'
        f'<p>{esc(p["summary"])}</p>{sample}'
        f'<ul class="ac-card-facts"><li>{icon("clock", 15)}<span>{esc(p["duration"])}</span></li>'
        f'<li>{icon("book", 15)}<span>6 modules · {lessons} lessons</span></li>'
        f'<li>{icon("check", 15)}<span>{esc(credential_text(pkg, config))}</span></li>{fee}</ul>'
        f'<p class="ac-card-actions">{go}'
        f'<a class="text-link" href="{PROGRAMME_URL.format(esc(p["id"]))}">About the programme<span class="vh">: {esc(p["title"])}</span></a></p></article>')


def b_academy_programmes(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    from .pages import wrap_block  # pages imports this module, so import late
    data = ctx.s.academy
    cards = "".join(programme_card(ctx, data["programmes"][t]) for t in data["config"]["order"] if t in data["programmes"])
    return wrap_block(ctx, b, f'<div class="grid grid-3 ac-cards">{cards}</div>'
                              + (f'<div class="ac-note">{draft_notice(ctx)}</div>' if b.get("draft_notice", True) else ""))


def b_academy_map(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """The scope and sequence (Dec 13, 2026): every module of the draft programmes in one table, programmes in order of
    age down the side and modules across, each cell with its code, its title and its design-target time. Titles come
    from the curriculum files themselves, so the map can never disagree with the lessons. On narrow screens the table
    scrolls sideways inside its own labelled region, keeping the programme names in view."""
    from .pages import wrap_block
    data = ctx.s.academy
    order = [t for t in data["config"]["order"] if t in data["programmes"]]
    count = max(len(data["programmes"][t]["modules"]) for t in order)
    cid = f'{b.get("id", "curriculum")}-map'
    head = "".join(f'<th scope="col"><span class="vh">Module </span>{n:02d}</th>' for n in range(1, count + 1))
    rows = []
    for tier in order:
        pkg = data["programmes"][tier]
        p = pkg["programme"]
        cells = "".join(
            f'<td><span class="cmap-code">{esc(p["short"])}\u00a0· {int(m["number"]):02d}</span> '
            f'<span class="cmap-title">{esc(m["title"])}</span> <span class="cmap-min">{esc(m["minutes"])} min</span></td>'
            for m in pkg["modules"]) + "<td></td>" * (count - len(pkg["modules"]))
        # When each programme opens, where the page asks for it (Launch Playbook, p. 21, Dec 16, 2026: "Show all
        # six programmes from day one. Only Senior opens in Q1. Give future offers a date" and a Notify me button).
        when = ""
        if b.get("release"):
            soon = coming_programme(ctx, tier)
            when = (f'<span class="cmap-when">Coming {esc(soon["when"])}</span>'
                    f'<a class="cmap-notify" href="{esc(soon["notify"])}">Notify me'
                    f'<span class="vh"> when {esc(p["title"])} opens</span></a>' if soon else
                    '<span class="cmap-when cmap-when--open">Available now</span>')
        rows.append(f'<tr class="ac-theme-{esc(p["id"])}"><th scope="row"><a class="cmap-prog" '
                    f'href="{PROGRAMME_URL.format(esc(p["id"]))}">{esc(p["title"])}</a> '
                    f'<span class="cmap-age">{esc(p["audience"])}</span>{when}</th>{cells}</tr>')
    caption = b.get("caption") or "The draft AUTONUITY Academy curriculum, every programme and module"
    table = (f'<div class="cmap reveal"><div class="cmap-scroll" role="region" aria-labelledby="{cid}" tabindex="0">'
             f'<table class="cmap-table"><caption id="{cid}" class="vh">{esc(caption)}</caption>'
             f'<thead><tr><th scope="col" class="cmap-corner"><span>Programme</span>'
             f'<span class="cmap-corner-m" aria-hidden="true">Module</span></th>{head}</tr></thead>'
             f'<tbody>{"".join(rows)}</tbody></table></div>'
             '<p class="cmap-hint" aria-hidden="true">Scroll sideways for every module</p></div>')
    note = (f'<p class="cmap-note"><span class="cmap-note-k">Draft</span> {esc(data["config"]["draft_note"])}</p>'
            if b.get("draft_note", True) else "")
    return wrap_block(ctx, b, table + note)


APP_FALLBACK = {
    "find": "Find my programme suggests where to begin with a short check that runs in your browser and needs "
            "JavaScript. Every programme is listed below, with its ages: anyone may choose any programme.",
    "start": "Starting a programme needs JavaScript. You can still read every lesson: choose a programme below.",
    "learn": "The lessons and activities need JavaScript. You can still read every lesson in full on each programme's "
             "page.",
    "portal": "The institutions portal needs JavaScript. To ask about a workspace for your institution, use our "
              "contact page.",
    "verify": "Checking a credential needs JavaScript. You can also ask us to check one through our contact page.",
    "privacy": "These requests need JavaScript. You can also write to us, and we'll do the same by email.",
    "enrol": "Enrolling needs JavaScript, because payment happens on Stripe's or PayPal's own page. You can still read "
             "every lesson: choose a programme below.",
    "complete": "Checking a payment needs JavaScript. Your receipt is also sent by email, and you can ask us about any "
                "payment through our contact page.",
    "institution-request": "This form needs JavaScript. You can also ask about institutional enrolment through our "
                           "contact page.",
    "sponsor": "This form needs JavaScript. You can also offer to sponsor learners through our contact page.",
}
# With fees on, nothing here offers the lessons for free: these point to the programme pages instead (pay to begin).
APP_FALLBACK_FEES = {
    "start": "Enrolling needs JavaScript, because payment happens on Stripe's or PayPal's own page. Each programme's "
             "page shows what it covers:",
    "learn": "The lessons and activities need JavaScript. Each programme's page shows what it covers:",
    "enrol": "Enrolling needs JavaScript, because payment happens on Stripe's or PayPal's own page. Each programme's "
             "page shows what it covers:",
}


def first_lesson(pkg: Dict[str, Any]) -> Dict[str, Any]:
    """The programme's first lesson: its title and estimated minutes, both public on the programme page."""
    lesson = pkg["modules"][0]["lessons"][0]
    return {"title": lesson["title"], "minutes": lesson.get("minutes")}


def placement_starts(data: Dict[str, Any], tier: str) -> Dict[str, Any]:
    """Each start "Find my programme" can suggest in this programme (content/academy/placement.json): the activity's
    title, module and minutes, all public on the programme page, and the sentence that says what it practises."""
    pl = data.get("placement") or {}
    pkg = data["programmes"][tier]
    units: Dict[str, Any] = {}
    for m in pkg["modules"]:
        for u in m["lessons"]:
            units[u["id"]] = (u, m, "lesson")
        if m.get("practice"):
            units[m["practice"]["id"]] = (m["practice"], m, "practice")
    out: Dict[str, Any] = {}
    for kind, s in ((pl.get("programmes") or {}).get(tier) or {}).items():
        if s.get("unit") in units:
            u, m, k = units[s["unit"]]
            out[kind] = {"unit": u["id"], "title": u["title"], "minutes": u.get("minutes"), "module": m.get("number"),
                         "kind": k, "name": (pl.get("names") or {}).get(kind, ""), "practise": s.get("practise", "")}
    return out


def certificate_work(pkg: Dict[str, Any]) -> Dict[str, Any]:
    """What every learner still completes for the certificate, whatever the first activity."""
    return {"lessons": sum(len(m["lessons"]) for m in pkg["modules"]),
            "practice": sum(1 for m in pkg["modules"] if m.get("practice"))}


def b_academy_app(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """A mount point for one of the Academy apps (static/js/academy-*.js). Without JavaScript it explains why and
    links to what still works."""
    app = b["app"]
    data = ctx.s.academy
    fees = pay_to_begin(ctx)
    where = PROGRAMME_URL if fees else READ_URL
    links = "".join(f'<li><a href="{where.format(esc(t))}">{esc(data["programmes"][t]["programme"]["title"])}</a> '
                    f'<span class="muted">({esc(data["programmes"][t]["programme"]["audience"])})</span></li>'
                    for t in data["config"]["order"] if t in data["programmes"])
    fallback = APP_FALLBACK_FEES.get(app, APP_FALLBACK[app]) if fees else APP_FALLBACK[app]
    extra = (f'<ul>{links}</ul>' if app in ("start", "learn", "enrol", "find")
             else '<p><a href="mailto:privacy@autonuity.ai">privacy@autonuity.ai</a></p>' if app == "privacy"
             else '<p><a href="/contact/">Contact us</a></p>')
    index = json.dumps({t: {"title": data["programmes"][t]["programme"]["title"],
                            "short": data["programmes"][t]["programme"]["short"],
                            "audience": data["programmes"][t]["programme"]["audience"],
                            "minor": bool(data["programmes"][t]["programme"].get("minor")),
                            "duration": data["programmes"][t]["programme"]["duration"],
                            "summary": data["programmes"][t]["programme"]["summary"],
                            "version": data["programmes"][t]["programme"]["version"],
                            "credential": credential_text(data["programmes"][t], data["config"]),
                            "art": ART.get(t, []),
                            # Where "Find my programme" suggests beginning: the first lesson, and whether it opens
                            # with a primer (static/js/academy-placement.js).
                            "first": first_lesson(data["programmes"][t]),
                            "primer": "a quick primer" in json.dumps(data["programmes"][t]["modules"][0]["lessons"][0],
                                                                     ensure_ascii=False).lower(),
                            # The first activity the check suggests, per skill (Round 2 revised review, Dec 15, 2026).
                            "starts": placement_starts(data, t),
                            "needs": certificate_work(data["programmes"][t]),
                            # A later release on the founder's roadmap: the apps offer Notify me, never a place.
                            "opens": coming_programme(ctx, t).get("when"),
                            "notify": coming_programme(ctx, t).get("notify")}
                        for t in data["config"]["order"] if t in data["programmes"]},
                       ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    # The certificate form (static/js/academy-learn.js) asks for consent to updates. Like every consent request it
    # must name the sender, with a mailing address and a contact (CASL), so these pages carry the same line as the
    # site's own forms, from content/site.json. The launch check makes sure it is here (generator/checks.py).
    sender = (f'<template id="ac-sender">{sender_line(ctx)}</template>'
              if app in ("start", "learn", "enrol", "institution-request", "sponsor") else "")
    # The prices the payment apps show come from the same pricing file as the server's (content/pricing.json). On the
    # start and learning pages they also tell the apps that a programme begins with enrolment (pay to begin).
    if app in ("enrol", "complete", "institution-request", "sponsor") or (app in ("start", "learn", "find") and fees):
        sender += f'<script type="application/json" id="ac-pricing">{pricing.page_json(ctx.s.pricing)}</script>'
    return (f'<section class="section section--tight ac-section" id="{esc(b.get("id", "app"))}" aria-label="{esc(b.get("label", "AUTONUITY Academy"))}">'
            f'<div class="wrap"><div class="ac-app" data-academy-app="{esc(app)}">'
            f'<div class="ac-fallback"><p>{esc(fallback)}</p>{extra}</div></div>'
            f'<p class="vh" aria-live="polite" data-ac-live></p>'
            f'<script type="application/json" id="ac-index">{index}</script>{sender}</div></section>')


NUMBER_WORDS = {4: "four", 5: "five", 6: "six", 7: "seven", 8: "eight"}


def b_academy_glance(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """The programme's panel (2027 prompt, section B; docs/28, 28.6): age guidance, a sample activity, format, time,
    focus, method, eligibility, accessibility, completion, price and its status, and the version. The sample activity
    and the accessibility line come from content/programme-panels.json; every other row from the programme's record,
    content/pricing.json and the credential rules, so the panel cannot disagree with them."""
    from .pages import wrap_block
    data = ctx.s.academy
    tier = b["programme"]
    pkg = data["programmes"][tier]
    p = pkg["programme"]
    panels = ctx.s.panels
    fees = pay_to_begin(ctx)
    pr = ctx.s.pricing
    count = NUMBER_WORDS.get(len(pkg["modules"]), str(len(pkg["modules"])))
    rows = [("Age guidance", p["audience"] + ". Age ranges guide the design: anyone may choose any programme.")]
    if panels["sample_activity"].get(tier):
        rows.append(("Sample activity", panels["sample_activity"][tier]))
    rows += [("Format", f'Online, in {count} modules. {p["session"]}.'),
             ("Time", f'{p["duration"]}. {p["timing"]["note"]}'.strip()),
             ("Focus", p["focus"]), ("How you learn", p["method"])]
    sub = pricing.by_id(pr, "subsidized")
    if p.get("minor"):
        elig = "A parent, guardian or school enrols each learner under 18" + (": children never pay." if fees else ".")
    else:
        elig = "Anyone may enrol."
    if fees:
        who = sub["who"][:1].lower() + sub["who"][1:]
        elig += f" Subsidized places are for {who}, and sponsored places are funded by a sponsor."
    rows += [("Eligibility", elig), ("Accessibility", panels["accessibility"]),
             ("Completion", " ".join(A.credential_sentences(data["config"], tier))
              + (" The certificate is included at no additional cost." if fees else ""))]
    if fees:
        rows.append(("Price", f'{fee_text(ctx)}{pricing.usd_note(pricing.by_id(ctx.s.pricing, "standard"))}. One-time programme enrolment with lifetime access. No recurring payment required. A subsidized place is '
                              f'{pricing.money(sub["amount"], pr)}, and a sponsored place costs the learner nothing.'))
        if pr.get("commerce") == "test":
            rows.append(("Price status", "Test mode in this preview: enrolment works with test payments only, and no "
                                         "real payment is taken."))
    rows.append(("Version", f'{p["version"]} ({p["status"]})'))
    dl = "".join(f'<div><dt>{esc(k)}</dt><dd>{esc(v)}</dd></div>' for k, v in rows)
    return wrap_block(ctx, b, f'<dl class="ac-glance reveal">{dl}</dl>{draft_notice(ctx)}')


def _five(n: float) -> int:
    """Minutes to the nearest five, at least five."""
    return max(5, int(5 * round(n / 5)))


def b_academy_classroom(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """Classroom use (review of Dec 14, 2026): how a facilitator opens lessons with a group's places, what one place
    includes, a sample timetable computed from the lesson plans, and how to prepare. Only what the Academy already
    does; the times are the lesson plans' estimates, marked as such."""
    from .pages import wrap_block
    data = ctx.s.academy
    fees = pricing.commerce_on(ctx.s.pricing)
    join_days = data["config"]["limits"].get("join_code_days", 14)
    steps = [
        "An administrator creates a group for one programme, records the learners\u2019 ages and chooses its facilitators.",
        f"The group\u2019s places become learner codes, one for each learner, or a join code that stays open for up to {join_days} days.",
        "Each learner signs in with their code under \u201CUse a school code\u201D: no account, name or email address.",
        "The portal shows each learner\u2019s progress and results, never their individual answers. Where a programme has a "
        "facilitator\u2019s check, the facilitator completes it there.",
        "For learners under 18, the facilitator prints each certificate, personalized on the facilitator\u2019s own device: "
        "no name is sent to us.",
    ]
    includes = [
        "Every lesson and practice task in one programme, for one learner",
        "The final task, and the final assessment where the programme has one, with retakes included",
        "The facilitator\u2019s check, where the programme has one",
        "The certificate" + (", at no additional cost" if fees else ""),
    ]
    rows = []
    note = ""
    for t in data["config"]["order"]:
        if t not in data["programmes"]:
            continue
        pkg = data["programmes"][t]
        p = pkg["programme"]
        mins = [m.get("minutes") or 0 for m in pkg["modules"]]
        lo, hi = _five(min(mins)), _five(max(mins))
        span = f"about {lo} minutes" if lo == hi else f"about {lo} to {hi} minutes"
        plus = data["config"].get("timing", {}).get("plus", {}).get(t)
        final = p["timing"].get("final")
        # The final task's minutes are part of the estimate; what follows "plus" (an exam, an adult's check) is not timed.
        then = (f", then the final task (about {_five(final)} minutes)" if final else "") + (f" and {plus}" if plus else "")
        count = {4: "Four", 5: "Five", 6: "Six", 7: "Seven", 8: "Eight"}.get(len(mins), str(len(mins)))
        rows.append((p["title"], p["audience"], p["duration"].split(",")[0],
                     f"{count} sessions of {span}, one module each{then}"))
        note = p["timing"].get("note") or note
    prep = [
        "Read the programme page: its six modules, what learners practise, and how the certificate is earned.",
        "Print the session guide for your group from the staff portal. It lists each module\u2019s lessons with their "
        "estimated times, and it holds no answers or assessment keys.",
        "Plan breaks for younger learners: each Kids module ends with a practice game, a good place to stop for the day.",
        "Decide how learners will hear the lessons: every lesson step has Read aloud, and headphones help in a shared room.",
    ]
    # Planning time the estimates leave out, from the curriculum files (Round 2 revised review, Dec 15, 2026; docs/27):
    # the final assessment's size, the adult's part and breaks. No minutes are invented for them.
    def _names(xs: List[str]) -> str:
        return xs[0] if len(xs) == 1 else ", ".join(xs[:-1]) + " and " + xs[-1]
    exams = [(data["programmes"][t]["programme"]["short"], len(next(iter(data["programmes"][t]["secure"]["forms"].values()))))
             for t in data["config"]["order"] if t in data["programmes"] and (data["programmes"][t].get("secure") or {}).get("forms")]
    adults = [(data["programmes"][t]["programme"]["short"], data["config"].get("timing", {}).get("plus", {}).get(t, ""))
              for t in data["config"]["order"] if t in data["programmes"] and not (data["programmes"][t].get("secure") or {}).get("forms")]
    if exams:
        sizes = sorted({n for _, n in exams})
        size = f"{sizes[0]} questions" if len(sizes) == 1 else f"{sizes[0]} to {sizes[-1]} questions"
        extra = f"Plan time beyond the estimates, which cover lessons, practice and the final task only: the final assessment in {_names([x for x, _ in exams])} ({size}; a retake is another sitting)"
        if adults:
            extra += "; the adult\u2019s part in " + _names([f"{x} ({y})" if y else x for x, y in adults])
        prep.append(extra + "; and breaks, which no estimate includes.")
    ul = lambda items: "<ul class=\"ac-list\">" + "".join(f"<li>{esc(x)}</li>" for x in items) + "</ul>"
    ol = "<ol class=\"ac-steps-list\">" + "".join(f"<li>{esc(x)}</li>" for x in steps) + "</ol>"
    # On a phone each programme becomes a stacked card with labelled lines (static/css/site.css, Round 2 revised review:
    # the table was 439 px wide inside 350). The explicit roles keep it a table for screen readers in either layout.
    table = ("<div class=\"table-wrap\"><table class=\"ac-timetable\" role=\"table\"><caption>A sample timetable</caption>"
             "<thead role=\"rowgroup\"><tr role=\"row\">"
             "<th scope=\"col\" role=\"columnheader\">Programme</th><th scope=\"col\" role=\"columnheader\">Ages</th>"
             "<th scope=\"col\" role=\"columnheader\">Estimated time</th><th scope=\"col\" role=\"columnheader\">A sample plan</th>"
             "</tr></thead><tbody role=\"rowgroup\">"
             + "".join(f"<tr role=\"row\"><th scope=\"row\" role=\"rowheader\">{esc(a)}</th><td role=\"cell\" data-label=\"Ages\">{esc(b_)}</td>"
                       f"<td role=\"cell\" data-label=\"Estimated time\">{esc(c)}</td><td role=\"cell\" data-label=\"A sample plan\">{esc(d)}</td></tr>"
                       for a, b_, c, d in rows)
             + "</tbody></table></div>"
             + (f"<p class=\"small muted\">{esc(note)}</p>" if note else ""))
    inner = (f'<div class="ac-classroom reveal">'
             f'<div><h3>How a facilitator opens lessons with a group</h3>{ol}</div>'
             f'<div><h3>What one learner place includes</h3>{ul(includes)}</div>'
             f'<div class="ac-classroom-wide">{table}</div>'
             f'<div><h3>Preparing to teach</h3>{ul(prep)}</div>'
             f'</div>')
    return wrap_block(ctx, b, inner)


def b_academy_credentials(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """Each programme's certificate and what it takes, written from the rules themselves (review of Dec 14, 2026), so
    the enrolment page, the order summary and the receipt never disagree."""
    from .pages import wrap_block
    data = ctx.s.academy
    config = data["config"]
    rows = []
    for tier in config["order"]:
        pkg = data["programmes"].get(tier)
        if not pkg:
            continue
        p = pkg["programme"]
        text = " ".join(A.credential_sentences(config, tier))
        rows.append(f'<tr><th scope="row">{esc(p["title"])}<br><span class="ac-hint">{esc(p["audience"])}</span></th>'
                    f'<td>{esc(text)}</td></tr>')
    caption = "The certificate each programme awards, and what it takes. Each is included in the programme fee."
    table = (f'<div class="table-wrap reveal"><table class="data-table"><caption>{caption}</caption><thead><tr>'
             '<th scope="col">Programme</th><th scope="col">Certificate and conditions</th></tr></thead>'
             f'<tbody>{"".join(rows)}</tbody></table></div>')
    return wrap_block(ctx, b, table)


def b_academy_modules(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    from .pages import wrap_block
    pkg = ctx.s.academy["programmes"][b["programme"]]
    tier = pkg["programme"]["id"]
    fees = pay_to_begin(ctx)
    out = []
    for m in pkg["modules"]:
        if fees:
            # Pay to begin: the curriculum as a syllabus, each line with its own anchor for One Moment and the workshop
            # card to point to. The lessons themselves open after enrolment.
            lessons = "".join(f'<li id="{esc(l["id"])}">{esc(l["title"])} <span class="muted">· {esc(l["minutes"])} min</span>'
                              '</li>' for l in m["lessons"])
            practice = (f'<li id="{esc(m["practice"]["id"])}">Practice: {esc(m["practice"]["title"])}</li>'
                        if m.get("practice") else "")
        else:
            # Each line has its own anchor here too, so a link to a lesson's place in its programme (the Insights
            # articles) works with fees on or off; with fees off, its title leads on to the reading page.
            lessons = "".join(f'<li id="{esc(l["id"])}"><a href="{READ_URL.format(esc(tier))}#{esc(l["id"])}">'
                              f'{esc(l["title"])}</a> <span class="muted">· {esc(l["minutes"])} min</span></li>'
                              for l in m["lessons"])
            practice = (f'<li id="{esc(m["practice"]["id"])}"><a href="{READ_URL.format(esc(tier))}#{esc(m["practice"]["id"])}">'
                        f'Practice: {esc(m["practice"]["title"])}</a></li>') if m.get("practice") else ""
        out.append(f'<li class="ac-mod reveal"><p class="ac-mod-n">Module {m["number"]}</p><h3>{esc(m["title"])}</h3>'
                   f'<p>{esc(m["objective"])}</p><ol class="ac-mod-lessons">{lessons}{practice}</ol></li>')
    final = pkg["final"] or {}
    final_html = ""
    if pkg["programme"]["id"] in A.ASSESSED and pkg["secure"]:
        task = pkg["secure"]["task"]
        final_html = (f'<div class="card ac-final reveal"><h3>Final task: {esc(task["title"])}</h3><p>{esc(task["summary"])}</p>'
                      + ('<p class="muted">Scored by our server, with retakes included. The final assessment is not '
                         'shown here so that it stays fair.</p></div>' if fees else
                         '<p class="muted">Scored by our server. Free retakes. The final assessment is not shown here so '
                         'that it stays fair.</p></div>'))
    elif final:
        read = ("" if fees else
                f'<p><a href="{READ_URL.format(esc(tier))}#{esc(final.get("id", ""))}">Read it</a></p>')
        final_html = (f'<div class="card ac-final reveal"><h3>Final task: {esc(final.get("title", ""))}</h3>'
                      f'<p>{esc(final.get("summary", ""))}</p>{read}</div>')
    return wrap_block(ctx, b, f'<ol class="ac-mods">{"".join(out)}</ol>{final_html}')


def b_academy_guides(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """Pay to begin (Dec 14, 2026): the programme's own guides, from its curriculum file, on its page: how the programme
    works, and the guide for the adults who teach or support it. They describe the programme without giving a lesson
    away, so anyone deciding whether to enrol, or to bring it to a group, can read them first. The programme's privacy
    note gives way to the Academy's privacy page, which also covers payments."""
    from .pages import wrap_block
    p = ctx.s.academy["programmes"][b["programme"]]["programme"]
    guides = [pg for pg in p.get("pages", []) if pg["id"] == "how-the-programme-works" or pg["id"].startswith("for-")]
    cards = "".join(f'<section class="card ac-guide reveal" id="{esc(pg["id"])}" aria-labelledby="{esc(pg["id"])}-h">'
                    f'<h3 id="{esc(pg["id"])}-h">{esc(pg["title"])}</h3><div class="prose ac-guide-text">{pg["html"]}</div>'
                    '</section>' for pg in guides)
    return wrap_block(ctx, b, f'<div class="ac-guides">{cards}</div>')


def b_academy_read(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """Every lesson, practice task and (for Kids and Junior) the final task, readable without JavaScript."""
    from .pages import wrap_block
    pkg = ctx.s.academy["programmes"][b["programme"]]
    toc, body = [], []
    for m in pkg["modules"]:
        units = m["lessons"] + ([m["practice"]] if m.get("practice") else [])
        toc.append(f'<li><a href="#{esc(m["id"])}">Module {m["number"]}: {esc(m["title"])}</a></li>')
        body.append(f'<section class="ac-read-mod" id="{esc(m["id"])}" aria-labelledby="{esc(m["id"])}-h">'
                    f'<h2 id="{esc(m["id"])}-h">Module {m["number"]}: {esc(m["title"])}</h2>'
                    f'<p class="lede">{esc(m["objective"])}</p>' + "".join(A.static_unit(u) for u in units) + "</section>")
    if pkg["final"]:
        toc.append(f'<li><a href="#{esc(pkg["final"]["id"])}">Final task</a></li>')
        body.append(f'<section class="ac-read-mod" aria-label="Final task">{A.static_unit(pkg["final"], 2)}</section>')
    pages = "".join(f'<section class="ac-read-mod" id="{esc(pg["id"])}" aria-labelledby="{esc(pg["id"])}-h">'
                    f'<h2 id="{esc(pg["id"])}-h">{esc(pg["title"])}</h2>{pg["html"]}</section>'
                    for pg in pkg["programme"].get("pages", []))
    nav = f'<nav class="ac-read-toc card" aria-label="In this programme"><ol>{"".join(toc)}</ol></nav>'
    return wrap_block(ctx, b, f'{draft_notice(ctx)}{nav}<div class="prose ac-read">{"".join(body)}{pages}</div>')


def programme_pages(ctx: Ctx) -> None:
    from .pages import structured_page
    data = ctx.s.academy
    config = data["config"]
    # No programme page shows a workshop card: workshops were retired on Fri Dec 18, 2026 (Prompt 03). The cards
    # (generator/workshops.py, content/workshops.json) stay as a record.
    for tier in config["order"]:
        pkg = data["programmes"].get(tier)
        if not pkg:
            continue
        p = pkg["programme"]
        rule = config["credentials"][tier]
        cred = credential_text(pkg, config)
        # Pay to begin (the founder, Mon Dec 14, 2026: "they need to pay to begin any program"). With fees on, the page
        # says what a place costs and its first button enrols, on the enrolment page, where the payment is taken; the
        # lessons open after enrolment, and there is no reading page. The header carries no "Free" label: the founder
        # found it unnecessary (Dec 12, 2026). With fees off, the page is as it was.
        fees = pay_to_begin(ctx)
        soon = coming_programme(ctx, tier)
        chips = [{"text": "Draft", "kind": "draft"}, {"text": p["audience"]}] + (
            [{"text": f'Coming {soon["when"]}', "kind": "plan"}] if soon else [])
        base = {"section": "academy", "search": {"k": "AUTONUITY Academy", "w": 3}}
        guide_id = next((pg["id"] for pg in p.get("pages", []) if pg["id"].startswith("for-")), "programme")
        page = {
            **base, "url": PROGRAMME_URL.format(tier), "title": p["title"], "search_title": p["title"],
            "description": (f'{p["summary"]} '
                            + (f"From AUTONUITY Academy, for a one-time fee of {fee_text(ctx)}." if fees
                               else "Free, from AUTONUITY Academy.")
                            + f' {p["audience"]}, {p["duration"][:1].lower()}{p["duration"][1:]}.'),
            "crumbs": [["Academy", "/academy/"], [p["title"], None]],
            # A major introduction (Round 2 revised review, Dec 15, 2026; docs/27): ages as guidance, the founder's
            # short line, the free check first for a new learner (it leads on to enrolment, where the fee is paid),
            # "Continue learning" for a returning one, and the fee, certificate, time and adult's part beside them.
            # The full description follows the first view.
            "hero": {"kind": "scene", "scene": "lake", "eyebrow": f'{p["audience"]} · Draft' + (f' · Coming {soon["when"]}' if soon else ""), "title": p["title"],
                     "accent": SCENE_LINES.get(tier, ""), "lede": p["method"].rstrip(".") + ".",
                     "art_html": programme_art(tier), "art_cls": f"programme scene-art--{tier}",
                     "actions": ([{"label": "Notify me", "href": soon["notify"]},
                                  {"label": "See the 2027 roadmap", "href": "/academy/#roadmap"}] if soon else
                                 [{"label": "Take the free check", "href": f"/academy/find/?programme={tier}"},
                                  {"label": "Continue learning", "href": "/academy/learn/"}] if fees else
                                 [{"label": f'Start {p["short"]}', "href": f"/academy/start/?programme={tier}"},
                                  {"label": "Read the full programme", "href": READ_URL.format(tier)}]),
                     "facts": ([f"**{fee_text(ctx)} once per learner** · {CREDENTIAL_LABEL.get(p['credential'], 'Certificate')} "
                                "included" if p.get("credential") in CREDENTIAL_LABEL else
                                f"**{fee_text(ctx)} once per learner** · Certificate included",
                                "Subsidized and sponsored places are available." if fees else ""]
                               if fees else [f"{CREDENTIAL_LABEL.get(p.get('credential'), 'Certificate')}, free"])
                              + [p["session"].rstrip(".") + "." + (" Read-aloud and larger text work in every lesson."
                                                                  if tier == "senior" else "")],
                     "band": {"label": "At a glance",
                              "items": [{"label": f'{len(pkg["modules"])} modules'}, {"label": p["duration"]},
                                        {"label": "Times leave out breaks"},
                                        {"label": "See the full programme", "href": "#modules"}]},
                     "intro": p["summary"]},
            "sections": [
                {"type": "academy-glance", "id": "glance", "programme": tier, "eyebrow": "The details",
                 "title": "How this programme works"},
                {"type": "split", "id": "objectives", "band": True, "eyebrow": "What you will learn",
                 "title": "By the end of the programme",
                 "text": next((pg["md"] for pg in p.get("pages", []) if pg["title"] == "Overview"), p["summary"]),
                 "aside": {"type": "ticks", "title": "You will be able to", "items": p["objectives"]}},
                {"type": "academy-modules", "id": "modules", "programme": tier, "eyebrow": "The curriculum",
                 "title": "Six modules, two lessons each, and a practice task in every module",
                 **({"intro": "Every lesson, practice task and final task opens when you enrol."} if fees else {})},
                {"type": "split", "id": "certificate", "band": True, "eyebrow": "Your certificate" if fees else "Your free certificate",
                 "title": cred,
                 "text": (f'{" ".join(A.credential_sentences(config, tier))}\n\nYour certificate reflects the programme you '
                          "actually enrolled in, never just your age. Anyone can check it with its credential ID or QR "
                          "code on our verification page, and nobody's results are ever public.\n\n"
                          f'{config["certificate"]["disclaimer"]}'),
                 "actions": [{"label": "How verification works", "href": "/academy/verify/", "kind": "ghost"}],
                 "aside": {"type": "ticks", "title": "What it takes",
                           "items": _requirements_text(rule, pkg, config)}},
                {"type": "split", "id": "facilitators", "eyebrow": "For educators and institutions",
                 "title": "Teach it with a group",
                 "text": ("Schools, colleges, employers, libraries and care homes can assign this programme to a "
                          "group, follow progress, verify completion and download certificates"
                          + (". Each learner uses one place, paid at the institutional rates or sponsored. " if fees
                             else ", free. ")
                          + "Learners under 18 never need an email address.\n\n"
                          + ("The facilitator guide is on this page, for anyone to read before deciding." if fees else
                             "The full programme, including the facilitator guide, is readable without an account.")),
                 "actions": [{"label": "Read the facilitator guide",
                              "href": (f"#{guide_id}" if fees else READ_URL.format(tier) + "#" + guide_id)},
                             {"label": "The institutions portal", "href": "/academy/institutions/portal/", "kind": "ghost"}]},
            ],
        }
        # North Star's scenarios for this programme, after its objectives (the founder's brief, Dec 16, 2026:
        # "Retain access through relevant programme pages").
        from . import northstar  # late, like the other page modules
        ns_section = northstar.programme_section(ctx, tier)
        if ns_section:
            at = next(i for i, sec in enumerate(page["sections"]) if sec.get("id") == "objectives") + 1
            page["sections"].insert(at, ns_section)
        # Digital resilience and disruption preparedness (the founder's brief, Thu Dec 17, 2026: "Integrate this
        # educational topic into the existing Senior programme"): a guide in the programme's own file, shown in full
        # before the modules. It follows the Canadian Centre for Cyber Security's Digital disruption checklist (read on
        # Dec 17, 2026), which it names and links. It is a guide, not a lesson: the modules and their count are unchanged.
        guide = next((pg for pg in p.get("pages", []) if pg["id"] == RESILIENCE_GUIDE), None)
        if guide:
            at = next(i for i, sec in enumerate(page["sections"]) if sec.get("id") == "modules")
            page["sections"].insert(at, {"type": "markdown", "id": guide["id"], "band": True,
                                         "eyebrow": "Also in this programme", "title": guide["title"], "md": guide["md"]})
        if fees:
            page["sections"] += [
                {"type": "academy-guides", "id": "guides", "programme": tier, "band": True, "eyebrow": "Before you begin",
                 "title": "How it works, and how to help"},
                {"type": "cta", "id": "enrol", "band": False, "title": f'Begin {p["title"]}',
                 "text": (f"A one-time fee of {fee_text(ctx)}, or a subsidized or sponsored place. Your place opens every "
                          "lesson, saves your progress and leads to the certificate."),
                 "actions": ([{"label": "Notify me", "href": soon["notify"]}] if soon else
                             [{"label": f"Enrol for {fee_text(ctx)}", "href": ENROL_URL.format(tier)}])},
            ]
        structured_page(ctx, f"academy-{tier}", page)
        if fees:
            continue  # pay to begin: no page reads the lessons out for free
        read = {
            **base, "url": READ_URL.format(tier), "title": f'{p["title"]}: the full programme',
            "search_title": f'{p["title"]}: every lesson',
            "description": f'Every lesson and practice task in {p["title"]}, readable without an account or JavaScript, '
                           'with the facilitator guide.',
            "crumbs": [["Academy", "/academy/"], [p["title"], PROGRAMME_URL.format(tier)], ["Full programme", None]],
            "hero": {"eyebrow": f'AUTONUITY Academy · {p["audience"]}', "title": f'{p["title"]}: the full programme',
                     "lede": "Every lesson and practice task, to read, print or prepare from. To do the activities, "
                             "save progress and earn the certificate, start the programme.",
                     "chips": chips,
                     "actions": [{"label": f'Start {p["short"]}', "href": f"/academy/start/?programme={tier}"}]},
            "sections": [{"type": "academy-read", "id": "programme", "programme": tier, "sr_title": "The full programme"}],
        }
        structured_page(ctx, f"academy-{tier}-read", read)


def _requirements_text(rule: Dict[str, Any], pkg: Dict[str, Any], config: Dict[str, Any]) -> List[str]:
    th = config["thresholds"]
    items: List[str] = []
    for r in rule["routes"]:
        label = CREDENTIAL_LABEL[r["type"]]
        need = []
        for q in r["requires"]:
            if q == "modules":
                need.append("every lesson and practice task")
            elif q == "final":
                need.append("the final task")
            elif q == "task":
                need.append(f'the graded final task ({th["task_pass_percent"]}% and every critical decision safe)')
            elif q == "task-attempted":
                need.append("the final task, with support")
            elif q == "assessment":
                need.append(f'the final assessment ({th["pass_percent"]}% and every critical question correct)')
            elif q == "attestation":
                who = {"picture-prompts": "a parent, guardian or educator confirms with picture prompts",
                       "rubric": "a facilitator confirms with a short rubric",
                       "support": "a facilitator or support person confirms the supported route"}[r["attestation"]]
                need.append(who)
        items.append(f'**{label}:** ' + "; ".join(need) + ".")
    return items


def academy_data(ctx: Ctx) -> None:
    """The public curriculum files the learning engine loads. They never contain an assessment key. With fees on (pay
    to begin, Dec 14, 2026), each is the programme's outline: its lessons come from the server, to a learner with a
    place (worker/academy/lessons.json, written by outputs.write_all)."""
    data = ctx.s.academy
    for tier, pkg in data["programmes"].items():
        public = A.learner_package(data["config"], pkg)
        if pay_to_begin(ctx):
            public = A.outline_package(public)
        ctx.files[f"academy/data/{tier}.json"] = json.dumps(public, ensure_ascii=False, separators=(",", ":"))


def academy_pages(ctx: Ctx) -> None:
    academy_data(ctx)
    programme_pages(ctx)
