"""The one plan policy (content/plans.json): checked at every build, and copied for the Academy's server.

Founder directive "Subscriptions & usage implementation" (Fri Dec 18, 2026): one versioned configuration holds plan
IDs, prices, allowances, billing intervals, eligibility and effective dates, so no number is hardcoded twice. The
build writes worker/academy/plans.json from it; worker/academy/mentor.js reads every allowance, warning point and
limit from that copy. The website's pricing page reads the same file (platform_pages.b_plans).
"""
from __future__ import annotations

import hashlib
import json
import re
from typing import Any, Dict, List

from .util import ROOT

WORKER_PATH = ROOT / "worker" / "academy" / "plans.json"
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def problems(d: Dict[str, Any]) -> List[str]:
    """Reasons the policy can't be used. Each one stops every build (a wrong allowance would be enforced as written)."""
    out: List[str] = []
    if d.get("format") != "autonuity-plans/2":
        out.append("content/plans.json: format must be autonuity-plans/2")
    for k in ("version", "effective_from"):
        if not isinstance(d.get(k), str) or not d[k]:
            out.append(f"content/plans.json: {k} is missing")
    if isinstance(d.get("effective_from"), str) and not DATE.match(d["effective_from"]):
        out.append("content/plans.json: effective_from must be a date (YYYY-MM-DD)")
    ids = [p.get("id") for p in d.get("plans", [])]
    if len(ids) != len(set(ids)):
        out.append("content/plans.json: plan ids repeat")
    m = d.get("mentor") or {}
    free = next((p for p in d.get("plans", []) if p.get("id") == "free"), None)
    if not free or not isinstance(free.get("mentor_allowance"), int) or free["mentor_allowance"] < 1:
        out.append("content/plans.json: the Free plan needs a whole-number Mentor allowance")
    elif not isinstance(m.get("warning_after"), int) or not 0 < m["warning_after"] < free["mentor_allowance"]:
        out.append("content/plans.json: mentor.warning_after must be a whole number below the Free allowance")
    if free and free.get("card_required") is not False:
        out.append("content/plans.json: the Free plan must never require a payment card")
    if (m.get("period") or {}).get("kind") != "account-monthly":
        out.append("content/plans.json: mentor.period.kind must be account-monthly (the only period the server knows)")
    if (m.get("period") or {}).get("rollover") is not False:
        out.append("content/plans.json: the free allowance never rolls over (mentor.period.rollover: false)")
    if (m.get("period") or {}).get("zone") != "America/Toronto":
        out.append("content/plans.json: mentor.period.zone must be America/Toronto (the reset convention shared with the HQ)")
    ids_hq = (d.get("hq_alignment") or {}).get("plan_ids") or {}
    for p in d.get("plans", []):
        if p.get("id") not in ids_hq:
            out.append(f"content/plans.json: {p.get('id')} has no HQ plan id in hq_alignment.plan_ids")
    if not isinstance(m.get("reservation_minutes"), int) or not 1 <= m["reservation_minutes"] <= 10:
        out.append("content/plans.json: mentor.reservation_minutes must be 1 to 10")
    limits = m.get("limits") or {}
    for k in ("requests_per_account_per_day", "question_max_chars", "output_max_tokens"):
        if not isinstance(limits.get(k), int) or limits[k] < 1:
            out.append(f"content/plans.json: mentor.limits.{k} must be a positive whole number")
    for k in ("daily_requests", "monthly_requests", "daily_tokens", "monthly_tokens", "daily_cost_usd_cents", "monthly_cost_usd_cents"):
        v = (m.get("budget") or {}).get(k, "missing")
        if v is not None and (not isinstance(v, int) or v < 1):
            out.append(f"content/plans.json: mentor.budget.{k} must be null (paused) or a positive whole number")
    # Mentor's AI provider (docs/39): only Anthropic's Claude API, never a key in this file, and a price for its model.
    prov = m.get("provider")
    if prov is not None:
        if prov.get("name") != "anthropic":
            out.append("content/plans.json: mentor.provider.name must be anthropic (the approved provider)")
        if not isinstance(prov.get("enabled"), bool):
            out.append("content/plans.json: mentor.provider.enabled must be true or false")
        prices = (prov.get("prices") or {}).get("usd_per_mtok") or {}
        if prov.get("model") not in prices:
            out.append("content/plans.json: mentor.provider.model needs a price in mentor.provider.prices.usd_per_mtok")
        if "unknown_model" not in (prov.get("prices") or {}):
            out.append("content/plans.json: mentor.provider.prices.unknown_model is required (a cautious price for a fallback model)")
        for k in ("history_max_turns", "history_max_chars", "timeout_ms"):
            if not isinstance(prov.get(k), int) or prov[k] < 1:
                out.append(f"content/plans.json: mentor.provider.{k} must be a positive whole number")
        if "sk-ant" in json.dumps(prov) or any("key" in k.lower() for k in prov):
            out.append("content/plans.json: mentor.provider must never hold a key: keys live only in the server's environment")
    for p in d.get("plans", []):
        a = p.get("approvals") or {}
        allowance = p.get("mentor_allowance")
        if allowance is not None and (not isinstance(allowance, int) or allowance < 1):
            out.append(f"content/plans.json: {p.get('id')}: mentor_allowance must be null or a positive whole number")
        if p.get("unlimited") or "unlimited" in json.dumps(p.get("today", [])).lower():
            out.append(f"content/plans.json: {p.get('id')}: never promise unlimited AI")
        if a.get("sale") is True:
            if p.get("price_minor") in (None, 0) and p.get("id") not in ("free",):
                out.append(f"content/plans.json: {p.get('id')} is approved for sale without a price")
            if allowance is None and p.get("id") != "free":
                out.append(f"content/plans.json: {p.get('id')} is approved for sale, but its Mentor allowance is not set "
                           "(it must be explicit before anyone subscribes)")
            if p.get("gate"):
                out.append(f"content/plans.json: {p.get('id')} is approved for sale while its gate is open: {p['gate']}")
            if a.get("display") is not True:
                out.append(f"content/plans.json: {p.get('id')} is approved for sale but not for display")
        va = p.get("video_allowance", "missing")
        if va == "missing":
            out.append(f"content/plans.json: {p.get('id')}: video_allowance must be present (null until approved)")
        elif va is not None and (not isinstance(va, int) or isinstance(va, bool) or va < 0):
            out.append(f"content/plans.json: {p.get('id')}: video_allowance must be null or a whole number")
        per = p.get("video_allowance_per", "month")
        if per not in ("month", "account"):
            out.append(f"content/plans.json: {p.get('id')}: video_allowance_per must be month or account")
        if p.get("id") == "free" and va not in (0, "missing"):
            fd = (d.get("video") or {}).get("free_decision") or {}
            if fd.get("decided_by") != "founder" or fd.get("allowance") != va or fd.get("per") != per:
                out.append("content/plans.json: Free has no personalized videos (video_allowance 0) unless video.free_decision "
                           "records the founder's decision with the same allowance and period")
        if p.get("route") == "sponsored" and p.get("charges_learner") is not False:
            out.append(f"content/plans.json: {p.get('id')}: a sponsored learner is never charged")
    v = d.get("video") or {}
    if v.get("separate_from_text") is not True:
        out.append("content/plans.json: video.separate_from_text must be true (videos never use the text allowance)")
    vl = v.get("limits") or {}
    for k in VIDEO_POLICY_LIMITS:
        val = vl.get(k, "missing")
        if val is not None and (not isinstance(val, int) or val < 1):
            out.append(f"content/plans.json: video.limits.{k} must be null (the founder hasn't set it) or a positive whole number")
    if isinstance(vl.get("max_attempts"), int) and vl["max_attempts"] > 3:
        out.append("content/plans.json: video.limits.max_attempts is at most 3 (bounded retries)")
    ve = v.get("engineering") or {}
    for k in ("lease_seconds", "max_video_bytes"):
        if not isinstance(ve.get(k), int) or ve[k] < 1:
            out.append(f"content/plans.json: video.engineering.{k} must be a positive whole number")
    for k in ("daily_jobs", "monthly_jobs", "daily_cost_minor", "monthly_cost_minor", "provider_caps"):
        val = (v.get("budget") or {}).get(k, "missing")
        if val is not None and (not isinstance(val, int) or val < 1):
            out.append(f"content/plans.json: video.budget.{k} must be null (no rendering) or a positive whole number")
    if not isinstance(v.get("retention_days"), int) or not 1 <= v["retention_days"] <= 365:
        out.append("content/plans.json: video.retention_days must be 1 to 365")
    if "unlimited" in json.dumps(v).lower():
        out.append("content/plans.json: never promise unlimited videos")
    return out


