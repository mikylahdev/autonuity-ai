/**
 * AUTONUITY Academy: the activity engine. Draws the eleven activity types of the curriculum format
 * (docs/19-autonuity-academy.md) in two modes:
 *   learn  lessons, practice and the Kids and Junior finals: feedback straight away, from the lesson's own answers,
 *          as often as the learner likes.
 *   test   graded assessments: only the learner's answer. Items come from the server without any keys, rationales or
 *          scenario qualities, and the server scores them.
 * Every activity is made of native buttons and form controls, so it works with a keyboard, a screen reader, touch and
 * a mouse, at any text size. Multiple choice is one activity among eleven, not the main one.
 *
 * renderActivity(activity, { mode, onDone, onChange, initial }) returns
 *   { el, value(), answered(), done() }
 * value() is the answer in the form the server scores (worker/academy/scoring.js).
 */
import { add, announce, art, clear, h, icon, plain, printOnly, said, sayButton, sayControls, stopSpeaking, uid } from "./academy-common.js";

const QUALITY = { best: "Best choice", ok: "Okay, but there was a safer choice", unsafe: "Unsafe choice" };
const ENDING = { good: "A good outcome", mixed: "A mixed outcome", bad: "A harmful outcome" };

export function renderActivity(a, opts = {}) {
  const o = { mode: "learn", onDone: () => {}, onChange: () => {}, uid: uid("act"), ...opts };
  const fn = RENDERERS[a.type];
  if (!fn) {
    return { el: h("p", { class: "muted", text: "This activity can\u2019t be shown here." }), value: () => null, answered: () => true, done: () => true };
  }
  const out = fn(a, o);
  out.el.classList.add("ac-act", `ac-act--${a.type}`);
  if (a.critical && o.mode === "learn") out.el.classList.add("ac-act--critical");
  return out;
}

// ------------------------------------------------------------------------------------------------ helpers
function feedbackBox() {
  return h("div", { class: "ac-fb", "aria-live": "polite" });
}

function setFeedback(box, kind, title, ...body) {
  clear(box);
  box.className = `ac-fb ac-fb--${kind}`;
  add(box, [h("p", { class: "ac-fb-t" }, icon(kind === "ok" ? "check" : kind === "bad" ? "cross" : "info"), h("strong", { text: title })), ...body]);
}

function markTag(ok, okText = "Correct", badText = "Not quite") {
  return h("span", { class: `ac-mark ${ok ? "ac-mark--ok" : "ac-mark--bad"}` }, icon(ok ? "check" : "cross"), h("span", { text: ok ? okText : badText }));
}

function promptEl(a, o, tag = "p") {
  return a.prompt ? h(tag, { class: "ac-prompt", id: `${o.uid}-p`, html: a.prompt }) : null;
}

function checkButton(text = "Check my answer") {
  return h("button", { type: "button", class: "btn btn-primary btn-sm ac-check", text });
}

/** A seeded shuffle, so a sequence starts in the same jumbled order each time, never already in the right order. */
function jumble(list, seed) {
  let s = 0;
  for (const ch of String(seed)) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  const rnd = () => {
    s = (s * 1103515245 + 12345) >>> 0;
    return s / 4294967296;
  };
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  if (out.every((x, i) => x === list[i]) && out.length > 1) out.push(out.shift());
  return out;
}

// ------------------------------------------------------------------------------------------------ story
function story(a, o) {
  let i = 0;
  let furthest = 0;
  let finished = false;
  const el = h("div");
  if (a.title) el.append(h("h3", { class: "ac-act-title", html: a.title }));
  const stage = h("div", { class: "ac-story-stage", "aria-live": "polite" });
  const count = h("p", { class: "ac-story-n" });
  const back = h("button", { type: "button", class: "btn btn-ghost btn-sm" }, icon("back"), h("span", { text: "Previous story page" }));
  const next = h("button", { type: "button", class: "btn btn-primary btn-sm" });
  const say = sayButton(() => plain(a.panels[i].text), "Read this page");
  const draw = () => {
    stopSpeaking();
    clear(stage);
    const p = a.panels[i];
    furthest = Math.max(furthest, i);
    stage.append(art(p.art, "ac-story-art"), h("p", { class: "ac-story-text", html: p.text }));
    count.textContent = `Story page ${i + 1} of ${a.panels.length}`;
    back.disabled = i === 0;
    clear(next);
    add(next, i === a.panels.length - 1 ? [h("span", { text: "Read the story again" })] : [h("span", { text: "Next story page" }), icon("arrow")]);
    if (i === a.panels.length - 1 && !finished) {
      finished = true;
      o.onDone();
    }
  };
  next.addEventListener("click", () => {
    i = i < a.panels.length - 1 ? i + 1 : 0;
    draw();
  });
  back.addEventListener("click", () => {
    if (i > 0) {
      i -= 1;
      draw();
    }
  });
  el.append(stage, h("div", { class: "ac-story-nav" }, back, count, next, say));
  draw();
  // story, pages, resumeAt and resume let the lesson point a learner who skipped ahead back to the first page not read
  // yet: "Return to story, page 2 of 5" (Round 2 revised review, Dec 15, 2026; docs/27).
  return {
    el, value: () => null, answered: () => true, done: () => finished,
    story: true,
    pages: a.panels.length,
    resumeAt: () => Math.min(furthest + 1, a.panels.length - 1) + 1,
    resume: () => {
      i = Math.min(furthest + 1, a.panels.length - 1);
      draw();
      next.focus();
    },
  };
}

