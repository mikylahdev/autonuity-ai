#!/usr/bin/env python3
"""Tests for a platform-only site (Prompt 03, Fri Dec 18, 2026; before then, the workshop pages and requests of docs/28,
28.5). Nothing to install, nothing leaves this computer.

  python3 tools/test_workshops.py           run them all
  python3 tools/test_workshops.py -v        one line per test

What they cover
  - the retired workshops: no workshop page, the old addresses redirected to a digital successor (or 410 for /unlock),
    no link to them, no retired offer shown, opened, requested or on the roadmap in any quarter, and the build check
    that stops each of these;
  - the request system: its routes stay the HQ contract's (workshop.enquiry.v1), no page has a request form and the
    server accepts no offer, in any quarter;
  - the quarters (content/catalogue.json, schedule): no page shows an offer before its quarter; the programmes open
    in turn; the gift card waits for the fourth quarter;
  - the proposed plans on /pricing/: amounts in words, labelled Proposed, nothing that buys, and a production build
    that stops until the founder approves their display;
  - a production build: it stops on offers shown without display approval, and never shows the household drafts;
  - the founder's bios: the launch bio only when written in, enabled and confirmed with a date;
  - the domain plan and pending social accounts: never the base address or a link before they are verified;
  - the institution pages: no packages and no request form.
The build checks are tried on in-memory copies of the site.
"""
from __future__ import annotations

import json
import re
import sys
import unittest
from html.parser import HTMLParser
from pathlib import Path
from typing import Any, Dict, List

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
from generator import catalogue, checks, enquiries, workshop_pages  # noqa: E402
from generator.build import render  # noqa: E402
from generator.util import strip_tags  # noqa: E402

GIFT_CARD = "/academy/family/gift-card/"
PREVIEW_ONLY = ["/academy/family/", "/check/", GIFT_CARD]
# The request routes of the HQ contract (workshop.enquiry.v1). Every offer on them is retired (Prompt 03, Dec 18, 2026),
# so no page takes a request and the server accepts none, in any quarter; the routes stay because the contract does.
CONTRACT_ROUTES = ["/workshops/seniors/", "/workshops/sponsor/", "/academy/institutions/corporations/",
                   "/academy/institutions/schools/", "/academy/institutions/universities-and-colleges/"]
QUARTERS = ("2027-01", "2027-04", "2027-09", "2027-12")
EVERY_QUARTER = "2027-12"  # the gift card is open by then
INSTITUTION_PAGES = ["/academy/institutions/", "/academy/institutions/community-organizations/",
                     "/academy/institutions/educators/", "/academy/institutions/libraries/",
                     "/academy/institutions/partners/", "/academy/institutions/public-institutions/",
                     "/academy/institutions/portal/", "/academy/institutions/corporations/",
                     "/academy/institutions/schools/", "/academy/institutions/universities-and-colleges/"]
AMOUNT = re.compile(r"^(?:From )?\d{1,3}(?:,\d{3})* (?:Canadian|US) dollars$")
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}


def page(ctx: Any, url: str) -> str:
    return ctx.files[url.lstrip("/") + "index.html"]


_PRODUCTION: List[Any] = []


def production() -> Any:
    """One production build for every test that needs it (it takes a few seconds)."""
    if not _PRODUCTION:
        _PRODUCTION.extend(render("production"))
    return _PRODUCTION[0], _PRODUCTION[1]


