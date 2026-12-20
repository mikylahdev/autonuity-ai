"""Load and validate everything in ../content.

Rules enforced here:
- every item declares a status: draft · review · ready · published · archived;
- development builds show drafts (clearly labelled); production builds include only
  `published` items, and checks.py then requires a founder approval for each file used;
- curated external resources must name their source and the date their link was verified.
"""
from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List, Optional, Set

from . import academy, catalogue, check, enquiries, markdown, pricing
from .util import CONTENT, parse_front_matter, read_json, reading_minutes

STATUSES = ("draft", "review", "ready", "published", "archived")


class Item:
    """One Markdown content item (resource, insight or publication)."""

    def __init__(self, kind: str, path: Path, meta: Dict[str, Any], body: str) -> None:
        self.kind = kind
        self.path = path
        self.meta = meta
        self.body = body
        self.id: str = meta["id"]
        self.title: str = meta["title"]
        self.summary: str = meta.get("summary", "")
        self.status: str = meta.get("status", "draft")
        self.sources: List[Dict[str, Any]] = meta.get("sources", [])
        self.html, self.toc = markdown.render(body, len(self.sources)) if body.strip() else ("", [])
        self.minutes = reading_minutes(body) if body.strip() else 0

    def get(self, key: str, default: Any = None) -> Any:
        return self.meta.get(key, default)

    @property
    def has_page(self) -> bool:
        return bool(self.body.strip()) and self.meta.get("availability", "available") == "available"

    @property
    def url(self) -> str:
        if self.kind == "page":
            return self.meta["url"]
        if self.meta.get("availability") == "external":
            return self.meta.get("external_url", "")
        if self.meta.get("availability") == "link":
            return self.meta["href"]
        base = {"resource": "/resources/", "insight": "/insights/", "publication": "/research/publications/"}[self.kind]
        return f"{base}{self.id}/"

    @property
    def is_draft(self) -> bool:
        return self.status != "published"


