/**
 * AUTONUITY Academy: enrolment fees and payments in the browser (founder directive of Dec 10, 2026).
 *   enrol                /academy/enrolment/        Choose a programme and a pathway: pay the standard or subsidized fee on
 *                                                   Stripe's or PayPal's own page, apply for a subsidized or sponsored place,
 *                                                   or use a sponsored place code.
 *   complete             /academy/enrol/complete/   Back from the payment page: the server confirms the payment with the
 *                                                   payment service, then this shows the receipt and the way in.
 *   institution-request  /academy/institutions/     Ask for institutional enrolment, at a published rate or by quotation.
 *   sponsor              /academy/sponsor/          Offer to sponsor learners.
 *
 * No amount is ever sent from here: the server prices everything from content/pricing.json, which this page also
 * shows (the #ac-pricing data). Card details are typed only on the payment service's page. The address bar holds only
 * a programme id or an order reference, never personal information.
 */
import {
  ApiError, add, adultStep, announce, api, busy, button, checkbox, clear, errorBox, errorSummary, field, focusFirst, h, icon, isClosed,
  linkButton, notice, programmeIndex, secretBox,
} from "./academy-common.js";

const INDEX = programmeIndex();
const PRICES = JSON.parse((document.getElementById("ac-pricing") || {}).textContent || "{}");
const LEARN = "/academy/learn/";
const ENROL = "/academy/enrolment/";
const STATUS = {
  open: "Not completed", pending: "Being confirmed", paid: "Paid", partially_refunded: "Partly refunded", refunded: "Refunded",
  disputed: "Disputed", charged_back: "Charged back", failed: "Didn\u2019t go through", expired: "Expired", canceled: "Canceled",
  review: "Being checked", requested: "Requested", quoted: "Quoted", invoiced: "Invoiced", void: "Void", declined: "Declined",
};
// What happened to the receipt email (academy_orders.receipt_delivery): only "sent" means an email is on its way.
const RECEIPT = {
  sent: "Your receipt is on its way by email.",
  outbox: "This private version sends no email: the receipt was kept on this computer for testing. Keep this page as your receipt.",
  held: "No receipt email was sent. Keep this page as your receipt.",
  failed: "We couldn\u2019t send the receipt email. Keep this page as your receipt.",
};
const APPLICATION = { pending: "Waiting for a decision", approved: "Approved", declined: "Not approved", used: "Used",
  expired: "Expired", withdrawn: "Withdrawn" };

// ------------------------------------------------------------------------------------------------ shared
/** 35 Canadian dollars, 7.50 US dollars, 1 Canadian dollar: as the server and the receipts write amounts. */
function money(cents, own) {
  const n = cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
  const label = own || PRICES.currency_label || "Canadian dollars";
  return `${n.replace(/\B(?=(\d{3})+(?!\d))/g, ",")} ${cents === 100 ? label.replace(/s$/, "") : label}`;
}

let rendered = false;
/** Shows a view; after the first one, moves focus to its heading, or to the element `focus` names. */
function show(root, view, focus = "h1, h2, h3") {
  clear(root);
  root.append(view);
  if (rendered) focusFirst(view, focus);
  rendered = true;
}

async function service() {
  try {
    return { ...(await api("GET", "/status")), open: true };
  } catch (err) {
    if (isClosed(err)) return { open: false };
    throw err;
  }
}

async function me() {
  try {
    return await api("GET", "/me");
  } catch {
    return { signed_in: null };
  }
}

function senderNote() {
  const t = document.getElementById("ac-sender");
  return t ? t.content.cloneNode(true) : null;
}

function longDay(iso) {
  return iso ? new Date(iso).toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" }) : "";
}

function closedView() {
  return h("div", { class: "ac-view" }, notice("info", "This opens when AUTONUITY Academy launches.",
    "Until then, no enrolment, payment or request can be made here. Each programme\u2019s page shows what it covers."),
  h("div", { class: "ac-row" }, linkButton("See the programmes", "/academy/#programmes", { kind: "ghost" })));
}

function failView(root, err) {
  const again = button("Try again", { kind: "ghost" });
  again.addEventListener("click", () => window.location.reload());
  show(root, h("div", { class: "ac-view" }, h("h2", { text: "Something went wrong" }), errorBox(err), h("div", { class: "ac-row" }, again)));
}

function guideBox(checked = false) {
  return checkbox({ label: "I\u2019m 18 or older, and I\u2019m the parent, guardian or educator guiding this learner.", name: "guide", required: true,
    checked });
}

/** Checks the boxes a step needs; returns false, with the errors shown, when one is unticked. */
function ticked(...boxes) {
  let good = true;
  for (const [box, message] of boxes) {
    if (!box) continue;
    box.error("");
    if (!box.input.checked) {
      box.error(message);
      if (good) box.input.focus();
      good = false;
    }
  }
  return good;
}

function programmeOptions(withMixed = false) {
  const list = Object.entries(INDEX).map(([id, p]) => [id, `${p.title} (${p.audience})${p.opens ? `, opens ${p.opens}` : ""}`]);
  return withMixed ? [["mixed", "Several programmes, or not sure yet"], ...list] : [["", "Choose a programme"], ...list];
}

// ================================================================================================ enrol
// The review of Dec 14, 2026 (docs/25): who is learning comes before the place; the key must be saved before a new
// place; an approved place is offered first, at its own price, after a reload too; the order summary comes from the
// server, never from this page; the price can only change if the family confirms it.
const WHO = '[data-step="who"] h3';
const KEY = '[data-step="key"] h3';
const PLACE = '[data-step="place"] h3';
const WHO_STORE = "ac-enrol-who"; // this tab only: an age range and a role, never a name or a date of birth
const BANDS = [["under-13", "A child under 13"], ["13-17", "A teenager, 13 to 17"], ["18-plus", "An adult, 18 or older"]];
const HELPERS = [["self", "The learner"], ["supporter", "Someone helping the learner, with them"]];
const minorBand = (band) => band === "under-13" || band === "13-17";
const TERM_STATE = { pending: "Not decided yet", proposed: "Proposed, waiting for review" };

async function enrolApp(root) {
  const st = await service();
  if (!st.open) return show(root, closedView());
  if (st.commerce === "off") {
    return show(root, h("div", { class: "ac-view" }, notice("info", "Enrolment is free at the moment.", "No fee is charged."),
      h("div", { class: "ac-row" }, linkButton("Start learning", "/academy/start/"))));
  }
  const params = new URLSearchParams(window.location.search);
  let kept = {};
  try {
    kept = JSON.parse(window.sessionStorage.getItem(WHO_STORE) || "{}") || {};
  } catch {
    kept = {};
  }
  const state = {
    pricing: (await api("GET", "/pricing")).pricing,
    me: await me(),
    programme: INDEX[params.get("programme")] ? params.get("programme") : "",
    another: params.get("another") === "1",
    // New learners begin with the free check (Round 2 revised review, Dec 15, 2026; docs/27). A learner arriving from it
    // (from=check), or from the start page that offered it (from=start), or one who chose to skip it, goes straight to
    // the steps. Nothing from the check comes here but the programme.
    fromCheck: params.has("from") || params.get("with") === "unlock",
    // Activating an included workshop seat (/unlock; Launch Playbook, Dec 16, 2026): the booking's code, at no charge.
    unlock: params.get("with") === "unlock",
    skipCheck: false,
    band: BANDS.some(([v]) => v === kept.band) ? kept.band : "",
    helper: HELPERS.some(([v]) => v === kept.helper) ? kept.helper : "",
    choice: params.get("with") === "unlock" ? "sponsored" : "standard", // without an approved place: standard, subsidized or sponsored
    fullPrice: false, // the family confirmed the standard fee instead of an approved place
    quote: null,
    newKey: null,
    note: null,
  };
  const draw = async (target = {}) => {
    await refreshQuote(state);
    const view = enrolView(root, state, draw);
    if (target.stay) {
      clear(root);
      root.append(view);
      rendered = true;
      const el = view.querySelector(target.stay);
      if (el) el.focus({ preventScroll: true });
      return;
    }
    show(root, view, target.go);
  };
  await draw();
}

