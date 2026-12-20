"""AUTONUITY Academy pricing (founder directive of Dec 10, 2026): one shared, versioned configuration.

content/pricing.json is the only place a price is written. From it:
  - the build renders every price the site shows (the tables below and the {{price.*}} placeholders in page text),
  - the build writes worker/academy/pricing.json, from which the server computes every amount it charges (a browser
    never sends an amount), and
  - each HQ export carries the file, its version and its fingerprint, so the HQ always knows which prices applied.

"commerce" decides what exists:
  off   no fees: enrolment works as approved on Dec 9, 2026, and no pricing page is built;
  test  the commercial model with sandbox payments only, on this Mac; a production build is refused;
  live  real payments, only with the founder's explicit approval of the commercial launch.
Page files can say what they show in each case: {"if_commerce": ..., "else": ...} picks a value, and an entry with
"requires_commerce": true (or "without_commerce": true) is kept only when fees apply (or only when they don't).
"""
from __future__ import annotations

import hashlib
import json
import re
from typing import Any, Dict, List, Optional, Set

from .util import CONTENT, ROOT, esc

PATH = CONTENT / "pricing.json"
WORKER_PATH = ROOT / "worker" / "academy" / "pricing.json"
FORMAT = "autonuity-pricing/1"
STATES = ("off", "test", "live")
PATHWAYS = ("standard", "subsidized", "sponsored")
READINESS = {
    "delivery_costs": "what delivering each enrolment costs",
    "provider_fees": "Stripe's and PayPal's current fees",
    "settlement_and_exchange": "how US-dollar payments settle and convert",
    "taxes": "which sales taxes apply, with an accountant",
    "refund_policy": "the refund policy shown before payment",
    "chargebacks": "how chargebacks and disputes are handled",
    "parental_consent_and_privacy": "parental consent and privacy obligations, with a privacy professional",
    "sponsored_access_eligibility": "who is eligible for subsidized and sponsored places",
}
PLACEHOLDER = re.compile(r"\{\{\s*([a-z_.]+)\s*\}\}")
TERMS = ("access", "refunds", "tax", "support")
TERM_STATES = ("pending", "proposed", "approved")


class PricingError(ValueError):
    pass


# ------------------------------------------------------------------------------------------------ money
def amount(cents: int) -> str:
    """15, 7.50, 3,750: the number alone, for a table cell whose header names the currency."""
    if cents % 100 == 0:
        return f"{cents // 100:,}"
    return f"{cents / 100:,.2f}"


def money(cents: int, p: Optional[Dict[str, Any]] = None) -> str:
    """25 US dollars, 7.50 US dollars, 1 US dollar. The site never writes a currency symbol before a number
    (generator/checks.py). Exactly one dollar is singular (Round 2 revised review, Dec 15, 2026)."""
    label = (p or {}).get('currency_label', 'Canadian dollars')
    if cents == 100 and label.endswith("s"):
        label = label[:-1]
    return f"{amount(cents)} {label}"


def usd_note(x: Dict[str, Any]) -> str:
    """" (about 25 US dollars)": the founder's US-dollar figure beside a Canadian fee (Launch Playbook, Dec 16, 2026).
    Checkout charges the Canadian amount; the card issuer converts it."""
    ref = x.get("usd_reference")
    return f" (about {money(ref, {'currency_label': 'US dollars'})})" if isinstance(ref, int) and ref > 0 else ""


def pending_tiers(p: Dict[str, Any]) -> List[int]:
    """The tier sizes whose rate still waits for the founder (institutional.confirmation): quotations until confirmed."""
    conf = p["institutional"].get("confirmation", {})
    return list(conf.get("tiers", [])) if conf.get("status") != "confirmed" else []


# ------------------------------------------------------------------------------------------------ loading
def load(used: Optional[Set[str]] = None) -> Dict[str, Any]:
    if used is not None:
        used.add(str(PATH.relative_to(CONTENT.parent)))
    raw = PATH.read_bytes()
    p = json.loads(raw.decode("utf-8"))
    validate(p)
    p["_sha256"] = hashlib.sha256(raw).hexdigest()
    return p


