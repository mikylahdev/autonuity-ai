/**
 * AUTONUITY Academy: the learner's two apps (founder directive, V6 Full Build, Dec 8, 2026).
 *   start  /academy/start/  Choose a programme, then how to begin: with fees on, enrolment (paid, subsidized or
 *                           sponsored) or a key or code you already have; with fees off, a free learner key (no name
 *                           and no email), a key or code you already have, or exploring without saving.
 *   learn  /academy/learn/  Your learning, each programme, the lesson player, the starting check, the final
 *                           assessment and task, the adult's confirmation, the certificate request and the certificate.
 *
 * Pay to begin (the founder, Mon Dec 14, 2026: "they need to pay to begin any program"). With fees on, a programme
 * begins with enrolment: its lessons come from the service only while the enrolment holds a place, and anyone else sees
 * its outline, with the way to enrol. With fees off, learning needs no registration: "explore without saving" opens
 * every lesson and activity, and every programme can also be read in full without JavaScript.
 * The address bar (#...) only ever holds opaque record ids and view names.
 */
import {
  ApiError, add, adultStep, announce, api, art, busy, button, checkbox, clear, downloadBlob, errorBox, errorSummary, exploreDone,
  exploreMark, field, findUnit, focusFirst, h, hashParams, icon, isClosed, issuedDate, linkButton, loadLessons, loadPackage, notice,
  percent, plain, prefs, programmeIndex, said, sayControls, secretBox, setHash, stopSpeaking, timeZone, toolsBar, uid, visibleText, unitsOf,
  verificationFields, viewHead,
} from "./academy-common.js";
import { renderActivity, renderResult } from "./academy-engine.js";
import { certificatePanel } from "./academy-certview.js";

const INDEX = programmeIndex();
const CREDENTIAL = { achievement: "Certificate of Achievement", completion: "Certificate of Completion" };
const LEARN = "/academy/learn/";
const ENROL = "/academy/enrolment/";
// The prices, on the start page when enrolment fees apply (content/pricing.json, via generator/academy_pages.py).
const PRICES = JSON.parse((document.getElementById("ac-pricing") || {}).textContent || "{}");

/** True when enrolment has fees (test or live): a place then comes from the enrolment page, paid, subsidized or sponsored. */
function feesOn(st) {
  return Boolean(st && st.open && st.commerce && st.commerce !== "off");
}

// Pay to begin: the build says so with the prices on this page (#ac-pricing), even while the service is closed.
const PAY_TO_BEGIN = Boolean(PRICES.commerce && PRICES.commerce !== "off");

/** With fees, whether the service says so or the build does: a programme begins with enrolment. */
function paying(st) {
  return PAY_TO_BEGIN || feesOn(st);
}

function capital(text) {
  return `${text[0].toUpperCase()}${text.slice(1)}`;
}

function enrolHref(id, another = false, from = "") {
  return `${ENROL}?programme=${encodeURIComponent(id)}${another ? "&another=1" : ""}${from ? `&from=${from}` : ""}#enrol`;
}

function standardFee() {
  const x = (PRICES.individual || []).find((i) => i.id === "standard");
  if (!x) return "a one-time fee";
  const n = x.amount % 100 === 0 ? String(x.amount / 100) : (x.amount / 100).toFixed(2);
  const label = PRICES.currency_label || "Canadian dollars";
  return `a one-time fee of ${n} ${x.amount === 100 ? label.replace(/s$/, "") : label}`;
}

// ------------------------------------------------------------------------------------------------ shared
let statusPromise = null;
/** The service's status, or { open: false } before launch or when it can't be reached: learning still works. */
function service() {
  if (!statusPromise) {
    statusPromise = api("GET", "/status").then((s) => ({ ...s, open: true }), (err) => {
      if (isClosed(err)) return { open: false, code: err.code };
      throw err;
    });
    statusPromise.catch(() => { statusPromise = null; });
  }
  return statusPromise;
}

/** Session storage for this tab only: a flash message, unsent answers, the email note after a request. */
function session(key, value) {
  try {
    if (value === undefined) return JSON.parse(sessionStorage.getItem(key) || "null");
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage unavailable: nothing is kept between views.
  }
  return null;
}

function flash(message, kind = "ok") {
  session("nsa-flash", { message, kind });
}

function flashBox() {
  const f = session("nsa-flash");
  if (!f) return null;
  session("nsa-flash", null);
  announce(f.message);
  return notice(f.kind || "ok", f.message, "");
}

function hashOf(params) {
  const s = Object.entries(params).filter(([, v]) => v !== null && v !== undefined && v !== false)
    .map(([k, v]) => (v === "" ? encodeURIComponent(k) : `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)).join("&");
  return s ? `#${s}` : "";
}

function go(params, opts) {
  setHash(params, opts);
}

let rendered = false;
function show(root, view) {
  if (!view) return;
  clear(root);
  root.append(view);
  if (rendered) focusFirst(view);
  rendered = true;
}

/** The programme's look (bigger targets for Kids), and large text by default for Senior unless the learner chose. */
function theme(root, tier) {
  if (tier) root.dataset.theme = tier;
  else delete root.dataset.theme;
  let chosen = false;
  try {
    chosen = Boolean(JSON.parse(localStorage.getItem("nsa-prefs") || "{}").size);
  } catch {
    chosen = false;
  }
  root.dataset.size = chosen ? prefs().size : tier === "senior" ? "large" : "standard";
}

const head = viewHead;

function homeLink(label = "Your learning") {
  return { href: LEARN, label, onclick: (ev) => { ev.preventDefault(); go({}); } };
}

function meter(done, total, label) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  const fill = h("span", { class: "ac-meter-fill" });
  fill.style.width = `${pct}%`;
  return h("div", { class: "ac-progress" },
    h("div", { class: "ac-meter", role: "progressbar", "aria-label": label, "aria-valuemin": "0", "aria-valuemax": String(total),
      "aria-valuenow": String(done), "aria-valuetext": `${done} of ${total} done` }, fill),
    h("p", { class: "ac-progress-t", text: `${done} of ${total} done` }));
}

/** The programmes: with fees on, each leads to its page (what it covers, what it costs, how to enrol); with fees off,
 * to exploring it without saving. */
function exploreList() {
  return h("ul", { class: "ac-explore" }, ...Object.entries(INDEX).map(([id, p]) => h("li", null,
    h("a", { class: `ac-explore-link ac-theme-${id}`, href: PAY_TO_BEGIN ? `/academy/programmes/${id}/` : `${LEARN}${hashOf({ p: id })}` }, art(p.art, "ac-art ac-art--sm"),
      h("span", { class: "ac-explore-t" }, h("strong", { text: p.title }), said(", "), h("span", { text: p.audience })), icon("arrow")))));
}

function closedNotice() {
  if (PAY_TO_BEGIN) {
    return notice("info", "Enrolment opens at launch.",
      "Until AUTONUITY Academy launches, no enrolment or payment can be made here. Each programme\u2019s page shows what it covers and what it costs.");
  }
  return notice("info", "Saving progress opens at launch.",
    "Until AUTONUITY Academy launches, you can explore every lesson and activity without saving. Learner keys, results and certificates open at launch.");
}

/** Pay to begin: what someone who hasn't enrolled sees in place of a lesson or the next step. */
function enrolNotice(ctx, title) {
  const p = INDEX[ctx.tier] || {};
  return notice("info", title, `${capital(standardFee())}, or a subsidized or sponsored place. One-time programme enrolment with lifetime access. No recurring payment required. Enrolment opens every lesson, saves the progress and leads to the certificate.${p.minor ? " A parent, guardian or school enrols the learner." : ""}`,
    h("p", null, linkButton("Enrol", enrolHref(ctx.tier), { small: true })));
}

function fail(root, err) {
  const v = h("div", { class: "ac-view" }, head({ title: "Something went wrong" }), errorBox(err));
  const again = button("Try again", { kind: "ghost" });
  again.addEventListener("click", () => {
    if (root.dataset.academyApp === "learn") window.dispatchEvent(new Event("ac:route"));
    else window.location.reload();
  });
  v.append(h("div", { class: "ac-row" }, again, linkButton("AUTONUITY Academy", "/academy/", { kind: "ghost", arrow: false })));
  show(root, v);
}

// ------------------------------------------------------------------------------------------------ progress
function unitState(ctx, id) {
  if (ctx.enrollment) return ctx.enrollment.progress[id] || null;
  return ctx.done.has(id) ? "done" : null;
}

function counts(ctx) {
  const units = unitsOf(ctx.pkg);
  return { done: units.filter((u) => unitState(ctx, u.unit.id) === "done").length, total: units.length };
}

function nextUnit(ctx) {
  const next = unitsOf(ctx.pkg).find((u) => unitState(ctx, u.unit.id) !== "done");
  if (next) return next;
  const f = ctx.pkg.final;
  if (f && !f.graded && unitState(ctx, f.id) !== "done") return { unit: f, module: null, kind: "final" };
  return null;
}

function submitted(ctx, kind) {
  return ((ctx.enrollment && ctx.enrollment.attempts) || []).filter((a) => a.kind === kind && a.submitted_at);
}

function bestOf(ctx, kind) {
  return submitted(ctx, kind).reduce((b, a) => (b === null || a.percent > b.percent ? a : b), null);
}

async function enrolledContext(id) {
  const { enrollment } = await api("GET", `/enrollments/${encodeURIComponent(id)}`);
  let pkg;
  let locked = false;
  try {
    pkg = await loadLessons(enrollment.id);
  } catch (err) {
    // With fees on, an enrolment without a place (its fee refunded, its payment reversed, its place removed) keeps its
    // records but not its lessons: the programme is drawn from its outline.
    if (!(err instanceof ApiError) || err.status !== 402) throw err;
    pkg = await loadPackage(enrollment.programme);
    locked = true;
  }
  return { mode: "enrolled", enrollment, pkg, tier: enrollment.programme, base: { e: enrollment.id }, locked };
}

async function exploreContext(tier) {
  if (!INDEX[tier]) throw new ApiError(404, "not-found", "That programme doesn\u2019t exist.");
  const pkg = await loadPackage(tier);
  // With fees on, the public file is the outline: the programme can be looked at, and begun only by enrolling.
  return { mode: "explore", pkg, tier, done: exploreDone(tier), base: { p: tier }, locked: Boolean(pkg.outline) };
}

// ================================================================================================ start
async function startApp(root) {
  theme(root, null);
  const ids = Object.keys(INDEX);
  const fromUrl = () => {
    const p = new URLSearchParams(window.location.search).get("programme");
    return ids.includes(p) ? p : null;
  };
  // fromCheck: the learner arrives from the free check, so it isn't offered again (Round 2 revised review, Dec 15, 2026).
  const state = { programme: fromUrl(), st: { open: false }, me: { signed_in: null },
    fromCheck: new URLSearchParams(window.location.search).get("from") === "check" };
  try {
    state.st = await service();
  } catch {
    state.st = { open: false };
  }
  if (state.st.open) {
    try {
      state.me = await api("GET", "/me");
    } catch {
      state.me = { signed_in: null };
    }
  }
  const draw = () => show(root, state.programme ? howView(root, state) : chooseView(root, state));
  window.addEventListener("popstate", () => {
    state.programme = fromUrl();
    draw();
  });
  draw();
}

/** The other ways in, kept apart from choosing a programme (review of Dec 14, 2026). */
function routesNav() {
  return h("nav", { class: "ac-routes", "aria-label": "Other ways to begin" }, h("ul", null,
    h("li", null, "Not sure which programme? ", h("a", { href: "/academy/find/", text: "Find my programme" })),
    h("li", null, h("a", { href: "/academy/learn/?with=key", text: "Resume with my key" })),
    h("li", null, h("a", { href: "/academy/learn/?with=code", text: "Use a school code" })),
    h("li", null, h("a", { href: "/academy/institutions/portal/", text: "Staff portal" }))));
}

function chooseView(root, state) {
  const v = h("div", { class: "ac-view ac-start" });
  v.append(routesNav(), h("p", { class: "ac-stepno", text: "Step 1 of 2" }), h("h2", { text: "Choose a programme" }),
    h("p", { class: "lede ac-lede", text: paying(state.st)
      ? `Six programmes, each with six modules. Each begins with enrolment: ${standardFee()}, with subsidized and sponsored places. One-time programme enrolment with lifetime access. No recurring payment required. The age ranges guide the design: anyone may choose any programme.`
      : "Six programmes, each with six modules. The age ranges guide the design: anyone may choose any programme." }));
  const form = h("form", { class: "ac-pick-form", novalidate: true });
  const grid = h("div", { class: "ac-pick" });
  for (const [id, p] of Object.entries(INDEX)) {
    const input = h("input", { type: "radio", name: "programme", value: id, class: "ac-pick-input" });
    input.checked = state.programme === id;
    grid.append(h("label", { class: `ac-pick-card ac-theme-${id}` }, input, art(p.art, "ac-art ac-pick-art"),
      h("span", { class: "ac-pick-body" },
        h("span", { class: "ac-pick-aud", text: p.audience }), said(", "),
        h("strong", { class: "ac-pick-t", text: p.title }), said(". "),
        h("span", { class: "ac-pick-s", text: p.summary }), said(" "),
        h("span", { class: "ac-pick-f", text: `${p.duration} \u00B7 ${p.credential}` }))));
  }
  const err = h("p", { class: "error-msg", hidden: true });
  const go = button(state.programme && INDEX[state.programme] ? `Continue with ${INDEX[state.programme].title}` : "Continue", { type: "submit", arrow: true });
  form.addEventListener("change", (ev) => {
    if (ev.target && ev.target.name === "programme" && INDEX[ev.target.value]) {
      go.querySelector("span").textContent = `Continue with ${INDEX[ev.target.value].title}`;
      err.hidden = true;
    }
  });
  const bar = h("div", { class: "ac-row ac-pick-go" }, go);
  // A focused card is never hidden behind the Continue bar or the site header (WCAG 2.4.11): on a phone, where the
  // bar sticks to the bottom, scroll the whole card clear of both.
  const clearOfBars = (card) => {
    if (getComputedStyle(bar).position !== "sticky") return;
    const header = document.querySelector("[data-header]");
    const top = (header ? header.getBoundingClientRect().bottom : 0) + 8;
    const bottom = bar.getBoundingClientRect().top - 8;
    const r = card.getBoundingClientRect();
    const by = r.height > bottom - top || r.top < top ? r.top - top : r.bottom > bottom ? r.bottom - bottom : 0;
    if (by) window.scrollBy({ top: by, behavior: "instant" });
  };
  grid.addEventListener("focusin", (ev) => {
    const card = ev.target.closest(".ac-pick-card");
    if (!card) return;
    // After the browser's own (smooth) scroll to the small radio button, which would otherwise undo this one; only
    // for the card that still has focus when it ends.
    let done = false;
    const run = () => {
      if (done) return;
      done = true;
      window.removeEventListener("scrollend", run);
      if (card.contains(document.activeElement)) clearOfBars(card);
    };
    window.addEventListener("scrollend", run);
    window.setTimeout(run, 450);
  });
  form.append(h("fieldset", null, h("legend", { class: "vh", text: "Programmes" }), grid), err, bar);
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const chosen = form.querySelector("input[name=programme]:checked");
    if (!chosen) {
      err.hidden = false;
      err.textContent = "Choose a programme to continue.";
      grid.querySelector("input").focus();
      return;
    }
    state.programme = chosen.value;
    window.history.pushState(null, "", `${window.location.pathname}?programme=${encodeURIComponent(chosen.value)}`);
    show(root, howView(root, state));
  });
  v.append(form);
  return v;
}

