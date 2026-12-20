/**
 * AUTONUITY Academy: server-side scoring and certificate eligibility (docs/19, section 19.6).
 *
 * Everything that decides a result or a credential runs here, on the server, with the answer keys from bank.json.
 * The browser only ever sends what the learner chose; it never sends a score, and a score it might send is ignored.
 * Rules (V6 specification, pending human validation): 80% overall and every critical safety item correct for an
 * assessment; the same for the graded final task; never an achievement credential for attendance alone.
 */

import { zonedDate } from "./util.js";

const QUALITY = { best: 1, ok: 0.5, unsafe: 0 };

export class ScoringError extends Error {}

function asArray(value) {
  if (Array.isArray(value)) return value.map(String);
  if (value === undefined || value === null || value === "") return [];
  return [String(value)];
}

/** One item, scored. `answer` is exactly what the learner chose. Returns points from 0 to 1 and the feedback. */
export function scoreItem(item, answer) {
  switch (item.type) {
    case "choice": return scoreChoice(item, answer);
    case "sort":
    case "permissions":
    case "queue": return scoreLines(item, answer);
    case "inspect": return scoreInspect(item, answer);
    case "sequence": return scoreSequence(item, answer);
    case "scenario": return scoreScenario(item, answer);
    default: throw new ScoringError(`cannot score an item of type ${item.type}`);
  }
}

function result(item, points, criticalOk, detail) {
  const p = Math.max(0, Math.min(1, Math.round(points * 1000) / 1000));
  return { id: item.id || null, type: item.type, title: item.title || null, module: item.module || null,
    points: p, max: 1, correct: p === 1, critical: Boolean(item.critical) || detail.criticalLines > 0,
    critical_ok: criticalOk, why: item.why || item.explain || "", ...detail.feedback };
}

function scoreChoice(item, answer) {
  const chosen = new Set(asArray(answer).filter((id) => item.options.some((o) => o.id === id)));
  const correct = item.options.filter((o) => o.correct).map((o) => o.id);
  let points;
  if (item.multi) {
    const hits = correct.filter((id) => chosen.has(id)).length;
    const wrong = [...chosen].filter((id) => !correct.includes(id)).length;
    points = (hits - wrong) / correct.length;
  } else {
    points = chosen.size === 1 && correct.includes([...chosen][0]) ? 1 : 0;
  }
  const full = points >= 1 - 1e-9;
  return result(item, points, !item.critical || full, {
    criticalLines: 0,
    feedback: {
      chosen: [...chosen],
      answer: correct,
      options: item.options.map((o) => ({ id: o.id, text: o.text, correct: o.correct, chosen: chosen.has(o.id),
        feedback: o.feedback || "" })),
    },
  });
}

function scoreLines(item, answer) {
  const given = answer && typeof answer === "object" && !Array.isArray(answer) ? answer : {};
  let right = 0;
  let criticalLines = 0;
  let criticalOk = true;
  const lines = item.items.map((line) => {
    const value = given[line.id] === undefined ? null : String(given[line.id]);
    const ok = value !== null && line.answer.includes(value);
    if (ok) right += 1;
    if (line.critical) {
      criticalLines += 1;
      if (!ok) criticalOk = false;
    }
    return { id: line.id, text: line.text, chosen: value, answer: line.answer, correct: ok, critical: Boolean(line.critical),
      feedback: line.feedback || "" };
  });
  const points = item.items.length ? right / item.items.length : 0;
  if (item.critical && points < 1) criticalOk = false;
  return result(item, points, criticalOk, { criticalLines, feedback: { lines } });
}

/** Spot the problems: credit for each problem found, minus each fine line flagged, so flagging nothing (or
 *  everything) earns nothing. A critical line must be judged correctly either way. */
function scoreInspect(item, answer) {
  const flagged = new Set(asArray(answer));
  let hits = 0;
  let wrong = 0;
  let criticalLines = 0;
  let criticalOk = true;
  const problems = item.items.filter((l) => l.flag).length;
  const lines = item.items.map((line) => {
    const chose = flagged.has(line.id);
    const ok = chose === Boolean(line.flag);
    if (chose && line.flag) hits += 1;
    if (chose && !line.flag) wrong += 1;
    if (line.critical) {
      criticalLines += 1;
      if (!ok) criticalOk = false;
    }
    return { id: line.id, cells: line.cells, flagged: chose, flag: Boolean(line.flag), correct: ok,
      critical: Boolean(line.critical), feedback: line.feedback || "" };
  });
  const points = problems ? (hits - wrong) / problems : (wrong ? 0 : 1);
  if (item.critical && points < 1) criticalOk = false;
  return result(item, points, criticalOk, { criticalLines, feedback: { lines } });
}