def validate(p: Dict[str, Any]) -> None:
    def need(cond: bool, message: str) -> None:
        if not cond:
            raise PricingError(f"content/pricing.json: {message}")

    need(p.get("format") == FORMAT, f'format must be "{FORMAT}"')
    need(bool(re.fullmatch(r"\d{4}-\d{2}-\d{2}\.\d+", str(p.get("version", "")))),
         'version must look like 2026-12-10.1 (the date, then a number for that day)')
    need(p.get("commerce") in STATES, 'commerce must be "off", "test" or "live"')
    need(p.get("currency") == "cad", 'currency must be "cad" (the Launch Playbook of Dec 16, 2026: learner fees in '
         'Canadian dollars)')
    for part in ("institutional", "sponsorship"):
        need(p.get(part, {}).get("currency") in ("usd", "cad") and bool(p[part].get("currency_label")),
             f"{part} needs its own currency and currency_label (its benchmarks keep the currency they were set in)")
    ids = [x.get("id") for x in p.get("individual", [])]
    need(tuple(ids) == PATHWAYS, f"individual must list {', '.join(PATHWAYS)}, in that order")
    for x in p["individual"]:
        need(isinstance(x.get("amount"), int) and x["amount"] >= 0, f"individual.{x['id']}.amount must be whole cents")
        need(bool(x.get("label")) and bool(x.get("who")), f"individual.{x['id']} needs a label and a who")
    need(p["individual"][2]["amount"] == 0, "a sponsored enrolment is free to the learner (amount 0)")
    need(0 < p["individual"][1]["amount"] < p["individual"][0]["amount"], "the subsidized fee must be below the standard fee")
    tiers = p.get("institutional", {}).get("tiers", [])
    need(len(tiers) >= 1, "institutional.tiers is empty")
    last = 0
    for t in tiers:
        need(isinstance(t.get("students"), int) and t["students"] > last, "institutional.tiers must grow in students")
        need(isinstance(t.get("per_student"), int) and t["per_student"] > 0, "institutional.tiers[].per_student must be cents")
        last = t["students"]
    need(p["institutional"].get("other_quantities") == "quote", 'institutional.other_quantities must be "quote"')
    need(isinstance(p.get("sponsorship", {}).get("per_learner"), int) and p["sponsorship"]["per_learner"] > 0,
         "sponsorship.per_learner must be cents")
    # The Global Summit was retired on Dec 15, 2026 (docs/28): no setting for it may come back, so nothing about it can
    # be priced or sold.
    need("summit_tickets" not in p and not any("summit" in json.dumps(c).lower() for c in p.get("channels", [])),
         "the Global Summit is retired (docs/28): pricing.json may not mention summit tickets")
    for k in READINESS:
        need(isinstance(p.get("readiness", {}).get(k), bool), f"readiness.{k} must be true or false")
    limits = p.get("limits", {})
    for k in ("checkout_minutes", "application_days", "code_days", "max_learners_per_key"):
        need(isinstance(limits.get(k), int) and limits[k] > 0, f"limits.{k} must be a whole number")
    need(30 <= limits["checkout_minutes"] <= 1440, "limits.checkout_minutes must be 30 to 1440 (Stripe's limits)")
    # The order summary's terms (review of Dec 14, 2026): each says whether it is decided, and none is left empty.
    terms = p.get("terms", {})
    for k in TERMS:
        t = terms.get(k, {})
        need(t.get("status") in TERM_STATES, f'terms.{k}.status must be one of {", ".join(TERM_STATES)}')
        need(bool(str(t.get("text", "")).strip()), f"terms.{k}.text is empty: say what is known, or that it isn't decided")
    conf = p["institutional"].get("confirmation", {})
    need(conf.get("status") in ("pending", "confirmed"), 'institutional.confirmation.status must be "pending" or "confirmed"')
    sizes = [t["students"] for t in tiers]
    need(isinstance(conf.get("tiers", []), list) and all(x in sizes for x in conf.get("tiers", [])),
         "institutional.confirmation.tiers must list tier sizes (students) from institutional.tiers")
    need(conf.get("status") == "confirmed" or bool(conf.get("tiers")),
         "institutional.confirmation.tiers must name the tier sizes still waiting for confirmation")
    # Round 2 revised review (Dec 15, 2026): the tier rates are the school schedule, never applied to another kind of
    # institution, and only once a person has checked the school's eligibility (worker/academy/payments.js).
    need(p["institutional"].get("applies_to") == "school", 'institutional.applies_to must be "school"')
    # Offers that don't exist in the Academy can never be sold from this file: there is no checkout to switch on.
    for k, x in (p.get("not_offered") or {}).items():
        if k.startswith("_"):
            continue
        need(isinstance(x, dict) and x.get("checkout") is False,
             f"not_offered.{k}.checkout must stay false: the offer isn't built (no curriculum, no checkout)")
        need(x.get("status") in ("proposed", "declined"), f'not_offered.{k}.status must be "proposed" or "declined"')
        need(isinstance(x.get("amount"), int) and x["amount"] > 0, f"not_offered.{k}.amount must be cents")