function option(title, text) {
  return h("section", { class: "ac-option" }, h("h3", { text: title }), text ? h("p", { text }) : null);
}

function howView(root, state) {
  const id = state.programme;
  const p = INDEX[id];
  const me = state.me || {};
  const v = h("div", { class: `ac-view ac-start ac-theme-${id}` });
  const change = h("button", { type: "button", class: "ac-linkbtn", text: "Choose a different programme" });
  change.addEventListener("click", () => {
    window.history.pushState(null, "", window.location.pathname);
    state.programme = null;
    show(root, chooseView(root, state));
  });
  v.append(h("p", { class: "ac-stepno", text: "Step 2 of 2" }), h("h2", { text: `How would you like to start ${p.title}?` }),
    h("p", { class: "ac-meta" }, h("span", { text: p.audience }), h("span", { text: p.duration }), h("span", { text: p.credential }),
      h("a", { href: `/academy/programmes/${id}/`, text: "About the programme" }), change));
  const opts = h("div", { class: "ac-options" });
  if (!state.st.open) {
    v.append(closedNotice());
    if (!PAY_TO_BEGIN) opts.append(exploreOption(id, true));
    v.append(opts);
    return v;
  }
  if (me.signed_in === "account") {
    opts.append(addOption(state));
  } else if (me.signed_in === "seat") {
    v.append(notice("info", "You\u2019re signed in with a code from your institution.", "Your facilitator chose your programme.",
      h("p", null, linkButton("Go to your learning", LEARN, { small: true }))));
  } else if (me.signed_in === "staff") {
    v.append(notice("info", "You\u2019re signed in as institution staff.", "",
      h("p", null, linkButton("Open the institutions portal", "/academy/institutions/portal/", { small: true }))));
  } else {
    // A new learner: the free check comes first, and enrolling without it is the quieter choice.
    const first = feesOn(state.st) && !state.fromCheck;
    if (first) opts.append(checkOption(id));
    opts.append(feesOn(state.st) ? enrolOption(state, { quiet: first }) : keyOption(root, state));
    opts.append(codeOption(root, state));
  }
  if (!paying(state.st)) opts.append(exploreOption(id, false, false));
  v.append(opts);
  if (p.minor) {
    v.append(h("p", { class: "ac-hint", text: "Learners under 18 never need an email address or an account of their own. A parent, guardian or educator sets up the programme, and schools can use the institutions portal." }));
  }
  return v;
}

function guideBox() {
  return checkbox({ label: "I\u2019m 18 or older, and I\u2019m the parent, guardian or educator guiding this learner.", name: "guide", required: true });
}

/** The free check, first for a new learner (Round 2 revised review, Dec 15, 2026; docs/27). */
function checkOption(id) {
  const p = INDEX[id];
  const card = option("First, the free two-minute check", `A few questions suggest where to begin in ${p.title}: the first activity that fits what the learner already knows. It isn\u2019t graded, it costs nothing, and nothing you choose in it is saved or sent.`);
  card.classList.add("ac-option--first");
  card.append(h("div", { class: "ac-row" }, linkButton("Take the free check", `/academy/find/?programme=${encodeURIComponent(id)}`)));
  return card;
}

/** With fees: enrolling happens on the enrolment page, which creates the key and takes the payment or the place. */
function enrolOption(state, { quiet = false } = {}) {
  const id = state.programme;
  const p = INDEX[id];
  const card = option(`Enrol in ${p.title}`, `${standardFee()[0].toUpperCase()}${standardFee().slice(1)}, or a subsidized or sponsored place. One-time programme enrolment with lifetime access. No recurring payment required. ${p.minor
    ? "For the adult guiding a learner under 18: a private key with no name and no email address holds the enrolment, the progress and the certificate."
    : "A private key with no name and no email address holds your enrolment, progress and certificate."}`);
  // The enrolment page offers the check only to someone who didn't come through here (a direct link).
  card.append(h("div", { class: "ac-row" }, linkButton(quiet ? "Enrol without the check" : "Enrol", enrolHref(id, false, state.fromCheck ? "check" : "start"),
    quiet ? { kind: "ghost" } : {})));
  return card;
}

function keyOption(root, state) {
  const id = state.programme;
  const p = INDEX[id];
  const card = option("Create a free learner key", p.minor
    ? "For the adult guiding a learner under 18. No name and no email: a private key saves the learner\u2019s progress and certificate."
    : "No name and no email. A private key saves your progress and certificate, on any device.");
  const guide = p.minor ? guideBox() : null;
  const btn = button(p.minor ? "Create a key for the learner" : "Create my key", { arrow: true });
  const out = h("div", { class: "ac-option-out" });
  btn.addEventListener("click", async () => {
    clear(out);
    if (guide) {
      guide.error("");
      if (!guide.input.checked) {
        guide.error("Please confirm that you\u2019re the adult guiding this learner.");
        guide.input.focus();
        return;
      }
    }
    busy(btn, true);
    try {
      const { key } = await api("POST", "/accounts");
      if (p.minor) await api("POST", "/me/guide", { confirm: true });
      const { enrollment } = await api("POST", "/enrollments", { programme: id });
      show(root, keyView({ key, enrollment, seat: false }));
    } catch (err) {
      out.append(errorBox(err));
    } finally {
      busy(btn, false);
    }
  });
  add(card, [guide && guide.wrap, h("div", { class: "ac-row" }, btn), out]);
  return card;
}

function addOption(state) {
  const id = state.programme;
  const p = INDEX[id];
  const me = state.me;
  const existing = (me.enrollments || []).filter((e) => e.programme === id);
  const fees = feesOn(state.st);
  const card = option(existing.length ? `Continue ${p.title}` : fees ? `Enrol in ${p.title}` : `Add ${p.title} to your learner key`,
    existing.length ? "This programme is already on your key." : fees ? `${standardFee()[0].toUpperCase()}${standardFee().slice(1)}, or a subsidized or sponsored place, saved on your learner key.`
      : "Your key keeps each programme\u2019s progress and certificate separately.");
  for (const e of existing) {
    card.append(h("p", null, linkButton(`Continue: ${e.label}`, `${LEARN}${hashOf({ e: e.id })}`, { small: true })));
  }
  if (fees) {
    card.append(h("div", { class: "ac-row" }, linkButton(existing.length ? "Enrol another learner" : "Enrol", enrolHref(id, existing.length > 0),
      { kind: existing.length ? "ghost" : "primary" })));
    return card;
  }
  const guide = p.minor && !me.guide_confirmed ? guideBox() : null;
  const btn = button(existing.length ? "Add another learner" : "Add it to my key", { kind: existing.length ? "ghost" : "primary", arrow: true });
  const out = h("div", { class: "ac-option-out" });
  btn.addEventListener("click", async () => {
    clear(out);
    if (guide) {
      guide.error("");
      if (!guide.input.checked) {
        guide.error("Please confirm that you\u2019re the adult guiding this learner.");
        guide.input.focus();
        return;
      }
    }
    busy(btn, true);
    try {
      if (guide) await api("POST", "/me/guide", { confirm: true });
      const { enrollment } = await api("POST", "/enrollments", { programme: id });
      window.location.assign(`${LEARN}${hashOf({ e: enrollment.id })}`);
    } catch (err) {
      out.append(errorBox(err));
      busy(btn, false);
    }
  });
  add(card, [guide && guide.wrap, h("div", { class: "ac-row" }, btn), out]);
  return card;
}

