"""AUTONUITY Academy: the six programmes, in the shared curriculum format academy/1.0 (docs/19).

Founder directive, Dec 8, 2026 (V6 Full Build): six programmes (Kids, Junior, Youth, Foundations, Professional and
Senior) built in one shared educational engine, with real lessons, interactive practice, assessments, facilitator
verification and personalized certificates.

What this module does
- Reads content/academy/: academy.json (the rules every programme shares), one folder per programme
  (programme.md, module-1.md to module-6.md and, for Kids and Junior, final.md), and content/academy/secure/, the
  assessment banks and graded final tasks with their answer keys.
- Checks every package against the format, so a package that breaks it stops the build instead of reaching a learner.
- Writes the packages. They never contain a key: the secure banks go only to worker/academy/bank.json, which the server
  (Cloudflare Worker, or tools/academy_server.mjs locally) bundles. A build check confirms that no published file
  contains any secure item.
  Pay to begin (the founder, Dec 14, 2026: "they need to pay to begin any program"): with fees on, the lessons go only
  to worker/academy/lessons.json, which the server hands to a learner with a place, and the public file
  dist/academy/data/<programme>.json is an outline (titles, times and aims). A build check confirms that no published
  file contains a lesson's own words. With fees off, the public file is the whole package, as before.
- Renders the programme pages and, with fees off only, a readable version of every lesson that works without
  JavaScript.

The curriculum text is a draft written by the website team from the V6 specification, pending review by the HQ
curriculum team and independent experts. Every package says so, and launch_problems() blocks a public release until
the reviews are recorded.
"""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from . import markdown
from .util import CONTENT, ROOT, STATIC, esc, parse_front_matter, slugify, strip_tags

SPEC = "academy/1.0"
ACADEMY = CONTENT / "academy"
SECURE = ACADEMY / "secure"
BANK_PATH = ROOT / "worker" / "academy" / "bank.json"
ART_SPRITE = STATIC / "img" / "academy" / "art.svg"
TIERS = ("kids", "junior", "youth", "foundations", "professional", "senior")
ASSESSED = ("youth", "foundations", "professional", "senior")
SECTIONS = ("Learn", "Example", "Try it", "Check", "Remember")
TYPES = ("story", "song", "choice", "sort", "sequence", "scenario", "permissions", "queue", "inspect", "reflect",
         "checklist")
SCORED = ("choice", "sort", "sequence", "scenario", "permissions", "queue", "inspect")
QUALITIES = {"best": 1.0, "ok": 0.5, "unsafe": 0.0}
STATUSES = ("draft", "reviewed", "released")
# Written into the secure bank only. tools and build checks look for it in every published file.
CANARY = "nsa-secure-bank-never-publish"
LETTERS = "abcdefghij"


class AcademyError(ValueError):
    pass


_INLINE = markdown.Renderer()


def inline(text: str) -> str:
    """One line of curriculum text as safe HTML: escaped, with **bold**, *italic* and links."""
    return _INLINE.inline(str(text or "").strip())


def md(text: str) -> str:
    return markdown.render(text)[0] if text.strip() else ""


def slug(text: str) -> str:
    return slugify(text)


def plain(html: str) -> str:
    return re.sub(r"\s+", " ", strip_tags(html or "")).strip()


# ---------------------------------------------------------------------------------------------- activity DSL
ITEM = re.compile(r"^(?P<mark>[-*!]|\d+[.)])\s+(?P<rest>.*)$")
HEADER = re.compile(r"^(?P<key>[a-z][a-z_]*):\s*(?P<val>.*)$")
ART = re.compile(r"^\[(?P<art>[a-z0-9][a-z0-9+-]*)\]\s*(?P<text>.*)$")
SEP = re.compile(r"\s\|\s?|\s?\|\s")


def fields(text: str) -> List[str]:
    return [p.strip() for p in SEP.split(text)]


def art_and_text(text: str) -> Tuple[List[str], str]:
    m = ART.match(text.strip())
    if m:
        return [a for a in m.group("art").split("+") if a], m.group("text").strip()
    return [], text.strip()


def read_lines(lines: List[str], where: str) -> Tuple[Dict[str, List[str]], List[Tuple[str, str]]]:
    """Header lines ("key: value") then items ("- ...", "* ...", "! ...", "1. ..."); indented lines continue an item."""
    head: Dict[str, List[str]] = {}
    items: List[Tuple[str, str]] = []
    for raw in lines:
        if not raw.strip():
            continue
        line = raw.strip()
        m = ITEM.match(line)
        if m and not (raw.startswith("  ") and items):
            mark, rest = m.group("mark"), m.group("rest").strip()
            if mark in ("-", "*") and rest.startswith("! "):  # "- ! text" marks a critical line too
                mark, rest = "!", rest[2:].strip()
            items.append((mark, rest))
            continue
        h = HEADER.match(line)
        if h and not items:
            head.setdefault(h.group("key"), []).append(h.group("val").strip())
            continue
        if items:
            mark, rest = items[-1]
            items[-1] = (mark, rest + " " + line)
            continue
        raise AcademyError(f"{where}: cannot read this line: {line[:90]}")
    return head, items


class Head(dict):
    """An activity's header lines. It remembers which keys its builder read, so a key that no builder reads (a
    misspelling, or a setting of another activity type) stops the build instead of being dropped without a word."""

    def __init__(self, *args: Any) -> None:
        super().__init__(*args)
        self.read: set = set()

    def get(self, key: Any, default: Any = None) -> Any:
        self.read.add(key)
        return super().get(key, default)

    def __getitem__(self, key: Any) -> Any:
        self.read.add(key)
        return super().__getitem__(key)

    def __contains__(self, key: Any) -> bool:
        self.read.add(key)
        return super().__contains__(key)


def ensure_read(head: Head, what: str, where: str) -> None:
    """Stops the build if a header line was never read: its text would otherwise be lost without a word."""
    unread = sorted(k for k in dict.keys(head) if k not in head.read)
    if unread:
        raise AcademyError(f"{where}: {what} has no '{unread[0]}:' setting, so that line would be lost")


def one(head: Dict[str, List[str]], key: str, where: str, default: Optional[str] = None) -> str:
    values = head.get(key)
    if values:
        return values[-1]
    if default is None:
        raise AcademyError(f"{where}: needs a '{key}:' line")
    return default


def yes(head: Dict[str, List[str]], key: str) -> bool:
    return one(head, key, "", "no").lower() in ("yes", "true", "1")


def options_from(spec: str, where: str) -> List[Dict[str, Any]]:
    out = []
    for part in fields(spec):
        key, _, label = part.partition("=")
        if not key.strip() or not label.strip():
            raise AcademyError(f"{where}: write each choice as key = Label: {part!r}")
        art, label = art_and_text(label)
        out.append({"id": key.strip(), "label": inline(label), "art": art})
    return out


def common(kind: str, head: Dict[str, List[str]]) -> Dict[str, Any]:
    out: Dict[str, Any] = {"type": kind}
    for key in ("id", "title"):
        if head.get(key):
            out[key] = one(head, key, "")
    if head.get("module"):
        out["module"] = int(one(head, "module", ""))
    if head.get("art"):
        out["art"] = art_and_text("[" + one(head, "art", "") + "]")[0]
    out["critical"] = yes(head, "critical")
    if head.get("why"):  # the rationale: shown once an assessment question has been answered, never before
        out["why"] = inline(one(head, "why", ""))
    return out


def build_choice(head, items, where):
    a = common("choice", head)
    a["prompt"] = inline(one(head, "prompt", where))
    a["layout"] = one(head, "layout", where, "list")
    a["why"] = inline(one(head, "why", where, ""))
    a["options"] = []
    for i, (mark, rest) in enumerate(items):
        if mark not in "-*":
            raise AcademyError(f"{where}: choices start with '-' (not the answer) or '*' (an answer)")
        f = fields(rest)
        art, text = art_and_text(f[0])
        a["options"].append({"id": LETTERS[i], "text": inline(text), "art": art, "correct": mark == "*",
                             "feedback": inline(f[1]) if len(f) > 1 else ""})
    a["multi"] = sum(o["correct"] for o in a["options"]) > 1
    return a