function keepWho(state) {
  try {
    window.sessionStorage.setItem(WHO_STORE, JSON.stringify({ band: state.band, helper: state.helper }));
  } catch {
    // Private browsing: the answers are asked again after a reload.
  }
}

/** The order summary, from the server each time the page is drawn: a reload or a return can't change the price. */
async function refreshQuote(state) {
  state.quote = null;
  const held = (state.me.enrollments || []).some((e) => e.programme === state.programme);
  if (state.me.signed_in !== "account" || !state.programme || (INDEX[state.programme] || {}).opens || (held && !state.another)) return;
  try {
    const r = await api("POST", "/payments/quote", { programme: state.programme, age_band: state.band || undefined,
      another: state.another, pathway: state.fullPrice ? "standard" : undefined });
    state.quote = r;
    if (!state.band && r.summary.age_band) state.band = r.summary.age_band; // remembered by this learner's application
    if (!r.summary.offer) state.fullPrice = false;
  } catch (err) {
    state.quote = { error: err };
  }
}

function enrolView(root, state, draw) {
  const v = h("div", { class: "ac-view ac-enrolment" });
  v.append(h("h2", { text: "Enrol in a programme" }));
  if (!state.pricing.payments_open) {
    v.append(notice("info", "Payments aren’t open on this version.", "Nothing can be charged here. Sponsored place codes and applications still work."));
  }
  // The founder's 2027 roadmap (Dec 16, 2026): a programme opens in its release month. Until then there is no place,
  // payment or checkout for it here, and the server refuses one anyway.
  const soon = INDEX[state.programme] && INDEX[state.programme].opens;
  if (soon) {
    v.append(notice("info", `${INDEX[state.programme].title} opens in ${soon}.`,
      "Enrolment and payment for it aren’t available until then, and nothing can be charged for it here."),
    h("div", { class: "ac-row" }, linkButton("Notify me", INDEX[state.programme].notify || "/academy/#notify"),
      linkButton("See the programmes", "/academy/#programmes", { kind: "ghost" })));
    return v;
  }
  if (checkFirst(state)) {
    v.append(checkStep(state, draw));
    return v;
  }
  // Step 1: the programme.
  const prog = field({ label: "Programme", name: "programme", type: "select", options: programmeOptions(), required: true,
    hint: "Age ranges guide the design: anyone may choose any programme. Not sure? Try “Find my programme” on the Academy page." });
  prog.input.value = state.programme;
  prog.input.addEventListener("change", () => {
    state.programme = prog.input.value;
    state.another = false;
    state.fullPrice = false;
    state.choice = "standard";
    const q = state.programme ? `?programme=${encodeURIComponent(state.programme)}` : "";
    window.history.replaceState(null, "", `${window.location.pathname}${q}#enrol`);
    draw({ stay: 'select[name="programme"]' });
  });
  v.append(h("section", { class: "ac-pay-step", "data-step": "programme" }, h("h3", { text: "1. Choose the programme" }), prog.wrap));
  // Step 2: who is learning, and who is helping. Step 3: the key. Step 4: the place.
  v.append(whoStep(state, draw), keyStep(state, draw));
  if (state.me.signed_in === "account" && !state.newKey) {
    v.append(placeStep(state, draw));
    const mine = paymentsList(state, draw);
    if (mine) v.append(mine);
  }
  return v;
}

/**
 * The free check comes first for a new learner, including one who follows a direct "Enrol" link. A learner signed in
 * with a key, staff, a seat holder, anyone adding a second learner, and anyone arriving from the check go straight on.
 */
function checkFirst(state) {
  return !state.me.signed_in && !state.fromCheck && !state.skipCheck && !state.another && !state.newKey;
}

function checkStep(state, draw) {
  const p = INDEX[state.programme];
  const find = `/academy/find/${p ? `?programme=${encodeURIComponent(state.programme)}` : ""}`;
  const skip = button("Skip the check and enrol", { kind: "ghost" });
  skip.addEventListener("click", () => {
    state.skipCheck = true;
    draw({ go: '[data-step="programme"] h3' });
  });
  return h("section", { class: "ac-pay-step ac-check-first", "data-step": "check" },
    h("h3", { text: "First, the free two-minute check" }),
    h("p", { text: `A few questions suggest ${p ? `where to begin in ${p.title}` : "a programme and where to begin"}: the first activity that fits what the learner already knows. It isn\u2019t graded, it costs nothing, and nothing you choose in it is saved or sent.` }),
    h("div", { class: "ac-row" }, linkButton("Take the free check", find), skip),
    h("p", { class: "ac-hint" }, "Already enrolled? ", h("a", { href: "/academy/learn/?with=key", text: "Resume with my key" }),
      ". Learning with a school, library or workplace? ", h("a", { href: "/academy/learn/?with=code", text: "Use a school code" }), "."));
}

function radios(name, legend, options, value, onChange, hint) {
  const set = h("fieldset", { class: "ac-choice" }, h("legend", { text: legend }), hint ? h("p", { class: "ac-hint", text: hint }) : null);
  const seg = h("div", { class: "ac-seg" });
  for (const [v, text] of options) {
    const input = h("input", { type: "radio", name, value: v, class: "ac-seg-in" });
    input.checked = value === v;
    input.addEventListener("change", () => onChange(v));
    seg.append(h("label", { class: "ac-seg-opt" }, input, h("span", { text })));
  }
  set.append(seg);
  return set;
}

function whoStep(state, draw) {
  const p = INDEX[state.programme];
  const s = h("section", { class: "ac-pay-step", "data-step": "who" }, h("h3", { text: "2. Who is learning?" }));
  s.append(radios("band", "The learner is", BANDS, state.band, (v) => {
    state.band = v;
    if (minorBand(v)) state.helper = "";
    keepWho(state);
    draw({ stay: `input[name="band"][value="${v}"]` });
  }, "Only an age range: never a name, a date of birth or a document. It decides who manages the place."));
  state.guideBox = null;
  if (minorBand(state.band)) {
    s.append(notice("info", "A parent, legal guardian or school manages this place.",
      "They pay, apply, confirm the final check, ask for the certificate and decide any change to the record. The learner never pays and never gives an email address."));
    if (!state.me.guide_confirmed) {
      // The tick is kept while the page is open: making and saving the key redraw the form, and the adult was asked to
      // tick it again at payment, back in step 2 (Round 2 revised walkthrough, Dec 15, 2026). It's sent only with a payment,
      // an application or a code, as before.
      const box = guideBox(Boolean(state.guideTicked));
      box.input.addEventListener("change", () => { state.guideTicked = box.input.checked; });
      state.guideBox = box;
      s.append(box.wrap);
    } else {
      s.append(h("p", { class: "ac-hint" }, icon("check"), " An adult guiding the learner has confirmed it on this key."));
    }
  } else if (state.band === "18-plus") {
    s.append(radios("helper", "Who is setting this up?", HELPERS, state.helper, (v) => {
      state.helper = v;
      keepWho(state);
      draw({ stay: `input[name="helper"][value="${v}"]` });
    }));
    if (state.helper === "supporter") {
      s.append(h("p", { class: "ac-hint", text: "A supporter can help with every step. The learner, or their parent or legal guardian, confirms the payment." }));
    }
    if (p && p.minor) {
      s.append(h("p", { class: "ac-hint", text: `An adult may take ${p.title}. It was written for children, and its certificate needs another adult who watched the activities to complete the final check.` }));
    }
    if (state.programme === "senior") {
      s.append(h("p", { class: "ac-hint", text: "Senior has two routes to a certificate: on your own, or with a supporter beside you. The order summary explains both." }));
    }
  }
  return s;
}