function codeField() {
  const f = field({ label: "Key or code", name: "code", autocomplete: "off", spellcheck: "false", maxlength: 64,
    hint: "A learner key starts with NSK. A code from your school, library or workplace works here too." });
  f.input.setAttribute("autocapitalize", "characters");
  f.input.classList.add("ac-mono");
  return f;
}

/** Signs in with a key or code. Returns the session answer, or null after showing what went wrong. */
async function signIn(f, out) {
  clear(out);
  f.error("");
  const code = f.input.value.trim();
  if (!code) {
    f.error("Enter your key or code.");
    f.input.focus();
    return null;
  }
  try {
    return await api("POST", "/session", { code });
  } catch (err) {
    if (err.code === "bad-code" || err.code === "slow-down" || err.code === "group-full") f.error(err.message);
    else out.append(errorBox(err));
    f.input.focus();
    return null;
  }
}

function codeOption(root, state) {
  const card = option("I have a key or a code", "Your learner key, or a code from your school, library or workplace.");
  const f = codeField();
  const btn = button("Continue", { kind: "ghost", type: "submit", arrow: true });
  const out = h("div", { class: "ac-option-out" });
  const form = h("form", { class: "ac-option-form", novalidate: true }, f.wrap, h("div", { class: "ac-row" }, btn), out);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    busy(btn, true);
    const r = await signIn(f, out);
    busy(btn, false);
    if (!r) return;
    if (r.signed_in === "staff") window.location.assign("/academy/institutions/portal/");
    else if (r.seat_code) show(root, keyView({ key: r.seat_code, seat: true, minor: r.minor }));
    else if (r.signed_in === "seat") window.location.assign(LEARN);
    else {
      try {
        state.me = await api("GET", "/me");
      } catch {
        state.me = { signed_in: "account", enrollments: [] };
      }
      const next = howView(root, state);
      next.prepend(notice("ok", "You\u2019re signed in.", ""));
      show(root, next);
      announce("You\u2019re signed in.");
    }
  });
  card.append(form);
  return card;
}

function exploreOption(id, primary, fees = false) {
  const card = option("Explore without saving", `Try every lesson and activity now, with no key and no sign-in. Progress stays on this device, and certificates need ${fees ? "an enrolment" : "a learner key"}.`);
  card.append(h("p", null, linkButton("Explore", `${LEARN}${hashOf({ p: id })}`, { kind: primary ? "primary" : "ghost", small: true })));
  return card;
}

function keyFileText(key, seat) {
  return [`AUTONUITY Academy ${seat ? "personal code" : "learner key"}`, "", key, "",
    `Come back at ${window.location.origin}${LEARN}`, "",
    "Keep it private: anyone with it can see this learner's progress and results.", ""].join("\r\n");
}

function keyView({ key, enrollment = null, seat = false, minor = false }) {
  const v = h("div", { class: "ac-view ac-keyview" });
  v.append(h("h2", { text: seat ? "Save your personal code" : "Save your learner key" }),
    h("p", { class: "lede ac-lede", text: seat
      ? "This code is how you come back to your progress. If you lose it, your facilitator can give you a new one."
      : "This key is the only way back to the progress and certificate. We can\u2019t recover it, because we don\u2019t know who you are: that\u2019s how your privacy is kept." }));
  v.append(secretBox({ value: key, label: seat ? "Your personal code" : "Your learner key",
    file: seat ? "autonuity-academy-code.txt" : "autonuity-academy-key.txt", fileText: keyFileText(key, seat),
    printTitle: `AUTONUITY Academy ${seat ? "personal code" : "learner key"}`,
    printNote: "Keep it private: anyone with it can see this learner\u2019s progress and results." }));
  const ok = checkbox({ label: seat ? "I\u2019ve saved my code." : "I\u2019ve saved the key somewhere safe, such as a password manager or a printed page.", name: "saved", required: true });
  const cont = button("Continue", { arrow: true });
  cont.addEventListener("click", () => {
    ok.error("");
    if (!ok.input.checked) {
      ok.error("Please save it first, then tick this box.");
      ok.input.focus();
      return;
    }
    window.location.assign(enrollment ? `${LEARN}${hashOf({ e: enrollment.id })}` : LEARN);
  });
  v.append(ok.wrap, h("div", { class: "ac-row" }, cont),
    // In a children's programme at an institution the facilitator prints the certificate: there is no request to see.
    h("p", { class: "ac-hint", text: seat && minor ? "Keep it private. Anyone with it can see this learner\u2019s progress and results."
      : "Keep it private. Anyone with it can see this learner\u2019s progress and results, and the name and email address on a certificate request." }));
  return v;
}

// ================================================================================================ learn
async function learnApp(root) {
  const run = () => route(root).catch((err) => fail(root, err));
  window.addEventListener("hashchange", run);
  window.addEventListener("ac:route", run);
  await run();
}

let routeToken = 0;
async function route(root) {
  const token = ++routeToken;
  const stale = () => token !== routeToken;
  stopSpeaking();
  const p = hashParams();
  let view = null;
  if (p.p !== undefined) {
    const [ctx, st] = await Promise.all([exploreContext(p.p), service().catch(() => ({ open: false }))]);
    if (stale()) return;
    ctx.status = st;
    theme(root, ctx.tier);
    view = p.u ? unitView(root, ctx, p.u) : programmeView(root, ctx);
  } else if (p.e) {
    const st = await service();
    if (stale()) return;
    if (!st.open) {
      theme(root, null);
      view = signInView(root, st);
    } else {
      let ctx;
      try {
        ctx = await enrolledContext(p.e);
      } catch (err) {
        if (!(err instanceof ApiError) || (err.status !== 401 && err.status !== 404)) throw err;
        if (stale()) return;
        theme(root, null);
        show(root, signInView(root, st, err.status === 401 ? "Sign in with your key or code to continue."
          : "That programme isn\u2019t on the key you\u2019re signed in with."));
        return;
      }
      if (stale()) return;
      ctx.status = st;
      theme(root, ctx.tier);
      if (p.u) view = unitView(root, ctx, p.u);
      else if (p.a) view = await assessmentView(root, ctx, p.a, p.r || null);
      else if ("confirm" in p) view = confirmView(root, ctx);
      else if ("claim" in p) view = claimView(root, ctx);
      else if (p.cert) view = await certificateView(root, ctx, p.cert);
      else view = programmeView(root, ctx);
    }
  } else {
    const st = await service();
    if (stale()) return;
    theme(root, null);
    if (!st.open) view = signInView(root, st);
    else {
      const me = await api("GET", "/me");
      if (stale()) return;
      if (me.signed_in === "staff") {
        window.location.assign("/academy/institutions/portal/");
        return;
      }
      if (!me.signed_in) view = signInView(root, st);
      else view = "data" in p ? dataView(root, me) : dashboardView(root, me);
    }
  }
  if (stale()) return;
  show(root, view);
}

// ------------------------------------------------------------------------------------------------ sign in
function signInView(root, st, message = null) {
  const v = h("div", { class: "ac-view ac-signin" });
  const want = new URLSearchParams(window.location.search).get("with");
  const title = !st.open ? "Explore AUTONUITY Academy" : want === "code" ? "Use a school code" : want === "key" ? "Resume with my key" : "Continue learning";
  v.append(flashBox() || "", head({ eyebrow: "AUTONUITY Academy", title }));
  if (message) v.append(notice("info", message, ""));
  if (st.open) {
    const f = codeField();
    f.wrap.querySelector("label").firstChild.nodeValue = want === "code" ? "Your school code" : want === "key" ? "Your learner key" : "Your learner key or code";
    if (want === "code") f.wrap.querySelector(".hint").textContent = "The code your school, library or workplace gave you. No account, name or email address is needed.";
    if (want === "key") f.wrap.querySelector(".hint").textContent = "It starts with NSK. A code from your school, library or workplace works here too.";
    const btn = button("Continue", { type: "submit", arrow: true });
    const out = h("div");
    const form = h("form", { class: "form-card ac-signin-form", novalidate: true }, f.wrap, h("div", { class: "ac-row" }, btn), out);
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      busy(btn, true);
      const r = await signIn(f, out);
      busy(btn, false);
      if (!r) return;
      if (r.signed_in === "staff") window.location.assign("/academy/institutions/portal/");
      else if (r.seat_code) show(root, keyView({ key: r.seat_code, seat: true, minor: r.minor }));
      else {
        flash("You\u2019re signed in.");
        window.dispatchEvent(new Event("ac:route"));
      }
    });
    v.append(form, paying(st) ? h("p", { class: "ac-hint" }, "New here? ", h("a", { href: ENROL, text: "Enrol in a programme" }), ".")
      : h("p", { class: "ac-hint" }, "New here? ", h("a", { href: "/academy/start/", text: "Start a programme" }), ": it\u2019s free."));
  } else {
    v.append(closedNotice());
  }
  if (PAY_TO_BEGIN) {
    v.append(h("h3", { class: "ac-sub", text: "The programmes" }),
      h("p", { class: "muted", text: "Each programme\u2019s page shows what it covers, what it costs and how to enrol." }), exploreList());
    return v;
  }
  v.append(h("h3", { class: "ac-sub", text: "Explore without saving" }),
    h("p", { class: "muted", text: "No key and no sign-in. Your progress stays on this device." }), exploreList());
  return v;
}

// ------------------------------------------------------------------------------------------------ dashboard
function modulesDetail(e) {
  for (const r of e.eligibility.routes) {
    const m = r.requirements.find((q) => q.id === "modules");
    const nums = m && /(\d+) of (\d+)/.exec(m.detail || "");
    if (nums) return { done: Number(nums[1]), total: Number(nums[2]) };
  }
  return null;
}

function enrollmentCard(e) {
  const p = INDEX[e.programme] || { title: e.title, audience: "", art: [] };
  const valid = e.credentials.filter((c) => c.status === "valid");
  const m = modulesDetail(e);
  const state = valid.length ? `${CREDENTIAL[valid[0].credential_type]} issued on ${issuedDate(valid[0])}`
    : e.eligibility.eligible.length ? "Ready for the certificate" : "In progress";
  return h("li", { class: `ac-enroll ac-theme-${e.programme}` },
    art(p.art, "ac-art ac-enroll-art"),
    h("div", { class: "ac-enroll-body" },
      h("p", { class: "ac-enroll-aud", text: p.audience }),
      h("h3", null, h("a", { href: hashOf({ e: e.id }), text: e.title })),
      h("p", { class: "ac-enroll-l", text: `${e.label}${e.mode === "institution" ? " \u00B7 with your institution" : ""}` }),
      m ? meter(m.done, m.total, `${e.title}: lessons and practice`) : null,
      h("p", { class: `ac-enroll-s${valid.length || e.eligibility.eligible.length ? " is-ready" : ""}` },
        valid.length || e.eligibility.eligible.length ? icon("star") : null, h("span", { text: state }))),
    h("p", { class: "ac-enroll-go" }, linkButton(valid.length ? "Open" : "Continue", hashOf({ e: e.id }), { small: true })));
}