def commerce_on(p: Dict[str, Any]) -> bool:
    return p["commerce"] in ("test", "live")


def by_id(p: Dict[str, Any], pathway: str) -> Dict[str, Any]:
    return next(x for x in p["individual"] if x["id"] == pathway)


def placeholders(p: Dict[str, Any]) -> Dict[str, str]:
    # Only the school rates that are settled: a tier still being confirmed (confirmation.tiers) never appears as a
    # price on a page (Round 2 revised review, Dec 15, 2026; docs/27). Its row in the rates table says so instead.
    tiers = [t for t in p["institutional"]["tiers"] if t["students"] not in pending_tiers(p)]
    return {
        "price.standard": money(by_id(p, "standard")["amount"], p),
        "price.subsidized": money(by_id(p, "subsidized")["amount"], p),
        "price.sponsor": money(p["sponsorship"]["per_learner"], p["sponsorship"]),
        "price.institution_from": money(tiers[-1]["per_student"], p["institutional"]),
        "price.institution_to": money(tiers[0]["per_student"], p["institutional"]),
        "institution.smallest": f'{tiers[0]["students"]:,}',
        "institution.largest": f'{tiers[-1]["students"]:,}',
        "pricing.version": p["version"],
        "currency": p["currency_label"],
    }


def resolve(value: Any, on: bool, values: Dict[str, str], where: str = "") -> Any:
    """A content value as this build shows it: variants picked, entries kept or dropped, {{placeholders}} filled."""
    if isinstance(value, dict):
        if "if_commerce" in value and set(value) <= {"if_commerce", "else"}:
            return resolve(value["if_commerce"] if on else value.get("else"), on, values, where)
        return {k: resolve(v, on, values, where) for k, v in value.items()}
    if isinstance(value, list):
        out = []
        for v in value:
            if isinstance(v, dict) and ("requires_commerce" in v or "without_commerce" in v):
                if (v.get("requires_commerce") and not on) or (v.get("without_commerce") and on):
                    continue
                v = {k: x for k, x in v.items() if k not in ("requires_commerce", "without_commerce")}
            variant = isinstance(v, dict) and "if_commerce" in v and set(v) <= {"if_commerce", "else"}
            r = resolve(v, on, values, where)
            # A variant with nothing for this case leaves no entry; any other value, null included, stays as written.
            if not (variant and r is None):
                out.append(r)
        return out
    if isinstance(value, str) and "{{" in value:
        def fill(m: "re.Match[str]") -> str:
            if m.group(1) not in values:
                raise PricingError(f"{where}: unknown placeholder {{{{{m.group(1)}}}}}")
            return values[m.group(1)]
        return PLACEHOLDER.sub(fill, value)
    return value


