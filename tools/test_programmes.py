#!/usr/bin/env python3
"""Tests for the programme panels and the home page's first screen (docs/28, 28.6). Nothing to install, nothing leaves
this computer.

  python3 tools/test_programmes.py           run them all
  python3 tools/test_programmes.py -v        one line per test

What they cover
  - each of the six programme pages: its panel gives, in order, age guidance, the playbook's sample activity, format,
    time, focus, method, eligibility, accessibility, completion, price, price status and version, every row drawn
    from the programme's record, content/pricing.json and the credential rules;
  - the sample activities: your words from the playbook (p. 62), a second copy here, so neither changes alone;
  - prices: in words with their currency, never a "$" figure, and test mode said plainly while payments are in test;
  - with fees off: no price rows and no places offered (tried on an in-memory copy);
  - the programme cards on /academy/: each shows its sample activity;
  - the home page: the first quarter's screen (the January 2027 playbook): its headline, one filled button and the
    three paths, the five routes with prices in words from the catalogue, and the earlier screen one word away;
  - the home page’s moving landscape (the founder’s screensaver, Dec 18, 2026): the video’s markup and files, the
    rules that keep it still when motion is not welcome, and the brand guide’s still lake one word away.
"""
from __future__ import annotations

import copy
import html
import re
import sys
import unittest
from pathlib import Path
from typing import Any, List, Tuple

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
from generator import academy as A  # noqa: E402
from generator import pages  # noqa: E402
from generator.academy_pages import b_academy_glance  # noqa: E402
from generator.build import render  # noqa: E402
from generator.util import strip_tags  # noqa: E402

# The founder's words, 2027 playbook p. 62 (home section copy). A second copy: content/programme-panels.json is the first.
SAMPLES = {
    "kids": "What is real or pretend? Ask a trusted grown-up before sharing.",
    "junior": "Play detective. Look for a source and question a confident answer.",
    "youth": "Check a claim, respect school rules and explain your own thinking.",
    "foundations": "Verify a citation and practise responsible study and career skills.",
    "professional": "Review a draft for accuracy, privacy, bias and human approval.",
    "senior": "Practise ending an urgent call and checking who contacted you.",
}
LABELS = ["Age guidance", "Sample activity", "Format", "Time", "Focus", "How you learn", "Eligibility", "Accessibility",
          "Completion", "Price", "Price status", "Version"]
MINORS = {"kids", "junior", "youth"}


def rows(body: str) -> List[Tuple[str, str]]:
    dl = re.search(r'<dl class="ac-glance[^"]*">(.*?)</dl>', body, re.S)
    return [(html.unescape(k), html.unescape(strip_tags(v))) for k, v in re.findall(r"<dt>(.*?)</dt><dd>(.*?)</dd>", dl.group(1), re.S)]


