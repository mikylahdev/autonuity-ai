#!/usr/bin/env python3
"""Tests for the free AI scam readiness check at /check/ (docs/28, 28.4). Nothing to install, nothing leaves this computer.

  python3 tools/test_check.py           run them all
  python3 tools/test_check.py -v        one line per test

What they cover
  - content/check.json: the founder's words from the 2027 playbook exactly (the situations and answer key, p. 56; the
    introduction and results, p. 57; the phone card, p. 32), a result for every score, the help numbers with the pages
    they were checked on, and no promise of safety;
  - generator/check.py's validation: it stops a check with four situations, a score without a result, a guarantee, a
    help number without its source, an exception that is not in the check's own words, or an unknown family offer;
  - the build: /check/ is noindex and out of the sitemap and search; without JavaScript, five native radio groups in a
    form that is never submitted, a reset, the safest steps behind a disclosure and a printed answer page; the help box
    (911 never a link); the card link; no QR code; no family offer while the catalogue disables it, and the offer with
    its price in words once enabled;
  - the phone card file: present, one page of 5 × 7 inches, matching the fingerprint of the card's words and stylesheet;
    a changed card or a hand-changed file is reported (a warning in development, an error in production);
  - the publication checks: the check's three listed exceptions pass on /check/ and nowhere else, and only exactly.
The quiz's own logic is tested in tools/academy-tests/check.test.mjs (Node), and the real page in WebKit:
  swift tools/a11y_flows.swift check
"""
from __future__ import annotations

import copy
import json
import re
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
from generator import catalogue, check, checks, pricing  # noqa: E402
from generator.build import render  # noqa: E402

DATA = json.loads((ROOT / "content" / "check.json").read_text(encoding="utf-8"))

# The founder's words, as the 2027 playbook gives them (pp. 56, 57 and 32). The page must say exactly this.
PLAYBOOK_QUESTIONS = [
    {"text": "A voice like your grandson’s asks for $1,800 now.",
     "options": ["Ask for a pet’s name.", "End the call and use his saved number.", "Send half while you check."],
     "safest": "B", "why": "A detail or familiar sound can be copied. Check independently."},
    {"text": "A bank text demands your PIN through a link in 15 minutes. What stands out?",
     "options": ["The deadline, link and request for a PIN.", "Any text must be fake.", "Only the dollar amount matters."],
     "safest": "A", "why": "Use the number on your card. A sender name cannot prove identity."},
    {"text": "Which public post could help someone impersonate a relative?",
     "options": ["A weather forecast.", "A birthday video with full names, voices and school details.", "A general recipe."],
     "safest": "B", "why": "Limit public details that could make a story sound convincing."},
    {"text": "A caller demands secret gift-card payments for a tax investigation.",
     "options": ["Stay on the line.", "End the call and check through an official channel.", "Read the gift-card code aloud."],
     "safest": "B", "why": "Urgency and secrecy are warning signs. Seek help from someone you trust."},
    {"text": "Which request is more appropriate for an AI assistant?",
     "options": ["Review an identifiable bank statement.", "Suggest a birthday greeting without personal details.",
                 "Keep a copy of a password."],
     "safest": "B", "why": "Use a generic task and check the output. Keep sensitive details private."},
]
# The 2027 Launch Playbook, January 2027 edition, p. 57 (the earlier edition said "our free 60-second check").
PLAYBOOK_INTRO = ("Could your family spot an AI scam? Try our five-question check. Take as long as you like. Practise what "
                  "to do when someone asks for money, privacy or a quick decision.")
PLAYBOOK_HIGH = ("You spotted several warning signs. Practise your callback plan with someone you trust. Decide whose number "
                 "you will use if the first person is unavailable.")
PLAYBOOK_LOW = ("These messages can fool anyone. Start with one step. End the contact, then use your own address book or "
                "bank card to call back. Review the examples or try again.")
PLAYBOOK_PRACTICE = "A score is practice feedback only. It never measures real-world risk or determines a starting level."
PLAYBOOK_CARD = {
    "title": "Pause and verify",
    "signs": "Pressure, secrecy, requests for money or private codes.",
    "steps": ["Pause. Do not pay, reply, open a link or give out a code.", "Hang up or close the message.",
              "Call back using your own contacts or bank card. Ignore the number in the message."],
    "paid": "Already paid? Call your bank now. Keep the evidence and contact local police.",
    "numbers": [{"label": "Immediate danger", "number": "911"},
                {"label": "Canadian Anti-Fraud Centre", "number": "1-888-495-8501"}],
}


