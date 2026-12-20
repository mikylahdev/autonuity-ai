// Accessibility checks that need a live page: keyboard focus, menus and dialogs, form error handling, motion
// preferences and text spacing. Loaded into each page by tools/a11y_flows.swift; every check returns a list of
// problems (strings) and, where useful, notes. Nothing here changes the site's files.
(() => {
  // Waiting without timers or animation frames: in a hidden window WebKit draws no frames, and after a few timers in
  // a row it runs them only once a second. A message to itself is an ordinary task, so this lets the page's own work
  // (network answers, events) run while the clock moves on.
  const channel = new MessageChannel();
  const nextTask = () => new Promise((r) => { channel.port1.onmessage = () => r(); channel.port2.postMessage(null); });
  async function wait(ms) {
    const end = performance.now() + ms;
    do { await nextTask(); } while (performance.now() < end);
  }
  const frames = (n = 2) => wait(20 * n);

  function describe(el) {
    if (!el) return "(nothing)";
    const id = el.id ? `#${el.id}` : "";
    const own = el.classList ? [...el.classList].filter((c) => !c.startsWith("__")) : [];
    const cls = own.length ? "." + own.slice(0, 2).join(".") : "";
    const text = (el.getAttribute("aria-label") || el.textContent || el.value || "").trim().replace(/\s+/g, " ").slice(0, 40);
    return `${el.tagName.toLowerCase()}${id}${cls}${text ? ` "${text}"` : ""}`;
  }
  function rendered(el) {
    if (!el.isConnected || el.closest("[inert]")) return false;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return false;
    const s = getComputedStyle(el);
    return s.visibility !== "hidden" && s.display !== "none";
  }
  const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, iframe, [tabindex], [contenteditable="true"]';
  function tabOrder() {
    const all = [...document.querySelectorAll(FOCUSABLE)].filter((el) => {
      if (el.tabIndex < 0) return false;
      if (el.closest("dialog:not([open])")) return false;
      // Inside a closed <details>, only its summary can be reached.
      const closed = el.closest("details:not([open])");
      if (closed && !(el.closest("summary") && el.closest("summary").parentElement === closed)) return false;
      if (el.tagName === "SUMMARY" && el.parentElement.tagName === "DETAILS" && el.parentElement.querySelector("summary") !== el) return false;
      return rendered(el);
    });
    // Radio groups take one tab stop: the checked one, or the first.
    const seen = new Set();
    return all.filter((el) => {
      if (el.type !== "radio" || !el.name) return true;
      const key = `${el.form ? el.form.id || el.form.action : ""}|${el.name}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  let stillSheet = null;
  function holdStill() {
    // Transitions would make a style read mid-change look unchanged, so they are switched off while measuring.
    if (stillSheet) return;
    const sheet = [...document.styleSheets].find((s) => s.href && s.href.includes("/static/css/site.css"));
    if (!sheet) return;
    sheet.insertRule("*, *::before, *::after { transition: none !important; }", sheet.cssRules.length);
    sheet.insertRule("html { scroll-behavior: auto !important; }", sheet.cssRules.length); // focus scrolling lands at once
    stillSheet = sheet;
  }
  // WebKit applies :focus styles only while its window has keyboard focus, and this test never takes focus from the
  // person at the Mac. So every rule that uses :focus, :focus-visible or :focus-within gets a twin that uses a class
  // instead, and the element being checked gets those classes. Keyboard focus always counts as :focus-visible.
  let focusTwins = false;
  function addFocusTwins() {
    if (focusTwins) return;
    focusTwins = true;
    const swap = (sel) => sel.replace(/:focus-visible/g, ".__fv").replace(/:focus-within/g, ".__fw").replace(/:focus(?![-\w])/g, ".__f");
    const visit = (list) => {
      for (let i = 0; i < list.cssRules.length; i++) {
        const rule = list.cssRules[i];
        if (rule instanceof CSSStyleRule) {
          if (!/:focus/.test(rule.selectorText)) continue;
          try { list.insertRule(`${swap(rule.selectorText)} { ${rule.style.cssText} }`, i + 1); i++; } catch (e) { /* skipped */ }
        } else if (rule.cssRules) visit(rule);
      }
    };
    for (const sheet of document.styleSheets) { try { visit(sheet); } catch (e) { /* other origin */ } }
  }
  function markFocus(el) {
    el.classList.add("__f", "__fv", "__fw");
    for (let p = el.parentElement; p; p = p.parentElement) p.classList.add("__fw");
  }
  function clearFocusMarks() {
    document.querySelectorAll(".__f, .__fv, .__fw").forEach((n) => n.classList.remove("__f", "__fv", "__fw"));
  }
  function prepare() {
    holdStill();
    addFocusTwins();
    document.querySelectorAll(".reveal").forEach((el) => el.classList.add("is-in"));
    const launch = document.querySelector("[data-launch-screen]");
    if (launch) launch.remove();
    document.documentElement.classList.remove("is-launching");
  }

  // ---------------------------------------------------------------- keyboard focus
  function signature(el) {
    const parts = [el, el.parentElement, el.closest(".choice, .consent, .field")].filter(Boolean);
    const out = [];
    for (const node of parts) {
      for (const pseudo of [null, "::before", "::after"]) {
        if (pseudo && node !== el) continue;
        const s = getComputedStyle(node, pseudo);
        out.push([s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.borderTopColor, s.borderBottomColor,
          s.backgroundColor, s.backgroundImage, s.color, s.textDecorationLine, s.opacity].join("|"));
      }
    }
    return out.join("‖");
  }
  function headerBottom() {
    let bottom = 0;
    for (const el of document.querySelectorAll("[data-header], .proto-bar")) {
      const s = getComputedStyle(el);
      if (s.position === "sticky" || s.position === "fixed") bottom = Math.max(bottom, el.getBoundingClientRect().bottom);
    }
    return bottom;
  }
  function related(hit, el) {
    return hit && (hit === el || el.contains(hit) || hit.contains(el) || (el.labels && [...el.labels].some((l) => l.contains(hit))));
  }
  function visibility(el) {
    // A link that wraps onto two lines is two boxes; points between them would hit the text around it.
    const boxes = [...el.getClientRects()].filter((b) => b.width >= 1 && b.height >= 1);
    const grid = boxes.length > 1 ? [[0.25, 0.5], [0.5, 0.5], [0.75, 0.5]] : [0.15, 0.5, 0.85].flatMap((fx) => [0.2, 0.5, 0.8].map((fy) => [fx, fy]));
    let seen = 0, total = 0;
    for (const r of boxes.length ? boxes : [el.getBoundingClientRect()]) {
      const left = Math.max(r.left, 0), right = Math.min(r.right, innerWidth);
      const top = Math.max(r.top, 0), bottom = Math.min(r.bottom, innerHeight);
      if (right - left < 1 || bottom - top < 1) { total += grid.length; continue; }
      for (const [fx, fy] of grid) {
        total++;
        const hit = document.elementFromPoint(left + (right - left) * fx, top + (bottom - top) * fy);
        if (related(hit, el)) seen++;
      }
    }
    return { seen, total: total || 1 };
  }

  function fullyInView(el) {
    const r = el.getBoundingClientRect();
    const top = el.closest("[data-header], .proto-bar") ? 0 : headerBottom();
    return r.top >= top && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth;
  }
  function settle(el) {
    // WebKit scrolls a focused element to the middle of the window when it is not fully in view. It does so a moment
    // after focus(), and in a hidden window only at the next once-a-second update, so the same scroll is done here.
    if (!fullyInView(el)) el.scrollIntoView({ block: "center", inline: "nearest" });
  }

  async function keyboard() {
    prepare();
    const problems = [], notes = [];
    const positive = [...document.querySelectorAll("[tabindex]")].filter((el) => el.tabIndex > 0);
    if (positive.length) problems.push(`positive tabindex changes the reading order: ${positive.slice(0, 3).map(describe).join(", ")}`);
    const order = tabOrder();
    const skip = document.querySelector('a.skip-link[href="#main"]');
    if (!skip) problems.push("no skip link");
    else if (order[0] !== skip) problems.push(`the first tab stop is ${describe(order[0])}, not the skip link`);
    const main = document.getElementById("main");
    if (skip && !main) problems.push("the skip link's target #main is missing");
    if (main && main.tabIndex !== -1) problems.push("#main cannot receive focus from the skip link (tabindex=-1 missing)");
    if (main) { main.focus(); if (document.activeElement !== main) problems.push("#main did not take focus"); }

    let noIndicator = [], hidden = [], partly = [];
    for (const el of order) {
      clearFocusMarks();
      el.blur();
      const before = signature(el);
      el.focus();
      if (document.activeElement !== el) { problems.push(`${describe(el)} is in the tab order but does not take focus`); continue; }
      markFocus(el);
      settle(el);
      if (signature(el) === before) noIndicator.push(describe(el));
      // The hit test decides: an element under the sticky header (or anything else) is not what the point finds.
      const { seen, total } = visibility(el);
      if (seen === 0) hidden.push(describe(el));
      else if (seen < total) partly.push(describe(el));
    }
    if (noIndicator.length) problems.push(`no visible focus indicator (${noIndicator.length}): ${noIndicator.slice(0, 4).join(", ")}`);
    if (hidden.length) problems.push(`focus hidden behind something when focused (WCAG 2.4.11) (${hidden.length}): ${hidden.slice(0, 4).join(", ")}`);
    if (partly.length) notes.push(`partly covered when focused (WCAG 2.4.12, AAA) (${partly.length}): ${partly.slice(0, 3).join(", ")}`);
    clearFocusMarks();
    document.activeElement && document.activeElement.blur();
    scrollTo(0, 0);
    return { problems, notes, stops: order.length };
  }

  async function keyboardControl() {
    // The control: the same check on this page with focus outlines removed from links, then with a panel over the
    // lower part of the window. Both must be caught, or the keyboard results prove nothing.
    const sheet = [...document.styleSheets].find((x) => x.href && x.href.includes("/static/css/site.css"));
    const problems = [];
    await keyboard(); // adds the focus twins
    sheet.insertRule("a:focus-visible, a.__fv { outline: none !important; }", sheet.cssRules.length);
    const bare = await keyboard();
    sheet.deleteRule(sheet.cssRules.length - 1);
    if (!bare.problems.some((p) => p.startsWith("no visible focus indicator"))) problems.push("the keyboard check did not notice links with their focus outline removed");
    sheet.insertRule(".a11y-control-cover { position: fixed; left: 0; right: 0; bottom: 0; height: 70vh; z-index: 5000; background: #000; }", sheet.cssRules.length);
    const cover = document.createElement("div");
    cover.className = "a11y-control-cover";
    document.body.appendChild(cover);
    const covered = await keyboard();
    cover.remove();
    if (!covered.problems.some((p) => p.startsWith("focus hidden"))) problems.push("the keyboard check did not notice focused elements hidden under a panel");
    return { problems, notes: [] };
  }

  // ---------------------------------------------------------------- menus and dialogs
  const escape = (target) => target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));

  async function mobileMenu() {
    prepare();
    const problems = [];
    const btn = document.querySelector("[data-menu-toggle]");
    const nav = document.querySelector("[data-mobile-nav]");
    if (!btn || !rendered(btn)) return { problems, notes: ["no menu button at this width"] };
    if (!btn.getAttribute("aria-controls") || !document.getElementById(btn.getAttribute("aria-controls"))) problems.push("menu button has no working aria-controls");
    if (btn.getAttribute("aria-expanded") !== "false") problems.push("menu button should start with aria-expanded=false");
    btn.focus();
    btn.click();
    await frames(2);
    if (btn.getAttribute("aria-expanded") !== "true") problems.push("aria-expanded did not become true");
    if (nav.hidden || !rendered(nav)) problems.push("the menu did not appear");
    if (!nav.contains(document.activeElement)) problems.push(`focus did not move into the menu (it is on ${describe(document.activeElement)})`);
    if (!document.querySelector("main").hasAttribute("inert")) problems.push("the page behind the open menu is still reachable (main not inert)");
    const inside = tabOrder();
    const outside = inside.filter((el) => !nav.contains(el) && !el.closest("[data-header]"));
    if (outside.length) problems.push(`with the menu open, Tab can still reach the page behind: ${outside.slice(0, 3).map(describe).join(", ")}`);
    escape(document);
    await frames(2);
    if (btn.getAttribute("aria-expanded") !== "false" || !nav.hidden) problems.push("Escape did not close the menu");
    if (document.activeElement !== btn) problems.push(`after Escape, focus is on ${describe(document.activeElement)}, not the menu button`);
    if (document.querySelector("main").hasAttribute("inert")) problems.push("main stayed inert after closing");
    return { problems, notes: [] };
  }

  async function searchDialog() {
    prepare();
    const problems = [];
    const opener = [...document.querySelectorAll("[data-search-open]")].find(rendered);
    const dialog = document.querySelector("[data-search-dialog]");
    if (!opener || !dialog) return { problems: ["no search button or dialog"], notes: [] };
    if (!dialog.getAttribute("aria-label") && !dialog.getAttribute("aria-labelledby")) problems.push("the search dialog has no name");
    opener.focus();
    opener.click();
    await frames(2);
    if (!dialog.open) problems.push("the dialog did not open");
    if (!dialog.matches(":modal")) problems.push("the dialog is not modal (showModal)");
    const input = dialog.querySelector("input");
    if (document.activeElement !== input) problems.push(`focus went to ${describe(document.activeElement)}, not the search box`);
    if (input) {
      clearFocusMarks();
      input.blur();
      const unfocused = signature(input);
      input.focus();
      markFocus(input);
      if (signature(input) === unfocused) problems.push("the search box shows no focus indicator (WCAG 2.4.7)");
      clearFocusMarks();
    }
    if (input && !(input.labels && input.labels.length) && !input.getAttribute("aria-label")) problems.push("the search box has no label");
    const live = dialog.querySelector("[aria-live], [role=status]");
    if (!live) problems.push("search results are not announced (no live region in the dialog)");
    if (input && live) {
      const typed = async (text) => {
        input.value = text;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        for (let i = 0; i < 20 && !live.textContent.trim(); i++) await wait(50);
        await wait(50);
        return live.textContent.trim();
      };
      const found = await typed("agent");
      if (!/\d+ results?/.test(found)) problems.push(`after typing a word that matches, the live region says "${found}"`);
      live.textContent = "";
      const none = await typed("zzqxjw");
      if (!/no results/i.test(none)) problems.push(`after typing a word with no matches, the live region says "${none || "nothing"}" (a screen reader hears nothing)`);
    }
    const close = dialog.querySelector("[data-search-close]");
    if (!close) problems.push("no close button in the dialog");
    else close.click();
    await frames(2);
    if (dialog.open) problems.push("the close button did not close the dialog");
    if (document.activeElement !== opener) problems.push(`after closing, focus is on ${describe(document.activeElement)}, not the search button`);
    return { problems, notes: [] };
  }

  async function navDisclosure() {
    prepare();
    const problems = [];
    const item = [...document.querySelectorAll("[data-nav-item]")].find((el) => rendered(el.querySelector("[data-nav-toggle]") || el));
    if (!item) return { problems, notes: ["no menus with sub-pages at this width"] };
    const btn = item.querySelector("[data-nav-toggle]");
    if (btn.getAttribute("aria-expanded") !== "false") problems.push("a menu toggle should start collapsed");
    const panelId = btn.getAttribute("aria-controls");
    if (!panelId || !document.getElementById(panelId)) problems.push("a menu toggle has no working aria-controls");
    btn.focus();
    btn.click();
    await frames(2);
    const panel = panelId && document.getElementById(panelId);
    if (btn.getAttribute("aria-expanded") !== "true" || !panel || !rendered(panel)) problems.push("the sub-menu did not open with Enter/click");
    const link = panel && panel.querySelector("a");
    if (link) { link.focus(); if (document.activeElement !== link) problems.push("the sub-menu's links cannot take focus"); }
    escape(link || btn);
    await frames(2);
    if (btn.getAttribute("aria-expanded") !== "false") problems.push("Escape did not close the sub-menu");
    if (document.activeElement !== btn) problems.push(`after Escape, focus is on ${describe(document.activeElement)}, not the menu toggle`);
    return { problems, notes: [] };
  }

  async function tabWidgets() {
    prepare();
    const problems = [];
    const lists = [...document.querySelectorAll('[role="tablist"]')];
    for (const list of lists) {
      const tabs = [...list.querySelectorAll('[role="tab"]')];
      if (tabs.length < 2) continue;
      const selected = tabs.filter((t) => t.getAttribute("aria-selected") === "true");
      if (selected.length !== 1) problems.push(`tab list ${describe(list)}: ${selected.length} tabs selected`);
      if (tabs.filter((t) => t.tabIndex === 0).length !== 1) problems.push(`tab list ${describe(list)}: should have exactly one tab in the tab order`);
      for (const t of tabs) {
        const panel = document.getElementById(t.getAttribute("aria-controls") || "") ||
          document.querySelector(`[aria-labelledby="${t.id}"]`);
        if (!panel) problems.push(`tab ${describe(t)} has no panel`);
      }
      tabs[0].focus();
      tabs[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
      await frames(2);
      if (document.activeElement !== tabs[1] || tabs[1].getAttribute("aria-selected") !== "true") problems.push(`tab list ${describe(list)}: ArrowRight does not move to the next tab`);
      tabs[1].dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }));
      await frames(2);
      if (document.activeElement !== tabs[0]) problems.push(`tab list ${describe(list)}: Home does not return to the first tab`);
    }
    return { problems, notes: lists.length ? [`${lists.length} tab list(s) checked`] : [] };
  }

  // ---------------------------------------------------------------- forms
  function fill(form) {
    for (const field of form.querySelectorAll("[data-field]")) {
      const kind = field.getAttribute("data-kind");
      const controls = [...field.querySelectorAll("input:not([type=hidden]), select, textarea")];
      if (kind === "checkboxes" || kind === "radios") {
        const min = Math.max(1, Number(field.getAttribute("data-min") || 0));
        controls.slice(0, kind === "radios" ? 1 : min).forEach((c) => { c.checked = true; c.dispatchEvent(new Event("change", { bubbles: true })); });
        continue;
      }
      if (kind === "consent") { controls[0].checked = true; controls[0].dispatchEvent(new Event("change", { bubbles: true })); continue; }
      const c = controls[0];
      if (c.tagName === "SELECT") c.value = c.options[1] ? c.options[1].value : "";
      else if (c.type === "email") c.value = "sam.tester@example.test";
      else if (c.type === "url") c.value = "https://example.test/work";
      else c.value = c.tagName === "TEXTAREA" ? "A short note, written for testing." : "Sam Tester";
      c.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }
  function stubFetch(answer) {
    const calls = [];
    window.fetch = async (url, init) => {
      calls.push({ url: String(url), body: init && init.body });
      if (answer === "offline") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { "Content-Type": "application/json" } });
    };
    return calls;
  }
  function summaryOf(form) { return form.querySelector("[data-error-summary]"); }

  async function formEmpty(index) {
    prepare();
    const problems = [];
    const form = document.querySelectorAll("form[data-form]")[index];
    const calls = stubFetch({ status: 200, body: { ok: true } });
    const label = form.getAttribute("data-form");
    for (const c of form.querySelectorAll("input:not([type=hidden]), select, textarea")) {
      if (c.name === "website") continue; // the honeypot is hidden from everyone on purpose
      const named = (c.labels && c.labels.length) || c.getAttribute("aria-label") || c.getAttribute("aria-labelledby") ||
        ((c.type === "checkbox" || c.type === "radio") && c.closest("label"));
      if (!named) problems.push(`${label}: ${describe(c)} has no label`);
    }
    const honeypot = form.querySelector('[name="website"]');
    if (honeypot) {
      const box = honeypot.closest("[aria-hidden='true'], .hp, [hidden]");
      if (honeypot.tabIndex !== -1 || !box) problems.push(`${label}: the honeypot field can be reached by keyboard or screen reader`);
    }
    form.requestSubmit();
    await wait(60);
    if (calls.length) problems.push(`${label}: an empty form was sent`);
    const summary = summaryOf(form);
    if (!summary || summary.hidden) { problems.push(`${label}: no error summary`); return { problems, notes: [] }; }
    const heading = summary.querySelector("h2, h3, h4");
    if (document.activeElement !== heading) problems.push(`${label}: focus is on ${describe(document.activeElement)}, not the error summary`);
    const required = [...form.querySelectorAll("[data-field]")].filter((f) => f.hasAttribute("data-required") || f.querySelector("[required]"));
    for (const field of required) {
      const msg = field.querySelector(".error-msg");
      const controls = [...field.querySelectorAll("input:not([type=hidden]), select, textarea")];
      if (!msg || !msg.id || !msg.textContent.trim()) { problems.push(`${label}: ${field.getAttribute("data-field")} shows no error message`); continue; }
      for (const c of controls) {
        if (c.getAttribute("aria-invalid") !== "true") problems.push(`${label}: ${describe(c)} is not marked aria-invalid`);
        if (!(c.getAttribute("aria-describedby") || "").split(" ").includes(msg.id)) problems.push(`${label}: ${describe(c)} is not linked to its error message`);
      }
    }
    const links = [...summary.querySelectorAll("a[href^='#']")];
    if (links.length !== required.length) problems.push(`${label}: the summary lists ${links.length} problem(s) for ${required.length} required field(s)`);
    for (const a of links) {
      const href = a.getAttribute("href");
      const target = href.length > 1 && document.getElementById(href.slice(1));
      if (!target) problems.push(`${label}: summary link "${href}" points nowhere`);
      else if (!target.closest("[data-field]")) problems.push(`${label}: summary link ${href} does not lead to a field`);
    }
    fill(form);
    await frames(2);
    const stillInvalid = [...form.querySelectorAll("[aria-invalid='true']")];
    if (stillInvalid.length) problems.push(`${label}: errors stayed after the fields were corrected: ${stillInvalid.slice(0, 3).map(describe).join(", ")}`);
    return { problems, notes: [] };
  }

  const ANSWERS = {
    sent: () => ({ answer: { status: 200, body: { ok: true, reference: "EAA-TEST-0001", title: "Thank you: received", message: "A test confirmation." } }, expect: "EAA-TEST-0001" }),
    busy: () => ({ answer: { status: 429, body: { ok: false, message: "Too many attempts. Please wait a few minutes." } }, expect: "Too many attempts in a short time. Please wait a few minutes and try again." }),
    offline: () => ({ answer: "offline", expect: "We could not reach the server. Check your connection; your answers are still here." }),
    failed: () => ({ answer: { status: 502, body: { ok: false, message: "Sorry, we couldn't send that just now. Please try again later." } }, expect: "Sorry, we couldn't send that just now. Please try again later." }),
    broken: () => ({ answer: { status: 500, body: null }, expect: "Something went wrong on our side. Your answers are still here — please try again." }),
    // Answered, but not confirmed as recorded: no confirmation may appear (the registry's rule, and every form's).
    unconfirmed: () => ({ answer: { status: 200, body: { ok: false } }, expect: "Something went wrong on our side. Your answers are still here — please try again." }),
    closed: () => ({ answer: { status: 503, body: { ok: false, message: "The registry is not open yet, so nothing was recorded. Please try again later." } }, expect: "The registry is not open yet, so nothing was recorded. Please try again later." }),
    // A confirmation whose leave link points to another site: the page must not show that link.
    offsite: () => ({ answer: { status: 200, body: { ok: true, reference: "EAA-TEST-0001", title: "Thank you: received", message: "A test confirmation.", unsubscribe: "https://example.test" + LEAVE } }, expect: "EAA-TEST-0001" }),
  };
  const LEAVE = "/api/registry/unsubscribe?r=EAA-TESTQQ&t=" + "A".repeat(43);
  async function formAnswer(index, kind) {
    prepare();
    const problems = [];
    const form = document.querySelectorAll("form[data-form]")[index];
    const label = form.getAttribute("data-form");
    const journey = form.getAttribute("data-success-style") === "journey";
    if (kind === "offsite" && !journey) return { problems: [], notes: [] }; // only the registry's confirmation has a leave link
    let answer, expectText, rejected = null;
    if (kind === "rejected") {
      // The server turns down one field the browser accepted: its message must appear and be linked to the field.
      const field = form.querySelector("[data-field]");
      const control = field.querySelector("input:not([type=hidden]), select, textarea");
      rejected = { field, control, message: "The server could not accept this answer (test)." };
      answer = { status: 400, body: { ok: false, errors: { [control.name]: rejected.message } } };
      expectText = rejected.message;
    } else {
      ({ answer, expect: expectText } = ANSWERS[kind]());
      if (kind === "sent" && journey) answer.body.unsubscribe = LEAVE;
    }
    const calls = stubFetch(answer);
    fill(form);
    form.requestSubmit();
    await wait(150);
    if (calls.length !== 1) problems.push(`${label}: expected one request, saw ${calls.length}`);
    if (rejected) {
      if (rejected.control.getAttribute("aria-invalid") !== "true") problems.push(`${label}: the field the server rejected is not marked aria-invalid`);
      const msg = rejected.field.querySelector(".error-msg");
      if (!msg || !(rejected.control.getAttribute("aria-describedby") || "").split(" ").includes(msg.id)) problems.push(`${label}: the server's message is not linked to its field`);
    }
    if (answer.status === 200 && answer.body && answer.body.ok) {
      const panel = document.querySelector(".form-success");
      if (!panel) return { problems: problems.concat(`${label}: no confirmation after a successful send`), notes: [] };
      if (panel.getAttribute("role") !== "status") problems.push(`${label}: the confirmation is not a status message`);
      if (document.activeElement !== panel) problems.push(`${label}: focus did not move to the confirmation`);
      if (!panel.textContent.includes(expectText)) problems.push(`${label}: the confirmation does not show "${expectText}"`);
      for (const img of panel.querySelectorAll("img")) if (img.getAttribute("alt") !== "") problems.push(`${label}: the confirmation's decorative image is announced (${describe(img)})`);
      if (journey && kind === "sent") {
        const leave = panel.querySelector('a[href*="/api/registry/unsubscribe"]');
        if (!leave || leave.getAttribute("href") !== LEAVE) problems.push(`${label}: the confirmation has no link to leave the registry`);
        else if (!/Leave the registry/.test(leave.textContent)) problems.push(`${label}: the leave link says "${leave.textContent.trim()}"`);
      }
      if (kind === "offsite" && panel.querySelector("a")) problems.push(`${label}: the confirmation shows a link to another site (${panel.querySelector("a").getAttribute("href")})`);
      return { problems, notes: [] };
    }
    if (document.querySelector(".form-success")) problems.push(`${label}: a confirmation appeared although the server did not confirm the send`);
    const summary = summaryOf(form);
    if (!summary || summary.hidden) return { problems: problems.concat(`${label}: no message after a failed send`), notes: [] };
    for (const a of summary.querySelectorAll("a")) {
      const href = a.getAttribute("href") || "";
      if (href.length < 2 || !document.getElementById(href.slice(1))) problems.push(`${label}: the message links to "${href}", which is not a field`);
    }
    if (!summary.textContent.includes(expectText)) problems.push(`${label}: the message does not say "${expectText}" (it says "${summary.textContent.trim().slice(0, 80)}")`);
    const heading = summary.querySelector("h2, h3, h4");
    if (document.activeElement !== heading) problems.push(`${label}: focus did not move to the message`);
    const values = [...form.querySelectorAll("input[type=email], textarea")].map((c) => c.value).filter(Boolean);
    if (!values.length) problems.push(`${label}: the visitor's answers were lost`);
    const button = form.querySelector("button[type=submit]");
    if (button && button.getAttribute("aria-disabled") === "true") problems.push(`${label}: the send button stayed disabled`);
    return { problems, notes: [] };
  }

  // ---------------------------------------------------------------- workshop requests (docs/28, 28.5)
  // The request form (form[data-enquiry]) has rules of its own (2027 prompt): one key per set of answers, so a second
  // press, or trying again after a time limit, finds the first request instead of making another; nothing while a
  // request is on its way; an offline message and a time limit that keep every answer; and "received" only with the
  // server's reference. The network is replaced inside the page, so nothing is sent anywhere.
  const ENQ_REF = "AUT-TEST-0001";
  const ENQ_KEY = /^[A-Za-z0-9_-]{16,80}$/;
  const ENQ_SAVED = { status: 201, body: { ok: true, state: "saved", reference: ENQ_REF, title: "Request received (test)",
    paragraphs: ["A test confirmation."], local_only: true, note: "Saved only on this computer (test)." } };
  function enqTexts(form) {
    try { return JSON.parse((form.querySelector(".enq-texts") || {}).textContent || "{}"); } catch (e) { return {}; }
  }
  function enqSet(form, name, value) {
    const c = form.querySelector(`[name="${name}"]`);
    if (!c) return;
    c.value = value;
    c.dispatchEvent(new Event("input", { bubbles: true }));
    c.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function enqDay(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  function enqFill(form) {
    const offer = form.querySelector('input[name="offer"]');
    if (offer && offer.type === "radio") { offer.checked = true; offer.dispatchEvent(new Event("change", { bubbles: true })); }
    enqSet(form, "organization", "Maple Test Residence");
    enqSet(form, "contact_name", "Sam Tester");
    enqSet(form, "work_email", "sam.tester@example.test");
    enqSet(form, "date_1", enqDay(30));
    enqSet(form, "headcount", "12");
  }
  // Answers by call number (the last one repeats): a response, "unreachable", or "hang" (no answer until the page
  // gives up and aborts the request).
  function enqStub(answers) {
    const calls = [];
    window.fetch = (url, init) => {
      let body = null;
      try { body = JSON.parse(init && init.body); } catch (e) { body = null; }
      calls.push({ url: String(url), body });
      const answer = answers[Math.min(calls.length - 1, answers.length - 1)];
      if (answer === "unreachable") return Promise.reject(new TypeError("Failed to fetch"));
      if (answer === "hang") {
        return new Promise((resolve, reject) => {
          const signal = init && init.signal;
          if (signal) signal.addEventListener("abort", () => reject(new DOMException("The request was aborted.", "AbortError")));
        });
      }
      const respond = () => new Response(answer.raw !== undefined ? answer.raw : JSON.stringify(answer.body),
        { status: answer.status, headers: { "Content-Type": answer.raw !== undefined ? "text/html" : "application/json" } });
      return answer.delay ? new Promise((r) => setTimeout(() => r(respond()), answer.delay)) : Promise.resolve(respond());
    };
    return calls;
  }
  // What the page must say for each answer that is not a saved request (a function of the page's own messages).
  const ENQ_FAILS = {
    unreachable: { answers: ["unreachable"], expect: (t) => t.timeout },
    review: { answers: [{ status: 409, body: { ok: false, state: "review", reference: ENQ_REF, message: "Held for a person to check (test)." } }], expect: () => ENQ_REF },
    closed: { answers: [{ status: 503, body: { ok: false, message: "Requests are not open yet (test)." } }], expect: () => "Requests are not open yet (test)." },
    busy: { answers: [{ status: 429, body: { ok: false, message: "Too many requests (test)." } }], expect: () => "Too many requests (test)." },
    unconfirmed: { answers: [{ status: 200, body: { ok: false } }], expect: (t) => t.unavailable },
    noref: { answers: [{ status: 201, body: { ok: true, state: "saved" } }], expect: (t) => t.unavailable },
    broken: { answers: [{ status: 500, raw: "<h1>Server error</h1>" }], expect: (t) => t.unavailable },
  };
  async function enquiryFlow(kind) {
    prepare();
    const problems = [];
    const form = document.querySelector("form[data-enquiry]");
    if (!form) return { problems: ["no workshop request form"], notes: [] };
    const texts = enqTexts(form);
    const done = (summary) => ({ problems, notes: [], summary: summary || "" });
    const summaryBox = () => summaryOf(form);
    const said = (text) => { const s = summaryBox(); return !!(text && s && !s.hidden && s.textContent.includes(text)); };
    const onSummary = () => { const s = summaryBox(); const h = s && s.querySelector("h2, h3, h4"); return !!h && document.activeElement === h; };
    const panel = () => document.querySelector(".form-success");
    const button = form.querySelector("button[type=submit]");
    const status = form.querySelector(".enq-status");
    const kept = () => {
      const org = form.querySelector('[name="organization"]');
      const email = form.querySelector('[name="work_email"]');
      if (!org || org.value !== "Maple Test Residence" || !email || !email.value) problems.push("the visitor's answers were lost");
    };
    const idle = () => {
      if (button && button.getAttribute("aria-disabled") === "true") problems.push("the button stayed disabled");
      if (status && status.textContent.trim()) problems.push(`the status line still says "${status.textContent.trim()}"`);
    };
    const failedWell = (calls, expected, count = 1) => {
      if (calls.length !== count) problems.push(`expected ${count} request(s), saw ${calls.length}`);
      if (panel()) problems.push("a confirmation appeared although the server did not confirm a saved request");
      if (!said(expected)) problems.push(`the message does not say "${String(expected).slice(0, 60)}" (it says "${(summaryBox() || {}).textContent || ""}")`);
      if (!onSummary()) problems.push(`focus is on ${describe(document.activeElement)}, not the message`);
      kept();
      idle();
    };
    for (const k of ["required", "email", "offline", "timeout", "unavailable", "sending", "review", "date_twice"]) {
      if (!texts[k]) problems.push(`the page gives no "${k}" message`);
    }

    if (kind === "form") {
      for (const c of form.querySelectorAll("input:not([type=hidden]), select, textarea")) {
        if (c.name === "website") continue;
        const named = (c.labels && c.labels.length) || c.getAttribute("aria-label") || c.getAttribute("aria-labelledby") ||
          ((c.type === "checkbox" || c.type === "radio") && c.closest("label"));
        if (!named) problems.push(`${describe(c)} has no label`);
      }
      const honeypot = form.querySelector('[name="website"]');
      if (!honeypot) problems.push("no honeypot field");
      else if (honeypot.tabIndex !== -1 || !honeypot.closest("[aria-hidden='true'], .hp, [hidden]")) problems.push("the honeypot field can be reached by keyboard or screen reader");
      const route = form.querySelector('input[type=hidden][name="route"]');
      if (!route || route.value !== location.pathname) problems.push(`the hidden route is "${route && route.value}", not ${location.pathname}`);
      if (form.querySelector("textarea")) problems.push("the form has a free-text box");
      const marketing = form.querySelector('[name="marketing"]');
      if (!marketing) problems.push("no marketing consent box");
      else if (marketing.checked || marketing.defaultChecked || marketing.required) problems.push("the marketing box starts ticked or is required");
      if ((form.getAttribute("method") || "").toLowerCase() !== "post" || form.getAttribute("action") !== "/api/enquiries") problems.push(`the form posts to ${form.getAttribute("action")} by ${form.getAttribute("method")}`);
      if (!status || status.getAttribute("role") !== "status") problems.push("the status line is not a polite live region");
      return done(`${form.querySelectorAll("input:not([type=hidden]), select").length} controls`);
    }
    if (kind === "empty") {
      const calls = enqStub([ENQ_SAVED]);
      form.requestSubmit();
      await wait(80);
      if (calls.length) problems.push("an empty form was sent");
      const box = summaryBox();
      if (!box || box.hidden) { problems.push("no error summary"); return done(); }
      if (!onSummary()) problems.push(`focus is on ${describe(document.activeElement)}, not the error summary`);
      const required = [...form.querySelectorAll("[data-field]")].filter((f) => f.hasAttribute("data-required") || f.querySelector("[required]"));
      for (const field of required) {
        const msg = field.querySelector(".error-msg");
        if (!msg || !msg.id || !msg.textContent.trim()) { problems.push(`${field.getAttribute("data-field")} shows no error message`); continue; }
        for (const c of field.querySelectorAll("input:not([type=hidden]), select")) {
          if (c.getAttribute("aria-invalid") !== "true") problems.push(`${describe(c)} is not marked aria-invalid`);
          if (!(c.getAttribute("aria-describedby") || "").split(" ").includes(msg.id)) problems.push(`${describe(c)} is not linked to its error message`);
        }
      }
      const links = [...box.querySelectorAll("a[href^='#']")];
      if (links.length !== required.length) problems.push(`the summary lists ${links.length} problem(s) for ${required.length} required field(s)`);
      for (const a of links) if (!document.getElementById(a.getAttribute("href").slice(1))) problems.push(`summary link ${a.getAttribute("href")} points nowhere`);
      enqFill(form);
      await frames(2);
      const still = [...form.querySelectorAll("[aria-invalid='true']")];
      if (still.length) problems.push(`errors stayed after the fields were corrected: ${still.slice(0, 3).map(describe).join(", ")}`);
      return done(`${required.length} required fields`);
    }
    if (kind === "keep") {
      const calls = enqStub([ENQ_SAVED]);
      enqFill(form);
      enqSet(form, "work_email", "sam.tester-at-example");
      form.requestSubmit();
      await wait(80);
      if (calls.length) problems.push("a form with a broken email address was sent");
      const email = form.querySelector('[name="work_email"]');
      if (email.getAttribute("aria-invalid") !== "true") problems.push("the email field is not marked aria-invalid");
      if (!said(texts.email)) problems.push("the summary does not give the email message");
      if (!onSummary()) problems.push(`focus is on ${describe(document.activeElement)}, not the error summary`);
      if (email.value !== "sam.tester-at-example") problems.push("the email the visitor typed was lost");
      kept();
      return done();
    }
    if (kind === "twice") {
      if (!form.querySelector('[name="date_2"]')) return done("no second date on this form");
      const calls = enqStub([ENQ_SAVED]);
      enqFill(form);
      enqSet(form, "date_2", enqDay(30));
      form.requestSubmit();
      await wait(80);
      if (calls.length) problems.push("the same date twice was sent");
      const d2 = form.querySelector('[name="date_2"]');
      if (d2.getAttribute("aria-invalid") !== "true") problems.push("the second date is not marked aria-invalid");
      if (!said(texts.date_twice)) problems.push("the summary does not say the two dates must differ");
      enqSet(form, "date_2", enqDay(31));
      form.requestSubmit();
      await wait(150);
      if (calls.length !== 1) problems.push(`after a different second date, expected one request, saw ${calls.length}`);
      if (!panel()) problems.push("no confirmation after the second date was changed");
      return done();
    }
    if (kind === "sent") {
      const calls = enqStub([ENQ_SAVED]);
      const allowed = new Set([...form.elements].map((c) => c.name).filter(Boolean).concat(["idempotency_key", "_elapsed"]));
      enqFill(form);
      form.requestSubmit();
      await wait(150);
      if (calls.length !== 1) { problems.push(`expected one request, saw ${calls.length}`); return done(); }
      const body = calls[0].body || {};
      if (!/\/api\/enquiries$/.test(new URL(calls[0].url, location.href).pathname)) problems.push(`sent to ${calls[0].url}`);
      if (!ENQ_KEY.test(body.idempotency_key || "")) problems.push("no idempotency key of the agreed form");
      if (body.route !== location.pathname) problems.push(`the request names route ${body.route}`);
      if (body.marketing && body.marketing !== "false") problems.push("marketing consent was sent although the box was left unticked");
      for (const k of Object.keys(body)) if (!allowed.has(k)) problems.push(`the request carries a field the form does not have: ${k}`);
      const p = panel();
      if (!p) { problems.push("no confirmation after the server saved the request"); return done(); }
      if (p.getAttribute("role") !== "status") problems.push("the confirmation is not a status message");
      if (document.activeElement !== p) problems.push("focus did not move to the confirmation");
      if (!p.textContent.includes(ENQ_REF)) problems.push("the confirmation does not show the reference");
      if (!/Private preview: nothing was sent/.test(p.textContent) || !/Saved locally/.test(p.textContent)) problems.push("the local confirmation does not say that nothing was sent");
      if (/message sent|email (was |has been )?sent/i.test(p.textContent.replace(/No email was sent/g, ""))) problems.push("the local confirmation says an email was sent");
      return done(`one request, reference shown, key ${body.idempotency_key.length} characters`);
    }
    if (kind === "double") {
      const calls = enqStub([Object.assign({}, ENQ_SAVED, { delay: 300 })]);
      enqFill(form);
      form.requestSubmit();
      form.requestSubmit();
      form.requestSubmit();
      await wait(60);
      if (button && button.getAttribute("aria-disabled") !== "true") problems.push("the button does not show that a request is on its way");
      if (!status || !status.textContent.trim()) problems.push("the status line says nothing while the request is on its way");
      await wait(450);
      if (calls.length !== 1) problems.push(`three quick presses sent ${calls.length} requests`);
      if (document.querySelectorAll(".form-success").length !== 1) problems.push("not exactly one confirmation");
      return done();
    }
    if (kind === "retry" || kind === "changed") {
      form.setAttribute("data-timeout", "150");
      const calls = enqStub(["hang", ENQ_SAVED]);
      enqFill(form);
      form.requestSubmit();
      await wait(330);
      failedWell(calls, texts.timeout);
      if (kind === "changed") enqSet(form, "contact_name", "Sam Tester-Lee");
      form.requestSubmit();
      await wait(150);
      if (calls.length !== 2) { problems.push(`expected a second request, saw ${calls.length}`); return done(); }
      const same = calls[1].body.idempotency_key === calls[0].body.idempotency_key;
      if (kind === "retry" && !same) problems.push("trying again used a new key, so the server could save the request twice");
      if (kind === "changed" && same) problems.push("changed answers went out under the first key (the server would hold them for review)");
      if (!panel() || !panel().textContent.includes(ENQ_REF)) problems.push("no confirmation with the reference after trying again");
      return done();
    }
    if (kind === "offline") {
      const calls = enqStub([ENQ_SAVED]);
      try { Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false }); } catch (e) { problems.push("could not simulate being offline"); return done(); }
      try {
        enqFill(form);
        form.requestSubmit();
        await wait(80);
      } finally { delete navigator.onLine; }
      if (calls.length) problems.push("a request was attempted while offline");
      if (!said(texts.offline)) problems.push("no offline message");
      if (!onSummary()) problems.push(`focus is on ${describe(document.activeElement)}, not the message`);
      kept();
      idle();
      return done();
    }
    if (kind === "rejected") {
      const message = "The server could not accept this answer (test).";
      const calls = enqStub([{ status: 400, body: { ok: false, errors: { work_email: message } } }]);
      enqFill(form);
      form.requestSubmit();
      await wait(150);
      failedWell(calls, message);
      const email = form.querySelector('[name="work_email"]');
      const msg = email.closest("[data-field]").querySelector(".error-msg");
      if (email.getAttribute("aria-invalid") !== "true") problems.push("the field the server rejected is not marked aria-invalid");
      if (!msg || !(email.getAttribute("aria-describedby") || "").split(" ").includes(msg.id)) problems.push("the server's message is not linked to its field");
      return done();
    }
    const fail = ENQ_FAILS[kind];
    if (!fail) return { problems: [`unknown request flow ${kind}`], notes: [] };
    const calls = enqStub(fail.answers);
    enqFill(form);
    form.requestSubmit();
    await wait(150);
    failedWell(calls, fail.expect(texts));
    return done();
  }

  // ---------------------------------------------------------------- the Global Journey globe
  // The drawing is decoration, hidden from screen readers: the numbered stop tabs, their panels and the Play button
  // carry every destination. Play must announce each step ("Edition 4: Ghana. Directional goal."), offer to pause,
  // and stop when the person chooses a stop. Since Dec 8, 2026 the stops are numbered editions with no years.
  async function globeWidget() {
    prepare();
    const problems = [];
    const stage = document.querySelector("[data-globe]");
    const loop = stage && stage.closest("[data-loop]");
    if (!loop) return { problems, notes: [] };
    if (stage.getAttribute("aria-hidden") !== "true") problems.push("the globe drawing is not hidden from screen readers");
    const inside = [...stage.querySelectorAll(FOCUSABLE)];
    if (inside.length) problems.push(`the hidden globe holds ${inside.length} thing(s) that take keyboard focus`);
    const tabs = [...loop.querySelectorAll('[role="tab"]')];
    tabs.forEach((tab, i) => {
      const year = (tab.querySelector(".gj-stop-year") || tab).textContent.trim();
      const edition = Number.parseInt(year, 10);
      const panel = document.getElementById(tab.getAttribute("aria-controls") || "");
      const chip = panel && panel.querySelector(".gj-chips");
      const status = chip ? chip.textContent.trim() : "";
      if (i === 0 ? !/^Proposed/.test(status) : status !== "Directional goal") problems.push(`${year}: its status says "${status}"`);
      const say = tab.getAttribute("data-say") || "";
      if (!say.startsWith(`Edition ${edition}: `) || !say.includes(status.split(" · ")[0])) problems.push(`${year}: the Play announcement "${say}" does not give the edition and status`);
      // The panel's heading names the place: "Edition 4: " for screen readers, then the city and country, or the
      // country alone where no city has been chosen. The tab must name the same place.
      const city = panel && panel.querySelector(".gj-city");
      const place = city ? city.textContent.replace(/^Edition \d+: /, "").split(",")[0].trim() : "";
      if (!place || !tab.textContent.replace(/\s+/g, " ").includes(place)) problems.push(`${year}: the tab does not name its place`);
    });
    const play = loop.querySelector("[data-gj-play]");
    const live = loop.querySelector("[data-gj-status]");
    if (!play) return { problems: problems.concat("no Play button"), notes: [] };
    if (!live || live.getAttribute("aria-live") !== "polite") problems.push("Play's announcements are not in a polite live region");
    const label = () => [...play.children].filter((c) => !c.hidden).map((c) => c.textContent.trim()).join(" ");
    const selected = () => tabs.findIndex((t) => t.getAttribute("aria-selected") === "true");
    const start = label();
    if (!/^Play/.test(start)) problems.push(`the Play button says "${start}"`);
    play.click();
    await frames(3);
    if (selected() !== 1) problems.push(`Play did not move on to the next destination (selected: ${selected() + 1})`);
    if (!/^Pause/.test(label())) problems.push(`while playing, the button says "${label()}" instead of offering to pause`);
    if (live && live.textContent !== tabs[1].getAttribute("data-say")) problems.push(`Play announced "${live.textContent}"`);
    play.click();
    await frames(2);
    if (label() !== start) problems.push("pressing the button again did not pause the journey");
    play.click();
    await frames(2);
    const at = selected();
    tabs[at].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    await frames(2);
    if (label() !== start) problems.push("choosing a stop with the arrow keys did not pause the journey");
    tabs[tabs.length - 1].click();
    await frames(2);
    play.click();
    await frames(2);
    if (selected() !== 0) problems.push("Play at the last destination does not start again from the first");
    play.click();
    return { problems, notes: [`${tabs.length} destinations, Play, pause and the arrow keys checked`] };
  }

  // The globe turns by script, frame by frame, so the animation checks below cannot see it. It runs with the
  // "globe clock" (tools/a11y_flows.swift), which supplies animation frames in a hidden window. With motion on it
  // must sway when idle and turn to a chosen stop (the control); with reduced motion or Off it must do neither.
  async function globeMotion() {
    prepare();
    const grat = document.querySelector("[data-globe] svg.gj-svg .gj-grat");
    if (!grat) return { problems: ["no globe drawing found"], notes: [] };
    const drawn = () => grat.getAttribute("d");
    await wait(400);
    const a = drawn();
    await wait(1200);
    const idle = drawn() !== a;
    const tab = document.querySelector('[data-globe]').closest('[data-loop]').querySelectorAll('[role="tab"]')[2];
    tab.click();
    await wait(120);
    const b = drawn();
    await wait(600);
    const turn = drawn() !== b;
    return { problems: [], notes: [], idle, turn };
  }

  // ---------------------------------------------------------------- motion
  function rewriteMotionRules(reduce) {
    const visit = (rules) => {
      for (const rule of rules) {
        if (typeof CSSMediaRule !== "undefined" && rule instanceof CSSMediaRule) {
          const text = rule.media.mediaText;
          if (/prefers-reduced-motion:\s*reduce/.test(text)) rule.media.mediaText = reduce ? "all" : "not all";
          else if (/prefers-reduced-motion:\s*no-preference/.test(text)) rule.media.mediaText = reduce ? "not all" : "all";
        }
        if (rule.cssRules) visit(rule.cssRules);
      }
    };
    for (const sheet of document.styleSheets) { try { visit(sheet.cssRules); } catch (e) { /* other origin */ } }
  }
  function unpause() {
    // A hidden page (this test runs in a window nobody sees) and figures outside the window are paused on purpose;
    // the check is about what would run for a visitor, so those pauses are lifted first.
    document.documentElement.classList.remove("is-hidden");
    document.querySelectorAll(".is-offscreen").forEach((el) => el.classList.remove("is-offscreen"));
  }
  function runningLoops() {
    unpause();
    return document.getAnimations().filter((a) => {
      if (typeof CSSTransition !== "undefined" && a instanceof CSSTransition) return false;
      if (a.playState !== "running") return false;
      // WCAG 2.2.2 covers motion that starts by itself and lasts more than five seconds: loops, or long animations.
      // One-off entrances (about a second) are below it; the reduced-motion setting removes those as well.
      const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : {};
      return t.iterations === Infinity || (t.endTime || 0) > 5000;
    }).map((a) => describe(a.effect && a.effect.target) + (a.animationName ? ` (${a.animationName})` : ""));
  }
  async function reducedMotion() {
    rewriteMotionRules(true);
    await wait(300);
    // With the system setting on, the reduced-motion rules apply from the first paint, so transitions take .001 ms.
    // Here they were switched on after loading; transitions already under way are finished to match.
    for (const a of document.getAnimations()) if (typeof CSSTransition !== "undefined" && a instanceof CSSTransition) { try { a.finish(); } catch (e) { /* idle */ } }
    await wait(600);
    const problems = [], notes = [];
    const loops = runningLoops();
    if (loops.length) problems.push(`animations that loop or last over 5 seconds still run with reduced motion (${loops.length}): ${[...new Set(loops)].slice(0, 4).join(", ")}`);
    const launch = document.querySelector("[data-launch-screen]");
    if (launch && rendered(launch)) problems.push("the opening sequence plays with reduced motion");
    if (getComputedStyle(document.documentElement).scrollBehavior === "smooth") problems.push("smooth scrolling stays on with reduced motion");
    const hiddenReveal = [...document.querySelectorAll(".reveal")].filter((el) => Number(getComputedStyle(el).opacity) < 1);
    if (hiddenReveal.length) problems.push(`${hiddenReveal.length} section(s) stay faded out with reduced motion`);
    const mode = document.documentElement.getAttribute("data-ambience");
    if (mode !== "off") problems.push(`the background motion setting is "${mode}" instead of Off`);
    const note = document.querySelector("[data-motion-note]");
    if (note && note.hidden) notes.push("the 'your device asks for less motion' note is hidden");
    return { problems, notes };
  }
  async function offMode() {
    await wait(900);
    const problems = [];
    const mode = document.documentElement.getAttribute("data-ambience");
    if (mode !== "off") problems.push(`the saved Off setting was not applied (the page says "${mode}")`);
    const launch = document.querySelector("[data-launch-screen]");
    if (launch && rendered(launch)) problems.push("the opening sequence plays with motion Off");
    const loops = runningLoops();
    if (loops.length) problems.push(`animations that loop or last over 5 seconds still run with motion Off (WCAG 2.2.2) (${loops.length}): ${[...new Set(loops)].slice(0, 4).join(", ")}`);
    return { problems, notes: [] };
  }
  async function fullMode() {
    // The control: with motion on, the check must see animations, or the two checks above prove nothing.
    await wait(900);
    return { problems: [], notes: [], loops: runningLoops().length };
  }

  // ---------------------------------------------------------------- text spacing (WCAG 1.4.12)
  // Text is cut off when it ends up outside a box that clips it (overflow hidden or clip), or past the side of the
  // window (the body hides sideways overflow). A box that scrolls (overflow auto) keeps its text reachable.
  // Decorations carry no text, so a box that clips only decorations is never reported.
  // Hidden on purpose with the screen-reader-only pattern (as .vh is), here or by a media query: read, never shown.
  function screenReaderOnly(el) {
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p), r = p.getBoundingClientRect();
      if (s.position === "absolute" && r.width <= 1 && r.height <= 1 && /inset\(50%\)|rect\(0/.test(`${s.clipPath} ${s.clip}`)) return true;
    }
    return false;
  }
  function cutText() {
    const cut = [], ellipsis = [];
    const done = new Set();
    const range = document.createRange();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement;
      if (!el || done.has(el) || !rendered(el)) continue;
      if (el.closest("[aria-hidden='true'], .vh, .sr-only, script, style, noscript, template, dialog:not([open])")) continue;
      if (screenReaderOnly(el)) continue;
      const closed = el.closest("details:not([open])");
      if (closed && !el.closest("summary")) continue;
      range.selectNodeContents(node);
      const boxes = [...range.getClientRects()].filter((b) => b.width > 0.5 && b.height > 0.5);
      if (!boxes.length) continue;
      let checkX = true, checkY = true, found = null;
      for (let p = el; p && p !== document.body; p = p.parentElement) {
        const st = getComputedStyle(p);
        const clipX = checkX && /hidden|clip/.test(st.overflowX), clipY = checkY && /hidden|clip/.test(st.overflowY);
        if (clipX || clipY) {
          const r = p.getBoundingClientRect();
          const left = r.left + p.clientLeft, top = r.top + p.clientTop, right = left + p.clientWidth, bottom = top + p.clientHeight;
          const outX = clipX && boxes.some((b) => b.left < left - 1 || b.right > right + 1);
          const outY = clipY && boxes.some((b) => b.top < top - 1 || b.bottom > bottom + 1);
          if (outX || outY) { found = { box: p, axis: outX ? "width" : "height", ellipsis: st.textOverflow === "ellipsis" }; break; }
        }
        if (/auto|scroll/.test(st.overflowX)) checkX = false;
        if (/auto|scroll/.test(st.overflowY)) checkY = false;
      }
      if (!found && checkX && boxes.some((b) => b.right > innerWidth + 1 || b.left < -1)) found = { box: null, axis: "width" };
      if (!found) continue;
      done.add(el);
      const where = found.box ? `inside ${describe(found.box)}` : "past the side of the window";
      (found.ellipsis ? ellipsis : cut).push(`${describe(el)} ${where} (${found.axis})`);
    }
    // Controls with no text of their own (icon buttons) must not end up past the side of the window either.
    for (const el of document.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, summary")) {
      if (!rendered(el) || el.closest("[aria-hidden='true'], dialog:not([open]), .vh, .skip-link")) continue;
      if (el.closest("details:not([open])") && !el.closest("summary")) continue;
      let scrolls = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX)) { scrolls = true; break; }
      const r = el.getBoundingClientRect();
      if (!scrolls && (r.right > innerWidth + 1 || r.left < -1) && !done.has(el)) cut.push(`${describe(el)} past the side of the window (control)`);
    }
    return { cut, ellipsis };
  }
  async function textSpacing() {
    prepare();
    const sheet = [...document.styleSheets].find((x) => x.href && x.href.includes("/static/css/site.css"));
    if (!sheet) return { problems: ["site.css not found"], notes: [] };
    const baseline = cutText(); // anything cut before the spacing changes is reported separately
    sheet.insertRule("*, *::before, *::after { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; }", sheet.cssRules.length);
    sheet.insertRule("p { margin-bottom: 2em !important; }", sheet.cssRules.length);
    await frames(3); // the header measures itself again when text sizes change
    const after = cutText();
    const problems = [], notes = [];
    const fresh = after.cut.filter((c) => !baseline.cut.includes(c));
    if (baseline.cut.length) problems.push(`text cut off even without the spacing change (${baseline.cut.length}): ${baseline.cut.slice(0, 3).join("; ")}`);
    if (fresh.length) problems.push(`text cut off with WCAG text spacing (${fresh.length}): ${fresh.slice(0, 4).join("; ")}`);
    if (after.ellipsis.length) notes.push(`shortened with "…" with text spacing (${after.ellipsis.length}): ${after.ellipsis.slice(0, 3).join("; ")}`);
    const wider = document.documentElement.scrollWidth - innerWidth;
    if (wider > 1 && !fresh.length) notes.push(`the page is ${wider}px wider than the window, but no text or control is cut off (decoration)`);
    return { problems, notes };
  }

  async function spacingControl() {
    // The control: a box too narrow for its text, clipping it, must be reported.
    prepare();
    const sheet = [...document.styleSheets].find((x) => x.href && x.href.includes("/static/css/site.css"));
    sheet.insertRule(".a11y-control-box { width: 60px; overflow: hidden; white-space: nowrap; }", sheet.cssRules.length);
    const box = document.createElement("p");
    box.className = "a11y-control-box";
    box.textContent = "This sentence is far too long for its box";
    document.getElementById("main").appendChild(box);
    const found = cutText().cut.some((c) => c.includes("a11y-control-box"));
    box.remove();
    return { problems: found ? [] : ["the text-spacing check did not notice text clipped by a narrow box"], notes: [] };
  }
  function spare() {
    const row = document.querySelector(".header-inner"), style = getComputedStyle(row);
    const limit = row.getBoundingClientRect().right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth);
    const kids = [...row.children].filter((k) => k.getBoundingClientRect().width);
    const used = kids.reduce((sum, k) => sum + k.getBoundingClientRect().width, 0) + parseFloat(style.columnGap || 0) * (kids.length - 1);
    return limit - row.getBoundingClientRect().left - parseFloat(style.paddingLeft) - parseFloat(style.borderLeftWidth) - used;
  }
  async function headerFit() {
    // With WCAG text spacing the full navigation no longer fits at desktop widths: the header must switch to the
    // menu button (and the menu must work), then switch back when the spacing is removed.
    prepare();
    const problems = [], notes = [];
    const root = document.documentElement, row = document.querySelector(".header-inner"), btn = document.querySelector("[data-menu-toggle]");
    const sheet = [...document.styleSheets].find((x) => x.href && x.href.includes("/static/css/site.css"));
    const over = () => {
      // How far the last visible item reaches past the row's content edge, and how many icons were squeezed out of
      // square (the sign of a row that shrank its items instead of overflowing).
      const style = getComputedStyle(row);
      const limit = row.getBoundingClientRect().right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth);
      let right = 0;
      for (const kid of row.children) { const box = kid.getBoundingClientRect(); if (box.width) right = Math.max(right, box.right); }
      const squeezed = [...row.querySelectorAll("svg")].filter((s) => { const b = s.getBoundingClientRect(); return b.width && b.height - b.width > 0.5; }).length;
      return { px: Math.max(0, Math.round(right - limit)), squeezed };
    };
    const fits = () => { const o = over(); return o.px <= 1 && !o.squeezed; };
    const compactBefore = root.classList.contains("nav-compact");
    const start = over();
    if (start.px > 1) problems.push(`at ${innerWidth}px the header row is ${start.px}px too wide`);
    if (start.squeezed) problems.push(`at ${innerWidth}px ${start.squeezed} header icon(s) are squeezed out of shape`);
    if (compactBefore && innerWidth > 1200) problems.push(`at ${innerWidth}px the header uses the menu button without any text spacing`);
    notes.push(`spare room in the header row at ${innerWidth}px: ${Math.round(spare())}px`);
    sheet.insertRule("*, *::before, *::after { letter-spacing: .12em !important; word-spacing: .16em !important; }", sheet.cssRules.length);
    const index = sheet.cssRules.length - 1;
    await wait(150); // the header's size watcher runs at the next update
    const compact = root.classList.contains("nav-compact");
    if (!fits()) problems.push(`with text spacing the header row is ${over().px}px too wide (${over().squeezed} icon(s) squeezed)`);
    notes.push(compact ? "with text spacing the header switched to the menu button" : "with text spacing the full navigation still fits");
    if (compact) {
      const menu = await mobileMenu();
      problems.push(...menu.problems.map((p) => `menu in the compact header: ${p}`));
    }
    sheet.deleteRule(index);
    // The header's size watcher runs at a rendering update, which a hidden window gives only now and then.
    for (let i = 0; i < 20 && root.classList.contains("nav-compact") !== compactBefore; i++) await wait(100);
    if (root.classList.contains("nav-compact") !== compactBefore) problems.push("after the spacing was removed, the header did not return to how it was (waited 2 seconds)");
    return { problems, notes };
  }

  // ---------------------------------------------------------------- screen-reader semantics
  // What a screen reader reads comes from roles, names and structure. These checks cover the parts a visual check
  // misses: words that run together in a name, landmarks, lists, images, live regions and states.
  const SEPARATE = /^(block|flex|grid|list-item|table|table-row|table-cell|table-caption|flow-root|inline-block|inline-flex|inline-grid)$/;
  function gluedWords(el) {
    // Text in separate boxes (blocks, flex or grid items) looks apart on screen but is read as one name: without a
    // space, "Overview" and "Our question" become "OverviewOur question".
    const texts = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.nodeValue) continue;
      const hidden = n.parentElement.closest("[aria-hidden='true'], .vh-skip");
      if (hidden && el.contains(hidden)) continue;
      if (!n.parentElement.getClientRects().length && !n.parentElement.closest(".vh")) continue;
      texts.push(n);
    }
    const glued = [];
    for (let i = 1; i < texts.length; i++) {
      const a = texts[i - 1].nodeValue, b = texts[i].nodeValue;
      // Punctuation belongs to the word before it: a globe tab's hidden ": " after its number reads "Edition 01: Toronto,
      // Canada", which is what it should read, so it is not two words run together.
      if (/\s$/.test(a) || /^[\s.,:;!?)\]]/.test(b)) continue;
      const pa = texts[i - 1].parentElement, pb = texts[i].parentElement;
      let apart = false;
      for (const start of [pa, pb]) {
        for (let p = start; p && p !== el && !p.contains(start === pa ? pb : pa); p = p.parentElement) {
          if (SEPARATE.test(getComputedStyle(p).display) || p.tagName === "BR") { apart = true; break; }
        }
        if (apart) break;
      }
      if (apart) glued.push(`${a.trim().slice(-12)}|${b.trim().slice(0, 12)}`);
    }
    return glued;
  }
  const nameOf = (el) => {
    const by = el.getAttribute("aria-labelledby");
    if (by) return by.split(/\s+/).map((id) => (document.getElementById(id) || {}).textContent || "").join(" ").trim();
    return (el.getAttribute("aria-label") || "").trim();
  };
  const ROLES = new Set(("alert alertdialog application article banner button cell checkbox columnheader combobox complementary contentinfo definition " +
    "dialog directory document feed figure form generic grid gridcell group heading img link list listbox listitem log main marquee math menu menubar " +
    "menuitem menuitemcheckbox menuitemradio meter navigation none note option presentation progressbar radio radiogroup region row rowgroup " +
    "rowheader scrollbar search searchbox separator slider spinbutton status switch tab table tablist tabpanel term textbox timer toolbar tooltip " +
    "tree treegrid treeitem").split(" "));
  async function semantics() {
    prepare();
    const problems = [], notes = [];
    const shown = (el) => !el.closest("[aria-hidden='true']") && (el.getClientRects().length > 0 || el.closest(".vh"));
    // Names that run words together
    const glued = [];
    for (const el of document.querySelectorAll("a[href], button, summary, h1, h2, h3, h4, h5, h6, label, legend, th, caption, [role=tab]")) {
      if (!shown(el) || el.hasAttribute("aria-label") || el.hasAttribute("aria-labelledby")) continue;
      const g = gluedWords(el);
      if (g.length) glued.push(`${describe(el)} (${g.slice(0, 2).join(", ")})`);
    }
    if (glued.length) problems.push(`words run together when read aloud (${glued.length}): ${glued.slice(0, 4).join("; ")}`);
    // Landmarks
    const mains = [...document.querySelectorAll("main, [role=main]")].filter((m) => !m.hidden);
    if (mains.length !== 1) problems.push(`${mains.length} main landmarks`);
    const banners = [...document.querySelectorAll("body > header, body > [role=banner], [role=banner]")];
    if (new Set(banners).size !== 1) problems.push(`${new Set(banners).size} banner landmarks (the site header)`);
    const footers = [...document.querySelectorAll("body > footer, [role=contentinfo]")];
    if (new Set(footers).size !== 1) problems.push(`${new Set(footers).size} contentinfo landmarks (the site footer)`);
    const navs = [...document.querySelectorAll("nav, [role=navigation]")].filter((n) => !n.closest("[aria-hidden='true']"));
    if (navs.length > 1) {
      const names = navs.map(nameOf);
      const unnamed = navs.filter((n, i) => !names[i]);
      if (unnamed.length) problems.push(`navigation landmarks without a name (${unnamed.length}): ${unnamed.slice(0, 3).map(describe).join(", ")}`);
      const dup = names.filter((n, i) => n && names.indexOf(n) !== i);
      if (dup.length) problems.push(`navigation landmarks share a name: ${[...new Set(dup)].join(", ")}`);
    }
    if (!document.documentElement.lang) problems.push("the page has no language (html lang)");
    // Lists: a screen reader counts the items, so a list holds only list items
    for (const list of document.querySelectorAll("ul, ol")) {
      const stray = [...list.children].filter((c) => !/^(LI|SCRIPT|TEMPLATE)$/.test(c.tagName));
      if (stray.length) problems.push(`a list holds ${stray[0].tagName.toLowerCase()} elements directly: ${describe(list)}`);
    }
    // Images and drawings
    for (const img of document.querySelectorAll("img[alt]")) {
      const alt = img.getAttribute("alt").trim();
      if (/\.(jpe?g|png|webp|avif|gif|svg)$/i.test(alt) || /^(image|photo|picture|logo|icon|graphic)$/i.test(alt)) problems.push(`an image's alt text says nothing: "${alt}"`);
    }
    const loose = [...document.querySelectorAll("svg")].filter((g) => shown(g) && !g.closest("[aria-hidden='true']") && g.getAttribute("aria-hidden") !== "true" &&
      !g.querySelector("title") && !g.getAttribute("aria-label") && !g.getAttribute("aria-labelledby") && g.getAttribute("role") !== "presentation" && g.getAttribute("role") !== "none");
    if (loose.length) problems.push(`drawings (svg) that are neither named nor hidden (${loose.length}): ${loose.slice(0, 3).map((g) => describe(g.parentElement)).join(", ")}`);
    for (const f of document.querySelectorAll("iframe:not([title])")) problems.push(`an embedded frame has no title: ${describe(f)}`);
    // Roles and states
    for (const el of document.querySelectorAll("[role]")) {
      const bad = el.getAttribute("role").split(/\s+/).filter((r) => r && !ROLES.has(r));
      if (bad.length) problems.push(`unknown role "${bad.join(" ")}" on ${describe(el)}`);
    }
    for (const attr of ["aria-expanded", "aria-selected", "aria-checked", "aria-pressed", "aria-hidden", "aria-current", "aria-invalid", "aria-disabled"]) {
      for (const el of document.querySelectorAll(`[${attr}]`)) {
        const v = el.getAttribute(attr);
        const ok = attr === "aria-current" ? /^(page|step|location|date|time|true|false)$/.test(v)
          : attr === "aria-pressed" || attr === "aria-checked" ? /^(true|false|mixed)$/.test(v)
          : attr === "aria-invalid" ? /^(true|false|grammar|spelling)$/.test(v) : /^(true|false)$/.test(v);
        if (!ok) problems.push(`${attr}="${v}" is not a value screen readers understand (${describe(el)})`);
      }
    }
    for (const el of document.querySelectorAll("[aria-activedescendant]")) {
      const target = document.getElementById(el.getAttribute("aria-activedescendant"));
      if (!target || !(el.contains(target) || (el.getAttribute("role") === "combobox"))) problems.push(`aria-activedescendant on ${describe(el)} points outside it`);
    }
    for (const el of document.querySelectorAll("[aria-live]")) {
      if (!/^(polite|assertive|off)$/.test(el.getAttribute("aria-live"))) problems.push(`aria-live="${el.getAttribute("aria-live")}" on ${describe(el)}`);
    }
    // Tables and links
    for (const t of document.querySelectorAll("table")) if (!t.querySelector("th") && t.getAttribute("role") !== "presentation") notes.push(`a table without header cells: ${describe(t)}`);
    const byName = new Map();
    for (const a of document.querySelectorAll("a[href]")) {
      if (!shown(a)) continue;
      const name = (a.getAttribute("aria-label") || a.textContent).trim().replace(/\s+/g, " ").toLowerCase();
      if (!name) continue;
      const href = a.getAttribute("href").replace(/#.*$/, "") || location.pathname;
      if (!byName.has(name)) byName.set(name, new Set());
      byName.get(name).add(href);
    }
    const ambiguous = [...byName].filter(([, hrefs]) => hrefs.size > 1).map(([name, hrefs]) => `"${name}" → ${[...hrefs].join(", ")}`);
    if (ambiguous.length) notes.push(`the same link text leads to different pages (WCAG 2.4.9, AAA) (${ambiguous.length}): ${ambiguous.slice(0, 3).join("; ")}`);
    return { problems, notes, title: document.title, h1: (document.querySelector("h1") || {}).textContent || "" };
  }

  // ------------------------------------------------------------------------------------------------ the free check
  // The free AI scam readiness check (/check/; docs/28, 28.4), driven by its own buttons in this page: the answer key;
  // scores 0, 3, 4 and 5 with the right result for each; checking without a choice; Back that keeps a choice, checked
  // or not, without counting it again; the review; a full reset; where focus goes; targets of at least 48 px; no
  // storage, cookies or requests; the phone card's link; no family offer while the catalogue keeps it disabled.
  async function checkQuiz() {
    const problems = [];
    const notes = [];
    const app = document.getElementById("chk-app");
    const raw = document.getElementById("chk-data");
    if (!app || !raw || app.hidden) return { problems: ["the check did not start: #chk-app is missing or hidden"], notes };
    const data = JSON.parse(raw.textContent);
    const key = data.questions.map((q) => q.safest).join("");
    if (key !== "BABBB") problems.push(`the answer key is ${key}, not BABBB (playbook p. 56)`);
    if (data.family !== null) problems.push("the family offer is in the page's data, but the catalogue keeps it disabled");
    // Anything kept or sent counts as a problem: storage, cookies and every way a page can send a request.
    const before = { local: localStorage.length, session: sessionStorage.length, cookie: document.cookie,
      resources: performance.getEntriesByType("resource").length };
    const sent = [];
    const origFetch = window.fetch, origBeacon = navigator.sendBeacon, origOpen = XMLHttpRequest.prototype.open;
    window.fetch = (...a) => { sent.push(`fetch ${a[0]}`); return origFetch.apply(window, a); };
    navigator.sendBeacon = (...a) => { sent.push(`beacon ${a[0]}`); return false; };
    XMLHttpRequest.prototype.open = function (...a) { sent.push(`xhr ${a[1]}`); return origOpen.apply(this, a); };
    const small = new Set();
    const sizes = () => {
      for (const el of app.querySelectorAll("button, a[href], label.chk-opt")) {
        const r = el.getBoundingClientRect();
        if (r.height && r.height < 47.5) small.add(`${describe(el)} is ${Math.round(r.height)} px tall`);
      }
    };
    const press = async (sel) => {
      const el = app.querySelector(sel);
      if (!el) throw new Error(`nothing matches ${sel}`);
      el.click();
      await frames(3);
    };
    const focusIs = (el, what) => { if (document.activeElement !== el) problems.push(`${what}: focus is on ${describe(document.activeElement)}`); };
    const view = () => app.firstElementChild;
    const highText = data.results.bands.find((b) => b.min === 4).text;
    const lowText = data.results.bands.find((b) => b.min === 0).text;

    // One attempt with the given choices; extra steps run at a question when asked.
    async function attempt(label, choices, at = {}) {
      if (app.querySelector("[data-retry]")) await press("[data-retry]");
      else await press(".chk-view--intro .btn-primary");
      for (let i = 0; i < 5; i++) {
        const v = view();
        if (v.dataset.question !== String(i + 1)) { problems.push(`${label}: question ${i + 1} did not show`); return null; }
        focusIs(v.querySelector("[data-focus]"), `${label}, question ${i + 1}`);
        if (!v.textContent.includes(`Question ${i + 1} of 5`)) problems.push(`${label}: "Question ${i + 1} of 5" is missing`);
        if (v.querySelector(".chk-fb")) problems.push(`${label}: feedback showed on question ${i + 1} before a choice was checked`);
        if ([...v.querySelectorAll("input")].some((x) => x.checked || x.disabled)) problems.push(`${label}: question ${i + 1} did not start fresh`);
        sizes();
        if (at[i]) await at[i]();
        const input = view().querySelector(`input[value="${choices[i]}"]`);
        if (!input.checked) { input.click(); await frames(2); }
        await press("[data-check]");
        const fb = app.querySelector(".chk-fb");
        if (!fb) { problems.push(`${label}: no feedback after checking question ${i + 1}`); return null; }
        focusIs(fb, `${label}, question ${i + 1}'s feedback`);
        const right = choices[i] === key[i];
        if (fb.classList.contains("is-right") !== right) problems.push(`${label}: question ${i + 1}'s feedback says ${fb.classList.contains("is-right") ? "safest" : "not the safest"}`);
        if (!fb.textContent.includes(data.questions[i].why)) problems.push(`${label}: question ${i + 1}'s feedback lacks its explanation`);
        if (!right && !fb.textContent.includes(`${key[i]}: ${data.questions[i].options["ABC".indexOf(key[i])]}`)) problems.push(`${label}: question ${i + 1}'s feedback does not name the safest step`);
        if (![...app.querySelectorAll("input")].every((x) => x.disabled)) problems.push(`${label}: question ${i + 1}'s choice can still change after checking`);
        sizes();
        await press(i < 4 ? "[data-next]" : "[data-finish]");
      }
      const result = app.querySelector(".chk-view--result");
      if (!result) { problems.push(`${label}: no result after question 5`); return null; }
      focusIs(result.querySelector("[data-focus]"), `${label}, the result`);
      sizes();
      return result;
    }

    const expect = async (label, choices, score, at) => {
      const result = await attempt(label, choices, at);
      if (!result) return;
      const shown = Number(result.dataset.score);
      if (shown !== score) problems.push(`${label}: the score is ${shown}, not ${score}`);
      if (!result.textContent.includes(`Your score: ${score} out of 5.`)) problems.push(`${label}: "Your score: ${score} out of 5." is missing`);
      const band = score >= 4 ? highText : lowText;
      if (!result.textContent.includes(band)) problems.push(`${label}: the result for ${score} is not the playbook's wording`);
      if (!result.textContent.includes(data.results.practice_only)) problems.push(`${label}: the practice-only line is missing`);
      for (const word of [data.results.card, data.results.review, data.results.retry]) {
        if (!result.textContent.includes(word)) problems.push(`${label}: "${word}" is missing from the result`);
      }
      const card = result.querySelector(`a[href="${data.card.file}"]`);
      if (!card) problems.push(`${label}: the phone card's link is missing`);
      if (result.querySelector(".chk-family")) problems.push(`${label}: the family offer shows, but it is disabled`);
      notes.push(`${label}: ${shown} of 5`);
    };

    await expect("all safest", ["B", "A", "B", "B", "B"], 5);
    await expect("four", ["A", "A", "B", "B", "B"], 4);
    // Three, with Back: question 3 checks without a choice first, then picks; at question 4, Back shows question 3
    // as checked (no new points), and an unchecked pick on question 4 survives a trip back and forth.
    await expect("three, with Back", ["A", "B", "B", "B", "B"], 3, {
      2: async () => {
        await press("[data-check]");
        const err = app.querySelector(".chk-error");
        if (!err || !err.textContent.trim()) problems.push("checking without a choice showed no message");
        else if (err.getAttribute("aria-live") !== "polite") problems.push("the no-choice message is not in a live region");
        if (app.querySelector(".chk-fb")) problems.push("checking without a choice showed feedback");
        focusIs(app.querySelector("input"), "after checking without a choice");
      },
      3: async () => {
        view().querySelector('input[value="C"]').click();
        await frames(2);
        await press("[data-back]");
        const v = view();
        if (v.dataset.question !== "3") { problems.push("Back from question 4 did not show question 3"); return; }
        if (!v.querySelector('input[value="B"]').checked || !v.querySelector(".chk-fb")) problems.push("Back did not keep question 3's checked choice and feedback");
        if (v.querySelector("[data-check]")) problems.push("Back offered to check question 3 again");
        await press("[data-next]");
        const again = view().querySelector('input[value="C"]');
        if (!again || !again.checked) problems.push("question 4's unchecked choice was lost after Back and Next");
        if (again && again.disabled) problems.push("question 4 was checked by Back and Next");
      },
    });
    // The review lists every answer with the safest step, and returns to the same result.
    await press("[data-review]");
    const review = app.querySelector(".chk-view--review");
    if (!review) problems.push("Review my answers showed no review");
    else {
      focusIs(review.querySelector("[data-focus]"), "the review");
      const items = review.querySelectorAll(".chk-review-item");
      if (items.length !== 5) problems.push(`the review lists ${items.length} answers, not 5`);
      if (!items[0] || !items[0].textContent.includes(`${data.ui.your_answer}: A. ${data.questions[0].options[0]}`)) problems.push("the review does not show the first answer as chosen");
      if (!items[1] || !items[1].textContent.includes(`${data.safest_label}: A. ${data.questions[1].options[0]}`)) problems.push("the review does not show the safest step");
      sizes();
      await press("[data-result]");
      const back = app.querySelector(".chk-view--result");
      if (!back || back.dataset.score !== "3") problems.push("the review did not return to the same result (3)");
    }
    await expect("none safest", ["A", "B", "A", "A", "A"], 0);

    // Help is always on the page, with targets large enough to tap.
    const help = document.getElementById("check-help");
    if (!help) problems.push("the help box is missing");
    else for (const a of help.querySelectorAll("a[href]")) {
      const r = a.getBoundingClientRect();
      if (r.height < 47.5) problems.push(`${describe(a)} in the help box is ${Math.round(r.height)} px tall`);
    }
    if (help && !help.querySelector('a[href="tel:+18884958501"]')) problems.push("the help box has no link to call the Canadian Anti-Fraud Centre");
    if (help && help.querySelector('a[href^="tel:911"]')) problems.push("911 is a link: a tap must never start an emergency call");
    for (const s of small) problems.push(`target under 48 px: ${s}`);
    window.fetch = origFetch;
    navigator.sendBeacon = origBeacon;
    XMLHttpRequest.prototype.open = origOpen;
    if (sent.length) problems.push(`the check sent requests: ${sent.join(", ")}`);
    if (localStorage.length !== before.local || sessionStorage.length !== before.session) problems.push("the check stored something");
    if (document.cookie !== before.cookie) problems.push("the check set a cookie");
    // Images and stylesheets the page draws as it scrolls (the footer's mark, loaded lazily) carry nothing; any other
    // request made while the check ran does.
    const after = performance.getEntriesByType("resource").slice(before.resources)
      .filter((e) => !["img", "css", "link"].includes(e.initiatorType)).map((e) => `${e.initiatorType} ${e.name}`);
    if (after.length) problems.push(`requests while the check ran: ${after.join(", ")}`);
    // The card file itself: fetched here, after the counts above, by this check only.
    const res = await fetch(data.card.file, { method: "HEAD" });
    if (!res.ok || !/application\/pdf/.test(res.headers.get("content-type") || "")) problems.push(`the phone card file answers ${res.status} ${res.headers.get("content-type")}`);
    return { problems, notes, summary: notes.join(" · ") };
  }

  // The same page without its scripts: every situation on one page as native radio groups; each safest step hidden
  // until a choice, then on request; "Try again" resets; the form is never submitted; help and the card on the page.
  async function checkQuizNoScript() {
    const problems = [];
    const notes = [];
    const form = document.getElementById("chk-all");
    const app = document.getElementById("chk-app");
    if (!form) return { problems: ["the page's own version (#chk-all) is missing"], notes };
    if (form.hidden || !rendered(form)) problems.push("without JavaScript the situations are hidden");
    if (app && rendered(app)) problems.push("without JavaScript the one-at-a-time version shows");
    if (document.documentElement.classList.contains("js")) notes.push("the page's head script ran: page scripts were not off");
    const groups = form.querySelectorAll("fieldset");
    if (groups.length !== 5) problems.push(`${groups.length} situations, not 5`);
    groups.forEach((fs, i) => {
      const radios = fs.querySelectorAll(`input[type="radio"][name="q${i + 1}"]`);
      if (radios.length !== 3) problems.push(`situation ${i + 1} has ${radios.length} choices, not 3`);
      for (const r of radios) if (!r.closest("label")) problems.push(`a choice in situation ${i + 1} has no label`);
      if (!fs.querySelector("legend") || !fs.querySelector("legend").textContent.includes(`Question ${i + 1} of 5`)) problems.push(`situation ${i + 1}'s legend lacks "Question ${i + 1} of 5"`);
    });
    const first = form.querySelector(".chk-q");
    const why = first && first.querySelector(".chk-why");
    const supportsHas = CSS.supports("selector(:has(*))");
    if (why && supportsHas && rendered(why)) problems.push("the safest step shows before a choice");
    const choice = first && first.querySelector('input[value="A"]');
    if (choice) { choice.click(); await frames(2); }
    if (why && !rendered(why)) problems.push("the safest step's disclosure does not appear after a choice");
    if (why && why.open) problems.push("the safest step opened by itself; it opens on request");
    if (why) { why.querySelector("summary").click(); await frames(2); if (!why.open) problems.push("the disclosure does not open"); }
    // Enter on a choice: the form must never be submitted (method dialog; disabled default button).
    const submitter = form.querySelector('[type="submit"]');
    if ((form.getAttribute("method") || "").toLowerCase() !== "dialog") problems.push(`the form's method is ${form.getAttribute("method")}, not dialog`);
    if (!submitter || !submitter.disabled) problems.push("the form's default button is not disabled");
    const href = location.href;
    form.requestSubmit();
    await wait(300);
    if (location.href !== href) problems.push(`submitting the form went to ${location.href}`);
    const reset = form.querySelector('button[type="reset"]');
    if (!reset) problems.push("no Try again (reset) button");
    else {
      reset.click();
      await frames(2);
      if (form.querySelector("input:checked")) problems.push("Try again did not clear the choices");
    }
    const key = document.querySelector(".chk-key");
    if (!key || !key.hidden) problems.push("the printed answer page is missing or shows on screen");
    const help = document.getElementById("check-help");
    if (!help || !rendered(help)) problems.push("the help box is not on the page");
    if (!form.querySelector('a[href="/static/downloads/autonuity-phone-card.pdf"]')) problems.push("the phone card's link is missing");
    notes.push(`5 situations, ${form.querySelectorAll('input[type="radio"]').length} choices, :has ${supportsHas ? "supported" : "not supported"}`);
    return { problems, notes, summary: notes.join(" · ") };
  }

  window.__a11y = { keyboard, keyboardControl, spacingControl, headerFit, semantics, mobileMenu, searchDialog, navDisclosure, tabWidgets, formEmpty, formAnswer, reducedMotion,
    offMode, fullMode, textSpacing, globeWidget, globeMotion, checkQuiz, checkQuizNoScript, formCount: () => document.querySelectorAll("form[data-form]").length,
    enquiryFlow, enquiryCount: () => document.querySelectorAll("form[data-enquiry]").length };
})();