function dashboardView(root, me) {
  const v = h("div", { class: "ac-view ac-dash" });
  v.append(flashBox() || "", head({ eyebrow: "AUTONUITY Academy", title: "Your learning",
    lede: me.signed_in === "seat" ? "You\u2019re signed in with a code from your school, library or workplace."
      : "Everything here is saved with your learner key. Only someone with the key can see it." }), toolsBar(root));
  if (!me.enrollments.length) {
    v.append(notice("info", "No programmes yet.", "Choose a programme to begin.", h("p", null, linkButton("Choose a programme", "/academy/start/", { small: true }))));
  } else {
    v.append(h("ul", { class: "ac-enrolls" }, ...me.enrollments.map(enrollmentCard)));
  }
  const out = h("div");
  const signOut = button("Sign out", { kind: "ghost", small: true });
  signOut.addEventListener("click", () => doSignOut(signOut, out));
  v.append(h("div", { class: "ac-row ac-dash-foot" },
    me.signed_in === "account" ? linkButton("Add a programme", "/academy/start/", { kind: "ghost", small: true }) : null,
    linkButton("Your data", hashOf({ data: "" }), { kind: "ghost", small: true, arrow: false }), signOut), out);
  return v;
}

async function doSignOut(btn, out) {
  busy(btn, true);
  try {
    await api("DELETE", "/session");
    flash("You\u2019re signed out on this device.");
    go({}, { replace: true });
  } catch (err) {
    out.append(errorBox(err));
    busy(btn, false);
  }
}

// ------------------------------------------------------------------------------------------------ your data
function dataView(root, me) {
  const v = h("div", { class: "ac-view ac-data" });
  v.append(head({ back: homeLink(), eyebrow: "AUTONUITY Academy", title: "Your data",
    lede: "What AUTONUITY Academy keeps for this key or code, and how to take it with you or delete it." }));
  v.append(h("ul", { class: "ac-list" },
    h("li", { text: "Your progress, assessment results and any confirmations, for each programme." }),
    h("li", { text: "If you asked for a certificate: the name on it, the age group and the email address it was sent to." }),
    h("li", { text: "We never sell personal information, and we never use it to train AI models." })),
  h("p", null, h("a", { href: "/academy/privacy/", text: "How AUTONUITY Academy handles information" })));
  const out = h("div");
  const exp = button("Download my data", { kind: "ghost" });
  exp.addEventListener("click", async () => {
    clear(out);
    busy(exp, true);
    try {
      await adultStep(out, () => api("GET", "/me/export"), async (data) => {
        downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), "autonuity-academy-data.json");
        clear(out);
        announce("Your data is downloaded.");
      }, { button: exp });
    } catch (err) {
      out.append(errorBox(err));
    } finally {
      busy(exp, false);
    }
  });
  const signOut = button("Sign out on this device", { kind: "ghost" });
  signOut.addEventListener("click", () => doSignOut(signOut, out));
  v.append(h("div", { class: "ac-row" }, exp, signOut), out);
  if (me.signed_in === "seat") {
    v.append(notice("info", "Your institution manages this record.", "To delete it, ask your facilitator. They can remove it at any time."));
    return v;
  }
  const del = h("section", { class: "ac-danger", "aria-labelledby": "ac-del-h" }, h("h3", { id: "ac-del-h", text: "Delete everything" }),
    h("p", { text: "This deletes the key, every programme\u2019s progress and results, and any names and email addresses we hold for it. Certificates already issued stay checkable by their ID, without a name. This can\u2019t be undone." }));
  const sure = checkbox({ label: "I understand. Delete this key and everything saved with it.", name: "sure", required: true });
  const go2 = button("Delete permanently", { kind: "ghost" });
  go2.classList.add("ac-btn-danger");
  const delOut = h("div");
  go2.addEventListener("click", async () => {
    clear(delOut);
    sure.error("");
    if (!sure.input.checked) {
      sure.error("Tick the box to confirm.");
      sure.input.focus();
      return;
    }
    busy(go2, true);
    try {
      // Deletion is deliberate: after the key is typed, nothing is deleted until the adult presses this button again.
      const went = await adultStep(delOut, () => api("DELETE", "/me"), async () => {
        flash("Deleted. Nothing is saved for that key any more.");
        go({}, { replace: true });
      }, { deliberate: true, again: go2, button: go2 });
      if (!went) busy(go2, false);
    } catch (err) {
      delOut.append(errorBox(err));
      busy(go2, false);
    }
  });
  add(del, [sure.wrap, h("div", { class: "ac-row" }, go2), delOut]);
  v.append(del);
  return v;
}

// ------------------------------------------------------------------------------------------------ the programme
function unitRow(ctx, u) {
  const state = unitState(ctx, u.unit.id);
  const kindLabel = u.kind === "practice" ? "Practice" : u.kind === "final" ? "Final task" : "Lesson";
  if (ctx.locked) {
    // Pay to begin: the outline lists every part, and none opens without a place.
    return h("li", { class: `ac-unit is-locked${state === "done" ? " is-done" : ""}` },
      h("span", { class: "ac-unit-row" },
        h("span", { class: "ac-unit-s", "aria-hidden": "true" }, state === "done" ? icon("check") : icon("lock")),
        h("span", { class: "ac-unit-t" }, h("span", { class: "ac-unit-k", text: kindLabel }), said(": "), h("span", { class: "ac-unit-n", text: u.unit.title })),
        said(", "), h("span", { class: "ac-unit-m", text: `${u.unit.minutes} min` }),
        h("span", { class: "vh", text: state === "done" ? " (done)" : " (opens with enrolment)" })));
  }
  return h("li", { class: `ac-unit${state === "done" ? " is-done" : state === "started" ? " is-started" : ""}` },
    h("a", { href: hashOf({ ...ctx.base, u: u.unit.id }) },
      h("span", { class: "ac-unit-s", "aria-hidden": "true" }, state === "done" ? icon("check") : null),
      h("span", { class: "ac-unit-t" }, h("span", { class: "ac-unit-k", text: kindLabel }), said(": "), h("span", { class: "ac-unit-n", text: u.unit.title })),
      said(", "), h("span", { class: "ac-unit-m", text: `${u.unit.minutes} min` }),
      h("span", { class: "vh", text: state === "done" ? " (done)" : state === "started" ? " (started)" : "" })));
}

function nextCard(ctx) {
  if (ctx.locked) return null;
  const nx = nextUnit(ctx);
  const c = counts(ctx);
  if (nx) {
    const started = unitState(ctx, nx.unit.id) === "started" || c.done > 0;
    return h("section", { class: "ac-next" },
      h("p", { class: "ac-next-k", text: started ? "Up next" : "Start here" }),
      h("h3", { text: nx.unit.title }),
      h("p", { class: "muted", text: `${nx.module ? `Module ${nx.module.number}: ${nx.module.title}` : "Final task"} \u00B7 ${nx.unit.minutes} min` }),
      h("p", null, linkButton(unitState(ctx, nx.unit.id) === "started" ? "Continue" : "Start", hashOf({ ...ctx.base, u: nx.unit.id }))));
  }
  if (ctx.pkg.final && ctx.pkg.final.graded && ctx.mode === "enrolled" && !bestOf(ctx, "final")?.passed) {
    return h("section", { class: "ac-next" }, h("p", { class: "ac-next-k", text: "Up next" }), h("h3", { text: "The final assessment" }),
      h("p", { class: "muted", text: "Every lesson and practice task is done. You\u2019re ready." }),
      h("p", null, linkButton("Go to the final assessment", hashOf({ ...ctx.base, a: "final" }))));
  }
  return null;
}

/**
 * Where to begin, before anything is done (Round 2 revised review, Dec 15, 2026; docs/27). The free check suggests one
 * of these by name; it keeps nothing, so the learner chooses it again here. A funded or school place gets the same list:
 * it changes nothing about the place. Every start opens only once the server has confirmed the place.
 */
function beginCard(ctx) {
  const starts = (INDEX[ctx.tier] || {}).starts || {};
  const kinds = ["intro", "verification", "privacy", "permissions", "oversight", "challenge"].filter((k) => starts[k]);
  if (kinds.length < 2) return null;
  return h("section", { class: "ac-begin", "aria-labelledby": "ac-begin-h" },
    h("h3", { id: "ac-begin-h", class: "ac-sub", text: "Where to begin" }),
    h("p", { class: "ac-hint", text: "Took the free check? Start where it suggested. Whatever you start with, every other lesson and activity is still required for the certificate, and all of them are part of the same programme fee." }),
    h("ul", { class: "ac-list ac-begin-list" }, ...kinds.map((k) => {
      const s = starts[k];
      return h("li", null, h("a", { href: hashOf({ ...ctx.base, u: s.unit }), text: `Start with ${s.name}` }),
        `: \u201C${s.title}\u201D (Module ${s.module}, ${s.minutes} min)${s.practise ? `, to practise ${s.practise}` : ""}.`);
    })),
    h("p", { class: "ac-hint" }, "Not sure? ", h("a", { href: `/academy/find/?programme=${encodeURIComponent(ctx.tier)}`, text: "Take the free two-minute check" }),
      ". Nothing in it is saved or sent."));
}