class Cards(HTMLParser):
    """The package cards of a page: offer id and visible text of each li.pkg, nested markup included."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.cards: List[Dict[str, str]] = []
        self.cur: Dict[str, Any] = {}
        self.depth = 0

    def handle_starttag(self, tag: str, attrs: List[Any]) -> None:
        a = dict(attrs)
        if not self.cur and tag == "li" and "pkg" in (a.get("class") or "").split():
            self.cur, self.depth = {"offer": a.get("data-offer", ""), "text": []}, 1
        elif self.cur and tag not in VOID:
            self.depth += 1

    def handle_startendtag(self, tag: str, attrs: List[Any]) -> None:
        pass  # self-closing (<path/>): opens and closes at once

    def handle_endtag(self, tag: str) -> None:
        if self.cur:
            self.depth -= 1
            if self.depth == 0:
                self.cards.append({"offer": self.cur["offer"], "text": " ".join("".join(self.cur["text"]).split())})
                self.cur = {}

    def handle_data(self, data: str) -> None:
        if self.cur:
            self.cur["text"].append(data)


def cards(body: str) -> List[Dict[str, str]]:
    parser = Cards()
    parser.feed(body)
    return parser.cards


def errors_of(ctx: Any) -> List[str]:
    report = checks.Report()
    checks.check_workshops(ctx, report)
    return report.errors


class Pages(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.ctx, cls.report = render("dev")

    def test_the_workshop_pages_are_gone_and_the_build_is_clean(self) -> None:
        for path in self.ctx.files:
            self.assertFalse(path.startswith(("workshops/", "unlock/", "community/events/")), path)
        for url in ("/academy/family/", "/mentor/", "/pricing/", "/safety/"):
            self.assertIn(url.lstrip("/") + "index.html", self.ctx.files, url)
        self.assertEqual(self.report.errors, [])
        self.assertEqual(errors_of(self.ctx), [])
        self.assertEqual(catalogue.current(self.ctx.s.catalogue), "2027-01")

    def test_no_page_shows_an_offer_before_its_quarter_and_the_check_stops_one(self) -> None:
        self.assertEqual(catalogue.shown_early(self.ctx.s.catalogue, self.ctx.shown_offers), [])
        later = {o["id"] for o in self.ctx.s.catalogue["offers"] if not catalogue.is_open(self.ctx.s.catalogue, o)}
        self.assertTrue({"school-rates", "holiday-four"} <= later)
        self.assertFalse(later & set(self.ctx.shown_offers), "a later offer is registered as shown")
        ctx, _ = render("dev")
        ctx.shown_offers["school-rates"] = {"/about/"}
        text = "\n".join(checks.run(ctx).errors)
        self.assertIn("content/catalogue.json: school-rates opens in 2027-04, but /about/ shows it while the site "
                      "presents 2027-01", text)

    def test_no_retired_offer_opens_shows_or_takes_a_request_in_any_quarter(self) -> None:
        for quarter in QUARTERS:
            ctx, report = render("dev", month=quarter)
            self.assertEqual(report.errors, [], quarter)
            cat = ctx.s.catalogue
            retired = {o["id"] for o in cat["offers"] if catalogue.is_retired(cat, o)}
            self.assertTrue({"residence-90", "guardian-sponsor", "family-addition", "school-campus"} <= retired)
            self.assertFalse(retired & (set(ctx.shown_offers) | set(ctx.coming_offers)), quarter)
            self.assertFalse([oid for oid in retired if catalogue.is_open(cat, catalogue.resolve(cat, oid))], quarter)
            for _, item in catalogue.roadmap(cat):
                self.assertFalse(retired & set(item.get("offers") or []), f"{item['id']} in {quarter}")
            rules = enquiries.rules(ctx.s.enquiries, cat)["routes"]
            self.assertEqual({r: v["offers"] for r, v in rules.items()}, {r: {} for r in CONTRACT_ROUTES}, quarter)
            for path, body in ctx.files.items():
                if path.endswith(".html"):
                    self.assertNotIn("data-enquiry", body, f"{path} in {quarter}")
            self.assertEqual(GIFT_CARD.lstrip("/") + "index.html" in ctx.files, quarter == EVERY_QUARTER, quarter)
        with self.assertRaises(ValueError):
            render("production", month="2027-04")

    def test_q1_is_senior_only_and_the_other_programmes_show_when_they_open(self) -> None:
        import re as regex
        hub = page(self.ctx, "/academy/")
        self.assertEqual(regex.findall("/academy/enrolment/[?]programme=([a-z]+)", hub), ["senior"])
        for tier, when in (("kids", "April 2027"), ("junior", "April 2027"), ("youth", "April 2027"),
                           ("professional", "April 2027"), ("foundations", "September 2027")):
            body = page(self.ctx, f"/academy/programmes/{tier}/")
            self.assertIn(f"Coming {when}", body, tier)
            self.assertNotIn("/academy/enrolment/?programme=", body, tier)
            self.assertFalse(catalogue.programme_open(self.ctx.s.catalogue, tier), tier)
        self.assertIn("/academy/enrolment/?programme=senior", page(self.ctx, "/academy/programmes/senior/"))
        self.assertTrue(catalogue.programme_open(self.ctx.s.catalogue, "senior"))
        self.assertFalse(any(o["kind"] == "membership" and o.get("launch") for o in self.ctx.s.catalogue["offers"]),
                         "no annual membership in the 2027 launch")

    def test_the_roadmap_and_notify_me_are_on_the_programmes_page(self) -> None:
        body = page(self.ctx, "/academy/")
        self.assertIn('id="roadmap"', body)
        self.assertIn('data-form="notify"', body)
        self.assertEqual(body.count('data-preselect="interest='), 5, "one Notify me for each later roadmap item")
        for words in ("Available now", "Coming April 2027", "Coming September 2027", "Coming December 2027"):
            self.assertIn(words, strip_tags(body), words)

    def test_the_2027_pages_stay_out_of_search_and_the_sitemap(self) -> None:
        listed = {u for u, _ in self.ctx.sitemap} | {e["u"] for e in self.ctx.search}
        for url in PREVIEW_ONLY:
            self.assertNotIn(url, listed, url)
        for url in INSTITUTION_PAGES[-3:]:
            self.assertIn(url, {u for u, _ in self.ctx.sitemap}, f"{url}: the institution pages stay listed (a decision in docs/28)")

    def test_the_check_stops_a_2027_page_listed_before_approval(self) -> None:
        ctx, _ = render("dev")
        ctx.sitemap.append(("/academy/family/", ""))
        ctx.search.append({"t": "The free check", "u": "/check/", "s": "", "k": "Page"})
        text = "\n".join(errors_of(ctx))
        self.assertIn("/academy/family/: a 2027 page is in search or the sitemap before its content is approved", text)
        self.assertIn("/check/: a 2027 page is in search or the sitemap", text)

    def test_the_institution_pages_have_no_packages_or_request_form(self) -> None:
        for url in INSTITUTION_PAGES:
            body = page(self.ctx, url)
            self.assertNotIn("pkg-cards", body, url)
            self.assertNotIn("data-enquiry", body, url)


class Retired(unittest.TestCase):
    """Workshops, their sponsorships, seats and events were retired on Fri Dec 18, 2026 (Prompt 03): their addresses
    redirect to a digital successor or answer 410, nothing links to them, and the check stops any that comes back."""
    @classmethod
    def setUpClass(cls) -> None:
        cls.ctx, cls.report = render("dev")

    def test_old_addresses_redirect_to_their_digital_successors(self) -> None:
        from generator import outputs
        redirects = {src: (dst, code) for src, dst, code in outputs.REDIRECTS}
        for src, dst in (("/workshops/", "/academy/"), ("/workshops/seniors/", "/academy/programmes/senior/"),
                         ("/workshops/sponsor/", "/academy/sponsor/"), ("/community/events/", "/community/")):
            self.assertEqual(redirects[src], (dst, 301), src)
            self.assertEqual(redirects[src.rstrip("/")], (dst, 301), src)
            self.assertIn(dst.lstrip("/") + "index.html", self.ctx.files, dst)
        routes = {r["prefix"]: r for r in json.loads((ROOT / "content/retired.json").read_text(encoding="utf-8"))["routes"]}
        self.assertEqual(routes["/unlock"]["status"], 410)

    def test_no_page_links_to_a_retired_address(self) -> None:
        for path, body in self.ctx.files.items():
            if isinstance(body, str) and path.endswith(".html"):
                self.assertIsNone(re.search(r'href="/(?:workshops|unlock|community/events)\b', body), path)

    def test_the_check_stops_a_retired_link_or_offer(self) -> None:
        ctx, _ = render("dev")
        ctx.files["about/index.html"] += '<a href="/workshops/seniors/#request">Book</a>'
        ctx.shown_offers["residence-90"] = {"/about/"}
        report = checks.Report()
        checks.check_platform_only(ctx, report)
        text = "\n".join(report.errors)
        self.assertIn("/about/index.html: links to /workshops/seniors/#request, retired with the workshops", text)
        self.assertIn("/about/: shows residence-90, an offer retired on Dec 18, 2026", text)

    def test_workshop_words_warn_in_the_preview_and_stop_a_public_build(self) -> None:
        ctx, _ = render("dev")
        ctx.texts["/about/"] += " Book a workshop for your team."
        report = checks.Report()
        checks.check_platform_only(ctx, report)
        self.assertTrue(any(w.startswith("/about/: mentions workshops 1 time(s)") for w in report.warnings))
        self.assertFalse([e for e in report.errors if "mentions workshops" in e])
        warned = sorted(w.split(":")[0] for w in self.report.warnings if "mentions workshops" in w)
        stopped = sorted(e.split(":")[0] for e in production()[1].errors if "mentions workshops" in e)
        self.assertEqual(warned, stopped)


class Requests(unittest.TestCase):
    """The request system stays for the HQ contract (workshop.enquiry.v1), with nothing left to request."""
    def test_the_routes_are_still_the_contract_s(self) -> None:
        ctx, _ = render("dev")
        self.assertEqual(sorted(ctx.s.enquiries["routes"]), sorted(enquiries.contract_routes()))
        self.assertEqual(sorted(enquiries.contract_routes()), sorted(CONTRACT_ROUTES))


class Plans(unittest.TestCase):
    """The proposed plans on /pricing/ (Prompt 03, section 06): in words, labelled Proposed, nothing to buy."""
    @classmethod
    def setUpClass(cls) -> None:
        cls.ctx, cls.report = render("dev")
        body = page(cls.ctx, "/pricing/")
        cls.main = body[body.index("<main"):body.index("</main>")]

    def test_every_plan_is_proposed_with_its_amount_in_words(self) -> None:
        text = " ".join(strip_tags(self.main).split())
        for words in ("No charge", "9.99 Canadian dollars a month", "24.99 Canadian dollars a month", "Priced for each organization"):
            self.assertIn(words, text)
        self.assertEqual(self.main.count('id="plan-'), 4)
        self.assertGreaterEqual(text.count("Proposed"), 4)
        self.assertNotRegex(text, r"\$\s?\d")

    def test_nothing_on_the_page_can_buy_or_collect_payment_details(self) -> None:
        self.assertNotIn("<form", self.main)
        self.assertNotRegex(self.main, r'href="/academy/enrol/|checkout|data-pay')

    def test_a_production_build_stops_while_a_plan_lacks_display_approval(self) -> None:
        line = "/pricing/: shows the proposed plans (free, individual, household, enterprise) without the founder's display approval"
        self.assertIn(line, "\n".join(self.report.warnings))
        self.assertIn(line, "\n".join(production()[1].errors))


class Production(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.dev, _ = render("dev")
        cls.ctx, cls.report = production()

    def test_a_production_build_stops_on_offers_without_display_approval(self) -> None:
        text = "\n".join(self.report.errors)
        for oid, pages in self.dev.shown_offers.items():
            offer = catalogue.resolve(self.dev.s.catalogue, oid)
            if not offer["approvals"]["display"]:
                self.assertIn(f"{offer['id']} (version {offer['version']}) is shown on", text, oid)

    def test_a_production_build_never_shows_the_household_drafts(self) -> None:
        self.assertIn("Household Pass", page(self.dev, "/academy/family/"))
        for path, body in self.ctx.files.items():
            self.assertNotIn("pkg-draft", body, path)
            self.assertNotIn("Development build only", body, path)


class Bios(unittest.TestCase):
    def setUp(self) -> None:
        self.ctx, _ = render("dev")
        self.bios = self.ctx.s.site["founder"]["bios"]

    # A fictional bio, for these tests only: the real launch wording is the founder's to write in (docs/28, 28.9).
    TEST_BIO = "Alex Example is a fictional founder who exists only for this test of the launch switch and its date."

    def test_the_launch_bio_is_on(self) -> None:
        # The public copy keeps the bio to the founder's role and focus (no education or location details).
        launch = self.bios["launch"]
        self.assertEqual((launch["enabled"], launch["confirmed_on"]), (True, "2026-12-16"))
        self.assertIn("independent AI safety and governance researcher. She teaches", launch["text"])
        # It was shown on the workshop pages only, which were retired on Fri Dec 18, 2026 (Prompt 03): no page shows it.
        self.assertNotIn(launch["text"], " ".join(strip_tags("\n".join(self.ctx.files.values())).split()))
        # The front page and the founder page show the founder's own bio of Thu Dec 17, 2026 in full (its paragraphs and
        # emphasis are markup once rendered). It has no study sentence.
        paras = [" ".join(p.replace("**", "").split()) for p in self.bios["home"]["text"].split("\n\n")]
        self.assertEqual(len(paras), 3)
        # The front page's panel moved to /discover/ with everything below the first screen (Dec 18, 2026, evening).
        for url in ("/discover/", "/about/founder/"):
            shown = " ".join(strip_tags(page(self.ctx, url)).split())
            for para in paras:
                self.assertIn(para, shown, url)

    def test_the_launch_bio_needs_its_text_the_switch_and_the_date(self) -> None:
        launch = self.bios["launch"]
        launch.update(enabled=False, confirmed_on=None, text=None)  # from the switch off (it is on since Dec 16, 2026)
        self.assertEqual(workshop_pages.founder_bio(self.ctx), self.bios["short"]["text"])
        launch["enabled"] = True
        self.assertEqual(workshop_pages.founder_bio(self.ctx), self.bios["short"]["text"])
        text = "\n".join(errors_of(self.ctx))
        self.assertIn("launch bio is enabled without the date", text)
        self.assertIn("launch bio is enabled, but its text is empty", text)
        launch["text"] = self.TEST_BIO
        launch["confirmed_on"] = "2027-01-04"
        self.assertEqual(workshop_pages.founder_bio(self.ctx), self.TEST_BIO)
        self.assertFalse([e for e in errors_of(self.ctx) if "launch bio" in e])

    def test_the_check_stops_launch_wording_before_confirmation(self) -> None:
        self.bios["launch"].update(enabled=False, confirmed_on=None, text=self.TEST_BIO)
        self.ctx.files["about/founder/index.html"] += "<p>" + self.TEST_BIO + "</p>"
        self.assertIn("about/founder/index.html: shows the launch bio before the founder has confirmed it",
                      errors_of(self.ctx))


class DomainsAndSocial(unittest.TestCase):
    def setUp(self) -> None:
        self.ctx, _ = render("dev")

    def test_an_unverified_or_deferred_domain_cannot_be_the_base_address(self) -> None:
        self.assertEqual([e for e in errors_of(self.ctx) if "base_url" in e], [])
        self.ctx.dev = False  # a public build: an unverified domain blocks it
        for base in ("https://autonuity.ai", "https://www.autonuity.ai"):
            self.ctx.s.site["base_url"] = base
            self.assertTrue([e for e in errors_of(self.ctx) if "base_url uses" in e], base)
        self.ctx.s.site["base_url"] = "https://autonuity.ai"
        self.ctx.s.site["domains"]["preferred"]["verified"] = True
        self.assertEqual([e for e in errors_of(self.ctx) if "base_url" in e], [], "once verified, it may be used")

    def test_a_pending_social_account_is_never_linked(self) -> None:
        self.assertEqual([e for e in errors_of(self.ctx) if "before the account is verified" in e], [])
        self.ctx.files["about/index.html"] += ('<a href="https://www.instagram.com/autonuity/">Instagram</a>'
                                               '<a href="https://www.tiktok.com/@yourautonuity">TikTok</a>'
                                               '<a href="https://x.com/autonuityfan">Someone else</a>')
        text = "\n".join(errors_of(self.ctx))
        self.assertIn("about/index.html: links to Instagram @autonuity before the account is verified", text)
        self.assertIn("about/index.html: links to TikTok @yourautonuity before the account is verified", text)
        self.assertNotIn("links to X @autonuity", text, "a look-alike handle is someone else's")
        self.ctx.s.site["social"].append({"label": "X", "handle": "@autonuity", "url": "https://x.com/autonuity"})
        self.assertIn("content/site.json: X @autonuity is listed in social before its destination is verified",
                      "\n".join(errors_of(self.ctx)))


class GiftCard(unittest.TestCase):
    """The Household Pass gift card (docs/28, 28.7): a private preview with no form, saying it is a test. The pass opens
    in the fourth quarter (the January 2027 playbook), so these tests preview that quarter."""
    URL = GIFT_CARD

    @classmethod
    def setUpClass(cls) -> None:
        cls.ctx, _ = render("dev", month=EVERY_QUARTER)
        cls.body = page(cls.ctx, cls.URL)
        cls.offer = catalogue.resolve(cls.ctx.s.catalogue, "holiday-four")

    def test_in_the_first_quarter_there_is_no_gift_card_and_no_link_to_one(self) -> None:
        ctx, _ = render("dev")
        self.assertNotIn(self.URL.lstrip("/") + "index.html", ctx.files)
        for path, body in ctx.files.items():
            self.assertNotIn(f'href="{self.URL}"', body, path)
        self.assertIn(f'href="{self.URL}"', page(self.ctx, "/academy/family/"), "from the fourth quarter, the drafts link it")

    def test_nothing_typed_into_the_card_can_be_sent(self) -> None:
        main = self.body[self.body.index('<main'):self.body.index('</main>')]
        self.assertNotIn("<form", main)
        fields = re.findall(r'<label class="gift-field[^"]*"><span>([^<]+)</span><input type="text" name="(gift_[a-z]+)" autocomplete="off"', main)
        self.assertEqual(fields, [("To", "gift_to"), ("From", "gift_from"), ("Invitation code", "gift_code")])
        self.assertIn('data-print-gift hidden', main, "the print button appears only with JavaScript")
        self.assertIn('data-print-gift-fallback>To print, use your browser', main, "without it, a hint shows instead (not <noscript>)")
        self.assertNotIn("<noscript", main)

    def test_it_says_it_is_a_test_until_the_pass_is_approved_for_sale_and_live(self) -> None:
        self.assertIn('<p class="gift-test">Test mode: the Household Pass is not for sale.', self.body)
        ctx, _ = render("dev", month=EVERY_QUARTER)
        offer = catalogue.resolve(ctx.s.catalogue, "holiday-four")
        offer["approvals"] = {"display": True, "fulfilment": True, "sale": True}
        block = json.loads((ROOT / "content/pages/academy-family-gift-card.json").read_text(encoding="utf-8"))["sections"][0]
        self.assertIn("gift-test", workshop_pages.b_gift_card(ctx, {"url": self.URL}, dict(block)), "approved, but payments are still in test mode")
        ctx.s.pricing["commerce"] = "live"
        self.assertNotIn("gift-test", workshop_pages.b_gift_card(ctx, {"url": self.URL}, dict(block)))

    def test_its_terms_are_the_catalogue_s_own(self) -> None:
        terms = re.findall(r"<li>([^<]+)</li>", self.body[self.body.index('<ul class="ticks gift-terms">'):])[:4]
        self.assertEqual([t.replace("&#x27;", "'") for t in terms], [*self.offer["includes"], self.offer["term"]["text"]])

    def test_the_page_counts_as_showing_the_pass_so_production_waits_for_approval(self) -> None:
        self.assertIn(self.URL, self.ctx.shown_offers["holiday-four"])
        self.assertIn("holiday-four (version", "\n".join(catalogue.shown_unapproved(self.ctx.s.catalogue, self.ctx.shown_offers)))


if __name__ == "__main__":
    unittest.main()