function keyStep(state, draw) {
  const s = h("section", { class: "ac-pay-step", "data-step": "key" }, h("h3", { text: "3. Your learner key" }));
  const signed = state.me.signed_in;
  if (state.newKey) {
    s.append(h("p", { text: "This key holds the enrolment, the progress and the certificate. It’s shown only now: save it before you go on." }),
      secretBox({ value: state.newKey, label: "Your learner key", file: "autonuity-academy-key.txt",
        fileText: `AUTONUITY Academy learner key\n\n${state.newKey}\n\nKeep it private: anyone with it can see this learner’s progress and results.\nSign in at ${location.origin}/academy/start/\n`,
        printTitle: "AUTONUITY Academy learner key", printNote: "Keep it private: anyone with it can see this learner’s progress and results." }));
    s.append(savedForm(state, draw, "I’ve saved the key somewhere safe, such as a password manager or a printed page."));
    return s;
  }
  if (signed === "account") {
    if (state.me.key_saved === false) {
      // A reload or a return before "I've saved it": the server remembers, so the new place still waits.
      s.append(notice("info", "This key isn’t confirmed as saved yet.",
        "A new place waits until the key is saved, so that nobody loses what they pay for. Any application already sent stays with it."));
      s.append(savedForm(state, draw, "I have this learner key saved somewhere safe."));
      if (!(state.me.enrollments || []).length) {
        const fresh = button("I didn’t save it: make a new key", { kind: "ghost" });
        const out = h("div", { class: "ac-option-out", "aria-live": "polite" });
        fresh.addEventListener("click", async () => {
          clear(out);
          busy(fresh, true);
          try {
            const { key } = await api("POST", "/me/key/replace");
            state.newKey = key;
            state.me = await me();
            draw({ go: KEY });
          } catch (err) {
            busy(fresh, false);
            out.append(errorBox(err));
          }
        });
        s.append(h("div", { class: "ac-row" }, fresh), h("p", { class: "ac-hint", text: "The new key replaces this one, which stops working. Approved applications stay." }), out);
      }
      return s;
    }
    const out = h("div", { class: "ac-option-out" });
    const leave = button("Sign out of this key", { kind: "ghost", small: true });
    leave.addEventListener("click", async () => {
      busy(leave, true);
      try {
        await api("DELETE", "/session");
      } catch (err) {
        busy(leave, false);
        out.append(errorBox(err));
        return;
      }
      state.me = await me();
      draw({ go: KEY });
    });
    s.append(h("p", { class: "ac-hint" }, icon("check"), " You’re signed in with a learner key. The enrolment will be saved on it."),
      h("div", { class: "ac-row" }, leave), out);
    return s;
  }
  if (signed === "seat" || signed === "staff") {
    s.append(notice("info", signed === "seat" ? "You’re signed in with a code from your institution." : "You’re signed in as institution staff.",
      "Places for an institution’s learners come from the institution, not from this page.",
      h("p", null, linkButton(signed === "seat" ? "Go to your learning" : "Open the staff portal", signed === "seat" ? LEARN : "/academy/institutions/portal/", { small: true }))));
    return s;
  }
  const opts = h("div", { class: "ac-options" });
  // A new key: no name and no email address.
  const create = h("section", { class: "ac-option" }, h("h4", { text: "Create a learner key" }),
    h("p", { text: "No name and no email address. A private key holds the enrolment, the progress and the certificate, on any device." }));
  const make = button("Create a key", { arrow: true });
  const out1 = h("div", { class: "ac-option-out" });
  make.addEventListener("click", async () => {
    clear(out1);
    busy(make, true);
    try {
      const { key } = await api("POST", "/accounts");
      state.newKey = key;
      state.me = await me();
      draw({ go: KEY });
    } catch (err) {
      out1.append(errorBox(err));
      busy(make, false);
    }
  });
  add(create, [h("div", { class: "ac-row" }, make), out1]);
  // A key the learner already has.
  const have = h("section", { class: "ac-option" }, h("h4", { text: "Resume with my key" }));
  const f = field({ label: "Learner key", name: "key", autocomplete: "off", spellcheck: "false", maxlength: 64, hint: "It starts with NSK." });
  f.input.classList.add("ac-mono");
  const signIn = button("Sign in", { type: "submit", kind: "ghost", arrow: true });
  const out2 = h("div", { class: "ac-option-out" });
  const form = h("form", { class: "ac-option-form", novalidate: true }, f.wrap, h("div", { class: "ac-row" }, signIn), out2);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    clear(out2);
    f.error("");
    if (!f.input.value.trim()) {
      f.error("Enter your learner key.");
      f.input.focus();
      return;
    }
    busy(signIn, true);
    try {
      const r = await api("POST", "/session", { code: f.input.value.trim() });
      if (r.signed_in !== "account") {
        out2.append(notice("info", "That’s an institution’s code.", "Places for an institution’s learners come from the institution.",
          h("p", null, linkButton("Go to your learning", LEARN, { small: true }))));
        busy(signIn, false);
        return;
      }
      state.me = await me();
      draw({ go: PLACE });
    } catch (err) {
      f.error(err.message);
      f.input.focus();
      busy(signIn, false);
    }
  });
  have.append(form);
  opts.append(create, have);
  s.append(opts, lostKeyBox(state, draw));
  return s;
}

/** "I've saved it": kept by the server (no key, only that it was saved), so a reload can't skip it. */
function savedForm(state, draw, label) {
  const wrap = h("div", { class: "ac-option-form" });
  const saved = checkbox({ label, name: "saved", required: true });
  const go = button("Continue", { arrow: true });
  const out = h("div", { class: "ac-option-out", "aria-live": "polite" });
  go.addEventListener("click", async () => {
    clear(out);
    if (!ticked([saved, "Please save it first, then tick this box."])) return;
    busy(go, true);
    try {
      await api("POST", "/me/key-saved", { confirm: true });
      state.newKey = null;
      state.me = await me();
      draw({ go: state.programme ? PLACE : '[data-step="programme"] h3' });
    } catch (err) {
      busy(go, false);
      out.append(errorBox(err));
    }
  });
  add(wrap, [saved.wrap, h("div", { class: "ac-row" }, go), out]);
  return wrap;
}

/** A paid learner who lost the key: a person checks the receipt, then a one-time code goes to the receipt's address. */
function lostKeyBox(state, draw) {
  const box = h("details", { class: "ac-lost" }, h("summary", { text: "Lost your learner key?" }));
  box.append(h("p", { text: "If you paid for a place, give the receipt number and the email address the receipt was sent to. A person checks each request. If it matches, a one-time code goes to that address. Nothing is charged again, and a child’s email address is never needed." }),
    h("p", { class: "ac-hint", text: "For a place from a sponsored code or a school, ask whoever gave you the code. Without a receipt or a code, a lost key can’t be recovered: that’s how learners stay anonymous." }));
  // The request.
  const ask = h("form", { class: "ac-option-form", novalidate: true }, h("h4", { text: "Ask for a one-time code" }));
  const ref = field({ label: "Receipt number", name: "order", autocomplete: "off", spellcheck: "false", maxlength: 20, hint: "It looks like ORD-ABCD-EFGH." });
  ref.input.classList.add("ac-mono");
  const mail = field({ label: "Email address the receipt went to", name: "email", type: "email", autocomplete: "email", maxlength: 254,
    hint: "Used only to check the receipt, then to send the code." });
  const send = button("Send the request", { type: "submit", kind: "ghost", arrow: true });
  const out1 = h("div", { class: "ac-option-out", "aria-live": "polite" });
  add(ask, [ref.wrap, mail.wrap, h("div", { class: "ac-row" }, send), out1]);
  ask.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    clear(out1);
    ref.error("");
    mail.error("");
    busy(send, true);
    try {
      const r = await api("POST", "/recovery", { order: ref.input.value.trim(), email: mail.input.value.trim() });
      ask.reset();
      out1.append(notice("ok", "Request received.", r.message));
    } catch (err) {
      const errors = (err instanceof ApiError && err.errors) || {};
      if (errors.order) ref.error(errors.order);
      if (errors.email) mail.error(errors.email);
      if (!errors.order && !errors.email) out1.append(errorBox(err));
      (errors.order ? ref : mail).input.focus();
    }
    busy(send, false);
  });
  // The code.
  const use = h("form", { class: "ac-option-form", novalidate: true }, h("h4", { text: "I have a one-time code" }));
  const code = field({ label: "One-time code", name: "recovery", autocomplete: "one-time-code", spellcheck: "false", maxlength: 24, hint: "It starts with NSR." });
  code.input.classList.add("ac-mono");
  const go = button("Get a new key", { type: "submit", kind: "ghost", arrow: true });
  const out2 = h("div", { class: "ac-option-out", "aria-live": "polite" });
  add(use, [code.wrap, h("div", { class: "ac-row" }, go), out2]);
  use.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    clear(out2);
    code.error("");
    if (!code.input.value.trim()) {
      code.error("Enter the code from the email.");
      code.input.focus();
      return;
    }
    busy(go, true);
    try {
      const { key } = await api("POST", "/recovery/redeem", { code: code.input.value.trim() });
      state.newKey = key;
      state.me = await me();
      draw({ go: KEY });
      announce("Your place has a new learner key.");
    } catch (err) {
      busy(go, false);
      code.error(err.message);
      code.input.focus();
    }
  });
  box.append(ask, use);
  return box;
}