function scoreSequence(item, answer) {
  const order = asArray(answer);
  const ids = item.steps.map((s) => s.id);
  if (order.length !== ids.length || new Set(order).size !== ids.length || !order.every((id) => ids.includes(id))) {
    return result(item, 0, !item.critical, { criticalLines: 0, feedback: { order, steps: item.steps } });
  }
  const right = order.filter((id, i) => ids[i] === id).length;
  const points = right / ids.length;
  return result(item, points, !item.critical || points === 1, { criticalLines: 0,
    feedback: { order, steps: item.steps.map((s) => ({ id: s.id, text: s.text, note: s.note || "" })) } });
}

/** A branching scenario: the answer is the path the learner took, [{node, choice}, ...]. The path must follow the
 *  scenario's own links from its start to an ending, or it is rejected. */
function scoreScenario(item, answer) {
  const path = Array.isArray(answer) ? answer : [];
  if (!path.length) {
    // Not answered: no credit, and any critical decision in it counts as missed.
    const anyCritical = Boolean(item.critical) || Object.values(item.nodes).some((n) => n.critical);
    return result(item, 0, !anyCritical, { criticalLines: 0, feedback: { steps: [], ending: null } });
  }
  let node = item.start;
  const steps = [];
  const credit = [];
  let criticalOk = true;
  let critical = Boolean(item.critical);
  for (const step of path) {
    const here = item.nodes[node];
    if (!here || here.end || !step || step.node !== node) throw new ScoringError("the scenario path does not follow the scenario");
    const choice = (here.choices || []).find((c) => c.id === String(step.choice));
    if (!choice) throw new ScoringError("the scenario path names a choice that does not exist");
    credit.push(QUALITY[choice.quality] ?? 0);
    if (here.critical) critical = true;
    if ((here.critical || item.critical) && choice.quality === "unsafe") criticalOk = false;
    steps.push({ node, question: here.question, choice: choice.id, text: choice.text, quality: choice.quality,
      feedback: choice.feedback });
    node = choice.next;
  }
  const end = item.nodes[node];
  if (!end || !end.end) throw new ScoringError("the scenario path stops before an ending");
  // A harmful ending is never a pass (review of Dec 14, 2026): on a critical scenario it fails the critical rule, whatever
  // the percentage, and the decision that led to it earns nothing, however the content labelled it. The generator also
  // refuses such labels (generator/academy.py), so this is the second of two locks.
  const harmful = end.end === "bad";
  if (harmful) {
    credit[credit.length - 1] = 0;
    if (critical) criticalOk = false;
  }
  const points = credit.length ? credit.reduce((a, b) => a + b, 0) / credit.length : 0;
  return result(item, points, criticalOk, { criticalLines: 0,
    feedback: { steps, ending: { quality: end.end, harmful, outcome: end.outcome || "", debrief: end.debrief || "" } } });
}

/** A whole attempt: the items of one form, the learner's answers keyed by item id. */
export function scoreAttempt(items, answers, passPercent) {
  const given = answers && typeof answers === "object" ? answers : {};
  // Each result names its item, so a later review rescores only the items this attempt had (review of Dec 14, 2026).
  const results = items.map((item, i) => ({ key: item.id || `stage-${i + 1}`, ...scoreItem(item, given[item.id || `stage-${i + 1}`]) }));
  const score = results.reduce((s, r) => s + r.points, 0);
  const max = results.length;
  const percent = max ? Math.round((score / max) * 1000) / 10 : 0;
  const criticalOk = results.every((r) => r.critical_ok);
  return { score: Math.round(score * 1000) / 1000, max, percent, critical_ok: criticalOk,
    passed: passPercent === null ? null : percent >= passPercent && criticalOk, items: results };
}

// ------------------------------------------------------------------------------------------- eligibility
const LEVELS = ["beginning", "developing", "secure"];

/** Is an attestation's detail complete enough to count? Checked when it is recorded and stored as `met`. */
export function attestationMet(verification, kind, detail) {
  if (!verification || verification.kind !== kind) return false;
  const d = detail && typeof detail === "object" ? detail : {};
  if (kind === "picture-prompts") return verification.prompts.every((p) => d[p.id] === true);
  if (kind === "rubric") {
    const min = LEVELS.indexOf(verification.minimum || "developing");
    return verification.criteria.every((c) => LEVELS.indexOf(d[c.id]) >= min);
  }
  if (kind === "support") return verification.statements.every((s) => d[s.id] === true);
  return false;
}

