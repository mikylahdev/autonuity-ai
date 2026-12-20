"""The one product catalogue shared by the website and the Headquarters (content/catalogue.json; docs/28, 28.3).

Every offer has a stable ID (older names live on as aliases), a version, a currency with an integer amount in minor
units (cents), its term, availability, eligibility, limits, payment rules, refund terms and tax review, and three
separate approvals: display (a public page may show it), fulfilment (it can be delivered as described) and sale (it can
be bought or invoiced for real). Each approval covers one offer at one version, for the public site; the private
preview shows offers as drafts whatever their approvals say. None is approved today, and nothing here may mark one.

The Academy's own fees stay in content/pricing.json, their single source: offers of kind "academy" or
"academy-licence" point at them (pricing_ref) and the build copies the amounts, so the two can never disagree.

From the catalogue the build writes docs/contracts/catalogue.public.json, the public-safe projection both projects read
(no approvals, no page routing). An order, quote or contract keeps the version it was made on; a forecast never
changes a price.
"""
from __future__ import annotations

import hashlib
import json
import re
from typing import Any, Dict, List, Optional, Set

from .util import CONTENT, ROOT

PATH = CONTENT / "catalogue.json"
PUBLIC_PATH = ROOT / "docs" / "contracts" / "catalogue.public.json"
FORMAT = "autonuity-catalogue/1"
PUBLIC_FORMAT = "autonuity-catalogue-public/1"
WORKER_PATH = ROOT / "worker" / "academy" / "catalogue.json"
WORKER_FORMAT = "autonuity-catalogue-worker/1"
# What the Academy server needs to sell a household pass, approvals included (they decide whether it may sell at all).
WORKER_KEYS = ("id", "version", "kind", "status", "name", "currency", "price", "price_basis", "term", "limits", "includes",
               "access", "approvals", "payment", "duration", "refunds", "tax", "lifetime")

ID = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
VERSION = re.compile(r"^\d{4}-\d{2}-\d{2}\.\d+$")
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
KINDS = {"academy", "academy-licence", "workshop", "sponsorship", "household", "membership"}
# "approved" is deliberately not a status: approval is recorded separately, per offer, version and purpose.
STATUSES = {"test", "preview", "proposed", "custom", "disabled"}
CURRENCIES = {"CAD", "USD"}
APPROVALS = ("display", "fulfilment", "sale")
ACADEMY_KINDS = {"academy", "academy-licence"}
UNLIMITED = re.compile(r"(?i)unlimit|no limit|infinite|any number")
# The founder's 2027 roadmap (Wed Dec 16, 2026, superseding the playbook's quarters): each offer and programme is
# released in a month. schedule.current is the month the site presents; schedule.roadmap lists every release, month
# by month, with the offers and programmes it opens. Every roadmap item is shown from Day 1: until its month it is
# shown as coming, with Notify me, and takes no request, enrolment or payment. An offer whose launch is null is not
# on the roadmap and is shown on no page.
MONTH = re.compile("^[0-9]{4}-(0[1-9]|1[0-2])$")
MONTH_NAMES = ("January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
               "November", "December")
PROGRAMMES = ("kids", "junior", "youth", "foundations", "professional", "senior")
NOTIFY = "/academy/?interest={}#notify"
# What an offer may hold. Anything else is refused, so internal notes, forecasts or prospects can never slip into the
# public projection by being added to an offer.
KEYS = {"id", "version", "kind", "status", "name", "audience", "currency", "price", "price_basis", "pricing_ref", "term",
        "availability", "eligibility", "limits", "includes", "site_needs", "boundaries", "rules", "payment",
        "confirmation", "refunds", "tax", "access", "lifetime", "duration", "support", "enquiry", "page", "approvals",
        "launch"}
# Kept out of the projection: approvals are this site's own records, and routing and the quarter a page presents an
# offer in are this site's business (the shared format stays as the Headquarters reads it).
PRIVATE_KEYS = {"approvals", "enquiry", "page", "pricing_ref", "launch"}


class CatalogueError(ValueError):
    pass


def load(pricing: Dict[str, Any], used: Optional[Set[str]] = None) -> Dict[str, Any]:
    if used is not None:
        used.add(str(PATH.relative_to(CONTENT.parent)))
    raw = PATH.read_bytes()
    cat = json.loads(raw.decode("utf-8"))
    problems = validate(cat, pricing)
    if problems:
        raise CatalogueError("content/catalogue.json:\n  " + "\n  ".join(problems))
    cat["_sha256"] = hashlib.sha256(raw).hexdigest()
    cat["_by_id"] = {o["id"]: o for o in cat["offers"]}
    return cat


