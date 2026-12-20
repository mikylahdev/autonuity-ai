/**
 * AUTONUITY Academy in the browser: helpers shared by the Academy apps (start and learn, the institutions portal,
 * verification and privacy). Standard web APIs only. The only network requests are to this site: its own
 * /api/academy service, the public curriculum files and the brand images.
 *
 * Pay to begin (the founder, Dec 14, 2026: "they need to pay to begin any program"): with fees on, the public
 * curriculum files are outlines (titles, times and aims), and an enrolled learner's lessons come from the service,
 * which hands them out only with a place (loadLessons).
 *
 * Nothing here stores personal information on the device. Local storage holds only display preferences and, in
 * "explore without saving" mode (fees off), which lessons are finished.
 */

export const API = "/api/academy";
export const LOGO_PATH = "/static/img/brand/north-star-640.jpg";

// ------------------------------------------------------------------------------------------------ the API
export class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
    this.errors = extra.errors || null;
  }
}

/** One request to the Academy service. Writes are JSON from this page, so the browser sends the Origin header. */
export async function api(method, path, body) {
  const init = { method, credentials: "same-origin", headers: { Accept: "application/json" }, cache: "no-store" };
  // Every write is JSON (the server refuses anything else), even when there is nothing to send.
  if (body !== undefined || (method !== "GET" && method !== "HEAD" && method !== "DELETE")) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body === undefined ? {} : body);
  }
  let res;
  try {
    res = await fetch(API + path, init);
  } catch {
    throw new ApiError(0, "offline", "We couldn\u2019t reach AUTONUITY Academy. Check your connection and try again.");
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const d = data || {};
    if (d.code === "adult-check") adultState({ adult: false, minor: true });
    throw new ApiError(res.status, d.code || "error", d.message || "Something went wrong. Please try again.", d);
  }
  adultSeen(method, path, data || {});
  return data || {};
}

// ------------------------------------------------------------------------------------------------ adult access
// Round 2 revised review (Dec 15, 2026; docs/27). On a key that holds a learner under 18, confirmations, certificate
// requests, the data download, key changes and deletion need the saved key typed again, which opens them on this
// device for 15 minutes. A bar says when that window is open and offers "Return to learner", which closes it at once.
const ADULT = { open: false, until: null, minor: false };
let adultBarEl = null;
let adultTimer = 0;

/** Keeps the bar in step with what the server said about adult access (every /me answer, and the adult routes). */
function adultSeen(method, path, data) {
  if (method === "GET" && path === "/me") {
    adultState({ adult: Boolean(data.adult), until: data.adult_until || null,
      minor: Boolean(data.holds_minor || (data.signed_in === "account" && data.guide_confirmed)) });
  } else if (method === "POST" && path === "/me/adult") {
    adultState({ adult: true, until: data.adult_until || null, minor: true });
  } else if ((method === "DELETE" && (path === "/me/adult" || path === "/me" || path === "/session"))) {
    adultState({ adult: false });
  }
}

function adultState({ adult, until = null, minor = null }) {
  if (minor !== null) ADULT.minor = minor;
  ADULT.open = Boolean(adult && until && Date.parse(until) > Date.now());
  ADULT.until = ADULT.open ? until : null;
  drawAdultBar();
}

function drawAdultBar() {
  const app = document.querySelector("[data-academy-app]");
  if (!app) return;
  window.clearTimeout(adultTimer);
  if (!ADULT.open || !ADULT.minor) {
    if (adultBarEl) adultBarEl.hidden = true;
    return;
  }
  if (!adultBarEl) {
    adultBarEl = h("div", { class: "ac-adultbar", role: "region", "aria-label": "Adult access on this device" });
    app.before(adultBarEl);
  }
  const until = new Date(ADULT.until).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const back = button("Return to learner", { kind: "ghost", small: true });
  back.addEventListener("click", async () => {
    busy(back, true);
    try {
      await api("DELETE", "/me/adult");
    } catch {
      adultState({ adult: false });
    }
    announce("Adult access is closed. The learner can keep learning; adult steps need the saved key again.");
    focusFirst(app);
  });
  clear(adultBarEl);
  adultBarEl.append(h("p", null, h("strong", { text: "Adult access is open on this device" }),
    ` until ${until}. Confirmations, certificate requests, data downloads and deletion work until then. The parent or guardian keeps the learner key private. Before you hand the device to the learner, choose Return to learner.`), back);
  adultBarEl.hidden = false;
  adultTimer = window.setTimeout(() => adultState({ adult: false }), Math.max(0, Math.min(Date.parse(ADULT.until) - Date.now(), 2147483000)));
}

