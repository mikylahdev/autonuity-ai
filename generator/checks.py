"""Publication safety checks.

Run on every build. In development they print warnings; a production build stops on any
error, before a single file is written. They protect the rules in the founder's directive:
no credentials before they are awarded, no invented affiliations or sponsors, nothing
private (paths, secrets, family, legal or financial details), and nothing unapproved.
"""
from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Optional, Tuple

from . import academy, catalogue, check, plans, registry, northstar, pricing, tutorials
from .forms import sender_line
from .layout import Ctx, footer, header
from .util import CONTENT, ROOT, STATIC, sha256_file, strip_tags

NEGATION = re.compile(r"\b(not|never|no|nor|cannot|without|neither)\b|n['’]t\b", re.I)
# Editorial placeholders such as [To confirm: …] must be resolved before anything is published.
PLACEHOLDER = re.compile(r"\[(to confirm|todo|tbc|tbd|placeholder)\b[^\]]*\]", re.I)

# (pattern, message, needs_negation)
CLAIMS: List[Tuple[re.Pattern, str, bool]] = [
    (re.compile(r"\bDr\.?\s+Mikylah", re.I), "academic title attached to the founder's name", False),
    (re.compile(r"Mikylah,?\s+(Ph\.?\s?D|M\.?\s?Sc|B\.?\s?Sc|M\.?\s?S\.|MBA)\b"), "degree letters after the founder's name", False),
    (re.compile(r"\b(PhD|Ph\.D\.|MSc|M\.Sc\.|BSc|B\.Sc\.)\b"), "degree letters (credentials appear only once awarded)", False),
    (re.compile(r"\bcertif(y|ied|ies|ication|ications)\b", re.I), "certification language", True),
    (re.compile(r"\bguarantee[ds]?\b", re.I), "guarantee language", True),
    (re.compile(r"\b(partnered with|in partnership with|official partner|endorsed by|accredited|sponsored by|presented by|backed by|trusted by)\b", re.I),
     "affiliation or sponsorship claim (needs a signed agreement first)", True),
    # "Never claim registered nonprofit or charity status" (founder update, Dec 8, 2026). Since Dec 12, 2026 AUTONUITY
    # is a for-profit education company, not yet incorporated: no charity status, registration or tax receipts are
    # claimed. "A registered charity" and "we are a nonprofit" fail unless negated (see also the for-profit rule below).
    (re.compile(r"\b(registered\s+(charity|charitable\s+organi[sz]ation|non-?profit)|charitable\s+(status|registration)"
                r"|charity\s+(number|registration)|(official\s+)?(donation|tax)\s+receipts?|tax[-\s]deductible"
                r"|incorporated\s+(as\s+an?\s+|under\s+.{0,40}?\s+as\s+an?\s+)?non-?profit"
                r"|(AUTONUITY|Ethical\s+Agentic\s+AI|we)\s+(is|are)\s+(a|an)\s+(Canadian\s+|registered\s+)?(non-?profit|charity|not-for-profit))\b", re.I),
     "nonprofit or charity status claimed before it exists", True),
    # "We are no longer a non profit, we are for profit" (the founder, Dec 12, 2026): AUTONUITY describes itself as a
    # for-profit education company, so no page may call it a nonprofit, proposed or not. Nonprofits as an audience
    # ("for companies, universities and non-profits") are not affected.
    (re.compile(r"\b(proposed\s+(Canadian\s+)?non-?profit|(AUTONUITY|we)\s+(is|are)\s+(a|an)\s+(proposed\s+)?(Canadian\s+)?(non-?profit|not-for-profit)"
                r"|as\s+an?\s+(proposed\s+)?non-?profit|our\s+(proposed\s+)?non-?profit|the\s+(proposed\s+)?non-?profit\s+(incorporation|model|direction))\b", re.I),
     "AUTONUITY is for-profit (the founder, Dec 12, 2026): no nonprofit self-description", True),
    # No company is registered yet (Dec 12, 2026): no legal suffix after the name, and no claim that AUTONUITY is
    # incorporated or registered, until the founder files and the company exists. "Not yet incorporated" passes.
    (re.compile(r"\bAUTONUITY(?:\u2122|&trade;)?,?\s+(Inc|Incorporated|Corp|Corporation|Ltd|Limited|LLC|Lt[ée]e)\b"
                r"|\b(AUTONUITY|we)\s+(is|are|was|were|has\s+been|have\s+been)\s+(now\s+)?(an?\s+)?(registered|incorporated)\b", re.I),
     "incorporation or company registration claimed before it exists", True),
    (re.compile(r"\b(keynote speakers?|confirmed speakers?|tickets (are )?on sale|venue confirmed)\b", re.I),
     "summit detail presented as confirmed", True),
    # The earlier summit plan (a virtual summit on Thu Nov 18, 2027, then Toronto in 2028) stays withdrawn: its dates
    # must never reappear, for example through an imported HQ package. The founder's update of Dec 8, 2026 (and the
    # Master Organizational Overview) proposes a different event: the inaugural summit during Toronto Tech Week,
    # May 31 to June 4, 2027. That one may appear, but only as a proposal (PROPOSED_ONLY below).
    (re.compile(r"\b(Nov(ember|\.)?\s+18,?\s+2027|18\s+Nov(ember|\.)?,?\s+2027|2027-11-18)\b"
                r"|\bToronto\b.{0,40}?\b2028\b|\b2028\b.{0,40}?\bToronto\b"
                r"|\b(Global\s+)?Summit\s+(in\s+|of\s+)?(Fall\s+|Autumn\s+)?2028\b|\b(Fall\s+|Autumn\s+)?2028\s+(Global\s+|flagship\s+|virtual\s+)?summit\b"
                r"|\b(Fall|Autumn|November)\s+2027\b[^.\n]{0,60}?\bsummit\b", re.I),
     "superseded summit date (the earlier 2027 and 2028 summit plan)", False),
    # The 2031 flagship target, its October 2031 month and the 2031-2051 city years were withdrawn by the founder's
    # directive of Dec 8, 2026. The later editions have no approved years: a year for any of them appears only after
    # the founder approves it, by changing this rule on purpose (docs/17). The January 2033 plan, with its provisional
    # October 2033 option, was itself superseded the same day by the January 2027 nonprofit strategy.
    (re.compile(r"\b(Global\s+)?Summit\s+20[3-5]\d\b|\b20[3-5]\d\s*[–-]\s*20[3-5]\d\b|\bOctober\s+203\d\b"
                r"|\b(Toronto|London|Singapore|Tokyo|Paris|Kigali)\s+20[3-5]\d\b|\bfrom\s+20[3-5]\d\s+(to|through|until)\s+20[3-5]\d\b"
                r"|\b(summit|flagship|inaugural)\b[^.\n]{0,60}?\b20[3-5]\d\b|\b20[3-5]\d\b[^.\n]{0,60}?\b(summit|flagship)\b", re.I),
     "summit date not approved (the revised summit calendar waits for the founder's approval)", False),
    # Host destinations the founder has superseded: Cape Town, South Africa (replaced on Dec 7, 2026) and Kigali, Rwanda
    # (not in the 11-nation sequence of Dec 8, 2026). Directive: "Do not reinstate superseded host destinations."
    # Only in a summit context (the same sentence speaks of a summit, host, edition, journey or destination), so that
    # research and resources can still mention these places, for example a national AI policy.
    (re.compile(r"\b(Kigali|Rwanda|Cape\s+Town|South\s+Africa)\b[^.\n]{0,80}?"
                r"\b(summits?|host(s|ed|ing)?|editions?|journey|destinations?|flagship|stops?)\b"
                r"|\b(summits?|host(s|ed|ing)?|editions?|journey|destinations?|flagship|stops?)\b[^.\n]{0,80}?"
                r"\b(Kigali|Rwanda|Cape\s+Town|South\s+Africa)\b", re.I),
     "superseded summit host destination", False),
]
# The proposed inaugural summit during Toronto Tech Week (May 31 to June 4, 2027) is a proposal until the founder
# confirms it: our participation, the exact date, venue and speakers are pending (founder update, Dec 8, 2026). Every
# mention must say so nearby, within the same passage.
PROPOSED_ONLY: List[Tuple[re.Pattern, str]] = [
    (re.compile(r"\bToronto\s+Tech\s+Week\b|\b(Global\s+)?Summit\s+2027\b|\b2027\s+(Global\s+)?summit\b"
                r"|\bMay\s+31\b[^.\n]{0,30}?\bJune\s+4,?\s+2027\b", re.I),
     "summit 2027 detail without saying it is proposed"),
]
PROPOSED_WORDS = re.compile(r"propos|pending|not (yet )?confirmed|unconfirmed|\bconfirm\b|\btarget", re.I)
# The public brand is AUTONUITY (founder brief, Sat Dec 12, 2026): former names, the retired tagline and the retired slogans
# stay out of what learners see, and the trademark is only planned, so no ® and no "registered" or "pending" claims (docs/21).
# The Academy's former name stays out too: the founder renamed it AUTONUITY Academy across the site on Dec 12, 2026.
BRAND: List[Tuple[re.Pattern, str]] = [
    (re.compile(r"Ethical North Star|(?i:\bindesinent\b|unceasing pursuit of knowledge)"),
     "former brand name or retired tagline"),
    (re.compile(r"®|&reg;|\\u00ae|(?i:\btrademark\s+(pending|registered|applied)|\bregistered\s+trademark|\bpending\s+trademark)"),
     "trademark status claim (the AUTONUITY trademark is planned, not filed)"),
    (re.compile(r"(?i:advancing understanding\.\s+shaping responsible innovation|advancing intelligence\.\s+protecting humanity)"),
     "retired slogan (the slogan is \"Understand. Question. Use thoughtfully.\" since Dec 12, 2026)"),
    (re.compile(r"(?i:north[\s\u00a0-]+star[\s\u00a0-]+academy)|North&nbsp;Star Academy"),
     "former name of the Academy (AUTONUITY Academy since Dec 12, 2026)"),
]
# North Star is no longer called free (the founder, Sun Dec 13, 2026; docs/21, 21.13). A page that explains the fees may
# still say what costs nothing, in other words ("at no charge", "cost learners nothing"). Lesson text is not checked: its
# fictional scenarios use the word in other senses ("a free tutoring programme", "the room is free").
# After the name, the gap may cross a line break, since a tag ("Free") can sit on its own line beside it; before the
# name it may not, so a heading that ends "free to read" above a paragraph naming North Star is not taken for a label.
# Since Wed Dec 16, 2026 a free simulation or demonstration may be called free (the founder's North Star brief:
# "Primary CTA: Try a Free Simulation", "FREE PUBLIC ACCESS: Selected introductory simulations"). North Star
# itself, its simulator and its programmes still are not.
_FREE = r"\bfree\b(?![\s\u00a0]+(?:simulations?|demonstrations?)\b)"
NOT_FREE = re.compile(r"(?i)north[\s\u00a0]+star[^.!?]{0,40}?" + _FREE + r"|" + _FREE
                      + r"[^.!?\n]{0,40}?(?:north[\s\u00a0]+star|\bsimulator\b)")
