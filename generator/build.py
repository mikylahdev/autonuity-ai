"""Build orchestration: load content, render every page, run the safety checks, then
write the output folder in one swap (a half-written site is never served)."""
from __future__ import annotations

import shutil
import time
from pathlib import Path
from typing import Optional, Tuple

from . import catalogue, checks, outputs
from .content import Site
from .layout import Ctx
from .pages import build_pages
from .util import DIST, ROOT, STATIC, sha256_file

PRODUCTION_OUT = ROOT / "dist-production"


def render(mode: str = "dev", base_url: Optional[str] = None, month: Optional[str] = None) -> Tuple[Ctx, checks.Report]:
    site = Site(mode)
    if month is not None:
        # The tests preview a later month of the roadmap (content/catalogue.json, schedule). A production build always
        # presents the month the catalogue names.
        if mode != "dev" or not catalogue.MONTH.match(month):
            raise ValueError("a month such as 2027-04 can be previewed only in a development build")
        site.catalogue["schedule"]["current"] = month
    versions = {"css": sha256_file(STATIC / "css" / "site.css")[:10],
                "js": sha256_file(STATIC / "js" / "site.js")[:10]}
    ctx = Ctx(site, mode, base_url or site.site["base_url"], versions)
    build_pages(ctx)
    return ctx, checks.run(ctx)


def build(mode: str = "dev", out: Optional[Path] = None, base_url: Optional[str] = None,
          write: bool = True) -> Tuple[Ctx, checks.Report, float]:
    started = time.time()
    ctx, report = render(mode, base_url)
    if not write or (mode == "production" and report.errors):
        return ctx, report, time.time() - started
    out = out or (DIST if mode == "dev" else PRODUCTION_OUT)
    tmp = out.with_name(out.name + ".tmp")
    old = out.with_name(out.name + ".old")
    for leftover in (tmp, old):
        if leftover.exists():
            shutil.rmtree(leftover)
    tmp.mkdir(parents=True)
    outputs.write_all(ctx, tmp)
    if out.exists():
        out.rename(old)
    tmp.rename(out)
    if old.exists():
        shutil.rmtree(old)
    return ctx, report, time.time() - started