/**
 * An adult's step on a key that holds a learner under 18. Runs `run`, then `done` with its answer. When the server
 * asks for the adult (adult-check: the window closed, or a child is using the device), it shows a labelled key field in
 * `out`, keeping everything the page's own form holds, and moves focus there. A wrong key can be corrected; Cancel
 * returns to learner mode. Once the key is accepted:
 *   - a step that confirms, claims, applies or downloads runs once more by itself;
 *   - a deliberate step (`deliberate: true`: deletion, a key change, anything that charges) never runs by itself: the
 *     adult is told access is open, and presses the step's own button (`again`) a second time.
 * `button` is the step's own button: it is disabled while the step runs, so it can't be sent twice. Returns false
 * while it waits for the key.
 */
export async function adultStep(out, run, done, opts = {}) {
  let r;
  try {
    r = await run();
  } catch (err) {
    if (!(err instanceof ApiError && err.code === "adult-check")) throw err;
    adultForm(out, run, done, opts);
    return false;
  }
  await done(r);
  return true;
}

function adultForm(out, run, done, opts) {
  clear(out);
  const live = document.querySelector("[data-ac-live]");
  if (live) live.textContent = "";
  const f = field({ label: "Saved learner key", name: "adult-key", autocomplete: "off", spellcheck: "false", maxlength: 64,
    hint: "The parent or guardian who saved this key types it here. It opens adult steps on this device for 15 minutes, or until you choose Return to learner. The learner\u2019s answers on this page stay as they are." });
  f.input.classList.add("ac-mono");
  const go = button(opts.deliberate ? "Open adult access" : "Confirm and continue", { type: "submit", arrow: true });
  const cancel = button("Cancel, back to the learner", { kind: "ghost" });
  const form = h("form", { class: "ac-option-form ac-adult-form", novalidate: true }, f.wrap, h("div", { class: "ac-row" }, go, cancel));
  let sending = false;
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (sending) return;
    sending = true;
    f.error("");
    busy(go, true);
    try {
      await api("POST", "/me/adult", { key: f.input.value.trim() });
    } catch (e) {
      sending = false;
      busy(go, false);
      f.error(e.code === "bad-code" ? "That isn\u2019t this learner key. Check it and try again." : e.message);
      f.input.focus();
      f.input.select();
      return;
    }
    clear(out);
    if (opts.deliberate) {
      out.append(notice("ok", "Adult access is open on this device.", "Nothing has been done yet. To go ahead, press the button again."));
      announce("Adult access is open. Nothing has been done yet: press the button again to go ahead.");
      if (opts.again) opts.again.focus();
      return;
    }
    busy(opts.button, true);
    try {
      await adultStep(out, run, done, opts);
    } catch (e) {
      out.append(errorBox(e));
    } finally {
      busy(opts.button, false);
    }
  });
  cancel.addEventListener("click", async () => {
    clear(out);
    try {
      await api("DELETE", "/me/adult");
    } catch {
      adultState({ adult: false });
    }
    announce("Back to the learner. Nothing was saved.");
    if (opts.button) opts.button.focus();
  });
  out.append(notice("info", "A parent or guardian needs to confirm this step.", "Enter the saved learner key below."), form);
  f.input.focus();
}

/** True when the service is closed (before launch) or unreachable. With fees off, learning still works, without saving. */
export function isClosed(err) {
  return err instanceof ApiError && (err.status === 0 || err.status === 503 || err.code === "not-open" || err.code === "not-configured");
}

// ------------------------------------------------------------------------------------------------ the DOM
/**
 * h("p", { class: "x", text: "Hello" }, child, ...): builds an element. `html` is used only for HTML our own build
 * produced from our own curriculum files (escaped there); anything a person types is always set as text.
 */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k === "html") el.innerHTML = v;
      else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
      else if (k === "dataset") Object.assign(el.dataset, v);
      else if (v === true) el.setAttribute(k, "");
      else el.setAttribute(k, String(v));
    }
  }
  add(el, kids);
  return el;
}

/** A separator only screen readers hear. Text in separate boxes looks apart on screen, but a label or link built
 *  from them is read as one name: without it, "North Star Kids" and "Ages 4 to 7" become "North Star KidsAges 4 to 7". */
export function said(text) {
  return h("span", { class: "vh", text });
}

