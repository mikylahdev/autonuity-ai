"""Mentor: Show Me How, the verified learning plans (content/tutorials/*.json): checked at every build, and copied for
the Academy's server.

Founder directive "Mentor: Show Me How" (Fri Dec 18, 2026; docs/36). One plan powers Explain it, Show me how and Walk
me through it. The build refuses a plan with a step that cites no source, a source that was never checked, an intake
answer that changes a step in a way that can't be resolved, text too long to read on screen, a long dash, or a
picture that isn't a conceptual diagram. It then resolves every combination of intake answers, so no learner can
reach a step with a missing word. worker/academy/tutorials.json is what the server reads.
"""
from __future__ import annotations

import hashlib
import itertools
import json
import re
from typing import Any, Dict, List

from .util import ROOT

SOURCE_DIR = ROOT / "content" / "tutorials"
WORKER_PATH = ROOT / "worker" / "academy" / "tutorials.json"
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
VISUALS = ("pause", "callback", "network", "flags", "report", "codeword")
STEP_FIELDS = ("title", "action", "why", "expected", "caution", "simpler", "sources", "visual")
PLACEHOLDER = re.compile(r"\{([a-z_]+)\}")
# Limits that keep every on-screen line legible at 1280x720 (the renderer also refuses text that overflows).
LIMITS = {"title": 52, "action": 300, "why": 240, "expected": 140, "caution": 160, "simpler": 80}
DASHES = (chr(0x2014), chr(0x2013))


def load() -> List[Dict[str, Any]]:
    return [json.loads(p.read_text(encoding="utf-8")) for p in sorted(SOURCE_DIR.glob("*.json"))]


def matches(when: Dict[str, str], context: Dict[str, str]) -> bool:
    return all(context.get(k) == v for k, v in when.items())


def resolve(t: Dict[str, Any], context: Dict[str, str]) -> List[Dict[str, Any]]:
    """The steps a learner with these answers sees: the same rules as worker/academy/tutorials.js resolvePlan."""
    phrases = {q["id"]: {o["id"]: o["phrase"] for o in q["options"]} for q in t["intake"]}
    words = {k: phrases[k][v] for k, v in context.items() if k in phrases}
    out = []
    for s in t["steps"]:
        if s.get("only_when") and not matches(s["only_when"], context):
            continue
        if s.get("skip_when") and matches(s["skip_when"], context):
            continue
        step = {k: s[k] for k in STEP_FIELDS if k in s}
        for v in s.get("variants", []):
            if matches(v["when"], context):
                step.update({k: v[k] for k in STEP_FIELDS if k in v})
        for k in ("title", "action", "why", "expected", "caution", "simpler"):
            if k in step:
                step[k] = PLACEHOLDER.sub(lambda m: words.get(m.group(1), m.group(0)), step[k])
        step["id"] = s["id"]
        out.append(step)
    return out