function placeStep(state, draw) {
  const id = state.programme;
  const s = h("section", { class: "ac-pay-step", "data-step": "place" });
  if (!id) {
    s.append(h("h3", { text: "4. The place" }), h("p", { class: "ac-hint", text: "Choose a programme first." }));
    return s;
  }
  const p = INDEX[id];
  s.append(h("h3", { text: `4. The place in ${p.title}` }));
  if (state.note) {
    s.append(notice(...state.note));
    state.note = null;
  }
  const held = (state.me.enrollments || []).filter((e) => e.programme === id);
  if (held.length && !state.another) {
    // Right after a sponsored place code works, this step says so once.
    const just = state.just;
    state.just = null;
    s.append(notice("ok", just ? "You’re enrolled." : `${p.title} is already on your key.`, just ? just.text : "",
      ...held.map((e) => h("p", null, linkButton(just && e.id === just.id ? `Start learning: ${e.label}` : `Continue: ${e.label}`,
        `${LEARN}#e=${encodeURIComponent(e.id)}`, { small: true })))));
    const more = button("Enrol another learner", { kind: "ghost" });
    more.addEventListener("click", () => {
      state.another = true;
      state.fullPrice = false;
      state.choice = "standard";
      draw({ go: PLACE });
    });
    s.append(h("p", { class: "ac-hint", text: "A parent or guardian can hold several learners’ places on one key, each with its own progress, approval and certificate." }),
      h("div", { class: "ac-row" }, more));
    return s;
  }
  if (state.me.key_saved === false) {
    s.append(h("p", { class: "ac-hint", text: "Save the learner key first (step 3)." }));
    return s;
  }
  const q = state.quote;
  if (q && q.error) {
    s.append(errorBox(q.error));
    return s;
  }
  if (!q) return s;
  const sum = q.summary;
  s.append(h("p", { class: "ac-hint", text: `This place is for ${sum.learner}${held.length ? ", another learner on this key" : ""}.` }));
  if (!state.band) {
    s.append(notice("info", "Who is learning?", "Answer step 2 first: it decides who manages the place."));
    return s;
  }
  if (sum.offer && !state.fullPrice) {
    // The approved place, first and already chosen, above the ways to pay.
    s.append(offerCard(sum), summaryBox(sum), payArea(state, draw, sum, "subsidized"), otherChoices(state, draw, sum));
    return s;
  }
  if (sum.offer && state.fullPrice) {
    const keep = button(`Go back to the approved place (${sum.offer.amount_text})`, { kind: "ghost", small: true });
    keep.addEventListener("click", () => {
      state.fullPrice = false;
      draw({ go: PLACE });
    });
    s.append(notice("info", `You chose the standard fee: ${sum.full_price_difference} more than your approved place.`,
      `The approved place (${sum.offer.reference}) stays open until a payment is made, so you can still change your mind.`,
      h("div", { class: "ac-row" }, keep)), summaryBox(sum), payArea(state, draw, sum, "standard"));
    return s;
  }
  // No approved place for this learner: the three pathways. Choosing one redraws only its panel, so focus stays put.
  const panel = h("div", { class: "ac-pay-panel" });
  const fill = () => {
    clear(panel);
    panel.append(state.choice === "standard" ? standardPanel(state, draw, sum)
      : state.choice === "subsidized" ? subsidizedPanel(state, draw, q) : sponsoredPanel(state, draw, sum));
  };
  const seg = h("div", { class: "ac-seg ac-pathways", role: "radiogroup", "aria-label": "How to enrol" });
  for (const x of state.pricing.individual) {
    const input = h("input", { type: "radio", name: "pathway", value: x.id, class: "ac-seg-in" });
    input.checked = state.choice === x.id;
    input.addEventListener("change", () => {
      state.choice = x.id;
      fill();
    });
    seg.append(h("label", { class: "ac-seg-opt" }, input, h("span", null, h("strong", { text: x.label.replace(" enrolment", "") }), h("br"),
      h("span", { text: x.amount ? money(x.amount) : "Free to the learner" }))));
  }
  s.append(seg);
  fill();
  s.append(panel);
  return s;
}

function offerCard(sum) {
  const o = sum.offer;
  return h("div", { class: "ac-option ac-offer" }, h("h4", { text: "Your approved place" }),
    h("p", null, h("strong", { text: `${sum.programme.title} · ${sum.learner} · Approved subsidy · ${o.amount_text} once` })),
    h("p", { class: "ac-hint", text: `Approved for this learner (${o.reference}). Pay by ${longDay(o.expires_at)}. It’s chosen for you below.` }));
}

/** Everything the family agrees to, before any payment. Terms not yet decided say so. */
function summaryBox(sum) {
  const rows = [
    ["Programme", `${sum.programme.title} (${sum.programme.audience})`],
    ["Learner", `${sum.learner}${sum.age_band_text ? `, ${sum.age_band_text.toLowerCase()}` : ""}. Learners: ${sum.learners}`],
    ["How", sum.pathway_name],
    ["Price", `${sum.amount_text}. One-time programme enrolment with lifetime access. No recurring payment required.`],
    ["Tax", sum.tax.text],
    ["Total", sum.total_text],
    ["Certificate", sum.credential.text.join(" ")],
    ["Progress", sum.progress],
  ];
  // Where the learner begins (Round 2 revised review, Dec 15, 2026; docs/27): named before any payment. The free check
  // keeps nothing, so the place opens on "Where to begin", where its suggestion is chosen again by the same name.
  const starts = ((INDEX[sum.programme.id] || {}).starts) || {};
  if (starts.intro) {
    rows.splice(7, 0, ["First activity", `Your choice when the lessons open: the guided introduction, \u201C${starts.intro.title}\u201D, or the start your free check suggested. Every start is included in this fee, and every lesson still counts toward the certificate.`]);
  }
  if (sum.observer) rows.push(["Note", sum.observer]);
  for (const [k, label] of [["access", "Access"], ["refunds", "Refunds"], ["support", "Questions"]]) {
    const t = sum.terms[k];
    rows.push([label, `${t.text}${TERM_STATE[t.status] ? ` (${TERM_STATE[t.status]}.)` : ""}`]);
  }
  if (sum.mode === "test") rows.push(["Mode", "Test mode: nothing is charged."]);
  return h("section", { class: "ac-summary", "aria-label": "Order summary" }, h("h4", { text: "Order summary" }),
    h("dl", { class: "ac-facts ac-receipt" }, ...rows.map(([k, v]) => h("div", null, h("dt", { text: k }), h("dd", { text: v })))));
}

function otherChoices(state, draw, sum) {
  const wrap = h("details", { class: "ac-lost" }, h("summary", { text: "Other choices" }));
  const standard = PRICES.individual.find((x) => x.id === "standard").amount;
  const full = button(`Pay the standard fee instead (${money(standard)})`, { kind: "ghost", small: true });
  full.addEventListener("click", () => {
    state.fullPrice = true;
    draw({ go: PLACE });
  });
  add(wrap, [h("p", { class: "ac-hint", text: `The standard fee costs ${money(standard - sum.offer.amount)} more than the approved place. The next screen asks you to confirm that before any payment.` }),
    h("div", { class: "ac-row" }, full), codeForm(state, draw)]);
  return wrap;
}

/**
 * Runs an adult's step, then `done` with its answer: the shared adult step (academy-common.js, Round 2 revised review),
 * which asks for the saved key in a labelled field when the adult window has closed. Returns false while it waits.
 */
function adultFirst(out, run, done, opts = {}) {
  return adultStep(out, run, done, opts);
}