def current(cat: Dict[str, Any]) -> str:
    """The month the site presents (schedule.current), such as 2027-01."""
    return cat["schedule"]["current"]


def month_label(month: str) -> str:
    """2027-04 -> April 2027."""
    year, number = month.split("-")
    return f"{MONTH_NAMES[int(number) - 1]} {year}"


def is_open(cat: Dict[str, Any], o: Dict[str, Any]) -> bool:
    """An offer the site may take requests, enrolment or payment for now: released this month or earlier, and not
    retired (Prompt 03, Dec 18, 2026)."""
    launch = o.get("launch")
    return isinstance(launch, str) and launch <= current(cat) and not is_retired(cat, o)


def is_retired(cat: Dict[str, Any], o: Dict[str, Any]) -> bool:
    """An offer the founder retired (content/catalogue.json, "retired"; Prompt 03, Fri Dec 18, 2026: AUTONUITY is
    exclusively a digital education platform). It stays in the catalogue as a record and is never shown or sold."""
    r = cat.get("retired") or {}
    return o.get("kind") in (r.get("kinds") or []) or o.get("id") in (r.get("offers") or [])


def _retired_id(cat: Dict[str, Any], oid: str) -> bool:
    o = resolve(cat, oid)
    return bool(o) and is_retired(cat, o)


def roadmap(cat: Dict[str, Any]) -> List[Any]:
    """(month, item) for every item on the founder's roadmap, in order, without retired offers: an item whose every
    offer is retired leaves the roadmap, and a programme or a free tool always stays (Prompt 03, Dec 18, 2026)."""
    out = []
    for m in cat["schedule"]["roadmap"]:
        for it in m["items"]:
            if it.get("offers"):
                live = [x for x in it["offers"] if not _retired_id(cat, x)]
                if not live and not it.get("programmes"):
                    continue
                it = {**it, "offers": live}
            out.append((m["month"], it))
    return out


def item_of(cat: Dict[str, Any], offer: Optional[str] = None, programme: Optional[str] = None) -> Optional[Any]:
    """(month, item) for the roadmap item that releases this offer or programme, or None."""
    for month, it in roadmap(cat):
        if (offer and offer in it.get("offers", [])) or (programme and programme in it.get("programmes", [])):
            return month, it
    return None


def programme_release(cat: Dict[str, Any], tier: str) -> Optional[str]:
    found = item_of(cat, programme=tier)
    return found[0] if found else None


def programme_open(cat: Dict[str, Any], tier: str) -> bool:
    """Q1 is Senior (65+) only (the founder, Dec 16, 2026): a programme takes places only from its release month."""
    release = programme_release(cat, tier)
    return release is not None and release <= current(cat)


def notify_href(item_id: str) -> str:
    return NOTIFY.format(item_id)


def items_on_page(cat: Dict[str, Any], url: str) -> List[Any]:
    """(month, item) for the roadmap items whose link is on this page."""
    return [(m, it) for m, it in roadmap(cat) if it["href"].split("#")[0].split("?")[0] == url]


def resolve(cat: Dict[str, Any], offer_id: str) -> Optional[Dict[str, Any]]:
    """An offer by its ID or one of its aliases."""
    offer_id = cat.get("aliases", {}).get(offer_id, offer_id)
    return cat["_by_id"].get(offer_id)