// ------------------------------------------------------------------------------------------------ song
function song(a, o) {
  let finished = false;
  let ctx = null;
  let timers = [];
  let playing = false;
  const el = h("div");
  el.append(h("h3", { class: "ac-act-title", html: a.title || "A song" }));
  if (a.by) el.append(h("p", { class: "ac-song-by", html: a.by }));
  const lyrics = h("ol", { class: "ac-lyrics" }, ...a.lines.map((l) => h("li", { html: l.text })));
  const playLabel = h("span", { text: "Play the tune" });
  const play = h("button", { type: "button", class: "btn btn-primary btn-sm", "aria-pressed": "false" }, icon("sound"), playLabel);
  // Singing is one way to join in (review of Dec 14, 2026): listening, tapping the beat, signing or pointing count too.
  const ways = h("p", { class: "ac-song-ways", text: "Sing along, listen, tap the beat, sign or point to each line: any way counts." });
  const sang = h("button", { type: "button", class: "btn btn-ghost btn-sm", text: "We joined in" });
  const finish = () => {
    if (!finished) {
      finished = true;
      o.onDone();
    }
  };
  const stop = () => {
    playing = false;
    timers.forEach((t) => window.clearTimeout(t));
    timers = [];
    if (ctx) {
      ctx.close().catch(() => {});
      ctx = null;
    }
    lyrics.querySelectorAll("li").forEach((li) => li.classList.remove("is-on"));
    playLabel.textContent = "Play the tune";
    play.setAttribute("aria-pressed", "false");
  };
  const start = () => {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) {
      announce("This device can\u2019t play the tune. Say the words, tap them or sign them, any way you like!");
      return;
    }
    stopSpeaking();
    ctx = new AC();
    playing = true;
    playLabel.textContent = "Stop the tune";
    play.setAttribute("aria-pressed", "true");
    const beat = 60 / (Number(a.tempo) || 100);
    const t0 = ctx.currentTime + 0.15;
    let t = t0;
    const master = ctx.createGain();
    master.gain.value = 0.16;
    master.connect(ctx.destination);
    const lis = lyrics.querySelectorAll("li");
    a.lines.forEach((line, k) => {
      const at = (t - t0) * 1000;
      timers.push(window.setTimeout(() => lis.forEach((x, n) => x.classList.toggle("is-on", n === k)), at));
      for (const [midi, beats] of line.notes) {
        const dur = Number(beats) * beat;
        if (midi && midi > 0) {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = "triangle";
          osc.frequency.value = 440 * 2 ** ((midi - 69) / 12);
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(1, t + 0.02);
          g.gain.setValueAtTime(1, t + dur * 0.7);
          g.gain.linearRampToValueAtTime(0, t + dur * 0.95);
          osc.connect(g);
          g.connect(master);
          osc.start(t);
          osc.stop(t + dur);
        }
        t += dur;
      }
      t += beat * 0.5;
    });
    timers.push(window.setTimeout(() => {
      stop();
      finish();
      announce("The song is finished.");
    }, (t - t0) * 1000 + 300));
  };
  play.addEventListener("click", () => (playing ? stop() : start()));
  sang.addEventListener("click", () => {
    finish();
    sang.textContent = "Well done!";
    announce("Well done for joining in!");
  });
  el.append(lyrics, ways, h("div", { class: "ac-act-foot" }, play, sang));
  return { el, value: () => null, answered: () => true, done: () => finished };
}

