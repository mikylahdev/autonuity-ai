"""The platform pages of Prompt 03 (Fri Dec 18, 2026): Mentor's preview and the proposed plans.

Mentor isn't connected to any AI service. Its page keeps the visitor's question in the browser (sessionStorage, this
tab only), looks for related pages in the site's own search index (static/js/mentor.js) and offers the waitlist: it
never shows an AI answer. The plans come from content/plans.json: proposed prices in words, never on sale. A production
build stops while any plan is shown without the founder's display approval (checks.check_platform_only).
"""
from __future__ import annotations

from typing import Any, Dict

from .icons import icon
from .layout import Ctx, chip
from .util import esc

MESSAGES = ("empty", "cleared", "looking", "offline", "found", "none", "heading", "disclaimer")


def b_mentor(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """The question box of Mentor's preview: the question stays in this tab; related pages come from the site search."""
    from .pages import wrap_block
    data = " ".join(f'data-{k}="{esc(b["messages"][k])}"' for k in MESSAGES)
    # Mentor's allowance (Subscriptions & usage, Dec 18, 2026): words for static/js/mentor-allowance.js, which shows the
    # live panel only when the server says Mentor is available. Until then the page stays the preview below.
    allow = b.get("allowance") or {}
    data += "".join(f' data-a-{esc(k.replace("_", "-"))}="{esc(v)}"' for k, v in allow.items())
    live = ('<section class="mentor-live" data-mentor-live hidden aria-labelledby="mentor-live-h">'
            f'<h3 id="mentor-live-h">{esc(allow.get("live_title", "Ask Mentor"))}</h3>'
            '<div data-mentor-live-body></div></section>') if allow else ""
    inner = (f'<div class="mentor" data-mentor {data}>{live}'
             f'<noscript><p class="mentor-nojs">{ctx.mdi(b["nojs"])}</p></noscript>'
             '<form class="mentor-form" data-mentor-form data-js-only>'
             f'<label class="mentor-label" for="mentor-q">{esc(b["label"])}</label>'
             '<textarea class="mentor-input" id="mentor-q" rows="3" maxlength="500" autocomplete="off" '
             'aria-describedby="mentor-note" data-mentor-input></textarea>'
             f'<p class="mentor-note" id="mentor-note">{esc(b["note"])}</p>'
             '<div class="mentor-row">'
             f'<button class="btn btn-primary" type="submit">{icon("search", 16)}{esc(b["submit"])}</button>'
             f'<button class="btn btn-ghost" type="button" data-mentor-clear>{esc(b["clear"])}</button></div>'
             '<p class="mentor-status" role="status" aria-live="polite" data-mentor-status></p></form>'
             '<div class="mentor-results" data-mentor-results hidden></div></div>')
    return wrap_block(ctx, b, inner, wrap="wrap wrap--read")


def plan_price(p: Dict[str, Any], currency: str) -> str:
    from .workshop_pages import money
    if p.get("price_minor") == 0:
        return "No charge"
    if p.get("price_minor") is None:
        return p.get("price_text", "Priced for each organization")
    per = {"month": " a month", "year": " a year"}.get(p.get("period") or "", "")
    return money(p["price_minor"], currency) + per


def b_plans(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """The proposed plans (content/plans.json), each labelled Proposed: no button buys anything."""
    from .pages import wrap_block
    data = ctx.s.plans
    cards = []
    for p in data["plans"]:
        if p.get("show") is False:
            continue
        today = "".join(f"<li>{ctx.mdi(x)}</li>" for x in p.get("today", []))
        cards.append(
            f'<li class="fee-card pkg plan-card" id="plan-{esc(p["id"])}"><h3 class="pkg-name">{esc(p["name"])}</h3>'
            f'<p class="plan-price">{esc(plan_price(p, data["currency"]))}</p>'
            f'<p class="fee-card-who">{esc(p["for"])}</p>'
            + (f'<p class="plan-today-k">{esc(b.get("today_label", "Free today"))}</p><ul class="plan-list">{today}</ul>' if today else "")
            + (f'<p class="plan-more"><a class="text-link" href="{esc(p["href"])}">{esc(p["link"])}</a></p>'
               if p.get("href") else "")
            + f'<p class="pkg-status">{chip(data.get("label", "Proposed"), "plan")}</p></li>')
    cols = " pkg-cards--2" if len(cards) in (2, 4) else ""
    notes = "".join(f'<p class="fee-note">{ctx.mdi(n)}</p>' for n in b.get("notes", []))
    return wrap_block(ctx, b, f'<ul class="fee-cards pkg-cards{cols} reveal">{"".join(cards)}</ul>{notes}')


def b_sitemap(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """Every page, in the menu's groups (content/site.json, "menu"): the menu's own list, without JavaScript too."""
    from .pages import wrap_block
    menu = ctx.s.site["menu"]
    groups = list(menu["groups"]) + [{"title": "Legal and more",
                                      "items": [{"label": "Home", "href": "/"}] + list(menu["legal"])}]
    cols = []
    for gi, g in enumerate(groups):
        hid = f"map-g{gi + 1}"
        links = "".join(f'<li><a href="{esc(it["href"])}">{esc(it["label"])}</a>'
                        + (f'<span>{esc(it["desc"])}</span>' if it.get("desc") else "") + "</li>" for it in g["items"])
        cols.append(f'<section class="map-group" aria-labelledby="{hid}"><h2 id="{hid}">{esc(g["title"])}</h2>'
                    f'<ul>{links}</ul></section>')
    return wrap_block(ctx, b, f'<div class="map-groups">{"".join(cols)}</div>')


def b_account_plan(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """The learner's plan and Mentor usage (static/js/mentor-allowance.js fills it from the server; nothing is decided here)."""
    from .pages import wrap_block
    data = "".join(f' data-a-{esc(k.replace("_", "-"))}="{esc(v)}"' for k, v in b["messages"].items())
    inner = (f'<div class="plan-panel" data-plan-page{data}>'
             f'<p class="plan-status" role="status" aria-live="polite" data-plan-status>{esc(b["messages"]["closed"])}</p>'
             '<dl class="plan-facts" data-plan-facts hidden></dl><div class="plan-actions" data-plan-actions></div></div>')
    return wrap_block(ctx, b, inner, wrap="wrap wrap--read")


def b_show_me_how(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """Mentor: Show Me How (docs/36): the learning workspace. static/js/mentor-tutorial.js builds it from the server's
    answers and these words; nothing is decided in the page. Without JavaScript, the free learning is offered instead."""
    import json
    from .pages import wrap_block
    words = json.dumps(b["words"], ensure_ascii=False).replace("<", "\\u003c")
    inner = ('<div class="smh" data-smh>'
             f'<noscript><p class="smh-nojs">{ctx.mdi(b["nojs"])}</p></noscript>'
             f'<p class="smh-status" role="status" aria-live="polite" data-smh-status>{esc(b["words"]["closed"])}</p>'
             '<div class="smh-app" data-smh-app hidden></div>'
             f'<script type="application/json" id="smh-words">{words}</script></div>')
    return wrap_block(ctx, b, inner, head=True)


BLOCKS = {"mentor": b_mentor, "plans": b_plans, "sitemap": b_sitemap, "account_plan": b_account_plan,
          "show_me_how": b_show_me_how}