# ------------------------------------------------------------------------------------------------ checks
def launch_problems(p: Dict[str, Any]) -> List[str]:
    if p["commerce"] == "test":
        return ["content/pricing.json: payments are in test mode (commerce \"test\"). A public site never takes test "
                "payments. You decided on Dec 10, 2026 that fees are on at launch: choose \"live\" only with your explicit "
                "go-live approval, once the provider accounts, the keys and every readiness item are in place (\"off\", "
                "with no fees as approved on Dec 9, 2026, only if you change that decision); docs/20."]
    if p["commerce"] == "live":
        return ([f"content/pricing.json: before live payments, validate {text} (readiness.{key})"
                 for key, text in READINESS.items() if not p["readiness"][key]]
                + [f"content/pricing.json: the order summary's {k} term is {p['terms'][k]['status']}, not approved by the founder"
                   for k in TERMS if p["terms"][k]["status"] != "approved"]
                + (["content/pricing.json: the school rates wait for the founder's confirmation (institutional.confirmation)"]
                   if p["institutional"]["confirmation"]["status"] != "confirmed" else []))
    return []


def dev_warnings(p: Dict[str, Any]) -> List[str]:
    if p["commerce"] != "test":
        return []
    open_items = [k for k, v in p["readiness"].items() if not v]
    out = [f"content/pricing.json: payments are in test mode; {len(open_items)} checks from the founder's "
           "'before launch' list are still open (docs/20)"] if open_items else []
    undecided = [k for k in TERMS if p["terms"][k]["status"] != "approved"]
    if undecided:
        out.append(f"content/pricing.json: the order summary shows {len(undecided)} terms the founder hasn't approved yet "
                   f"({', '.join(undecided)}); each says so on the page (docs/25)")
    if p["institutional"]["confirmation"]["status"] != "confirmed":
        out.append("content/pricing.json: the 5,000-learner school rate (4 US dollars since Dec 15, 2026; 3 before) waits for "
                   "the founder's confirmation; until then such a request gets a written quotation (docs/25, docs/27)")
    offers = [k for k in (p.get("not_offered") or {}) if not k.startswith("_")]
    if offers:
        out.append(f"content/pricing.json: {len(offers)} offers from the pricing brief are not offered "
                   f"({', '.join(offers)}): enquiry-only until the founder approves them and they are built (docs/27)")
    return out


# ------------------------------------------------------------------------------------------------ outputs
def worker_config(p: Dict[str, Any], site: Dict[str, Any]) -> Dict[str, Any]:
    """worker/academy/pricing.json: what the server charges, and who the seller is on receipts."""
    keep = ("format", "version", "effective_from", "commerce", "currency", "currency_label", "fee_type", "individual",
            "institutional", "sponsorship", "limits", "readiness", "terms")
    out = {k: p[k] for k in keep}
    out["sha256"] = p["_sha256"]
    org = site["organisation"]
    out["seller"] = {"name": site.get("legal_name") or org["name"], "mailing_address": org.get("mailing_address", ""),
                     "contact": site["contacts"]["general"]["email"], "privacy": site["contacts"]["privacy"]["email"],
                     "base_url": site["base_url"]}
    return out


def page_json(p: Dict[str, Any]) -> str:
    """The prices the Academy's pages show (static/js/academy-pay.js), embedded where they are used."""
    data = {"version": p["version"], "commerce": p["commerce"], "currency_label": p["currency_label"],
            "individual": [{k: x[k] for k in ("id", "label", "who", "amount")} for x in p["individual"]],
            # A tier still being confirmed carries no rate at all, not even in the page's data.
            "tiers": [({"students": t["students"], "per_student": None, "pending": True} if t["students"] in pending_tiers(p)
                       else {**t, "pending": False}) for t in p["institutional"]["tiers"]],
            "tiers_apply_to": p["institutional"]["applies_to"], "sponsor_per_learner": p["sponsorship"]["per_learner"],
            "inst_currency_label": p["institutional"]["currency_label"],
            "sponsor_currency_label": p["sponsorship"]["currency_label"],
            "usd_reference": by_id(p, "standard").get("usd_reference"),
            "max_students": p["institutional"]["max_students"], "max_learners": p["sponsorship"]["max_learners"]}
    return json.dumps(data, separators=(",", ":")).replace("</", "<\\/")