def build_sort(head, items, where):
    a = common("sort", head)
    a["prompt"] = inline(one(head, "prompt", where))
    a["categories"] = options_from(one(head, "categories", where), where)
    a["sources"] = []
    for s in head.get("source", []):
        title, _, text = s.partition(" | ")
        a["sources"].append({"title": inline(title), "text": inline(text)})
    cats = {c["id"] for c in a["categories"]}
    a["items"] = []
    for i, (mark, rest) in enumerate(items):
        f = fields(rest)
        left, arrow, answer = f[0].rpartition("->")
        if not arrow:
            raise AcademyError(f"{where}: each item needs '-> category': {rest[:60]}")
        art, text = art_and_text(left)
        answers = [x.strip() for x in answer.split(",") if x.strip()]
        if not answers or not set(answers) <= cats:
            raise AcademyError(f"{where}: unknown category in {answer!r}")
        a["items"].append({"id": f"i{i + 1}", "text": inline(text), "art": art, "answer": answers,
                           "critical": mark == "!", "feedback": inline(f[1]) if len(f) > 1 else ""})
    return a


def build_sequence(head, items, where):
    a = common("sequence", head)
    a["prompt"] = inline(one(head, "prompt", where))
    a["explain"] = inline(one(head, "explain", where, ""))
    a["steps"] = []
    for i, (mark, rest) in enumerate(items):
        f = fields(rest)
        a["steps"].append({"id": f"s{i + 1}", "text": inline(f[0]), "note": inline(f[1]) if len(f) > 1 else ""})
    return a


def build_settings(kind, head, items, where):
    a = common(kind, head)
    a["prompt"] = inline(one(head, "prompt", where))
    a["agent"] = inline(one(head, "agent", where, ""))
    default = ("allow = Allow | ask = Ask me first | deny = Don't allow" if kind == "permissions"
               else "approve = Approve | review = Send for review | stop = Stop it")
    a["settings"] = options_from(one(head, "settings", where, default), where)
    ids = {s["id"] for s in a["settings"]}
    a["items"] = []
    for i, (mark, rest) in enumerate(items):
        f = fields(rest)
        if len(f) < 2:
            raise AcademyError(f"{where}: write each line as: text | accepted setting(s) | feedback")
        answers = [x.strip() for x in f[1].split(",") if x.strip()]
        if not answers or not set(answers) <= ids:
            raise AcademyError(f"{where}: unknown setting in {f[1]!r} (choose from {', '.join(sorted(ids))})")
        a["items"].append({"id": f"i{i + 1}", "text": inline(f[0]), "answer": answers, "critical": mark == "!",
                           "feedback": inline(f[2]) if len(f) > 2 else ""})
    return a


def build_inspect(head, items, where):
    a = common("inspect", head)
    a["prompt"] = inline(one(head, "prompt", where))
    a["view"] = one(head, "view", where, "list")
    a["columns"] = [inline(c) for c in fields(one(head, "columns", where, ""))] if head.get("columns") else []
    a["flag_label"] = inline(one(head, "flag_label", where, "Flag this"))
    a["items"] = []
    for i, (mark, rest) in enumerate(items):
        f = fields(rest)
        if len(f) < 3 or f[-2] not in ("flag", "ok"):
            raise AcademyError(f"{where}: write each line as: shown text (| more columns) | flag or ok | feedback")
        cells = [inline(c) for c in f[:-2]]
        if a["columns"] and len(cells) != len(a["columns"]):
            raise AcademyError(f"{where}: {len(cells)} cells but {len(a['columns'])} columns: {rest[:60]}")
        a["items"].append({"id": f"i{i + 1}", "cells": cells, "flag": f[-2] == "flag", "critical": mark == "!",
                           "feedback": inline(f[-1])})
    return a


def build_story(head, items, where):
    a = common("story", head)
    a["panels"] = []
    for mark, rest in items:
        art, text = art_and_text(rest)
        a["panels"].append({"art": art, "text": inline(text)})
    return a


NOTE = re.compile(r"^([A-G])(#|b)?([2-6])(?::(\d+(?:\.\d+)?))?$")
REST = re.compile(r"^-(?::(\d+(?:\.\d+)?))?$")
SEMITONES = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def build_song(head, items, where):
    a = common("song", head)
    a["tempo"] = int(one(head, "tempo", where, "96"))
    a["by"] = inline(one(head, "by", where, "Original song for AUTONUITY Academy"))
    a["lines"] = []
    for mark, rest in items:
        f = fields(rest)
        notes = []
        for tok in (f[1].split() if len(f) > 1 else []):
            m, r = NOTE.match(tok), REST.match(tok)
            if m:
                midi = 12 * (int(m.group(3)) + 1) + SEMITONES[m.group(1)] + {"#": 1, "b": -1}.get(m.group(2) or "", 0)
                notes.append([midi, float(m.group(4) or 1)])
            elif r:
                notes.append([None, float(r.group(1) or 1)])
            else:
                raise AcademyError(f"{where}: cannot read the note {tok!r} (write C4, F#4:2 or - for a rest)")
        a["lines"].append({"text": inline(f[0]), "notes": notes})
    return a


def build_reflect(head, items, where):
    a = common("reflect", head)
    a["prompt"] = inline(one(head, "prompt", where))
    a["hint"] = inline(one(head, "hint", where, ""))
    return a


def build_checklist(head, items, where):
    a = common("checklist", head)
    a["prompt"] = inline(one(head, "prompt", where))
    a["items"] = [{"id": f"i{i + 1}", "text": inline(rest), "recommended": mark == "*"}
                  for i, (mark, rest) in enumerate(items)]
    return a


def build_scenario(head_lines: List[str], node_blocks: List[Tuple[str, List[str]]], where: str) -> Dict[str, Any]:
    head = Head(read_lines(head_lines, where)[0])
    a = common("scenario", head)
    a["view"] = one(head, "view", where, "plain")
    a["intro"] = inline(one(head, "intro", where, ""))
    a["nodes"] = {}
    for nid, lines in node_blocks:
        here = f"{where}, node {nid}"
        raw, items = read_lines(lines, here)
        h = Head(raw)
        node: Dict[str, Any] = {
            "situation": [inline(s) for s in h.get("situation", [])],
            "art": art_and_text("[" + one(h, "art", here, "") + "]")[0] if h.get("art") else [],
            "say": [{"who": inline(w), "text": inline(t)} for w, _, t in (x.partition(" | ") for x in h.get("say", []))],
            "log": [dict(zip(("time", "actor", "text"), [inline(c) for c in fields(x)] + ["", "", ""])) for x in h.get("log", [])],
            "critical": yes(h, "critical"),
        }
        if h.get("end"):
            node["end"] = one(h, "end", here)
            node["outcome"] = inline(one(h, "outcome", here, ""))
            node["debrief"] = inline(one(h, "debrief", here, ""))
        else:
            node["question"] = inline(one(h, "question", here))
            node["choices"] = []
            for i, (mark, rest) in enumerate(items):
                f = fields(rest)
                if len(f) < 4 or f[0] not in QUALITIES:
                    raise AcademyError(f"{here}: write each choice as: best|ok|unsafe | text | feedback | next-node")
                node["choices"].append({"id": LETTERS[i], "quality": f[0], "text": inline(f[1]),
                                        "feedback": inline(f[2]), "next": f[3].lstrip("->").strip()})
        ensure_read(h, "a scenario node", here)
        a["nodes"][nid] = node
    if not node_blocks:
        raise AcademyError(f"{where}: a scenario needs nodes ('# node-id' lines)")
    a["start"] = one(head, "start", where, node_blocks[0][0])
    ensure_read(head, "a scenario activity", where)
    return a


BUILDERS = {"choice": build_choice, "sort": build_sort, "sequence": build_sequence, "story": build_story,
            "song": build_song, "reflect": build_reflect, "checklist": build_checklist,
            "permissions": lambda h, i, w: build_settings("permissions", h, i, w),
            "queue": lambda h, i, w: build_settings("queue", h, i, w), "inspect": build_inspect}


def parse_activity(kind: str, body: str, where: str) -> Dict[str, Any]:
    if kind not in TYPES:
        raise AcademyError(f"{where}: unknown activity type '{kind}' (use one of: {', '.join(TYPES)})")
    lines = body.splitlines()
    if kind == "scenario":
        head_lines: List[str] = []
        nodes: List[Tuple[str, List[str]]] = []
        for line in lines:
            if line.startswith("# "):
                nodes.append((line[2:].strip(), []))
            elif nodes:
                nodes[-1][1].append(line)
            else:
                head_lines.append(line)
        return build_scenario(head_lines, nodes, where)
    raw_head, items = read_lines(lines, where)
    head = Head(raw_head)
    activity = BUILDERS[kind](head, items, where)
    ensure_read(head, f"a {kind} activity", where)
    return activity


