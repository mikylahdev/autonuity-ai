"""Workshop and organization requests (workshop.enquiry.v1; docs/contracts/, docs/28, 28.3): the build's side.

content/enquiries.json lists the pages that take a request, the catalogue offers each may name and the few fields each
asks for. The build checks them against content/catalogue.json and the shared contract, and writes
worker/enquiry_rules.json, with which the server (worker/enquiries.js) validates every request: the browser never
supplies an offer's version, a price or an approval.
"""
from __future__ import annotations

import hashlib
import json
import re
from typing import Any, Dict, List, Optional, Set

from . import catalogue
from .util import CONTENT, ROOT

PATH = CONTENT / "enquiries.json"
WORKER_PATH = ROOT / "worker" / "enquiry_rules.json"
CONTRACT_PATH = ROOT / "docs" / "contracts" / "workshop.enquiry.v1.schema.json"
FORMAT = "autonuity-enquiries/1"
SCHEMA = "workshop.enquiry.v1"
FIELDS = ("organization", "contact_name", "work_email", "phone", "date_1", "date_2", "part_of_day", "headcount", "room",
          "marketing")
ALWAYS = ("organization", "contact_name", "work_email")  # the contract requires them on every request
ROOM = {"display", "audio", "step-free", "hearing-loop", "virtual"}
PARTS = {"morning", "afternoon", "evening", "flexible"}
OPEN = {"preview", "custom"}  # an offer a page may take requests for; proposed and disabled offers take none
MESSAGES = ("origin", "closed", "unavailable", "too_large", "unreadable", "slow_down", "spam_check", "review", "stale",
            "unexpected", "invalid", "required", "choose_offer", "offer", "email", "phone", "date", "date_future",
            "date_far", "date_twice", "headcount", "check", "too_short", "too_long", "name_only", "duplicate", "local",
            "offline", "timeout", "sending")
ROUTE = re.compile(r"^/(?:[a-z0-9-]+/)+$")


class EnquiryError(ValueError):
    pass


def load(cat: Dict[str, Any], used: Optional[Set[str]] = None) -> Dict[str, Any]:
    if used is not None:
        used.add(str(PATH.relative_to(CONTENT.parent)))
    enq = json.loads(PATH.read_text(encoding="utf-8"))
    problems = validate(enq, cat)
    if problems:
        raise EnquiryError("content/enquiries.json:\n  " + "\n  ".join(problems))
    return enq


def consent_version(enq: Dict[str, Any]) -> str:
    """Names the exact consent wording shown: its purpose, version and a fingerprint of the words."""
    c = enq["consent"]
    digest = hashlib.sha256(f"{c['label']}\n{c['hint']}".encode("utf-8")).hexdigest()[:12]
    return f"{c['purpose']}-v{c['version']}:{digest}"


def contract_routes() -> List[str]:
    schema = json.loads(CONTRACT_PATH.read_text(encoding="utf-8"))
    return list(schema["properties"]["route"]["enum"])