// ------------------------------------------------------------------------------------------------ choice
function choice(a, o) {
  const multi = Boolean(a.multi);
  const pics = a.layout === "pictures";
  const name = `${o.uid}-o`;
  const el = h("div");
  const fs = h("fieldset", { class: "ac-fs" }, h("legend", { class: "ac-prompt", html: a.prompt }));
  if (multi) fs.append(h("p", { class: "ac-hint", text: "Choose every answer that fits." }));
  const grid = h("div", { class: `ac-opts${pics ? " ac-opts--pics" : ""}` });
  let finished = false;
  let tries = 0;
  const box = feedbackBox();
  // In lessons the options come in a stable order of their own, so the right answer isn't always in the same place.
  // An assessment keeps the order the server chose for that attempt.
  const options = o.mode === "learn" ? jumble(a.options, `${a.options.map((x) => x.id).join("")}|${plain(a.prompt || "")}`) : a.options;
  const rows = options.map((opt) => {
    const input = h("input", { type: multi ? "checkbox" : "radio", name, value: opt.id, class: "ac-opt-in" });
    const fb = h("span", { class: "ac-opt-fb" });
    const label = h("label", { class: "ac-opt" }, input, art(opt.art, "ac-opt-art"), h("span", { class: "ac-opt-t", html: opt.text }), fb);
    input.addEventListener("change", () => {
      if (o.mode === "learn") resetMarks();
      o.onChange();
    });
    grid.append(label);
    return { opt, input, label, fb };
  });
  function resetMarks() {
    for (const r of rows) {
      r.label.classList.remove("is-right", "is-wrong", "is-missed");
      clear(r.fb);
    }
    clear(box);
    box.className = "ac-fb";
  }
  if (o.initial !== undefined && o.initial !== null) {
    const given = new Set([o.initial].flat().map(String));
    for (const r of rows) r.input.checked = given.has(r.opt.id);
  }
  fs.append(grid);
  el.append(fs);
  const chosen = () => rows.filter((r) => r.input.checked).map((r) => r.opt.id);
  if (o.mode === "learn") {
    const check = checkButton();
    check.addEventListener("click", () => {
      const ids = chosen();
      if (!ids.length) {
        setFeedback(box, "info", multi ? "Choose at least one answer first." : "Choose an answer first.");
        return;
      }
      resetMarks();
      tries += 1;
      let wrong = 0;
      let missing = 0;
      for (const r of rows) {
        if (r.input.checked) {
          r.label.classList.add(r.opt.correct ? "is-right" : "is-wrong");
          add(r.fb, [markTag(r.opt.correct), r.opt.feedback ? h("span", { html: ` ${r.opt.feedback}` }) : null]);
          if (!r.opt.correct) wrong += 1;
        } else if (r.opt.correct) missing += 1;
      }
      const why = a.why ? h("p", { html: a.why }) : null;
      if (!wrong && !missing) {
        setFeedback(box, "ok", multi ? "You found them all." : "That\u2019s right.", why);
        announce(multi ? "Correct. You found them all." : "Correct.");
      } else if (!wrong) {
        setFeedback(box, "info", `Good so far. ${missing === 1 ? "There\u2019s one more" : `There are ${missing} more`} to find.`);
        announce("Good so far. There are more to find.");
      } else {
        const reveal = tries >= 2;
        if (reveal) {
          for (const r of rows) {
            if (r.opt.correct && !r.input.checked) {
              r.label.classList.add("is-missed");
              add(r.fb, [h("span", { class: "ac-mark ac-mark--ok" }, icon("check"), h("span", { text: "The answer" })),
                r.opt.feedback ? h("span", { html: ` ${r.opt.feedback}` }) : null]);
            }
          }
        }
        setFeedback(box, "bad", reveal ? "Not quite. The answer is marked." : "Not quite. Read the feedback, then try again.", reveal ? why : null);
        announce("Not quite. Read the feedback.");
      }
      if (!finished) {
        finished = true;
        o.onDone();
      }
    });
    el.append(h("div", { class: "ac-act-foot" }, check), box);
  }
  return {
    el,
    value: () => (multi ? chosen() : (chosen()[0] ?? null)),
    answered: () => chosen().length > 0,
    done: () => finished,
  };
}

// ------------------------------------------------------------------------------------------------ sort, permissions, queue
function lines(a, o) {
  const cats = a.categories || a.settings || [];
  const el = h("div");
  el.append(promptEl(a, o));
  if (a.agent) el.append(h("p", { class: "ac-agent" }, h("span", { class: "ac-agent-dot", "aria-hidden": "true" }),
    h("span", { text: a.type === "queue" ? "Actions requested by " : "Access requested by " }), h("strong", { html: a.agent })));
  if (a.sources && a.sources.length) {
    el.append(h("div", { class: "ac-sources" },
      h("p", { class: "ac-sources-h", text: a.sources.length === 1 ? "A source to check against" : "Sources to check against" }),
      ...a.sources.map((s) => h("figure", { class: "ac-source" }, h("figcaption", { html: s.title }), h("p", { html: s.text })))));
  }
  const list = h("ol", { class: `ac-lines ac-lines--${a.type}` });
  let finished = false;
  let tries = 0;
  const box = feedbackBox();
  const rows = a.items.map((it, i) => {
    const name = `${o.uid}-l${i}`;
    const textId = `${name}-t`;
    const fb = h("div", { class: "ac-line-fb" });
    const group = h("div", { class: `ac-seg ac-seg--${cats.length}`, role: "radiogroup", "aria-labelledby": textId });
    const row = h("li", { class: "ac-line" });
    const inputs = cats.map((c) => {
      const input = h("input", { type: "radio", name, value: c.id, class: "ac-seg-in" });
      const lab = h("label", { class: "ac-seg-opt" }, input, art(c.art, "ac-seg-art"), h("span", { html: c.label }));
      input.addEventListener("change", () => {
        row.classList.remove("is-right", "is-wrong");
        clear(fb);
        o.onChange();
      });
      group.append(lab);
      return input;
    });
    if (o.initial && typeof o.initial === "object" && o.initial[it.id]) {
      const pick = inputs.find((x) => x.value === String(o.initial[it.id]));
      if (pick) pick.checked = true;
    }
    add(row, [h("div", { class: "ac-line-text", id: textId }, art(it.art, "ac-line-art"), h("span", { html: it.text })), group, fb]);
    list.append(row);
    return { it, inputs, row, fb };
  });
  el.append(list);
  const picked = (r) => {
    const c = r.inputs.find((x) => x.checked);
    return c ? c.value : null;
  };
  const value = () => {
    const out = {};
    for (const r of rows) {
      const v = picked(r);
      if (v !== null) out[r.it.id] = v;
    }
    return out;
  };
  const labelOf = (id) => {
    const c = cats.find((x) => x.id === id);
    return c ? plain(c.label) : id;
  };
  if (o.mode === "learn") {
    const check = checkButton();
    check.addEventListener("click", () => {
      const left = rows.filter((r) => picked(r) === null).length;
      if (left) {
        setFeedback(box, "info", `Choose for every line first (${left} to go).`);
        return;
      }
      tries += 1;
      let right = 0;
      for (const r of rows) {
        const ok = r.it.answer.includes(picked(r));
        if (ok) right += 1;
        r.row.classList.remove("is-right", "is-wrong");
        r.row.classList.add(ok ? "is-right" : "is-wrong");
        clear(r.fb);
        add(r.fb, [markTag(ok),
          r.it.critical ? h("span", { class: "ac-crit", text: "Safety-critical" }) : null,
          r.it.feedback ? h("span", { html: ` ${r.it.feedback}` }) : null,
          !ok && tries >= 2 ? h("span", { class: "ac-best", text: ` Best answer: ${r.it.answer.map(labelOf).join(" or ")}.` }) : null]);
      }
      const all = right === rows.length;
      setFeedback(box, all ? "ok" : "bad", all ? `All ${rows.length} right.` : `${right} of ${rows.length} right. Change the ones marked \u201CNot quite\u201D and check again.`);
      announce(all ? "All right." : `${right} of ${rows.length} right.`);
      if (!finished) {
        finished = true;
        o.onDone();
      }
    });
    el.append(h("div", { class: "ac-act-foot" }, check), box);
  }
  return { el, value, answered: () => rows.every((r) => picked(r) !== null), done: () => finished };
}