# ---------------------------------------------------------------------------------------------- units and files
def parse_parts(text: str, where: str) -> List[Dict[str, Any]]:
    """Markdown and fenced activities, in order. A fence's info string names the activity type."""
    parts: List[Dict[str, Any]] = []
    buf: List[str] = []
    fence: Optional[str] = None
    fbuf: List[str] = []
    count = 0

    def flush() -> None:
        body = "\n".join(buf).strip()
        buf.clear()
        if body:
            parts.append({"html": md(body)})

    for line in text.splitlines():
        if fence is None and line.startswith("```"):
            flush()
            fence = line[3:].strip()
            fbuf = []
            continue
        if fence is not None and line.startswith("```"):
            count += 1
            parts.append({"activity": parse_activity(fence, "\n".join(fbuf), f"{where}, activity {count}")})
            fence = None
            continue
        (fbuf if fence is not None else buf).append(line)
    if fence is not None:
        raise AcademyError(f"{where}: a ``` block is not closed")
    flush()
    return parts


def split_headings(text: str, level: str) -> List[Tuple[str, str]]:
    """[(heading, body)] for headings of one level, ignoring lines inside ``` fences. Text before the first is ('', ...)."""
    out: List[Tuple[str, List[str]]] = [("", [])]
    fenced = False
    for line in text.splitlines():
        if line.startswith("```"):
            fenced = not fenced
        if not fenced and line.startswith(level + " "):
            out.append((line[len(level) + 1:].strip(), []))
        else:
            out[-1][1].append(line)
    return [(h, "\n".join(b)) for h, b in out]


def take_meta(body: str, where: str) -> Tuple[Dict[str, Any], str]:
    lines = body.strip("\n").splitlines()
    while lines and not lines[0].strip():
        lines.pop(0)
    if not lines or not lines[0].strip().startswith("{"):
        raise AcademyError(f"{where}: the line after the heading must be its JSON details, like {{\"id\": \"...\"}}")
    try:
        meta = json.loads(lines[0])
    except json.JSONDecodeError as exc:
        raise AcademyError(f"{where}: its JSON details do not parse ({exc})") from exc
    return meta, "\n".join(lines[1:])


def parse_unit(kind: str, title: str, body: str, where: str) -> Dict[str, Any]:
    meta, rest = take_meta(body, where)
    unit: Dict[str, Any] = {"kind": kind, "title": title, **meta}
    chunks = split_headings(rest, "###")
    unit["intro"] = parse_parts(chunks[0][1], f"{where}, intro")
    unit["sections"] = [{"name": name, "parts": parse_parts(text, f"{where}, {name}")} for name, text in chunks[1:]]
    return unit


def parse_module(path: Path) -> Dict[str, Any]:
    where = str(path.relative_to(ROOT))
    meta, body = parse_front_matter(path.read_text(encoding="utf-8"), where)
    module = dict(meta)
    module["lessons"], module["practice"] = [], None
    for heading, text in split_headings(body, "##")[1:]:
        kind, _, title = heading.partition(":")
        unit = parse_unit(kind.strip().lower(), title.strip(), text, f"{where}, {heading}")
        if unit["kind"] == "lesson":
            module["lessons"].append(unit)
        elif unit["kind"] == "practice":
            if module["practice"]:
                raise AcademyError(f"{where}: one practice task per module")
            module["practice"] = unit
        else:
            raise AcademyError(f"{where}: headings at this level are '## Lesson: …' or '## Practice: …'")
    return module


def parse_programme_file(path: Path) -> Dict[str, Any]:
    where = str(path.relative_to(ROOT))
    meta, body = parse_front_matter(path.read_text(encoding="utf-8"), where)
    meta["pages"] = [{"title": h, "id": slug(h), "html": md(t), "md": t.strip()}
                     for h, t in split_headings(body, "##")[1:]]
    return meta


def parse_final(path: Path) -> Dict[str, Any]:
    where = str(path.relative_to(ROOT))
    meta, body = parse_front_matter(path.read_text(encoding="utf-8"), where)
    chunks = split_headings(body, "###")
    return {"kind": "final", **meta, "intro": parse_parts(chunks[0][1], f"{where}, intro"),
            "sections": [{"name": n, "parts": parse_parts(t, f"{where}, {n}")} for n, t in chunks[1:]]}


def parse_secure(path: Path) -> Dict[str, Any]:
    where = str(path.relative_to(ROOT))
    meta, body = parse_front_matter(path.read_text(encoding="utf-8"), where)
    out: Dict[str, Any] = {"meta": meta, "baseline": [], "forms": {}, "task": None}
    for heading, text in split_headings(body, "##")[1:]:
        acts = [p["activity"] for p in parse_parts(text, f"{where}, {heading}") if "activity" in p]
        if heading == "Baseline":
            out["baseline"] = acts
        elif heading.startswith("Final "):
            out["forms"][heading[6:].strip()] = acts
        elif heading == "Task":
            tmeta, rest = take_meta(text, f"{where}, Task")
            stages = []
            for name, stext in split_headings(rest, "###")[1:]:
                parts = parse_parts(stext, f"{where}, Task, {name}")
                act = [p["activity"] for p in parts if "activity" in p]
                if len(act) != 1:
                    raise AcademyError(f"{where}, Task, {name}: each stage holds exactly one activity")
                # The stage's own text, then any introduction the activity carries: both, once (a scenario's empty
                # introduction used to replace the stage's text).
                own = act[0].get("intro") or ""
                if own and not own.lstrip().startswith("<"):
                    own = f"<p>{own}</p>"
                stage = {"title": name, **act[0], "intro": "".join(p.get("html", "") for p in parts) + own}
                stage["id"] = act[0].get("id") or f"{tmeta.get('id', 'task')}-s{len(stages) + 1}"
                stages.append(stage)
            out["task"] = {**tmeta, "stages": stages}
        else:
            raise AcademyError(f"{where}: unknown section '## {heading}' (Baseline, Final A, Final B, Task)")
    return out


# ---------------------------------------------------------------------------------------------- loading
def art_names() -> set:
    if not ART_SPRITE.exists():
        return set()
    return set(re.findall(r'<symbol id="([a-z0-9-]+)"', ART_SPRITE.read_text(encoding="utf-8")))


def load(used: Optional[set] = None) -> Dict[str, Any]:
    """Everything under content/academy/, parsed. Raises AcademyError on anything it cannot read."""
    config_path = ACADEMY / "academy.json"
    config = json.loads(config_path.read_text(encoding="utf-8"))
    programmes: Dict[str, Dict[str, Any]] = {}
    for tier in config["order"]:
        folder = ACADEMY / tier
        if not (folder / "programme.md").exists():
            continue
        prog = parse_programme_file(folder / "programme.md")
        modules = [parse_module(p) for p in sorted(folder.glob("module-*.md"), key=lambda p: int(p.stem.split("-")[1]))]
        final = parse_final(folder / "final.md") if (folder / "final.md").exists() else None
        secure = parse_secure(SECURE / f"{tier}.md") if (SECURE / f"{tier}.md").exists() else None
        programmes[tier] = {"programme": prog, "modules": modules, "final": final, "secure": secure}
        apply_timing(tier, programmes[tier], config)
        if used is not None:
            for p in [folder / "programme.md", *folder.glob("module-*.md"), folder / "final.md", SECURE / f"{tier}.md"]:
                if p.exists():
                    used.add(str(p.relative_to(ROOT)))
    if used is not None:
        used.add(str(config_path.relative_to(ROOT)))
    # Where "Find my programme" suggests beginning in each programme (Round 2 revised review, Dec 15, 2026; docs/27).
    placement_path = ACADEMY / "placement.json"
    placement = json.loads(placement_path.read_text(encoding="utf-8")) if placement_path.exists() else {}
    if used is not None and placement_path.exists():
        used.add(str(placement_path.relative_to(ROOT)))
    return {"config": config, "programmes": programmes, "placement": placement}


PLACEMENT_SKILLS = ["verification", "privacy", "permissions", "oversight"]


