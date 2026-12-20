/**
 * The free AI scam readiness check at /check/ (2027 implementation; docs/28, 28.4): one situation per screen.
 *
 * The page works without this script (generator/check.py): every situation as a native radio group, the safest step
 * behind a disclosure, a self-count and a reset button. This script shows the same situations one at a time, from
 * the data the page carries (#chk-data): feedback only after a choice is checked, Back that shows a checked choice
 * without counting it again, a review of the answers and a full reset ("Try again").
 *
 * Nothing is kept or sent. Answers live in this page's memory only: no storage, no cookies, no requests. Closing or
 * reloading the page clears them. The family offer appears only when the page's data includes it (the catalogue
 * enables it); there is no QR code.
 */

export const LETTERS = ["A", "B", "C"];

/** Fills {name} placeholders; unknown names stay as they are. */
export function fill(template, values) {
  return String(template).replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(values, k) ? String(values[k]) : m));
}

/** A fresh attempt: nothing picked, nothing checked. */
export function fresh(count, screen = "intro") {
  return { screen, i: 0, picked: Array(count).fill(null), answers: Array(count).fill(null) };
}

/** Picks a choice for situation i. A checked situation keeps its answer: picking again changes nothing. */
export function pick(state, i, letter) {
  if (state.answers[i] !== null || !LETTERS.includes(letter)) return state;
  const picked = state.picked.slice();
  picked[i] = letter;
  return { ...state, picked };
}

/** Checks the choice picked for situation i. Each situation counts once: a checked answer is never replaced. */
export function checkAnswer(state, i) {
  if (state.answers[i] !== null || state.picked[i] === null) return state;
  const answers = state.answers.slice();
  answers[i] = state.picked[i];
  return { ...state, answers };
}

/** One point for each situation whose checked answer is the safest step. */
export function score(answers, questions) {
  return questions.reduce((n, q, i) => n + (answers[i] === q.safest ? 1 : 0), 0);
}

/** The result band for a score (content/check.json, results.bands). */
export function band(n, bands) {
  return bands.find((b) => n >= b.min && n <= b.max) || null;
}

/** Whether every situation has a checked answer (the result shows only then). */
export function complete(state) {
  return state.answers.every((a) => a !== null);
}

// ------------------------------------------------------------------------------------------------ the page
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

