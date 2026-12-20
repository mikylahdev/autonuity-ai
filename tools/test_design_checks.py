#!/usr/bin/env python3
"""Tests for the build's design checks (generator/checks.py, check_design; docs/27). Nothing to install, and nothing
is written anywhere: each test takes the pages as built in dist/, breaks one thing in a copy held in memory, and
expects the check to name it. The unbroken pages must pass.

  python3 build.py                          build the pages first
  python3 tools/test_design_checks.py       run the tests
  python3 tools/test_design_checks.py -v    one line per test

What they cover (Round 2 revised, A: the homepage's design carried through the site)
  - scenery is decoration: alt="", its width and height reserved, inside a container hidden from assistive technology
  - no image is preloaded, and at most one asks for high priority (one landscape per opening)
  - the fees overview shows the three amounts configured in content/pricing.json, and says payments are in test mode
  - the library search above the list keeps its visible label

And two of the Academy's own checks (generator/academy.py; Round 2 revised, E), on the curriculum as loaded from content/:
  - a certificate statement that claims a production skill ("can build ...") is named, and today's statements pass
  - where the right answer falls by length is counted correctly (counts only: no question's text is ever printed)

And one of the build's wording checks (generator/checks.py; docs/21, 21.13), on fictional questions held in memory:
  - a question that names North Star or its simulator is read with its answer, which may not call it free
"""
from __future__ import annotations

import copy
import json
import sys
import types
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from generator import academy, checks  # noqa: E402

DIST = ROOT / "dist"
PAGES = ["index.html", "academy/index.html", "academy/programmes/kids/index.html", "resources/index.html",
         "academy/enrolment/index.html", "academy/institutions/index.html", "research/index.html", "about/index.html"]


def built() -> dict:
    missing = [p for p in PAGES if not (DIST / p).exists()]
    if missing:
        raise SystemExit(f"Build the pages first (python3 build.py): missing {', '.join(missing)}")
    return {p: (DIST / p).read_text(encoding="utf-8") for p in PAGES}


class DesignChecks(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.files = built()
        cls.pricing = json.loads((ROOT / "content" / "pricing.json").read_text(encoding="utf-8"))

    def problems(self, files: dict, pricing: dict = None) -> list:
        ctx = types.SimpleNamespace(files=files, s=types.SimpleNamespace(pricing=pricing or self.pricing))
        report = checks.Report()
        checks.check_design(ctx, report)
        return list(report.errors)

    def broken(self, path: str, old: str, new: str, count: int = 1) -> list:
        files = dict(self.files)
        self.assertIn(old, files[path], f"the built page {path} no longer contains the text this test changes")
        files[path] = files[path].replace(old, new, count)
        return self.problems(files)

    def test_built_pages_pass(self) -> None:
        self.assertEqual(self.problems(dict(self.files)), [])

    def scenery_tag(self, path: str) -> str:
        page = self.files[path]
        start = page.index('<img src="/static/img/scenery/')
        return page[start:page.index(">", start) + 1]

    def test_scenery_without_empty_alt(self) -> None:
        tag = self.scenery_tag("academy/index.html")
        self.assertIn('alt=""', tag)
        found = self.broken("academy/index.html", tag, tag.replace('alt=""', 'alt="Mountains"'))
        self.assertTrue(any("scenery image" in p for p in found), found)

    def test_scenery_without_reserved_size(self) -> None:
        tag = self.scenery_tag("resources/index.html")
        self.assertIn('width="', tag)
        found = self.broken("resources/index.html", tag, tag.replace('width="', 'data-w="'))
        self.assertTrue(any("scenery image" in p for p in found), found)

    def test_decoration_not_hidden(self) -> None:
        found = self.broken("academy/programmes/kids/index.html", '<div class="scene" aria-hidden="true">',
                            '<div class="scene">')
        self.assertTrue(any("hidden from assistive technology" in p for p in found), found)

    def test_image_preload(self) -> None:
        found = self.broken("about/index.html", "</head>",
                            '<link rel="preload" href="/static/img/scenery/landscape-desktop-1280.jpg" as="image"></head>')
        self.assertTrue(any("preloaded" in p for p in found), found)

    def test_two_high_priority_images(self) -> None:
        page = self.files["academy/index.html"]
        self.assertEqual(page.count('fetchpriority="high"'), 1)
        found = self.broken("academy/index.html", "</main>", '<img src="/x.jpg" alt="" fetchpriority="high"></main>')
        self.assertTrue(any("high priority" in p for p in found), found)

    def test_fee_amount_not_configured(self) -> None:
        p = copy.deepcopy(self.pricing)
        p["individual"][1]["amount"] = p["individual"][1]["amount"] + 100
        files = dict(self.files)
        found = self.problems(files, p)
        self.assertTrue(any("fee cards show" in m for m in found), found)

    def test_test_mode_notice_removed(self) -> None:
        if self.pricing.get("commerce") != "test":
            self.skipTest("payments are not in test mode")
        found = self.broken("academy/enrolment/index.html", 'id="test-mode"', 'id="payments-note"')
        self.assertTrue(any("test mode" in p for p in found), found)

    def test_library_search_label_removed(self) -> None:
        found = self.broken("resources/index.html", 'for="library-q"', 'data-for="library-q"')
        self.assertTrue(any("lost its label" in p for p in found), found)



class NorthStarAnswers(unittest.TestCase):
    """A question that names North Star or its simulator is read with its answer, which may not call it free (the
    founder's rule of Dec 13, 2026; docs/21, 21.13). Fictional questions, held in memory; then the site's own pages."""

    def problems(self, q: str, a: str) -> list:
        return checks.faq_free_problems({"example": {"url": "/example/", "faq": [{"q": q, "a": a}]}})

    def test_site_passes(self) -> None:
        pages = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in (ROOT / "content" / "pages").glob("*.json")}
        self.assertEqual(checks.faq_free_problems(pages), [])

    def test_free_in_the_answer_is_named(self) -> None:
        found = self.problems("Can I use North Star with a group?", "Yes, it is free for every library.")
        self.assertEqual(len(found), 1, found)
        self.assertTrue(found[0].startswith("/example/: North Star called free"), found)

    def test_the_simulator_counts(self) -> None:
        self.assertEqual(len(self.problems("Does the simulator need an account?", "No. It is free to try.")), 1)

    def test_other_questions_and_wording_pass(self) -> None:
        self.assertEqual(self.problems("Can I bring a group to a workshop?", "Yes, and the phone card is free."), [])
        self.assertEqual(self.problems("Can I use North Star with a group?", "Yes, it is open to every library."), [])