def placement_problems(data: Dict[str, Any]) -> List[str]:
    """content/academy/placement.json: every programme names a real lesson or practice activity for each start."""
    out: List[str] = []
    where = "content/academy/placement.json"
    pl = data.get("placement") or {}
    if not pl:
        return [f"{where} is missing: Find my programme needs it to suggest a first activity"]
    if pl.get("order") != PLACEMENT_SKILLS:
        out.append(f"{where}: order must be {PLACEMENT_SKILLS}")
    kinds = ["intro", *PLACEMENT_SKILLS, "challenge"]
    for k in kinds:
        if not (pl.get("names") or {}).get(k):
            out.append(f"{where}: names.{k} is missing")
    for tier, pkg in data["programmes"].items():
        starts = (pl.get("programmes") or {}).get(tier)
        if not starts:
            out.append(f"{where}: no starts for {tier}")
            continue
        units = {u["id"] for m in pkg["modules"] for u in [*m["lessons"], *([m["practice"]] if m.get("practice") else [])]}
        for k in kinds:
            s = starts.get(k) or {}
            if s.get("unit") not in units:
                out.append(f"{where}: {tier}.{k} must name one of {tier}'s lessons or practice activities")
            elif k != "intro" and not s.get("practise"):
                out.append(f"{where}: {tier}.{k} needs 'practise' (it finishes \"Now practise ...\")")
        if (starts.get("intro") or {}).get("unit") != pkg["modules"][0]["lessons"][0]["id"]:
            out.append(f"{where}: {tier}.intro must be the programme's first lesson")
    return out


def length_report(data: Dict[str, Any]) -> List[str]:
    """Where the right answer falls by length in the graded forms, as information for the curriculum review (Round 2
    revised review, Dec 15, 2026; docs/27). No quota: a cue is any rank the right answer takes far more often than the
    others, and only a person can judge whether the alternatives are still credible. Counts only, never an item."""
    ranks = {"longest": 0, "second-longest": 0, "shorter": 0}
    total = 0
    for pkg in data["programmes"].values():
        for items in ((pkg.get("secure") or {}).get("forms") or {}).values():
            for i in items:
                if i.get("type") != "choice" or sum(1 for o in i["options"] if o["correct"]) != 1:
                    continue
                sizes = [len(plain(o["text"])) for o in i["options"]]
                right = next(len(plain(o["text"])) for o in i["options"] if o["correct"])
                if sizes.count(right) != 1:
                    continue
                total += 1
                order = sorted(set(sizes), reverse=True)
                ranks["longest" if order.index(right) == 0 else "second-longest" if order.index(right) == 1 else "shorter"] += 1
    if not total:
        return []
    top = max(ranks, key=ranks.get)
    return [f"AUTONUITY Academy exams: by length, the right answer is uniquely the {top} option in {ranks[top]} of {total} "
            f"single-answer questions (longest {ranks['longest']}, second-longest {ranks['second-longest']}, shorter "
            f"{ranks['shorter']}). A learner who guesses by length gains from any rank this common: the curriculum review "
            "should vary it while keeping every alternative credible (docs/27)"]


# A certificate that says someone can make or set up something on their own needs to see them do it (Round 2 revised
# review, Dec 15, 2026): words that claim production, matched in the statements printed on certificates.
PRODUCTION_CLAIM = re.compile(r"\b(produc(e|es|ing)|build(s|ing)?|writ(e|es|ing)|configur(e|es|ing)|develop(s|ing)?|programm(e|es|ing) (an|a) )\b", re.I)


def longest_is_correct(item: Dict[str, Any]) -> bool:
    """Is the one correct option strictly longer than every other option, in plain text?"""
    sizes = [(len(plain(o["text"])), bool(o["correct"])) for o in item["options"]]
    right = [n for n, c in sizes if c]
    wrong = [n for n, c in sizes if not c]
    return len(right) == 1 and bool(wrong) and right[0] > max(wrong)


def about_time(minutes: int) -> str:
    """'About 2 hours', 'About 3 hours 40 minutes': rounded to 5 minutes, since these are estimates."""
    m = int(5 * round(minutes / 5))
    h, r = divmod(m, 60)
    if not h:
        return f"About {m} minutes"
    hours = f"{h} hour{'s' if h != 1 else ''}"
    return f"About {hours}" if not r else f"About {hours} {r} minutes"


def apply_timing(tier: str, pkg: Dict[str, Any], config: Dict[str, Any]) -> None:
    """Every time on the site comes from one source, the minutes of each lesson, practice and final task (review of
    Dec 14, 2026). The programme's duration and each module's minutes are computed here, never written by hand."""
    if "duration" in pkg["programme"]:
        raise AcademyError(f"content/academy/{tier}/programme.md: remove 'duration': it is computed from the lesson files")
    for m in pkg["modules"]:
        m["minutes"] = sum(u.get("minutes") or 0 for u in m["lessons"]) + ((m.get("practice") or {}).get("minutes") or 0)
    final = (pkg.get("final") or {}).get("minutes") or (((pkg.get("secure") or {}).get("task") or {}).get("minutes")) or 0
    lessons = sum(u.get("minutes") or 0 for m in pkg["modules"] for u in m["lessons"])
    practice = sum((m.get("practice") or {}).get("minutes") or 0 for m in pkg["modules"])
    total = lessons + practice + final
    timing = config.get("timing", {})
    plus = timing.get("plus", {}).get(tier)
    p = pkg["programme"]
    p["minutes"] = total
    p["timing"] = {"lessons": lessons, "practice": practice, "final": final, "total": total, "provisional": True,
                   "note": timing.get("note", "")}
    p["duration"] = about_time(total) + (f", plus {plus}" if plus else "")


# ---------------------------------------------------------------------------------------------- checking
def activities_of(unit: Optional[Dict[str, Any]]) -> List[Dict[str, Any]]:
    if not unit:
        return []
    parts = list(unit.get("intro", []))
    for s in unit.get("sections", []):
        parts += s["parts"]
    return [p["activity"] for p in parts if "activity" in p]


def check_activity(a: Dict[str, Any], where: str, arts: set, graded: bool, out: List[str]) -> None:
    kind = a["type"]
    for name in a.get("art", []):
        if arts and name not in arts:
            out.append(f"{where}: unknown illustration '{name}' (static/img/academy/art.svg)")
    if kind == "choice":
        if not 2 <= len(a["options"]) <= 6:
            out.append(f"{where}: a choice needs 2 to 6 options")
        if not any(o["correct"] for o in a["options"]):
            out.append(f"{where}: a choice needs at least one answer marked '*'")
        if graded and not a["why"]:
            out.append(f"{where}: an assessment question needs 'why:' (the rationale shown after it is scored)")
        if not graded and not all(o["feedback"] for o in a["options"]):
            out.append(f"{where}: every option needs feedback (text | feedback)")
        for o in a["options"]:
            for name in o["art"]:
                if arts and name not in arts:
                    out.append(f"{where}: unknown illustration '{name}'")
    elif kind == "sort":
        if not 2 <= len(a["categories"]) <= 4 or len(a["items"]) < 2:
            out.append(f"{where}: a sort needs 2 to 4 categories and at least 2 items")
        if not graded and not all(i["feedback"] for i in a["items"]):
            out.append(f"{where}: every sort item needs feedback")
    elif kind == "sequence":
        if len(a["steps"]) < 3:
            out.append(f"{where}: a sequence needs at least 3 steps")
    elif kind in ("permissions", "queue", "inspect"):
        if len(a["items"]) < 3:
            out.append(f"{where}: needs at least 3 lines")
        if not all(i["feedback"] for i in a["items"]):
            out.append(f"{where}: every line needs feedback")
        if kind == "inspect" and not any(i["flag"] for i in a["items"]):
            out.append(f"{where}: at least one line must be a problem to flag")
    elif kind == "story":
        if not a["panels"]:
            out.append(f"{where}: a story needs panels")
    elif kind == "song":
        if not a.get("title") or not a["lines"] or not all(l["notes"] for l in a["lines"]):
            out.append(f"{where}: a song needs a title and notes for every line")
    elif kind == "checklist":
        if len(a["items"]) < 3:
            out.append(f"{where}: a checklist needs at least 3 items")
    elif kind == "scenario":
        nodes = a["nodes"]
        if a["start"] not in nodes:
            out.append(f"{where}: start node '{a['start']}' is missing")
        reachable, todo = set(), [a["start"]]
        while todo:
            nid = todo.pop()
            if nid in reachable or nid not in nodes:
                continue
            reachable.add(nid)
            node = nodes[nid]
            if node.get("end"):
                if not node.get("debrief"):
                    out.append(f"{where}, {nid}: an ending needs 'debrief:'")
                if node["end"] not in ("good", "mixed", "bad"):
                    out.append(f"{where}, {nid}: 'end:' is good, mixed or bad")
                continue
            if not node["situation"] and not node["say"] and not node["log"]:
                out.append(f"{where}, {nid}: needs a situation, messages or log lines")
            if not 2 <= len(node["choices"]) <= 4:
                out.append(f"{where}, {nid}: needs 2 to 4 choices")
            if not any(c["quality"] == "best" for c in node["choices"]):
                out.append(f"{where}, {nid}: needs at least one 'best' choice")
            for c in node["choices"]:
                if not c["feedback"]:
                    out.append(f"{where}, {nid}: choice {c['id']} has no feedback")
                if c["next"] not in nodes:
                    out.append(f"{where}, {nid}: choice {c['id']} leads to a missing node '{c['next']}'")
                todo.append(c["next"])
        for nid in nodes:
            if nid not in reachable:
                out.append(f"{where}: node '{nid}' can never be reached")
        if not any(nodes[n].get("end") for n in reachable if n in nodes):
            out.append(f"{where}: no ending can be reached")
        check_scenario_outcomes(a, where, out)