NOT_FREE_MESSAGE = ("North Star called free (no longer, at the founder's word of Dec 13, 2026; docs/21, 21.13; since Dec 16 only a free simulation or demonstration may be called free)")
FAQ_NAMES_NORTH_STAR = re.compile(r"(?i)north[\s\u00a0]+star|\bsimulator\b")
FREE_WORD = re.compile(r"(?i)" + _FREE)


def faq_free_problems(pages: Dict[str, Any]) -> List[str]:
    """Questions and answers read together (docs/21, 21.13): where a question names North Star or its simulator, its
    answer may not call it free, even in a sentence of its own. "Can I use North Star with a group? Yes, it is free for…"
    passed the sentence check above until Dec 15, 2026, because the question and the answer are separate texts."""
    out: List[str] = []

    def walk(node: Any, url: str) -> None:
        if isinstance(node, dict):
            q, a = node.get("q"), node.get("a")
            if isinstance(q, str) and isinstance(a, str) and FAQ_NAMES_NORTH_STAR.search(q) and FREE_WORD.search(a):
                out.append(f"{url}: {NOT_FREE_MESSAGE}: in the answer to \u201c{q}\u201d")
            for value in node.values():
                walk(value, url)
        elif isinstance(node, list):
            for value in node:
                walk(value, url)

    for key, page in pages.items():
        walk(page, str(page.get("url") or key) if isinstance(page, dict) else key)
    return out