function start(root, data) {
  const qs = data.questions;
  const n = qs.length;
  const ui = data.ui;
  let state = fresh(n);
  let first = true;

  const button = (label, kind, onclick, extra = {}) =>
    h("button", { type: "button", class: `btn btn-${kind}`, onclick, ...extra }, label);
  const cardLink = () => h("a", { class: "btn btn-primary", href: data.card.file }, data.results.card);
  const printButton = () => button(data.print.label, "ghost", () => window.print(), { "data-print": "" });
  const helpLink = () => h("p", { class: "chk-helplink" }, h("a", { href: "#check-help" }, ui.help_link));
  const optionText = (q, letter) => `${letter}. ${q.options[LETTERS.indexOf(letter)]}`;

  function go(next, focus = "[data-focus]") {
    state = { ...state, ...next };
    draw(focus);
  }

  function draw(focus = "[data-focus]") {
    const view = state.screen === "result" ? resultView() : state.screen === "review" ? reviewView()
      : state.screen === "q" ? questionView(state.i) : introView();
    root.replaceChildren(view);
    if (!first) {
      const target = view.querySelector(focus) || view.querySelector("[data-focus]");
      if (target) target.focus();
    }
    first = false;
  }

  function introView() {
    return h("div", { class: "chk-view chk-view--intro" },
      h("h2", { class: "chk-h", tabindex: "-1", "data-focus": "" }, ui.list_title),
      h("p", { class: "chk-how" }, data.how),
      h("p", { class: "chk-private" }, data.private),
      h("div", { class: "chk-actions" },
        button(data.start, "primary", () => go({ screen: "q", i: 0 })),
        printButton()));
  }

  function questionView(i) {
    const q = qs[i];
    const locked = state.answers[i] !== null;
    const chosen = locked ? state.answers[i] : state.picked[i];
    const headId = `chk-h-${i}`;
    const error = h("p", { class: "chk-error", id: `chk-err-${i}`, "aria-live": "polite" });
    const opts = LETTERS.map((letter, k) => {
      const input = h("input", {
        class: "chk-in", type: "radio", name: `chk-a${i}`, value: letter, autocomplete: "off",
        checked: chosen === letter, disabled: locked, "aria-describedby": locked ? null : error.id,
      });
      input.addEventListener("change", () => {
        state = pick(state, i, letter);
        error.textContent = "";
      });
      const tags = [];
      if (locked && letter === state.answers[i]) tags.push(h("span", { class: "chk-tag chk-tag--yours" }, ui.your_answer));
      if (locked && letter === q.safest) tags.push(h("span", { class: "chk-tag chk-tag--safest" }, data.safest_label));
      const cls = ["chk-opt", locked && letter === q.safest ? "is-safest" : "",
        locked && letter === state.answers[i] && letter !== q.safest ? "is-other" : ""].filter(Boolean).join(" ");
      return h("label", { class: cls }, input,
        h("span", { class: "chk-letter" }, letter, h("span", { class: "vh" }, ".")), " ",
        h("span", { class: "chk-opt-t" }, q.options[k]),
        tags.length ? h("span", { class: "chk-tags" }, tags) : null);
    });
    const fieldset = h("fieldset", { class: "chk-fs" },
      h("legend", { class: "chk-legend" },
        h("h2", { class: "chk-h chk-h--q", id: headId, tabindex: "-1", "data-focus": "" },
          h("span", { class: "chk-stepno" }, fill(ui.progress, { i: i + 1, n })), " ",
          h("span", { class: "chk-text" }, q.text))),
      h("p", { class: "chk-prompt" }, data.choose_prompt),
      h("div", { class: "chk-opts" }, opts));

    let feedback = null;
    if (locked) {
      const right = state.answers[i] === q.safest;
      feedback = h("div", { class: `chk-fb ${right ? "is-right" : "is-other"}`, tabindex: "-1", "data-feedback": "" },
        h("p", { class: "chk-fb-t" }, right ? data.your_choice_right
          : fill(data.your_choice_other, { letter: q.safest, text: q.options[LETTERS.indexOf(q.safest)] })),
        h("p", {}, q.why));
    }

    const nav = h("div", { class: "chk-nav" });
    if (i > 0) nav.append(button(ui.back, "ghost", () => go({ screen: "q", i: i - 1 }), { "data-back": "" }));
    if (!locked) {
      nav.append(button(ui.check, "primary", () => {
        if (state.picked[i] === null) {
          error.textContent = data.need_choice;
          const firstInput = fieldset.querySelector("input");
          if (firstInput) firstInput.focus();
          return;
        }
        state = checkAnswer(state, i);
        draw("[data-feedback]");
      }, { "data-check": "" }));
    } else if (i < n - 1) {
      nav.append(button(ui.next, "primary", () => go({ screen: "q", i: i + 1 }), { "data-next": "" }));
    } else {
      nav.append(button(ui.finish, "primary", () => go({ screen: "result" }), { "data-finish": "" }));
    }
    return h("div", { class: "chk-view chk-view--q", "data-question": String(i + 1) },
      fieldset, locked ? null : error, feedback, nav, helpLink());
  }

  function resultView() {
    if (!complete(state)) return questionView(state.answers.findIndex((a) => a === null));
    const total = score(state.answers, qs);
    const b = band(total, data.results.bands);
    const fam = data.family;
    return h("div", { class: "chk-view chk-view--result", "data-score": String(total) },
      h("h2", { class: "chk-h", tabindex: "-1", "data-focus": "" }, ui.result_title),
      h("p", { class: "chk-score" }, fill(data.results.score, { n: total })),
      b ? h("p", { class: "chk-band" }, b.text) : null,
      h("p", { class: "chk-note" }, data.results.practice_only),
      h("div", { class: "chk-actions" },
        cardLink(),
        button(data.results.review, "ghost", () => go({ screen: "review" }), { "data-review": "" }),
        button(data.results.retry, "ghost", () => { state = fresh(n, "q"); draw(); }, { "data-retry": "" })),
      h("p", { class: "chk-small" }, data.card.format),
      fam ? h("div", { class: "chk-family", "data-offer": fam.id, "data-offer-version": fam.version },
        h("h3", {}, fam.title), h("p", {}, fam.text), h("p", { class: "chk-price" }, fam.price),
        h("p", { class: "chk-small" }, fam.terms), h("p", {}, h("a", { class: "btn btn-ghost", href: fam.href }, fam.link))) : null,
      h("div", { class: "chk-actions" }, printButton()));
  }

  function reviewView() {
    const items = qs.map((q, i) => h("li", { class: "chk-review-item" },
      h("p", { class: "chk-stepno" }, fill(ui.progress, { i: i + 1, n })),
      h("h3", { class: "chk-review-t" }, q.text),
      h("p", {}, h("span", { class: "chk-why-l" }, `${ui.your_answer}: `), h("strong", {}, optionText(q, state.answers[i]))),
      h("p", {}, h("span", { class: "chk-why-l" }, `${data.safest_label}: `), h("strong", {}, optionText(q, q.safest))),
      h("p", {}, q.why)));
    return h("div", { class: "chk-view chk-view--review" },
      h("h2", { class: "chk-h", tabindex: "-1", "data-focus": "" }, ui.review_title),
      h("ol", { class: "chk-review" }, items),
      h("div", { class: "chk-actions" },
        button(ui.back_to_result, "primary", () => go({ screen: "result" }), { "data-result": "" }),
        button(data.results.retry, "ghost", () => { state = fresh(n, "q"); draw(); }, { "data-retry": "" })));
  }

  draw();
}

function boot() {
  const root = document.getElementById("chk-app");
  const form = document.getElementById("chk-all");
  const raw = document.getElementById("chk-data");
  if (!root || !form || !raw) return;
  let data;
  try {
    data = JSON.parse(raw.textContent);
  } catch (e) {
    return; // the page's own version stays
  }
  start(root, data);
  form.hidden = true;
  root.hidden = false;
}

if (typeof document !== "undefined") boot();