/** Confirms the guiding adult on the server when step 2 asked for it; false, with the box marked, if it isn't ticked. */
async function guideReady(state) {
  if (!minorBand(state.band) || state.me.guide_confirmed) return true;
  const box = state.guideBox;
  if (!box || !box.input.checked) {
    if (box) {
      box.error("Please confirm that you’re the adult guiding this learner (step 2).");
      box.input.focus();
    }
    return false;
  }
  await api("POST", "/me/guide", { confirm: true });
  state.me.guide_confirmed = true;
  return true;
}

/** What a refused step means, and where it sends the family. */
async function refused(err, out, state, draw) {
  if (!(err instanceof ApiError)) {
    out.append(errorBox(err));
    return;
  }
  if (err.code === "already-enrolled") {
    const more = button("Enrol another learner", { kind: "ghost", small: true });
    more.addEventListener("click", () => {
      state.another = true;
      draw({ go: PLACE });
    });
    out.append(notice("info", err.message, "", h("div", { class: "ac-row" }, more)));
    return;
  }
  if (err.code === "offer-available") {
    state.fullPrice = false;
    state.note = ["info", "This learner has an approved place.", `It costs ${(err.extra.offer || {}).amount_text || "less"}, and it’s chosen below. Nothing was charged.`];
    draw({ go: PLACE });
    return;
  }
  if (err.code === "price-changed") {
    state.note = ["info", "The price changed before payment.", "Nothing was charged. Check the order summary again before paying."];
    draw({ go: PLACE });
    return;
  }
  if (err.code === "key-not-saved") {
    state.me = await me();
    draw({ go: KEY });
    return;
  }
  if (err.code === "age-band") {
    draw({ go: WHO });
    return;
  }
  if (err.code === "approval-needed" || err.code.startsWith("application-")) {
    state.me = await me();
    state.note = ["info", err.message, ""];
    draw({ go: PLACE });
    return;
  }
  out.append(errorBox(err));
}

/** The payer's confirmation and the ways to pay, for the pathway the summary shows. */
function payArea(state, draw, sum, pathway) {
  const wrap = h("div", { class: "ac-option-form" });
  const payer = checkbox({ label: state.pricing.wording.payer, name: "payer", required: true });
  const out = h("div", { class: "ac-option-out", "aria-live": "polite" });
  const methods = h("div", { class: "ac-row ac-pay-methods" });
  const pay = async (provider, btn) => {
    clear(out);
    if (!ticked([payer, "Please confirm that you’re 18 or older and the learner or their parent or legal guardian."])) return;
    busy(btn, true);
    try {
      if (!(await guideReady(state))) {
        busy(btn, false);
        return;
      }
      const r = await api("POST", "/payments/checkout", { programme: state.programme, provider, pathway, adult_confirmed: true,
        another: state.another, age_band: state.band, expected_amount: sum.total,
        full_price_confirmed: pathway === "standard" && state.fullPrice ? true : undefined });
      if (r.url) {
        announce("Opening the payment page.");
        window.location.assign(r.url);
        return;
      }
      if (r.already) {
        out.append(notice(r.already === "paid" ? "ok" : "info", `This place is ${STATUS[r.already] ? STATUS[r.already].toLowerCase() : r.already}.`,
          r.already === "paid" ? "Nothing more to pay." : "",
          h("p", null, linkButton("See the payment", `/academy/enrol/complete/?order=${encodeURIComponent(r.order.reference)}`, { small: true }))));
      }
      busy(btn, false);
    } catch (err) {
      busy(btn, false);
      await refused(err, out, state, draw);
    }
  };
  if (state.pricing.providers.stripe) {
    const b = button(`Pay ${sum.total_text} by card`, { arrow: true });
    b.addEventListener("click", () => pay("stripe", b));
    methods.append(b);
  }
  if (state.pricing.providers.paypal) {
    const b = button(`Pay ${sum.total_text} with PayPal`, { kind: state.pricing.providers.stripe ? "ghost" : "primary", arrow: true });
    b.addEventListener("click", () => pay("paypal", b));
    methods.append(b);
  }
  if (!methods.childElementCount) methods.append(h("p", { class: "ac-hint", text: "Payments aren’t open on this version, so nothing can be charged." }));
  add(wrap, [payer.wrap, methods,
    h("p", { class: "ac-hint", text: "You pay on Stripe’s or PayPal’s own secure page: card details never reach us. Stripe’s page shows any other ways to pay that are available on your device." }),
    out]);
  return wrap;
}

function standardPanel(state, draw, sum) {
  return h("div", { class: "ac-option" }, h("h4", { text: `Standard enrolment: ${sum.amount_text}` }),
    h("p", { text: "One fee for one learner. One-time programme enrolment with lifetime access. No recurring payment required. It includes the whole programme and its certificate, once the certificate’s conditions are met." }),
    summaryBox(sum), payArea(state, draw, sum, "standard"));
}

function subsidizedPanel(state, draw, q) {
  const amount = state.pricing.individual.find((x) => x.id === "subsidized").amount;
  const box = h("div", { class: "ac-option" }, h("h4", { text: `Subsidized enrolment: ${money(amount)}` }),
    h("p", { text: "For learners for whom the standard fee is a barrier, including eligible homeschool families. A person reviews each application. The programme and the certificate are exactly the same." }));
  const a = q.application;
  if (a && a.status === "pending") {
    box.append(pendingNotice(state, draw, a));
    return box;
  }
  if (a && a.status === "declined") box.append(notice("info", "The last application for this learner wasn’t approved.", "You can still enrol at the standard fee, or apply for a sponsored place."));
  if (a && a.status === "expired") box.append(notice("info", `The approval for this learner ended on ${longDay(a.expires_at)}, before a payment.`, "You can apply again."));
  if (a && a.status === "withdrawn") box.append(notice("info", "The last application for this learner was withdrawn.", "You can apply again."));
  box.append(applicationForm(state, draw, "subsidized"));
  return box;
}

function sponsoredPanel(state, draw, sum) {
  if (state.unlock) {
    return h("div", { class: "ac-option" }, h("h4", { text: "Activate Workshop Seat" }),
      h("p", { text: "Enter the private code from your workbook, then choose Apply. Total: 0.00 Canadian dollars. No card or payment details are needed." }),
      codeForm(state, draw));
  }
  const box = h("div", { class: "ac-option" }, h("h4", { text: "Sponsored enrolment: free to the learner" }),
    h("p", { text: "A sponsor, or AUTONUITY, funds the place. Use a sponsored place code if you have one, or apply for a place." }));
  box.append(codeForm(state, draw));
  // An application, for this learner.
  const a = (state.me.applications || []).find((x) => x.programme === state.programme && x.kind === "sponsored" && x.slot === sum.slot) || null;
  const apply = h("div", { class: "ac-option-form" }, h("h5", { text: "Apply for a sponsored place" }));
  if (a && a.status === "pending") apply.append(pendingNotice(state, draw, a));
  else {
    if (a && a.status === "declined") apply.append(notice("info", "The last application for this learner wasn’t approved.", "You can still use a code if you receive one."));
    apply.append(applicationForm(state, draw, "sponsored"));
  }
  box.append(apply);
  return box;
}

/** A sponsored place code: it gives this learner a place free of charge. */
function codeForm(state, draw) {
  const codeForm = h("form", { class: "ac-option-form", novalidate: true });
  const f = field({ label: state.unlock ? "Workshop seat code" : "Sponsored place code", name: "code", autocomplete: "off",
    spellcheck: "false", maxlength: 32,
    hint: state.unlock ? "It\u2019s printed on your workbook and starts with NSP. Please keep it within your group." : "It starts with NSP." });
  f.input.classList.add("ac-mono");
  const use = button(state.unlock ? "Apply" : "Use the code", { type: "submit", arrow: true });
  const out = h("div", { class: "ac-option-out", "aria-live": "polite" });
  codeForm.append(h("h5", { text: "I have a code" }), f.wrap, h("div", { class: "ac-row" }, use), out);
  codeForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    clear(out);
    f.error("");
    if (!f.input.value.trim()) {
      f.error("Enter the code.");
      f.input.focus();
      return;
    }
    busy(use, true);
    try {
      if (!(await guideReady(state))) {
        busy(use, false);
        return;
      }
      const went = await adultFirst(out, () => api("POST", "/places/redeem", { code: f.input.value.trim(), programme: state.programme,
        age_band: state.band, another: state.another }), async (r) => {
        state.me = await me();
        state.another = false;
        state.fullPrice = false;
        state.just = { id: r.enrollment.id, text: state.unlock ? `${r.enrollment.title}: your included workshop seat, at 0.00 Canadian dollars.`
          : `${r.enrollment.title}: a sponsored place.` };
        draw({ go: PLACE });
        announce("You’re enrolled.");
      }, { button: use });
      if (!went) busy(use, false);
    } catch (err) {
      busy(use, false);
      if (err instanceof ApiError && ["key-not-saved", "age-band"].includes(err.code)) return refused(err, out, state, draw);
      f.error(err.message);
      f.input.focus();
    }
  });
  return codeForm;
}