# ------------------------------------------------------------------------------------------------ page blocks
# How each individual fee is used, beside its amount (Round 2 revised review, Dec 15, 2026; PDF page 4).
FEE_HOW = {"standard": "One-time programme enrolment with lifetime access, per learner and per programme. No recurring payment required.",
           "subsidized": "Apply for the reduced fee before paying. It needs our approval first.",
           "sponsored": "Use a sponsored code or an approved funded place. The sponsor\u2019s payment is separate."}


def b_pricing_individual(ctx: Any, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """The three ways to enrol, side by side on a wide screen and stacked in the same order on a phone, each with its
    amount from content/pricing.json and its condition (Round 2 revised review, Dec 15, 2026; PDF page 4)."""
    from .pages import wrap_block
    p = ctx.s.pricing
    cards = []
    for x in p["individual"]:
        to_learner = " to the learner" if x["amount"] == 0 else ""
        cards.append(f'<li class="fee-card"><h3 class="fee-card-k">{esc(x["label"])}</h3>'
                     f'<p class="fee-card-amount">{esc(money(x["amount"], p))}<span>{to_learner}</span></p>'
                     + (f'<p class="fee-card-who">About {esc(usd_note(x).strip()[7:-1])}.</p>' if usd_note(x) else '')
                     + f'<p class="fee-card-who">{esc(x["who"])}.</p>'
                     f'<p class="fee-card-how">{esc(FEE_HOW.get(x["id"], ""))}</p></li>')
    free = "; ".join(p["free"])
    note = (f'<p class="fee-note">Fees in {esc(p["currency_label"])}: one-time programme enrolment with lifetime access. No recurring payment required. Free for everyone: '
            f'{esc(free[:1].lower() + free[1:])}.</p>'
            '<p class="fee-ways">Not sure which programme? <a href="/academy/find/">Find my programme</a> \u00b7 Have a school '
            'code? <a href="/academy/learn/?with=code">Use a school code</a></p>')
    return wrap_block(ctx, b, f'<ul class="fee-cards reveal">{"".join(cards)}</ul>{note}')


def b_pricing_institutional(ctx: Any, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    from .pages import wrap_block
    p = ctx.s.pricing
    pending = pending_tiers(p)
    rows = "".join(f'<tr><th scope="row">{t["students"]:,}</th>'
                   + ('<td colspan="2">Written quotation: this rate is still being confirmed</td>' if t["students"] in pending
                      else f'<td>{amount(t["per_student"])}</td><td>{amount(t["students"] * t["per_student"])}</td>')
                   + '</tr>' for t in p["institutional"]["tiers"])
    label = p["institutional"]["currency_label"]
    caption = (f'School rates in {esc(label)}: planning benchmarks, subject to validation, for a school whose '
               "eligibility we have checked. Any other number of students, and any other kind of institution, is priced in "
               "a written quotation. Nothing is invoiced before you have seen the price in writing.")
    table = (f'<div class="table-wrap reveal"><table class="data-table"><caption>{caption}</caption><thead><tr>'
             f'<th scope="col">Students</th><th scope="col">Per student ({esc(label)})</th>'
             f'<th scope="col">Total ({esc(label)})</th></tr></thead><tbody>{rows}</tbody></table></div>')
    return wrap_block(ctx, b, table)


def b_pricing_mode(ctx: Any, page: Dict[str, Any], b: Dict[str, Any]) -> str:
    """While payments are in test mode, every page that offers one says so."""
    from .layout import notice, section
    if ctx.s.pricing["commerce"] != "test":
        return ""
    return section(f'<div class="reveal">{notice("Test mode.", esc(TEST_NOTE), "info")}</div>', tight=True, sid=b.get("id"))


TEST_NOTE = ("Payments here are in test mode. No real payment can be made and no card is charged: this private "
             "version uses Stripe's and PayPal's test systems, or a stand-in for them on this computer.")

BLOCKS = {"pricing-individual": b_pricing_individual, "pricing-institutional": b_pricing_institutional,
          "pricing-mode": b_pricing_mode}