class AcademyChecks(unittest.TestCase):
    """E: the build names a certificate statement that claims a production skill, and counts where the right answer
    falls by length (Round 2 revised, Dec 15, 2026; docs/27). Each test works on a copy held in memory."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.data = academy.load()

    def claims(self, data: dict) -> list:
        return [p for p in academy.problems(data) if "claims a production skill" in p]

    def test_statements_pass(self) -> None:
        self.assertEqual(self.claims(copy.deepcopy(self.data)), [])

    def test_production_claim_named(self) -> None:
        data = copy.deepcopy(self.data)
        tier, kind = next((t, k) for t, pkg in data["programmes"].items()
                          for k, v in (pkg["programme"].get("statement") or {}).items() if isinstance(v, str))
        data["programmes"][tier]["programme"]["statement"][kind] = "The learner can build an AI agent on their own."
        found = self.claims(data)
        self.assertEqual(len(found), 1, found)
        self.assertIn(f"content/academy/{tier}/programme.md: the {kind} statement", found[0])
        self.assertIn('"build"', found[0])

    def test_explaining_is_not_a_claim(self) -> None:
        for text in ("explains who may approve a payment", "spots a misleading claim and asks a trusted adult",
                     "decides when to stop an agent and hand the work to a person"):
            self.assertIsNone(academy.PRODUCTION_CLAIM.search(text), text)

    def test_length_ranks_counted(self) -> None:
        def item(texts: list, right: int) -> dict:
            return {"type": "choice", "options": [{"text": t, "correct": i == right} for i, t in enumerate(texts)]}
        forms = {"a": [item(["no", "a medium one", "the longest of the three"], 1),
                       item(["short", "a bit longer", "the longest answer here"], 1),
                       item(["one", "two two", "three three three"], 2),
                       item(["same", "same", "other"], 0)]}  # the right answer ties on length: not counted
        out = academy.length_report({"programmes": {"x": {"secure": {"forms": forms}}}})
        self.assertEqual(len(out), 1)
        self.assertIn("uniquely the second-longest option in 2 of 3 single-answer questions", out[0])
        self.assertIn("(longest 1, second-longest 2, shorter 0)", out[0])

    def test_length_report_counts_only(self) -> None:
        out = academy.length_report(copy.deepcopy(self.data))
        self.assertEqual(len(out), 1)
        self.assertRegex(out[0], r"in \d+ of \d+ single-answer questions \(longest \d+, second-longest \d+, shorter \d+\)")

if __name__ == "__main__":
    unittest.main(verbosity=2 if "-v" in sys.argv else 1, argv=[sys.argv[0]])
