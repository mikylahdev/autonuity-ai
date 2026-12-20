"""The free AI scam readiness check at /check/ (2027 implementation; docs/28, 28.4).

The words are the founder's, from the 2027 playbook: the five situations and the answer key (p. 56), the introduction
and the results (p. 57) and the phone card (p. 32). They live in content/check.json, and tools/test_check.py pins them.

- b_check, the page's block. Without JavaScript, all five situations sit on one page as native radio groups. Each has a
  disclosure with the safest step, shown once a choice is made, and the list ends with a self-count and a reset
  button. In print, the safest steps move to a page of their own. With JavaScript, static/js/check.js shows one
  situation per screen, built from the same data.
- Nothing is saved or sent. The form is never submitted: its method is "dialog" and its default button is disabled,
  so pressing Enter on a choice does nothing. No storage, no cookies, no requests.
- Help is always on the page: the phone card's steps and numbers, beside the check (below it on a phone).
- card_page (development builds only) draws the phone card at 5 × 7 inches. tools/snapshot.swift saves it as
  static/downloads/autonuity-phone-card.pdf and records the card's fingerprint beside it, and card_problems reports
  a card file that no longer matches content/check.json.
- The family offer shows only while content/catalogue.json enables it: status not disabled and the founder's display
  approval given. A QR code waits for the founder's domain verification (playbook p. 57): none is drawn here.
"""
from __future__ import annotations

import hashlib
import json
import re
from typing import Any, Dict, List, Optional, Set

from . import catalogue
from .icons import icon
from .layout import Ctx, section
from .util import CONTENT, STATIC, esc

PATH = CONTENT / "check.json"
FORMAT = "autonuity-check/1"
LETTERS = "ABC"
URL = "/check/"
CARD_PDF = STATIC / "downloads" / "autonuity-phone-card.pdf"
CARD_LOCK = STATIC / "downloads" / "autonuity-phone-card.lock.json"
CARD_PAGE = "_card/phone-card.html"
# Raise this when card_page's drawing changes, so the card file is made again (card_problems asks for it). The
# card's words and its stylesheet (static/css/card.css) are part of the fingerprint already.
CARD_LAYOUT = "1"
CARD_SIZE = (360, 504)  # 5 × 7 inches in points: the card page is drawn at this size in CSS pixels
CARD_TOOL = "swift tools/snapshot.swift card"

# The check never promises safety or rates a person: no guarantees, no immunity, no inferred vulnerability, no risk
# rating (the founder's prompt of Dec 15, 2026: "Never infer vulnerability or give guarantees").
NEVER = re.compile(r"\b(guarantee\w*|immun\w*|vulnerab\w*|risk (?:score|level|rating)|you are safe|scam[- ]proof|"
                   r"fraud[- ]proof|protects? you from)\b", re.I)
CURRENCY_WORDS = {"CAD": "Canadian dollars", "USD": "US dollars"}

UI_KEYS = ("list_title", "progress", "check", "next", "finish", "back", "reveal", "result_title", "count_title",
           "review_title", "your_answer", "back_to_result", "help_link")
TEXT_KEYS = ("title", "intro", "how", "start", "private", "choose_prompt", "safest_label", "your_choice_right",
             "your_choice_other", "need_choice")


class CheckError(ValueError):
    pass


def load(cat: Dict[str, Any], used: Optional[Set[str]] = None) -> Dict[str, Any]:
    if used is not None:
        used.add(str(PATH.relative_to(CONTENT.parent)))
    data = json.loads(PATH.read_text(encoding="utf-8"))
    problems = validate(data, cat)
    if problems:
        raise CheckError("content/check.json:\n  " + "\n  ".join(problems))
    return data


# ------------------------------------------------------------------------------------------------ checks
def _text(d: Dict[str, Any], key: str, where: str, out: List[str]) -> None:
    if not isinstance(d.get(key), str) or not d[key].strip():
        out.append(f"{where}{key}: a non-empty text is required")


def _strings(value: Any, where: str = ""):
    if isinstance(value, str):
        yield where, value
    elif isinstance(value, dict):
        for k, v in value.items():
            if k != "_about":
                yield from _strings(v, f"{where}.{k}" if where else k)
    elif isinstance(value, list):
        for i, v in enumerate(value):
            yield from _strings(v, f"{where}[{i}]")