function pendingNotice(state, draw, a) {
  const check = button("Check for a decision", { kind: "ghost", small: true });
  check.addEventListener("click", async () => {
    busy(check, true);
    state.me = await me();
    draw({ go: PLACE });
  });
  const withdraw = button("Withdraw the application", { kind: "ghost", small: true });
  const out = h("div", { class: "ac-option-out", "aria-live": "polite" });
  withdraw.addEventListener("click", async () => {
    busy(withdraw, true);
    try {
      // Withdrawing is deliberate: after the key, the adult presses Withdraw again (it never runs by itself).
      const went = await adultFirst(out, () => api("DELETE", `/applications/${encodeURIComponent(a.reference)}`), async () => {
        state.me = await me();
        draw({ go: PLACE });
      }, { deliberate: true, again: withdraw, button: withdraw });
      if (!went) busy(withdraw, false);
    } catch (err) {
      busy(withdraw, false);
      out.append(errorBox(err));
    }
  });
  return notice("info", `The application for ${a.learner || "this learner"} is waiting for a decision.`,
    `Sent on ${longDay(a.created_at)} (${a.reference}). A person checks each one: the decision shows here, on this key.`,
    h("div", { class: "ac-row" }, check, withdraw), out);
}

function applicationForm(state, draw, kind) {
  const form = h("form", { class: "ac-option-form", novalidate: true });
  const reason = field({ label: "Which is closest to your situation?", name: "reason", type: "select", required: true,
    options: [["", "Choose one"], ...Object.entries(state.pricing.reasons)],
    hint: "We ask only for a category: never documents, and never an explanation in your own words." });
  const adult = checkbox({ label: state.pricing.wording.payer, name: "adult", required: true });
  const send = button(kind === "subsidized" ? "Apply for a subsidized place" : "Apply for a sponsored place", { type: "submit", arrow: true });
  const out = h("div", { class: "ac-option-out", "aria-live": "polite" });
  form.append(reason.wrap, adult.wrap, h("div", { class: "ac-row" }, send), out);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    clear(out);
    reason.error("");
    const list = [];
    if (!reason.input.value) {
      reason.error("Choose the reason closest to yours.");
      list.push([reason.input, "Choose the reason closest to yours."]);
    }
    if (!ticked([adult, "Please confirm that you’re 18 or older and the learner or their parent or legal guardian."]) || list.length) {
      if (list.length) errorSummary(form, list);
      return;
    }
    busy(send, true);
    try {
      if (!(await guideReady(state))) {
        busy(send, false);
        return;
      }
      const went = await adultFirst(out, () => api("POST", "/applications", { programme: state.programme, kind, reason: reason.input.value,
        adult_confirmed: true, age_band: state.band, another: state.another }), async () => {
        state.me = await me();
        draw({ go: PLACE });
        announce("Your application was sent.");
      }, { button: send });
      if (!went) busy(send, false);
    } catch (err) {
      busy(send, false);
      await refused(err, out, state, draw);
    }
  });
  return form;
}

/** Where every payment and application on this key stands: the status lookup a family needs, with the key alone. */
function paymentsList(state, draw) {
  const m = state.me;
  const orders = m.orders || [];
  const apps = m.applications || [];
  if (!orders.length && !apps.length) return null;
  const s = h("section", { class: "ac-pay-step", "data-step": "status" }, h("h3", { text: "Your payments and applications" }));
  if (orders.length) {
    s.append(h("div", { class: "ac-table-wrap" }, h("table", { class: "ac-table" },
      h("caption", { class: "vh", text: "Payments on this key" }),
      h("thead", null, h("tr", null, ...["Receipt number", "Programme and learner", "Amount", "Status", ""].map((t) => h("th", { scope: "col", text: t })))),
      h("tbody", null, ...orders.map((o) => h("tr", null, h("th", { scope: "row", class: "ac-mono", text: o.reference }),
        h("td", { text: [o.title, o.learner].filter(Boolean).join(", ") }), h("td", { text: o.amount_text }),
        h("td", { text: `${STATUS[o.status] || o.status}${o.mode === "test" ? " (test)" : ""}` }),
        h("td", null, h("a", { href: `/academy/enrol/complete/?order=${encodeURIComponent(o.reference)}`, text: "Details" }))))))));
  }
  if (apps.length) {
    s.append(h("div", { class: "ac-table-wrap" }, h("table", { class: "ac-table" },
      h("caption", { class: "vh", text: "Applications on this key" }),
      h("thead", null, h("tr", null, ...["Application", "Programme and learner", "Place", "Status"].map((t) => h("th", { scope: "col", text: t })))),
      h("tbody", null, ...apps.map((a) => h("tr", null, h("th", { scope: "row", class: "ac-mono", text: a.reference }),
        h("td", { text: [a.title, a.learner].filter(Boolean).join(", ") }),
        h("td", { text: `${a.kind === "subsidized" ? "Subsidized" : "Sponsored"}: ${a.amount_text}` }),
        h("td", { text: `${APPLICATION[a.status] || a.status}${a.status === "approved" && a.expires_at ? `, until ${longDay(a.expires_at)}` : ""}` })))))));
  }
  const again = button("Check for updates", { kind: "ghost", small: true });
  again.addEventListener("click", async () => {
    busy(again, true);
    state.me = await me();
    draw({ go: '[data-step="status"] h3' });
  });
  s.append(h("div", { class: "ac-row" }, again));
  return s;
}

// ================================================================================================ complete
async function completeApp(root) {
  const params = new URLSearchParams(window.location.search);
  const ref = String(params.get("order") || "").toUpperCase();
  if (!/^ORD-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(ref)) {
    return show(root, h("div", { class: "ac-view" }, notice("info", "There\u2019s no payment to show here.", "Start from the enrolment page."),
      h("div", { class: "ac-row" }, linkButton("Enrolment and fees", ENROL))));
  }
  const st = await service();
  if (!st.open) return show(root, closedView());
  const canceled = params.get("canceled") === "1";
  // PayPal adds its own token and PayerID to the return address: keep only the order reference in the address bar.
  const clean = `${window.location.pathname}?order=${ref}${canceled ? "&canceled=1" : ""}`;
  if (`${window.location.pathname}${window.location.search}` !== clean) window.history.replaceState(null, "", clean);
  const status = h("p", { class: "ac-hint", "aria-live": "polite", text: "Checking the payment\u2026" });
  show(root, h("div", { class: "ac-view" }, h("h2", { text: canceled ? "Payment canceled" : "Confirming your payment" }), status));
  let order;
  for (let i = 0; i < 12; i += 1) {
    try {
      order = (await api("POST", `/payments/orders/${encodeURIComponent(ref)}/sync`)).order;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return show(root, signInToSee(root));
      if (err instanceof ApiError && err.status === 404) {
        return show(root, h("div", { class: "ac-view" }, notice("info", "We couldn\u2019t find this payment for your learner key.",
          "It may belong to another key. Sign in with the key you used to pay."), h("div", { class: "ac-row" }, linkButton("Enrolment and fees", ENROL))));
      }
      throw err;
    }
    // Waiting only makes sense while the payment service may still confirm it.
    if (canceled || !["open", "pending"].includes(order.status) || (order.status === "open" && i >= 2)) break;
    status.textContent = order.status === "pending" ? "The payment service is still confirming the payment\u2026" : "Checking the payment\u2026";
    await new Promise((r) => { setTimeout(r, i < 4 ? 1500 : 3000); });
  }
  show(root, resultView(order, canceled));
}