export function add(el, kids) {
  for (const k of [kids].flat(Infinity)) {
    if (k === null || k === undefined || k === false) continue;
    el.append(k instanceof Node ? k : String(k));
  }
  return el;
}

export function clear(el) {
  while (el.firstChild) el.firstChild.remove();
  return el;
}

const SVGNS = "http://www.w3.org/2000/svg";

/** Pictures from the Academy's own sprite (static/img/academy/art.svg). Decorative: the text always says it too. */
export function art(names, cls = "ac-art") {
  if (!names || !names.length) return null;
  const wrap = h("span", { class: cls, "aria-hidden": "true" });
  for (const n of names) {
    const s = document.createElementNS(SVGNS, "svg");
    s.setAttribute("class", `${cls}-i`);
    s.setAttribute("viewBox", "0 0 64 64");
    s.setAttribute("aria-hidden", "true");
    s.setAttribute("focusable", "false");
    const u = document.createElementNS(SVGNS, "use");
    u.setAttribute("href", `/static/img/academy/art.svg#${n}`);
    s.append(u);
    wrap.append(s);
  }
  return wrap;
}

/** A small inline icon (check, cross, star, lock, info). */
export function icon(name, cls = "ac-ic") {
  const paths = {
    check: "M5 12.5l4.5 4.5L19 7.5",
    cross: "M6.5 6.5l11 11M17.5 6.5l-11 11",
    lock: "M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z",
    star: "M12 3l2.6 5.9 6.4.6-4.8 4.3 1.4 6.3L12 16.9 6.4 20.1l1.4-6.3L3 9.5l6.4-.6z",
    info: "M12 8h.01M11 12h1v5h1M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
    arrow: "M5 12h14M13 6l6 6-6 6",
    back: "M19 12H5M11 6l-6 6 6 6",
    up: "M12 19V5M6 11l6-6 6 6",
    down: "M12 5v14M6 13l6 6 6-6",
    sound: "M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11",
    flag: "M5 21V4M5 4h11l-2 4 2 4H5",
  };
  const s = document.createElementNS(SVGNS, "svg");
  s.setAttribute("class", cls);
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("aria-hidden", "true");
  s.setAttribute("focusable", "false");
  const p = document.createElementNS(SVGNS, "path");
  p.setAttribute("d", paths[name] || paths.info);
  p.setAttribute("fill", "none");
  p.setAttribute("stroke", "currentColor");
  p.setAttribute("stroke-width", "2");
  p.setAttribute("stroke-linecap", "round");
  p.setAttribute("stroke-linejoin", "round");
  s.append(p);
  return s;
}

let uidCounter = 0;
export function uid(prefix = "ac") {
  uidCounter += 1;
  return `${prefix}${uidCounter}`;
}

/** Polite announcements for screen readers, through the page's live region. */
export function announce(message) {
  const live = document.querySelector("[data-ac-live]");
  if (!live) return;
  live.textContent = "";
  window.setTimeout(() => { live.textContent = message; }, 60);
}