VIDEO_POLICY_LIMITS = ("max_video_seconds", "render_timeout_seconds", "max_attempts", "jobs_per_account_per_day",
                       "concurrent_jobs_per_account", "concurrent_jobs_total")


def worker_json(d: Dict[str, Any], commerce: str) -> str:
    """worker/academy/plans.json: only what the server enforces, with the source's fingerprint."""
    raw = json.dumps(d, sort_keys=True, ensure_ascii=False).encode("utf-8")
    keep_plan = ("id", "name", "price_minor", "period", "mentor_allowance", "video_allowance", "video_allowance_per", "card_required", "eligibility", "route",
                 "charges_learner", "gate", "approvals", "keeps_after_allowance")
    m = d["mentor"]
    out = {
        "format": d["format"], "version": d["version"], "effective_from": d["effective_from"], "status": d.get("status"),
        "currency": d["currency"], "commerce": commerce,
        "sha256": hashlib.sha256(raw).hexdigest(),
        "mentor": {k: m[k] for k in ("warning_after", "reservation_minutes", "limits", "budget", "provider") if k in m}
                  | {"period": m["period"]["kind"], "zone": m["period"]["zone"], "rollover": m["period"]["rollover"]},
        "checkout": {k: v for k, v in d.get("checkout", {}).items() if not k.startswith("_")},
        "plans": [{k: p[k] for k in keep_plan if k in p} for p in d["plans"]],
    }
    v = d["video"]
    out["video"] = {"separate_from_text": v["separate_from_text"], "retention_days": v["retention_days"],
                    "sample_approved": (v.get("sample") or {}).get("approved") is True,
                    "limits": {k: x for k, x in v["limits"].items() if not k.startswith("_")},
                    "engineering": {k: x for k, x in v["engineering"].items() if not k.startswith("_")},
                    "free_decision": {k: x for k, x in (v.get("free_decision") or {}).items() if not k.startswith("_")} or None,
                    "budget": {k: x for k, x in v["budget"].items() if not k.startswith("_")}}
    out["mentor"]["limits"] = {k: v for k, v in out["mentor"]["limits"].items() if not k.startswith("_")}
    out["mentor"]["budget"] = {k: v for k, v in out["mentor"]["budget"].items() if not k.startswith("_")}
    if "provider" in out["mentor"]:
        out["mentor"]["provider"] = {k: v for k, v in out["mentor"]["provider"].items() if not k.startswith("_")}
    return json.dumps(out, indent=1, ensure_ascii=False) + "\n"