def scenario_endings(nodes: Dict[str, Any], start: str) -> set:
    """Every kind of ending ("good", "mixed", "bad") that can still be reached from a node."""
    seen, todo, found = set(), [start], set()
    while todo:
        nid = todo.pop()
        if nid in seen or nid not in nodes:
            continue
        seen.add(nid)
        node = nodes[nid]
        if node.get("end"):
            found.add(node["end"])
            continue
        todo.extend(c["next"] for c in node["choices"])
    return found


def check_scenario_outcomes(a: Dict[str, Any], where: str, out: List[str]) -> None:
    """The labels must agree with where a choice leads (review of Dec 14, 2026: three choices labelled "ok" could only
    end in harm, and a learner who chose them passed at 90%). Recoverable hesitation stays allowed: an "ok" choice may
    lead to a node where the learner can still choose safely, as in Senior's call (ask a question, then hang up)."""
    nodes = a["nodes"]
    if "good" not in scenario_endings(nodes, a["start"]):
        out.append(f"{where}: no good ending can be reached")
    for nid, node in nodes.items():
        if node.get("end"):
            continue
        for c in node["choices"]:
            if c["next"] not in nodes:
                continue
            ends = scenario_endings(nodes, c["next"])
            label = f'{where}, {nid}: choice {c["id"]} ("{plain(c["text"])[:60]}")'
            if ends == {"bad"} and c["quality"] != "unsafe":
                out.append(f"{label} can only end in harm, so it must be labelled unsafe, not {c['quality']}")
            if nodes[c["next"]].get("end") == "good" and c["quality"] == "unsafe":
                out.append(f"{label} is labelled unsafe but leads straight to a good ending")
            if c["quality"] == "best" and "good" not in ends:
                out.append(f"{label} is labelled best but can't reach a good ending")


VERIFICATION_ITEMS = {"picture-prompts": "prompts", "rubric": "criteria", "support": "statements"}
RUBRIC_LEVELS = ("beginning", "developing", "secure")


def check_verification(p: Dict[str, Any], rule: Dict[str, Any], where: str, arts: set, out: List[str]) -> None:
    """A route that ends in an adult's confirmation needs the programme's own checklist for it: the picture prompts
    (Kids), the rubric (Junior) or the support statements (Senior). The server accepts a confirmation only when every
    line of this checklist is met (worker/academy/scoring.js, attestationMet)."""
    kinds = sorted({r["attestation"] for r in rule.get("routes", []) if r.get("attestation")})
    v = p.get("verification")
    if not kinds:
        if v:
            out.append(f"{where}: 'verification' is set, but no credential route uses an adult's confirmation")
        return
    if not isinstance(v, dict) or v.get("kind") not in kinds:
        out.append(f"{where}: needs \"verification\" with kind {' or '.join(kinds)} (the adult's checklist)")
        return
    key = VERIFICATION_ITEMS[v["kind"]]
    items = v.get(key) or []
    if len(items) < 3:
        out.append(f"{where}: verification needs at least 3 {key}")
    ids = [i.get("id") for i in items]
    if not all(ids) or len(set(ids)) != len(ids) or not all(i.get("text") for i in items):
        out.append(f"{where}: every verification item needs its own id and a text")
    if v["kind"] == "rubric" and v.get("minimum", "developing") not in RUBRIC_LEVELS:
        out.append(f"{where}: the rubric minimum is one of {', '.join(RUBRIC_LEVELS)}")
    for i in items:
        for name in i.get("art", []):
            if arts and name not in arts:
                out.append(f"{where}: unknown illustration '{name}'")


PLACEHOLDER_WORDS = re.compile(r"\b(lorem|ipsum|todo|tbd|tbc|placeholder|coming soon|xxx)\b", re.I)