class Site:
    def __init__(self, mode: str = "dev") -> None:
        self.mode = mode
        self.used: Set[str] = set()
        self.warnings: List[str] = []
        # AUTONUITY Academy's prices (founder directive, Dec 10, 2026) come first: content may say what it shows when
        # fees apply and when they don't (generator/pricing.py), so every other file is read through them.
        try:
            self.pricing = pricing.load(self.used)
        except (pricing.PricingError, ValueError) as exc:
            raise ValueError(str(exc)) from exc
        self.commerce_on = pricing.commerce_on(self.pricing)
        self.price_values = pricing.placeholders(self.pricing)
        # The one product catalogue shared with the Headquarters, and the requests pages may take (docs/28, 28.3).
        try:
            self.catalogue = catalogue.load(self.pricing, self.used)
            self.enquiries = enquiries.load(self.catalogue, self.used)
            # The free AI scam readiness check at /check/ (docs/28, 28.4): its family offer follows the catalogue.
            self.check = check.load(self.catalogue, self.used)
        except (catalogue.CatalogueError, enquiries.EnquiryError, check.CheckError) as exc:
            raise ValueError(str(exc)) from exc
        self.site = self.json("site.json")
        self.tax = self.json("taxonomy.json")
        self.forms = self.json("forms.json")
        self.research = self.json("research.json")
        self.diagrams = self.json("diagrams.json")
        self.glossary = self.json("glossary.json")
        # North Star, the impact figures and the institutions (founder update of Dec 8, 2026, then a proposed nonprofit; for-profit since Dec 12, 2026,
        # with free education first)
        self.northstar = self.json("northstar.json")
        # North Star's public layer: the free simulations and each programme's planned scenarios (Dec 16, 2026)
        self.ns_public = self.json("northstar-public.json")
        self.impact = self.json("impact.json")
        self.institutions = self.json("institutions.json")
        # How the institution pages that take workshop requests present their packages (docs/28, 28.5).
        self.packages = self.json("packages.json")
        self.panels = self.json("programme-panels.json")
        # Workshops, one for each programme, shown on its programme's page (founder, Dec 14, 2026: "Fold into programmes")
        self.workshops = self.json("workshops.json")
        # The proposed platform plans (Prompt 03, Dec 18, 2026): shown on /pricing/ as proposed, never on sale
        self.plans = self.json("plans.json")
        # Mentor: Show Me How (Dec 18, 2026; docs/36): the verified learning plans, one file each.
        from . import tutorials as _tutorials
        self.tutorials = _tutorials.load()
        # AUTONUITY Academy (V6 Full Build directive, Dec 8, 2026): six programmes in content/academy/, format
        # academy/1.0. A package that cannot be read stops the build here; problems() lists the rest.
        try:
            self.academy = academy.load(self.used)
        except academy.AcademyError as exc:
            raise ValueError(f"AUTONUITY Academy: {exc}") from exc
        self.pages: Dict[str, Dict[str, Any]] = {}
        for p in sorted((CONTENT / "pages").glob("*.json")):
            raw = read_json(p)
            # A page about fees (pricing, sponsorship, the payment return page) exists only when fees apply.
            if raw.get("requires_commerce") and not self.commerce_on:
                continue
            # A chapter's page (docs/22, W5) is part of a production build only once its chapter opens.
            if (raw.get("chapter") and self.mode == "production"
                    and self.site.get("chapters", {}).get(raw["chapter"], {}).get("status") not in ("open", "closed")):
                continue
            self.pages[p.stem] = self.json(f"pages/{p.name}")
            self.pages[p.stem].pop("requires_commerce", None)
        self.prose: Dict[str, Item] = {}
        for p in sorted((CONTENT / "pages").glob("*.md")):
            meta, body = parse_front_matter(p.read_text(encoding="utf-8"), str(p))
            meta.setdefault("id", p.stem)
            if self.mode == "production" and meta.get("status") != "published":
                continue
            self.prose[p.stem] = Item("page", p, meta, body)
            self.used.add(self.rel(p))
        self.resources = self.collection("resources", "resource")
        self.insights = self.collection("insights", "insight")
        self.publications = self.collection("publications", "publication")
        # Newsletter issues (docs/22, W4): drafts shown only as development previews; nothing here ever sends.
        self.issues = self.collection("newsletter", "issue")
        self.approvals = read_json(CONTENT / "approvals.json")
        self.validate()

    # ---------- loading ----------
    @staticmethod
    def rel(path: Path) -> str:
        return str(path.relative_to(CONTENT.parent))

    def json(self, rel: str) -> Any:
        path = CONTENT / rel
        self.used.add(self.rel(path))
        return pricing.resolve(read_json(path), self.commerce_on, self.price_values, rel)

    def collection(self, folder: str, kind: str) -> List[Item]:
        items: List[Item] = []
        for path in sorted((CONTENT / folder).glob("*.md")):
            meta, body = parse_front_matter(path.read_text(encoding="utf-8"), str(path))
            item = Item(kind, path, meta, body)
            if item.status not in STATUSES:
                raise ValueError(f"{path}: unknown status '{item.status}'")
            if item.status == "archived":
                continue
            if self.mode == "production" and item.status != "published":
                continue
            items.append(item)
            self.used.add(self.rel(path))
        items.sort(key=lambda it: (it.get("order", 999), it.title))
        return items

    # ---------- lookups ----------
    def label(self, group: str, key: Optional[str]) -> str:
        for entry in self.tax.get(group, []):
            if entry["id"] == key:
                return entry["label"]
        return key or ""

    def resource(self, rid: str) -> Optional[Item]:
        return next((r for r in self.resources if r.id == rid), None)

    def form(self, fid: str) -> Dict[str, Any]:
        return self.forms["forms"][fid]

    # ---------- validation ----------
    def validate(self) -> None:
        ids = {t["id"] for t in self.tax["topics"]}
        levels = {t["id"] for t in self.tax["levels"]}
        formats = {t["id"] for t in self.tax["formats"]}
        evidence = {t["id"] for t in self.tax["evidence"]}
        seen: Set[str] = set()
        for item in self.resources:
            where = self.rel(item.path)
            if item.id in seen:
                raise ValueError(f"{where}: duplicate id '{item.id}'")
            seen.add(item.id)
            for key, allowed in (("topic", ids), ("level", levels), ("format", formats), ("evidence", evidence)):
                if item.get(key) not in allowed:
                    raise ValueError(f"{where}: {key} '{item.get(key)}' is not in taxonomy.json")
            if item.get("availability") == "link" and not str(item.get("href", "")).startswith("/"):
                raise ValueError(f"{where}: link resources need an internal href starting with /")
            if item.get("availability") == "external":
                if not item.get("external_url", "").startswith("https://"):
                    raise ValueError(f"{where}: external resources need an https external_url")
                if not item.sources:
                    raise ValueError(f"{where}: external resources must list their source")
        for item in self.insights + self.publications:
            if item.get("evidence") and item.get("evidence") not in evidence:
                raise ValueError(f"{self.rel(item.path)}: evidence '{item.get('evidence')}' is not in taxonomy.json")