function programmeView(root, ctx) {
  const { pkg } = ctx;
  const p = pkg.programme;
  const enrolled = ctx.mode === "enrolled";
  const e = ctx.enrollment;
  const v = h("div", { class: "ac-view ac-prog" });
  v.append(flashBox() || "", head({ back: enrolled ? homeLink() : { href: "/academy/", label: "AUTONUITY Academy" },
    eyebrow: `${p.audience} \u00B7 version ${p.version}`, title: p.title, lede: p.summary }));
  if (enrolled) {
    v.append(h("p", { class: "ac-meta" }, h("span", { text: e.label }),
      h("span", { text: e.mode === "guided" ? "Guided by an adult" : e.mode === "institution" ? "With your institution" : "Self-paced" }),
      PAY_TO_BEGIN ? h("a", { href: `/academy/programmes/${ctx.tier}/`, text: "About the programme" })
        : h("a", { href: `/academy/programmes/${ctx.tier}/read/`, text: "Read the whole programme" })));
    if ((e.access && !e.access.active) || ctx.locked) {
      const why = { refunded: "Its fee was refunded.", "charged-back": "Its payment was reversed.", revoked: "Your institution removed this place.",
        released: "Your institution removed this place." }[e.access && e.access.ended_reason] || "";
      const kept = ctx.locked || PAY_TO_BEGIN ? "Your records are kept, but its lessons are closed and new work can\u2019t be saved."
        : "Your records are kept and every lesson can still be read, but new work can\u2019t be saved.";
      v.append(notice("info", "This enrolment has ended.", `${why} ${kept}`.trim(),
        e.mode === "institution" ? null : h("p", null, linkButton("Enrol again", enrolHref(ctx.tier), { small: true }))));
    }
  } else if (ctx.locked) {
    v.append(enrolNotice(ctx, `Enrol to begin ${p.title}.`));
  } else if (feesOn(ctx.status)) {
    v.append(notice("info", "Exploring without saving.", "Your progress stays on this device only. To save it on any device and earn the certificate, enrol: a one-time fee, or a subsidized or sponsored place.",
      h("p", null, linkButton("Enrol", enrolHref(ctx.tier), { small: true }))));
  } else {
    v.append(notice("info", "Exploring without saving.", ctx.status && ctx.status.open
      ? "Your progress stays on this device only. To save it on any device and earn the certificate, get a free learner key."
      : "Your progress stays on this device only. Learner keys and certificates open at launch.",
    ctx.status && ctx.status.open ? h("p", null, linkButton("Get a free learner key", `/academy/start/?programme=${ctx.tier}`, { small: true })) : null));
  }
  if (!(ctx.locked && !enrolled)) {
    v.append(toolsBar(root));
    const c0 = counts(ctx);
    v.append(meter(c0.done, c0.total, "Lessons and practice tasks"));
  }
  const c = counts(ctx);
  const nx = nextCard(ctx);
  if (nx) v.append(nx);
  const first = nextUnit(ctx);
  if (!ctx.locked && c.done === 0 && !(first && unitState(ctx, first.unit.id) === "started")) {
    const begin = beginCard(ctx);
    if (begin) v.append(begin);
  }
  if (enrolled && !ctx.locked && pkg.assessment && pkg.assessment.baseline && !submitted(ctx, "baseline").length && c.done === 0) {
    v.append(notice("info", "Optional: take the starting check first.", `${pkg.assessment.baseline} questions to see where you\u2019re starting from. It isn\u2019t graded and doesn\u2019t affect the certificate.`,
      h("p", null, linkButton("Take the starting check", hashOf({ ...ctx.base, a: "baseline" }), { kind: "ghost", small: true }))));
  }
  const mods = h("ol", { class: "ac-modlist" });
  for (const m of pkg.modules) {
    const units = [...m.lessons.map((l) => ({ unit: l, module: m, kind: "lesson" })), ...(m.practice ? [{ unit: m.practice, module: m, kind: "practice" }] : [])];
    const done = units.filter((u) => unitState(ctx, u.unit.id) === "done").length;
    mods.append(h("li", { class: `ac-modcard${done === units.length ? " is-done" : ""}` },
      h("div", { class: "ac-modcard-h" },
        h("p", { class: "ac-mod-n", text: `Module ${m.number}` }),
        h("h3", { text: m.title }),
        h("p", { class: "ac-modcard-o", text: m.objective })),
      h("p", { class: "ac-modcard-c", text: `${done} of ${units.length} done` }),
      h("ul", { class: "ac-units" }, ...units.map((u) => unitRow(ctx, u)))));
  }
  v.append(h("h3", { class: "ac-sub", text: "Modules" }), mods);
  v.append(finalSection(ctx));
  if (enrolled) v.append(certificateSection(ctx));
  return v;
}

function finalSection(ctx) {
  const { pkg } = ctx;
  const sec = h("section", { class: "ac-finals", "aria-labelledby": "ac-final-h" }, h("h3", { id: "ac-final-h", class: "ac-sub", text: "Final" }));
  const f = pkg.final;
  if (f && !f.graded) {
    sec.append(h("ul", { class: "ac-units ac-units--final" }, unitRow(ctx, { unit: f, module: null, kind: "final" })),
      h("p", { class: "ac-hint", text: f.summary || "" }));
    return sec;
  }
  if (!pkg.assessment) return sec;
  const th = pkg.thresholds;
  const left = counts(ctx).total - counts(ctx).done;
  const grid = h("div", { class: "ac-assess-grid" });
  const n = pkg.assessment.final ? Math.max(...Object.values(pkg.assessment.final)) : 0;
  grid.append(assessCard(ctx, "final", "The final assessment",
    `${n} questions. To pass: ${th.pass_percent}% and every critical safety question right. No time limit, and retakes are free.`, left));
  if (pkg.task) {
    grid.append(assessCard(ctx, "task", "The final task",
      `${pkg.task.summary} ${f && f.stages ? `${f.stages} stages, about ${pkg.task.minutes} minutes.` : ""} To pass: ${th.task_pass_percent}% and every critical decision safe.`, left,
      pkg.task.title));
  }
  sec.append(grid);
  return sec;
}

function assessCard(ctx, kind, title, text, left, sub = "") {
  const card = h("article", { class: "ac-assess" }, h("h4", { text: title }), sub ? h("p", { class: "ac-assess-sub", text: sub }) : null, h("p", { text }));
  if (ctx.mode !== "enrolled") {
    const fees = paying(ctx.status);
    card.append(h("p", { class: "ac-lock" }, icon("lock"), h("span", { text: fees ? "Needs an enrolment." : ctx.status && ctx.status.open ? "Needs a free learner key." : "Opens at launch, with learner keys." })));
    if (fees) card.append(h("p", null, linkButton("Enrol", enrolHref(ctx.tier), { kind: "ghost", small: true })));
    else if (ctx.status && ctx.status.open) card.append(h("p", null, linkButton("Get a free learner key", `/academy/start/?programme=${ctx.tier}`, { kind: "ghost", small: true })));
    return card;
  }
  const best = bestOf(ctx, kind);
  const last = submitted(ctx, kind).slice(-1)[0] || null;
  if (best) {
    card.append(h("p", { class: `ac-best${best.passed ? " is-pass" : ""}` }, icon(best.passed ? "check" : "info"),
      h("span", { text: best.passed ? `Passed with ${percent(best.percent)}` : `Best result so far: ${percent(best.percent)}${best.critical_ok ? "" : ", with a critical item missed"}` })));
  }
  const row = h("div", { class: "ac-row" });
  if (ctx.locked) {
    card.append(h("p", { class: "ac-lock" }, icon("lock"), h("span", { text: "Closed: this enrolment has ended." })));
  } else if (left > 0) {
    card.append(h("p", { class: "ac-lock" }, icon("lock"), h("span", { text: `Finish every lesson and practice task first (${left} to go).` })));
  } else {
    row.append(linkButton(best ? (best.passed ? "Take it again" : "Try again, free") : "Start", hashOf({ ...ctx.base, a: kind }), { small: true, kind: best && best.passed ? "ghost" : "primary" }));
  }
  if (last) row.append(linkButton("See your last results", hashOf({ ...ctx.base, a: kind, r: last.id }), { small: true, kind: "ghost", arrow: false }));
  if (row.childNodes.length) card.append(row);
  return card;
}

function certificateSection(ctx) {
  const e = ctx.enrollment;
  const p = ctx.pkg.programme;
  const sec = h("section", { class: "ac-certsec", "aria-labelledby": "ac-cert-h" }, h("h3", { id: "ac-cert-h", class: "ac-sub", text: feesOn(ctx.status) ? "Your certificate" : "Your free certificate" }));
  const valid = e.credentials.filter((c) => c.status === "valid");
  const seatMinor = e.mode === "institution" && e.minor; // the group's recorded ages, or the programme's own rule
  for (const c of valid) {
    sec.append(h("div", { class: "ac-issued" }, icon("star"),
      h("div", null, h("p", null, h("strong", { text: CREDENTIAL[c.credential_type] })), h("p", { class: "muted", text: `Issued on ${issuedDate(c)} \u00B7 ${c.id}` })),
      seatMinor ? h("p", { class: "ac-hint", text: "Your facilitator prints it for you." }) : linkButton("View and download", hashOf({ ...ctx.base, cert: c.id }), { small: true })));
  }
  const routes = e.eligibility.routes.filter((r) => !valid.some((c) => c.credential_type === r.type));
  for (const r of routes) {
    const card = h("article", { class: `ac-route${r.eligible ? " is-eligible" : ""}` }, h("h4", { text: CREDENTIAL[r.type] }));
    if (e.eligibility.routes.length > 1) {
      card.append(h("p", { class: "muted", text: r.type === "achievement" ? "Independently assessed by the final assessment and task."
        : "The supported route: it records completion with support, not independently assessed skill." }));
    }
    card.append(h("ul", { class: "ac-req" }, ...r.requirements.map((q) => h("li", { class: q.met ? "is-met" : "" },
      icon(q.met ? "check" : "cross"), h("span", null, h("span", { text: q.label }), h("span", { class: "muted", text: ` \u00B7 ${q.detail}` }))))));
    const attest = r.requirements.find((q) => q.id === "attestation");
    const othersMet = r.requirements.filter((q) => q.id !== "attestation").every((q) => q.met);
    const row = h("div", { class: "ac-row" });
    if (r.eligible) {
      if (seatMinor) row.append(h("p", { class: "ac-hint", text: "Your facilitator prints your certificate. No email address is needed." }));
      else row.append(linkButton("Claim your certificate", hashOf({ ...ctx.base, claim: "" })));
    } else if (attest && !attest.met) {
      if (e.mode === "institution") row.append(h("p", { class: "ac-hint", text: "Your facilitator confirms this step." }));
      else if (othersMet) row.append(linkButton(p.verification && p.verification.kind === "support" ? "Confirm the supported route"
        : p.minor && !e.minor ? "Confirm, as the adult who watched" : "Confirm, as the guiding adult", hashOf({ ...ctx.base, confirm: "" }), { kind: "ghost" }));
      else row.append(h("p", { class: "ac-hint", text: "The confirmation opens once the other steps are done." }));
    }
    if (row.childNodes.length) card.append(row);
    sec.append(card);
  }
  sec.append(h("p", { class: "ac-hint", text: "Your certificate reflects the programme you enrolled in, never just your age. Anyone can check it with its credential ID or QR code, and nobody\u2019s results are ever public." }));
  return sec;
}