def problems(tutorials: List[Dict[str, Any]]) -> List[str]:
    out: List[str] = []
    ids = [t.get("id") for t in tutorials]
    if len(ids) != len(set(ids)):
        out.append("content/tutorials: tutorial ids repeat")
    for t in tutorials:
        where = f"content/tutorials/{t.get('id')}.json"
        if t.get("format") != "autonuity-tutorial/1":
            out.append(f"{where}: format must be autonuity-tutorial/1")
            continue
        for k in ("id", "version", "title", "question", "objective", "audience"):
            if not isinstance(t.get(k), str) or not t[k].strip():
                out.append(f"{where}: {k} is missing")
        if t.get("status") not in ("draft", "approved"):
            out.append(f"{where}: status is draft or approved")
        if t.get("status") == "approved" and (t.get("approvals") or {}).get("content") is not True:
            out.append(f"{where}: approved without the founder's content approval")
        if (t.get("visuals") or {}).get("kind") != "conceptual":
            out.append(f"{where}: only conceptual diagrams are supported (no third-party screen may be drawn or invented)")
        sources = t.get("sources") or {}
        for sid, s in sources.items():
            for k in ("publisher", "title", "url", "checked"):
                if not s.get(k):
                    out.append(f"{where}: source {sid} has no {k}")
            if s.get("checked") and not DATE.match(s["checked"]):
                out.append(f"{where}: source {sid}: checked must be a date")
            url = s.get("url", "")
            if not (url.startswith("https://") or (s.get("own") and url.startswith("/"))):
                out.append(f"{where}: source {sid}: an outside source needs an https address")
        intake = {q["id"]: {o["id"] for o in q.get("options", [])} for q in t.get("intake", [])}
        if not {"who", "channel", "stage", "pace"} <= set(intake):
            out.append(f"{where}: the intake needs who, channel, stage and pace")
        for q in t.get("intake", []):
            for o in q.get("options", []):
                if not o.get("label") or not o.get("phrase"):
                    out.append(f"{where}: intake {q['id']}.{o.get('id')} needs a label and a phrase")
        if not t.get("steps"):
            out.append(f"{where}: no steps")
        for s in t.get("steps", []):
            sw = f"{where}: step {s.get('id')}"
            for k in ("title", "action", "why", "expected", "simpler"):
                if not s.get(k):
                    out.append(f"{sw}: {k} is missing")
            for cond in [s.get("only_when"), s.get("skip_when")] + [v.get("when") for v in s.get("variants", [])]:
                for k, val in (cond or {}).items():
                    if k not in intake or val not in intake[k]:
                        out.append(f"{sw}: condition {k}={val} names no intake answer")
            for item in [s] + s.get("variants", []):
                for sid in item.get("sources", []):
                    if sid not in sources:
                        out.append(f"{sw}: cites an unknown source {sid}")
                if "sources" in item and not item["sources"]:
                    out.append(f"{sw}: a step must cite at least one source")
                vis = item.get("visual")
                if vis is not None and (vis.get("kind") not in VISUALS or not vis.get("words")
                                        or any(len(w) > 26 for w in vis["words"])):
                    out.append(f"{sw}: picture must be one of {', '.join(VISUALS)}, with words of 26 characters or fewer")
        text = json.dumps(t, ensure_ascii=False)
        for dash in DASHES:
            if dash in text:
                out.append(f"{where}: a long dash: use a comma, colon, full stop or parentheses")
                break
        # Every combination of answers must resolve to readable, cited steps with no missing word.
        try:
            keys = [k for k in ("who", "channel", "stage") if k in intake]
            for combo in itertools.product(*[sorted(intake[k]) for k in keys]):
                context = dict(zip(keys, combo))
                steps = resolve(t, context)
                if len(steps) < 3:
                    out.append(f"{where}: {context} resolves to fewer than 3 steps")
                for st in steps:
                    for k, limit in LIMITS.items():
                        if k in st and len(st[k]) > limit:
                            out.append(f"{where}: {context} step {st['id']}: {k} is longer than {limit} characters")
                        if k in st and PLACEHOLDER.search(st[k]):
                            out.append(f"{where}: {context} step {st['id']}: {k} has an unresolved word")
        except (KeyError, TypeError) as exc:
            out.append(f"{where}: the steps could not be resolved ({exc})")
    return sorted(set(out))


def worker_json(tutorials: List[Dict[str, Any]]) -> str:
    """worker/academy/tutorials.json: the plans as the server serves them, with each source file's fingerprint."""
    out = {"format": "autonuity-tutorials/1", "tutorials": []}
    for t in tutorials:
        raw = json.dumps(t, sort_keys=True, ensure_ascii=False).encode("utf-8")
        clean = {k: v for k, v in t.items() if not k.startswith("_")}
        clean["sha256"] = hashlib.sha256(raw).hexdigest()
        out["tutorials"].append(clean)
    return json.dumps(out, indent=1, ensure_ascii=False) + "\n"
