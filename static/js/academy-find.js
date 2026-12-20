/**
 * AUTONUITY Academy: "Find my programme" (/academy/find/), the placement check (review of Dec 14, 2026; docs/25).
 * Ungraded and free: it runs in this page only, keeps nothing and sends nothing. The questions and the suggestion
 * come from academy-placement.js.
 */
import {
  announce, applyPrefs, art, button, clear, focusFirst, h, linkButton, notice, programmeIndex, sayControls, stopSpeaking,
  toolsBar, visibleText,
} from "./academy-common.js";
import { AGES, HELPERS, QUESTIONS, SETTINGS, SKILLS, newSeed, orderOptions, questionSet, recommend } from "./academy-placement.js";

const START = "/academy/start/";
// The configured fees (content/pricing.json), on this page only while enrolment is open (generator/academy_pages.py).
const PRICES = JSON.parse((document.getElementById("ac-pricing") || {}).textContent || "{}");
const usd = (cents) => `US$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const fee = (id) => ((PRICES.individual || []).find((x) => x.id === id) || {}).amount;
const PROGRAMME = (id) => `/academy/programmes/${encodeURIComponent(id)}/`;

/** A group of large choice cards with pictures (the lessons' own style), as one fieldset with a legend. */
function choices(name, legend, items, chosen, onPick, { hint = "", pics = true } = {}) {
  const fs = h("fieldset", { class: "ac-find-fs" }, h("legend", { class: "ac-find-legend", text: legend }));
  if (hint) fs.append(h("p", { class: "hint", text: hint }));
  const grid = h("div", { class: `ac-opts${pics ? " ac-opts--pics" : ""} ac-find-opts` });
  for (const it of items) {
    const input = h("input", { type: "radio", name, value: it.id, class: "ac-opt-in" });
    input.checked = chosen === it.id;
    input.addEventListener("change", () => onPick(it.id));
    grid.append(h("label", { class: "ac-opt" }, input, art(it.art, "ac-opt-art"), h("span", { class: "ac-opt-t", text: it.label || it.text })));
  }
  fs.append(grid);
  return fs;
}

function findApp(root) {
  applyPrefs(root);
  const P = programmeIndex();
  // One attempt: its answers, and the order its answers are shown in (new each attempt, the same through Back).
  // `only`: a learner who already holds a place asks where to begin in that programme (?programme=..., no answers).
  const asked = new URLSearchParams(window.location.search).get("programme");
  const only = asked && P[asked] ? asked : null;
  const state = { step: "who", age: null, helper: null, setting: null, answers: {}, qi: 0, seed: newSeed() };
  let first = true;

  const draw = () => {
    stopSpeaking();
    clear(root);
    const view = state.step === "result" ? resultView() : state.step === "q" ? questionView() : state.step === "setting" ? settingView() : whoView();
    root.append(view);
    if (!first) focusFirst(view);
    first = false;
  };
  const adult = () => state.age && !AGES.find((a) => a.id === state.age).minor;
  const asksSetting = () => adult() && !only;
  const total = () => (asksSetting() ? 2 : 1) + QUESTIONS[questionSet(state.age || "18-24")].length;

  function frame(stepNo, title, body, nav) {
    const v = h("div", { class: "ac-view ac-find" });
    const content = h("div", { class: "ac-find-body" }, ...body);
    v.append(h("p", { class: "ac-stepno", text: stepNo }), h("h2", { text: title }), sayControls(() => visibleText(content)), content);
    if (nav) v.append(nav);
    return v;
  }

  function whoView() {
    const err = h("p", { class: "error-msg", hidden: true });
    const next = button("Next", { type: "submit", arrow: true });
    const form = h("form", { class: "ac-find-form", novalidate: true },
      choices("age", "How old is the learner?", AGES, state.age, (v) => { state.age = v; err.hidden = true; },
        { hint: "Only an age range, to suggest where to begin. Nothing you choose here is saved or sent." }),
      choices("helper", "Who is answering?", HELPERS, state.helper, (v) => { state.helper = v; err.hidden = true; },
        { hint: "With an adult beside them, a young learner can listen with Read aloud, point to a picture or say an answer for the adult to choose." }),
      err, h("div", { class: "ac-row ac-find-go" }, next));
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      if (!state.age || !state.helper) {
        err.hidden = false;
        err.textContent = !state.age ? "Choose the learner’s age range to continue." : "Choose who is answering to continue.";
        form.querySelector(`input[name="${!state.age ? "age" : "helper"}"]`).focus();
        return;
      }
      state.qi = 0;
      state.step = asksSetting() ? "setting" : "q";
      draw();
    });
    return frame("Find my programme", "Who is learning?", [
      only ? h("p", { class: "ac-hint", text: `Checking where to begin in ${P[only].title}.` }) : null,
      h("p", { class: "lede ac-lede", text: "A few questions suggest a programme and where to begin. It takes about two minutes, it isn’t graded, and “I’m not sure” is always a good answer." }),
      form], null);
  }

  function settingView() {
    const err = h("p", { class: "error-msg", hidden: true });
    const back = button("Back", { kind: "ghost" });
    back.addEventListener("click", () => { state.step = "who"; draw(); });
    const next = button("Next", { type: "submit", arrow: true });
    const form = h("form", { class: "ac-find-form", novalidate: true },
      choices("setting", "Where do you most want to use AI well?", SETTINGS, state.setting, (v) => { state.setting = v; err.hidden = true; },
        { hint: "Each adult programme practises one setting, and any adult may choose any of them." }),
      err, h("div", { class: "ac-row ac-find-go" }, back, next));
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      if (!state.setting) {
        err.hidden = false;
        err.textContent = "Choose a setting, or “I’m not sure”, to continue.";
        form.querySelector("input[name=setting]").focus();
        return;
      }
      state.qi = 0;
      state.step = "q";
      draw();
    });
    return frame(`Step 2 of ${total()}`, "Where will you use it?", [form], null);
  }

  function questionView() {
    const set = questionSet(state.age);
    const qs = QUESTIONS[set];
    const q = qs[state.qi];
    const offset = asksSetting() ? 2 : 1;
    const err = h("p", { class: "error-msg", hidden: true });
    const back = button("Back", { kind: "ghost" });
    back.addEventListener("click", () => {
      if (state.qi > 0) state.qi -= 1;
      else state.step = asksSetting() ? "setting" : "who";
      draw();
    });
    const last = state.qi === qs.length - 1;
    const next = button(last ? "See my suggestion" : "Next question", { type: "submit", arrow: true });
    const ask = state.helper === "self" ? "" : set === "young" ? "Read it together, or use Read aloud. The learner chooses, by pointing, saying or tapping." : "";
    const form = h("form", { class: "ac-find-form", novalidate: true },
      choices(`q-${q.id}`, q.prompt, orderOptions(q, state.seed).map((o) => ({ ...o, label: o.text })),
        state.answers[q.id], (v) => { state.answers[q.id] = v; err.hidden = true; }, { hint: ask, pics: set === "young" }),
      err, h("div", { class: "ac-row ac-find-go" }, back, next));
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      if (!state.answers[q.id]) {
        err.hidden = false;
        err.textContent = "Choose an answer, or “I’m not sure”, to continue.";
        form.querySelector("input").focus();
        return;
      }
      if (last) state.step = "result";
      else state.qi += 1;
      draw();
    });
    return frame(`Step ${offset + state.qi + 1} of ${total()}`, `Question ${state.qi + 1} of ${qs.length}`, [form], null);
  }

  function resultView() {
    const r = recommend({ age: state.age, setting: state.setting || "unsure", answers: state.answers, programme: only }, P);
    const p = P[r.programme];
    const f = r.first;
    announce(`Suggested: ${p.title}. ${r.text}`);
    const again = button("Start again", { kind: "ghost" });
    again.addEventListener("click", () => {
      Object.assign(state, { step: "who", age: null, helper: null, setting: null, answers: {}, qi: 0, seed: newSeed() });
      draw();
    });
    const where = [f.module ? `Module ${f.module}` : "", f.kind === "practice" ? "a practice activity" : "a lesson",
      f.minutes ? `about ${f.minutes} minutes` : ""].filter(Boolean).join(" · ");
    const said = { shown: "shown in the check", practise: "practise this", unsure: "not sure yet" };
    const card = h("section", { class: `ac-find-pick ac-theme-${r.programme}`, "aria-labelledby": "ac-find-pick-h" },
      art(p.art, "ac-art ac-find-art"),
      h("p", { class: "eyebrow ac-eyebrow", text: only ? "Where to begin in" : "We suggest" }),
      h("h3", { id: "ac-find-pick-h", text: p.title }),
      h("p", { class: "ac-meta" }, h("span", { text: p.audience }), h("span", { text: p.duration }), h("span", { text: p.credential })),
      only ? null : h("p", { class: "ac-find-why", text: r.reason }));
    // The first activity: what to start with, what the learner showed, what it practises (Round 2 revised review).
    const start = h("section", { class: "ac-find-start", "aria-labelledby": "ac-find-start-h" },
      h("h3", { id: "ac-find-start-h", class: "ac-sub", text: "Your first activity" }),
      h("p", { class: "ac-find-first", text: r.text }),
      h("p", { class: "muted" }, h("strong", { text: f.title }), where ? ` · ${where}` : ""),
      h("ul", { class: "ac-list ac-find-skills", "aria-label": "Skills in the check" },
        ...SKILLS.filter((x) => r.skills[x.id]).map((x) => h("li", null, h("strong", { text: `${x.label}: ` }), said[r.skills[x.id]]))),
      h("p", null, r.remains, " Every start is part of the same programme fee."),
      r.basics ? h("p", { class: "ac-hint" }, "New to the words? ", h("a", { href: "/resources/start-here/", text: "Read the free AI basics guide" }), ", at your own pace.") : null);
    // Before any payment: the programme, the actual first activity, the conditions and the fee, from the configured prices.
    const standard = fee("standard");
    const firstName = `${f.name.charAt(0).toUpperCase()}${f.name.slice(1)}`;
    const order = h("section", { class: "ac-find-order", "aria-labelledby": "ac-find-order-h" },
      h("h3", { id: "ac-find-order-h", class: "ac-sub", text: "Before you enrol" }),
      h("dl", { class: "ac-dl" },
        h("dt", { text: "Programme" }), h("dd", { text: `${p.title} (${p.audience.toLowerCase()})` }),
        h("dt", { text: "First activity" }), h("dd", { text: `${firstName}: “${f.title}”${where ? ` (${where})` : ""}` }),
        h("dt", { text: "Included" }), h("dd", { text: "Every lesson and practice activity, the final check with free retakes, and the certificate." }),
        Number.isInteger(standard) ? h("dt", { text: "Fee" }) : null,
        Number.isInteger(standard) ? h("dd", { text: `${usd(standard)} once per learner, per programme. ${usd(fee("subsidized"))} with an approved subsidy. ${usd(fee("sponsored"))} with a sponsored or school place.`
          + (PRICES.commerce === "test" ? " Test mode: nothing is charged." : "") }) : null),
      r.minor ? notice("info", "A parent, legal guardian or school sets up the place.", "The learner never pays and never gives an email address. A school can give a code instead.") : null,
      h("div", { class: "ac-row" },
        linkButton(`Enrol in ${p.title}`, `${START}?programme=${encodeURIComponent(r.programme)}&from=check`),
        linkButton("About the programme", PROGRAMME(r.programme), { kind: "ghost" })),
      h("p", { class: "ac-hint", text: r.kind === "intro"
        ? "When your lessons open, the guided introduction is the first lesson."
        : `When your lessons open, choose ${f.name} under “Where to begin”.` }));
    const also = r.also.length ? h("section", { class: "ac-find-also", "aria-labelledby": "ac-find-also-h" },
      h("h3", { id: "ac-find-also-h", class: "ac-sub", text: r.minor ? "For more challenge" : "Also open to you" }),
      h("ul", { class: "ac-list" }, ...r.also.map((id) => h("li", null, h("a", { href: PROGRAMME(id), text: P[id].title }), ` (${P[id].audience.toLowerCase()}): ${P[id].summary}`)))) : null;
    const every = only ? null : h("section", { class: "ac-find-every", "aria-labelledby": "ac-find-every-h" },
      h("h3", { id: "ac-find-every-h", class: "ac-sub", text: "Every programme" }),
      h("p", { class: "ac-hint", text: "The suggestion is only a suggestion: anyone may choose any programme." }),
      h("ul", { class: "ac-list" }, ...Object.entries(P).map(([id, x]) => h("li", null, h("a", { href: PROGRAMME(id), text: x.title }), ` (${x.audience.toLowerCase()})`))));
    const routes = h("ul", { class: "ac-list ac-find-routes" },
      h("li", null, "Learning with a school, library or workplace? ", h("a", { href: "/academy/learn/?with=code", text: "Use a school code" }), "."),
      h("li", null, "Already enrolled? ", h("a", { href: "/academy/learn/", text: "Open my lessons" }), ", or ", h("a", { href: "/academy/learn/?with=key", text: "resume with my key" }), "."),
      h("li", null, "Not ready to enrol? ", h("a", { href: "/academy/north-star/simulator/", text: "Try the simulator" }), ", or ", h("a", { href: "/resources/start-here/", text: "read the free AI basics guide" }), "."));
    const v = frame("Your suggestion", "Here’s where to begin", [card, start, order, also, every, routes,
      h("p", { class: "ac-hint", text: "Nothing you chose here was saved or sent. This check isn’t graded, and it isn’t part of any certificate." })],
    h("div", { class: "ac-row" }, again));
    v.prepend(toolsBar(root));
    return v;
  }

  draw();
}

const root = document.querySelector("[data-academy-app]");
if (root && root.dataset.academyApp === "find") {
  try {
    findApp(root);
  } catch (err) {
    clear(root);
    root.append(notice("error", "Find my programme couldn’t start.", "Every programme is listed on the Academy page: anyone may choose any programme."));
    console.error(err);
  }
}