// ------------------------------------------------------------------------------------------------ inspect
function inspect(a, o) {
  const el = h("div");
  el.append(promptEl(a, o));
  const flagLabel = a.flag_label || "Flag this";
  let finished = false;
  const box = feedbackBox();
  const rows = [];
  const given = new Set(Array.isArray(o.initial) ? o.initial.map(String) : []);
  const toggle = (it) => {
    const b = h("button", { type: "button", class: "ac-flag", "aria-pressed": String(given.has(it.id)) },
      icon("flag"), h("span", { text: flagLabel }), h("span", { class: "vh", text: `: ${plain(it.cells.join(" "))}` }));
    return b;
  };
  const tabular = a.view === "table" || a.view === "log";
  if (tabular) {
    const cols = a.columns && a.columns.length ? a.columns : a.items[0].cells.map((_, i) => `Column ${i + 1}`);
    const tbody = h("tbody");
    const table = h("table", { class: `ac-table ac-table--${a.view}` },
      h("thead", null, h("tr", null, ...cols.map((c) => h("th", { scope: "col", html: c })), h("th", { scope: "col", text: flagLabel }))),
      tbody);
    for (const it of a.items) {
      const btn = toggle(it);
      const fb = h("div", { class: "ac-row-fb" });
      const tr = h("tr", { class: "ac-irow" }, ...it.cells.map((c, i) => (i === 0 ? h("th", { scope: "row", html: c }) : h("td", { html: c }))),
        h("td", { class: "ac-flag-cell" }, btn, fb));
      rows.push({ it, btn, fb, row: tr });
      tbody.append(tr);
    }
    el.append(h("div", { class: "ac-table-wrap", tabindex: "0", role: "region", "aria-label": "Scrollable table" }, table));
  } else {
    const ul = h("ul", { class: "ac-ilist" });
    for (const it of a.items) {
      const btn = toggle(it);
      const fb = h("div", { class: "ac-row-fb" });
      const li = h("li", { class: "ac-irow" }, h("div", { class: "ac-irow-t", html: it.cells.join(" \u00B7 ") }), btn, fb);
      rows.push({ it, btn, fb, row: li });
      ul.append(li);
    }
    el.append(ul);
  }
  for (const r of rows) {
    r.row.classList.toggle("is-flagged", given.has(r.it.id));
    r.btn.addEventListener("click", () => {
      const on = r.btn.getAttribute("aria-pressed") !== "true";
      r.btn.setAttribute("aria-pressed", String(on));
      r.row.classList.toggle("is-flagged", on);
      r.row.classList.remove("is-right", "is-wrong");
      clear(r.fb);
      o.onChange();
    });
  }
  const flagged = () => rows.filter((r) => r.btn.getAttribute("aria-pressed") === "true").map((r) => r.it.id);
  if (o.mode === "learn") {
    const check = checkButton("Check what I flagged");
    check.addEventListener("click", () => {
      const set = new Set(flagged());
      const problems = rows.filter((r) => r.it.flag).length;
      let found = 0;
      let extra = 0;
      for (const r of rows) {
        const chose = set.has(r.it.id);
        const ok = chose === Boolean(r.it.flag);
        if (chose && r.it.flag) found += 1;
        if (chose && !r.it.flag) extra += 1;
        r.row.classList.remove("is-right", "is-wrong");
        r.row.classList.add(ok ? "is-right" : "is-wrong");
        clear(r.fb);
        const head = r.it.flag ? (chose ? "Found it" : "Missed: this one is a problem") : (chose ? "This one is fine" : "Fine");
        add(r.fb, [h("span", { class: `ac-mark ${ok ? "ac-mark--ok" : "ac-mark--bad"}` }, icon(ok ? "check" : "cross"), h("span", { text: head })),
          r.it.critical ? h("span", { class: "ac-crit", text: "Safety-critical" }) : null,
          r.it.feedback ? h("span", { html: ` ${r.it.feedback}` }) : null]);
      }
      const all = found === problems && !extra;
      setFeedback(box, all ? "ok" : "bad",
        all ? `You found all ${problems}, and flagged nothing that was fine.`
          : `You found ${found} of ${problems}${extra ? `, and flagged ${extra} that ${extra === 1 ? "was" : "were"} fine` : ""}. Read the notes, then try again if you like.`);
      announce(all ? "You found them all." : `You found ${found} of ${problems}.`);
      if (!finished) {
        finished = true;
        o.onDone();
      }
    });
    el.append(h("div", { class: "ac-act-foot" }, check), box);
  }
  return { el, value: flagged, answered: () => true, done: () => finished };
}