# ------------------------------------------------------------------------------------------------ checks
def validate(cat: Dict[str, Any], pricing: Dict[str, Any]) -> List[str]:
    out: List[str] = []
    if cat.get("format") != FORMAT:
        out.append(f'format must be "{FORMAT}"')
    if not VERSION.match(str(cat.get("version", ""))):
        out.append("version must look like 2026-12-15.1")
    if not DATE.match(str(cat.get("effective_from", ""))):
        out.append("effective_from must be a date (YYYY-MM-DD)")
    if not MONTH.match(str((cat.get("schedule") or {}).get("current", ""))):
        out.append("schedule.current must be the month the site presents, such as 2027-01")
    offers = cat.get("offers")
    if not isinstance(offers, list) or not offers:
        return out + ["offers must be a non-empty list"]
    seen: Set[str] = set()
    for o in offers:
        oid = str(o.get("id", ""))
        where = f"offer {oid or '(no id)'}"
        if not ID.match(oid):
            out.append(f"{where}: the id must be lowercase words joined by hyphens")
        if oid in seen:
            out.append(f"{where}: the id is used twice")
        seen.add(oid)
        extra = set(o) - KEYS
        if extra:
            out.append(f"{where}: unexpected fields {', '.join(sorted(extra))} (internal notes, forecasts and prospects "
                       "never go in the catalogue)")
        if not VERSION.match(str(o.get("version", ""))):
            out.append(f"{where}: version must look like 2026-12-15.1")
        if o.get("kind") not in KINDS:
            out.append(f"{where}: kind must be one of {', '.join(sorted(KINDS))}")
        if o.get("status") not in STATUSES:
            out.append(f"{where}: status must be one of {', '.join(sorted(STATUSES))} (approval is recorded separately)")
        if not str(o.get("name", "")).strip():
            out.append(f"{where}: a name is needed")
        if "launch" not in o or not (o["launch"] is None or MONTH.match(str(o["launch"]))):
            out.append(f"{where}: launch must be the month it opens in, such as 2027-04, or null when the roadmap names none")
        out.extend(_check_approvals(where, o.get("approvals")))
        out.extend(_check_price(where, o, pricing))
        out.extend(_check_terms(where, o))
    for alias, target in (cat.get("aliases") or {}).items():
        if alias in seen:
            out.append(f"alias {alias}: is also an offer id")
        if target not in seen:
            out.append(f"alias {alias}: points at {target}, which is not an offer")
    return out + _check_roadmap(cat)


def _check_roadmap(cat: Dict[str, Any]) -> List[str]:
    """schedule.roadmap: months in order, each item named and linked, every offer it names released in that month, every
    offer with a launch on it once, and each of the six programmes released exactly once."""
    rm = (cat.get("schedule") or {}).get("roadmap")
    if not isinstance(rm, list) or not rm:
        return ["schedule.roadmap must list the months and what each releases"]
    out: List[str] = []
    by_id = {o.get("id"): o for o in cat.get("offers") or []}
    items: Set[str] = set()
    named: Dict[str, int] = {}
    progs: List[str] = []
    last = ""
    for m in rm:
        month = str(m.get("month", ""))
        if not MONTH.match(month) or month <= last:
            out.append(f"schedule.roadmap: {month or '(no month)'} must be a month such as 2027-04, in order")
        last = month
        for it in m.get("items") or []:
            iid = str(it.get("id", ""))
            if not ID.match(iid) or iid in items:
                out.append(f"schedule.roadmap {month}: item {iid or '(no id)'} needs an id of its own")
            items.add(iid)
            if not str(it.get("name", "")).strip() or not str(it.get("href", "")).startswith("/"):
                out.append(f"schedule.roadmap {month}: {iid} needs a name and a page address")
            for oid in it.get("offers") or []:
                o = by_id.get(oid)
                if o is None:
                    out.append(f"schedule.roadmap {month}: {iid} names {oid}, which is not an offer")
                elif o.get("launch") != month:
                    out.append(f"schedule.roadmap {month}: {oid} is released then, so its launch must be {month}")
                named[oid] = named.get(oid, 0) + 1
            progs += [str(t) for t in it.get("programmes") or []]
    out += [f"schedule.roadmap: {oid} is named more than once" for oid, n in named.items() if n > 1]
    out += [f"offer {o.get('id')}: it has a launch month but is not on schedule.roadmap"
            for o in cat.get("offers") or [] if o.get("launch") and o.get("id") not in named]
    if sorted(progs) != sorted(PROGRAMMES):
        out.append("schedule.roadmap: each of the six Academy programmes must be released exactly once")
    return out


def _check_approvals(where: str, approvals: Any) -> List[str]:
    if not isinstance(approvals, dict) or set(approvals) != set(APPROVALS):
        return [f"{where}: approvals must be exactly display, fulfilment and sale"]
    return [f"{where}: approvals.{k} must be true or false" for k in APPROVALS if not isinstance(approvals[k], bool)]