// ------------------------------------------------------------------------------------------------ the lesson player
function unitView(root, ctx, unitId) {
  const found = findUnit(ctx.pkg, unitId);
  const back = { href: hashOf(ctx.base), label: ctx.pkg.programme.title };
  const v = h("div", { class: "ac-view ac-player" });
  if (!found || (found.kind === "final" && found.unit.graded)) {
    v.append(head({ back, title: "Not found" }), notice("info", "That lesson isn\u2019t part of this programme.", ""));
    return v;
  }
  if (ctx.locked) {
    // Pay to begin: the lesson's title, time and aims, from the outline, and the way in.
    const { unit, module, kind } = found;
    v.append(head({ back, eyebrow: module ? `Module ${module.number}: ${module.title}` : "Final task", title: unit.title }),
      h("p", { class: "ac-meta" }, h("span", { text: kind === "practice" ? "Practice" : kind === "final" ? "Final task" : "Lesson" }),
        h("span", { text: `About ${unit.minutes} minutes` })));
    if (unit.objectives && unit.objectives.length) {
      v.append(h("div", { class: "ac-objectives" }, h("p", { class: "ac-objectives-t", text: kind === "lesson" ? "In this lesson" : "In this task" }),
        h("ul", null, ...unit.objectives.map((o) => h("li", { html: o })))));
    }
    v.append(ctx.mode === "enrolled"
      ? notice("info", "This enrolment has ended.", "Its lessons are closed. Your records are kept.",
        ctx.enrollment.mode === "institution" ? null : h("p", null, linkButton("Enrol again", enrolHref(ctx.tier), { small: true })))
      : enrolNotice(ctx, "This lesson opens when you enrol."));
    return v;
  }
  const { unit, module, kind } = found;
  v.classList.add(`ac-player--${kind}`);
  v.append(head({ back, eyebrow: module ? `Module ${module.number}: ${module.title}` : "Final task", title: unit.title }));
  v.append(h("p", { class: "ac-meta" }, h("span", { text: kind === "practice" ? "Practice" : kind === "final" ? "Final task" : "Lesson" }),
    h("span", { text: `About ${unit.minutes} minutes` }), unitState(ctx, unit.id) === "done" ? h("span", { class: "ac-done-tag" }, icon("check"), h("span", { text: "Done" })) : null));
  if (unit.objectives && unit.objectives.length) {
    v.append(h("div", { class: "ac-objectives" }, h("p", { class: "ac-objectives-t", text: kind === "lesson" ? "In this lesson" : "In this task" }),
      h("ul", null, ...unit.objectives.map((o) => h("li", { html: o })))));
  }
  v.append(toolsBar(root));
  const warn = h("div");
  v.append(warn);
  if (ctx.mode === "enrolled" && !unitState(ctx, unit.id)) {
    api("POST", `/enrollments/${encodeURIComponent(ctx.enrollment.id)}/progress`, { items: [unit.id], status: "started" })
      .catch((err) => { if (err instanceof ApiError && err.status === 401) warn.append(notice("error", "You\u2019re signed out.", "Sign in again to save your progress.")); });
  }

  const steps = [];
  if (unit.intro && unit.intro.length) steps.push({ name: kind === "lesson" ? "Introduction" : "The task", parts: unit.intro });
  for (const s of unit.sections || []) steps.push({ name: s.name, parts: s.parts });
  if (!steps.length) {
    v.append(notice("info", "This part has no activities yet.", ""));
    return v;
  }
  const pid = uid("pl");
  const acts = [];
  const stepActs = [];
  const stepEls = steps.map((s, si) => {
    const el = h("section", { class: "ac-step", "aria-labelledby": `${pid}-s${si}` });
    const title = h("h3", { class: "ac-step-h", id: `${pid}-s${si}` }, h("span", { class: "ac-step-n", text: `Step ${si + 1} of ${steps.length}` }), said(": "), h("span", { text: s.name }));
    el.append(title);
    const mine = [];
    for (const part of s.parts) {
      if (part.html) {
        el.append(h("div", { class: "prose ac-part", html: part.html }));
      } else if (part.activity) {
        let act = null;
        act = renderActivity(part.activity, { mode: "learn", onDone: () => { if (act) update(); }, onChange: () => { if (act) update(); } });
        acts.push(act);
        mine.push(act);
        el.append(act.el);
      }
    }
    // Every step, activities included: what the step shows right now, never an answer before it appears.
    title.after(sayControls(() => visibleText(el)));
    stepActs.push(mine);
    return el;
  });

  const nav = h("ol", { class: "ac-stepper", "aria-label": "Steps" });
  const navBtns = steps.map((s, si) => {
    const b = h("button", { type: "button", class: "ac-stepbtn" }, h("span", { class: "ac-stepbtn-n", text: String(si + 1) }), said(". "), h("span", { class: "ac-stepbtn-t", text: s.name }));
    b.addEventListener("click", () => goStep(si));
    nav.append(h("li", null, b));
    return b;
  });
  const prev = button("Previous step", { kind: "ghost" });
  prev.prepend(icon("back"));
  const next = button("Next step", { arrow: true });
  const finishLabel = kind === "practice" ? "Finish the practice" : kind === "final" ? "Finish the final task" : "Finish the lesson";
  const finish = button(finishLabel);
  finish.prepend(icon("check"));
  const hint = h("p", { class: "ac-hint", "aria-live": "polite" });
  const todo = h("div", { class: "ac-todo" });
  const out = h("div");
  const foot = h("div", { class: "ac-player-foot" }, h("div", { class: "ac-row" }, prev, next, finish), hint, todo, out);
  let cur = 0;
  const alreadyDone = unitState(ctx, unit.id) === "done";

  function update() {
    const left = acts.filter((a) => !a.done()).length;
    finish.disabled = left > 0 && !alreadyDone;
    hint.textContent = left > 0 && !alreadyDone && cur === steps.length - 1
      ? `Finish each activity first: ${left} to go. You can move between steps at any time.` : "";
    navBtns.forEach((b, k) => b.classList.toggle("is-done", stepActs[k].length > 0 && stepActs[k].every((a) => a.done())));
    // While a story on this step is unfinished, "Next story page" is the one filled button; the step's own "Next step"
    // stays available but quiet (Round 2 revised review, Dec 15, 2026: "Next step" let a learner jump from page 1 of 5
    // straight to Try it).
    const storyHere = !alreadyDone && stepActs[cur].some((a) => a.story && !a.done());
    next.classList.toggle("btn-primary", !storyHere);
    next.classList.toggle("btn-ghost", storyHere);
    // Unfinished work, linked to where it is (review of Dec 14, 2026: a child could skip a story and only learn at
    // the end that an activity was unfinished). A story skipped on an earlier step is pointed to on every later step,
    // at the page to read next; any other unfinished step, on the last step.
    clear(todo);
    const items = [];
    if (!alreadyDone) {
      stepActs.forEach((list, k) => {
        if (k >= cur) return;
        for (const a of list) {
          if (!a.story || a.done()) continue;
          const b = h("button", { type: "button", class: "ac-linkbtn", text: `Return to story, page ${a.resumeAt()} of ${a.pages}` });
          b.addEventListener("click", () => {
            goStep(k);
            a.resume();
          });
          items.push(h("li", null, b));
        }
      });
      if (cur === steps.length - 1) {
        stepActs.forEach((list, k) => {
          if (k === cur || !list.some((a) => !a.done() && !a.story)) return;
          const b = h("button", { type: "button", class: "ac-linkbtn", text: `Go back to step ${k + 1}: ${steps[k].name}` });
          b.addEventListener("click", () => goStep(k));
          items.push(h("li", null, b));
        });
      }
    }
    if (items.length) todo.append(h("ul", { class: "ac-todo-list", "aria-label": "Steps not finished yet" }, ...items));
  }

  function goStep(si, focus = true) {
    cur = si;
    stepEls.forEach((el, k) => { el.hidden = k !== si; });
    navBtns.forEach((b, k) => { if (k === si) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current"); });
    prev.hidden = si === 0;
    next.hidden = si === steps.length - 1;
    if (si < steps.length - 1) next.querySelector("span").textContent = `Next step: ${steps[si + 1].name}`;
    finish.hidden = si !== steps.length - 1;
    stopSpeaking();
    update();
    if (focus) focusFirst(stepEls[si], ".ac-step-h");
  }

  prev.addEventListener("click", () => goStep(Math.max(0, cur - 1)));
  next.addEventListener("click", () => goStep(Math.min(steps.length - 1, cur + 1)));
  finish.addEventListener("click", async () => {
    clear(out);
    if (ctx.mode === "enrolled") {
      busy(finish, true);
      try {
        await api("POST", `/enrollments/${encodeURIComponent(ctx.enrollment.id)}/progress`, { items: [unit.id], status: "done" });
      } catch (err) {
        out.append(errorBox(err));
        busy(finish, false);
        return;
      }
    } else {
      exploreMark(ctx.tier, unit.id);
    }
    flash(`Well done: \u201C${unit.title}\u201D is finished.`);
    go(ctx.base);
  });

  if (steps.length > 1) v.append(nav);
  v.append(h("div", { class: "ac-steps" }, ...stepEls), foot);
  goStep(0, false);
  return v;
}

// ------------------------------------------------------------------------------------------------ assessments
function assessmentEyebrow(ctx, kind) {
  return kind === "task" ? `${ctx.pkg.programme.title} \u00B7 The final task` : ctx.pkg.programme.title;
}

function assessmentTitle(ctx, kind) {
  if (kind === "baseline") return "The starting check";
  if (kind === "task") return ctx.pkg.task && ctx.pkg.task.title ? ctx.pkg.task.title : "The final task";
  return "The final assessment";
}

async function assessmentView(root, ctx, kind, resultId) {
  const back = { href: hashOf(ctx.base), label: ctx.pkg.programme.title };
  const v = h("div", { class: "ac-view ac-assessment" });
  if (!["baseline", "final", "task"].includes(kind) || !ctx.pkg.assessment || (kind === "task" && !ctx.pkg.task)) {
    v.append(head({ back, title: "Not found" }), notice("info", "This programme doesn\u2019t have that assessment.", ""));
    return v;
  }
  if (resultId) {
    const { attempt } = await api("GET", `/attempts/${encodeURIComponent(resultId)}`);
    if (attempt.submitted_at) return resultsView(ctx, attempt);
  }
  const th = ctx.pkg.thresholds;
  const n = kind === "baseline" ? ctx.pkg.assessment.baseline : kind === "final" ? Math.max(...Object.values(ctx.pkg.assessment.final))
    : (ctx.pkg.final && ctx.pkg.final.stages) || 0;
  v.append(head({ back, eyebrow: assessmentEyebrow(ctx, kind), title: assessmentTitle(ctx, kind) }));
  const facts = [];
  if (kind === "baseline") {
    facts.push(`${n} questions to see where you\u2019re starting from.`, "It isn\u2019t graded, and it doesn\u2019t affect your certificate.", "You can take it once.");
  } else if (kind === "final") {
    facts.push(`${n} questions about the whole programme.`, `To pass: ${th.pass_percent}% overall, and every critical safety question right.`,
      "No time limit. Retakes are free, and each retake uses a different set of questions.");
  } else {
    facts.push(ctx.pkg.task.summary, `${n} stages, about ${ctx.pkg.task.minutes} minutes.`,
      `To pass: ${th.task_pass_percent}% overall, and every critical decision safe. Retakes are free.`);
  }
  facts.push("Your answers are kept in this browser tab until you submit, so you can take a short break. Closing the tab clears them.", "Text size and reading aloud work here too. You see your results and the reasons straight after.");
  v.append(h("ul", { class: "ac-list" }, ...facts.map((t) => h("li", { text: t }))), toolsBar(root));
  if (kind !== "baseline" && th.note) v.append(h("p", { class: "ac-hint", text: th.note }));
  const start = button(kind === "baseline" ? "Start the starting check" : "Start", { arrow: true });
  const out = h("div");
  v.append(h("div", { class: "ac-row" }, start), out);
  start.addEventListener("click", async () => {
    clear(out);
    busy(start, true);
    try {
      const { attempt } = await api("POST", `/enrollments/${encodeURIComponent(ctx.enrollment.id)}/attempts`, { kind });
      const player = attemptPlayer(root, ctx, attempt);
      show(root, player);
    } catch (err) {
      out.append(errorBox(err));
      busy(start, false);
    }
  });
  return v;
}

function isEmptyAnswer(value) {
  if (value === null || value === undefined) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === "object") return Object.keys(value).length === 0;
  return value === "";
}

function itemLabel(attempt, i) {
  return attempt.kind === "task" ? `Stage ${i + 1} of ${attempt.items.length}` : `Question ${i + 1} of ${attempt.items.length}`;
}

function attemptPlayer(root, ctx, attempt) {
  const items = attempt.items;
  const keyOf = (item, i) => item.id || `stage-${i + 1}`;
  const store = `nsa-att-${attempt.id}`;
  const saved = session(store) || { answers: {}, answered: {} };
  const v = h("div", { class: "ac-view ac-quiz" });
  v.append(head({ back: { href: hashOf(ctx.base), label: ctx.pkg.programme.title }, eyebrow: assessmentEyebrow(ctx, attempt.kind), title: assessmentTitle(ctx, attempt.kind) }));
  if (attempt.task && attempt.task.summary) v.append(h("p", { class: "lede ac-lede", text: attempt.task.summary }));
  v.append(toolsBar(root));
  const box = h("div", { class: "ac-quiz-box" });
  v.append(box);
  let i = 0;

  const persist = () => session(store, saved);

  function drawItem(focus = true) {
    clear(box);
    stopSpeaking();
    const item = items[i];
    const k = keyOf(item, i);
    let act = null;
    // The stage's own introduction, once, above the activity, whatever its kind (review of Dec 14, 2026: eight were
    // missing). The activity is drawn without it, and a scenario without its title, which the heading above shows.
    const intro = item.intro ? h("div", { class: "prose ac-quiz-intro", html: item.intro }) : null;
    const shown = { ...item, intro: "", ...(item.type === "scenario" ? { title: "" } : {}) };
    act = renderActivity(shown, { mode: "test", initial: saved.answers[k], onChange: () => {
      if (!act) return;
      saved.answers[k] = act.value();
      saved.answered[k] = act.answered();
      persist();
    } });
    const title = h("h3", { class: "ac-quiz-h" }, h("span", { class: "ac-quiz-n", text: itemLabel(attempt, i) }),
      item.title ? [said(": "), h("span", { text: plain(item.title) })] : null);
    const prev = button("Previous", { kind: "ghost" });
    prev.prepend(icon("back"));
    prev.hidden = i === 0;
    prev.addEventListener("click", () => { i -= 1; drawItem(); });
    const last = i === items.length - 1;
    const next = button(last ? "Review my answers" : "Next", { arrow: true });
    next.addEventListener("click", () => {
      saved.answers[k] = act.value();
      saved.answered[k] = act.answered();
      persist();
      if (last) drawReview();
      else { i += 1; drawItem(); }
    });
    const review = button("Review all", { kind: "ghost", small: true });
    review.hidden = last;
    review.addEventListener("click", () => {
      saved.answers[k] = act.value();
      saved.answered[k] = act.answered();
      persist();
      drawReview();
    });
    const dots = h("ol", { class: "ac-dots", "aria-label": "Questions" }, ...items.map((it, j) => {
      const kk = keyOf(it, j);
      const d = h("button", { type: "button", class: `ac-dot${j === i ? " is-current" : ""}${saved.answered[kk] ? " is-answered" : ""}`,
        "aria-label": `${itemLabel(attempt, j)}${saved.answered[kk] ? ", answered" : ""}`, "aria-current": j === i ? "step" : null, text: String(j + 1) });
      d.addEventListener("click", () => {
        saved.answers[k] = act.value();
        saved.answered[k] = act.answered();
        persist();
        i = j;
        drawItem();
      });
      return h("li", null, d);
    }));
    const body = h("div", { class: "ac-quiz-body" }, intro, act.el);
    box.append(dots, title, sayControls(() => visibleText(body)), body, h("div", { class: "ac-row ac-quiz-nav" }, prev, next, review));
    if (focus) focusFirst(box, ".ac-quiz-h");
  }

  function drawReview() {
    clear(box);
    stopSpeaking();
    const missing = items.filter((it, j) => !saved.answered[keyOf(it, j)]).length;
    box.append(h("h3", { class: "ac-quiz-h", text: "Check your answers" }),
      h("ol", { class: "ac-review" }, ...items.map((it, j) => {
        const kk = keyOf(it, j);
        const goTo = button("Go to it", { kind: "ghost", small: true });
        goTo.addEventListener("click", () => { i = j; drawItem(); });
        const label = plain(it.title || it.prompt || "").slice(0, 140);
        return h("li", { class: saved.answered[kk] ? "is-answered" : "" },
          h("span", { class: "ac-review-t" }, h("strong", { text: itemLabel(attempt, j) }), label ? h("span", { text: label }) : null),
          h("span", { class: `ac-tag${saved.answered[kk] ? " ac-tag--ok" : " ac-tag--warn"}`, text: saved.answered[kk] ? "Answered" : "Not answered yet" }), goTo);
      })));
    const out = h("div");
    const submit = button(missing ? `Submit, with ${missing} not answered` : "Submit my answers", { arrow: true });
    if (missing) box.append(notice("info", `${missing === 1 ? "One isn\u2019t" : `${missing} aren\u2019t`} answered yet.`, "Anything not answered scores zero. You can go back, or submit now and retake for free."));
    box.append(h("div", { class: "ac-row" }, submit), out);
    submit.addEventListener("click", async () => {
      clear(out);
      busy(submit, true);
      const answers = {};
      items.forEach((it, j) => {
        const kk = keyOf(it, j);
        if (!isEmptyAnswer(saved.answers[kk]) || it.type === "inspect") answers[kk] = saved.answers[kk] === undefined ? [] : saved.answers[kk];
      });
      try {
        const r = await api("POST", `/attempts/${encodeURIComponent(attempt.id)}/submit`, { answers });
        session(store, null);
        ctx.enrollment = r.enrollment;
        window.history.replaceState(null, "", `${window.location.pathname}${hashOf({ ...ctx.base, a: attempt.kind, r: attempt.id })}`);
        show(root, resultsView(ctx, r.attempt));
      } catch (err) {
        if (err.code === "already-submitted") {
          session(store, null);
          go({ ...ctx.base, a: attempt.kind, r: attempt.id }, { replace: true });
          return;
        }
        out.append(errorBox(err));
        busy(submit, false);
      }
    });
    focusFirst(box, ".ac-quiz-h");
  }

  drawItem(false);
  return v;
}

function resultsView(ctx, attempt) {
  const kind = attempt.kind;
  const th = ctx.pkg.thresholds;
  const v = h("div", { class: "ac-view ac-results" });
  v.append(head({ back: { href: hashOf(ctx.base), label: ctx.pkg.programme.title }, eyebrow: assessmentTitle(ctx, kind), title: "Your results" }));
  const score = h("div", { class: `ac-score${attempt.passed ? " is-pass" : ""}` },
    h("p", { class: "ac-score-n", text: percent(attempt.percent) }),
    h("p", { class: "ac-score-t", text: kind === "baseline" ? "Your starting point" : attempt.passed ? "Passed" : "Not passed yet" }));
  v.append(score);
  if (kind === "baseline") {
    v.append(h("p", { text: "The starting check isn\u2019t graded. It shows where you began, so you can see how far you\u2019ve come by the end." }));
  } else if (attempt.passed && attempt.review !== "not-counted") {
    v.append(notice("ok", "Well done.", kind === "task" ? "Every critical decision was safe." : "Every critical safety question was right."));
  } else if (!attempt.passed) {
    const why = [];
    if (attempt.percent < (kind === "task" ? th.task_pass_percent : th.pass_percent)) why.push(`The pass mark is ${kind === "task" ? th.task_pass_percent : th.pass_percent}%.`);
    if (!attempt.critical_ok) why.push(kind === "task" ? "A critical decision wasn\u2019t safe, and every one has to be." : "A critical safety question was missed, and every one has to be right.");
    v.append(notice("info", "Not passed yet, and that\u2019s fine.", `${why.join(" ")} Read the reasons below, revisit the module if it helps, and try again for free.`));
  }
  // An attempt scored before the answer key was corrected (review of Dec 14, 2026): a person decides how it counts.
  if (attempt.review === "open") {
    v.append(notice("info", "This attempt is being checked.", "Part of the answer key was corrected after you took it, so a person is checking how this attempt counts. Until then it doesn\u2019t count toward a new certificate. You can still take it again, free."));
  } else if (attempt.review === "not-counted") {
    v.append(notice("info", "This attempt was checked and doesn\u2019t count.", "Part of the answer key was corrected after you took it. You can take it again, free."));
  }
  const row = h("div", { class: "ac-row" });
  const e = ctx.enrollment;
  if (e && e.eligibility.eligible.length && !e.credentials.some((c) => c.status === "valid") && !(e.mode === "institution" && ctx.pkg.programme.minor)) {
    row.append(linkButton("Claim your certificate", hashOf({ ...ctx.base, claim: "" })));
  }
  if (kind !== "baseline" && (!attempt.passed || attempt.review === "open" || attempt.review === "not-counted")) row.append(linkButton("Try again, free", hashOf({ ...ctx.base, a: kind }), { kind: "ghost" }));
  row.append(linkButton("Back to the programme", hashOf(ctx.base), { kind: "ghost", arrow: false }));
  v.append(row);
  const list = h("div", { class: "ac-results-list" });
  (attempt.result || []).forEach((r, i) => {
    const item = attempt.items[i];
    list.append(renderResult(item, r, `${itemLabel(attempt, i)}${item && item.title ? `: ${plain(item.title)}` : ""}`));
  });
  v.append(h("h3", { class: "ac-sub", text: "Each answer, and why" }), list);
  score.after(sayControls(() => visibleText(v), "Read my results aloud"));
  return v;
}

// ------------------------------------------------------------------------------------------------ the adult's confirmation
function confirmView(root, ctx) {
  const ver = ctx.pkg.programme.verification;
  const back = { href: hashOf(ctx.base), label: ctx.pkg.programme.title };
  const v = h("div", { class: "ac-view ac-confirm" });
  const titles = { "picture-prompts": "Check understanding together", rubric: "The facilitator\u2019s check", support: "Confirm the supported route" };
  if (!ver) {
    v.append(head({ back, title: "No confirmation needed" }), notice("info", "This programme doesn\u2019t use a confirmation.", ""));
    return v;
  }
  v.append(head({ back, eyebrow: ctx.pkg.programme.title, title: titles[ver.kind] || "Confirmation" }));
  if (ctx.enrollment.mode === "institution") {
    v.append(notice("info", "Your facilitator confirms this step.", "They do it in the institutions portal."));
    return v;
  }
  v.append(h("p", { class: "lede ac-lede", text: ver.intro }));
  if (ver.kind !== "support") {
    v.append(ctx.pkg.programme.minor && !ctx.enrollment.minor
      // An adult learner in a children's programme: adult account handling, and the same observation by someone else.
      ? notice("info", "For the adult who watched.", "Someone other than the learner completes this: a family member, friend, colleague or facilitator who watched the activities. The programme asks for this check for every learner, whatever their age.")
      : notice("info", "For the adult guiding the learner.", "Only the parent, guardian or educator who set up this programme completes this."));
  }
  const fields = verificationFields(ver);
  const form = h("form", { class: "form-card ac-confirm-form", novalidate: true }, ...fields.nodes);
  const submit = button("Save the confirmation", { type: "submit", arrow: true });
  const out = h("div");
  // The key field goes after the form (a form can't hold another), so the answers above it stay as they are.
  const adultOut = h("div", { class: "ac-adult-out" });
  form.append(h("div", { class: "ac-row" }, submit), out);
  let saving = false;
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (saving) return;
    clear(out);
    clear(adultOut);
    const detail = fields.detail();
    saving = true;
    busy(submit, true);
    try {
      const went = await adultStep(adultOut, () => api("POST", `/enrollments/${encodeURIComponent(ctx.enrollment.id)}/attest`, { kind: ver.kind, detail }), async (r) => {
        clear(out);
        if (r.attestation.met) {
          flash("Confirmed. The certificate is ready to claim.");
          go(ctx.base);
          return;
        }
        out.append(notice("info", "Saved, but not every line is there yet.", ver.kind === "rubric"
          ? "Every line needs at least the minimum level. Revisit the module together and check again another day."
          : ver.kind === "support" ? "Every statement needs to be true for the supported route."
            : "Tick every prompt once the child shows it. There\u2019s no rush: try again another day."));
      }, { button: submit });
      if (!went) announce("A parent or guardian needs to confirm this step. Enter the saved learner key below.");
    } catch (err) {
      out.append(errorBox(err));
    } finally {
      saving = false;
      busy(submit, false);
    }
  });
  v.append(form, adultOut);
  return v;
}