// ------------------------------------------------------------------------------------------------ sequence
function sequence(a, o) {
  const byId = new Map(a.steps.map((s) => [s.id, s]));
  let order = o.mode === "learn" ? jumble(a.steps, o.uid + a.steps.map((s) => s.id).join("")) : a.steps.slice();
  if (Array.isArray(o.initial) && o.initial.length === a.steps.length && o.initial.every((id) => byId.has(id))) {
    order = o.initial.map((id) => byId.get(id));
  }
  let finished = false;
  let tries = 0;
  const el = h("div");
  el.append(promptEl(a, o));
  el.append(h("p", { class: "ac-hint", text: "Use the arrow buttons to move each step up or down." }));
  const ol = h("ol", { class: "ac-seq" });
  const box = feedbackBox();
  const marks = new Map();
  const draw = (focusId, dir) => {
    clear(ol);
    order.forEach((s, i) => {
      const up = h("button", { type: "button", class: "ac-move", "aria-label": `Move up: ${plain(s.text)}`, disabled: i === 0 }, icon("up"));
      const down = h("button", { type: "button", class: "ac-move", "aria-label": `Move down: ${plain(s.text)}`, disabled: i === order.length - 1 }, icon("down"));
      up.addEventListener("click", () => move(i, -1, s.id, "up"));
      down.addEventListener("click", () => move(i, 1, s.id, "down"));
      const m = marks.get(i);
      const li = h("li", { class: `ac-seq-i${m ? (m.ok ? " is-right" : " is-wrong") : ""}` },
        h("span", { class: "ac-seq-n", "aria-hidden": "true", text: String(i + 1) }),
        h("span", { class: "ac-seq-t", html: s.text }),
        h("span", { class: "ac-seq-b" }, up, down),
        m ? h("div", { class: "ac-seq-fb" }, markTag(m.ok, "In the right place", "Not here")) : null);
      ol.append(li);
      if (focusId === s.id) {
        const target = dir === "up" ? (i === 0 ? down : up) : (i === order.length - 1 ? up : down);
        window.requestAnimationFrame(() => target.focus());
      }
    });
  };
  const move = (i, d, id, dir) => {
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    marks.clear();
    clear(box);
    box.className = "ac-fb";
    draw(id, dir);
    announce(`Moved to position ${j + 1} of ${order.length}.`);
    o.onChange();
  };
  draw();
  el.append(ol);
  if (o.mode === "learn") {
    const check = checkButton("Check the order");
    check.addEventListener("click", () => {
      tries += 1;
      marks.clear();
      let right = 0;
      order.forEach((s, i) => {
        const ok = a.steps[i].id === s.id;
        if (ok) right += 1;
        marks.set(i, { ok });
      });
      draw();
      const all = right === order.length;
      const reveal = all || tries >= 2;
      const notes = reveal ? h("ol", { class: "ac-seq-key" }, ...a.steps.map((s) => h("li", null, h("span", { html: s.text }),
        s.note ? h("span", { class: "muted", html: ` ${s.note}` }) : null))) : null;
      setFeedback(box, all ? "ok" : "bad", all ? "That\u2019s the right order." : reveal ? `${right} of ${order.length} in the right place. Here\u2019s the right order:` : `${right} of ${order.length} in the right place. Try moving the others.`,
        reveal && a.explain ? h("p", { html: a.explain }) : null, notes);
      announce(all ? "That\u2019s the right order." : `${right} of ${order.length} in the right place.`);
      if (!finished) {
        finished = true;
        o.onDone();
      }
    });
    el.append(h("div", { class: "ac-act-foot" }, check), box);
  }
  return { el, value: () => order.map((s) => s.id), answered: () => true, done: () => finished };
}

// ------------------------------------------------------------------------------------------------ reflect
function reflect(a, o) {
  let finished = false;
  const id = `${o.uid}-r`;
  const el = h("div");
  const ta = h("textarea", { class: "textarea ac-reflect", id, maxlength: "2000", "aria-describedby": `${id}-n` });
  const box = feedbackBox();
  const done = h("button", { type: "button", class: "btn btn-primary btn-sm", text: "I\u2019ve thought about it" });
  done.addEventListener("click", () => {
    setFeedback(box, "ok", "Thank you for thinking it through.", a.hint ? h("p", null, h("strong", { text: "Something to think about: " }), h("span", { html: a.hint })) : null);
    if (!finished) {
      finished = true;
      o.onDone();
    }
  });
  el.append(h("label", { class: "ac-prompt", for: id, html: a.prompt }),
    h("p", { class: "ac-hint", id: `${id}-n`, text: "Write it here, or say it out loud. What you write stays in this browser tab: it isn\u2019t saved or sent." }),
    ta, h("div", { class: "ac-act-foot" }, done), box);
  return { el, value: () => null, answered: () => true, done: () => finished };
}