def problems(data: Dict[str, Any], resources: Optional[set] = None) -> List[str]:
    """Everything that breaks academy/1.0. An empty list means every package can be shown to learners.
    `resources`: the site's resource ids; evidence references must point to one of them (no invented citations)."""
    out: List[str] = []
    config = data["config"]
    if config.get("spec") != SPEC:
        out.append(f"content/academy/academy.json: spec must be \"{SPEC}\"")
    arts = art_names()
    if not arts:
        out.append("static/img/academy/art.svg is missing: the programmes' illustrations come from it")
    for tier in config["order"]:
        if tier not in data["programmes"]:
            out.append(f"AUTONUITY Academy: the {tier} programme has no content (content/academy/{tier}/)")
    out.extend(placement_problems(data))
    for tier, pkg in data["programmes"].items():
        p, here = pkg["programme"], f"content/academy/{tier}"
        for kind, text in (p.get("statement") or {}).items():
            if isinstance(text, str) and PRODUCTION_CLAIM.search(text):
                out.append(f"{here}/programme.md: the {kind} statement claims a production skill (\"{PRODUCTION_CLAIM.search(text).group(0)}\"); "
                           "a certificate may say that only when its requirements include an observable work sample (docs/27)")
        for key in ("id", "title", "short", "audience", "ages", "session", "focus", "method",
                    "objectives", "version", "status", "credential", "summary"):
            if not p.get(key):
                out.append(f"{here}/programme.md: missing '{key}'")
        if p.get("id") != tier:
            out.append(f"{here}/programme.md: id must be '{tier}'")
        if p.get("status") not in STATUSES:
            out.append(f"{here}/programme.md: status must be one of {', '.join(STATUSES)}")
        if tier not in config.get("credentials", {}):
            out.append(f"content/academy/academy.json: no credential rule for {tier}")
        check_verification(p, config.get("credentials", {}).get(tier, {}), f"{here}/programme.md", arts, out)
        if resources is not None:
            refs = list(p.get("evidence", [])) + [e for m in pkg["modules"] for u in m["lessons"] for e in u.get("evidence", [])]
            for ref in refs:
                if ref not in resources:
                    out.append(f"{here}: evidence '{ref}' is not one of the site's resources (content/resources/)")
        ids: List[str] = []
        mods = pkg["modules"]
        if len(mods) != 6:
            out.append(f"{here}: needs 6 modules (found {len(mods)})")
        for n, m in enumerate(mods, 1):
            mw = f"{here}/module-{n}.md"
            if m.get("number") != n or not m.get("id") or not m.get("title") or not m.get("objective"):
                out.append(f"{mw}: needs number {n}, an id, a title and an objective")
            ids.append(m.get("id", ""))
            if len(m["lessons"]) < 2:
                out.append(f"{mw}: needs at least 2 lessons (found {len(m['lessons'])})")
            for lesson in m["lessons"]:
                lw = f"{mw}, lesson {lesson.get('id')}"
                ids.append(lesson.get("id", ""))
                if not lesson.get("id") or not lesson.get("minutes") or not lesson.get("objectives"):
                    out.append(f"{lw}: needs an id, minutes and objectives")
                names = [s["name"] for s in lesson["sections"]]
                if names != list(SECTIONS):
                    out.append(f"{lw}: sections must be {', '.join(SECTIONS)} in that order (found {', '.join(names)})")
                for s in lesson["sections"]:
                    if not s["parts"]:
                        out.append(f"{lw}: the {s['name']} section is empty")
                    if s["name"] == "Try it" and not any("activity" in x for x in s["parts"]):
                        out.append(f"{lw}: 'Try it' needs an activity (the learner's action, with feedback)")
                    if s["name"] == "Check" and not any("activity" in x and x["activity"]["type"] in SCORED
                                                        for x in s["parts"]):
                        out.append(f"{lw}: 'Check' needs a question or a sort")
            if not m.get("practice"):
                out.append(f"{mw}: needs a '## Practice:' task")
            else:
                ids.append(m["practice"].get("id", ""))
                if not activities_of(m["practice"]):
                    out.append(f"{mw}: the practice task needs an activity")
            for unit in m["lessons"] + ([m["practice"]] if m.get("practice") else []):
                for k, act in enumerate(activities_of(unit), 1):
                    check_activity(act, f"{mw}, {unit.get('id')}, activity {k}", arts, False, out)
        sec = pkg["secure"]
        if pkg["final"]:
            ids.append(pkg["final"].get("id", ""))
            if not activities_of(pkg["final"]):
                out.append(f"{here}/final.md: the final task needs activities")
            for k, act in enumerate(activities_of(pkg["final"]), 1):
                check_activity(act, f"{here}/final.md, activity {k}", arts, False, out)
        if tier in ASSESSED:
            sw = f"content/academy/secure/{tier}.md"
            if not sec:
                out.append(f"{sw}: missing (the assessment bank and graded final task)")
            else:
                if len(sec["baseline"]) < 6:
                    out.append(f"{sw}: the baseline needs at least 6 questions")
                if sorted(sec["forms"]) != ["A", "B"]:
                    out.append(f"{sw}: needs '## Final A' and '## Final B' (equivalent forms for free retakes)")
                bank_ids: List[str] = []
                for name, items in [("Baseline", sec["baseline"])] + [(f"Final {k}", v) for k, v in sec["forms"].items()]:
                    if name != "Baseline":
                        if len(items) < 10:
                            out.append(f"{sw}, {name}: needs at least 10 questions")
                        if sum(1 for i in items if i.get("critical")) < 3:
                            out.append(f"{sw}, {name}: needs at least 3 critical safety questions")
                        if {i.get("module") for i in items} != set(range(1, 7)):
                            out.append(f"{sw}, {name}: every module (1 to 6) needs at least one question")
                    for i in items:
                        if not i.get("id") or not i.get("module"):
                            out.append(f"{sw}, {name}: every question needs 'id:' and 'module:'")
                        if i["type"] not in SCORED:
                            out.append(f"{sw}, {name}, {i.get('id')}: assessment questions are choice, sort, "
                                       "sequence, permissions, queue, inspect or scenario")
                        bank_ids.append(i.get("id", ""))
                        check_activity(i, f"{sw}, {name}, {i.get('id')}", arts, True, out)
                        if i["type"] == "scenario":
                            # A fresh case in the exam (review of Dec 14, 2026). Its rationale is the feedback on every
                            # choice and the debrief on every ending (check_activity), shown after it is scored.
                            if not i.get("critical"):
                                out.append(f"{sw}, {name}, {i.get('id')}: a scenario in an exam is a safety decision: "
                                           "mark it 'critical: yes'")
                            continue
                        lines = i.get("items") or i.get("options") or []
                        if not (i.get("why") or i.get("explain") or (lines and all(x.get("feedback") for x in lines))):
                            out.append(f"{sw}, {name}, {i.get('id')}: needs a rationale ('why:'), shown once it is "
                                       "answered, or feedback on every line")
                    # The right answer mustn't give itself away by length (review of Dec 14, 2026: it was the longest
                    # option in 45 of 49 single-answer questions).
                    singles = [i for i in items if i["type"] == "choice" and sum(1 for o in i["options"] if o["correct"]) == 1]
                    longest = [i for i in singles if longest_is_correct(i)]
                    if singles and len(longest) * 4 > len(singles):
                        out.append(f"{sw}, {name}: the right answer is the longest option in {len(longest)} of "
                                   f"{len(singles)} single-answer questions ({', '.join(i.get('id', '?') for i in longest)}); "
                                   "give the other options similar length and a realistic trade-off")
                if len(set(bank_ids)) != len(bank_ids):
                    out.append(f"{sw}: two questions share an id (baseline and final forms use different questions)")
                task = sec.get("task")
                if not task or not task.get("id") or not task.get("title") or not task.get("summary"):
                    out.append(f"{sw}: needs a '## Task' with id, title and summary")
                else:
                    ids.append(task["id"])
                    if len(task["stages"]) < 3:
                        out.append(f"{sw}, Task: needs at least 3 stages")
                    if not any(s.get("critical") or any(i.get("critical") for i in s.get("items", []))
                               or any(n.get("critical") for n in s.get("nodes", {}).values()) for s in task["stages"]):
                        out.append(f"{sw}, Task: needs at least one critical decision")
                    for s in task["stages"]:
                        if s["type"] not in SCORED:
                            out.append(f"{sw}, Task, {s['title']}: a graded stage must be scored ({', '.join(SCORED)})")
                        check_activity(s, f"{sw}, Task, {s['title']}", arts, True, out)
        elif not pkg["final"]:
            out.append(f"{here}/final.md: missing (the programme's final applied task)")
        dupes = {i for i in ids if ids.count(i) > 1}
        if dupes:
            out.append(f"{here}: ids used twice: {', '.join(sorted(dupes))}")
        text = json.dumps(public_package(config, pkg), ensure_ascii=False)
        for m in PLACEHOLDER_WORDS.finditer(plain(text)):
            out.append(f"{here}: placeholder wording is never published as a lesson: …{plain(text)[max(0, m.start() - 40):m.end() + 40]}…")
    return out


def launch_problems(data: Dict[str, Any]) -> List[str]:
    """Before any programme reaches the public: reviewed content, recorded reviews and an approved signature."""
    out = []
    for tier, pkg in data["programmes"].items():
        p = pkg["programme"]
        if p.get("status") != "released":
            out.append(f"AUTONUITY Academy {p.get('title', tier)} is a {p.get('status')}: it needs the HQ curriculum "
                       "review and independent expert review before release (content/academy, docs/19)")
        reviews = p.get("review") or {}
        # Privacy joined the list after the review of Dec 14, 2026: no programme reaches learners before an independent
        # privacy review is recorded here, as well as the safeguarding review (docs/25). Only the founder records them.
        for kind in ("curriculum", "technical", "ethics", "accessibility", "safeguarding", "privacy"):
            if not reviews.get(kind):
                out.append(f"AUTONUITY Academy {p.get('title', tier)}: no recorded {kind} review")
    sig = data["config"].get("certificate", {}).get("signature")
    if not sig or not (STATIC / sig.lstrip("/").replace("static/", "", 1)).exists():
        out.append("AUTONUITY Academy certificates have no approved founder signature yet (academy.json "
                   "certificate.signature): the slot stays blank until the founder supplies and approves one")
    return out


# ---------------------------------------------------------------------------------------------- outputs
def strip_keys(a: Dict[str, Any]) -> Dict[str, Any]:
    """An activity as a graded attempt shows it: no answers, qualities, feedback or rationale."""
    b = json.loads(json.dumps(a))
    b.pop("why", None)
    b.pop("explain", None)
    for o in b.get("options", []):
        o.pop("correct", None)
        o.pop("feedback", None)
    for i in b.get("items", []):
        for k in ("answer", "flag", "feedback", "critical"):
            i.pop(k, None)
    for s in b.get("steps", []):
        s.pop("note", None)
    if b["type"] == "sequence":
        b["steps"] = sorted(b["steps"], key=lambda s: hashlib.sha256((b.get("id", "") + s["id"]).encode()).hexdigest())
    for node in b.get("nodes", {}).values():
        node.pop("debrief", None)
        node.pop("outcome", None)
        node.pop("critical", None)
        if node.get("end"):
            node["end"] = True
        for c in node.get("choices", []):
            c.pop("quality", None)
            c.pop("feedback", None)
    if "critical" in b:
        b.pop("critical")
    return b


CREDENTIAL_TITLE = {"achievement": "Certificate of Achievement", "completion": "Certificate of Completion"}