class Content(unittest.TestCase):
    def test_the_situations_are_the_founders_words_exactly(self) -> None:
        self.assertEqual(DATA["questions"], PLAYBOOK_QUESTIONS)

    def test_the_answer_key_is_b_a_b_b_b(self) -> None:
        self.assertEqual("".join(q["safest"] for q in DATA["questions"]), "BABBB")

    def test_the_introduction_and_results_are_the_founders_words(self) -> None:
        self.assertEqual(DATA["title"], "The free AI Scam Readiness Check")
        self.assertEqual(DATA["intro"], PLAYBOOK_INTRO)
        bands = {(b["min"], b["max"]): b["text"] for b in DATA["results"]["bands"]}
        self.assertEqual(bands, {(4, 5): PLAYBOOK_HIGH, (0, 3): PLAYBOOK_LOW})
        self.assertEqual(DATA["results"]["practice_only"], PLAYBOOK_PRACTICE)
        self.assertEqual([DATA["results"][k] for k in ("card", "review", "retry")],
                         ["Download the free phone card", "Review my answers", "Try again"])

    def test_the_card_is_the_founders_card(self) -> None:
        card = DATA["card"]
        for key, value in PLAYBOOK_CARD.items():
            self.assertEqual(card[key], value, key)

    def test_each_help_number_names_where_it_was_checked(self) -> None:
        for c in DATA["help"]["contacts"]:
            self.assertTrue(c["source"].startswith("https://"), c["label"])
            # The link dials the number shown: the same digits, with the country code in front.
            self.assertTrue(c["tel"].startswith("+1") and c["tel"].endswith(re.sub(r"\D", "", c["number"])), c["label"])
        self.assertIn("15 December 2026", DATA["help"]["checked"])

    def test_the_content_passes_its_own_rules(self) -> None:
        cat = catalogue.load(pricing.load(set()), set())
        self.assertEqual(check.validate(DATA, cat), [])