/** Moves focus to a heading after the view changes, so keyboard and screen reader users start in the right place. */
export function focusFirst(root, selector = "h1, h2, h3") {
  const el = root.querySelector(selector);
  if (!el) return;
  if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: true });
  const top = el.getBoundingClientRect().top + window.scrollY - 110;
  window.scrollTo({ top: Math.max(0, top), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

/** The text of build-produced HTML, for reading aloud. Parsed inertly: nothing in it runs or loads. */
export function plain(html) {
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${html}`, "text/html");
  return (doc.body.textContent || "").replace(/\s+/g, " ").trim();
}

/** Marks a button as working (spinner, disabled) without changing its words, so screen readers keep its name. */
export function busy(button, on) {
  if (!button) return;
  button.classList.toggle("is-loading", on);
  button.disabled = on;
  if (on) button.setAttribute("aria-busy", "true");
  else button.removeAttribute("aria-busy");
}

export function notice(kind, title, text, ...extra) {
  return h("div", { class: `notice ac-notice${kind === "info" ? " notice--info" : ""}${kind === "ok" ? " ac-notice--ok" : ""}${kind === "error" ? " ac-notice--error" : ""}`, role: kind === "error" ? "alert" : null },
    icon(kind === "ok" ? "check" : kind === "error" ? "cross" : "info"),
    h("div", null, title ? h("p", null, h("strong", { text: title })) : null, text ? h("p", { text }) : null, ...extra));
}

export function errorBox(err) {
  return notice("error", "That didn\u2019t work.", err && err.message ? err.message : String(err));
}

// ------------------------------------------------------------------------------------------------ forms
/** A labelled form field in the site's own style. Returns { wrap, input, error(message) }. */
export function field({ label, name, type = "text", hint, required = false, autocomplete, maxlength, value, inputmode,
  placeholder, spellcheck, options }) {
  const id = uid("f");
  const hintId = hint ? `${id}-h` : null;
  const errId = `${id}-e`;
  let input;
  if (type === "select") {
    input = h("select", { class: "select", id, name, required, "aria-describedby": hintId },
      ...(options || []).map(([v, t]) => h("option", { value: v, text: t })));
  } else if (type === "textarea") {
    input = h("textarea", { class: "textarea", id, name, required, maxlength, "aria-describedby": hintId });
  } else {
    input = h("input", { class: "input", id, name, type, required, autocomplete, maxlength, inputmode, placeholder,
      spellcheck, "aria-describedby": hintId });
  }
  if (value !== undefined && value !== null) input.value = value;
  const wrap = h("div", { class: "field" },
    h("label", { for: id }, label, required ? h("span", { class: "req", text: "Required" }) : null),
    hint ? h("p", { class: "hint", id: hintId, text: hint }) : null,
    input);
  const error = (message) => {
    wrap.classList.toggle("has-error", Boolean(message));
    const old = wrap.querySelector(".error-msg");
    if (old) old.remove();
    if (message) {
      wrap.append(h("p", { class: "error-msg", id: errId, text: message }));
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-describedby", [hintId, errId].filter(Boolean).join(" "));
    } else {
      input.removeAttribute("aria-invalid");
      if (hintId) input.setAttribute("aria-describedby", hintId);
      else input.removeAttribute("aria-describedby");
    }
  };
  return { wrap, input, error };
}

/** A checkbox consent line, unchecked unless `checked`. */
export function checkbox({ label, name, required = false, checked = false, hint, note }) {
  const id = uid("c");
  const hintId = hint ? `${id}-h` : null;
  // A note is read with the box too, such as the sender details a request for consent must show.
  const noteId = note ? `${id}-n` : null;
  const described = [hintId, noteId].filter(Boolean).join(" ") || null;
  const errId = `${id}-e`;
  const input = h("input", { type: "checkbox", id, name, required, "aria-describedby": described });
  input.checked = Boolean(checked);
  const wrap = h("div", { class: "field" },
    h("label", { class: "consent", for: id }, input, h("span", null, label, required ? h("span", { class: "req", text: " Required" }) : null)),
    hint ? h("p", { class: "hint", id: hintId, text: hint }) : null,
    note ? h("p", { class: "hint", id: noteId }, note) : null);
  const error = (message) => {
    wrap.classList.toggle("has-error", Boolean(message));
    const old = wrap.querySelector(".error-msg");
    if (old) old.remove();
    if (message) {
      wrap.append(h("p", { class: "error-msg", id: errId, text: message }));
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-describedby", [described, errId].filter(Boolean).join(" "));
    } else {
      input.removeAttribute("aria-invalid");
      if (described) input.setAttribute("aria-describedby", described);
      else input.removeAttribute("aria-describedby");
    }
  };
  return { wrap, input, error };
}

/** Shows a summary of a form's errors at its top, linked to each field. */
export function errorSummary(container, entries) {
  const old = container.querySelector(".error-summary");
  if (old) old.remove();
  if (!entries.length) return null;
  const box = h("div", { class: "error-summary", role: "alert", tabindex: "-1" },
    h("h3", { text: entries.length === 1 ? "Please check one thing" : `Please check ${entries.length} things` }),
    h("ul", null, ...entries.map(([input, message]) => h("li", null,
      h("a", { href: `#${input.id}`, text: message, onclick: (ev) => { ev.preventDefault(); input.focus(); } })))));
  container.prepend(box);
  box.focus();
  return box;
}

// ------------------------------------------------------------------------------------------------ view pieces
/** A button in the site's style. */
export function button(text, { kind = "primary", arrow = false, type = "button", small = false } = {}) {
  return h("button", { type, class: `btn btn-${kind}${small ? " btn-sm" : ""}` }, h("span", { text }), arrow ? icon("arrow") : null);
}

/** A link styled as a button. */
export function linkButton(text, href, { kind = "primary", arrow = true, small = false } = {}) {
  return h("a", { class: `btn btn-${kind}${small ? " btn-sm" : ""}`, href }, h("span", { text }), arrow ? icon("arrow") : null);
}

/** "Back to North Star Kids", "Back to your learning": a back link names where it goes, unlike a lesson's "Previous step". */
export function backText(label) {
  if (/^back\b/i.test(label)) return label;
  return `Back to ${/^Your\b/.test(label) ? `y${label.slice(1)}` : label}`;
}

/** The top of a view: an optional back link, eyebrow, heading and lede. */
export function viewHead({ back, eyebrow, title, lede }) {
  return h("header", { class: "ac-head" },
    back ? h("a", { class: "ac-back", href: back.href, onclick: back.onclick || null }, icon("back"), h("span", { text: backText(back.label) })) : null,
    eyebrow ? h("p", { class: "eyebrow ac-eyebrow", text: eyebrow }) : null,
    h("h2", { text: title }),
    lede ? h("p", { class: "lede ac-lede", text: lede }) : null);
}

/**
 * A key or code shown once, with Copy, Save as a file and Print. Nothing is kept anywhere: the server only holds a
 * fingerprint of it, so it can't be shown again.
 */
export function secretBox({ value, label, file, fileText, printTitle, printNote = "" }) {
  const status = h("p", { class: "ac-hint", "aria-live": "polite" });
  const copy = button("Copy", { kind: "ghost", small: true });
  copy.addEventListener("click", async () => {
    status.textContent = (await copyText(value)) ? "Copied." : "Couldn\u2019t copy. Select it and copy it instead.";
  });
  const save = button("Save as a file", { kind: "ghost", small: true });
  save.addEventListener("click", () => {
    downloadBlob(new Blob([fileText], { type: "text/plain" }), file);
    status.textContent = "Saved to your downloads.";
  });
  const print = button("Print", { kind: "ghost", small: true });
  print.addEventListener("click", () => printOnly(h("div", { class: "ac-print-key" },
    h("p", { class: "ac-print-key-t", text: printTitle }), h("p", { class: "ac-key", text: value }),
    printNote ? h("p", { text: printNote }) : null)));
  return h("div", { class: "ac-keybox" }, h("p", { class: "ac-key" }, h("span", { class: "vh", text: `${label}: ` }), value),
    h("div", { class: "ac-row" }, copy, save, print), status);
}

/**
 * The confirmation a parent, guardian, educator or facilitator completes, from the programme's verification data:
 * picture prompts (Kids), a short rubric (Junior) or the supported route's statements (Senior). Returns the fields
 * and detail(), which reads them in the shape the server checks.
 */
export function verificationFields(ver) {
  const nodes = [];
  const readers = [];
  if (ver.kind === "picture-prompts") {
    for (const pr of ver.prompts) {
      const cb = checkbox({ label: "The child showed this", name: pr.id });
      nodes.push(h("div", { class: "ac-prompt-card" }, art(pr.art, "ac-art ac-prompt-art"), h("p", { class: "ac-prompt-q", text: pr.text }), cb.wrap));
      readers.push((d) => { d[pr.id] = cb.input.checked; });
    }
  } else if (ver.kind === "rubric") {
    const levels = Object.keys(ver.levels);
    const split = (text) => {
      const i = String(text).indexOf(":");
      return i > 0 ? [text.slice(0, i), text.slice(i + 1).trim()] : [text, ""];
    };
    nodes.push(h("p", { class: "ac-hint", text: `Every line needs at least \u201c${split(ver.levels[ver.minimum] || ver.minimum)[0]}\u201d.` }));
    for (const c of ver.criteria) {
      const name = uid("rb");
      const choices = h("div", { class: "choices choices--3" });
      for (const lv of levels) {
        const [label, text] = split(ver.levels[lv]);
        choices.append(h("label", { class: "choice" }, h("input", { type: "radio", name, value: lv }),
          h("span", null, h("strong", { text: label }), text ? [said(": "), h("span", { class: "ac-choice-d", text })] : null)));
      }
      const fs = h("fieldset", { class: "ac-rubric" }, h("legend", { text: c.text }), choices);
      nodes.push(fs);
      readers.push((d) => {
        const x = fs.querySelector("input:checked");
        if (x) d[c.id] = x.value;
      });
    }
  } else if (ver.kind === "support") {
    for (const st of ver.statements) {
      const cb = checkbox({ label: st.text, name: st.id });
      nodes.push(cb.wrap);
      readers.push((d) => { d[st.id] = cb.input.checked; });
    }
  }
  return {
    nodes,
    detail() {
      const d = {};
      for (const r of readers) r(d);
      return d;
    },
  };
}

// ------------------------------------------------------------------------------------------------ data
let indexCache = null;
/** The programmes, as the build wrote them into the page (#ac-index). */
export function programmeIndex() {
  if (indexCache) return indexCache;
  const el = document.getElementById("ac-index");
  indexCache = el ? JSON.parse(el.textContent) : {};
  return indexCache;
}

const packages = new Map();
/** A programme's public curriculum (no assessment keys): /academy/data/<id>.json. With fees on, its outline. */
export async function loadPackage(id) {
  if (packages.has(id)) return packages.get(id);
  const version = (programmeIndex()[id] || {}).version || "1";
  const p = fetch(`/academy/data/${encodeURIComponent(id)}.json?v=${encodeURIComponent(version)}`, { credentials: "same-origin" })
    .then((r) => {
      if (!r.ok) throw new Error("This programme couldn\u2019t be loaded. Please reload the page.");
      return r.json();
    });
  packages.set(id, p);
  p.catch(() => packages.delete(id));
  return p;
}

const lessons = new Map();
/**
 * An enrolled learner's lessons, from the service (GET /enrollments/<id>/lessons). With fees on it answers only while
 * the enrolment holds a place, paid, subsidized, sponsored or an institution's (402 otherwise); with fees off, always.
 */
export async function loadLessons(enrollmentId) {
  if (lessons.has(enrollmentId)) return lessons.get(enrollmentId);
  const p = api("GET", `/enrollments/${encodeURIComponent(enrollmentId)}/lessons`).then((r) => r.lessons);
  lessons.set(enrollmentId, p);
  p.catch(() => lessons.delete(enrollmentId));
  return p;
}

/** Every unit of a programme in order, with its module: lessons, then the module's practice task. */
export function unitsOf(pkg) {
  const out = [];
  for (const m of pkg.modules) {
    for (const l of m.lessons) out.push({ unit: l, module: m, kind: "lesson" });
    if (m.practice) out.push({ unit: m.practice, module: m, kind: "practice" });
  }
  return out;
}

export function findUnit(pkg, id) {
  if (pkg.final && pkg.final.id === id) return { unit: pkg.final, module: null, kind: "final" };
  return unitsOf(pkg).find((u) => u.unit.id === id) || null;
}

// ------------------------------------------------------------------------------------------------ preferences
const PREFS_KEY = "nsa-prefs";
const SIZES = ["standard", "large", "larger"];

export function prefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
    return { size: SIZES.includes(p.size) ? p.size : "standard", rate: Number(p.rate) > 0 ? Number(p.rate) : 0.95 };
  } catch {
    return { size: "standard", rate: 0.95 };
  }
}

