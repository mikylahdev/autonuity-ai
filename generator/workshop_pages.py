"""Workshop packages and workshop requests, on the pages that offer them (docs/28, 28.5).

Two page blocks, used by the workshop pages (content/pages/workshops*.json) and the institution pages that take
requests (institution_pages in pages.py, with their wording in content/packages.json):

- "packages": the catalogue offers a page takes requests for. Every word about an offer is read from
  content/catalogue.json (its name, its price in words with its currency, what is included, how a date is reserved,
  tax and refund wording), so a page can never disagree with the catalogue, and a forecast can never change a price.
- "enquiry": the request form (workshop.enquiry.v1, docs/contracts/) for the page's own address, with only the fields
  content/enquiries.json lists for it. It posts to /api/enquiries, without JavaScript as a plain form, or through
  static/js/site.js, which adds a key that makes repeated presses harmless, a timeout and an offline message. There is
  no free-text box.

Every offer a page shows is registered in ctx.shown_offers. A production build stops while any of them lacks the
founder's display approval (catalogue.shown_unapproved), so until then these pages are private previews, marked as
drafts and kept out of search and the sitemap (checks.workshop_routes).
"""
from __future__ import annotations

import json
from typing import Any, Dict, List, Optional, Tuple

from . import catalogue
from .forms import HONEYPOT, sender_line
from .icons import icon
from .layout import Ctx, chip, eyebrow, section
from .util import attrs, esc, fmt_date

CURRENCY_WORDS = {"CAD": "Canadian dollars", "USD": "US dollars"}
FORM_ID = "enq"
PATH = "content/packages.json"
# The messages the page script needs, from content/enquiries.json (the server uses the same file).
SCRIPT_MESSAGES = ("required", "email", "choose_offer", "headcount", "offline", "timeout", "unavailable", "sending",
                   "review", "date_twice")
DRAFT_LINE = "Private preview: not yet approved for display, delivery or sale."


def money(minor: int, currency: str) -> str:
    """750 Canadian dollars, 7.50 US dollars, 1 Canadian dollar: never a currency symbol before a number."""
    whole, cents = divmod(int(minor), 100)
    words = CURRENCY_WORDS[currency]
    if minor == 100:
        words = words[:-1]
    number = f"{whole:,}" if not cents else f"{whole:,}.{cents:02d}"
    return f"{number} {words}"


def price(o: Dict[str, Any]) -> Tuple[str, str]:
    """The amount in words with its currency, and what it covers."""
    p = o.get("price") or {}
    basis = o.get("price_basis", "")
    if "amount_minor" in p:
        return money(p["amount_minor"], o["currency"]), basis
    if p.get("from_minor") is not None:
        return f"From {money(p['from_minor'], o['currency'])}", "by quotation"
    if isinstance(p.get("range_minor"), list):
        low, high = p["range_minor"]
        return f"{money(low, o['currency'])} to {money(high, o['currency'])}", basis or "by quotation"
    return "Quoted for each scope", ""


def offer_label(o: Dict[str, Any]) -> str:
    """One line for the form's package choice: the name and the price, never one without the other."""
    amount, basis = price(o)
    return f"{amount}, {basis}" if basis else amount


