"""Retired addresses (docs/28): a page that no longer exists answers with a short, helpful page and the right status.

The Global Summit was retired on Dec 15, 2026. No page replaces it honestly, so every /summit address answers
410 Gone with the page built here: what changed, and where to go instead. The pages are rendered with the site's own
layout, kept out of dist/ (so no sitemap, search index or feed lists them) and written to worker/retired.json, from
which the Worker (worker/index.js) and the local prototype (serve.py) answer.
"""
from __future__ import annotations

from typing import Any, Dict

from .layout import Ctx, actions, document, page_hero
from .util import strip_tags

FORMAT = "autonuity-retired/1"


def build(ctx: Ctx) -> Dict[str, Any]:
    data = ctx.s.json("retired.json")
    pages: Dict[str, Any] = {}
    for key, p in data["pages"].items():
        text = "".join(f"<p>{ctx.mdi(t)}</p>" for t in p["text"])
        # The site's own quiet opening (the small star), then the explanation and the ways forward.
        body = (page_hero(ctx, title=p["title"], lede=p["lede"], eyebrow_text=p.get("eyebrow"))
                + f'<section class="section"><div class="wrap wrap--narrow prose">{text}{actions(p["links"])}</div></section>')
        html = document(ctx, url=f"/_retired/{key}/", title=p["title"], description=p["description"], body=body, noindex=True)
        pages[key] = {"html": html}
        # Read by the publication checks like any page, though it is never published as a file.
        ctx.texts[f"retired page: {key}"] = p["description"] + "\n" + strip_tags(body)
    routes = []
    for r in data["routes"]:
        if r["page"] not in pages or r.get("status") not in (404, 410) or not r["prefix"].startswith("/") or r["prefix"].endswith("/"):
            raise ValueError(f"content/retired.json: bad route {r!r}")
        routes.append({"prefix": r["prefix"], "page": r["page"], "status": r["status"]})
    return {"format": FORMAT, "routes": routes, "pages": pages}


def match(retired: Dict[str, Any], path: str) -> Any:
    """The retired route for a path, if any: the prefix itself, or anything below it (/summit, /summit/, /summit/x)."""
    for r in retired.get("routes", []):
        if path == r["prefix"] or path.startswith(r["prefix"] + "/"):
            return r
    return None