export function savePrefs(next) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...prefs(), ...next }));
  } catch {
    // Private browsing: preferences last for this page only.
  }
}

export function applyPrefs(root) {
  root.dataset.size = prefs().size;
}

/** Text size and read-aloud controls, for every learner. */
export function toolsBar(root, { size = true } = {}) {
  const bar = h("div", { class: "ac-tools", role: "group", "aria-label": "Display" });
  if (size) {
    const label = h("span", { class: "ac-tools-l", text: "Text size" });
    bar.append(label);
    for (const [s, t] of [["standard", "A"], ["large", "A+"], ["larger", "A++"]]) {
      // The size in effect, which may be a programme's default (Senior starts large) rather than a saved choice.
      const current = root.dataset.size || prefs().size;
      // The accessible name begins with the visible label (review of Dec 14, 2026), so "click A plus" works by voice.
      const b = h("button", { type: "button", class: `ac-tool ac-tool--${s}`, "aria-pressed": String(current === s) },
        h("span", { text: t }), h("span", { class: "vh", text: ` ${s} text` }));
      b.addEventListener("click", () => {
        savePrefs({ size: s });
        applyPrefs(root);
        bar.querySelectorAll(".ac-tool[aria-pressed]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
        announce(`Text size: ${s}.`);
      });
      bar.append(b);
    }
  }
  return bar;
}

// ------------------------------------------------------------------------------------------------ reading aloud
export function canSpeak() {
  return typeof window.speechSynthesis !== "undefined" && typeof window.SpeechSynthesisUtterance === "function";
}

let speakingButton = null;
let speakingGroup = null; // the controls reading now (sayControls), reset when anything stops the voice
export function stopSpeaking() {
  if (canSpeak()) window.speechSynthesis.cancel();
  if (speakingButton) {
    speakingButton.setAttribute("aria-pressed", "false");
    speakingButton.querySelector(".ac-say-t").textContent = speakingButton.dataset.label || "Read aloud";
    speakingButton = null;
  }
  if (speakingGroup) {
    const g = speakingGroup;
    speakingGroup = null;
    g.reset();
  }
}

// What a person can see, read aloud (review of Dec 14, 2026: "Try it" and "Check" had no read aloud in any lesson).
const SAY_SKIP = ".btn, button.ac-dot, .ac-act-foot, .ac-say-group, .ac-say, .ac-dots, .ac-quiz-nav, .ac-tools, .ac-stepper, script, style, [hidden], [aria-hidden='true'], .ac-noread";

/**
 * The text a person can see in `root` right now, in reading order: no buttons and nothing hidden, so it never reads an
 * answer, a feedback or a next step before the page shows it.
 */
export function visibleText(root) {
  const out = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || el.closest(SAY_SKIP) || !el.getClientRects().length) continue;
    const t = n.nodeValue.replace(/\s+/g, " ").trim();
    if (t) out.push(t);
  }
  return out.join(" ").replace(/\s+([,.;:!?])/g, "$1").trim();
}

