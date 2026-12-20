// The free AI scam readiness check (/check/; docs/28, 28.4): the logic in static/js/check.js, without a browser.
// The same flows run in WebKit, on the real page, in tools/a11y_flows.swift (group "check").
//   node tools/academy-tests/check.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { LETTERS, band, checkAnswer, complete, fill, fresh, pick, score } from "../../static/js/check.js";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
const CHECK = JSON.parse(readFileSync(join(ROOT, "content", "check.json"), "utf8"));
const QS = CHECK.questions;
const BANDS = CHECK.results.bands;

/** Plays one attempt through the same steps as the page: pick, then check, each situation in turn. */
function play(choices) {
  let s = fresh(QS.length, "q");
  choices.forEach((letter, i) => {
    s = pick(s, i, letter);
    s = checkAnswer(s, i);
  });
  return s;
}

test("the answer key is the playbook's: B A B B B", () => {
  assert.equal(QS.map((q) => q.safest).join(""), "BABBB");
  assert.deepEqual(LETTERS, ["A", "B", "C"]);
});

for (const [choices, expected, bandMin] of [
  [["B", "A", "B", "B", "B"], 5, 4],
  [["A", "A", "B", "B", "B"], 4, 4],
  [["A", "B", "B", "B", "B"], 3, 0],
  [["A", "B", "A", "A", "A"], 0, 0],
]) {
  test(`choices ${choices.join("")} score ${expected} with the ${bandMin === 4 ? "4-5" : "0-3"} result`, () => {
    const s = play(choices);
    assert.ok(complete(s));
    assert.equal(score(s.answers, QS), expected);
    const b = band(expected, BANDS);
    assert.equal(b.min, bandMin);
    assert.equal(fill(CHECK.results.score, { n: expected }), `Your score: ${expected} out of 5.`);
  });
}

test("every score from 0 to 5 has exactly one result", () => {
  for (let n = 0; n <= 5; n++) assert.equal(BANDS.filter((b) => n >= b.min && n <= b.max).length, 1, `score ${n}`);
});

test("each situation counts once: a checked answer never changes, so Back adds no points", () => {
  let s = fresh(5, "q");
  s = checkAnswer(pick(s, 0, "A"), 0); // wrong
  const again = checkAnswer(pick(s, 0, "B"), 0); // picking the safest step afterwards changes nothing
  assert.equal(again.answers[0], "A");
  assert.equal(again.picked[0], "A");
  assert.equal(score(again.answers, QS), 0);
});

test("checking without a choice does nothing; an unchecked pick is kept", () => {
  let s = fresh(5, "q");
  assert.equal(checkAnswer(s, 2), s);
  s = pick(s, 2, "C");
  assert.equal(s.picked[2], "C");
  assert.equal(s.answers[2], null);
  assert.equal(pick(s, 2, "D"), s, "a letter outside A to C is ignored");
});

test("a fresh attempt clears everything (Try again)", () => {
  const s = play(["B", "A", "B", "B", "B"]);
  const f = fresh(5, "q");
  assert.equal(score(f.answers, QS), 0);
  assert.ok(!complete(f));
  assert.ok(f.picked.every((x) => x === null));
  assert.notEqual(f.answers, s.answers);
});

test("an incomplete attempt has no result", () => {
  let s = fresh(5, "q");
  s = checkAnswer(pick(s, 0, "B"), 0);
  assert.ok(!complete(s));
});

test("placeholders fill by name and leave unknown names alone", () => {
  assert.equal(fill("Question {i} of {n}", { i: 2, n: 5 }), "Question 2 of 5");
  assert.equal(fill("{letter}: {text} {other}", { letter: "B", text: "x" }), "B: x {other}");
});

test("the script keeps nothing and sends nothing", () => {
  const src = readFileSync(join(ROOT, "static", "js", "check.js"), "utf8").replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, "");
  for (const word of ["localStorage", "sessionStorage", "document.cookie", "indexedDB", "fetch(", "XMLHttpRequest", "sendBeacon", "WebSocket"]) {
    assert.ok(!src.includes(word), `check.js uses ${word}`);
  }
});