function signInToSee(root) {
  const v = h("div", { class: "ac-view" }, h("h2", { text: "Sign in to see this payment" }),
    h("p", { class: "ac-lede", text: "This payment belongs to a learner key. Sign in with it, on this device." }));
  const f = field({ label: "Learner key", name: "key", autocomplete: "off", spellcheck: "false", maxlength: 64, hint: "It starts with NSK." });
  f.input.classList.add("ac-mono");
  const go = button("Sign in", { type: "submit", arrow: true });
  const form = h("form", { class: "ac-signin-form", novalidate: true }, f.wrap, h("div", { class: "ac-row" }, go));
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    f.error("");
    busy(go, true);
    try {
      await api("POST", "/session", { code: f.input.value.trim() });
      await completeApp(root);
    } catch (err) {
      busy(go, false);
      f.error(err.message);
      f.input.focus();
    }
  });
  v.append(form);
  return v;
}

function receipt(order) {
  const rows = [["Receipt number", order.reference], ["Programme", order.title], ["Learner", order.learner], ["Pathway", order.pathway_name],
    ["Amount", order.amount_text], ["Paid on", longDay(order.paid_at)], ["Paid through", order.provider_name],
    ["Certificate", order.credential && order.credential.text ? order.credential.text.join(" ") : ""], ["Pricing version", order.pricing_version]];
  if (order.refunded_text) rows.push(["Refunded", order.refunded_text]);
  return h("dl", { class: "ac-glance ac-receipt" }, ...rows.filter(([, v]) => v).map(([k, v]) => h("div", null, h("dt", { text: k }), h("dd", { text: v }))));
}

function resultView(order, canceled) {
  const v = h("div", { class: "ac-view" });
  const again = `${ENROL}?programme=${encodeURIComponent(order.programme || "")}#enrol`;
  const test = order.mode === "test" ? notice("info", "Test payment.", "No real payment was made, and no card was charged.") : null;
  const s = order.status;
  if (["paid", "partially_refunded", "disputed"].includes(s) && order.enrollment_id) {
    v.append(h("h2", { text: "You\u2019re enrolled" }), notice("ok", `${order.title}: your place is paid.`,
      RECEIPT[order.receipt && order.receipt.sent] || "Keep this page as your receipt."),
    receipt(order), test || "", h("div", { class: "ac-row" }, linkButton("Start learning", `${LEARN}#e=${encodeURIComponent(order.enrollment_id)}`)));
    announce("You\u2019re enrolled.");
  } else if (s === "pending") {
    const check = button("Check again", { kind: "ghost" });
    check.addEventListener("click", () => window.location.reload());
    v.append(h("h2", { text: "Your payment is being confirmed" }), notice("info", "Some payment methods take a little longer.",
      "You\u2019ll be enrolled automatically as soon as the payment service confirms it. You can close this page."), test || "", h("div", { class: "ac-row" }, check));
  } else if (s === "review") {
    v.append(h("h2", { text: "Your payment needs a check" }), notice("info", "A person will check this payment before the enrolment starts.",
      "Nothing more is needed from you now. We\u2019ll write to the email address you gave the payment service."), receipt(order), test || "");
  } else if (s === "refunded" || s === "charged_back") {
    v.append(h("h2", { text: s === "refunded" ? "This payment was refunded" : "This payment was reversed" }), receipt(order), test || "");
  } else {
    v.append(h("h2", { text: canceled ? "Payment canceled" : "The payment didn\u2019t go through" }),
      notice("info", "Nothing was charged.", canceled ? "You left the payment page before paying." : "You can try again, or choose another way to enrol."),
      test || "", h("div", { class: "ac-row" }, linkButton("Try again", again)));
  }
  return v;
}

// ================================================================================================ institutions
function exactTier(n) {
  return (PRICES.tiers || []).find((t) => t.students === n) || null;
}

/** The school sizes with a published rate (a size whose rate is still being confirmed is quoted instead). */
function publishedSchoolSizes() {
  return (PRICES.tiers || []).filter((t) => !t.pending).map((t) => t.students.toLocaleString("en-CA"));
}

/** How a request will be priced, as the form explains it before it is sent (Round 2 revised review, Dec 15, 2026). */
function pricingWords(type, n) {
  if (!Number.isInteger(n) || n < 1) return "";
  const count = `${n.toLocaleString("en-CA")} ${n === 1 ? "learner" : "learners"}`;
  if (!type) return `${count}. Choose the kind of institution to see how the request is priced.`;
  const school = type === (PRICES.tiers_apply_to || "school");
  const t = exactTier(n);
  if (!school) return `${count}: priced in a written quotation. The published rates are for schools.`;
  if (t && t.pending) return `${count}: we’ll confirm the price in a written quotation before invoicing. The school rate for this size is still being confirmed.`;
  if (t) return `${count} at the school rate of ${money(t.per_student, PRICES.inst_currency_label)} each: ${money(t.per_student * n, PRICES.inst_currency_label)}, once we’ve checked the school’s eligibility. We confirm it in a written quotation before any invoice.`;
  return `${count}: priced in a written quotation, because it isn’t one of the published school sizes.`;
}

async function institutionApp(root) {
  const st = await service();
  if (!st.open) return show(root, closedView());
  if (st.commerce === "off") return show(root, h("div", { class: "ac-view" }, notice("info", "Institutional enrolment has no fee at the moment.", "Ask us about a workspace through our contact page.")));
  const { pricing } = await api("GET", "/pricing");
  const who = await me();
  show(root, institutionForm(root, pricing, who));
}

function institutionForm(root, pricing, who) {
  // Five things kept apart (review of Dec 14, 2026): a request, a quotation, an invoice, paid places and sponsorships.
  const v = h("div", { class: "ac-view" }, h("h2", { text: "Request places for your learners" }),
    h("p", { class: "ac-lede", text: "This form sends a request. It is not an order and not an invoice: nothing is charged by it. A person checks each request and what kind of institution is asking, then replies with a written quotation. An invoice is made only for the total in that quotation, and places are created only once it is paid." }));
  if (who.signed_in === "staff") v.append(notice("info", "You\u2019re signed in as staff of your institution.", "Paid places go to your institution\u2019s workspace, in the staff portal.", h("p", null, linkButton("Open the staff portal", "/academy/institutions/portal/", { small: true }))));
  const form = h("form", { class: "ac-signin-form ac-pay-form", novalidate: true });
  const f = {
    organisation: field({ label: "Institution or organization", name: "organisation", required: true, autocomplete: "organization", maxlength: 160 }),
    institution_type: field({ label: "Kind of institution", name: "institution_type", type: "select", required: true,
      options: [["", "Choose one"], ...Object.entries(pricing.institutional.types || {})],
      hint: "The school rates are for schools. Every other institution gets a written quotation." }),
    contact_name: field({ label: "Your name", name: "contact_name", required: true, autocomplete: "name", maxlength: 120 }),
    contact_email: field({ label: "Work email address", name: "contact_email", type: "email", required: true, autocomplete: "email", maxlength: 254, inputmode: "email", spellcheck: "false",
      hint: "We reply here, and the invoice or quotation is sent here." }),
    contact_role: field({ label: "Your role", name: "contact_role", required: true, autocomplete: "organization-title", maxlength: 80, hint: "For example Principal, Teacher or Training lead." }),
    students: field({ label: "Number of learners", name: "students", type: "number", required: true, inputmode: "numeric",
      hint: `School rates are published for ${publishedSchoolSizes().join(", ")} learners. Any other number is quoted.` }),
    programme: field({ label: "Programme", name: "programme", type: "select", options: programmeOptions(true) }),
    note: field({ label: "Anything else we should know", name: "note", type: "textarea", maxlength: 500, hint: "Optional. Please don\u2019t include learners\u2019 names or other personal details." }),
  };
  f.students.input.min = "1";
  f.students.input.max = String(pricing.institutional.max_students);
  const estimate = h("p", { class: "ac-estimate", "aria-live": "polite" });
  const update = () => {
    estimate.textContent = pricingWords(f.institution_type.input.value, Number.parseInt(f.students.input.value, 10));
  };
  f.students.input.addEventListener("input", update);
  f.institution_type.input.addEventListener("change", update);
  const consent = checkbox({ label: pricing.wording.institution, name: "consent", required: true, note: senderNote() });
  const send = button("Send the request", { type: "submit", arrow: true });
  const out = h("div", { class: "ac-option-out", "aria-live": "polite" });
  form.append(f.organisation.wrap, f.institution_type.wrap, f.contact_name.wrap, f.contact_email.wrap, f.contact_role.wrap, f.students.wrap, estimate,
    f.programme.wrap, f.note.wrap, consent.wrap, h("div", { class: "ac-row" }, send), out);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    clear(out);
    for (const x of [...Object.values(f), consent]) x.error("");
    busy(send, true);
    try {
      const r = await api("POST", "/institutions/enrolment", {
        organisation: f.organisation.input.value, institution_type: f.institution_type.input.value, contact_name: f.contact_name.input.value, contact_email: f.contact_email.input.value.trim(),
        contact_role: f.contact_role.input.value, students: f.students.input.value, programme: f.programme.input.value,
        note: f.note.input.value, consent: consent.input.checked,
      });
      show(root, h("div", { class: "ac-view" }, h("h2", { text: "Thank you: your request is in" }),
        notice("ok", `Request ${r.reference}`, requestReply(r, f.contact_email.input.value.trim())),
        h("p", { class: "ac-hint", text: "Nothing has been charged. Once the places are paid, they appear in your institution\u2019s portal, where you create groups and learner codes." })));
      announce("Your request was sent.");
    } catch (err) {
      busy(send, false);
      if (err instanceof ApiError && err.code === "invalid" && err.errors) {
        const map = { ...f, consent };
        const list = Object.entries(err.errors).filter(([k]) => map[k]).map(([k, m]) => [map[k], m]);
        for (const [x, m] of list) x.error(m);
        errorSummary(form, list.map(([x, m]) => [x.input, m]));
        return;
      }
      out.append(errorBox(err));
    }
  });
  v.append(form);
  return v;
}