/** Short pieces, so that long texts aren't cut off by browsers that stop a long utterance part-way. */
function pieces(text) {
  const out = [];
  for (const sentence of text.split(/(?<=[.!?:])\s+/)) {
    const last = out.length - 1;
    if (last >= 0 && out[last].length + sentence.length < 220) out[last] += ` ${sentence}`;
    else out.push(sentence);
  }
  return out.filter(Boolean);
}

/**
 * Read aloud, with Pause and Stop: reads what `getText()` returns at the moment it is pressed. "Read aloud" while it
 * reads starts again from the top. Where the device has no voices, a sentence says so and what to use instead.
 */
export function sayControls(getText, label = "Read aloud") {
  if (!canSpeak()) {
    return h("p", { class: "ac-say-none", text: "Read aloud isn\u2019t available in this browser. A screen reader, or your device\u2019s own spoken-content setting, can read this page." });
  }
  const play = h("button", { type: "button", class: "ac-say" }, icon("sound"), h("span", { class: "ac-say-t", text: label }));
  const pause = h("button", { type: "button", class: "ac-say ac-say--small", "aria-pressed": "false", disabled: true }, h("span", { text: "Pause" }));
  const stop = h("button", { type: "button", class: "ac-say ac-say--small", disabled: true }, h("span", { text: "Stop" }));
  const wrap = h("div", { class: "ac-say-group", role: "group", "aria-label": "Read aloud" }, play, pause, stop);
  const me = {
    reset() {
      play.querySelector(".ac-say-t").textContent = label;
      pause.disabled = true;
      stop.disabled = true;
      pause.setAttribute("aria-pressed", "false");
      pause.querySelector("span").textContent = "Pause";
    },
  };
  play.addEventListener("click", () => {
    stopSpeaking();
    const text = getText();
    if (!text) return;
    const list = pieces(text);
    speakingGroup = me;
    play.querySelector(".ac-say-t").textContent = "Start again";
    pause.disabled = false;
    stop.disabled = false;
    list.forEach((part, i) => {
      const u = new SpeechSynthesisUtterance(part);
      u.lang = "en-CA";
      u.rate = prefs().rate;
      if (i === list.length - 1) {
        u.onend = () => { if (speakingGroup === me) { speakingGroup = null; me.reset(); } };
      }
      u.onerror = () => { if (speakingGroup === me) { speakingGroup = null; me.reset(); } };
      window.speechSynthesis.speak(u);
    });
  });
  pause.addEventListener("click", () => {
    if (speakingGroup !== me) return;
    const paused = pause.getAttribute("aria-pressed") === "true";
    if (paused) window.speechSynthesis.resume();
    else window.speechSynthesis.pause();
    pause.setAttribute("aria-pressed", paused ? "false" : "true");
    pause.querySelector("span").textContent = paused ? "Pause" : "Resume";
  });
  stop.addEventListener("click", () => {
    stopSpeaking();
    play.focus();
  });
  return wrap;
}