// ------------------------------------------------------------------------------------------------ claiming the certificate
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function claimView(root, ctx) {
  const e = ctx.enrollment;
  const p = ctx.pkg.programme;
  const st = ctx.status;
  const back = { href: hashOf(ctx.base), label: p.title };
  const v = h("div", { class: "ac-view ac-claim" });
  const valid = e.credentials.find((c) => c.status === "valid");
  if (valid) {
    v.append(head({ back, title: "Your certificate is already issued" }),
      h("p", null, linkButton("View and download it", hashOf({ ...ctx.base, cert: valid.id }))));
    return v;
  }
  if (e.mode === "institution" && e.minor) {
    v.append(head({ back, title: "Your facilitator prints your certificate" }),
      notice("info", "No email address is needed.", "Ask your facilitator for your certificate. They print it for you."));
    return v;
  }
  if (!e.eligibility.eligible.length) {
    v.append(head({ back, title: "Not quite there yet" }), notice("info", "Not every requirement is met yet.", "Your programme page shows what\u2019s left."),
      h("p", null, linkButton("Back to the programme", hashOf(ctx.base), { kind: "ghost" })));
    return v;
  }
  const type = e.eligibility.eligible.includes("achievement") ? "achievement" : "completion";
  const guided = e.mode === "guided";
  v.append(h("div", { class: "ac-congrats" }, art((INDEX[ctx.tier] || {}).art || [], "ac-art ac-congrats-art"),
    h("p", { class: "eyebrow ac-eyebrow", text: p.title }),
    h("h2", { text: "Congratulations!" }),
    h("p", { class: "lede ac-lede", text: guided ? `${p.title} is complete. Well done to your learner!` : `You\u2019ve completed ${p.title}.` }),
    h("p", { text: feesOn(ctx.status)
      ? `That earns a ${CREDENTIAL[type]}, included in your enrolment at no additional cost. Tell us the name to print and where to send it.`
      : `That earns a free ${CREDENTIAL[type]}. Tell us the name to print and where to send it.` })));

  const form = h("form", { class: "form-card ac-claim-form", novalidate: true, "aria-labelledby": "ac-claim-h" });
  form.append(h("h3", { id: "ac-claim-h", text: "Claim your certificate" }),
    h("p", { class: "form-intro", text: "It arrives by email as a PDF, and you can download it here straight away." }));
  const name = field({ label: "Learner\u2019s full name", name: "name", required: true, maxlength: 120, spellcheck: "false",
    hint: "As it should appear on the certificate, in any language or script." });
  const ageId = uid("age");
  const ageFs = h("fieldset", { class: "field ac-age", "aria-describedby": `${ageId}-h` },
    h("legend", null, "Learner\u2019s age", h("span", { class: "req", text: "Required" })),
    h("p", { class: "hint", id: `${ageId}-h`, text: "We ask so that a learner under 18 never gives us an email address." }));
  const ageChoices = h("div", { class: "choices" });
  const ages = [["adult", "18 or older"], ["minor", "Under 18"]].map(([value, label]) => {
    const input = h("input", { type: "radio", name: "age_group", value, required: true, id: `${ageId}-${value}` });
    ageChoices.append(h("label", { class: "choice" }, input, h("span", { text: label })));
    return input;
  });
  ageFs.append(ageChoices);
  const ageError = (message) => {
    ageFs.classList.toggle("has-error", Boolean(message));
    const old = ageFs.querySelector(".error-msg");
    if (old) old.remove();
    if (message) ageFs.append(h("p", { class: "error-msg", text: message }));
  };
  const email = field({ label: "Email address", name: "email", type: "email", required: true, autocomplete: "email", maxlength: 254,
    inputmode: "email", spellcheck: "false", hint: "For a learner 18 or older, their own email address. For a learner under 18, a parent\u2019s or legal guardian\u2019s." });
  const guardianNote = notice("info", "A parent or legal guardian completes this form.", "For a learner under 18, the certificate goes to a parent\u2019s or legal guardian\u2019s email address. We never ask for a child\u2019s email address.");
  guardianNote.hidden = true;
  const consent = checkbox({ label: st.wording ? st.wording.processing : "I am 18 or older, and I consent to AUTONUITY processing the information in this form to issue, send and verify this certificate.", name: "confirm", required: true });
  // Asking for consent to updates means showing who is asking: the sender, a mailing address and a contact (CASL).
  // The page carries the same line as the site's own forms (generator/academy_pages.py); without it, updates are not
  // offered at all.
  const sender = document.getElementById("ac-sender");
  const marketing = checkbox({ label: st.wording ? st.wording.marketing : "Yes, send me educational resources, research updates and announcements from AUTONUITY. I can unsubscribe at any time.", name: "marketing",
    hint: "Optional. Your certificate never depends on this.", note: sender ? sender.content.cloneNode(true) : null });
  if (!sender) marketing.wrap.hidden = true;
  const showName = checkbox({ label: "Show my name when someone checks this certificate on our verification page.", name: "show_name",
    hint: "Optional. Unticked, the page confirms the certificate without your name, and someone who already knows your name can check that it matches." });
  showName.wrap.hidden = true;
  const sync = () => {
    const a = (ages.find((x) => x.checked) || {}).value || "";
    email.wrap.querySelector("label").firstChild.nodeValue = a === "minor" ? "Parent\u2019s or legal guardian\u2019s email address" : a === "adult" ? "Your email address" : "Email address";
    // The note above already says we never ask for a child's address.
    email.wrap.querySelector(".hint").textContent = a === "minor" ? "The certificate goes here."
      : a === "adult" ? "We send your certificate here." : "For a learner 18 or older, their own email address. For a learner under 18, a parent\u2019s or legal guardian\u2019s.";
    guardianNote.hidden = a !== "minor";
    showName.wrap.hidden = a !== "adult";
    if (a !== "adult") showName.input.checked = false;
  };
  ages.forEach((x) => x.addEventListener("change", sync));
  // The age band recorded when the place was set up decides (the service ignores a different answer here), so the form
  // shows it rather than asking again (review of Dec 14, 2026: minimum information, asked once).
  const recorded = e.age_band ? (e.minor ? "minor" : "adult") : null;
  const recordedLine = recorded ? h("p", { class: "field ac-age-known" }, h("strong", { text: "Learner\u2019s age: " }),
    recorded === "minor" ? "under 18, as recorded when the place was set up. A parent or legal guardian completes this form."
      : "18 or older, as recorded when the place was set up.") : null;
  if (recorded) {
    ages.find((x) => x.value === recorded).checked = true;
    ageFs.hidden = true;
    sync();
  }
  const submit = button("Send the certificate", { type: "submit", arrow: true });
  const out = h("div");
  const adultOut = h("div", { class: "ac-adult-out" });
  form.append(name.wrap, recordedLine || "", ageFs, guardianNote, email.wrap, consent.wrap, marketing.wrap, showName.wrap,
    h("p", { class: "ac-privacy-note" }, "We use this information to issue, send and verify the certificate, and we send updates only if you ask for them above. We never sell personal information, and we never use it to train AI models. You can stop updates or delete it at any time: ",
      h("a", { href: "/academy/privacy/", text: "how AUTONUITY Academy handles information" }), "."),
    st.environment !== "production" ? notice("info", "Private preview.", "This certificate will be marked PRIVATE PREVIEW, and no email is sent until the Academy launches.") : null,
    h("div", { class: "ac-row" }, submit), out);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    clear(out);
    const a = (ages.find((x) => x.checked) || {}).value || "";
    const errs = [];
    name.error("");
    email.error("");
    consent.error("");
    ageError("");
    const nm = name.input.value.trim();
    if (!nm || !/\p{L}/u.test(nm)) errs.push([name, "Enter the learner\u2019s full name."]);
    if (!a) errs.push([{ error: ageError, input: ages[0] }, "Choose 18 or older, or under 18."]);
    const em = email.input.value.trim();
    if (!EMAIL_SHAPE.test(em)) errs.push([email, a === "minor" ? "Enter the parent\u2019s or legal guardian\u2019s email address." : "Enter an email address, like name@example.com."]);
    if (!consent.input.checked) errs.push([consent, "This confirmation is needed to issue the certificate."]);
    if (errs.length) {
      for (const [f, m] of errs) f.error(m);
      errorSummary(form, errs.map(([f, m]) => [f.input, m]));
      return;
    }
    errorSummary(form, []);
    clear(adultOut);
    busy(submit, true);
    try {
      // The same request after the key is typed returns the certificate already issued: never a second one.
      const went = await adultStep(adultOut, () => api("POST", `/enrollments/${encodeURIComponent(e.id)}/claim`, {
        name: nm, age_group: a, email: em, confirm: true, marketing: marketing.input.checked, show_name: a === "adult" && showName.input.checked,
        time_zone: timeZone() }), async (r) => {
        session(`nsa-delivery-${r.credential.id}`, { status: r.request.delivery, note: r.request.note || "" });
        flash(r.existing ? "Your certificate was already issued: here it is." : "Your certificate is ready.");
        go({ ...ctx.base, cert: r.credential.id }, { replace: true });
      }, { button: submit });
      if (!went) busy(submit, false);
    } catch (err) {
      busy(submit, false);
      if (err.code === "invalid" && err.errors) {
        const map = { name, email, confirm: consent, age_group: { error: ageError, input: ages[0] } };
        const list = Object.entries(err.errors).filter(([k]) => map[k]).map(([k, m]) => [map[k], m]);
        for (const [f, m] of list) f.error(m);
        errorSummary(form, list.map(([f, m]) => [f.input, m]));
        return;
      }
      out.append(errorBox(err));
    }
  });
  v.append(form, adultOut);
  v.append(h("p", null, h("a", { class: "ac-back", href: hashOf(ctx.base) }, icon("back"), h("span", { text: "Back to the programme" }))));
  return v;
}