def validate(data: Dict[str, Any], cat: Dict[str, Any]) -> List[str]:
    out: List[str] = []
    if data.get("format") != FORMAT:
        out.append(f"format must be {FORMAT}")
    for key in TEXT_KEYS:
        _text(data, key, "", out)
    for token in ("{letter}", "{text}"):
        if token not in str(data.get("your_choice_other", "")):
            out.append(f"your_choice_other must contain {token}")
    ui = data.get("ui") or {}
    for key in UI_KEYS:
        _text(ui, key, "ui.", out)
    for token in ("{i}", "{n}"):
        if token not in str(ui.get("progress", "")):
            out.append(f"ui.progress must contain {token}")

    questions = data.get("questions")
    if not isinstance(questions, list) or len(questions) != 5:
        out.append("questions: exactly five situations are required (playbook p. 56)")
        questions = questions if isinstance(questions, list) else []
    for n, q in enumerate(questions, 1):
        where = f"questions[{n}]."
        _text(q, "text", where, out)
        _text(q, "why", where, out)
        opts = q.get("options")
        if (not isinstance(opts, list) or len(opts) != len(LETTERS)
                or not all(isinstance(o, str) and o.strip() for o in opts)):
            out.append(f"{where}options: exactly {len(LETTERS)} non-empty choices are required")
        elif len(set(opts)) != len(opts):
            out.append(f"{where}options: two choices are the same")
        if q.get("safest") not in tuple(LETTERS):
            out.append(f"{where}safest: one of {', '.join(LETTERS)} is required")

    res = data.get("results") or {}
    for key in ("score", "practice_only", "card", "review", "retry", "no_script"):
        _text(res, key, "results.", out)
    if "{n}" not in str(res.get("score", "")):
        out.append("results.score must contain {n}")
    covered: List[int] = []
    for b in res.get("bands") or []:
        if not (isinstance(b.get("min"), int) and isinstance(b.get("max"), int) and b["min"] <= b["max"]):
            out.append("results.bands: each band needs whole-number min and max, min first")
            continue
        _text(b, "text", "results.bands[].", out)
        covered += list(range(b["min"], b["max"] + 1))
    if sorted(covered) != list(range(len(questions) + 1)):
        out.append(f"results.bands must cover every score from 0 to {len(questions)} exactly once")

    hp = data.get("help") or {}
    for key in ("title", "elsewhere", "checked"):
        _text(hp, key, "help.", out)
    danger = hp.get("danger") or {}
    _text(danger, "label", "help.danger.", out)
    _text(danger, "number", "help.danger.", out)
    if not hp.get("contacts"):
        out.append("help.contacts: at least one number is required")
    for c in hp.get("contacts") or []:
        for key in ("label", "number"):
            _text(c, key, "help.contacts[].", out)
        if not re.fullmatch(r"\+\d{10,15}", str(c.get("tel", ""))):
            out.append(f"help.contacts[{c.get('label')}].tel must be a full international number, such as +18884958501")
        if not str(c.get("source", "")).startswith("https://"):
            out.append(f"help.contacts[{c.get('label')}].source: the page the number was checked on is required")

    card = data.get("card") or {}
    for key in ("label", "format", "title", "signs_label", "signs", "paid"):
        _text(card, key, "card.", out)
    if card.get("file") != "/static/downloads/" + CARD_PDF.name:
        out.append(f"card.file must be /static/downloads/{CARD_PDF.name}")
    if not (isinstance(card.get("steps"), list) and len(card["steps"]) == 3):
        out.append("card.steps: the card's three steps are required (playbook p. 32)")
    if not card.get("numbers") or not all(n.get("label") and n.get("number") for n in card["numbers"]):
        out.append("card.numbers: each number needs a label and the number")

    pr = data.get("print") or {}
    for key in ("label", "intro", "answers_title"):
        _text(pr, key, "print.", out)

    fam = data.get("family_offer") or {}
    for key in ("title", "text", "terms", "link", "href"):
        _text(fam, key, "family_offer.", out)
    if catalogue.resolve(cat, str(fam.get("offer", ""))) is None:
        out.append(f"family_offer.offer: {fam.get('offer')!r} is not in content/catalogue.json")

    # Exceptions to the publication checks, for /check/ only: exact strings, each with its reason, and each must be
    # in the check's own words, so an exception can never let anything else through.
    shown = "\n".join(text for where, text in _strings(data) if not where.startswith("publication_allow"))
    for a in data.get("publication_allow") or []:
        if not (isinstance(a.get("text"), str) and a["text"].strip() and isinstance(a.get("why"), str) and a["why"].strip()):
            out.append("publication_allow: each exception needs its exact text and why it is allowed")
        elif a["text"] not in shown:
            out.append(f"publication_allow: {a['text']!r} is not in the check's words; remove the exception")
    for where, text in _strings(data):
        hit = NEVER.search(text)
        if hit:
            out.append(f"{where}: {hit.group(0)!r} promises safety or rates a person; the check never does")
    return out