// ------------------------------------------------------------------------------------------------ checklist
function checklist(a, o) {
  let finished = false;
  const suggested = a.items.some((i) => i.recommended);
  const el = h("div");
  const fs = h("fieldset", { class: "ac-fs" }, h("legend", { class: "ac-prompt", html: a.prompt }));
  const list = h("div", { class: "ac-checklist" });
  const rows = a.items.map((it) => {
    const input = h("input", { type: "checkbox", value: it.id });
    const tag = h("span", { class: "ac-tag" });
    const label = h("label", { class: "choice ac-check-i" }, input, h("span", null, h("span", { html: it.text }), tag));
    list.append(label);
    return { it, input, label, tag };
  });
  fs.append(list);
  el.append(fs);
  const box = feedbackBox();
  const btn = checkButton(suggested ? "Show what we suggest" : "Done");
  const large = h("button", { type: "button", class: "btn btn-ghost btn-sm" }, h("span", { text: "Print it in large print" }));
  large.addEventListener("click", () => {
    printOnly(h("div", { class: "ac-print-large" }, h("p", { class: "ac-print-large-t", html: a.prompt }),
      h("ul", null, ...rows.map((r) => h("li", null, h("span", { class: "ac-print-box", "aria-hidden": "true", text: r.input.checked ? "\u2611" : "\u2610" }),
        h("span", { html: r.it.text }))))));
  });
  btn.addEventListener("click", () => {
    const chosen = rows.filter((r) => r.input.checked).length;
    if (suggested) {
      const rec = rows.filter((r) => r.it.recommended);
      for (const r of rows) {
        clear(r.tag);
        r.label.classList.toggle("is-suggested", Boolean(r.it.recommended));
        if (r.it.recommended) add(r.tag, [said(", "), icon("star"), h("span", { text: "Suggested" })]);
      }
      const got = rec.filter((r) => r.input.checked).length;
      setFeedback(box, got === rec.length ? "ok" : "info", got === rec.length ? "You chose every suggested habit." : `We suggest the ${rec.length} starred items. You chose ${got} of them.`);
    } else {
      setFeedback(box, "ok", chosen ? `You chose ${chosen}. Keep this list in mind.` : "Thank you. Come back to this list any time.");
    }
    if (!finished) {
      finished = true;
      o.onDone();
    }
  });
  el.append(h("div", { class: "ac-act-foot" }, btn, large), box);
  return { el, value: () => null, answered: () => true, done: () => finished };
}