class Panels(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.ctx, cls.report = render("dev")
        cls.data = cls.ctx.s.academy

    def page(self, tier: str) -> str:
        return self.ctx.files[f"academy/programmes/{tier}/index.html"]

    def test_the_build_is_clean_and_test_mode_is_on(self) -> None:
        self.assertEqual(self.report.errors, [])
        self.assertEqual(self.ctx.s.pricing["commerce"], "test", "these tests describe the preview's test mode")

    def test_every_programme_panel_has_the_rows_in_order(self) -> None:
        self.assertEqual(sorted(SAMPLES), sorted(self.data["config"]["order"]))
        for tier in SAMPLES:
            self.assertEqual([k for k, _ in rows(self.page(tier))], LABELS, tier)

    def test_the_sample_activities_are_the_playbook_words(self) -> None:
        self.assertEqual(self.ctx.s.panels["sample_activity"], SAMPLES)
        for tier, text in SAMPLES.items():
            self.assertEqual(dict(rows(self.page(tier)))["Sample activity"], text, tier)

    def test_the_rows_come_from_the_records(self) -> None:
        for tier in SAMPLES:
            p = self.data["programmes"][tier]["programme"]
            got = dict(rows(self.page(tier)))
            self.assertTrue(got["Age guidance"].startswith(p["audience"] + "."), tier)
            self.assertEqual(got["Format"], f'Online, in six modules. {p["session"]}.', tier)
            self.assertEqual(got["How you learn"], p["method"], tier)
            sentences = " ".join(A.credential_sentences(self.data["config"], tier))
            self.assertEqual(got["Completion"], sentences + " The certificate is included at no additional cost.", tier)
            self.assertEqual(got["Accessibility"], self.ctx.s.panels["accessibility"], tier)
            if tier in MINORS:
                self.assertTrue(got["Eligibility"].startswith("A parent, guardian or school enrols each learner under 18"), tier)
            else:
                self.assertTrue(got["Eligibility"].startswith("Anyone may enrol."), tier)
            self.assertIn("eligible homeschool families", got["Eligibility"], tier)

    def test_prices_are_in_words_and_test_mode_is_plain(self) -> None:
        for tier in SAMPLES:
            got = dict(rows(self.page(tier)))
            self.assertTrue(got["Price"].startswith("35 Canadian dollars (about 25 US dollars). One-time programme enrolment with lifetime access. No recurring payment required."), tier)
            self.assertIn("A subsidized place is 5 Canadian dollars", got["Price"], tier)
            self.assertIn("no real payment is taken", got["Price status"], tier)
            self.assertIsNone(re.search(r"\$\s?\d", " ".join(v for _, v in rows(self.page(tier)))), tier)

    def test_with_fees_off_there_is_no_price_and_no_place_offered(self) -> None:
        ctx, _ = render("dev")
        ctx.s.pricing["commerce"] = "off"
        body = b_academy_glance(ctx, {"url": "/academy/programmes/youth/"}, {"type": "academy-glance", "programme": "youth",
                                                                           "id": "glance", "title": "How this programme works"})
        labels = [k for k, _ in rows(body)]
        self.assertNotIn("Price", labels)
        self.assertNotIn("Price status", labels)
        got = dict(rows(body))
        self.assertNotIn("Subsidized", got["Eligibility"])
        self.assertNotIn("no additional cost", got["Completion"])

    def test_the_cards_show_each_sample_activity(self) -> None:
        body = self.ctx.files["academy/index.html"]
        for tier, text in SAMPLES.items():
            self.assertEqual(body.count(f'<span class="ac-card-try-k">Sample activity</span> {html.escape(text, quote=True)}</p>'), 1, tier)


class Home(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.ctx, _ = render("dev")
        cls.body = cls.ctx.files["index.html"]
        cls.discover = cls.ctx.files["discover/index.html"]

    # The single-screen home (the founder's brief, Fri Dec 18, 2026, evening): the landscape, the compass, the glowing
    # AUTONUITY™ wordmark, the question box and four compact ways to begin, and nothing below them; what followed the
    # first screen is on /discover/ and every destination is in the menu.
    def test_the_wordmark_is_the_heading_and_nothing_follows_the_first_screen(self) -> None:
        h1 = re.search(r'<h1 id="hero-title"[^>]*>(.*?)</h1>', self.body, re.S).group(1)
        self.assertEqual("".join(strip_tags(h1).split()), "AUTONUITY",
                         "no \u2122 on the home wordmark (the founder, Sat Dec 19, 2026: \"Wordmark only\")")
        self.assertIn('<span class="sky-wordmark-t">AUTONUITY</span></h1>', self.body)
        title = re.search(r"<title>(.*?)</title>", self.body).group(1)
        self.assertEqual(title, "AUTONUITY\u2122 | Understand. Question. Use thoughtfully.",
                         "the tab title keeps its \u2122 (the founder chose the wordmark only)")
        self.assertIn('AUTONUITY<sup>\u2122</sup>', self.ctx.files["about/index.html"], "the header keeps its \u2122")
        self.assertIn('<h1 id="hero-title" class="sky-wordmark">', self.body)
        self.assertIn('class="sky-star"', self.body, "the compass stays")
        self.assertIn('class="sky-img"', self.body, "the landscape stays")
        self.assertNotIn('class="sky-intro"', self.body, "no headline or supporting line on the single screen")
        self.assertNotIn('class="sky-newcomer"', self.body,
                         "\"What is AUTONUITY?\" left the home screen for the menu (the founder, Sat Dec 19, 2026)")
        main = self.body[self.body.index("<main"):self.body.index("</main>")]
        self.assertEqual(main.count("<section"), 1, "one section: the first screen")
        self.assertIn('<body class="app-home">', self.body)
        self.assertNotIn('<footer class="site-footer">', self.body, "no footer on the single screen")
        self.assertIn('<footer class="site-footer">', self.ctx.files["about/index.html"], "other pages keep the footer")

    def test_what_is_autonuity_is_first_in_the_menu_on_every_page(self) -> None:
        # Moved from under the home page's four buttons into the menu (the founder, Sat Dec 19, 2026)
        link = '<p class="menu-newcomer"><a href="/discover/"'
        for f in ("index.html", "about/index.html", "academy/index.html"):
            html = self.ctx.files[f]
            menu = html[html.index('<div class="site-menu"'):]
            self.assertIn(link, menu, f)
            self.assertLess(menu.index(link), menu.index('<nav class="menu-groups"'), "before the groups")
            self.assertIn("What is AUTONUITY?</span></a></p>", menu)
        self.assertIn('<p class="menu-newcomer"><a href="/discover/" aria-current="page">', self.discover)

    def test_the_four_ways_to_begin_sit_along_the_bottom(self) -> None:
        # The founder, Sat Dec 19, 2026: smaller, equal and on one row, about 30px above the bottom edge, on
        # translucent Midnight (90 % and no blur for Increase contrast and Reduce transparency)
        css = (ROOT / "static/css/site.css").read_text(encoding="utf-8")
        stage = re.search(r"\.hero--app \.sky-stage \{([^}]*)\}", css).group(1)
        self.assertIn("calc(30px + env(safe-area-inset-bottom))", stage)
        tasks = re.search(r"\.hero--app \.ask-tasks \{([^}]*)\}", css).group(1)
        self.assertIn("grid-template-columns: repeat(4, minmax(0, 1fr))", tasks)
        self.assertIn("margin-top: auto", tasks)
        task = re.search(r"\.hero--app \.ask-task \{([^}]*)\}", css).group(1)
        self.assertIn("background: rgba(1, 16, 33, .72)", task)
        self.assertRegex(css, r"\(prefers-reduced-transparency: reduce\) \{\s*\.hero--app \.ask-task \{[^}]*background: rgba\(1, 16, 33, \.9\); -webkit-backdrop-filter: none; backdrop-filter: none;")
        self.assertEqual(self.body.count('class="ask-task"'), 4)

    def test_the_morning_s_headline_opens_discover(self) -> None:
        h1 = re.search(r"<h1>(.*?)</h1>", self.discover, re.S).group(1)
        self.assertEqual(strip_tags(h1), "Human intelligence for an autonomous world.")
        self.assertIn("Understand, question and navigate autonomous technology with confidence.", self.discover)
        hero = copy.deepcopy(self.ctx.s.pages["home"]["hero"])
        hero["headline"]["active"] = "gateway"
        html = pages.home_hero(self.ctx, hero)
        self.assertIn('<p class="sky-intro">Understand, question and navigate autonomous technology with confidence.</p>',
                      html, "the gateway headline is one word away, with its own supporting line")

    # The moving landscape (the founder's screensaver, Fri Dec 18, 2026): decoration that plays only when welcome
    def test_the_moving_landscape(self) -> None:
        sky = self.body[self.body.index('<div class="sky" aria-hidden="true">'):]
        sky = sky[:sky.index("</div>")]
        video = re.search(r"<video\b[^>]*>", sky).group(0)
        for attr in (" muted", " loop", " playsinline", 'preload="none"', " disablepictureinpicture", " data-sky-video"):
            self.assertIn(attr, video)
        self.assertNotIn("autoplay", video, "static/js/sky-video.js decides when it plays")
        self.assertNotIn("controls", video)
        sources = re.findall(r'<source(?: media="([^"]*)")? src="(/static/video/[^"?]+)\?v=[0-9a-f]{10}" '
                             r'type="video/mp4; codecs=&quot;(\w+)', sky)
        self.assertEqual([(m, Path(s).name, c) for m, s, c in sources], [
            ("(max-aspect-ratio: 4/5)", "midnight-calm-portrait-hevc.mp4", "hvc1"),
            ("(max-aspect-ratio: 4/5)", "midnight-calm-portrait.mp4", "avc1"),
            ("", "midnight-calm-landscape-hevc.mp4", "hvc1"),
            ("", "midnight-calm-landscape.mp4", "avc1")], "phones first, and HEVC before H.264 in each pair")
        for _, src, _ in sources:
            self.assertTrue((ROOT / src.lstrip("/")).is_file(), src)
        still = re.search(r'<img src="/static/img/scenery/midnight-calm-desktop-1280\.jpg"[^>]*>', sky).group(0)
        for attr in ('alt=""', 'width="1600"', 'height="1000"', 'fetchpriority="high"'):
            self.assertIn(attr, still)
        stills = re.findall(r"/static/img/scenery/midnight-calm-[a-z]+-\d+\.jpg", sky)
        self.assertEqual(len(set(stills)), 6)
        for img in stills:
            self.assertTrue((ROOT / img.lstrip("/")).is_file(), img)
        self.assertIn('<script src="/static/js/sky-video.js?v=', self.body)

    def test_the_landscape_keeps_still_when_motion_is_not_welcome(self) -> None:
        js = (ROOT / "static/js/sky-video.js").read_text(encoding="utf-8")
        for need in ("(prefers-reduced-motion: reduce)", "(forced-colors: active)", "'data-ambience') === 'off'", "saveData",
                     "document.hidden", "IntersectionObserver", "video.pause()"):
            self.assertIn(need, js)
        css = (ROOT / "static/css/site.css").read_text(encoding="utf-8")
        self.assertIn("@media (prefers-reduced-motion: reduce) { .sky-video { display: none; } }", css)
        self.assertIn("@media (forced-colors: active) { .sky-video { display: none; } }", css)

    def test_the_privacy_line_keeps_its_backing_over_the_screensaver(self) -> None:
        # The screensaver’s peaks sit behind the line under the box at common laptop sizes (as low as 1.05:1 at 1440 by
        # 790 without a backing); with the newcomer link’s backing it is at worst 5.39:1, over white
        css = (ROOT / "static/css/site.css").read_text(encoding="utf-8")
        rule = re.search(r"\.hero--app:has\(\.sky-video\) \.ask-note \{([^}]*)\}", css)
        self.assertIsNotNone(rule, "the privacy line keeps a backing over the screensaver")
        self.assertIn("background: rgba(1, 16, 33, .72)", rule.group(1))
        self.assertIn("padding: 0 12px", rule.group(1), "side padding only: the single screen keeps its height")
        self.assertIn('<p class="ask-note"', self.body)
        self.assertIn('class="sky-img sky-video"', self.body)

    def test_the_trade_mark_takes_no_width(self) -> None:
        # The ™ hangs to the right of the letters, so AUTONUITY stays centred under the compass (the founder,
        # Fri Dec 18, 2026, night: "Add the ™ back")
        css = (ROOT / "static/css/site.css").read_text(encoding="utf-8")
        rule = re.search(r"\.hero \.sky-wordmark sup \{([^}]*)\}", css)
        self.assertIsNotNone(rule)
        self.assertIn("display: inline-block; width: 0;", rule.group(1))

    def test_no_line_under_the_home_header(self) -> None:
        # The header’s thin rule ran across the sky where the home page’s header has no backing (the founder,
        # Fri Dec 18, 2026, night: "a weird line on the top"); other pages keep it under their solid header
        css = (ROOT / "static/css/site.css").read_text(encoding="utf-8")
        self.assertIn(".site-header.is-home::after { display: none; }", css)
        self.assertIn('<header class="site-header is-home"', self.body)
        self.assertIn('<header class="site-header"', self.ctx.files["about/index.html"], "other pages keep the rule")

    def test_the_landscape_chooses_again_when_the_window_turns(self) -> None:
        # A video chooses among its sources once; static/js/sky-video.js asks it to choose again when the window turns
        # between portrait and landscape, by the tall sources’ own media query
        js = (ROOT / "static/js/sky-video.js").read_text(encoding="utf-8")
        self.assertIn("video.querySelector('source[media]')", js)
        self.assertIn("video.load();", js)

    def test_a_refused_landscape_starts_at_the_first_click_tap_or_key(self) -> None:
        # Safari in Low Power Mode refuses to start a video by itself (measured in WebKit on the founder’s Mac,
        # Fri Dec 18, 2026, night); the still stays and the first click, tap or key press starts it
        js = (ROOT / "static/js/sky-video.js").read_text(encoding="utf-8")
        self.assertIn("if (e && e.name === 'NotAllowedError') refused = true;", js)
        self.assertIn("['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'].forEach", js)
        self.assertIn("document.addEventListener(type, retry, { capture: true, passive: true });", js)

    def test_the_still_lake_is_one_word_away(self) -> None:
        hero = copy.deepcopy(self.ctx.s.pages["home"]["hero"])
        del hero["scenery"]
        first = pages.home_hero(self.ctx, hero)
        self.assertNotIn("<video", first)
        self.assertIn('src="/static/img/scenery/landscape-desktop-1280.jpg"', first)

    def test_the_question_box_never_puts_the_question_in_an_address(self) -> None:
        form = self.body[self.body.index('<form class="ask"'):]
        form = form[:form.index("</form>")]
        self.assertIn('action="/mentor/" method="get"', form)
        textarea = re.search(r"<textarea[^>]*>", form).group(0)
        self.assertNotIn("name=", textarea, "a field without a name is never sent, so the question stays out of the URL")
        self.assertEqual(re.findall(r"<(?:input|select)\b", form), [], "the box is the only field")
        self.assertIn('<label class="vh" for="ask-q">What would you like to understand today?</label>', form)
        self.assertIn("Your question stays on this device until you choose to ask Mentor.", strip_tags(form))
        self.assertIn('<script type="module" src="/static/js/gateway.js?v=', self.body)

    def test_four_ways_to_begin_each_labelled_honestly(self) -> None:
        tasks = re.findall(r'<a class="ask-task" href="([^"]+)">.*?<span class="ask-task-t">([^<]+)</span>'
                           r'<span class="ask-task-n"[^>]*>([^<]+)</span>', self.body, re.S)
        # Mentor's note changes only when the server says Mentor is open (docs/39); the page itself says "Not open yet".
        self.assertIn('data-live-note="15 free answers a month">Not open yet</span>', self.body)
        self.assertEqual(tasks, [("/mentor/", "Learn with Mentor", "Not open yet"),
                                 ("/academy/find/", "Assess my readiness", "A short, ungraded check"),
                                 ("/check/", "Understand digital risks", "The free scam check"),
                                 ("/academy/north-star/try/", "Practise a scenario", "A free simulation")])
        first = self.body[self.body.index('<h1 id="hero-title"'):]
        first = first[: first.index("</section>")]
        self.assertNotIn("data-hero-primary", first, "the question box replaces the single button")

    def test_the_menu_reaches_every_destination_and_the_header_has_no_menu_row(self) -> None:
        self.assertNotIn('<nav class="sky-nav"', self.body, "the menu replaces the six links below the sky")
        self.assertIn('<header class="site-header is-home"', self.body)
        menu = self.body[self.body.index('<div class="site-menu" id="mobile-nav"'):]
        menu = menu[:menu.index('<div class="menu-foot">') + 2000]
        in_menu = set(re.findall(r'href="([^"]+)"', menu))
        site = self.ctx.s.site
        wanted = {it["href"] for e in site["nav"] for it in e.get("items", []) + [x for g in e.get("groups", []) for x in g["items"]]}
        wanted |= {e["href"] for e in site["nav"]}
        wanted |= {l["href"] for c in site["footer"]["columns"] for l in c["links"]} | {l["href"] for l in site["footer"]["legal"]}
        self.assertEqual(sorted(wanted - in_menu), [], "every page the menus and the footer link to is in the menu")
        self.assertIn('data-menu-find', menu, "a field narrows the list")
        self.assertIn('<a class="menu-link" href="/site-map/">', self.body, "without JavaScript, Menu opens the site map")
        site_map = self.ctx.files["site-map/index.html"]
        self.assertEqual(sorted(wanted - set(re.findall(r'href="([^"]+)"', site_map))), [])
        about = self.ctx.files["about/index.html"]
        self.assertIn('<header class="site-header" data-header>', about, "other pages keep the menu row")
        for body in (self.body, about):
            self.assertIn('<a class="header-signin" href="/academy/learn/"', body)
            self.assertIn('href="/academy/start/">Get started</a>', body)

    def test_no_campaign_and_no_workshop_on_the_home_page(self) -> None:
        for body in (self.body, self.discover):
            self.assertNotIn('id="campaign"', body, "the first-quarter workshop campaign was retired on Dec 18, 2026")
            self.assertNotRegex(strip_tags(body), r"(?i)\bworkshops?\b")
            self.assertNotIn("/workshops/", body)
            self.assertNotIn("/unlock/", body)

    def test_discover_keeps_the_sections_in_their_order(self) -> None:
        ids = re.findall(r'<(?:section|div)[^>]*\bid="(start|philosophy|topics|gap|one-moment|consider|north-star|begin|'
                         r'curriculum|how-agents-work|evidence|offers|newsletter)"', self.discover)
        self.assertEqual(ids, ["start", "philosophy", "topics", "gap", "one-moment", "consider", "north-star", "begin",
                               "curriculum", "how-agents-work", "evidence", "offers", "newsletter"],
                         "philosophy first, the gap second, as on the home page before")
        self.assertIn("Keep learning with us", self.discover, "the newsletter last")
        self.assertIn('href="/discover/#gap"', self.ctx.files["about/index.html"])

    def test_the_programme_table_says_when_each_programme_opens(self) -> None:
        # Launch Playbook, p. 21 (Dec 16, 2026): every programme from day one; later ones with a date and Notify me,
        # which leads to the Programmes page since the workshop hub was retired (Dec 18, 2026). On /discover/ since the
        # single-screen home (Dec 18, 2026, evening).
        start = self.discover.index('id="curriculum"')
        table = self.discover[start:self.discover.index("</section>", start)]
        text = " ".join(strip_tags(table).split())
        self.assertEqual(text.count("Available now"), 1, "only Senior opens in the first quarter")
        self.assertEqual(text.count("Coming April 2027"), 4, text[:300])
        self.assertEqual(text.count("Coming September 2027"), 1, text[:300])
        self.assertEqual(len(re.findall(r'class="cmap-notify" href="/academy/[?]interest=[a-z0-9-]+#notify"', table)), 5)

    def test_the_routes_below_and_the_founder_s_panel(self) -> None:
        nav = self.discover[self.discover.index('aria-label="Explore AUTONUITY"'):]
        nav = nav[:nav.index("</nav>")]
        tiles = re.findall(r'<a class="explore-tile" href="([^"]+)">(.*?)</a>', nav, re.S)
        self.assertEqual([href for href, _ in tiles], ["/academy/north-star/", "/research/", "/resources/",
                                                       "/community/", "/academy/institutions/"])
        # The founder's bio in full, in a wide panel below the tiles (the founder's choice, Thu Dec 17, 2026).
        panel = nav[nav.index('<div class="explore-tile explore-feature">'):]
        self.assertEqual(re.findall(r'<a class="explore-k explore-link" href="([^"]+)">(.*?)</a>', panel),
                         [("/about/founder/", "Meet the founder")])
        self.assertEqual(panel.count("<p>"), 3)
        shown = " ".join(strip_tags(panel).split())
        for para in self.ctx.s.site["founder"]["bios"]["home"]["text"].split("\n\n"):
            self.assertIn(" ".join(para.replace("**", "").split()), shown)
        self.assertNotRegex(strip_tags(self.discover), r"\$\s?\d", "amounts in words, never a dollar-sign figure")

    def test_the_earlier_first_screen_is_one_word_away(self) -> None:
        hero = copy.deepcopy(self.ctx.s.pages["home"]["hero"])
        hero["headline"]["active"] = "slogan"
        html = pages.home_hero(self.ctx, hero)
        h1 = re.search(r'<h1 id="hero-title"[^>]*>(.*?)</h1>', html, re.S).group(1)
        self.assertEqual(" ".join(strip_tags(h1).split()), "Understand. Question. Use thoughtfully.")
        self.assertIn('<span class="line st-serif">Use thoughtfully.</span>', h1)
        self.assertIn('<form class="ask"', html, "the question box stays with every headline")


if __name__ == "__main__":
    unittest.main()