def facts(o: Dict[str, Any]) -> List[Tuple[str, Any]]:
    """The terms behind an offer, in the catalogue's own words: (label, text or list)."""
    out: List[Tuple[str, Any]] = []
    cur = o.get("currency", "")
    if o.get("eligibility"):
        out.append(("Who it is for", o["eligibility"].rstrip(".") + "."))
    avail = o.get("availability") or {}
    term = o.get("term") or {}
    when = []
    if term.get("request_by"):
        when.append(f"Request by {fmt_date(term['request_by'])}.")
    if term.get("window_start") and term.get("window_end"):
        when.append(f"Delivery between {fmt_date(term['window_start'])} and {fmt_date(term['window_end'])}"
                    + (f", with at least {term['notice_days'] // 7} weeks' notice." if term.get("notice_days") else "."))
    if avail.get("from") and avail.get("to"):
        when.append(f"Offered for {fmt_date(avail['from'])} to {fmt_date(avail['to'])}.")
    if avail.get("note"):
        when.append(avail["note"])
    if when:
        out.append(("When and where", " ".join(when)))
    pay = o.get("payment") or {}
    if pay.get("reserves_date"):
        line = pay["reserves_date"].rstrip(".") + "."
        schedule = pay.get("schedule") or []
        if schedule:
            line += " Payments: " + ", then ".join(f'{money(s["amount_minor"], cur)} {s["when"]}' for s in schedule) + "."
        if pay.get("schedule_note"):
            line += " " + pay["schedule_note"]
        out.append(("Reserving a date", line))
    elif pay.get("terms"):
        out.append(("Payment", pay["terms"]))
    if o.get("confirmation"):
        out.append(("Before the day", o["confirmation"]))
    if o.get("site_needs"):
        out.append(("The host provides", list(o["site_needs"])))
    if o.get("boundaries"):
        out.append(("Education stays independent", list(o["boundaries"])))
    if o.get("rules"):
        out.append(("Terms of the package", list(o["rules"])))
    access = o.get("access") or {}
    if access.get("note"):
        out.append(("Academy access", access["note"]))
    if access.get("guardian_managed"):
        out.append(("Learners under 18", "Each learner's place is managed by the school or a parent or guardian. "
                                         "Learners sign in with a code from the school: no account, name or email address."))
    tax = o.get("tax") or {}
    if tax.get("text"):
        out.append(("Tax", tax["text"]))
    refunds = o.get("refunds") or {}
    if refunds.get("text"):
        out.append(("Changes and refunds", refunds["text"]))
    return out


def _fact_html(value: Any) -> str:
    if isinstance(value, list):
        return '<ul class="pkg-dd-list">' + "".join(f"<li>{esc(v)}</li>" for v in value) + "</ul>"
    return esc(value)


def card(o: Dict[str, Any], notify: Optional[str] = None) -> str:
    amount, basis = price(o)
    includes = o.get("includes") or []
    incl = ('<ul class="pkg-incl">' + "".join(f"<li>{icon('check', 16)}<span>{esc(x)}</span></li>" for x in includes)
            + "</ul>") if includes else ""
    rows = facts(o)
    more = ""
    if rows:
        dl = "".join(f"<div><dt>{esc(k)}</dt><dd>{_fact_html(v)}</dd></div>" for k, v in rows)
        more = (f'<details class="pkg-more"><summary>Terms and details<span class="vh"> for {esc(o["name"])}</span></summary>'
                f'<dl class="pkg-facts">{dl}</dl></details>')
    term = (o.get("term") or {}).get("text", "")
    return (f'<li class="fee-card pkg" id="pkg-{esc(o["id"])}" data-offer="{esc(o["id"])}" data-version="{esc(o["version"])}">'
            f'<h3 class="pkg-name">{esc(o["name"])}</h3>'
            f'<p class="fee-card-amount">{esc(amount)}' + (f"<span> {esc(basis)}</span>" if basis else "") + "</p>"
            + (f'<p class="fee-card-who">{esc(term)}</p>' if term else "")
            + incl + more
            + ("" if approved(o) else
               f'<p class="pkg-status">{chip("Private preview", "draft")}<span class="vh">: not yet approved for display, '
               f'delivery or sale.</span></p>')
            + (coming_line(o["name"], o["launch"], notify) if notify else "") + "</li>")


def approved(o: Dict[str, Any]) -> bool:
    """The founder's display approval for this offer: until it is given, the offer is a private preview."""
    return (o.get("approvals") or {}).get("display") is True