# ------------------------------------------------------------------------------------------------ helpers
def money_words(minor: int, currency: str) -> str:
    whole, cents = divmod(int(minor), 100)
    amount = f"{whole:,}" if not cents else f"{whole:,}.{cents:02d}"
    return f"{amount} {CURRENCY_WORDS[currency]}"


def band_label(b: Dict[str, Any]) -> str:
    return f"{b['min']} or {b['max']}" if b["max"] - b["min"] == 1 else (
        str(b["min"]) if b["min"] == b["max"] else f"{b['min']} to {b['max']}")


def family(cat: Dict[str, Any], data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """The family offer, only while the catalogue enables it (status not disabled, display approved)."""
    fam = data["family_offer"]
    o = catalogue.resolve(cat, fam["offer"])
    if (o is None or o.get("status") == "disabled" or not o.get("approvals", {}).get("display")
            or not catalogue.is_open(cat, o)):
        return None
    price = o.get("price") or {}
    if not isinstance(price.get("amount_minor"), int) or o.get("currency") not in CURRENCY_WORDS:
        return None
    return {"id": o["id"], "version": o["version"], "title": fam["title"], "text": fam["text"],
            "price": money_words(price["amount_minor"], o["currency"]) + ", once", "terms": fam["terms"],
            "link": fam["link"], "href": fam["href"]}


def fingerprint(data: Dict[str, Any]) -> str:
    """Names what the phone card shows and how it is drawn: the card file must carry the same."""
    css = STATIC / "css" / "card.css"
    style = hashlib.sha256(css.read_bytes()).hexdigest() if css.exists() else ""
    src = json.dumps({"layout": CARD_LAYOUT, "size": CARD_SIZE, "card": data["card"], "style": style}, sort_keys=True,
                     ensure_ascii=False)
    return hashlib.sha256(src.encode("utf-8")).hexdigest()[:16]


def card_problems(data: Dict[str, Any]) -> List[str]:
    """The phone card file is missing, out of date or changed by hand. A development build warns; a production build
    stops (generator/checks.py)."""
    rel = f"static/downloads/{CARD_PDF.name}"
    if not CARD_PDF.exists():
        return [f"{rel} is missing: with the site running, make it with {CARD_TOOL}"]
    try:
        lock = json.loads(CARD_LOCK.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return [f"static/downloads/{CARD_LOCK.name} is missing or unreadable: make the card again with {CARD_TOOL}"]
    out = []
    if lock.get("card") != fingerprint(data):
        out.append(f"{rel} no longer matches the card in content/check.json: make it again with {CARD_TOOL}")
    if lock.get("sha256") != hashlib.sha256(CARD_PDF.read_bytes()).hexdigest():
        out.append(f"{rel} was changed after it was made: make it again with {CARD_TOOL}")
    return out


def client_data(ctx: Ctx) -> Dict[str, Any]:
    """What static/js/check.js needs. The answer key is no secret: the feedback shows it after each choice."""
    data = ctx.s.check
    return {
        "ui": data["ui"], "how": data["how"], "start": data["start"], "private": data["private"],
        "choose_prompt": data["choose_prompt"], "safest_label": data["safest_label"],
        "your_choice_right": data["your_choice_right"], "your_choice_other": data["your_choice_other"],
        "need_choice": data["need_choice"],
        "questions": [{"text": q["text"], "options": q["options"], "safest": q["safest"], "why": q["why"]}
                      for q in data["questions"]],
        "results": {**data["results"], "bands": [{**b, "label": band_label(b)} for b in data["results"]["bands"]]},
        "card": {"file": data["card"]["file"], "label": data["card"]["label"], "format": data["card"]["format"]},
        "print": {"label": data["print"]["label"]},
        "family": family(ctx.s.catalogue, data),
    }


# ------------------------------------------------------------------------------------------------ the page
def help_box(ctx: Ctx) -> str:
    data = ctx.s.check
    hp, card = data["help"], data["card"]
    contacts = "".join(
        f'<li><span class="chk-num-l">{esc(c["label"])}</span> '
        f'<a class="chk-num" href="tel:{esc(c["tel"])}">{esc(c["number"])}</a>'
        + (f' <span class="chk-num-note">{esc(c["note"])}</span>' if c.get("note") else "") + "</li>"
        for c in hp["contacts"])
    steps = "".join(f"<li>{esc(s)}</li>" for s in card["steps"])
    # 911 is not a link: three digits are quick to dial, and a tap on a link must never start an emergency call.
    return (f'<aside class="chk-help" id="check-help" aria-labelledby="chk-help-t">'
            f'<h2 class="chk-help-t" id="chk-help-t">{esc(hp["title"])}</h2>'
            f'<p class="chk-danger"><span>{esc(hp["danger"]["label"])}<span class="vh">:</span></span> '
            f'<strong class="chk-num">{esc(hp["danger"]["number"])}</strong></p>'
            f'<h3 class="chk-card-t">{esc(card["title"])}</h3>'
            f'<p class="chk-signs"><strong>{esc(card["signs_label"])}<span class="vh">:</span></strong> '
            f'{esc(card["signs"])}</p>'
            f'<ol class="chk-steps">{steps}</ol>'
            f'<p class="chk-paid">{esc(card["paid"])}</p>'
            f'<ul class="chk-numbers">{contacts}</ul>'
            f'<p class="chk-small">{esc(hp["elsewhere"])}</p>'
            f'<p class="chk-card-dl"><a class="btn btn-ghost" href="{esc(card["file"])}">{icon("download", 16)}'
            f'<span>{esc(card["label"])}</span></a> <span class="chk-small">{esc(card["format"])}</span></p>'
            f'<p class="chk-small chk-checked">{esc(hp["checked"])}</p>'
            "</aside>")


def family_box(fam: Optional[Dict[str, Any]]) -> str:
    if not fam:
        return ""
    return (f'<div class="chk-family" data-offer="{esc(fam["id"])}" data-offer-version="{esc(fam["version"])}">'
            f'<h3>{esc(fam["title"])}</h3><p>{esc(fam["text"])}</p>'
            f'<p class="chk-price">{esc(fam["price"])}</p><p class="chk-small">{esc(fam["terms"])}</p>'
            f'<p><a class="btn btn-ghost" href="{esc(fam["href"])}">{esc(fam["link"])}</a></p></div>')


def b_check(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    data = ctx.s.check
    ui, res, card = data["ui"], data["results"], data["card"]
    qs = data["questions"]
    fam = family(ctx.s.catalogue, data)
    if fam:
        ctx.shown_offers.setdefault(fam["id"], set()).add(page["url"])
    ctx.lint_allow.setdefault(page["url"], []).extend(a["text"] for a in data.get("publication_allow") or [])
    items, key = [], []
    for i, q in enumerate(qs, 1):
        opts = "".join(
            f'<label class="chk-opt"><input class="chk-in" type="radio" name="q{i}" value="{L}" autocomplete="off">'
            f'<span class="chk-letter">{L}<span class="vh">.</span></span> <span class="chk-opt-t">{esc(t)}</span></label>'
            for L, t in zip(LETTERS, q["options"]))
        best = f'{q["safest"]}. {q["options"][LETTERS.index(q["safest"])]}'
        progress = ui["progress"].format(i=i, n=len(qs))
        items.append(
            f'<li class="chk-q" id="chk-q{i}"><fieldset class="chk-fs">'
            f'<legend class="chk-legend"><h3 class="chk-h chk-h--q"><span class="chk-stepno">{esc(progress)}</span> '
            f'<span class="chk-text">{esc(q["text"])}</span></h3></legend>'
            f'<p class="chk-prompt">{esc(data["choose_prompt"])}</p><div class="chk-opts">{opts}</div></fieldset>'
            f'<details class="chk-why"><summary>{esc(ui["reveal"])}</summary>'
            f'<p><span class="chk-why-l">{esc(data["safest_label"])}<span class="vh">:</span></span> '
            f'<strong>{esc(best)}</strong></p><p>{esc(q["why"])}</p></details></li>')
        key.append(f'<li><p><span class="chk-why-l">{esc(progress)}</span> <strong>{esc(best)}</strong></p>'
                   f'<p>{esc(q["why"])}</p></li>')
    bands = "".join(f'<div><dt>{esc(band_label(x))}</dt><dd>{esc(x["text"])}</dd></div>'
                    for x in sorted(res["bands"], key=lambda x: -x["max"]))
    count = (f'<h3>{esc(ui["count_title"])}</h3><p>{esc(res["no_script"])}</p><dl class="chk-bands">{bands}</dl>'
             f'<p class="chk-note">{esc(res["practice_only"])}</p>')
    # The form only holds the radio groups and lets "Try again" reset them. It is never submitted: method "dialog"
    # outside a dialog does nothing, and its disabled default button stops Enter on a choice from submitting it.
    form = (f'<form class="chk-all" id="chk-all" method="dialog" autocomplete="off" aria-labelledby="chk-all-t">'
            f'<button class="chk-guard" type="submit" disabled hidden>{esc(ui["check"])}</button>'
            f'<h2 class="chk-all-t" id="chk-all-t">{esc(ui["list_title"])}</h2>'
            f'<p class="chk-how">{esc(data["how"])}</p><p class="chk-print-only" hidden>{esc(data["print"]["intro"])}</p>'
            f'<p class="chk-private">{icon("lock", 16)}<span>{esc(data["private"])}</span></p>'
            f'<ol class="chk-list">{"".join(items)}</ol>'
            f'<div class="chk-count">{count}<div class="chk-actions">'
            f'<a class="btn btn-primary" href="{esc(card["file"])}">{esc(res["card"])}</a>'
            f'<button class="btn btn-ghost" type="reset">{esc(res["retry"])}</button></div>{family_box(fam)}</div>'
            "</form>")
    answers = (f'<section class="chk-key" hidden aria-labelledby="chk-key-t"><h2 id="chk-key-t">'
               f'{esc(data["print"]["answers_title"])}</h2><ol class="chk-key-list">{"".join(key)}</ol>{count}</section>')
    payload = json.dumps(client_data(ctx), ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    app = (f'<div class="chk-app" id="chk-app" hidden></div>'
           f'<script type="application/json" id="chk-data">{payload}</script>')
    inner = (f'<div class="chk" id="check"><div class="chk-main">{app}{form}{answers}</div>{help_box(ctx)}</div>')
    return section(inner, sid="check-section")


# ------------------------------------------------------------------------------------------------ the card file
def card_page(ctx: Ctx) -> None:
    """Development only: the phone card at 5 × 7 inches, which tools/snapshot.swift saves as a PDF."""
    if not ctx.dev or ctx.s.check is None:
        return
    data = ctx.s.check
    card = data["card"]
    steps = "".join(f'<li><span class="pc-n">{i}.</span> <span>{esc(s)}</span></li>'
                    for i, s in enumerate(card["steps"], 1))
    numbers = "".join(f'<p class="pc-num"><span class="pc-num-l">{esc(n["label"])}</span> '
                      f'<span class="pc-num-n">{esc(n["number"])}</span></p>' for n in card["numbers"])
    # The words the saved PDF must contain, checked by the tool after it reads the file back.
    lines = ["AUTONUITY", card["title"], card["signs_label"], card["signs"], *card["steps"], card["paid"],
             *[f'{n["label"]} {n["number"]}' for n in card["numbers"]]]
    width, height = CARD_SIZE
    ctx.files[CARD_PAGE] = f'''<!DOCTYPE html><html lang="en-CA" class="pc"><head><meta charset="utf-8">
<meta name="robots" content="noindex, nofollow"><title>{esc(card["title"])} · AUTONUITY phone card</title>
<link rel="stylesheet" href="{ctx.asset("/static/css/site.css")}"><link rel="stylesheet" href="/static/css/card.css"></head>
<body class="pc-body" data-card="{fingerprint(data)}" data-width="{width}" data-height="{height}">
<main class="pc-card">
  <p class="pc-brand"><img src="/static/img/brand/compass-240.png" width="34" height="34" alt=""><span>AUTONUITY<sup>™</sup></span></p>
  <h1 class="pc-title">{esc(card["title"])}</h1>
  <p class="pc-signs"><strong>{esc(card["signs_label"])}</strong> {esc(card["signs"])}</p>
  <ol class="pc-steps">{steps}</ol>
  <p class="pc-paid">{esc(card["paid"])}</p>
  <div class="pc-nums">{numbers}</div>
</main>
<script type="application/json" id="pc-lines">{json.dumps(lines, ensure_ascii=False)}</script>
</body></html>'''