async function certificateView(root, ctx, id) {
  const { certificate } = await api("GET", `/credentials/${encodeURIComponent(id)}`);
  const delivery = session(`nsa-delivery-${certificate.id}`);
  const v = h("div", { class: "ac-view ac-certview" });
  v.append(h("p", null, h("a", { class: "ac-back", href: hashOf(ctx.base) }, icon("back"), h("span", { text: `Back to ${ctx.pkg.programme.title}` }))), flashBox() || "");
  // A name deleted at the holder's request is never asked for again: it can be typed here, and stays on this device.
  const erased = certificate.name_mode === "stored" && !certificate.name;
  if (erased) v.append(notice("info", "The name on this certificate was deleted at your request.", "You can type it below to put it back on the certificate and the PDF."));
  v.append(certificatePanel(certificate, { delivery: erased ? null : delivery, local: erased,
    heading: ctx.enrollment.mode === "guided" ? "The certificate" : "Your certificate" }));
  v.append(h("p", { class: "ac-hint" }, "To stop updates, or to delete the name and email address we hold, use the private link in the email or ",
    h("a", { href: "/academy/privacy/", text: "the Academy\u2019s privacy page" }), "."));
  return v;
}

// ================================================================================================ go
const root = document.querySelector("[data-academy-app]");
if (root) {
  const app = root.dataset.academyApp;
  if (app === "start") startApp(root).catch((err) => fail(root, err));
  else if (app === "learn") learnApp(root).catch((err) => fail(root, err));
}