# Pay to begin (the founder, Mon Dec 14, 2026: "they need to pay to begin any program"). With fees on, a programme begins
# with enrolment, so no page may still offer its lessons for free: to read, to explore without saving, or without an
# account. Resources, guides and the simulator may still be free; this looks only at lessons and programmes.
PAY_TO_BEGIN = re.compile(
    r"(?i)\bexplore without saving\b|\bread the (?:full|whole) programme\b|\breadable without (?:an account|JavaScript)\b"
    r"|\bevery lesson\b[^.!?\n]{0,60}?\b(?:free\b|can (?:still |already )?be read|opens? (?:straight away|without))"
    r"|\blessons?\b[^.!?\n]{0,40}?\b(?:free to (?:read|try)|stays? free|cost (?:learners )?nothing|at no (?:charge|cost))"
    r"|\bfree lessons?\b|\b(?:learning|to learn)\b[^.!?\n]{0,20}?\bno registration\b|\blearning without registration\b")
PAY_TO_BEGIN_MESSAGE = ("lessons offered for free, though a programme now begins with enrolment (pay to begin, the "
                        "founder, Dec 14, 2026; docs/20)")
SUPERLATIVES = re.compile(r"\b(award-winning|world-leading|world-class|internationally recognized|renowned|leading experts?|best-in-class)\b", re.I)
PRIVATE: List[Tuple[re.Pattern, str]] = [
    (re.compile(r"/Users/|~/Desktop|Company_Brain|00_Executive|Phase-1_Discovery", re.I), "private file path"),
    # Payment secrets too (docs/20): Stripe secret and restricted keys and webhook signing secrets. They live only in
    # Cloudflare's secrets, never in a file of this project.
    (re.compile(r"\b(sk-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{20,}|xox[bpas]-[A-Za-z0-9-]{10,}"
                r"|[sr]k_(?:test|live)_[A-Za-z0-9]{8,}|whsec_[A-Za-z0-9]{8,})"), "secret or API key"),
    (re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"), "private key"),
    (re.compile(r"\b(custody|divorce|lawsuit|litigation|court order|family court|child support|restraining order)\b", re.I),
     "legal or family matter"),
    (re.compile(r"\b(valuation|valued at|pre-money|post-money|annual revenue|revenue of|net worth|salary)\b", re.I), "financial detail"),
    (re.compile(r"(?<![\w-])(C\$|US\$|CA\$|\$|€|£)\s?\d"), "money amount"),
    (re.compile(r"(?<!\d)(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?!\d)"), "phone number"),
]
# The founder's own guard list: names that must never appear on the site (planned studies, prospects,
# archived ventures). It lives in private/publication-guard.txt, one term per line, which stays on the
# founder's Mac (git-ignored), so these personal details are never stored in the code or a repository.
GUARD_FILE = ROOT / "private" / "publication-guard.txt"
GUARD_MESSAGE = "private detail on the founder's guard list"


def load_guard_terms() -> List[str]:
    if not GUARD_FILE.exists():
        return []
    return [line.strip() for line in GUARD_FILE.read_text(encoding="utf-8").splitlines()
            if line.strip() and not line.lstrip().startswith("#")]


GUARD_TERMS = load_guard_terms()
if GUARD_TERMS:
    PRIVATE.insert(3, (re.compile("|".join(re.escape(t) for t in GUARD_TERMS), re.I), GUARD_MESSAGE))
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
ALLOWED_EMAIL_DOMAINS = ("autonuity.ai", "example.com", "example.org")


def recorded_email_domains() -> tuple:
    """The company's preferred domain as content/site.json records it ("domains"). Since the founder's sweep of Dec 16,
    2026 the contact addresses are on it ahead of the domain move: the text check accepts it as the company's own, and
    check_unverified_addresses() keeps any public build waiting until the domain is verified."""
    import json as _json
    try:
        d = _json.loads((ROOT / "content" / "site.json").read_text(encoding="utf-8")).get("domains") or {}
    except (OSError, ValueError):
        return ()
    host = str((d.get("preferred") or {}).get("host", "")).lower()
    return ("@" + host,) if host else ()


RECORDED_EMAIL_DOMAINS = recorded_email_domains()


class Report:
    def __init__(self) -> None:
        self.errors: List[str] = []
        self.warnings: List[str] = []

    def add(self, level: str, msg: str) -> None:
        (self.errors if level == "error" else self.warnings).append(msg)


def snippet(text: str, start: int, end: int) -> str:
    return "…" + text[max(0, start - 40):end + 40].replace("\n", " ") + "…"


# Rules about how AUTONUITY describes itself. Lessons may describe fictional organizations ("Lanternway Settlement
# Services, a fictional non-profit agency", "our non-profit cannot afford a breach"), so in lesson text (fiction=True)
# these rules apply only where AUTONUITY, or its former name, is named in or just before the match (HQ note, Dec 12).
SELF_MESSAGES = {
    "nonprofit or charity status claimed before it exists",
    "AUTONUITY is for-profit (the founder, Dec 12, 2026): no nonprofit self-description",
    "incorporation or company registration claimed before it exists",
}
OWN_NAME = re.compile(r"AUTONUITY|Ethical\s+Agentic\s+AI", re.I)


def excepted(text: str, m: "re.Match[str]", allow: List[str]) -> bool:
    """Whether a page's listed exception covers a match: the match lies inside an exact occurrence of an allowed string
    in the text (so "$1,800" in one sentence lets that amount through, and nothing else), or, as before, the allowed
    string is part of the match."""
    for a in allow:
        if a.lower() in m.group(0).lower():
            return True
        for occ in re.finditer(re.escape(a), text, re.I):
            if occ.start() <= m.start() and m.end() <= occ.end():
                return True
    return False


def lint_text(where: str, text: str, report: Report, allow: Optional[List[str]] = None, fiction: bool = False) -> None:
    allow = allow or []
    for pattern, message, needs_negation in CLAIMS:
        for m in pattern.finditer(text):
            if excepted(text, m, allow):
                continue
            if needs_negation and NEGATION.search(text[max(0, m.start() - 70):m.start()]):
                continue
            if fiction and message in SELF_MESSAGES and not OWN_NAME.search(text[max(0, m.start() - 40):m.end()]):
                continue
            report.add("error", f"{where}: {message}: {snippet(text, m.start(), m.end())}")
    for pattern, message in PROPOSED_ONLY:
        for m in pattern.finditer(text):
            if not PROPOSED_WORDS.search(text[max(0, m.start() - 240):m.end() + 240]):
                report.add("error", f"{where}: {message}: {snippet(text, m.start(), m.end())}")
    for pattern, message in BRAND:
        for m in pattern.finditer(text):
            report.add("error", f"{where}: {message}: {snippet(text, m.start(), m.end())}")
    for m in SUPERLATIVES.finditer(text):
        report.add("warning", f"{where}: unverifiable superlative: {snippet(text, m.start(), m.end())}")
    if not fiction:
        for m in NOT_FREE.finditer(text):
            report.add("error", f"{where}: {NOT_FREE_MESSAGE}: {snippet(text, m.start(), m.end())}")
    for pattern, message in PRIVATE:
        for m in pattern.finditer(text):
            if excepted(text, m, allow):
                continue
            report.add("error", f"{where}: {message}: {snippet(text, m.start(), m.end())}")
    for m in EMAIL.finditer(text):
        addr = m.group(0).lower()
        if not addr.endswith(ALLOWED_EMAIL_DOMAINS) and not addr.endswith(RECORDED_EMAIL_DOMAINS):
            report.add("error", f"{where}: email address outside the company domain: {m.group(0)}")


def check_links(ctx: Ctx, report: Report) -> None:
    generated = set(ctx.files) | {"favicon.ico", "apple-touch-icon.png", "site.webmanifest", "search-index.json",
                                  "sitemap.xml", "robots.txt", "insights/feed.xml"}
    broken: Dict[str, set] = {}
    for path, html in ctx.files.items():
        for m in re.finditer(r'(?:href|src)="(/[^"#?]*)', html):
            target = m.group(1)
            if target.startswith("//") or target.startswith("/api/"):
                continue
            rel = target.lstrip("/")
            if rel.startswith("static/"):
                if not (STATIC / rel[len("static/"):]).exists():
                    report.add("error", f"/{path}: missing file {target}")
                continue
            candidate = rel + "index.html" if (rel == "" or rel.endswith("/")) else rel
            if candidate not in generated:
                broken.setdefault(target, set()).add("/" + path)
    level = "error" if ctx.mode == "production" else "warning"
    for target, pages in sorted(broken.items()):
        first = sorted(pages)[0]
        more = f" and {len(pages) - 1} other page(s)" if len(pages) > 1 else ""
        reason = " (not published yet)" if ctx.mode == "production" else ""
        report.add(level, f"broken link to {target}{reason}: from {first}{more}")


def approvals(ctx: Ctx) -> List[str]:
    """Files used by this build whose exact bytes the founder has not approved."""
    approved = ctx.s.approvals.get("approvals", {})
    missing = []
    for rel in sorted(ctx.s.used):
        entry = approved.get(rel)
        if not entry:
            missing.append(f"{rel} (never approved)")
        elif entry.get("sha256") != sha256_file(ROOT / rel):
            missing.append(f"{rel} (changed since it was approved)")
    return missing


def launch_gates(ctx: Ctx, report: Report) -> None:
    site = ctx.s.site
    if not site["organisation"].get("mailing_address"):
        report.add("error", "CASL: every consent request and newsletter must show a mailing address (organisation.mailing_address in content/site.json).")
    for key, c in site["contacts"].items():
        if not c.get("confirmed"):
            report.add("error", f"contact address {c['email']} is not confirmed as live (contacts.{key}.confirmed).")
    for required in ("/privacy/", "/terms/", "/accessibility/"):
        if required.lstrip("/") + "index.html" not in ctx.files:
            report.add("error", f"{required} must be published before launch.")
    if not site["base_url"].startswith("https://"):
        report.add("error", "base_url must use https://")


def published_text(path: str, body: str) -> str:
    """A published file as plain text: an HTML page's visible words, or a JSON file's strings, each as plain text."""
    if path.endswith(".json"):
        try:
            data = json.loads(body)
        except ValueError:
            return academy.plain(body)
        out: List[str] = []

        def walk(x: Any) -> None:
            if isinstance(x, dict):
                for v in x.values():
                    walk(v)
            elif isinstance(x, list):
                for v in x:
                    walk(v)
            elif isinstance(x, str):
                out.append(academy.plain(x))
        walk(data)
        return "\n".join(out)
    return academy.plain(body)


def check_pay_to_begin(ctx: Ctx, report: Report) -> None:
    """Pay to begin (the founder, Mon Dec 14, 2026: "they need to pay to begin any program"). With fees on, the lessons
    reach a learner only from the server, with a place (worker/academy/lessons.json). So no published file may contain
    a passage of a lesson, and no page may offer the lessons for free. The short lines quoted by One Moment and the
    Insights articles are each checked word for word against their lesson elsewhere (chapters.py); none is a whole
    passage."""
    passages = academy.lesson_texts(ctx.s.academy)
    for path, body in sorted(ctx.files.items()):
        if not isinstance(body, str) or not path.endswith((".html", ".json", ".xml", ".txt")):
            continue
        text = published_text(path, body)
        found = [p for p in passages if p in text]
        if found:
            report.add("error", f"{path}: gives away {len(found)} passage(s) of the lessons, which open only with "
                                f"enrolment (pay to begin, Dec 14, 2026): …{found[0][:90]}…")
    for url, text in ctx.texts.items():
        for m in PAY_TO_BEGIN.finditer(text):
            report.add("error", f"{url}: {PAY_TO_BEGIN_MESSAGE}: {snippet(text, m.start(), m.end())}")
    chrome = strip_tags(header(ctx, None, "/") + footer(ctx))
    for m in PAY_TO_BEGIN.finditer(chrome):
        report.add("error", f"site header and footer: {PAY_TO_BEGIN_MESSAGE}: {snippet(chrome, m.start(), m.end())}")
    for path, body in sorted(ctx.files.items()):
        if path.endswith(".html"):
            for desc in re.findall(r'<meta (?:name|property)="(?:description|og:description)" content="([^"]*)"', body):
                for m in PAY_TO_BEGIN.finditer(desc):
                    report.add("error", f"{path}: {PAY_TO_BEGIN_MESSAGE}: in the page's description: {snippet(desc, m.start(), m.end())}")


SCENERY_IMG = re.compile(r'<img\b[^>]*\bsrc="/static/img/scenery/[^"]*"[^>]*>')
DECOR = re.compile(r'<(?:div|figure)\b[^>]*\bclass="(?:scene|hero-scene|hero-sky|scene-art)(?=[\s"])[^"]*"[^>]*>')


def check_design(ctx: Ctx, report: Report) -> None:
    """The site-wide design (Round 2 revised, A; docs/27). Scenery is decoration: hidden from assistive technology,
    its size reserved so nothing jumps as it loads, never preloaded beyond the one opening image. The fees overview
    shows the configured amounts, and the library search above the list is labelled."""
    for path, html in sorted(ctx.files.items()):
        if not path.endswith(".html"):
            continue
        for m in SCENERY_IMG.finditer(html):
            tag = m.group(0)
            if 'alt=""' not in tag or not re.search(r'\bwidth="\d+"', tag) or not re.search(r'\bheight="\d+"', tag):
                report.add("error", f"/{path}: a scenery image needs alt=\"\" and its width and height (decorative, "
                                    f"space reserved; docs/27): {tag[:120]}")
        for m in DECOR.finditer(html):
            if 'aria-hidden="true"' not in m.group(0):
                report.add("error", f"/{path}: decorative art must be hidden from assistive technology "
                                    f"(aria-hidden=\"true\"; docs/27): {m.group(0)[:100]}")
        if re.search(r'<link\b[^>]*rel="preload"[^>]*as="image"', html):
            report.add("error", f"/{path}: an image is preloaded; the openings use no extra preloads (docs/27)")
        if html.count('fetchpriority="high"') > 1:
            report.add("error", f"/{path}: more than one image asks for high priority; one landscape per opening (docs/27)")
        if "data-library-search" in html and not (re.search(r'<label\b[^>]*\sfor="library-q"', html)
                                                  and re.search(r'<input\b[^>]*\sid="library-q"', html)):
            report.add("error", f"/{path}: the library search field has lost its label (docs/27)")
    page = ctx.files.get("academy/enrolment/index.html")
    if page and pricing.commerce_on(ctx.s.pricing):
        p = ctx.s.pricing
        shown = [academy.plain(a) for a in re.findall(r'<p class="fee-card-amount">(.*?)</p>', page, re.S)]
        wanted = [pricing.money(x["amount"], p) for x in p["individual"]]
        if [s.split(" to the learner")[0].strip() for s in shown] != wanted:
            report.add("error", f"/academy/enrolment/: the fee cards show {shown or 'nothing'}, not the configured "
                                f"amounts {wanted} (content/pricing.json; docs/27)")
        if p["commerce"] == "test" and 'id="test-mode"' not in page:
            report.add("error", "/academy/enrolment/: payments are in test mode but the page no longer says so (docs/27)")


# The Global Summit was retired on Dec 15, 2026 (2027 brief: "No conference or Summit business remains"; docs/28).
# Its addresses answer 410 from the Worker (content/retired.json), so the build stops if anything brings it back: a
# page, link, redirect, search entry or sitemap line under a retired address, or the summit named as our own event.
# Any other "summit" (another organization's, in a source) is only a warning, for a person to look at.
OUR_SUMMIT = re.compile(r"(?i)\b(global|inaugural|autonuity|educational|our|annual)\s+summit\b|\bsummit\s+(tickets?|interest|registry|"
                        r"sponsor\w*|20[2-3]\d)\b|\bsummit-interest\b")
ANY_SUMMIT = re.compile(r"(?i)\bsummits?\b")


def check_retired(ctx: Ctx, report: Report) -> None:
    from . import outputs  # outputs imports this module's neighbours; imported here to keep the order simple
    prefixes = [r["prefix"] for r in ctx.retired.get("routes", [])] if ctx.retired else []
    if not prefixes:
        report.add("error", "content/retired.json: the retired Global Summit addresses are missing (docs/28)")

    def retired(url: str) -> bool:
        path = url.split("#")[0].split("?")[0]
        return any(path == p or path.startswith(p + "/") for p in prefixes)

    for path in ctx.files:
        if retired("/" + path):
            report.add("error", f"{path}: a page at a retired address (docs/28): the Worker answers it with 410")
    for url, _ in ctx.sitemap:
        if retired(url):
            report.add("error", f"sitemap: lists a retired address: {url}")
    for entry in ctx.search:
        if retired(entry["u"]) or OUR_SUMMIT.search(f"{entry['t']} {entry.get('s', '')}"):
            report.add("error", f"search index: a retired entry: {entry['u']}")
    for source, target, _ in outputs.REDIRECTS:
        if retired(source) or retired(target):
            report.add("error", f"_redirects: {source} -> {target} touches a retired address: it answers 410 instead")
    link = re.compile(r'(?:href|src|action|content)="([^"]*)"')
    for path, body in ctx.files.items():
        for m in link.finditer(body):
            value = m.group(1)
            local = value[len(ctx.base):] if value.startswith(ctx.base) else value
            if local.startswith("/") and retired(local):
                report.add("error", f"{path}: links to a retired address: {value}")
        text = strip_tags(body)
        for m in OUR_SUMMIT.finditer(text):
            report.add("error", f"{path}: names the retired Global Summit: {snippet(text, m.start(), m.end())}")
        if not OUR_SUMMIT.search(text):
            for m in ANY_SUMMIT.finditer(text):
                report.add("warning", f"{path}: mentions a summit: check it is someone else's, not ours: "
                                      f"{snippet(text, m.start(), m.end())}")
                break
    for name in ("css/site.css", "js/site.js"):
        body = (STATIC / name).read_text(encoding="utf-8")
        if any(f'"{p}' in body or f"'{p}" in body for p in prefixes) or OUR_SUMMIT.search(body):
            report.add("error", f"static/{name}: still refers to the retired Global Summit")


# The 2027 pages, kept out of search and the sitemap until the founder approves their content (docs/28, 28.5).
PREVIEW_PREFIXES = ("/workshops/", "/academy/family/", "/check/")
ENQUIRY_FORM = '<form class="form enq" data-enquiry'
# Where each pending social account would live, by its label in content/site.json (social_pending).
SOCIAL_HOSTS = {"instagram": r"instagram\.com", "x": r"x\.com|twitter\.com", "tiktok": r"tiktok\.com"}


RETIRED_LINK = re.compile(r'href="(/(?:workshops|unlock)(?:[/?#][^"]*)?)"')
WORKSHOP_WORD = re.compile(r"\bworkshops?\b", re.IGNORECASE)


def check_platform_only(ctx: Ctx, report: Report) -> None:
    """Prompt 03 (Fri Dec 18, 2026): AUTONUITY is exclusively a digital education platform.
    - no page links to a retired workshop address, and no retired offer is shown, requested or put on the roadmap
      (errors in every build);
    - no page's words mention workshops: a warning in the private preview, an error in a production build (the
      retired pages, which explain the change, are not pages of the site);
    - the proposed plans (content/plans.json) stay out of a production build until the founder approves their display."""
    for path, body in sorted(ctx.files.items()):
        if isinstance(body, str) and path.endswith(".html"):
            for target in sorted(set(RETIRED_LINK.findall(body))):
                report.add("error", f"/{path}: links to {target}, retired with the workshops on Dec 18, 2026 (Prompt 03)")
    cat = ctx.s.catalogue
    for oid in sorted(set(ctx.shown_offers) | set(ctx.coming_offers)):
        o = catalogue.resolve(cat, oid)
        if o is not None and catalogue.is_retired(cat, o):
            where = ", ".join(sorted(ctx.shown_offers.get(oid, set()) | ctx.coming_offers.get(oid, set())))
            report.add("error", f"{where}: shows {oid}, an offer retired on Dec 18, 2026 (content/catalogue.json, retired)")
    for month, item in catalogue.roadmap(cat):
        for oid in item.get("offers") or []:
            o = catalogue.resolve(cat, oid)
            if o is not None and catalogue.is_retired(cat, o):
                report.add("error", f"content/catalogue.json: the roadmap for {month} still offers {oid}, which is retired")
    for url, text in sorted(ctx.texts.items()):
        if not url.startswith("/"):
            continue
        n = len(WORKSHOP_WORD.findall(text))
        if n:
            if ctx.dev:
                report.add("warning", f"{url}: mentions workshops {n} time(s), though AUTONUITY is a digital education "
                                      "platform only (Prompt 03): fine for the private preview, not for a public build")
            else:
                report.add("error", f"{url}: mentions workshops {n} time(s); AUTONUITY is a digital education platform "
                                    "only (Prompt 03, Dec 18, 2026)")
    plans = getattr(ctx.s, "plans", None) or {}
    pending = [p["id"] for p in plans.get("plans", []) if p.get("show", True) and (p.get("approvals") or {}).get("display") is not True]
    if pending and "pricing/index.html" in ctx.files:
        line = (f"/pricing/: shows the proposed plans ({', '.join(pending)}) without the founder's display approval "
                "(content/plans.json)")
        report.add("warning" if ctx.dev else "error", line + (": fine for the private preview" if ctx.dev else ""))


def check_workshops(ctx: Ctx, report: Report) -> None:
    """Workshop requests and the 2027 pages (docs/28, 28.5):
    - every page content/enquiries.json lists is built, with exactly one request form, sending its own address;
      no other page has a request form;
    - the 2027 pages stay out of search and the sitemap until their content is approved (and unchanged since);
    - the launch bio stays off until the founder writes it in and confirms it, and its wording appears nowhere before
      then; a page shows a request form only while its offers are open this quarter;
    - the site never moves to a domain listed as unverified or deferred, and no pending social account is linked."""
    from .workshop_pages import launch_bio_on, route_offers
    routes = ctx.s.enquiries["routes"]
    for route in routes:
        if not route_offers(ctx, route, every_quarter=True):
            # Every offer here is retired (Prompt 03, Dec 18, 2026): the route stays in the HQ contract
            # (workshop.enquiry.v1), with no page, no form and no offer the server will accept.
            continue
        body = ctx.files.get(route.lstrip("/") + "index.html")
        if body is None:
            report.add("error", f"content/enquiries.json: {route} takes workshop requests, but no page is built there")
            continue
        count = body.count(ENQUIRY_FORM)
        if not route_offers(ctx, route):
            # Every offer here opens in a later quarter (content/catalogue.json, schedule): no form until then.
            if count:
                report.add("error", f"{route}: shows a request form, but its offers open in a later quarter")
            continue
        if count != 1:
            report.add("error", f"{route}: needs exactly one workshop request form (it has {count})")
        elif f'<input type="hidden" name="route" value="{route}">' not in body:
            report.add("error", f"{route}: its request form does not send this page's own address")
    for path, body in sorted(ctx.files.items()):
        if path.endswith(".html") and ENQUIRY_FORM in body:
            url = "/" + path[: -len("index.html")] if path.endswith("index.html") else "/" + path
            if url not in routes:
                report.add("error", f"{url}: has a workshop request form but is not listed in content/enquiries.json")

    approvals = ctx.s.approvals.get("approvals", {})
    listed = {url for url, _ in ctx.sitemap} | {e["u"] for e in ctx.search}
    for stem, page in ctx.s.pages.items():
        url = str(page.get("url", ""))
        source = f"content/pages/{stem}.json"
        entry = approvals.get(source) or {}
        current = entry.get("sha256") == sha256_file(ROOT / source)
        if url.startswith(PREVIEW_PREFIXES) and not current and url in listed:
            report.add("error", f"{url}: a 2027 page is in search or the sitemap before its content is approved "
                                f"({source}): keep it noindex until then")

    bios = ctx.s.site["founder"].get("bios") or {}
    launch = bios.get("launch") or {}
    if launch.get("enabled") is True and not launch.get("confirmed_on"):
        report.add("error", "content/site.json: the launch bio is enabled without the date the founder confirmed "
                            "it (founder.bios.launch.confirmed_on)")
    if launch.get("enabled") is True and not launch.get("text"):
        report.add("error", "content/site.json: the launch bio is enabled, but its text is empty (founder.bios.launch)")
    if not launch_bio_on(bios) and launch.get("text"):
        short = (bios.get("short") or {}).get("text", "")
        fragments = [f for f in re.split(r"[.,]\s+", launch["text"]) if len(f) > 40 and f not in short]
        for path, body in sorted(ctx.files.items()):
            text = strip_tags(body) if path.endswith(".html") else body
            if any(f in text for f in fragments):
                report.add("error", f"{path}: shows the launch bio before the founder has confirmed it")

    domains = ctx.s.site.get("domains") or {}
    hosts = [domains.get("preferred") or {}] + list(domains.get("optional") or []) + list(domains.get("deferred") or [])
    base_host = re.sub(r"^https?://", "", ctx.s.site["base_url"]).split("/")[0].lower()
    for d in hosts:
        host = str(d.get("host", "")).lower()
        if host and d.get("verified") is not True and (base_host == host or base_host.endswith("." + host)):
            # A warning in the private preview, an error for any public build (the same rule as the addresses below).
            report.add("warning" if ctx.dev else "error",
                       f"content/site.json: base_url uses {host}, which is not verified yet (domains)")
    # Addresses on a recorded domain that is not verified yet (the founder's sweep, Dec 16, 2026): shown in the private
    # preview, never in a public build until the founder has verified the domain and its mailboxes.
    unverified = [str(d.get("host", "")).lower() for d in hosts if d.get("host") and d.get("verified") is not True]
    seen: Dict[Tuple[str, str], int] = {}
    for path, body in sorted(ctx.files.items()):
        if not isinstance(body, str):
            continue
        for m in EMAIL.finditer(body):
            addr = m.group(0).lower()
            for host in unverified:
                if addr.endswith("@" + host):
                    seen[(addr, host)] = seen.get((addr, host), 0) + 1
    for (addr, host), n in sorted(seen.items()):
        if ctx.dev:
            report.add("warning", f"{addr} ({n} places) is on {host}, which is not verified yet (domains): fine for the "
                                  "private preview; a public build waits until the domain and its mailbox are verified")
        else:
            report.add("error", f"{addr} ({n} places) is on {host}, which is not verified yet (domains): verify the "
                                "domain and its mailbox before a public build")

    # The founder's bio (Thu Dec 17, 2026) says the self-paced courses are "at autonuity.ai": a bare mention of the
    # preferred domain names it as the site's address, which is true only once the site is served from it. Fine for
    # the private preview; a public build waits until base_url is on that domain (and so verified, above).
    pref = str((domains.get("preferred") or {}).get("host", "")).lower()
    if pref and not (base_host == pref or base_host.endswith("." + pref)):
        bare = re.compile(r"(?<![@\w.-])" + re.escape(pref) + r"(?![\w-])", re.IGNORECASE)
        named = sorted(u for u, t in ctx.texts.items() if bare.search(t))
        if named:
            where = ", ".join(named[:4]) + (f" and {len(named) - 4} more" if len(named) > 4 else "")
            if ctx.dev:
                report.add("warning", f"{where}: names {pref} as the site's address before the site has moved there "
                                      f"(base_url is on {base_host}): fine for the private preview")
            else:
                report.add("error", f"{where}: names {pref} as the site's address before the site has moved there "
                                    f"(base_url is on {base_host}): move the site there first, or take the address out")

    pending = [i for i in (ctx.s.site.get("social_pending") or {}).get("items", []) if i.get("verified") is not True]
    for item in pending:
        for s_ in ctx.s.site.get("social", []):
            if s_.get("label") == item.get("label") and s_.get("handle") == item.get("handle"):
                report.add("error", f"content/site.json: {item.get('label')} {item.get('handle')} is listed in social "
                                    "before its destination is verified")
        handle = re.escape(str(item.get("handle", "")).lstrip("@").lower())
        if not handle:
            continue
        hosts = SOCIAL_HOSTS.get(str(item.get("label", "")).lower(), "|".join(SOCIAL_HOSTS.values()))
        link = re.compile(r'href="https?://(?:www\.)?(?:' + hosts + r')/@?' + handle + r'(?:[/?#"])', re.IGNORECASE)
        for path, body in sorted(ctx.files.items()):
            if path.endswith(".html") and link.search(body):
                report.add("error", f"{path}: links to {item.get('label')} {item.get('handle')} before the account is verified")


def check_no_em_dash(ctx: Ctx, report: Report) -> None:
    """No em dash anywhere the site publishes (the founder's Launch Playbook request of Dec 16, 2026): pages, feeds and
    data, the scripts and styles, and the Academy's public text. Every build stops."""
    dash = chr(0x2014)
    for path, body in sorted(ctx.files.items()):
        if isinstance(body, str) and dash in body:
            report.add("error", f"{path}: {body.count(dash)} em dash(es): use a comma, colon, full stop or parentheses")
    for folder in ("js", "css"):
        for path in sorted((ROOT / "static" / folder).rglob("*")):
            if path.is_file() and dash in path.read_text(encoding="utf-8", errors="replace"):
                report.add("error", f"{path.relative_to(ROOT)}: an em dash")
    for tier, pkg in ctx.s.academy["programmes"].items():
        text = academy.text_of(academy.public_package(ctx.s.academy["config"], pkg))
        if dash in text:
            report.add("warning", f"AUTONUITY Academy {tier}: {text.count(dash)} em dash(es) in the programme's public text")


def run(ctx: Ctx) -> Report:
    report = Report()
    chrome = strip_tags(header(ctx, None, "/") + footer(ctx))
    lint_text("site header and footer", chrome, report)
    if not GUARD_TERMS:
        report.add("error" if ctx.mode == "production" else "warning",
                   "the founder's guard list is missing or empty: private/publication-guard.txt (see README)")
    for url, text in ctx.texts.items():
        lint_text(url, text, report, allow=ctx.lint_allow.get(url))
        for m in PLACEHOLDER.finditer(text):
            report.add("error" if ctx.mode == "production" else "warning",
                       f"{url}: unresolved placeholder {m.group(0)}")
    # North Star's own pages: a description there speaks of North Star even in a sentence that doesn't name it, so the
    # word "free" in it calls North Star free (the simulator page's said "Free, with no account." until Dec 13, 2026).
    # A free simulation or demonstration may be named there since Dec 16, 2026 (FREE_WORD).
    for page in ctx.s.pages.values():
        desc = page.get("description")
        if (isinstance(desc, str) and str(page.get("url", "")).startswith("/academy/north-star/")
                and FREE_WORD.search(desc)):
            report.add("error", f"{page['url']}: {NOT_FREE_MESSAGE}: in the page's description")
    for problem in faq_free_problems(ctx.s.pages):
        report.add("error", problem)
    for path in sorted(CONTENT.rglob("*")):
        if path.is_file() and path.suffix in (".json", ".md") and path.name != "approvals.json":
            raw = path.read_text(encoding="utf-8")
            for pattern, message in PRIVATE[:3]:
                for m in pattern.finditer(raw):
                    report.add("error", f"{path.relative_to(ROOT)}: {message}: {snippet(raw, m.start(), m.end())}")
    for resource in ctx.s.resources:
        for src in resource.sources:
            if not src.get("verified"):
                report.add("error" if (ctx.mode == "production" and not resource.is_draft) else "warning",
                           f"{resource.id}: source not yet verified: {src.get('title')}")
    check_links(ctx, report)
    check_design(ctx, report)
    check_retired(ctx, report)
    check_workshops(ctx, report)
    check_platform_only(ctx, report)
    for problem in plans.problems(ctx.s.plans):
        report.add("error", problem)
    # Mentor: Show Me How (docs/36): every plan checked, every combination of answers resolved.
    for problem in tutorials.problems(ctx.s.tutorials):
        report.add("error", problem)
    for t in ctx.s.tutorials:
        if t.get("status") != "approved":
            report.add("error" if ctx.mode == "production" else "warning",
                       f"Mentor tutorial {t['id']} is a draft: it awaits the founder's approval and independent review "
                       "(content/tutorials/)")
    check_no_em_dash(ctx, report)
    # North Star: every package must follow the shared format (docs/18), whoever wrote it.
    for problem in northstar.problems(ctx.s.northstar):
        report.add("error", problem)
    for problem in northstar.public_problems(ctx.s.ns_public, set(ctx.s.academy["programmes"])):
        report.add("error", problem)
    # AUTONUITY Academy: every programme follows academy/1.0 (docs/19); its learner-facing text passes the same
    # publication checks as every page; and no published file may contain anything from the secure banks.
    resource_ids = {r.id for r in ctx.s.resources}
    for problem in academy.problems(ctx.s.academy, resource_ids):
        report.add("error", problem)
    for tier, pkg in ctx.s.academy["programmes"].items():
        lint_text(f"AUTONUITY Academy {tier}", academy.text_of(academy.public_package(ctx.s.academy["config"], pkg)), report,
                  fiction=True)
        if pkg["secure"]:
            lint_text(f"AUTONUITY Academy {tier} (assessments)", academy.text_of(pkg["secure"]), report, fiction=True)
    secrets_ = academy.secure_texts(ctx.s.academy)
    for path, body in ctx.files.items():
        if academy.CANARY in body or any(s in body for s in secrets_):
            report.add("error", f"{path}: contains secure assessment content (answer keys must never be published)")
    if pricing.commerce_on(ctx.s.pricing):
        check_pay_to_begin(ctx, report)
    # Its certificate form asks for consent to updates in the browser (static/js/academy-learn.js), so every page that
    # loads it must carry the site's sender line, with the mailing address once it is set (CASL; academy_pages.py).
    expected_sender = f'<template id="ac-sender">{sender_line(ctx)}</template>'
    for path, body in sorted(ctx.files.items()):
        if path.endswith(".html") and "/static/js/academy-learn.js" in body and expected_sender not in body:
            report.add("error", f"{path}: the Academy's updates checkbox lacks the sender details every consent request "
                                "needs (CASL): the site's sender line, from content/site.json")
    # Impact: a figure appears only with the date it was verified and its source. Nothing else is ever shown.
    for m in ctx.s.impact["metrics"]:
        if m.get("value") is not None and not (m.get("as_of") and m.get("source")):
            report.add("error", f"content/impact.json: '{m['id']}' shows a figure without its verification date "
                                "and source (as_of and source): unverified figures are never published")
    for problem in registry.check_form(ctx.s.forms):
        report.add("error", problem)
    for w in ctx.s.warnings:
        report.add("warning", w)
    # AUTONUITY Academy's fees (content/pricing.json): a public site never runs test payments, and live payments wait
    # for the founder's "before launch" checks (docs/20).
    if ctx.mode != "production":
        for w in pricing.dev_warnings(ctx.s.pricing):
            report.add("warning", w)
        for w in catalogue.dev_warnings(ctx.s.catalogue):
            report.add("warning", w)
        for w in academy.length_report(ctx.s.academy):
            report.add("warning", w)
    # The phone card the free check offers (docs/28, 28.4): a production build never ships a missing, outdated or
    # hand-changed card file. And no page shows a catalogue offer without the founder's display approval.
    if check.URL.strip("/") + "/index.html" in ctx.files:
        for problem in check.card_problems(ctx.s.check):
            report.add("error" if ctx.mode == "production" else "warning", problem)
    # No page shows an offer before its quarter, in any build (the January 2027 playbook: no premature promotion).
    for problem in catalogue.shown_early(ctx.s.catalogue, ctx.shown_offers):
        report.add("error", problem)
    if ctx.mode == "production":
        # A coming offer's price and terms are on show too, so it waits for the founder's display approval as well.
        shown = {k: ctx.shown_offers.get(k, set()) | ctx.coming_offers.get(k, set())
                 for k in set(ctx.shown_offers) | set(ctx.coming_offers)}
        for problem in catalogue.shown_unapproved(ctx.s.catalogue, shown):
            report.add("error", problem)
    if ctx.mode == "production":
        for problem in pricing.launch_problems(ctx.s.pricing):
            report.add("error", problem)
        launch_gates(ctx, report)
        for problem in northstar.launch_problems(ctx.s.northstar):
            report.add("error", problem)
        for problem in northstar.public_launch_problems(ctx.s.ns_public):
            report.add("error", problem)
        for problem in academy.launch_problems(ctx.s.academy):
            report.add("error", problem)
        for item in approvals(ctx):
            report.add("error", f"not approved: {item}")
    return report