/** A "Read aloud" button for some text, using the device's own voices. Hidden where the device has none. */
export function sayButton(getText, label = "Read aloud") {
  if (!canSpeak()) return null;
  const b = h("button", { type: "button", class: "ac-say", "aria-pressed": "false", "data-label": label }, icon("sound"), h("span", { class: "ac-say-t", text: label }));
  b.addEventListener("click", () => {
    if (speakingButton === b) {
      stopSpeaking();
      return;
    }
    stopSpeaking();
    const u = new SpeechSynthesisUtterance(getText());
    u.lang = "en-CA";
    u.rate = prefs().rate;
    u.onend = () => { if (speakingButton === b) stopSpeaking(); };
    u.onerror = u.onend;
    speakingButton = b;
    b.setAttribute("aria-pressed", "true");
    b.querySelector(".ac-say-t").textContent = "Stop reading";
    window.speechSynthesis.speak(u);
  });
  return b;
}

// ------------------------------------------------------------------------------------------------ files
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: filename, class: "vh" });
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Prints one element on its own (codes, a certificate). The rest of the page is hidden for printing. */
export function printOnly(node, { landscape = false } = {}) {
  const sheet = h("div", { class: `ac-print-sheet${landscape ? " ac-print-sheet--landscape" : ""}` }, node);
  document.body.append(sheet);
  document.documentElement.classList.add("ac-printing");
  if (landscape) document.documentElement.classList.add("ac-printing--landscape");
  const done = () => {
    document.documentElement.classList.remove("ac-printing", "ac-printing--landscape");
    sheet.remove();
    window.removeEventListener("afterprint", done);
  };
  window.addEventListener("afterprint", done);
  window.print();
  // Some browsers don't fire afterprint; tidy up anyway once printing has started.
  window.setTimeout(() => { if (sheet.isConnected) done(); }, 60000);
}