/**
 * Every route to a credential for one enrollment, with what is met and what is missing.
 * data: { done: Set of completed item ids, attempts: [{kind, passed, submitted_at, percent}], attestations: [...] }
 */
export function eligibility(programme, enrollment, data, thresholds) {
  const req = enrollment.requirements;
  const done = data.done;
  const required = [...req.lessons, ...req.practice];
  const doneCount = required.filter((id) => done.has(id)).length;
  // An attempt held for review (owner.js, reviewAttempts) doesn't count toward a new certificate until a person decides.
  const submitted = (kind) => data.attempts.filter((a) => a.kind === kind && a.submitted_at && !a.review_held);
  const passed = (kind) => submitted(kind).filter((a) => a.passed);
  const held = (kind) => data.attempts.some((a) => a.kind === kind && a.submitted_at && a.review_held);
  const best = (kind) => submitted(kind).reduce((b, a) => (b === null || a.percent > b.percent ? a : b), null);
  const routes = (programme.credential && programme.credential.routes) || [];
  const out = routes.map((route) => {
    const reqs = route.requires.map((need) => {
      if (need === "modules") {
        return { id: "modules", label: "Every lesson and practice task", met: doneCount === required.length,
          detail: `${doneCount} of ${required.length} done` };
      }
      if (need === "final") {
        return { id: "final", label: "The final task", met: Boolean(req.final && done.has(req.final)),
          detail: req.final && done.has(req.final) ? "Done" : "Not done yet" };
      }
      if (need === "assessment") {
        const b = best("final");
        return { id: "assessment", label: `The final assessment (${thresholds.pass_percent}% and every critical question)`,
          met: passed("final").length > 0,
          detail: b ? `Best result ${b.percent}%${b.critical_ok ? "" : ", a critical question was missed"}` : held("final") ? "Being checked" : "Not taken yet" };
      }
      if (need === "task") {
        const b = best("task");
        return { id: "task", label: `The graded final task (${thresholds.task_pass_percent}% and every critical decision safe)`,
          met: passed("task").length > 0,
          detail: b ? `Best result ${b.percent}%${b.critical_ok ? "" : ", a critical decision was unsafe"}` : held("task") ? "Being checked" : "Not taken yet" };
      }
      if (need === "task-attempted") {
        // Completed with support, and no harmful ending: a harmful outcome never unlocks a certificate (review of Dec 14).
        const safe = submitted("task").filter((a) => a.critical_ok);
        return { id: "task-attempted", label: "The final task, completed with support, every critical decision safe", met: safe.length > 0,
          detail: safe.length ? "Completed" : submitted("task").length ? "Completed, but a critical decision wasn\u2019t safe: try again, free" : "Not completed yet" };
      }
      if (need === "attestation") {
        const a = data.attestations.find((x) => x.kind === route.attestation && x.met && !x.withdrawn_at);
        const label = { "picture-prompts": "A parent, guardian or educator confirms the learner\u2019s understanding",
          rubric: "A facilitator or guardian completes the rubric", support: "Confirmation of the supported route" }[route.attestation];
        return { id: "attestation", label, met: Boolean(a), detail: a ? "Confirmed" : "Not confirmed yet" };
      }
      return { id: need, label: need, met: false, detail: "Unknown requirement" };
    });
    return { type: route.type, route: routeName(route), eligible: reqs.every((r) => r.met), requirements: reqs };
  });
  return { routes: out, eligible: [...new Set(out.filter((r) => r.eligible).map((r) => r.type))] };
}

export function routeName(route) {
  if (route.requires.includes("assessment")) return "assessment";
  if (route.attestation) return `attestation:${route.attestation}`;
  return route.requires.join("+");
}

/** The date a learner finished: the latest of the events that made them eligible, as a date in their time zone. */
export function completedOn(route, data, tz = "UTC", now = new Date()) {
  const dates = [];
  for (const row of data.progressRows || []) if (row.status === "done") dates.push(row.updated_at);
  for (const a of data.attempts) if (a.submitted_at && (a.passed || route.requires.includes("task-attempted"))) dates.push(a.submitted_at);
  for (const a of data.attestations) if (a.met && !a.withdrawn_at) dates.push(a.created_at);
  dates.sort();
  return zonedDate(dates[dates.length - 1] || now, tz);
}