// ------------------------------------------------------------------------------------------------ scenario
function scenario(a, o) {
  const view = a.view || "plain";
  const el = h("div", { class: `ac-scn ac-scn--${view}` });
  if (a.title) el.append(h("h3", { class: "ac-act-title", html: a.title }));
  if (a.intro) el.append(h("div", { class: "ac-scn-intro", html: a.intro }));
  const stage = h("div", { class: "ac-scn-stage" });
  el.append(stage);
  let node = a.start;
  let path = [];
  let ended = false;
  let finished = false;
  if (Array.isArray(o.initial) && o.initial.length) {
    // Restore a saved path if it still follows the scenario.
    let at = a.start;
    const ok = o.initial.every((step) => {
      const n = a.nodes[at];
      const c = n && !n.end && step && step.node === at ? (n.choices || []).find((x) => x.id === step.choice) : null;
      if (!c) return false;
      at = c.next;
      return true;
    });
    if (ok) {
      path = o.initial.map((s) => ({ node: s.node, choice: s.choice }));
      node = at;
    }
  }
  const context = (n) => {
    const box = h("div", { class: "ac-scn-ctx" });
    if (n.art && n.art.length) box.append(art(n.art, "ac-scn-art"));
    for (const s of n.situation || []) box.append(h("p", { html: s }));
    if (n.say && n.say.length) {
      if (view === "call") {
        box.append(h("div", { class: "ac-call" },
          h("p", { class: "ac-call-h" }, icon("sound"), h("span", { text: "Phone call (fictional)" })),
          h("p", { class: "ac-call-tr", text: "Transcript" }),
          ...n.say.map((s) => h("p", { class: "ac-call-line" }, h("strong", { html: s.who }), h("span", { html: s.text })))));
      } else {
        box.append(h("div", { class: "ac-chat" }, ...n.say.map((s) => h("div", { class: `ac-bubble${/^(you|me)$/i.test(plain(s.who)) ? " ac-bubble--me" : ""}` },
          h("p", { class: "ac-bubble-who", html: s.who }), h("p", { html: s.text })))));
      }
    }
    if (n.log && n.log.length) {
      box.append(h("div", { class: "ac-table-wrap", tabindex: "0", role: "region", "aria-label": "Activity log" },
        h("table", { class: "ac-table ac-table--log" },
          h("thead", null, h("tr", null, h("th", { scope: "col", text: "Time" }), h("th", { scope: "col", text: "Who" }), h("th", { scope: "col", text: "What happened" }))),
          h("tbody", null, ...n.log.map((l) => h("tr", null, h("td", { html: l.time }), h("td", { html: l.actor }), h("td", { html: l.text })))))));
    }
    return box;
  };
  const focusStage = () => {
    const q = stage.querySelector(".ac-scn-q, .ac-ending-t");
    if (q) {
      q.setAttribute("tabindex", "-1");
      q.focus({ preventScroll: false });
    }
  };
  const restart = () => {
    node = a.start;
    path = [];
    ended = false;
    o.onChange();
    draw();
    focusStage();
  };
  const choose = (c, btn, group) => {
    path.push({ node, choice: c.id });
    if (o.mode === "test") {
      node = c.next;
      o.onChange();
      draw();
      focusStage();
      return;
    }
    group.querySelectorAll("button").forEach((b) => { b.disabled = true; });
    btn.classList.add(`is-${c.quality}`);
    const kind = c.quality === "best" ? "ok" : c.quality === "unsafe" ? "bad" : "info";
    const fb = h("div", { class: `ac-fb ac-fb--${kind}`, role: "status" },
      h("p", { class: "ac-fb-t" }, icon(kind === "ok" ? "check" : kind === "bad" ? "cross" : "info"), h("strong", { text: QUALITY[c.quality] || "Your choice" })),
      c.feedback ? h("p", { html: c.feedback }) : null);
    const go = h("button", { type: "button", class: "btn btn-primary btn-sm" }, h("span", { text: "Continue" }), icon("arrow"));
    go.addEventListener("click", () => {
      node = c.next;
      draw();
      focusStage();
    });
    stage.append(fb, h("div", { class: "ac-act-foot" }, go));
    go.focus();
  };
  const draw = () => {
    clear(stage);
    const n = a.nodes[node];
    if (!n) return;
    if (n.end) {
      ended = true;
      if (o.mode === "learn") {
        stage.append(h("div", { class: `ac-ending ac-ending--${n.end}` },
          h("p", { class: "ac-ending-t" }, h("strong", { text: ENDING[n.end] || "The end" })),
          n.outcome ? h("p", { html: n.outcome }) : null,
          n.debrief ? h("p", { class: "ac-debrief" }, h("strong", { text: "What to remember: " }), h("span", { html: n.debrief })) : null));
        if (!finished) {
          finished = true;
          o.onDone();
        }
      } else {
        stage.append(h("div", { class: "ac-ending" }, h("p", { class: "ac-ending-t" }, h("strong", { text: "You\u2019ve reached the end of this scenario." })),
          h("p", { class: "muted", text: "Your choices are saved for this attempt. You can start the scenario again before you submit." })));
      }
      const again = h("button", { type: "button", class: "btn btn-ghost btn-sm", text: o.mode === "learn" ? "Try a different path" : "Start the scenario again" });
      again.addEventListener("click", restart);
      stage.append(h("div", { class: "ac-act-foot" }, again));
      o.onChange();
      return;
    }
    ended = false;
    stage.append(context(n));
    const qid = uid("q");
    stage.append(h("p", { class: "ac-scn-q", id: qid, html: n.question }));
    const group = h("div", { class: "ac-scn-choices", role: "group", "aria-labelledby": qid });
    n.choices.forEach((c, i) => {
      const b = h("button", { type: "button", class: "ac-scn-choice" },
        h("span", { class: "ac-scn-k", "aria-hidden": "true", text: String.fromCharCode(65 + i) }), h("span", { html: c.text }));
      b.addEventListener("click", () => choose(c, b, group));
      group.append(b);
    });
    stage.append(group);
    // A call can be heard, not only read (review of Dec 14, 2026): the caller's words, the question and every choice,
    // with Pause, Stop and Start again to replay it. The lines on screen are its transcript.
    const call = view === "call" ? stage.querySelector(".ac-call-h") : null;
    if (call) {
      const text = () => [...(n.situation || []).map(plain), ...(n.say || []).map((s) => `${plain(s.who)} says: ${plain(s.text)}`),
        plain(n.question || ""), ...n.choices.map((c, i) => `Choice ${String.fromCharCode(65 + i)}: ${plain(c.text)}`)].join(" ");
      call.after(sayControls(text, "Listen to the call"));
    }
    if (o.mode === "test" && path.length) {
      const back = h("button", { type: "button", class: "btn btn-ghost btn-sm" }, icon("back"), h("span", { text: "Change my last choice" }));
      back.addEventListener("click", () => {
        const last = path.pop();
        node = last.node;
        o.onChange();
        draw();
        focusStage();
      });
      stage.append(h("div", { class: "ac-act-foot" }, back));
    }
  };
  draw();
  return {
    el,
    value: () => (ended ? path.map((s) => ({ ...s })) : []),
    answered: () => ended,
    done: () => finished,
  };
}

const RENDERERS = { story, song, choice, sort: lines, permissions: lines, queue: lines, inspect, sequence, reflect, checklist, scenario };