def _is_minor(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value > 0


def _check_price(where: str, o: Dict[str, Any], pricing: Dict[str, Any]) -> List[str]:
    out: List[str] = []
    ref = o.get("pricing_ref")
    if ref is not None:
        # An Academy fee: written only in content/pricing.json, copied by the build.
        if o.get("kind") not in ACADEMY_KINDS:
            out.append(f"{where}: only Academy offers take their fee from content/pricing.json (pricing_ref)")
        if "currency" in o or "price" in o:
            out.append(f"{where}: the fee comes from content/pricing.json (pricing_ref), so no currency or price here")
        if str(ref).startswith("individual."):
            if not any(x["id"] == str(ref).split(".", 1)[1] for x in pricing["individual"]):
                out.append(f"{where}: pricing_ref {ref} is not in content/pricing.json")
        elif ref != "institutional":
            out.append(f"{where}: pricing_ref must be individual.<id> or institutional")
        return out
    currency = o.get("currency")
    price = o.get("price")
    if o.get("status") == "custom":
        if price != {"quote": True}:
            out.append(f"{where}: a custom quote's price is exactly {{\"quote\": true}}: no amount")
        if currency not in CURRENCIES:
            out.append(f"{where}: currency must be one of {', '.join(sorted(CURRENCIES))}")
        return out
    if currency not in CURRENCIES:
        out.append(f"{where}: currency must be one of {', '.join(sorted(CURRENCIES))} (an amount never appears without it)")
    if not isinstance(price, dict):
        return out + [f"{where}: price is needed"]
    if "amount_minor" in price:
        if not _is_minor(price["amount_minor"]):
            out.append(f"{where}: price.amount_minor must be a whole number of cents above zero")
    elif "from_minor" in price:
        if not _is_minor(price["from_minor"]):
            out.append(f"{where}: price.from_minor must be a whole number of cents above zero")
    elif "range_minor" in price:
        r = price["range_minor"]
        if not (isinstance(r, list) and len(r) == 2 and all(_is_minor(x) for x in r) and r[0] < r[1]):
            out.append(f"{where}: price.range_minor must be two whole numbers of cents, lowest first")
    else:
        out.append(f"{where}: price needs amount_minor, from_minor or range_minor")
    schedule = (o.get("payment") or {}).get("schedule")
    if schedule:
        total = sum(int(s.get("amount_minor", 0)) for s in schedule)
        if total != price.get("amount_minor"):
            out.append(f"{where}: the payment schedule adds up to {total}, not the price {price.get('amount_minor')}")
    return out


def _check_terms(where: str, o: Dict[str, Any]) -> List[str]:
    out: List[str] = []
    payment = o.get("payment") or {}
    if payment.get("recurring") and payment.get("recurring_enabled") is not False:
        out.append(f"{where}: recurring payments stay disabled (payment.recurring_enabled must be false)")
    if o.get("kind") == "membership":
        if (o.get("availability") or {}).get("from", "") < "2028-01-01":
            out.append(f"{where}: a membership is a 2028 option at the earliest")
        if o.get("status") != "disabled":
            out.append(f"{where}: a membership stays disabled (no subscription charge in 2027)")
    lifetime = o.get("lifetime")
    if lifetime is not None and lifetime.get("enabled") is not False:
        out.append(f"{where}: no lifetime claim until its meaning and cost are approved (lifetime.enabled must be false)")
    for key, value in (o.get("limits") or {}).items():
        if isinstance(value, str) and UNLIMITED.search(value):
            out.append(f"{where}: limits.{key} must be a number, never \"{value}\"")
    term = o.get("term") or {}
    for key in ("request_by", "window_start", "window_end"):
        if key in term and not DATE.match(str(term[key])):
            out.append(f"{where}: term.{key} must be a date (YYYY-MM-DD)")
    if term.get("window_start") and term.get("window_end") and term["window_start"] > term["window_end"]:
        out.append(f"{where}: the service window ends before it starts")
    av = o.get("availability") or {}
    for key in ("from", "to"):
        if av.get(key) is not None and not DATE.match(str(av[key])):
            out.append(f"{where}: availability.{key} must be a date or null")
    enquiry = o.get("enquiry")
    if enquiry is not None and not (isinstance(enquiry, dict) and str(enquiry.get("route", "")).startswith("/")):
        out.append(f"{where}: enquiry.route must be a page address")
    return out


# ------------------------------------------------------------------------------------------------ the projection
def _academy_price(o: Dict[str, Any], pricing: Dict[str, Any]) -> Dict[str, Any]:
    ref = o["pricing_ref"]
    if ref.startswith("individual."):
        item = next(x for x in pricing["individual"] if x["id"] == ref.split(".", 1)[1])
        return {"currency": pricing["currency"].upper(), "price": {"amount_minor": item["amount"]} if item["amount"]
                else {"amount_minor": 0, "funded": True}}
    pending = set(pricing["institutional"].get("confirmation", {}).get("tiers", [])) \
        if pricing["institutional"].get("confirmation", {}).get("status") != "confirmed" else set()
    tiers = [{"seats": t["students"], "per_seat_minor": t["per_student"],
              "status": "pending" if t["students"] in pending else "planning"} for t in pricing["institutional"]["tiers"]]
    return {"currency": pricing["currency"].upper(),
            "price": {"tiers": tiers, "other_quantities": pricing["institutional"]["other_quantities"],
                      "interpolation": False}}


def public(cat: Dict[str, Any], pricing: Dict[str, Any]) -> Dict[str, Any]:
    """docs/contracts/catalogue.public.json: what both projects may rely on and either may show once approved."""
    offers = []
    for o in cat["offers"]:
        item = {k: v for k, v in o.items() if k not in PRIVATE_KEYS}
        if o["kind"] in ACADEMY_KINDS and o.get("pricing_ref"):
            item.update(_academy_price(o, pricing))
            item["pricing_version"] = pricing["version"]
        offers.append(item)
    return {
        "format": PUBLIC_FORMAT,
        "version": cat["version"],
        "effective_from": cat["effective_from"],
        "generated_from": {"catalogue": cat["_sha256"], "pricing": pricing["_sha256"],
                           "pricing_version": pricing["version"]},
        "rules": cat["rules"],
        "aliases": cat.get("aliases", {}),
        # Prompt 03 (Fri Dec 18, 2026): the offers no page shows and no route accepts, whatever their status says.
        "retired": {k: v for k, v in (cat.get("retired") or {}).items() if not k.startswith("_")},
        "offers": offers,
    }


def public_json(cat: Dict[str, Any], pricing: Dict[str, Any]) -> str:
    return json.dumps(public(cat, pricing), indent=1, ensure_ascii=False) + "\n"


def worker(cat: Dict[str, Any]) -> Dict[str, Any]:
    """worker/academy/catalogue.json: the household offers, with their approvals. The server sells one only in test mode
    on this computer when it is enabled for testing, or live once its sale and fulfilment are approved (docs/28, 28.7)."""
    offers = [{k: o[k] for k in WORKER_KEYS + ("launch",) if k in o} for o in cat["offers"] if o["kind"] == "household"]
    # The roadmap's months (the founder, Dec 16, 2026): the server takes a place or payment only from a release month.
    schedule = {"current": current(cat), "programmes": {t: programme_release(cat, t) for t in PROGRAMMES}}
    # Each workshop's included seats (Launch Playbook, Dec 16, 2026): the owner's /unlock codes stay within them.
    seats = {o["id"]: {"programme": (o.get("access") or {}).get("places_programme") or (o.get("limits") or {}).get("places_programme"),
                       "places": (o.get("access") or {}).get("places") or (o.get("access") or {}).get("seats")}
             for o in cat["offers"] if o["kind"] in ("workshop", "sponsorship") and (o.get("access") or {}).get("academy") in ("places", "seats")}
    return {"format": WORKER_FORMAT, "version": cat["version"], "sha256": cat["_sha256"], "schedule": schedule,
            "offers": offers, "seats": seats}


def worker_json(cat: Dict[str, Any]) -> str:
    return json.dumps(worker(cat), indent=1, ensure_ascii=False) + "\n"


# ------------------------------------------------------------------------------------------------ reports
def shown_unapproved(cat: Dict[str, Any], shown: Dict[str, Set[str]]) -> List[str]:
    """Offers a page shows (offer id -> pages) without the founder's display approval: a production build stops."""
    out = []
    for oid, pages in sorted(shown.items()):
        o = resolve(cat, oid)
        if o is None:
            out.append(f"content/catalogue.json: {', '.join(sorted(pages))} shows an offer that is not in the catalogue: {oid}")
        elif not o["approvals"]["display"]:
            out.append(f"content/catalogue.json: {o['id']} (version {o['version']}) is shown on {', '.join(sorted(pages))} "
                       "without the founder's display approval")
    return out


def shown_early(cat: Dict[str, Any], shown: Dict[str, Set[str]]) -> List[str]:
    """Offers a page shows before their quarter: every build stops, development builds included, because a page that
    does so promotes a later programme early (the 2027 Launch Playbook, January 2027 edition)."""
    out = []
    for oid, pages in sorted(shown.items()):
        o = resolve(cat, oid)
        if o is not None and not is_open(cat, o):
            out.append(f"content/catalogue.json: {o['id']} opens in {o.get('launch') or 'no planned month'}, but "
                       f"{', '.join(sorted(pages))} shows it while the site presents {current(cat)}")
    return out


def dev_warnings(cat: Dict[str, Any]) -> List[str]:
    waiting = [o["id"] for o in cat["offers"] if not all(o["approvals"].values())]
    if not waiting:
        return []
    return [f"content/catalogue.json: {len(waiting)} of {len(cat['offers'])} offers wait for the founder's display, "
            "fulfilment and sale approvals; the private preview shows them as drafts (docs/28)"]