// ------------------------------------------------------------------------------------------------ dates
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
  "November", "December"];

export function longDate(iso) {
  if (!iso) return "";
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return "";
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

/** A moment (an ISO timestamp) as a date in this browser's time zone. A plain YYYY-MM-DD date is shown as it is. */
export function localDate(iso) {
  if (!iso) return "";
  const s = String(iso);
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? null : new Date(s);
  if (!d || Number.isNaN(d.getTime())) return longDate(s);
  const pad = (n) => String(n).padStart(2, "0");
  return longDate(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
}

/** The issue date printed on a certificate (set where the learner was when it was issued). */
export function issuedDate(c) {
  return c && c.issued_on ? longDate(c.issued_on) : localDate(c && c.issued_at);
}

export function percent(n) {
  if (n === null || n === undefined) return "";
  return `${Math.round(Number(n) * 10) / 10}%`;
}

// ------------------------------------------------------------------------------------------------ explore mode
// "Explore without saving": which units are finished, on this device only. No account and no personal information.
const EXPLORE_KEY = "nsa-explore";

export function exploreDone(tier) {
  try {
    const all = JSON.parse(localStorage.getItem(EXPLORE_KEY) || "{}");
    return new Set(Array.isArray(all[tier]) ? all[tier] : []);
  } catch {
    return new Set();
  }
}

export function exploreMark(tier, id) {
  try {
    const all = JSON.parse(localStorage.getItem(EXPLORE_KEY) || "{}");
    const set = new Set(Array.isArray(all[tier]) ? all[tier] : []);
    set.add(id);
    all[tier] = [...set];
    localStorage.setItem(EXPLORE_KEY, JSON.stringify(all));
  } catch {
    // Storage unavailable: progress lasts for this visit only.
  }
}

export function exploreClear(tier) {
  try {
    const all = JSON.parse(localStorage.getItem(EXPLORE_KEY) || "{}");
    delete all[tier];
    localStorage.setItem(EXPLORE_KEY, JSON.stringify(all));
  } catch {
    // Nothing to clear.
  }
}

/** Reads #a=1&b=2 into an object. Only opaque record ids and view names ever go in the address, never personal data. */
/** This browser's time zone (an IANA name such as America/Toronto). The server uses it only to date a certificate. */
export function timeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function hashParams() {
  const out = {};
  const raw = window.location.hash.replace(/^#/, "");
  for (const part of raw.split("&")) {
    if (!part) continue;
    const i = part.indexOf("=");
    const k = decodeURIComponent(i < 0 ? part : part.slice(0, i));
    out[k] = i < 0 ? "" : decodeURIComponent(part.slice(i + 1));
  }
  return out;
}

export function setHash(params, { replace = false } = {}) {
  const s = Object.entries(params).filter(([, v]) => v !== null && v !== undefined)
    .map(([k, v]) => (v === "" ? encodeURIComponent(k) : `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)).join("&");
  const url = `${window.location.pathname}${window.location.search}${s ? `#${s}` : ""}`;
  if (replace) window.history.replaceState(null, "", url);
  else window.history.pushState(null, "", url);
  window.dispatchEvent(new Event("ac:route"));
}