def coming_line(name: str, launch: str, notify: str) -> str:
    """When a later offer opens, and the way to hear about it: never a request option or a checkout."""
    return (f'<p class="pkg-status">{chip("Coming " + catalogue.month_label(launch), "plan")} '
            f'<a class="text-link" href="{esc(notify)}">Notify me<span class="vh"> when {esc(name)} opens</span></a></p>')


def name_card(item: Dict[str, Any], month: str) -> str:
    """A roadmap item with no package yet: its name, when it opens and Notify me. No detail is invented."""
    return (f'<li class="fee-card pkg" id="pkg-{esc(item["id"])}"><h3 class="pkg-name">{esc(item["name"])}</h3>'
            '<p class="fee-card-who">Details and prices aren’t published yet.</p>'
            + coming_line(item["name"], month, catalogue.notify_href(item["id"])) + "</li>")


def roadmap_cards(ctx: Ctx, url: str, offers: List[Dict[str, Any]], names: bool = True) -> str:
    """Cards for these offers as this month allows (the founder's 2027 roadmap): an open offer as before; a later one as
    coming, with Notify me, registered in ctx.coming_offers so a production build still waits for display approval;
    then each roadmap item on this page that has no package yet."""
    cat = ctx.s.catalogue
    out = []
    for o in offers:
        if catalogue.is_open(cat, o):
            register(ctx, url, [o])
            out.append(card(o))
        else:
            ctx.coming_offers.setdefault(o["id"], set()).add(url)
            found = catalogue.item_of(cat, offer=o["id"])
            out.append(card(o, catalogue.notify_href(found[1]["id"]) if found else "/academy/#notify"))
    if names:
        for month, item in catalogue.items_on_page(cat, url):
            if not item.get("offers") and not item.get("programmes") and month > catalogue.current(cat):
                out.append(name_card(item, month))
    return "".join(out)


def route_offers(ctx: Ctx, route: str, every_quarter: bool = False) -> List[Dict[str, Any]]:
    """The offers a page takes requests for this quarter (catalogue.is_open); every_quarter=True lists them all."""
    rules = ctx.s.enquiries["routes"][route]
    out = []
    for oid in rules["offers"]:
        o = catalogue.resolve(ctx.s.catalogue, oid)
        if o is None:
            raise ValueError(f"{route}: offer {oid} is not in content/catalogue.json")
        if catalogue.is_retired(ctx.s.catalogue, o):
            continue  # retired (Prompt 03, Dec 18, 2026): never shown, requested or sold
        if every_quarter or catalogue.is_open(ctx.s.catalogue, o):
            out.append(o)
    return out


def span(offers: List[Dict[str, Any]]) -> str:
    """One offer's amount in words, or the range of several in one currency: 2,500 to 4,000 Canadian dollars."""
    if not offers or any(not isinstance((o.get("price") or {}).get("amount_minor"), int) for o in offers):
        raise ValueError("a price in words needs offers with a fixed amount: "
                         + ", ".join(o["id"] for o in offers if not isinstance((o.get("price") or {}).get("amount_minor"), int)))
    amounts = sorted(o["price"]["amount_minor"] for o in offers)
    currencies = {o["currency"] for o in offers}
    if len(currencies) != 1:
        raise ValueError("a price range needs offers in one currency")
    if amounts[0] == amounts[-1]:
        return money(amounts[0], offers[0]["currency"])
    low = money(amounts[0], offers[0]["currency"]).split(" ")[0]
    return f"{low} to {money(amounts[-1], offers[0]['currency'])}"


def register(ctx: Ctx, url: str, offers: List[Dict[str, Any]]) -> None:
    """ctx.shown_offers maps each offer to the pages that show it (catalogue.shown_unapproved)."""
    for o in offers:
        ctx.shown_offers.setdefault(o["id"], set()).add(url)