// ------------------------------------------------------------------------------------------------ results
/** One scored item, as the server returned it after an attempt: what was chosen, the answer and why. */
export function renderResult(item, r, heading) {
  const status = r.correct ? "Correct" : r.points > 0 ? `Partly right (${Math.round(r.points * 100)}%)` : "Not right";
  const wrap = h("article", { class: `ac-res ${r.correct ? "is-right" : r.points > 0 ? "is-part" : "is-wrong"}` });
  wrap.append(h("header", { class: "ac-res-h" },
    h("h3", { text: heading }),
    h("span", { class: `ac-mark ${r.correct ? "ac-mark--ok" : "ac-mark--bad"}` }, icon(r.correct ? "check" : "cross"), h("span", { text: status })),
    r.critical ? h("span", { class: `ac-crit${r.critical_ok ? " ac-crit--ok" : ""}`, text: r.critical_ok ? "Critical: safe" : "Critical: missed" }) : null));
  if (item && (item.prompt || item.title)) wrap.append(h("p", { class: "ac-res-q", html: item.prompt || item.title }));
  if (item && item.intro) {
    wrap.append(h("details", { class: "ac-res-intro" }, h("summary", { text: "Read the situation again" }), h("div", { class: "prose", html: item.intro })));
  }
  const cats = item ? item.categories || item.settings || [] : [];
  const labelOf = (id) => {
    const c = cats.find((x) => x.id === id);
    return c ? plain(c.label) : "Not answered";
  };
  if (r.type === "choice") {
    wrap.append(h("ul", { class: "ac-res-list" }, ...(r.options || []).filter((x) => x.chosen || x.correct).map((x) => h("li", { class: x.correct ? "is-right" : "is-wrong" },
      h("span", { html: x.text }),
      h("span", { class: "ac-res-tags" }, x.chosen ? h("span", { class: "ac-tag", text: "Your answer" }) : null, x.correct ? h("span", { class: "ac-tag ac-tag--ok", text: "Correct answer" }) : null),
      x.feedback ? h("span", { class: "ac-res-fb", html: x.feedback }) : null))));
    if (!(r.chosen || []).length) wrap.append(h("p", { class: "muted", text: "Not answered." }));
  } else if (r.type === "sort" || r.type === "permissions" || r.type === "queue") {
    wrap.append(h("div", { class: "ac-table-wrap", tabindex: "0", role: "region", "aria-label": "Your answers" }, h("table", { class: "ac-table" },
      h("thead", null, h("tr", null, h("th", { scope: "col", text: "Line" }), h("th", { scope: "col", text: "Your answer" }), h("th", { scope: "col", text: "Best answer" }), h("th", { scope: "col", text: "Why" }))),
      h("tbody", null, ...(r.lines || []).map((l) => h("tr", { class: l.correct ? "is-right" : "is-wrong" },
        h("th", { scope: "row" }, h("span", { html: l.text }), l.critical ? h("span", { class: "ac-crit", text: "Critical" }) : null),
        h("td", null, markTag(l.correct, labelOf(l.chosen), labelOf(l.chosen))),
        h("td", { text: (l.answer || []).map(labelOf).join(" or ") }),
        h("td", { html: l.feedback || "" })))))));
  } else if (r.type === "inspect") {
    wrap.append(h("ul", { class: "ac-res-list" }, ...(r.lines || []).map((l) => h("li", { class: l.correct ? "is-right" : "is-wrong" },
      h("span", { html: (l.cells || []).join(" \u00B7 ") }),
      h("span", { class: "ac-res-tags" },
        h("span", { class: "ac-tag", text: l.flagged ? "You flagged it" : "You didn\u2019t flag it" }),
        h("span", { class: `ac-tag${l.flag ? " ac-tag--warn" : " ac-tag--ok"}`, text: l.flag ? "A problem" : "Fine" }),
        l.critical ? h("span", { class: "ac-crit", text: "Critical" }) : null),
      l.feedback ? h("span", { class: "ac-res-fb", html: l.feedback }) : null))));
  } else if (r.type === "sequence") {
    const byId = new Map((r.steps || []).map((s) => [s.id, s]));
    wrap.append(h("div", { class: "ac-res-cols" },
      h("div", null, h("p", { class: "ac-res-sub", text: "Your order" }), h("ol", null, ...(r.order || []).map((id) => h("li", { html: (byId.get(id) || { text: id }).text })))),
      h("div", null, h("p", { class: "ac-res-sub", text: "The right order" }), h("ol", null, ...(r.steps || []).map((s) => h("li", null, h("span", { html: s.text }), s.note ? h("span", { class: "muted", html: ` ${s.note}` }) : null))))));
  } else if (r.type === "scenario") {
    if (!(r.steps || []).length) wrap.append(h("p", { class: "muted", text: "Not finished, so it couldn\u2019t be scored." }));
    wrap.append(h("ol", { class: "ac-res-list" }, ...(r.steps || []).map((s) => h("li", { class: s.quality === "best" ? "is-right" : s.quality === "unsafe" ? "is-wrong" : "is-part" },
      h("span", { class: "ac-res-sub", html: s.question }),
      h("span", null, h("strong", { text: "You chose: " }), h("span", { html: s.text })),
      h("span", { class: "ac-res-tags" }, h("span", { class: `ac-tag${s.quality === "best" ? " ac-tag--ok" : s.quality === "unsafe" ? " ac-tag--warn" : ""}`, text: QUALITY[s.quality] || s.quality })),
      s.feedback ? h("span", { class: "ac-res-fb", html: s.feedback }) : null))));
    if (r.ending) {
      wrap.append(h("div", { class: `ac-ending ac-ending--${r.ending.quality}` },
        h("p", { class: "ac-ending-t" }, h("strong", { text: ENDING[r.ending.quality] || "The end" })),
        r.ending.outcome ? h("p", { html: r.ending.outcome }) : null,
        r.ending.debrief ? h("p", { class: "ac-debrief" }, h("strong", { text: "What to remember: " }), h("span", { html: r.ending.debrief })) : null,
        // A harmful ending is never a success, whatever the rest of the path earned (review of Dec 14, 2026).
        r.ending.harmful ? h("p", { class: "ac-ending-harm" }, h("strong", { text: "Why this scores no marks: " }),
          h("span", { text: r.critical
            ? "the decision that led here caused harm. This is a critical decision, so the attempt can\u2019t pass with it. You can try again, free."
            : "the decision that led here caused harm, so it earns no marks." })) : null));
    }
  }
  if (r.why) wrap.append(h("p", { class: "ac-res-why" }, h("strong", { text: "Why: " }), h("span", { html: r.why })));
  return wrap;
}