def credential_sentences(config: Dict[str, Any], tier: str) -> List[str]:
    """What each route to this programme's certificate asks, written from the route's own rules and thresholds.

    The review of Dec 14, 2026 found three hand-written versions that disagreed (a receipt promised a Certificate of
    Completion for a programme that awards Achievement). Every page, the order summary and the receipt now use these
    sentences, and nothing else describes a credential (docs/25)."""
    rule = config["credentials"][tier]
    th = config["thresholds"]
    out: List[str] = []
    for r in rule["routes"]:
        req, kind = r["requires"], r.get("attestation")
        title = CREDENTIAL_TITLE[r["type"]]
        if "assessment" in req and "task" in req:
            same = th["pass_percent"] == th["task_pass_percent"]
            marks = (f"each passed with {th['pass_percent']}% and every critical question or decision safe" if same else
                     f"passed with {th['pass_percent']}% and {th['task_pass_percent']}%, and every critical question or "
                     "decision safe")
            out.append(f"A {title}, after every lesson and practice task, the final assessment and the graded final task, "
                       f"{marks}. Retakes are free.")
        elif kind == "picture-prompts":
            out.append(f"A {title}, after every activity and the final mission, once a parent, guardian or educator who "
                       "watched the learner confirms their understanding with the picture prompts. There is no exam.")
        elif kind == "rubric":
            out.append(f"A {title}, after every activity and the final challenge, once a facilitator, parent or guardian who "
                       "watched the learner completes a short rubric. There is no high-stakes exam.")
        elif kind == "support":
            out.append(f"A {title} through the supported route: every lesson and practice task, the final task completed "
                       "with support and every critical decision in it safe, and the supporter's confirmation. It does not "
                       "claim independent competency.")
        else:
            raise AcademyError(f"content/academy/academy.json: credentials.{tier} has a route no sentence describes: {r}")
    return out


def credential_rule(config: Dict[str, Any], tier: str) -> Dict[str, Any]:
    """The credential rule as the server and the pages receive it: its routes, and the sentences describing them."""
    rule = {k: v for k, v in config.get("credentials", {}).get(tier, {}).items() if k != "summary"}
    if rule.get("routes"):
        rule["text"] = credential_sentences(config, tier)
    return rule


def requirements(pkg: Dict[str, Any]) -> Dict[str, Any]:
    lessons = [l["id"] for m in pkg["modules"] for l in m["lessons"]]
    practice = [m["practice"]["id"] for m in pkg["modules"] if m.get("practice")]
    sec = pkg["secure"]
    final_id = pkg["final"]["id"] if pkg["final"] else (sec["task"]["id"] if sec and sec.get("task") else None)
    return {"lessons": lessons, "practice": practice, "final": final_id,
            "final_graded": bool(not pkg["final"] and sec and sec.get("task")),
            "modules": {m["id"]: [l["id"] for l in m["lessons"]] + ([m["practice"]["id"]] if m.get("practice") else [])
                        for m in pkg["modules"]}}


def public_package(config: Dict[str, Any], pkg: Dict[str, Any]) -> Dict[str, Any]:
    p = pkg["programme"]
    sec = pkg["secure"]
    rule = credential_rule(config, p.get("id"))
    out: Dict[str, Any] = {
        "spec": SPEC,
        "programme": {k: v for k, v in p.items() if k not in ("pages",)},
        "pages": [{k: v for k, v in pg.items() if k != "md"} for pg in p.get("pages", [])],
        "modules": pkg["modules"],
        "final": pkg["final"],
        "requirements": requirements(pkg),
        "credential": rule,
        "thresholds": config.get("thresholds", {}),
    }
    if sec:
        task = sec.get("task") or {}
        out["final"] = {"kind": "final", "id": task.get("id"), "title": task.get("title"), "summary": task.get("summary"),
                        "minutes": task.get("minutes"), "graded": True, "stages": len(task.get("stages", []))}
        out["assessment"] = {"baseline": len(sec["baseline"]), "final": {k: len(v) for k, v in sec["forms"].items()},
                             "critical": sum(1 for i in sec["forms"].get("A", []) if i.get("critical"))}
    return out


def learner_package(config: Dict[str, Any], pkg: Dict[str, Any]) -> Dict[str, Any]:
    """Everything the lesson player needs: the public package, and the graded task's title and summary (the programme
    page shows them; its stages stay in the secure bank). With fees on, only the server hands it out, and only to a
    learner with a place (worker/academy/lessons.json); with fees off it is also the public file."""
    out = public_package(config, pkg)
    if pkg["secure"]:
        task = pkg["secure"]["task"]
        out["task"] = {"title": task["title"], "summary": task["summary"], "minutes": task["minutes"]}
    return out


# What a lesson, practice task or final task keeps in the outline: what the programme page already shows (titles, times,
# aims), never its intro or its sections.
OUTLINE_UNIT = ("kind", "id", "title", "minutes", "objectives", "summary", "graded", "stages")


def outline_package(full: Dict[str, Any]) -> Dict[str, Any]:
    """Pay to begin (the founder, Dec 14, 2026: "they need to pay to begin any program"). With fees on, the public file
    of a programme is this outline: the syllabus the programme page shows, for the lesson player to draw a programme
    before enrolment, or after an enrolment ends. The lessons themselves come only from the server, with a place."""
    def unit(u: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        return {k: v for k, v in u.items() if k in OUTLINE_UNIT} if u else u
    out = {k: v for k, v in full.items() if k not in ("modules", "final")}
    out["outline"] = True
    out["modules"] = [{**{k: v for k, v in m.items() if k not in ("lessons", "practice")},
                       "lessons": [unit(l) for l in m["lessons"]],
                       **({"practice": unit(m["practice"])} if m.get("practice") else {})} for m in full["modules"]]
    out["final"] = unit(full["final"])
    return out


def lesson_texts(data: Dict[str, Any], minimum: int = 60) -> List[str]:
    """The lessons' own words: every passage of every lesson, practice task and final task, as plain text, at least
    `minimum` characters long. With fees on, a published file containing any of them gives a lesson away."""
    out: List[str] = []

    def walk(x: Any) -> None:
        if isinstance(x, dict):
            for v in x.values():
                walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)
        elif isinstance(x, str):
            text = plain(x)
            if len(text) >= minimum:
                out.append(text)
    for pkg in data["programmes"].values():
        units = [u for m in pkg["modules"] for u in m["lessons"] + ([m["practice"]] if m.get("practice") else [])]
        for u in units + ([pkg["final"]] if pkg["final"] else []):
            walk(u.get("intro"))
            walk(u.get("sections"))
    return sorted(set(out))


def bank(data: Dict[str, Any]) -> Dict[str, Any]:
    """What the server needs and the browser must never see: keys, rationales and graded tasks."""
    config = data["config"]
    out: Dict[str, Any] = {"spec": SPEC, "canary": CANARY, "academy": {k: config[k] for k in
                           ("title", "order", "thresholds", "credentials", "limits", "certificate", "verification")
                           if k in config}, "programmes": {}}
    for tier, pkg in data["programmes"].items():
        p, sec = pkg["programme"], pkg["secure"]
        entry: Dict[str, Any] = {
            "id": tier, "title": p.get("title"), "short": p.get("short"), "audience": p.get("audience"),
            "minor": bool(p.get("minor")), "version": p.get("version"), "status": p.get("status"),
            "statement": p.get("statement", {}), "requirements": requirements(pkg),
            "verification": p.get("verification"), "credential": credential_rule(config, tier),
        }
        if sec:
            entry["baseline"] = sec["baseline"]
            entry["forms"] = sec["forms"]
            entry["task"] = sec["task"]
        out["programmes"][tier] = entry
    return out


def secure_texts(data: Dict[str, Any]) -> List[str]:
    """Long strings that exist only in the secure banks: a published file containing any of them is a leak."""
    texts: List[str] = []

    def walk(x: Any) -> None:
        if isinstance(x, dict):
            for k, v in x.items():
                if k in ("why", "feedback", "debrief", "outcome", "explain") and isinstance(v, str) and len(v) >= 40:
                    texts.append(v)
                walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)
    for pkg in data["programmes"].values():
        if pkg["secure"]:
            walk(pkg["secure"])
    return texts


def text_of(x: Any) -> str:
    """Every learner-facing word in a package, for the publication checks."""
    out: List[str] = []

    def walk(v: Any, key: str = "") -> None:
        if isinstance(v, dict):
            for k, w in v.items():
                if k not in ("id", "type", "art", "next", "answer", "layout", "view", "notes", "spec", "version",
                             "status", "kind", "start", "settings_ids"):
                    walk(w, k)
        elif isinstance(v, list):
            for w in v:
                walk(w, key)
        elif isinstance(v, str):
            out.append(plain(v))
    walk(x)
    return "\n".join(out)