/** The reply to an institution's request: the next step, never an unconfirmed price as a total (docs/27). */
function requestReply(r, email) {
  const places = `${r.students.toLocaleString("en-CA")} ${r.students === 1 ? "place" : "places"}`;
  if (r.rate === "school-rate-once-checked") {
    return `We received your request for ${places}. Once we\u2019ve checked the school\u2019s eligibility, we\u2019ll confirm the school rate of ${r.per_student_text} each (${r.total_text}) in a written quotation, sent to ${email}. An invoice follows only after the quotation.`;
  }
  if (r.rate === "rate-being-confirmed") return `We received your request for ${places}. We\u2019ll confirm the price in a written quote before invoicing.`;
  return `We received your request for ${places}. We\u2019ll check it and reply to ${email} with a written quotation. A quotation is not an invoice.`;
}

// ================================================================================================ sponsors
async function sponsorApp(root) {
  const st = await service();
  if (!st.open) return show(root, closedView());
  if (st.commerce === "off") return show(root, h("div", { class: "ac-view" }, notice("info", "Enrolment has no fee at the moment.", "There is nothing to sponsor yet. Write to us through our contact page.")));
  const { pricing } = await api("GET", "/pricing");
  show(root, sponsorForm(root, pricing));
}

function sponsorForm(root, pricing) {
  const v = h("div", { class: "ac-view" }, h("h2", { text: "Offer to sponsor learners" }),
    h("p", { class: "ac-lede", text: "Tell us how many learners you would like to fund, and for whom. This form sends an offer: it is not a payment and not a pledge. A person replies with what the places would fund and the ways to pay that are open. Nothing is charged by this form." }));
  const form = h("form", { class: "ac-signin-form ac-pay-form", novalidate: true });
  const f = {
    sponsor_type: field({ label: "Who is sponsoring?", name: "sponsor_type", type: "select", required: true, options: [["", "Choose one"], ...Object.entries(pricing.sponsor_types)] }),
    organisation: field({ label: "Organization", name: "organisation", autocomplete: "organization", maxlength: 160, hint: "Not needed when you sponsor as an individual." }),
    contact_name: field({ label: "Your name", name: "contact_name", required: true, autocomplete: "name", maxlength: 120 }),
    contact_email: field({ label: "Email address", name: "contact_email", type: "email", required: true, autocomplete: "email", maxlength: 254, inputmode: "email", spellcheck: "false" }),
    learners: field({ label: "Number of learners to sponsor", name: "learners", type: "number", required: true, inputmode: "numeric" }),
    focus: field({ label: "Who should the places go to?", name: "focus", type: "select", required: true, options: [["", "Choose one"], ...Object.entries(pricing.focus)] }),
    region: field({ label: "Region", name: "region", maxlength: 80, hint: "Optional: a country, province, city or community you\u2019d like to support." }),
    payment_preference: field({ label: "How would you prefer to pay?", name: "payment_preference", type: "select", required: true, options: [["", "Choose one"], ...Object.entries(pricing.payment_preferences)] }),
  };
  f.learners.input.min = "1";
  f.learners.input.max = String(pricing.sponsorship.max_learners);
  const estimate = h("p", { class: "ac-estimate", "aria-live": "polite" });
  f.learners.input.addEventListener("input", () => {
    const n = Number.parseInt(f.learners.input.value, 10);
    estimate.textContent = Number.isInteger(n) && n > 0
      ? `At the planning benchmark of ${money(pricing.sponsorship.per_learner, pricing.sponsorship.currency_label)} per learner: ${money(pricing.sponsorship.per_learner * n, pricing.sponsorship.currency_label)} for ${n.toLocaleString("en-CA")} learners.` : "";
  });
  const consent = checkbox({ label: pricing.wording.sponsorship, name: "consent", required: true, note: senderNote() });
  const send = button("Send the offer", { type: "submit", arrow: true });
  const out = h("div", { class: "ac-option-out", "aria-live": "polite" });
  form.append(f.sponsor_type.wrap, f.organisation.wrap, f.contact_name.wrap, f.contact_email.wrap, f.learners.wrap, estimate, f.focus.wrap,
    f.region.wrap, f.payment_preference.wrap, consent.wrap, h("div", { class: "ac-row" }, send), out);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    clear(out);
    for (const x of [...Object.values(f), consent]) x.error("");
    busy(send, true);
    try {
      const body = Object.fromEntries(Object.entries(f).map(([k, x]) => [k, x.input.value.trim()]));
      const r = await api("POST", "/sponsorships", { ...body, consent: consent.input.checked });
      // Said as a phrase, keeping the names of the services as they are written.
      const how = { bank: "by bank transfer", wise: "through Wise Business", "stripe-invoice": "with an invoice paid online through Stripe" }[body.payment_preference] || "";
      // A preference is recorded, nothing more: the reply says which ways to pay are actually open.
      show(root, h("div", { class: "ac-view" }, h("h2", { text: "Thank you: your offer is in" }),
        notice("ok", `Reference ${r.reference}`, `${r.learners.toLocaleString("en-CA")} sponsored learners: ${r.total_text} at the planning benchmark. We\u2019ll reply to ${body.contact_email} with what the places would fund and how to pay. You said you would prefer to pay${how ? ` ${how}` : " another way"}: the reply confirms which ways to pay are open.`),
        h("p", { class: "ac-hint", text: "Nothing has been charged. AUTONUITY does not issue official donation receipts for income tax purposes." })));
      announce("Your offer was sent.");
    } catch (err) {
      busy(send, false);
      if (err instanceof ApiError && err.code === "invalid" && err.errors) {
        const map = { ...f, consent };
        const list = Object.entries(err.errors).filter(([k]) => map[k]).map(([k, m]) => [map[k], m]);
        for (const [x, m] of list) x.error(m);
        errorSummary(form, list.map(([x, m]) => [x.input, m]));
        return;
      }
      out.append(errorBox(err));
    }
  });
  v.append(form);
  return v;
}

// ================================================================================================ go
const root = document.querySelector("[data-academy-app]");
if (root) {
  const app = root.dataset.academyApp;
  const run = { enrol: enrolApp, complete: completeApp, "institution-request": institutionApp, sponsor: sponsorApp }[app];
  if (run) run(root).catch((err) => failView(root, err));
}