def b_packages(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """The packages a page takes requests for, from the catalogue."""
    from .pages import wrap_block
    route = b.get("route") or page["url"]
    # Every package on the roadmap, from Day 1 (the founder, Wed Dec 16, 2026): those released this month take
    # requests; later ones show when they open, with Notify me. An offer with no release month stays off the page.
    offers = [o for o in route_offers(ctx, route, every_quarter=True) if o.get("launch")]
    for _, item in catalogue.items_on_page(ctx.s.catalogue, page["url"]):
        for oid in item.get("offers") or []:
            o = catalogue.resolve(ctx.s.catalogue, oid)
            if o is not None and o not in offers:
                offers.append(o)
    if b.get("offers"):
        wanted = list(b["offers"])
        offers = [o for o in offers if o["id"] in wanted]
        offers.sort(key=lambda o: wanted.index(o["id"]))
    cols = " pkg-cards--2" if len(offers) in (2, 4) else ""
    notes = "".join(f'<p class="fee-note">{ctx.mdi(n)}</p>' for n in b.get("notes", []))
    return wrap_block(ctx, {**b, "id": b.get("id", "packages")},
                      f'<ul class="fee-cards pkg-cards{cols} reveal">{roadmap_cards(ctx, page["url"], offers)}</ul>{notes}')


# ------------------------------------------------------------------------------------------------ the request form
def _fid(name: str, suffix: str = "") -> str:
    return f"f-{FORM_ID}-{name}{suffix}".replace("_", "-")


def _optional(required: bool) -> str:
    return "" if required else '<span class="req">(optional)</span>'


def _labels(enq: Dict[str, Any], route: str) -> Dict[str, str]:
    return {**enq["labels"], **enq["routes"][route].get("labels", {})}


def _text_field(ctx: Ctx, enq: Dict[str, Any], route: str, name: str, kind: str, spec: Dict[str, Any],
                labels: Dict[str, str], hints: Dict[str, str], **extra: Any) -> str:
    fid = _fid(name)
    required = bool(spec.get("required"))
    hint_id = _fid(name, "-hint") if hints.get(name) else None
    hint = f'<p class="hint" id="{hint_id}">{ctx.mdi(hints[name])}</p>' if hint_id else ""
    label = labels[name].replace(" (optional)", "")
    control = (f'<input class="input" type="{kind}"'
               + attrs(id=fid, name=name, required=required, maxlength=spec.get("max") if kind == "text" else None,
                       aria_describedby=hint_id, data_msg_required=enq["messages"]["required"], **extra) + ">")
    return (f'<div class="field"{attrs(data_field=name, data_kind=kind)}><label for="{fid}">{esc(label)}{_optional(required)}'
            f'</label>{hint}{control}</div>')


def _choices(name: str, legend: str, options: List[Tuple[str, str, str]], *, kind: str, required: bool,
             checked: Optional[str] = None, msg: Optional[str] = None, cls: str = "choices") -> str:
    """Radios or checkboxes in a fieldset. options: (value, label, description)."""
    items = []
    for n, (value, label, desc) in enumerate(options, start=1):
        d = f" {esc(desc)}" if desc else ""
        items.append(f'<label class="choice"><input type="{kind}" id="{_fid(name)}-{n}" name="{esc(name)}" value="{esc(value)}"'
                     + (" required" if required and kind == "radio" else "")
                     + (" checked" if checked == value else "") + f"><span><b>{esc(label)}</b>{d}</span></label>")
    data = attrs(data_field=name, data_kind="radios" if kind == "radio" else "checkboxes", data_required=required, data_msg=msg)
    return (f'<fieldset class="field"{data}><legend>{esc(legend)}{_optional(required)}</legend>'
            f'<div class="{cls}">{"".join(items)}</div></fieldset>')


def form_html(ctx: Ctx, route: str, title_id: str) -> str:
    enq = ctx.s.enquiries
    rules = enq["routes"][route]
    fields = rules["fields"]
    labels = _labels(enq, route)
    hints = rules.get("hints", {})
    offers = route_offers(ctx, route)
    parts: List[str] = [f'<input type="hidden" name="route" value="{esc(route)}">']
    if len(offers) > 1:
        parts.append(_choices("offer", labels["offer"], [(o["id"], o["name"], offer_label(o)) for o in offers],
                              kind="radio", required=True, msg=enq["messages"]["choose_offer"], cls="choices choices--1"))
    row = [_text_field(ctx, enq, route, "organization", "text", fields["organization"], labels, hints, autocomplete="organization"),
           _text_field(ctx, enq, route, "contact_name", "text", fields["contact_name"], labels, hints, autocomplete="name")]
    parts.append(f'<div class="form-row">{"".join(row)}</div>')
    row = [_text_field(ctx, enq, route, "work_email", "email", fields["work_email"], labels, hints, autocomplete="email",
                       spellcheck="false", data_msg_email=enq["messages"]["email"])]
    if "phone" in fields:
        row.append(_text_field(ctx, enq, route, "phone", "tel", fields["phone"], labels, hints, autocomplete="tel"))
    parts.append(f'<div class="form-row">{"".join(row)}</div>')
    if "date_1" in fields:
        row = [_text_field(ctx, enq, route, "date_1", "date", fields["date_1"], labels, hints)]
        if "date_2" in fields:
            row.append(_text_field(ctx, enq, route, "date_2", "date", fields["date_2"], labels, hints))
        parts.append(f'<div class="form-row">{"".join(row)}</div>')
        tz = (f'<p class="hint enq-tz">Dates and times are in {esc(enq["timezone_label"])}. '
              f'A date you suggest is only a preference: nothing is reserved.</p>')
        parts.append(tz)
    if "part_of_day" in fields:
        parts.append(_choices("part_of_day", labels["part_of_day"],
                              [(p["code"], p["label"], "") for p in enq["part_of_day_options"]],
                              kind="radio", required=False, checked="flexible"))
    if "headcount" in fields:
        spec = fields["headcount"]
        parts.append(_text_field(ctx, enq, route, "headcount", "number", spec, labels, hints, inputmode="numeric",
                                 min=1, max=spec.get("max"),
                                 data_msg_range=enq["messages"]["headcount"].replace("{max}", f'{spec.get("max", 5000):,}')))
    if "room" in fields:
        allowed = fields["room"].get("options") or [r["code"] for r in enq["room_options"]]
        names = {r["code"]: r["label"] for r in enq["room_options"]}
        parts.append(_choices("room", labels["room"].replace(" (optional)", ""), [(c, names[c], "") for c in allowed],
                              kind="checkbox", required=False))
    parts.append(f'<div class="form-privacy">{icon("lock", 18)}<div><p>{ctx.mdi(enq["privacy_note"])}</p></div></div>')
    if "marketing" in fields:
        consent = enq["consent"]
        parts.append(f'<div class="field" data-field="marketing" data-kind="consent">'
                     f'<span class="label-text vh">{esc(labels["marketing"])}</span>'
                     f'<label class="consent"><input type="checkbox" id="{_fid("marketing")}" name="marketing" value="yes"'
                     f' aria-describedby="{_fid("marketing", "-hint")}">'
                     f'<span>{esc(consent["label"])}</span></label>'
                     f'<p class="hint" id="{_fid("marketing", "-hint")}">{esc(consent["hint"])}</p>'
                     f'<p class="small muted">{sender_line(ctx)}</p></div>')
    parts.append(f'<div class="hp" aria-hidden="true"><label for="{_fid(HONEYPOT)}">Leave this field empty</label>'
                 f'<input id="{_fid(HONEYPOT)}" name="{HONEYPOT}" type="text" tabindex="-1" autocomplete="off"></div>')
    texts = {k: enq["messages"][k] for k in SCRIPT_MESSAGES}
    data = json.dumps(texts, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    return (f'<form class="form enq" data-enquiry action="/api/enquiries" method="post" accept-charset="utf-8"'
            f' aria-labelledby="{esc(title_id)}">'
            '<div class="error-summary" data-error-summary role="alert" hidden></div>'
            + "".join(parts)
            + f'<div class="form-footer"><button class="btn btn-primary" type="submit">{esc(rules["action"])}{icon("arrow", 16)}</button>'
              f'<p class="small muted enq-status" role="status" aria-live="polite"></p></div>'
              f'<script type="application/json" class="enq-texts">{data}</script></form>')


def b_enquiry(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """The request form for this page's own address, beside what happens after a request."""
    route = page["url"]
    enq = ctx.s.enquiries
    if route not in enq["routes"]:
        raise ValueError(f"{route}: an enquiry section needs this page's address in content/enquiries.json routes")
    if not route_offers(ctx, route):
        return ""  # every offer here opens in a later quarter: no form until then
    register(ctx, route, route_offers(ctx, route))
    ctx.enquiry_forms.setdefault(route, 0)
    ctx.enquiry_forms[route] += 1
    sid = b.get("id", "request")
    hid = f"{sid}-title"
    title = b.get("title") or enq["routes"][route]["action"]
    after = b.get("after") or []
    steps = ("<ol class=\"enq-after\">" + "".join(f"<li>{ctx.mdi(x)}</li>" for x in after) + "</ol>") if after else ""
    left = (eyebrow(b.get("eyebrow")) + f'<h2 id="{esc(hid)}">{ctx.mdi(title)}</h2>'
            + (f'<div class="prose">{ctx.md(b["text"])}</div>' if b.get("text") else "")
            + steps
            + f'<p class="form-eoi">{icon("info", 18)}<span>{esc(enq["provisional_note"])}</span></p>')
    card_html = (f'<div class="form-card enq-card" id="{esc(sid)}-form">'
                 f'<p class="form-intro">{esc(b.get("form_intro", "Fields marked optional can be left blank."))}</p>'
                 f'{form_html(ctx, route, hid)}</div>')
    inner = f'<div class="split enq-split"><div class="stack reveal">{left}</div><div>{card_html}</div></div>'
    return section(inner, sid=sid, band=b.get("band", False), label_id=hid)


# ------------------------------------------------------------------------------------------------ the facilitator
def launch_bio_on(bios: Dict[str, Any]) -> bool:
    """The launch bio only once the founder has written it in, enabled it and given the date they confirmed it
    (checks.check_workshops). It is empty today: the January 2027 edition's founder introduction names a detail that
    the founder's private-detail guard keeps off every page, so publishing it is the founder's decision (docs/28, 28.9)."""
    launch = bios.get("launch") or {}
    return launch.get("enabled") is True and bool(launch.get("confirmed_on")) and bool(launch.get("text"))


def founder_bio(ctx: Ctx) -> str:
    """The short bio, until a launch bio is enabled with the date the founder confirmed it."""
    bios = ctx.s.site["founder"]["bios"]
    return bios["launch"]["text"] if launch_bio_on(bios) else bios["short"]["text"]


def b_facilitator(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """Who leads the workshop: the founder's bio (the playbook's short bio by default), and how a session is run."""
    from .pages import b_split
    return b_split(ctx, page, {
        "id": b.get("id", "facilitator"), "eyebrow": b.get("eyebrow", "Your facilitator"),
        "title": b.get("title", ctx.s.site["founder"]["name"]), "text": founder_bio(ctx),
        "actions": [{"label": "Meet the founder", "href": "/about/founder/", "kind": "ghost"}],
        "aside": {"type": "ticks", "title": "How every session is run", "items": [
            "Fictional examples only: no real accounts, names or stories",
            "Everyone may practise, listen or pass",
            "No photos, recordings or contact lists",
        ]}})


# ------------------------------------------------------------------------------------------------ household passes
def b_household(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """The passes and family sessions the roadmap links to this page (the founder, Wed Dec 16, 2026): the first quarter's
    Senior/Family Platform Pass as a current offer, later ones as coming with Notify me. While a current pass is not
    enabled for sale (its terms wait for the founder), the section says so; nothing here takes a payment."""
    from .pages import wrap_block
    cat = ctx.s.catalogue
    offers: List[Dict[str, Any]] = []
    for _, item in catalogue.items_on_page(cat, page["url"]):
        offers += [o for o in (catalogue.resolve(cat, oid) for oid in item.get("offers") or []) if o is not None]
    if not offers:
        return wrap_block(ctx, b, f'<p class="fee-note">{ctx.mdi(b["planned"])}</p>')
    closed = [o for o in offers if catalogue.is_open(cat, o) and o.get("status") in ("disabled", "proposed")]
    cols = " pkg-cards--2" if len(offers) in (2, 4) else ""
    released = {o["id"] for o in offers if catalogue.is_open(cat, o)}
    gift = next((p for p in ctx.s.pages.values() if p.get("opens_with") in released), None)
    inner = (f'<ul class="fee-cards pkg-cards{cols} reveal">{roadmap_cards(ctx, page["url"], offers, names=False)}</ul>'
             + (f'<p class="fee-note">{ctx.mdi(b["planned"])}</p>' if closed else "")
             + (f'<p class="fee-note"><a href="{esc(gift["url"])}">{esc(gift["title"])}</a></p>' if gift else ""))
    return wrap_block(ctx, b, inner)


def b_gift_card(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """A printable card for one Household Pass invitation (docs/28, 28.7): To and From fields and a box for one
    invitation code, typed or written by hand. There is no form: nothing typed here leaves the page or is saved. The
    page counts as showing the pass, so a production build stops until the founder approves its display, and the card
    says it is a test while the pass is not approved for sale."""
    from .pages import tm, wrap_block
    offer = catalogue.resolve(ctx.s.catalogue, b["offer"])
    if offer is None or offer.get("kind") != "household":
        raise ValueError(f"{page['url']}: {b['offer']} is not a household offer in content/catalogue.json")
    register(ctx, page["url"], [offer])
    sale = (offer.get("approvals") or {})
    test = not (sale.get("sale") and sale.get("fulfilment")) or ctx.s.pricing.get("commerce") != "live"
    def field(name: str, label: str, extra: str = "") -> str:
        attrs = ' spellcheck="false" autocapitalize="characters"' if extra else ""
        return (f'<label class="gift-field{extra}"><span>{esc(label)}</span>'
                f'<input type="text" name="{name}" autocomplete="off" maxlength="60"{attrs}></label>')
    brand = tm("AUTONUITY\u2122 Academy")
    card = (f'<div class="gift-card"><p class="gift-brand">{brand}</p>'
            f'<h3 class="gift-title">{esc(b["card_title"])}</h3>'
            f'<div class="gift-fields">{field("gift_to", "To")}{field("gift_from", "From")}</div>'
            f'<p class="gift-text">{esc(b["card_text"])}</p>'
            f'{field("gift_code", "Invitation code", " gift-code")}'
            f'<p class="gift-how">{esc(b["how"])}</p>'
            + (f'<p class="gift-test">{esc(b["test_line"])}</p>' if test else "") + '</div>')
    terms = [*(offer.get("includes") or []), offer["term"]["text"]]
    ticks = "".join(f"<li>{esc(t)}</li>" for t in terms)
    inner = (f'<div class="gift-sheet reveal">{card}<p class="gift-note">{esc(b["note"])}</p>'
             f'<p class="gift-actions"><button type="button" class="btn btn-primary" data-print-gift hidden>{esc(b["print"])}</button>'
             f'<span class="gift-note" data-print-gift-fallback>{esc(b["no_js"])}</span></p>'
             f'<h3 class="gift-terms-title">{esc(b["terms_title"])}</h3><ul class="ticks gift-terms">{ticks}</ul></div>')
    return wrap_block(ctx, b, inner)


def b_roadmap(ctx: Ctx, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """The founder's 2027 roadmap, month by month (content/catalogue.json, schedule.roadmap): what is available now,
    and when each later programme and licence opens, each with Notify me (the form on this page). Retired offers
    never appear (catalogue.roadmap; Prompt 03, Dec 18, 2026)."""
    from .pages import wrap_block
    cat = ctx.s.catalogue
    now = catalogue.current(cat)
    cols = []
    months: List[Any] = []
    for month, it in catalogue.roadmap(cat):
        if not months or months[-1][0] != month:
            months.append((month, []))
        months[-1][1].append(it)
    for month, items in months:
        later = month > now
        lis = []
        for it in items:
            line = f'<a href="{esc(it["href"])}">{esc(it["name"])}</a>'
            if later:
                line += (f' · <a class="text-link" href="#notify" data-preselect="interest={esc(it["id"])}">Notify me'
                         f'<span class="vh"> when {esc(it["name"])} opens</span></a>')
            lis.append(f"<li>{line}</li>")
        title = f"Coming {catalogue.month_label(month)}" if later else "Available now"
        cols.append(f'<div class="card reveal"><h3>{esc(title)}</h3><ul class="pkg-dd-list">{"".join(lis)}</ul></div>')
    return wrap_block(ctx, b, f'<div class="grid grid-3">{"".join(cols)}</div>')


BLOCKS = {"packages": b_packages, "enquiry": b_enquiry, "facilitator": b_facilitator, "household": b_household,
          "gift-card": b_gift_card, "roadmap": b_roadmap}


# ------------------------------------------------------------------------------------------------ institution pages
def institution_sections(ctx: Ctx, url: str) -> Optional[Dict[str, Any]]:
    """For an institution page that takes workshop requests: its hero action, the sections to show after "Who it is
    for" (the packages, and any agenda), and the request form, which replaces the page's general "Start a conversation"
    ending. None for every other institution page, which stays as it was."""
    enq = ctx.s.enquiries
    if url not in enq["routes"]:
        return None
    shown = [o for o in route_offers(ctx, url, every_quarter=True) if o.get("launch")]
    if not shown:
        return None  # nothing here is on the roadmap: the page stays as it was
    spec = ctx.s.packages["pages"].get(url)
    if spec is None:
        raise ValueError(f"{url} takes requests (content/enquiries.json) but has no wording in {PATH}")
    top: List[Dict[str, Any]] = [{"type": "packages", "id": "packages", "band": True, **spec["packages"]}]
    top += spec.get("after_packages", [])
    if route_offers(ctx, url):
        draft = not all(approved(o) for o in route_offers(ctx, url))
        return {"action": {"label": enq["routes"][url]["action"], "href": "#request"}, "top": top,
                "request": {"type": "enquiry", "id": "request", **spec["request"]}, "draft": draft}
    # Every package here opens in a later month (the founder's 2027 roadmap): shown, with Notify me, never a request.
    first = min(shown, key=lambda o: o["launch"])
    found = catalogue.item_of(ctx.s.catalogue, offer=first["id"])
    notify = catalogue.notify_href(found[1]["id"]) if found else "/academy/#notify"
    return {"action": {"label": "Notify me", "href": notify}, "top": top,
            "request": {"type": "cta", "id": "notify-me", "title": "Hear when it opens",
                        "text": f"Requests open in {catalogue.month_label(first['launch'])}. Until then nothing here can be "
                                "requested, booked or bought. Ask to be notified, and we’ll email you when it opens.",
                        "actions": [{"label": "Notify me", "href": notify},
                                    {"label": "See the 2027 roadmap", "href": "/academy/#roadmap", "kind": "ghost"}]},
            "draft": not all(approved(o) for o in shown)}