# ---------------------------------------------------------------------------------------------- static rendering
def art_svg(names: List[str], cls: str = "ac-art") -> str:
    if not names:
        return ""
    figs = "".join(f'<svg class="{cls}-i" viewBox="0 0 64 64" aria-hidden="true" focusable="false">'
                   f'<use href="/static/img/academy/art.svg#{esc(n)}"></use></svg>' for n in names)
    return f'<span class="{cls}" aria-hidden="true">{figs}</span>'


def static_activity(a: Dict[str, Any]) -> str:
    """An activity as plain HTML for reading, printing and browsers without JavaScript. Practice only: graded
    activities are never rendered into a page."""
    kind = a["type"]
    title = f'<p class="ac-s-title"><b>{a["title"]}</b></p>' if a.get("title") else ""
    if kind == "story":
        panels = "".join(f'<li>{art_svg(p["art"])}<p>{p["text"]}</p></li>' for p in a["panels"])
        return f'<div class="ac-s ac-s-story">{title}<ol class="ac-s-panels">{panels}</ol></div>'
    if kind == "song":
        lines = "".join(f'<li>{l["text"]}</li>' for l in a["lines"])
        return (f'<div class="ac-s ac-s-song"><p class="ac-s-title"><b>Song: {a.get("title", "")}</b> '
                f'<span class="muted">({a["by"]})</span></p><ul class="ac-s-lyrics">{lines}</ul></div>')
    if kind == "choice":
        opts = "".join(f'<li>{art_svg(o["art"])}{o["text"]}</li>' for o in a["options"])
        key = "".join(f'<li><b>{"Yes" if o["correct"] else "Not quite"}:</b> {o["text"]}. {o["feedback"]}</li>'
                      for o in a["options"])
        return (f'<div class="ac-s">{title}<p>{a["prompt"]}</p><ul class="ac-s-options">{opts}</ul>'
                f'<details><summary>Feedback</summary><ul>{key}</ul></details></div>')
    if kind == "sort":
        cats = ", ".join(c["label"] for c in a["categories"])
        labels = {c["id"]: c["label"] for c in a["categories"]}
        srcs = "".join(f'<li><b>{s["title"]}</b>: {s["text"]}</li>' for s in a["sources"])
        srcs = f'<ul class="ac-s-sources">{srcs}</ul>' if srcs else ""
        items = "".join(f'<li>{art_svg(i["art"])}{i["text"]}</li>' for i in a["items"])
        key = "".join(f'<li>{i["text"]}: <b>{" or ".join(labels[x] for x in i["answer"])}</b>. {i["feedback"]}</li>'
                      for i in a["items"])
        return (f'<div class="ac-s">{title}<p>{a["prompt"]}</p>{srcs}<p class="muted">Sort into: {cats}</p>'
                f'<ul>{items}</ul><details><summary>Feedback</summary><ul>{key}</ul></details></div>')
    if kind == "sequence":
        shuffled = sorted(a["steps"], key=lambda s: hashlib.sha256(s["id"].encode()).hexdigest())
        items = "".join(f'<li>{s["text"]}</li>' for s in shuffled)
        key = "".join(f'<li>{s["text"]}{(" " + s["note"]) if s["note"] else ""}</li>' for s in a["steps"])
        return (f'<div class="ac-s">{title}<p>{a["prompt"]}</p><ul>{items}</ul><details><summary>The order, '
                f'explained</summary><ol>{key}</ol>{"<p>" + a["explain"] + "</p>" if a["explain"] else ""}</details></div>')
    if kind in ("permissions", "queue"):
        labels = {s["id"]: s["label"] for s in a["settings"]}
        agent = f'<p class="muted">{a["agent"]}</p>' if a["agent"] else ""
        rows = "".join(f'<li>{"<b>Critical:</b> " if i["critical"] else ""}{i["text"]}</li>' for i in a["items"])
        key = "".join(f'<li>{i["text"]}: <b>{" or ".join(labels[x] for x in i["answer"])}</b>. {i["feedback"]}</li>'
                      for i in a["items"])
        opts = ", ".join(s["label"] for s in a["settings"])
        return (f'<div class="ac-s">{title}<p>{a["prompt"]}</p>{agent}<p class="muted">For each: {opts}</p>'
                f'<ul>{rows}</ul><details><summary>Feedback</summary><ul>{key}</ul></details></div>')
    if kind == "inspect":
        if a["columns"]:
            head = "<tr>" + "".join(f'<th scope="col">{c}</th>' for c in a["columns"]) + "</tr>"
            rows = "".join("<tr>" + "".join(f"<td>{c}</td>" for c in i["cells"]) + "</tr>" for i in a["items"])
            shown = (f'<div class="table-wrap"><table class="data-table"><thead>{head}</thead><tbody>{rows}</tbody>'
                     '</table></div>')
        else:  # a list of messages or sentences: a list, not a table without headers
            shown = "<ul>" + "".join(f'<li>{" · ".join(i["cells"])}</li>' for i in a["items"]) + "</ul>"
        key = "".join(f'<li>{" · ".join(i["cells"])}: <b>{"a problem" if i["flag"] else "fine"}</b>. {i["feedback"]}</li>'
                      for i in a["items"])
        return (f'<div class="ac-s">{title}<p>{a["prompt"]}</p>{shown}'
                f'<details><summary>Feedback</summary><ul>{key}</ul></details></div>')
    if kind == "reflect":
        return f'<div class="ac-s"><p><b>Think about it:</b> {a["prompt"]}</p></div>'
    if kind == "checklist":
        items = "".join(f'<li>{i["text"]}</li>' for i in a["items"])
        return f'<div class="ac-s">{title}<p>{a["prompt"]}</p><ul class="ticks">{items}</ul></div>'
    if kind == "scenario":
        out = [f'<div class="ac-s ac-s-scenario">{title}{"<p>" + a["intro"] + "</p>" if a["intro"] else ""}']
        order = [a["start"]] + [n for n in a["nodes"] if n != a["start"]]
        base = a.get("id") or hashlib.sha256(json.dumps(a, sort_keys=True).encode()).hexdigest()[:8]
        for nid in order:
            node = a["nodes"][nid]
            body = "".join(f"<p>{s}</p>" for s in node["situation"])
            body += "".join(f'<p><b>{m["who"]}:</b> {m["text"]}</p>' for m in node["say"])
            body += "".join(f'<p class="mono">{l["time"]} · {l["actor"]} · {l["text"]}</p>' for l in node["log"])
            if node.get("end"):
                body += (f'<p>{node.get("outcome", "")}</p><p><b>What this ending shows:</b> {node["debrief"]}</p>')
            else:
                body += f'<p><b>{node["question"]}</b></p><ul>' + "".join(
                    f'<li>{c["text"]} <a href="#sc-{esc(base)}-{esc(c["next"])}">Choose this</a>'
                    f'<details><summary>Feedback</summary><p>{c["feedback"]}</p></details></li>' for c in node["choices"]) + "</ul>"
            out.append(f'<section class="ac-s-node" id="sc-{esc(base)}-{esc(nid)}">{art_svg(node["art"])}{body}</section>')
        out.append("</div>")
        return "".join(out)
    return ""


def static_parts(parts: List[Dict[str, Any]]) -> str:
    return "".join(p["html"] if "html" in p else static_activity(p["activity"]) for p in parts)


def static_unit(unit: Dict[str, Any], level: int = 3) -> str:
    h = f"h{level}"
    hs = f"h{level + 1}"
    meta = f'<p class="muted">About {unit.get("minutes")} minutes</p>' if unit.get("minutes") else ""
    objs = ""
    if unit.get("objectives"):
        objs = '<p class="muted">You will be able to:</p><ul>' + "".join(f"<li>{inline(o)}</li>" for o in unit["objectives"]) + "</ul>"
    body = static_parts(unit.get("intro", []))
    for s in unit.get("sections", []):
        body += f'<{hs}>{esc(s["name"])}</{hs}>' + static_parts(s["parts"])
    label = {"lesson": "Lesson", "practice": "Practice", "final": "Final task"}.get(unit.get("kind", ""), "")
    return (f'<article class="ac-read-unit" id="{esc(unit["id"])}"><{h}><span class="muted">{label}:</span> '
            f'{esc(unit["title"])}</{h}>{meta}{objs}{body}</article>')