class Validation(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.cat = catalogue.load(pricing.load(set()), set())

    def problems(self, change) -> list:
        data = copy.deepcopy(DATA)
        change(data)
        return check.validate(data, self.cat)

    def test_four_situations_are_stopped(self) -> None:
        self.assertTrue(any("exactly five" in p for p in self.problems(lambda d: d["questions"].pop())))

    def test_a_score_without_a_result_is_stopped(self) -> None:
        self.assertTrue(any("cover every score" in p for p in self.problems(lambda d: d["results"]["bands"][1].update(min=1))))

    def test_a_promise_of_safety_is_stopped(self) -> None:
        for words in ("This check guarantees you won't be scammed.", "Build immunity to fraud.", "Your vulnerability",
                      "Your risk score"):
            found = self.problems(lambda d: d.__setitem__("how", words))
            self.assertTrue(any("promises safety or rates a person" in p for p in found), words)

    def test_a_help_number_without_its_source_is_stopped(self) -> None:
        found = self.problems(lambda d: d["help"]["contacts"][0].pop("source"))
        self.assertTrue(any("source" in p for p in found))

    def test_an_exception_outside_the_checks_words_is_stopped(self) -> None:
        found = self.problems(lambda d: d["publication_allow"].append({"text": "416-555-0100", "why": "a test"}))
        self.assertTrue(any("not in the check's words" in p for p in found))

    def test_an_unknown_family_offer_is_stopped(self) -> None:
        found = self.problems(lambda d: d["family_offer"].update(offer="no-such-offer"))
        self.assertTrue(any("family_offer.offer" in p for p in found))

    def test_a_wrong_answer_letter_is_stopped(self) -> None:
        found = self.problems(lambda d: d["questions"][0].update(safest="D"))
        self.assertTrue(any("safest" in p for p in found))


class Build(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.ctx, cls.report = render("dev")
        cls.html = cls.ctx.files["check/index.html"]
        m = re.search(r'<script type="application/json" id="chk-data">(.*?)</script>', cls.html, re.S)
        cls.data = json.loads(m.group(1).replace("<\\/", "</"))
        start = cls.html.index('<form class="chk-all"')
        cls.form = cls.html[start:cls.html.index("</form>", start)]

    def test_the_page_is_noindex_and_out_of_the_sitemap_and_search(self) -> None:
        self.assertRegex(self.html, r'<meta name="robots" content="noindex')
        self.assertNotIn("/check/", [u for u, _ in self.ctx.sitemap])
        self.assertNotIn("/check/", [e["u"] for e in self.ctx.search])

    def test_without_javascript_every_situation_is_a_native_radio_group(self) -> None:
        self.assertEqual(self.form.count("<fieldset"), 5)
        for i in range(1, 6):
            self.assertEqual(len(re.findall(rf'<input class="chk-in" type="radio" name="q{i}" value="[ABC]"', self.form)), 3)
            self.assertIn(f"Question {i} of 5", self.form)
        self.assertEqual(self.form.count('<details class="chk-why">'), 5)
        self.assertIn('<button class="btn btn-ghost" type="reset">Try again</button>', self.form)

    def test_the_form_is_never_submitted(self) -> None:
        self.assertRegex(self.form, r'<form class="chk-all" id="chk-all" method="dialog"')
        self.assertRegex(self.form, r'<button class="chk-guard" type="submit" disabled hidden>')
        self.assertNotIn("action=", self.form)

    def test_the_printed_answer_page_is_hidden_on_screen(self) -> None:
        self.assertRegex(self.html, r'<section class="chk-key" hidden')
        self.assertIn(DATA["print"]["answers_title"], self.html)

    def test_help_is_on_the_page_and_911_is_never_a_link(self) -> None:
        self.assertIn('id="check-help"', self.html)
        self.assertIn('href="tel:+18884958501"', self.html)
        self.assertIn('href="tel:+14168082222"', self.html)
        self.assertNotRegex(self.html, r'href="tel:\+?911"')
        for step in DATA["card"]["steps"]:
            self.assertIn(step, self.html)

    def test_the_card_link_points_at_the_file(self) -> None:
        self.assertIn('href="/static/downloads/autonuity-phone-card.pdf"', self.html)
        self.assertTrue(check.CARD_PDF.exists())

    def test_no_qr_code(self) -> None:
        self.assertNotRegex(self.html, r"(?i)\bqr\b")
        self.assertNotRegex(self.ctx.files[check.CARD_PAGE], r"(?i)\bqr\b")

    def test_the_page_data_matches_the_content(self) -> None:
        self.assertEqual(self.data["questions"], PLAYBOOK_QUESTIONS)
        self.assertIsNone(self.data["family"])

    def test_no_family_offer_while_the_catalogue_disables_it(self) -> None:
        self.assertNotIn("chk-family", self.html)
        self.assertNotIn(DATA["family_offer"]["text"], self.html)
        self.assertNotIn("/check/", self.ctx.shown_offers.get("family-addition", set()))

    def test_the_retired_family_addition_never_shows_even_once_enabled(self) -> None:
        # Retired with the workshops on Fri Dec 18, 2026 (Prompt 03): enabled and approved, it still never opens.
        cat = copy.deepcopy(self.ctx.s.catalogue)
        offer = catalogue.resolve(cat, "family-addition")
        self.assertTrue(catalogue.is_retired(cat, offer))
        offer["status"] = "preview"
        offer["approvals"]["display"] = True
        self.assertIsNone(check.family(cat, DATA))
        with mock.patch.object(self.ctx.s, "catalogue", cat):
            html = check.b_check(self.ctx, {"url": "/check/"}, {})
        self.assertNotIn("chk-family", html)
        self.assertNotIn("/check/", self.ctx.shown_offers.get("family-addition", set()))

    def test_the_family_offer_is_still_the_retired_workshop_family_addition(self) -> None:
        # Changed Dec 16, 2026 (Launch Playbook, pp. 62 and 102): the Platform Pass left the roadmap; after a workshop,
        # an adult who activated an included seat may add a family member to an open programme.
        fam = DATA["family_offer"]
        self.assertEqual(catalogue.resolve(self.ctx.s.catalogue, fam["offer"])["name"], "Workshop family addition")
        self.assertEqual((fam["title"], fam["text"], fam["terms"], fam["link"]), (
            "Practise together", "Attended a workshop? After you activate your included seat, add a family member to an open programme.",
            "Review the number of places, access term, taxes and refund policy before choosing a pass.",
            "See the family rate"))

    def test_the_build_reports_nothing_about_the_check(self) -> None:
        self.assertFalse([e for e in self.report.errors if "/check/" in e or "check.json" in e or "phone-card" in e])
        self.assertFalse([w for w in self.report.warnings if "phone-card" in w or "check.json" in w])


class Card(unittest.TestCase):
    def test_the_file_is_one_page_of_five_by_seven_inches(self) -> None:
        raw = check.CARD_PDF.read_bytes()
        self.assertTrue(raw.startswith(b"%PDF-"))
        # The page's own box is the one viewers and printers use; the page tree may carry an inherited default.
        objects = re.findall(rb"obj\s*<<(.*?)>>\s*endobj", raw, re.S)
        pages = [o for o in objects if re.search(rb"/Type\s*/Page(?![s\w])", o)]
        self.assertEqual(len(pages), 1, "one page")
        box = re.search(rb"/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]", pages[0])
        self.assertIsNotNone(box, "the page has its own size")
        self.assertEqual((float(box.group(1)), float(box.group(2))), (360.0, 504.0))
        self.assertNotRegex(pages[0], rb"/(CropBox|TrimBox)")

    def test_the_file_matches_the_card(self) -> None:
        self.assertEqual(check.card_problems(DATA), [])

    def test_changed_words_ask_for_a_new_file(self) -> None:
        data = copy.deepcopy(DATA)
        data["card"]["title"] = "Pause, then verify"
        self.assertTrue(any("no longer matches" in p for p in check.card_problems(data)))

    def test_a_changed_style_asks_for_a_new_file(self) -> None:
        tmp = Path(tempfile.mkdtemp())
        try:
            (tmp / "css").mkdir()
            (tmp / "css" / "card.css").write_text((check.STATIC / "css" / "card.css").read_text(encoding="utf-8")
                                                  + "\n.pc-title { font-size: 40px; }\n", encoding="utf-8")
            with mock.patch.object(check, "STATIC", tmp):
                self.assertTrue(any("no longer matches" in p for p in check.card_problems(DATA)))
        finally:
            shutil.rmtree(tmp)

    def test_a_hand_changed_file_is_reported(self) -> None:
        tmp = Path(tempfile.mkdtemp())
        try:
            copy_ = tmp / "card.pdf"
            copy_.write_bytes(check.CARD_PDF.read_bytes() + b"\n% changed\n")
            with mock.patch.object(check, "CARD_PDF", copy_):
                self.assertTrue(any("changed after it was made" in p for p in check.card_problems(DATA)))
            with mock.patch.object(check, "CARD_PDF", tmp / "missing.pdf"):
                self.assertTrue(any("is missing" in p for p in check.card_problems(DATA)))
        finally:
            shutil.rmtree(tmp)

    def test_production_stops_on_an_outdated_card_and_development_warns(self) -> None:
        with mock.patch.object(check, "fingerprint", lambda data: "0000000000000000"):
            ctx, report = render("production")
            self.assertTrue(any("phone-card.pdf no longer matches" in e for e in report.errors))
            ctx, report = render("dev")
            self.assertTrue(any("phone-card.pdf no longer matches" in w for w in report.warnings))
            self.assertFalse(any("phone-card" in e for e in report.errors))

    def test_the_card_files_never_ship(self) -> None:
        ctx, report = render("production")
        self.assertNotIn(check.CARD_PAGE, ctx.files)


class Guard(unittest.TestCase):
    def errors(self, text: str, allow=None) -> list:
        report = checks.Report()
        checks.lint_text("/somewhere/", text, report, allow=allow)
        return report.errors

    def test_the_exceptions_are_needed_on_any_other_page(self) -> None:
        self.assertTrue(self.errors("A voice asks for $1,800 now."))
        self.assertTrue(self.errors("Call 1-888-495-8501."))
        self.assertTrue(self.errors("Call 416-808-2222."))

    def test_an_exception_covers_only_its_exact_text(self) -> None:
        allow = [a["text"] for a in DATA["publication_allow"]]
        self.assertFalse(self.errors("A voice asks for $1,800 now. Call 1-888-495-8501 or 416-808-2222.", allow))
        self.assertTrue(self.errors("A voice asks for $1,900 now.", allow))
        self.assertTrue(self.errors("Call 416-808-2223.", allow))

    def test_the_exceptions_apply_to_check_and_the_free_simulation_only(self) -> None:
        # Since Dec 16, 2026 the free North Star simulation ends with the national fraud line, from the same checked
        # data (the founder's North Star brief: "seek appropriate assistance"). That number is all it may show.
        ctx, _ = render("dev")
        self.assertEqual(set(ctx.lint_allow), {"/check/", "/academy/north-star/try/"})
        self.assertEqual(ctx.lint_allow["/academy/north-star/try/"], ["1-888-495-8501"])


if __name__ == "__main__":
    unittest.main()