# ------------------------------------------------------------------------------------------------ checks
def validate(enq: Dict[str, Any], cat: Dict[str, Any]) -> List[str]:
    out: List[str] = []
    if enq.get("format") != FORMAT:
        out.append(f'format must be "{FORMAT}"')
    if enq.get("timezone") != "America/Toronto":
        out.append('timezone must be "America/Toronto" (the contract fixes it)')
    if not (isinstance(enq.get("max_days_ahead"), int) and 30 <= enq["max_days_ahead"] <= 1100):
        out.append("max_days_ahead must be a number of days from 30 to 1100")
    codes = [o.get("code") for o in enq.get("room_options", [])]
    if not codes or set(codes) - ROOM or len(codes) != len(set(codes)):
        out.append(f"room_options must use the contract's codes once each ({', '.join(sorted(ROOM))})")
    if {o.get("code") for o in enq.get("part_of_day_options", [])} != PARTS:
        out.append(f"part_of_day_options must be exactly {', '.join(sorted(PARTS))}")
    c = enq.get("consent") or {}
    if c.get("purpose") != "workshop-news" or not isinstance(c.get("version"), int) or c["version"] < 1:
        out.append('consent needs purpose "workshop-news" and a version number')
    if not (str(c.get("label", "")).strip() and str(c.get("hint", "")).strip()):
        out.append("consent needs the exact label and hint shown beside the box")
    missing = [k for k in MESSAGES if not str((enq.get("messages") or {}).get(k, "")).strip()]
    if missing:
        out.append(f"messages are missing: {', '.join(missing)}")
    for name, texts in [("success", enq.get("success"))] + [
            (f"routes.{r}.success", v["success"]) for r, v in (enq.get("routes") or {}).items() if "success" in v]:
        if not (isinstance(texts, dict) and str(texts.get("title", "")).strip()
                and isinstance(texts.get("paragraphs"), list) and 1 <= len(texts["paragraphs"]) <= 4):
            out.append(f"{name} needs a title and one to four paragraphs")
        elif any(re.search(r"(?i)\b(?:we(?:'ve| have) (?:sent|emailed)|check your inbox|confirmation email)\b", p)
                 for p in texts["paragraphs"]):
            out.append(f"{name}: never say an email was sent: none is (and none in local mode)")
    labels = enq.get("labels") or {}
    if set(FIELDS) - set(labels) or "offer" not in labels:
        out.append("labels need every field and the offer")

    listed: Dict[str, str] = {}
    routes = enq.get("routes") or {}
    for route, r in routes.items():
        where = f"routes.{route}"
        if not ROUTE.match(route):
            out.append(f"{where}: a page address such as /workshops/seniors/")
        if not str(r.get("action", "")).strip():
            out.append(f"{where}: needs its one action label")
        fields = r.get("fields") or {}
        extra = set(fields) - set(FIELDS)
        if extra:
            out.append(f"{where}: unknown fields {', '.join(sorted(extra))} (no free text: docs/28)")
        for name in ALWAYS:
            if not (fields.get(name) or {}).get("required"):
                out.append(f"{where}: {name} is required on every request (the contract needs it)")
        for name, f in fields.items():
            if not isinstance(f.get("required"), bool):
                out.append(f"{where}.fields.{name}: required must be true or false")
        for name in ("date_2", "part_of_day"):
            if name in fields and "date_1" not in fields:
                out.append(f"{where}: {name} needs date_1")
        if "marketing" in fields and fields["marketing"]["required"]:
            out.append(f"{where}: the marketing box is never required (and never ticked in advance)")
        if "headcount" in fields and not (isinstance(fields["headcount"].get("max"), int) and 1 <= fields["headcount"]["max"] <= 5000):
            out.append(f"{where}: headcount.max must be from 1 to 5000 (the contract's limit)")
        for name in ("organization", "contact_name"):
            if name in fields and not (isinstance(fields[name].get("max"), int) and 2 < fields[name]["max"] <= 120):
                out.append(f"{where}: {name}.max must be a number up to 120")
        if "room" in fields and set(fields["room"].get("options") or []) - set(codes):
            out.append(f"{where}: room options must come from room_options")
        unknown_labels = set(r.get("labels") or {}) - set(FIELDS) - {"offer"}
        if unknown_labels:
            out.append(f"{where}: labels for unknown fields {', '.join(sorted(unknown_labels))}")
        offers = r.get("offers") or []
        if not offers:
            out.append(f"{where}: needs at least one offer")
        for oid in offers:
            o = cat["_by_id"].get(oid)
            if o is None:
                out.append(f"{where}: {oid} is not in content/catalogue.json (use its current id, not an alias)")
                continue
            if (o.get("enquiry") or {}).get("route") != route:
                out.append(f"{where}: {oid} is listed here but its catalogue entry names "
                           f"{(o.get('enquiry') or {}).get('route') or 'no page'}")
            if o["status"] not in OPEN:
                out.append(f"{where}: {oid} is {o['status']}: only preview and custom offers take requests")
            listed[oid] = route
    for o in cat["offers"]:
        route = (o.get("enquiry") or {}).get("route")
        if route and listed.get(o["id"]) != route:
            out.append(f"content/catalogue.json: {o['id']} names {route}, which doesn't list it here")
    try:
        if sorted(contract_routes()) != sorted(routes):
            out.append("routes must match the contract's route list (docs/contracts/workshop.enquiry.v1.schema.json): "
                       "change both together, and tell the Headquarters")
    except (OSError, ValueError, KeyError):
        out.append("the contract (docs/contracts/workshop.enquiry.v1.schema.json) is missing or unreadable")
    return out


# ------------------------------------------------------------------------------------------------ outputs
def route_labels(enq: Dict[str, Any], route: str) -> Dict[str, str]:
    return {**enq["labels"], **(enq["routes"][route].get("labels") or {})}


def rules(enq: Dict[str, Any], cat: Dict[str, Any]) -> Dict[str, Any]:
    """worker/enquiry_rules.json: everything the server checks a request against, and the words it answers with."""
    routes = {}
    for route, r in enq["routes"].items():
        fields = {}
        for name, f in r["fields"].items():
            item: Dict[str, Any] = {"required": f["required"]}
            if "max" in f:
                item["max"] = f["max"]
            if name == "room":
                item["options"] = list(f.get("options") or [o["code"] for o in enq["room_options"]])
            fields[name] = item
        # Only offers open this quarter (catalogue.is_open): a page whose offers all open later shows no form, and
        # the server, finding no offer to name, refuses a request sent there anyway.
        routes[route] = {"offers": {oid: cat["_by_id"][oid]["version"] for oid in r["offers"]
                                    if catalogue.is_open(cat, cat["_by_id"][oid])},
                         "fields": fields, "labels": route_labels(enq, route)}
        if "success" in r:
            routes[route]["success"] = r["success"]
    return {
        "_about": "Made by build.py from content/enquiries.json and content/catalogue.json: never edit by hand.",
        "schema": SCHEMA,
        "catalogue_version": cat["version"],
        "timezone": enq["timezone"],
        "max_days_ahead": enq["max_days_ahead"],
        "room_options": [o["code"] for o in enq["room_options"]],
        "consent": {"purpose": enq["consent"]["purpose"], "version": consent_version(enq)},
        "messages": enq["messages"],
        "labels": enq["labels"],
        "success": enq["success"],
        "routes": routes,
    }


def rules_json(enq: Dict[str, Any], cat: Dict[str, Any]) -> str:
    return json.dumps(rules(enq, cat), indent=1, ensure_ascii=False) + "\n"
