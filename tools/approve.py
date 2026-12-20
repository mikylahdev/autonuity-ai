#!/usr/bin/env python3
"""Approve content for publication: the founder's sign-off on the exact text that goes live.

  python3 tools/approve.py --pending                      list every content file and its approval state
  python3 tools/approve.py content/resources/what-is-ai.md [more files]
  python3 tools/approve.py --revoke content/resources/what-is-ai.md

Approving a file:
  1. shows its title and status, and refuses while it has open [To confirm: …] placeholders or, for a
     Markdown item, sources whose links have not been checked;
  2. asks you to type APPROVE. It runs only in an interactive terminal, so no script, scheduled job or
     AI agent can approve anything;
  3. for a Markdown item, sets "status" to "published" and stamps "updated" (and "date" for a new
     insight article);
  4. records the file's SHA-256 fingerprint, your name and the time in content/approvals.json.

Any later change to the file changes its fingerprint, so the production build blocks it until it is
approved again. Nothing here publishes or deploys: it only marks files as approved for the next build.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from generator.util import parse_front_matter, sha256_file  # noqa: E402

CONTENT = ROOT / "content"
APPROVALS = CONTENT / "approvals.json"
PLACEHOLDER = re.compile(r"\[(to confirm|todo|tbc|tbd|placeholder)\b[^\]]*\]", re.I)


def load_approvals() -> Dict[str, Any]:
    return json.loads(APPROVALS.read_text(encoding="utf-8"))


def save_approvals(data: Dict[str, Any]) -> None:
    data["approvals"] = dict(sorted(data.get("approvals", {}).items()))
    APPROVALS.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def rel(path: Path) -> str:
    return str(path.resolve().relative_to(ROOT))


def content_file(arg: str) -> Path:
    path = (ROOT / arg).resolve() if not Path(arg).is_absolute() else Path(arg).resolve()
    if CONTENT.resolve() not in path.parents:
        raise SystemExit(f"{arg}: only files inside content/ can be approved.")
    if path == APPROVALS.resolve():
        raise SystemExit("approvals.json records approvals; it is not itself approved.")
    if path.suffix not in (".md", ".json") or not path.is_file():
        raise SystemExit(f"{arg}: not a content file (.md or .json).")
    return path


def state(path: Path, approvals: Dict[str, Any]) -> str:
    entry = approvals.get(rel(path))
    if not entry:
        return "not approved"
    if entry.get("sha256") != sha256_file(path):
        return "CHANGED since approval"
    return f"approved {entry.get('approved_at', '')[:10]} by {entry.get('approved_by', '?')}"


def problems(path: Path) -> List[str]:
    text = path.read_text(encoding="utf-8")
    found = [f"open placeholder: {m.group(0)[:90]}" for m in PLACEHOLDER.finditer(text)]
    if path.suffix == ".md":
        meta, _ = parse_front_matter(text, rel(path))
        for src in meta.get("sources", []):
            if not src.get("verified"):
                found.append(f"source link not yet checked: {src.get('title')}")
        if meta.get("status") == "archived":
            found.append("the item is archived")
    return found


def describe(path: Path) -> str:
    if path.suffix == ".md":
        meta, body = parse_front_matter(path.read_text(encoding="utf-8"), rel(path))
        words = len(body.split())
        return f"“{meta.get('title', path.stem)}” · status {meta.get('status', 'draft')} · {words} words"
    return "structured data (JSON)"


def tty_or_exit() -> None:
    if not (sys.stdin.isatty() and sys.stdout.isatty()):
        raise SystemExit("Approval needs a person at an interactive terminal. Run this command yourself in Terminal.")


def default_name() -> str:
    try:
        return json.loads((CONTENT / "site.json").read_text(encoding="utf-8"))["founder"]["name"]
    except (OSError, KeyError, ValueError):
        return ""


def mark_published(path: Path) -> None:
    text = path.read_text(encoding="utf-8")
    meta, body = parse_front_matter(text, rel(path))
    today = date.today().isoformat()
    meta["status"] = "published"
    meta["updated"] = today
    if path.parent.name == "insights" and not meta.get("date"):
        meta["date"] = today
    path.write_text("---\n" + json.dumps(meta, indent=2, ensure_ascii=False) + "\n---\n" + body, encoding="utf-8")


def cmd_pending() -> int:
    approvals = load_approvals().get("approvals", {})
    files = sorted(p for p in CONTENT.rglob("*") if p.suffix in (".md", ".json") and p.is_file() and p != APPROVALS)
    width = max(len(rel(p)) for p in files)
    waiting = 0
    for p in files:
        s = state(p, approvals)
        waiting += not s.startswith("approved")
        print(f"  {rel(p):<{width}}  {s}")
    print(f"\n{waiting} of {len(files)} files are not approved. A production build includes only published, approved content.")
    return 0


def cmd_approve(paths: List[Path]) -> int:
    tty_or_exit()
    data = load_approvals()
    blocked = False
    for p in paths:
        issues = problems(p)
        print(f"\n{rel(p)}\n  {describe(p)}\n  {state(p, data.get('approvals', {}))}")
        for issue in issues:
            print(f"  ✗ {issue}")
        blocked = blocked or bool(issues)
    if blocked:
        print("\nNothing was approved. Resolve the items marked ✗ first.")
        return 1
    print("\nApproving confirms that you have read these files in full, that every fact and source is right, "
          "and that they may be published on autonuity.ai.")
    name = input(f"Your name [{default_name()}]: ").strip() or default_name()
    if not name:
        raise SystemExit("A name is required.")
    if input("Type APPROVE to approve these files: ").strip() != "APPROVE":
        print("Not approved. Nothing changed.")
        return 1
    stamp = datetime.now(timezone.utc).isoformat(timespec="seconds")
    for p in paths:
        if p.suffix == ".md":
            mark_published(p)
        data.setdefault("approvals", {})[rel(p)] = {"sha256": sha256_file(p), "approved_by": name, "approved_at": stamp}
        print(f"  ✓ approved {rel(p)}")
    save_approvals(data)
    print("\nRecorded in content/approvals.json. Run `python3 build.py --check` to see what still blocks launch.")
    return 0


def cmd_revoke(paths: List[Path]) -> int:
    tty_or_exit()
    data = load_approvals()
    for p in paths:
        print(f"  {rel(p)}: {state(p, data.get('approvals', {}))}")
    if input("Type REVOKE to withdraw these approvals: ").strip() != "REVOKE":
        print("Nothing changed.")
        return 1
    for p in paths:
        data.get("approvals", {}).pop(rel(p), None)
        print(f"  ✓ withdrawn {rel(p)}")
    save_approvals(data)
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Approve AUTONUITY content for publication.")
    parser.add_argument("files", nargs="*", help="content files to approve")
    parser.add_argument("--pending", action="store_true", help="list every content file and its approval state")
    parser.add_argument("--revoke", action="store_true", help="withdraw the approval of the files given")
    args = parser.parse_args()
    if args.pending:
        return cmd_pending()
    if not args.files:
        parser.print_help()
        return 2
    paths = [content_file(f) for f in args.files]
    return cmd_revoke(paths) if args.revoke else cmd_approve(paths)


if __name__ == "__main__":
    sys.exit(main())