CONTRACT_PATH = ROOT / "docs" / "contracts" / "plan_policy.public.json"


def contract_json(d: Dict[str, Any]) -> str:
    """docs/contracts/plan_policy.public.json: the values the HQ checks its own plan_policy against, under HQ plan ids."""
    ids = d["hq_alignment"]["plan_ids"]
    m = d["mentor"]
    out = {"format": "autonuity-plan-policy-check/1", "website_version": d["version"],
           "hq_policy_version": d["hq_alignment"]["hq_policy_version"], "status": d.get("status"),
           "currency": d["currency"], "warning_after": m["warning_after"],
           "period": {"kind": m["period"]["kind"], "zone": m["period"]["zone"], "rollover": m["period"]["rollover"],
                      "renews_at": "00:00 local time in the zone, on the anchor day or the month's last day"},
           "budget_set": all(m["budget"].get(k) is not None for k in ("daily_requests", "monthly_requests", "daily_tokens", "monthly_tokens", "daily_cost_usd_cents", "monthly_cost_usd_cents")),
           "mentor_provider": ({"name": m["provider"]["name"], "model": m["provider"]["model"], "enabled": m["provider"]["enabled"],
                                "monthly_cost_usd_cents": m["budget"].get("monthly_cost_usd_cents")} if m.get("provider") else None),
           "plans": [{"hq_id": ids[p["id"]], "website_id": p["id"], "price_minor": p.get("price_minor"),
                      "period": p.get("period"), "mentor_allowance": p.get("mentor_allowance"),
                      "card_required": p.get("card_required", None), "sale_approved": (p.get("approvals") or {}).get("sale") is True}
                     for p in d["plans"]]}
    v = d["video"]
    out["video"] = {"unit": v["unit"], "separate_from_text": v["separate_from_text"],
                    "allowances": {ids[p["id"]]: p.get("video_allowance") for p in d["plans"]},
                    "allowance_per": {ids[p["id"]]: p.get("video_allowance_per", "month") for p in d["plans"]},
                    "free_decision": {k: x for k, x in (v.get("free_decision") or {}).items() if not k.startswith("_")} or None,
                    "sample": {"approved": (v.get("sample") or {}).get("approved") is True, "label": (v.get("sample") or {}).get("label")},
                    "job_states": ["queued", "generating", "rendering", "ready", "failed", "canceled"],
                    "never_counted": v.get("never_counted", []),
                    "limits": {k: v["limits"].get(k) for k in VIDEO_POLICY_LIMITS},
                    "limits_set": all(v["limits"].get(k) is not None for k in VIDEO_POLICY_LIMITS),
                    "budget": {k: x for k, x in v["budget"].items() if not k.startswith("_")},
                    "retention_days": v["retention_days"], "retention_status": v.get("retention_status")}
    return json.dumps(out, indent=1, ensure_ascii=False) + "\n"
