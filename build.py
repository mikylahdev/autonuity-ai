#!/usr/bin/env python3
"""Build autonuity.ai. Needs only Python 3.9 or later; nothing to install.

  python3 build.py                development build into dist/ (drafts shown and labelled, never indexed)
  python3 build.py --production   production build into dist-production/ (published and approved content only;
                                  stops before writing anything if a check fails)
  python3 build.py --check        run the production checks and list what still blocks launch; writes nothing
"""
from __future__ import annotations

import argparse
import sys

from generator.build import build


def main() -> int:
    parser = argparse.ArgumentParser(description="Build the AUTONUITY public website.")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--production", action="store_true", help="build the public site (approved content only)")
    group.add_argument("--check", action="store_true", help="run the production checks without writing files")
    parser.add_argument("--quiet", action="store_true", help="print only the summary line")
    args = parser.parse_args()

    mode = "production" if (args.production or args.check) else "dev"
    try:
        ctx, report, seconds = build(mode, write=not args.check)
    except (ValueError, KeyError) as exc:
        print(f"Build failed: {exc}", file=sys.stderr)
        return 2

    if not args.quiet:
        for w in report.warnings:
            print(f"  warning  {w}")
        for e in report.errors:
            print(f"  BLOCKED  {e}")
    # The social cards' frames, the newsletter's previews and the phone card's frame are development pages, not pages
    # of the site.
    pages = sum(1 for p in ctx.files if p.endswith(".html") and not p.startswith(("_og/", "_newsletter/", "_card/")))
    if mode == "dev":
        print(f"Development build: {pages} pages in dist/ ({seconds:.2f}s) · {len(report.warnings)} warnings · "
              f"{len(report.errors)} content errors")
        print("Launch readiness (approvals, legal pages, contacts): run  python3 build.py --check")
        return 0
    if report.errors:
        verb = "Launch check" if args.check else "Production build stopped"
        print(f"{verb}: {len(report.errors)} blocking issue(s). Nothing was written.")
        return 1
    if args.check:
        print("Launch check passed: a production build would succeed.")
        return 0
    print(f"Production build: {pages} pages in dist-production/ ({seconds:.2f}s).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
