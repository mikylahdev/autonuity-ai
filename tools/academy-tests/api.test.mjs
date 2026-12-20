/**
 * AUTONUITY Academy: tests of the production Academy code (worker/academy/), run on this computer under Node.js
 * with the local stand-ins for Cloudflare (tools/academy_local.mjs). Every learner, guardian, facilitator and
 * institution in here is fictional, the database lives in memory, and no email leaves the process.
 *
 *   node tools/academy-tests/api.test.mjs [--json <results.json>]
 *
 * Covers: the learning journey of each of the six programmes (guided, independent and institution routes), every
 * credential route, and the failure cases of the V6 directive: failing assessments, unauthorized access, incorrect
 * requests, duplicates, revocation, correction and cross-institution access; plus privacy, deletion and retention.
 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { academyModule, localEnv, memoryLimiter, ownerModule, ROOT } from "../academy_local.mjs";

const BANK = JSON.parse(readFileSync(join(ROOT, "worker", "academy", "bank.json"), "utf8"));
const { handleAcademy, PROGRAMMES, publicItem } = await academyModule();
const owner = await ownerModule();
const O = "http://127.0.0.1:4173";
const ORDER = BANK.academy.order;
const START = new Date("2026-12-08T15:00:00Z");

// ------------------------------------------------------------------------------------------------ harness
const results = [];
let group = "";
async function test(name, fn) {
  const full = group ? `${group}: ${name}` : name;
  try {
    await fn();
    results.push({ name: full, ok: true });
    console.log(`  \u2713 ${name}`);
  } catch (e) {
    results.push({ name: full, ok: false, error: String(e && e.message ? e.message : e).slice(0, 600) });
    console.log(`  \u2717 ${name}\n      ${String(e && e.stack ? e.stack : e).split("\n").slice(0, 4).join("\n      ")}`);
  }
}
function section(title) {
  group = title;
  console.log(`\n${title}`);
}

function makeApp(options = {}) {
  let now = new Date(START);
  // These tests cover the Academy as approved on Dec 9, 2026, with enrolment fees off; tools/academy-tests/payments.test.mjs
  // covers fees and payments.
  const { env, db, sent } = localEnv({ dbPath: ":memory:", outbox: false, secret: "test-secret-not-used-anywhere-else",
    clock: () => new Date(now), limiter: options.limiter || memoryLimiter(10000, 60), commerce: "off", month: "2027-12", ...options });
  return {
    env, db, sent,
    handle: (request) => handleAcademy(request, env),
    advanceDays(days) { now = new Date(now.getTime() + days * 86400000); },
    now: () => new Date(now),
  };
}

class Client {
  constructor(app) {
    this.app = app;
    this.cookie = "";
  }

  async req(method, path, body, { origin = O, type = "application/json", raw } = {}) {
    const headers = {};
    if (origin) headers.Origin = origin;
    if (body !== undefined || raw !== undefined) headers["Content-Type"] = type;
    if (this.cookie) headers.Cookie = this.cookie;
    const payload = raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body);
    const res = await this.app.handle(new Request(`${O}/api/academy${path}`, { method, headers, body: payload }));
    for (const c of res.headers.getSetCookie()) {
      const v = c.split(";")[0];
      this.cookie = v.endsWith("=") ? "" : v;
    }
    const json = await res.json();
    return { ...json, status: res.status, headers: res.headers };
  }

  get(p) { return this.req("GET", p); }
  post(p, b = {}) { return this.req("POST", p, b); }
  patch(p, b = {}) { return this.req("PATCH", p, b); }
  del(p) { return this.req("DELETE", p); }
}

function ok(res, status = null) {
  assert.ok(res.ok, `expected success, got ${res.status} ${res.code}: ${res.message}`);
  if (status) assert.equal(res.status, status);
  return res;
}
function fails(res, status, code) {
  assert.equal(res.ok, false, `expected a failure ${status} ${code || ""}, got success`);
  assert.equal(res.status, status, `expected ${status}, got ${res.status} (${res.code}: ${res.message})`);
  if (code) assert.equal(res.code, code);
  return res;
}

// ------------------------------------------------------------------------------------------------ answers
function bestPath(item, prefer = ["best", "ok", "unsafe"]) {
  const path = [];
  let node = item.start;
  for (let guard = 0; !item.nodes[node].end && guard < 50; guard += 1) {
    const choices = item.nodes[node].choices;
    const c = prefer.map((q) => choices.find((x) => x.quality === q)).find(Boolean) || choices[0];
    path.push({ node, choice: c.id });
    node = c.next;
  }
  return path;
}
function correct(item) {
  switch (item.type) {
    case "choice": return item.multi ? item.options.filter((o) => o.correct).map((o) => o.id) : item.options.find((o) => o.correct).id;
    case "sort": case "permissions": case "queue": return Object.fromEntries(item.items.map((l) => [l.id, l.answer[0]]));
    case "inspect": return item.items.filter((l) => l.flag).map((l) => l.id);
    case "sequence": return item.steps.map((s) => s.id);
    case "scenario": return bestPath(item);
    default: throw new Error(`no answer for ${item.type}`);
  }
}
function wrong(item) {
  switch (item.type) {
    case "choice": {
      const bad = item.options.filter((o) => !o.correct).map((o) => o.id);
      return item.multi ? bad : bad[0];
    }
    case "sort": case "permissions": case "queue": {
      const ids = (item.categories || item.settings).map((c) => c.id);
      return Object.fromEntries(item.items.map((l) => [l.id, ids.find((x) => !l.answer.includes(x))]));
    }
    case "inspect": return item.items.filter((l) => !l.flag).map((l) => l.id);
    case "sequence": return [...item.steps].reverse().map((s) => s.id);
    case "scenario": return bestPath(item, ["unsafe", "ok", "best"]);
    default: throw new Error(`no answer for ${item.type}`);
  }
}
const keyOf = (item, i) => item.id || `stage-${i + 1}`;
function answers(items, fn) {
  return Object.fromEntries(items.map((item, i) => [keyOf(item, i), fn(item)]));
}
/** All correct except one critical decision: enough points to pass on score alone, but a critical miss. */
function missOneCritical(items) {
  const out = answers(items, correct);
  for (const [i, item] of items.entries()) {
    const k = keyOf(item, i);
    const line = (item.items || []).find((l) => l.critical);
    if (line && ["sort", "permissions", "queue"].includes(item.type)) {
      const ids = (item.categories || item.settings).map((c) => c.id);
      out[k] = { ...out[k], [line.id]: ids.find((x) => !line.answer.includes(x)) };
      return out;
    }
    if (line && item.type === "inspect") {
      out[k] = line.flag ? out[k].filter((x) => x !== line.id) : [...out[k], line.id];
      return out;
    }
    if (item.critical && item.type === "choice") { out[k] = wrong(item); return out; }
    if (item.type === "scenario" && Object.values(item.nodes).some((n) => n.critical)) { out[k] = wrong(item); return out; }
  }
  throw new Error("no critical item found");
}

function attestationDetail(verification) {
  if (verification.kind === "picture-prompts") return Object.fromEntries(verification.prompts.map((p) => [p.id, true]));
  if (verification.kind === "rubric") return Object.fromEntries(verification.criteria.map((c) => [c.id, "secure"]));
  return Object.fromEntries(verification.statements.map((s) => [s.id, true]));
}

function decodeMessage(bytes) {
  const raw = new TextDecoder().decode(bytes);
  const texts = [];
  const re = /Content-Type: text\/(plain|html); charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/g;
  for (let m = re.exec(raw); m; m = re.exec(raw)) texts.push(Buffer.from(m[2].replace(/\s+/g, ""), "base64").toString("utf8"));
  return { raw, text: texts[0] || "", html: texts[1] || "" };
}

// ------------------------------------------------------------------------------------------------ flows
async function newGuide(app) {
  const c = new Client(app);
  const acc = ok(await c.post("/accounts"), 201);
  ok(await c.post("/me/guide", { confirm: true }));
  c.key = acc.key;
  return c;
}

async function finishLessons(c, enrollment, prog, { final = true } = {}) {
  const r = prog.requirements;
  const items = [...r.lessons, ...r.practice, ...(final && r.final && !r.final_graded ? [r.final] : [])];
  return ok(await c.post(`/enrollments/${enrollment}/progress`, { items }));
}

async function pass(c, enrollment, prog, kind) {
  const started = ok(await c.post(`/enrollments/${enrollment}/attempts`, { kind }));
  const a = started.attempt;
  const items = kind === "task" ? prog.task.stages : kind === "baseline" ? prog.baseline : prog.forms[a.form];
  return ok(await c.post(`/attempts/${a.id}/submit`, { answers: answers(items, correct) }));
}

async function verifiedInstitution(app, kind = "school") {
  const applicant = new Client(app);
  const applied = ok(await applicant.post("/institutions/apply", { name: `Fictional ${kind} ${Math.random().toString(36).slice(2, 7)}`,
    kind, region: "Ontario", role: "Principal" }), 201);
  const approved = await owner.approveInstitution(app.db, applied.reference, app.now());
  const admin = new Client(app);
  const joined = ok(await admin.post("/invites/redeem", { code: approved.invite, label: "Fictional administrator" }), 201);
  admin.key = joined.key;
  const facil = new Client(app);
  const inv = ok(await admin.post("/institution/invites", { role: "facilitator", label: "Fictional facilitator" }), 201);
  const fj = ok(await facil.post("/invites/redeem", { code: inv.code }), 201);
  facil.key = fj.key;
  const info = ok(await admin.get("/institution"));
  facil.id = info.staff.find((s) => s.role === "facilitator").id;
  return { admin, facil, reference: applied.reference };
}

async function groupWithSeats(app, inst, programme, count = 2, facilitators = null) {
  const g = ok(await inst.admin.post("/institution/groups", { programme, name: `${programme} group`,
    facilitators: facilitators || [inst.facil.id] }), 201).group;
  const seats = ok(await inst.admin.post(`/institution/groups/${g.id}/seats`, { count }), 201).seats;
  return { g, seats };
}

async function seatLearner(app, code) {
  const c = new Client(app);
  ok(await c.post("/session", { code }));
  const me = ok(await c.get("/me"));
  c.enrollment = me.enrollments[0].id;
  return c;
}

// ================================================================================================= tests
const present = ORDER.filter((t) => PROGRAMMES[t]);
const missing = ORDER.filter((t) => !PROGRAMMES[t]);

section("Programmes in the answer bank");
await test("all six programmes are built", async () => {
  assert.deepEqual(missing, [], `missing programmes: ${missing.join(", ")}`);
});
await test("every programme has 6 modules and at least 2 lessons and a practice task in each", async () => {
  for (const t of present) {
    const r = PROGRAMMES[t].requirements;
    assert.equal(Object.keys(r.modules).length, 6, `${t}: modules`);
    for (const [m, ids] of Object.entries(r.modules)) {
      assert.ok(ids.filter((i) => i.includes("-l")).length >= 2, `${t} ${m}: lessons`);
      assert.ok(ids.some((i) => i.endsWith("-p")), `${t} ${m}: practice`);
    }
    assert.ok(r.final, `${t}: final applied task`);
  }
});

for (const tier of present) {
  const prog = PROGRAMMES[tier];
  section(`Journey: ${prog.title} (${prog.audience})`);
  const routes = prog.credential.routes;
  const assessed = routes.some((r) => r.requires.includes("assessment"));

  if (assessed) {
    await test(`${prog.minor ? "guided by a parent or guardian" : "independent adult"}: baseline, lessons, a failed final, a free retake, the graded task, a certificate`, async () => {
      const app = makeApp();
      const c = new Client(app);
      ok(await c.post("/accounts"), 201);
      if (prog.minor) {
        fails(await c.post("/enrollments", { programme: tier }), 403, "guide-required");
        ok(await c.post("/me/guide", { confirm: true }));
      }
      const e = ok(await c.post("/enrollments", { programme: tier }), 201).enrollment;
      assert.equal(e.version, prog.version);
      assert.deepEqual(e.eligibility.eligible, []);
      const base = await pass(c, e.id, prog, "baseline");
      assert.equal(base.attempt.passed, null, "the baseline is never pass or fail");
      fails(await c.post(`/enrollments/${e.id}/attempts`, { kind: "baseline" }), 409, "baseline-done");
      fails(await c.post(`/enrollments/${e.id}/attempts`, { kind: "final" }), 409, "modules-first");
      fails(await c.post(`/enrollments/${e.id}/claim`, { name: "Sam Fictional", age_group: "adult", email: "sam@example.test", confirm: true }), 409, "not-eligible");
      await finishLessons(c, e.id, prog);
      // First final: wrong answers. Not passed, and no certificate.
      const a1 = ok(await c.post(`/enrollments/${e.id}/attempts`, { kind: "final" }), 201).attempt;
      assert.equal(a1.form, "A");
      const s1 = ok(await c.post(`/attempts/${a1.id}/submit`, { answers: answers(prog.forms.A, wrong), score: 100, passed: true }));
      assert.equal(s1.attempt.passed, false, "a score sent by the browser is ignored");
      assert.ok(s1.attempt.percent < 80);
      fails(await c.post(`/attempts/${a1.id}/submit`, { answers: answers(prog.forms.A, correct) }), 409, "already-submitted");
      // The free retake uses the other form.
      const a2 = ok(await c.post(`/enrollments/${e.id}/attempts`, { kind: "final" }), 201).attempt;
      assert.equal(a2.form, "B");
      const s2 = ok(await c.post(`/attempts/${a2.id}/submit`, { answers: answers(prog.forms.B, correct) }));
      assert.equal(s2.attempt.passed, true);
      assert.equal(s2.attempt.percent, 100);
      fails(await c.post(`/enrollments/${e.id}/claim`, { name: "Sam Fictional", age_group: "adult", email: "sam@example.test", confirm: true }), 409, "not-eligible");
      const t = await pass(c, e.id, prog, "task");
      assert.equal(t.attempt.passed, true);
      assert.deepEqual(t.enrollment.eligibility.eligible, ["achievement"]);
      const age = prog.minor ? "minor" : "adult";
      const email = prog.minor ? "guardian.fictional@example.test" : "learner.fictional@example.test";
      const claim = ok(await c.post(`/enrollments/${e.id}/claim`, { name: "Sam Fictional-L\u00E9vesque", age_group: age, email,
        confirm: true, show_name: true }), 201);
      assert.equal(claim.credential.type, "achievement");
      assert.equal(claim.credential.programme_title, prog.title);
      assert.equal(claim.credential.version, prog.version);
      assert.equal(claim.credential.name, "Sam Fictional-L\u00E9vesque");
      assert.equal(claim.request.delivery, "outbox");
      assert.equal(claim.request.attached, true);
      const pdf = app.sent[0].pdf;
      assert.equal(new TextDecoder().decode(pdf.slice(0, 8)), "%PDF-1.7");
      const msg = decodeMessage(app.sent[0].message);
      assert.ok(msg.raw.includes(`To: <${email}>`));
      assert.ok(msg.raw.includes("Content-Type: application/pdf"));
      // The North Star symbol travels inside the email, beside the words, and the header shows it (Dec 12, 2026).
      assert.ok(msg.raw.includes("Content-Type: multipart/related;") && msg.raw.includes("Content-ID: <north-star@academy.autonuity.ai>")
        && msg.raw.includes("Content-Type: image/png"), "the email carries the symbol inside it");
      assert.ok(msg.html.includes('src="cid:north-star@academy.autonuity.ai"') && msg.html.includes("AUTONUITY&trade; Academy"));
      assert.ok(!/src="https?:/.test(msg.html), "nothing in the email loads from the web");
      assert.ok(msg.text.includes("never sell personal information") && msg.text.includes("never use it to train AI models"));
      assert.ok(msg.text.includes("PRIVATE PREVIEW"));
      assert.ok(msg.text.includes("Understand. Question. Use thoughtfully."), "the email carries the official slogan");
      assert.equal(claim.credential.tagline, "Understand. Question. Use thoughtfully.");
      if (prog.minor) assert.ok(msg.text.includes("parent or legal guardian") && msg.text.includes("never ask for a child\u2019s email address"));
      const v = ok(await new Client(app).get(`/verify?id=${claim.credential.id}`));
      assert.equal(v.credential.status, "valid");
      assert.equal(v.credential.programme_title, prog.title);
      if (prog.minor) assert.equal(v.credential.name.shown, false, "names of learners under 18 are never shown");
      else assert.equal(v.credential.name.value, "Sam Fictional-L\u00E9vesque");
    });
  }

  for (const route of routes.filter((r) => r.attestation)) {
    await test(`completion route (${route.attestation}) with ${prog.minor ? "a parent or guardian" : "the learner"}: activities, the confirmation, a certificate`, async () => {
      const app = makeApp();
      const c = prog.minor ? await newGuide(app) : new Client(app);
      if (!prog.minor) ok(await c.post("/accounts"), 201);
      const e = ok(await c.post("/enrollments", { programme: tier }), 201).enrollment;
      const detail = attestationDetail(prog.verification);
      fails(await c.post(`/enrollments/${e.id}/attest`, { kind: route.attestation, detail }), 409, "activities-first");
      await finishLessons(c, e.id, prog);
      if (route.requires.includes("task-attempted")) {
        fails(await c.post(`/enrollments/${e.id}/attest`, { kind: route.attestation, detail }), 409, "task-first");
        const ta = ok(await c.post(`/enrollments/${e.id}/attempts`, { kind: "task" }), 201).attempt;
        ok(await c.post(`/attempts/${ta.id}/submit`, { answers: answers(prog.task.stages, wrong) }));
      }
      // An incomplete confirmation is recorded as not met.
      const partial = { ...detail };
      delete partial[Object.keys(partial)[0]];
      const p1 = ok(await c.post(`/enrollments/${e.id}/attest`, { kind: route.attestation, detail: partial }));
      assert.equal(p1.attestation.met, false);
      fails(await c.post(`/enrollments/${e.id}/claim`, { name: "Ari Fictional", age_group: prog.minor ? "minor" : "adult", email: "adult@example.test", confirm: true }), 409, "not-eligible");
      const p2 = ok(await c.post(`/enrollments/${e.id}/attest`, { kind: route.attestation, detail }));
      assert.equal(p2.attestation.met, true);
      if (route.requires.includes("task-attempted")) {
        // The supported attempt above ended in harm: never a certificate (review of Dec 14, 2026). A safe retake, with
        // support, completes the route.
        assert.ok(!p2.enrollment.eligibility.eligible.includes("completion"), "a harmful ending unlocks no certificate");
        const need = p2.enrollment.eligibility.routes.find((r) => r.type === "completion").requirements.find((r) => r.id === "task-attempted");
        assert.match(need.detail, /critical decision wasn.t safe/);
        const tb = ok(await c.post(`/enrollments/${e.id}/attempts`, { kind: "task" }), 201).attempt;
        const safe = ok(await c.post(`/attempts/${tb.id}/submit`, { answers: answers(prog.task.stages, correct) }));
        assert.ok(safe.enrollment.eligibility.eligible.includes("completion"));
      } else {
        assert.ok(p2.enrollment.eligibility.eligible.includes("completion"));
      }
      const claim = ok(await c.post(`/enrollments/${e.id}/claim`, { name: "Ari Fictional", age_group: prog.minor ? "minor" : "adult",
        email: "adult.fictional@example.test", confirm: true }), 201);
      assert.equal(claim.credential.type, "completion");
      const v = ok(await new Client(app).get(`/verify?id=${claim.credential.id}`));
      assert.equal(v.credential.type, "completion");
      assert.match(v.credential.verified_by, route.attestation === "support" ? /support/ : /parent or guardian|facilitator/);
    });
  }

  await test(`through an institution: seat codes, ${prog.minor ? "a facilitator's certificate personalized on the device" : "the learner's own claim"}`, async () => {
    const app = makeApp();
    const inst = await verifiedInstitution(app, prog.minor ? "school" : tier === "senior" ? "care-home" : "employer");
    const { g, seats } = await groupWithSeats(app, inst, tier, 2);
    const learner = await seatLearner(app, seats[0].code);
    await finishLessons(learner, learner.enrollment, prog);
    if (assessed) {
      await pass(learner, learner.enrollment, prog, "final");
      await pass(learner, learner.enrollment, prog, "task");
    } else {
      const attRoute = routes.find((r) => r.attestation);
      if (attRoute.requires.includes("task-attempted")) await pass(learner, learner.enrollment, prog, "task");
      ok(await inst.facil.post(`/institution/seats/${seats[0].seat_id}/attest`, { kind: attRoute.attestation, detail: attestationDetail(prog.verification) }));
    }
    const roster = ok(await inst.facil.get(`/institution/groups/${g.id}`)).roster;
    assert.equal(roster.length, 2);
    assert.ok(roster[0].eligible.length > 0, "the first seat is eligible");
    assert.deepEqual(roster[1].eligible, [], "the second seat has done nothing");
    if (prog.minor) {
      fails(await learner.post(`/enrollments/${learner.enrollment}/claim`, { name: "Kid Fictional", age_group: "minor", email: "x@example.test", confirm: true }), 403, "teacher-prints");
      fails(await inst.facil.post(`/institution/seats/${seats[1].seat_id}/credential`), 409, "not-eligible");
      const cert = ok(await inst.facil.post(`/institution/seats/${seats[0].seat_id}/credential`), 201).certificate;
      assert.equal(cert.name_mode, "local");
      assert.equal(cert.name, null, "no name is sent to or stored by the server");
      const again = ok(await inst.facil.post(`/institution/seats/${seats[0].seat_id}/credential`), 200);
      assert.equal(again.certificate.id, cert.id, "a repeated request returns the same credential");
      const v = ok(await new Client(app).get(`/verify?id=${cert.id}`));
      assert.match(v.credential.name.note, /personalized on the learner\u2019s device/);
    } else {
      fails(await inst.facil.post(`/institution/seats/${seats[0].seat_id}/credential`), 409, "learner-claims");
      const claim = ok(await learner.post(`/enrollments/${learner.enrollment}/claim`, { name: "Jordan Fictional", age_group: "adult",
        email: "jordan.fictional@example.test", confirm: true }), 201);
      assert.equal(claim.credential.name, "Jordan Fictional");
    }
    const report = ok(await inst.admin.get("/institution/report")).report;
    assert.ok(report.credentials.some((r) => r.programme === tier && r.n === 1));
  });
}

// ------------------------------------------------------------------------------------------------ failure cases
const anyAssessed = present.find((t) => PROGRAMMES[t].forms);
const anyMinor = present.find((t) => PROGRAMMES[t].minor);
const anyAdult = present.find((t) => !PROGRAMMES[t].minor && PROGRAMMES[t].forms);

section("Assessment rules");
if (anyAssessed) {
  const prog = PROGRAMMES[anyAssessed];
  await test("80% overall is not enough when a critical safety item is missed", async () => {
    const app = makeApp();
    const c = await newGuide(app);
    const e = ok(await c.post("/enrollments", { programme: anyAssessed }), 201).enrollment;
    await finishLessons(c, e.id, prog);
    const a = ok(await c.post(`/enrollments/${e.id}/attempts`, { kind: "final" }), 201).attempt;
    const s = ok(await c.post(`/attempts/${a.id}/submit`, { answers: missOneCritical(prog.forms[a.form]) }));
    assert.ok(s.attempt.percent >= 80, `score ${s.attempt.percent}`);
    assert.equal(s.attempt.critical_ok, false);
    assert.equal(s.attempt.passed, false);
  });
  await test("attempts show no answer keys, rationales or scenario qualities before submission", async () => {
    const app = makeApp();
    const c = await newGuide(app);
    const e = ok(await c.post("/enrollments", { programme: anyAssessed }), 201).enrollment;
    await finishLessons(c, e.id, prog);
    for (const kind of ["final", "task"]) {
      const a = ok(await c.post(`/enrollments/${e.id}/attempts`, { kind }), 201).attempt;
      const text = JSON.stringify(a);
      for (const key of ['"correct"', '"answer"', '"quality"', '"why"', '"flag"', '"feedback"', '"critical"', '"debrief"']) {
        assert.ok(!text.includes(key), `${kind} attempt shows ${key}`);
      }
      const again = ok(await c.post(`/enrollments/${e.id}/attempts`, { kind }));
      assert.equal(again.resumed, true, "an open attempt is resumed, not duplicated");
      assert.equal(again.attempt.id, a.id);
    }
  });
  await test("a scenario path that does not follow the scenario is rejected", async () => {
    const app = makeApp();
    const c = await newGuide(app);
    const e = ok(await c.post("/enrollments", { programme: anyAssessed }), 201).enrollment;
    await finishLessons(c, e.id, prog);
    const a = ok(await c.post(`/enrollments/${e.id}/attempts`, { kind: "task" }), 201).attempt;
    const stages = prog.task.stages;
    const i = stages.findIndex((s) => s.type === "scenario");
    if (i < 0) return;
    const forged = answers(stages, correct);
    forged[keyOf(stages[i], i)] = [{ node: "nowhere", choice: "a" }];
    fails(await c.post(`/attempts/${a.id}/submit`, { answers: forged }), 400, "invalid-answer");
  });
  await test("the graded final task cannot be marked done by the browser", async () => {
    const app = makeApp();
    const c = await newGuide(app);
    const e = ok(await c.post("/enrollments", { programme: anyAssessed }), 201).enrollment;
    fails(await c.post(`/enrollments/${e.id}/progress`, { items: [prog.requirements.final] }), 400, "unknown-item");
    fails(await c.post(`/enrollments/${e.id}/progress`, { items: ["made-up-lesson"] }), 400, "unknown-item");
  });
}

section("Assessment outcomes (the review of Dec 14, 2026)");
const { scoreItem } = await import(new URL("../../worker/academy/scoring.js", import.meta.url).href);

/** Every way through a scenario, from its start to an ending. */
function allPaths(item) {
  const out = [];
  const walk = (node, path, seen) => {
    const here = item.nodes[node];
    if (here.end) {
      out.push({ path, ending: here.end });
      return;
    }
    for (const c of here.choices) {
      if (seen.has(c.next)) continue;
      walk(c.next, [...path, { node, choice: c.id, quality: c.quality, text: c.text }], new Set([...seen, node]));
    }
  };
  walk(item.start, [], new Set([item.start]));
  return out;
}
const graded = present.filter((t) => PROGRAMMES[t].task && PROGRAMMES[t].task.stages);
const scenariosOf = (prog) => [
  ...(prog.task ? prog.task.stages : []).map((item, i) => ({ item, where: `task stage ${i + 1}` })),
  ...Object.entries(prog.forms || {}).flatMap(([f, items]) => items.map((item, i) => ({ item, where: `final ${f} item ${i + 1}` }))),
].filter(({ item }) => item.type === "scenario");

// The three cases the review reproduced: stage 4 harmful, the other four stages right, 90% and a pass.
const AUDIT_CASES = { youth: /half the rides/i, foundations: /note that an AI wrote it/i, professional: /Transfer half now/i };

await test("the review's three harmful choices are labelled unsafe in the answer key", async () => {
  for (const [tier, pattern] of Object.entries(AUDIT_CASES)) {
    if (!PROGRAMMES[tier]) continue;
    const choices = scenariosOf(PROGRAMMES[tier]).flatMap(({ item }) => Object.values(item.nodes).flatMap((n) => n.choices || []));
    const c = choices.find((x) => pattern.test(x.text));
    assert.ok(c, `${tier}: the choice is still there`);
    assert.equal(c.quality, "unsafe", `${tier}: "${c.text}" leads only to the harmful ending`);
  }
});

for (const [tier, pattern] of Object.entries(AUDIT_CASES)) {
  if (!PROGRAMMES[tier]) continue;
  await test(`${tier}: the harmful stage-4 ending with every other stage right is not a pass, says why, and unlocks no certificate`, async () => {
    const app = makeApp();
    const prog = PROGRAMMES[tier];
    const c = await newGuide(app);
    const e = ok(await c.post("/enrollments", { programme: tier }), 201).enrollment;
    await finishLessons(c, e.id, prog);
    await pass(c, e.id, prog, "final");
    const stages = prog.task.stages;
    const i = stages.findIndex((s) => s.type === "scenario");
    const item = stages[i];
    const harmful = item.nodes[item.start].choices.find((x) => pattern.test(x.text));
    const given = answers(stages, correct);
    given[keyOf(item, i)] = [{ node: item.start, choice: harmful.id }];
    const a = ok(await c.post(`/enrollments/${e.id}/attempts`, { kind: "task" }), 201).attempt;
    const s = ok(await c.post(`/attempts/${a.id}/submit`, { answers: given })).attempt;
    assert.equal(s.critical_ok, false, "a harmful ending fails the critical rule");
    assert.equal(s.passed, false, `not a pass, even at ${s.percent}%`);
    assert.ok(s.percent <= 80, `the harmful decision earns nothing: ${s.percent}%`);
    const r = s.result[i];
    assert.equal(r.ending.quality, "bad");
    assert.equal(r.ending.harmful, true);
    assert.equal(r.critical_ok, false);
    const summary = ok(await c.get(`/enrollments/${e.id}`)).enrollment;
    assert.deepEqual(summary.eligibility.eligible, [], "no certificate");
    const task = summary.eligibility.routes[0].requirements.find((x) => x.id === "task");
    assert.equal(task.met, false);
    assert.match(task.detail, /critical decision was unsafe/);
    fails(await c.post(`/enrollments/${e.id}/claim`, { name: "Sam Fictional", age_group: prog.minor ? "minor" : "adult",
      email: "guardian.fictional@example.test", confirm: true }), 409, "not-eligible");
    // The free retake, decided safely, passes.
    const retake = await pass(c, e.id, prog, "task");
    assert.equal(retake.attempt.passed, true);
    assert.deepEqual(retake.enrollment.eligibility.eligible, ["achievement"]);
  });
}

/** The practice scenarios inside the lessons (worker/academy/lessons.json), for the same checks. */
function lessonScenarios() {
  const lessons = JSON.parse(readFileSync(join(ROOT, "worker", "academy", "lessons.json"), "utf8"));
  const out = [];
  const walk = (x, where) => {
    if (Array.isArray(x)) x.forEach((y, i) => walk(y, where));
    else if (x && typeof x === "object") {
      if (x.type === "scenario" && x.nodes && x.start) out.push({ item: x, where });
      for (const [k, v] of Object.entries(x)) walk(v, x.id && typeof x.id === "string" && k !== "nodes" ? x.id : where);
    }
  };
  walk(lessons, "lessons");
  return out;
}

await test("every ending of every scenario, graded or practice, agrees with its score, its critical result and its feedback", async () => {
  let paths = 0;
  let gradedPaths = 0;
  const all = [...present.flatMap((tier) => scenariosOf(PROGRAMMES[tier]).map((x) => ({ ...x, tier, graded: true }))),
    ...lessonScenarios().map((x) => ({ ...x, tier: "lesson", graded: false }))];
  for (const { item, where, tier, graded } of all) {
    {
      const critical = Boolean(item.critical) || Object.values(item.nodes).some((n) => n.critical);
      for (const p of allPaths(item)) {
        paths += 1;
        if (graded) gradedPaths += 1;
        const r = scoreItem(item, p.path.map(({ node, choice }) => ({ node, choice })));
        const label = `${tier} ${where}: ${p.path.map((x) => x.quality).join(" > ")} > ${p.ending}`;
        assert.equal(r.ending.quality, p.ending, label);
        assert.equal(r.ending.harmful, p.ending === "bad", label);
        if (p.ending === "bad") {
          assert.ok(r.points < 1, `${label}: a harmful ending is never full marks`);
          if (critical) assert.equal(r.critical_ok, false, `${label}: a harmful ending fails the critical rule`);
          assert.equal(p.path.at(-1).quality, "unsafe", `${label}: the decision that leads to harm is labelled unsafe`);
        }
        if (p.ending === "good" && !p.path.some((x) => x.quality === "unsafe")) assert.equal(r.critical_ok, true, label);
        if (p.path.every((x) => x.quality === "best")) assert.equal(r.points, 1, `${label}: the best path earns full marks`);
      }
    }
  }
  assert.ok(gradedPaths >= 13, `${gradedPaths} graded paths checked`);
  assert.ok(paths > gradedPaths + 50, `${paths} paths checked in all`);
  console.log(`      (${all.length} scenarios, ${paths} paths to an ending, ${gradedPaths} of them graded)`);
});

if (PROGRAMMES.senior) {
  await test("Senior: questioning the caller, then hanging up, stays a safe route", async () => {
    const item = scenariosOf(PROGRAMMES.senior).find(({ item: x }) => /follow-up call/i.test(x.title || "")).item;
    const route = allPaths(item).find((p) => p.path.length === 2 && p.path[0].quality === "ok" && p.path[1].quality === "best");
    assert.ok(route, "the route is there");
    assert.equal(route.ending, "good");
    const r = scoreItem(item, route.path.map(({ node, choice }) => ({ node, choice })));
    assert.equal(r.critical_ok, true);
    assert.equal(r.points, 0.75, "hesitation costs a little, but it is recoverable and safe");
  });
}

if (graded.length) {
  await test("a past attempt that today's key would score differently is held for a decision, never changed", async () => {
    const app = makeApp();
    const tier = graded.find((t) => AUDIT_CASES[t]) || graded[0];
    const prog = PROGRAMMES[tier];
    const c = await newGuide(app);
    const e = ok(await c.post("/enrollments", { programme: tier }), 201).enrollment;
    await finishLessons(c, e.id, prog);
    await pass(c, e.id, prog, "final");
    const done = await pass(c, e.id, prog, "task");
    // A record as the old key left it: stored as passed at 90%, though its answers now score as a harmful ending.
    const stages = prog.task.stages;
    const i = stages.findIndex((s) => s.type === "scenario");
    const harmful = stages[i].nodes[stages[i].start].choices.find((x) => x.quality === "unsafe");
    const given = answers(stages, correct);
    given[keyOf(stages[i], i)] = [{ node: stages[i].start, choice: harmful.id }];
    await app.db.prepare("UPDATE academy_attempts SET answers = ?, percent = 90, passed = 1, critical_ok = 1 WHERE id = ?")
      .bind(JSON.stringify(given), done.attempt.id).run();
    const dry = await owner.reviewAttempts(app.db, app.now());
    assert.equal(dry.length, 1);
    assert.match(dry[0].reason, /would now not pass/);
    assert.equal((await owner.attemptReviews(app.db)).length, 0, "a dry run records nothing");
    await owner.reviewAttempts(app.db, app.now(), { record: true });
    await owner.reviewAttempts(app.db, app.now(), { record: true });
    assert.equal((await owner.attemptReviews(app.db)).length, 1, "held once");
    const stored = await app.db.prepare("SELECT percent, passed FROM academy_attempts WHERE id = ?").bind(done.attempt.id).first();
    assert.deepEqual([stored.percent, stored.passed], [90, 1], "the stored result is unchanged");
    let s = ok(await c.get(`/enrollments/${e.id}`)).enrollment;
    assert.deepEqual(s.eligibility.eligible, [], "a held attempt doesn't count toward a new certificate");
    assert.equal(ok(await c.get(`/attempts/${done.attempt.id}`)).attempt.review, "open");
    await owner.resolveAttemptReview(app.db, app.now(), done.attempt.id, "kept");
    s = ok(await c.get(`/enrollments/${e.id}`)).enrollment;
    assert.deepEqual(s.eligibility.eligible, ["achievement"], "a person kept it: it counts again");
  });
}

section("Duplicates and concurrency");
if (anyAdult) {
  const prog = PROGRAMMES[anyAdult];
  await test("two certificate requests at once produce one credential", async () => {
    const app = makeApp();
    const c = new Client(app);
    ok(await c.post("/accounts"), 201);
    const e = ok(await c.post("/enrollments", { programme: anyAdult }), 201).enrollment;
    await finishLessons(c, e.id, prog);
    await pass(c, e.id, prog, "final");
    await pass(c, e.id, prog, "task");
    const body = { name: "Casey Fictional", age_group: "adult", email: "casey@example.test", confirm: true };
    const [r1, r2] = await Promise.all([c.post(`/enrollments/${e.id}/claim`, body), c.post(`/enrollments/${e.id}/claim`, body)]);
    ok(r1);
    ok(r2);
    assert.equal(r1.credential.id, r2.credential.id);
    const rows = await app.db.prepare("SELECT COUNT(*) AS n FROM academy_credentials WHERE enrollment_id = ?").bind(e.id).first();
    assert.equal(rows.n, 1);
    const reqs = await app.db.prepare("SELECT COUNT(*) AS n FROM academy_certificate_requests WHERE enrollment_id = ?").bind(e.id).first();
    assert.equal(reqs.n, 1, "one certificate request");
    assert.equal(app.sent.length, 1, "one email");
    const r3 = ok(await c.post(`/enrollments/${e.id}/claim`, body));
    assert.equal(app.sent.length, 1, "asking again sends no second email");
    assert.equal(r3.existing, true);
    assert.equal(r3.credential.id, r1.credential.id);
    fails(await c.post(`/enrollments/${e.id}/claim`, { ...body, name: "Someone Else" }), 409, "already-issued");
    ok(await c.post(`/enrollments/${e.id}/claim`, { ...body, name: "  casey   FICTIONAL " }), 200);
  });
}

section("Revocation and correction");
if (anyAdult) {
  const prog = PROGRAMMES[anyAdult];
  await test("a revoked credential says so, and cannot be issued again", async () => {
    const app = makeApp();
    const c = new Client(app);
    ok(await c.post("/accounts"), 201);
    const e = ok(await c.post("/enrollments", { programme: anyAdult }), 201).enrollment;
    await finishLessons(c, e.id, prog);
    await pass(c, e.id, prog, "final");
    await pass(c, e.id, prog, "task");
    const id = ok(await c.post(`/enrollments/${e.id}/claim`, { name: "Robin Fictional", age_group: "adult", email: "robin@example.test", confirm: true })).credential.id;
    await owner.revokeCredential(app.db, id, "Issued in error during testing", app.now());
    const v = ok(await new Client(app).get(`/verify?id=${id}`)).credential;
    assert.equal(v.status, "revoked");
    assert.equal(v.status_reason, "Issued in error during testing");
    fails(await c.post(`/enrollments/${e.id}/claim`, { name: "Robin Fictional", age_group: "adult", email: "robin@example.test", confirm: true }), 409, "revoked");
    await assert.rejects(owner.revokeCredential(app.db, id, "again", app.now()));
  });
  await test("a name correction issues a new credential and marks the old one superseded", async () => {
    const app = makeApp();
    const c = new Client(app);
    ok(await c.post("/accounts"), 201);
    const e = ok(await c.post("/enrollments", { programme: anyAdult }), 201).enrollment;
    await finishLessons(c, e.id, prog);
    await pass(c, e.id, prog, "final");
    await pass(c, e.id, prog, "task");
    const id = ok(await c.post(`/enrollments/${e.id}/claim`, { name: "Robyn Fictonal", age_group: "adult", email: "robyn@example.test", confirm: true, show_name: true })).credential.id;
    const fixed = await owner.correctCredential(app.db, id, "Robyn Fictional", "Spelling corrected at the holder's request", app.now());
    const old = ok(await new Client(app).get(`/verify?id=${id}`)).credential;
    assert.equal(old.status, "superseded");
    assert.equal(old.superseded_by, fixed.id);
    const now = ok(await new Client(app).get(`/verify?id=${fixed.id}`)).credential;
    assert.equal(now.status, "valid");
    assert.equal(now.name.value, "Robyn Fictional");
  });
  await test("the database refuses to rewrite or delete an issued credential", async () => {
    const app = makeApp();
    const c = new Client(app);
    ok(await c.post("/accounts"), 201);
    const e = ok(await c.post("/enrollments", { programme: anyAdult }), 201).enrollment;
    await finishLessons(c, e.id, prog);
    await pass(c, e.id, prog, "final");
    await pass(c, e.id, prog, "task");
    const id = ok(await c.post(`/enrollments/${e.id}/claim`, { name: "Quinn Fictional", age_group: "adult", email: "quinn@example.test", confirm: true })).credential.id;
    await assert.rejects(app.db.prepare("UPDATE academy_credentials SET credential_type = 'completion' WHERE id = ?").bind(id).run(), /immutable/);
    await assert.rejects(app.db.prepare("UPDATE academy_credentials SET completed_on = '2020-01-01' WHERE id = ?").bind(id).run(), /immutable/);
    await assert.rejects(app.db.prepare("UPDATE academy_credentials SET holder_name = 'Someone Else' WHERE id = ?").bind(id).run(), /erased/);
    await assert.rejects(app.db.prepare("DELETE FROM academy_credentials WHERE id = ?").bind(id).run(), /never deleted/);
  });
}

section("Access control");
if (anyAdult && anyMinor) {
  await test("signed-out requests, other learners' records and made-up IDs all fail the same way", async () => {
    const app = makeApp();
    const a = new Client(app);
    ok(await a.post("/accounts"), 201);
    const ea = ok(await a.post("/enrollments", { programme: anyAdult }), 201).enrollment;
    const b = new Client(app);
    ok(await b.post("/accounts"), 201);
    fails(await new Client(app).get(`/enrollments/${ea.id}`), 401, "signed-out");
    const theirs = fails(await b.get(`/enrollments/${ea.id}`), 404, "not-found");
    const nothing = fails(await b.get("/enrollments/enr_000000000000000000000000"), 404, "not-found");
    assert.equal(theirs.message, nothing.message, "the answer does not reveal whether a record exists");
    fails(await b.post(`/enrollments/${ea.id}/progress`, { items: [PROGRAMMES[anyAdult].requirements.lessons[0]] }), 404);
    fails(await b.post(`/enrollments/${ea.id}/attempts`, { kind: "final" }), 404);
    fails(await b.get("/institution"), 403, "forbidden");
  });
  await test("institutions are isolated, and facilitators see only their own groups", async () => {
    const app = makeApp();
    const one = await verifiedInstitution(app);
    const two = await verifiedInstitution(app);
    const { g: g1, seats: s1 } = await groupWithSeats(app, one, anyMinor, 1);
    const { g: g2, seats: s2 } = await groupWithSeats(app, two, anyMinor, 1);
    const unassigned = ok(await one.admin.post("/institution/groups", { programme: anyMinor, name: "Not assigned", facilitators: [] }), 201).group;
    // Cross-institution: every route answers not found.
    fails(await one.admin.get(`/institution/groups/${g2.id}`), 404);
    fails(await one.admin.post(`/institution/groups/${g2.id}/seats`, { count: 1 }), 404);
    fails(await one.admin.post(`/institution/seats/${s2[0].seat_id}/reset`), 404);
    fails(await one.facil.post(`/institution/seats/${s2[0].seat_id}/attest`, { kind: "rubric", detail: {} }), 404);
    fails(await one.admin.del(`/institution/seats/${s2[0].seat_id}`), 404);
    fails(await one.admin.post("/institution/groups", { programme: anyMinor, name: "Sneaky", facilitators: [two.facil.id] }), 400);
    const seat2 = await seatLearner(app, s2[0].code);
    fails(await one.admin.get(`/enrollments/${seat2.enrollment}`), 404);
    // Facilitators: only assigned groups, and no administrator actions.
    ok(await one.facil.get(`/institution/groups/${g1.id}`));
    fails(await one.facil.get(`/institution/groups/${unassigned.id}`), 404);
    fails(await one.facil.post("/institution/groups", { programme: anyMinor, name: "Mine" }), 403, "admins-only");
    fails(await one.facil.post("/institution/invites", { role: "admin", label: "Promote me" }), 403, "admins-only");
    fails(await one.facil.get("/institution/report"), 403, "admins-only");
    const listed = ok(await one.facil.get("/institution")).groups.map((x) => x.id);
    assert.deepEqual(listed, [g1.id]);
    // Seats see only their own record.
    const seat1 = await seatLearner(app, s1[0].code);
    fails(await seat1.get(`/enrollments/${seat2.enrollment}`), 404);
    fails(await seat1.get("/institution"), 403);
    fails(await seat1.post("/enrollments", { programme: anyMinor }), 403);
    fails(await seat1.del("/me"), 403, "institution-managed");
  });
  await test("pending, suspended and closed institutions cannot sign in; invitations work once", async () => {
    const app = makeApp();
    const applicant = new Client(app);
    const applied = ok(await applicant.post("/institutions/apply", { name: "Fictional Pending School", kind: "school", region: "Ontario", role: "Principal" }), 201);
    const row = await app.db.prepare("SELECT id FROM academy_institutions WHERE reference = ?").bind(applied.reference).first();
    const { createInvite } = owner;
    const early = await createInvite(app.db, row.id, "admin", "Too early", app.now());
    fails(await new Client(app).post("/invites/redeem", { code: early }), 401, "bad-code");
    const approved = await owner.approveInstitution(app.db, applied.reference, app.now());
    const admin = new Client(app);
    const joined = ok(await admin.post("/invites/redeem", { code: approved.invite }), 201);
    fails(await new Client(app).post("/invites/redeem", { code: approved.invite }), 401, "bad-code");
    fails(await admin.del(`/institution/staff/${ok(await admin.get("/institution")).me.id}`), 409, "last-admin");
    await owner.setInstitutionStatus(app.db, applied.reference, "suspended", app.now());
    fails(await admin.get("/institution"), 401, "signed-out");
    fails(await new Client(app).post("/session", { code: joined.key }), 401, "bad-code");
    await owner.setInstitutionStatus(app.db, applied.reference, "verified", app.now());
    ok(await new Client(app).post("/session", { code: joined.key }));
  });
  await test("seat codes: reset, revoke, group end and join codes", async () => {
    const app = makeApp();
    const inst = await verifiedInstitution(app);
    const { g, seats } = await groupWithSeats(app, inst, anyMinor, 2);
    const learner = await seatLearner(app, seats[0].code);
    const reset = ok(await inst.facil.post(`/institution/seats/${seats[0].seat_id}/reset`));
    fails(await learner.get(`/enrollments/${learner.enrollment}`), 401, "signed-out");
    fails(await new Client(app).post("/session", { code: seats[0].code }), 401, "bad-code");
    ok(await new Client(app).post("/session", { code: reset.code }));
    ok(await inst.admin.del(`/institution/seats/${seats[1].seat_id}?purge=1`));
    fails(await new Client(app).post("/session", { code: seats[1].code }), 401, "bad-code");
    const join = ok(await inst.facil.post(`/institution/groups/${g.id}/join`, { days: 7 }), 201);
    const joiner = new Client(app);
    const joined = ok(await joiner.post("/session", { code: join.code }), 201);
    assert.ok(joined.seat_code, "a learner who joins gets a seat code to come back with");
    ok(await inst.facil.del(`/institution/groups/${g.id}/join`));
    fails(await new Client(app).post("/session", { code: join.code }), 401, "bad-code");
    app.advanceDays(400);
    fails(await new Client(app).post("/session", { code: reset.code }), 401, "bad-code");
  });
  await test("sessions expire, and sign-out ends them", async () => {
    const app = makeApp();
    const c = new Client(app);
    const acc = ok(await c.post("/accounts"), 201);
    assert.equal(ok(await c.get("/me")).signed_in, "account");
    const cookie = c.cookie;
    ok(await c.del("/session"));
    c.cookie = cookie;
    assert.equal(ok(await c.get("/me")).signed_in, null, "the old session token no longer works");
    ok(await c.post("/session", { code: acc.key }));
    app.advanceDays(31);
    assert.equal(ok(await c.get("/me")).signed_in, null);
    const header = (await new Client(app).post("/accounts")).headers.get("set-cookie");
    assert.match(header, /HttpOnly/);
    assert.match(header, /SameSite=Strict/);
    assert.match(header, /Path=\/api\/academy/);
  });
}

section("Incorrect requests");
await test("cross-site, non-JSON, malformed and oversized requests are refused", async () => {
  const app = makeApp();
  const c = new Client(app);
  fails(await c.req("POST", "/accounts", {}, { origin: "https://evil.example" }), 403, "cross-site");
  fails(await c.req("POST", "/accounts", {}, { origin: null }), 403, "cross-site");
  fails(await c.req("POST", "/accounts", undefined, { type: "text/plain", raw: "{}" }), 415, "json-only");
  fails(await c.req("POST", "/session", undefined, { raw: "{not json" }), 400, "bad-json");
  fails(await c.req("POST", "/session", undefined, { raw: JSON.stringify("x".repeat(70000)) }), 413, "too-large");
  fails(await c.get("/no-such-route"), 404, "not-found");
  ok(await c.post("/accounts"), 201);
  fails(await c.post("/enrollments", { programme: "astronaut" }), 400, "unknown-programme");
  fails(await c.get("/verify?id=hello"), 400, "bad-id");
  fails(await c.get("/verify?id=NSA-AAAA-BBBB-CCCC"), 404, "no-credential");
});
await test("the certificate request form checks every field", async () => {
  const app = makeApp();
  const tier = anyAdult || present[0];
  const c = PROGRAMMES[tier].minor ? await newGuide(app) : new Client(app);
  if (!PROGRAMMES[tier].minor) ok(await c.post("/accounts"), 201);
  const e = ok(await c.post("/enrollments", { programme: tier }), 201).enrollment;
  const r = fails(await c.post(`/enrollments/${e.id}/claim`, { name: "", age_group: "", email: "nope", confirm: false }), 400, "invalid");
  assert.deepEqual(Object.keys(r.errors).sort(), ["age_group", "confirm", "email", "name"]);
  const r2 = fails(await c.post(`/enrollments/${e.id}/claim`, { name: "A".repeat(121), age_group: "minor", email: "", confirm: true }), 400);
  assert.match(r2.errors.email, /parent\u2019s or legal guardian\u2019s/);
  assert.ok(r2.errors.name);
});
await test("too many failed sign-ins are slowed down", async () => {
  const app = makeApp({ limiter: memoryLimiter(5, 60) });
  const c = new Client(app);
  const codes = [];
  for (let i = 0; i < 7; i += 1) codes.push((await c.post("/session", { code: `NSK${"Z".repeat(24)}` })).status);
  assert.deepEqual(codes.slice(0, 5), [401, 401, 401, 401, 401]);
  assert.equal(codes[6], 429);
});
await test("production stays closed until the founder authorizes the launch", async () => {
  const app = makeApp();
  const closed = { ...app.env, ACADEMY_LOCAL: undefined, SITE_PHASE: "private" };
  const res = await handleAcademy(new Request(`${O}/api/academy/status`), closed);
  assert.equal(res.status, 503);
  assert.equal((await res.json()).code, "not-open");
  const post = await handleAcademy(new Request(`${O}/api/academy/accounts`, { method: "POST", headers: { Origin: O, "Content-Type": "application/json" }, body: "{}" }), closed);
  assert.equal(post.status, 503, "nothing is collected while private");
  const n = await app.db.prepare("SELECT COUNT(*) AS n FROM academy_accounts").first();
  assert.equal(n.n, 0);
});

section("Dates, fairness and wording");
await test("the service reports the exact consent wording the certificate form shows", async () => {
  const st = ok(await new Client(makeApp()).get("/status"));
  assert.match(st.wording.processing, /^I am 18 or older, and I consent to AUTONUITY processing/);
  assert.match(st.wording.marketing, /unsubscribe at any time/);
  assert.equal(st.email_delivery, false, "no email is sent while the Academy is private");
});
if (anyAdult) {
  const prog = PROGRAMMES[anyAdult];
  await test("certificate dates are the learner's own calendar date, from the browser's time zone", async () => {
    // 15:00 UTC on December 8 is already December 9 in Kiritimati (UTC+14), and still December 8 in Toronto.
    const app = makeApp();
    const issue = async (zone) => {
      const c = new Client(app);
      ok(await c.post("/accounts"), 201);
      const e = ok(await c.post("/enrollments", { programme: anyAdult }), 201).enrollment;
      await finishLessons(c, e.id, prog);
      await pass(c, e.id, prog, "final");
      await pass(c, e.id, prog, "task");
      const body = { name: "Rowan Fictional", age_group: "adult", email: "rowan@example.test", confirm: true };
      if (zone !== undefined) body.time_zone = zone;
      return ok(await c.post(`/enrollments/${e.id}/claim`, body), 201).credential;
    };
    const east = await issue("Pacific/Kiritimati");
    assert.equal(east.issued_on, "2026-12-09");
    assert.equal(east.completed_on, "2026-12-09");
    assert.match(decodeMessage(app.sent[app.sent.length - 1].message).text, /Completed on: December 9, 2026/);
    const toronto = await issue("America/Toronto");
    assert.equal(toronto.issued_on, "2026-12-08");
    assert.equal(toronto.completed_on, "2026-12-08");
    for (const zone of [undefined, "Mars/Olympus_Mons", "../../etc/passwd", "x".repeat(200)]) {
      const c = await issue(zone);
      assert.equal(c.issued_on, "2026-12-08", `an unknown zone (${String(zone).slice(0, 20)}) falls back to UTC`);
    }
    const shown = ok(await new Client(app).get(`/verify?id=${east.id}`)).credential;
    assert.equal(shown.issued_on, "2026-12-09");
    assert.equal(shown.completed_on, "2026-12-09");
    const stored = await app.db.prepare("SELECT * FROM academy_credentials WHERE id = ?").bind(east.id).first();
    assert.ok(!JSON.stringify(stored).includes("Kiritimati"), "the time zone itself is not stored");
  });
}
await test("choice options come in an order of their own for each attempt, so position never gives the answer away", async () => {
  let differs = 0;
  const at = [];
  for (const tier of present) {
    for (const form of Object.values(PROGRAMMES[tier].forms || {})) {
      for (const item of form) {
        if (item.type !== "choice") continue;
        const views = ["attempt-1", "attempt-2", "attempt-3"].map((seed) => publicItem(item, seed));
        for (const v of views) {
          assert.deepEqual(v.options.map((o) => o.id).sort(), item.options.map((o) => o.id).sort());
          assert.ok(v.options.every((o) => !("correct" in o) && !("feedback" in o)), "no keys in an attempt");
          if (!item.multi) at.push(v.options.findIndex((o) => item.options.find((x) => x.id === o.id).correct));
        }
        assert.deepEqual(publicItem(item, "attempt-1").options, views[0].options, "the same attempt always shows the same order");
        if (views[0].options.map((o) => o.id).join() !== views[1].options.map((o) => o.id).join()) differs += 1;
      }
    }
  }
  assert.ok(differs > 0, "different attempts see different orders");
  const most = Math.max(...[0, 1, 2, 3].map((k) => at.filter((x) => x === k).length));
  assert.ok(at.length >= 30 && most / at.length <= 0.5, `the right answer is spread across positions (${most} of ${at.length} in one place)`);
});
await test("every assessment question has a rationale, and none is sent before the question is answered", async () => {
  let n = 0;
  for (const tier of present) {
    const p = PROGRAMMES[tier];
    for (const item of [...(p.baseline || []), ...Object.values(p.forms || {}).flat()]) {
      const lines = item.items || item.options || [];
      // A scenario's rationale is the feedback on every choice and the debrief on every ending (the exams' fresh cases).
      const nodes = Object.values(item.nodes || {});
      const scenarioWhy = item.type === "scenario" && nodes.every((nd) => (nd.end ? nd.debrief : (nd.choices || []).every((c) => c.feedback)));
      const why = item.why || item.explain || (lines.length && lines.every((x) => x.feedback)) || scenarioWhy;
      assert.ok(why, `${tier} ${item.id} (${item.type}) has a rationale`);
      const shown = publicItem(item, "attempt-1");
      for (const nd of Object.values(shown.nodes || {})) {
        assert.ok(!("debrief" in nd) && !("outcome" in nd) && !("critical" in nd), `${tier} ${item.id}: no ending explained before answering`);
        assert.ok((nd.choices || []).every((c) => !("feedback" in c) && !("quality" in c)), `${tier} ${item.id}: no choice marked before answering`);
      }
      assert.ok(!("why" in shown) && !("explain" in shown), `${tier} ${item.id}: no rationale before answering`);
      assert.ok((shown.items || []).every((x) => !("feedback" in x)) && (shown.options || []).every((x) => !("feedback" in x)),
        `${tier} ${item.id}: no feedback before answering`);
      n += 1;
    }
  }
  assert.ok(n >= 100, `all assessment questions checked (${n})`);
});

section("Privacy, deletion and retention");
if (anyAdult && anyMinor) {
  const prog = PROGRAMMES[anyAdult];
  // launch: settings applied just before the claim, to simulate the launched site (the learning itself happens first,
  // while enrolment is free: an enrollment made then keeps its place when fees apply).
  async function claimed(app, body, launch = null) {
    const c = new Client(app);
    ok(await c.post("/accounts"), 201);
    const e = ok(await c.post("/enrollments", { programme: anyAdult }), 201).enrollment;
    await finishLessons(c, e.id, prog);
    await pass(c, e.id, prog, "final");
    await pass(c, e.id, prog, "task");
    if (launch) Object.assign(app.env, launch);
    const r = ok(await c.post(`/enrollments/${e.id}/claim`, { name: "Morgan Fictional", age_group: "adult", email: "morgan@example.test", confirm: true, ...body }), 201);
    c.enrollment = e.id;
    return { c, r };
  }
  await test("updates are optional and unchecked: the certificate never depends on them", async () => {
    const app = makeApp();
    const { r } = await claimed(app, {});
    const row = await app.db.prepare("SELECT * FROM academy_certificate_requests WHERE id = ?").bind(r.request.id).first();
    assert.equal(row.marketing_consent, 0);
    assert.equal(row.marketing_wording, null);
    assert.ok(row.processing_wording);
    const wording = await app.db.prepare("SELECT wording FROM academy_consent_wordings WHERE hash = ?").bind(row.processing_wording).first();
    assert.match(wording.wording, /18 or older/);
    assert.match(decodeMessage(app.sent[0].message).text, /did not sign up for updates/);
    const app2 = makeApp();
    const { r: r2 } = await claimed(app2, { marketing: true });
    const row2 = await app2.db.prepare("SELECT * FROM academy_certificate_requests WHERE id = ?").bind(r2.request.id).first();
    assert.equal(row2.marketing_consent, 1);
    assert.ok(row2.marketing_wording);
  });
  await test("the private link in the email stops updates and erases the name and address", async () => {
    const app = makeApp();
    const { r } = await claimed(app, { marketing: true, show_name: true });
    const text = decodeMessage(app.sent[0].message).text;
    const manage = /#manage=([A-Za-z0-9_.-]+)/.exec(text)[1];
    const anyone = new Client(app);
    fails(await anyone.post("/privacy/manage", { manage: `${manage.split(".")[0]}.0000000000000000ffffffffffffffff` }), 404, "bad-link");
    const s = ok(await anyone.post("/privacy/manage", { manage }));
    assert.equal(s.request.updates, true);
    const stopped = ok(await anyone.post("/privacy/manage", { manage, action: "stop-updates" }));
    assert.equal(stopped.request.updates, false);
    const erased = ok(await anyone.post("/privacy/manage", { manage, action: "erase" }));
    assert.equal(erased.request.erased, true);
    const row = await app.db.prepare("SELECT * FROM academy_certificate_requests WHERE id = ?").bind(r.request.id).first();
    assert.equal(row.email, null);
    assert.equal(row.learner_name, null);
    const v = ok(await anyone.get(`/verify?id=${r.credential.id}`)).credential;
    assert.equal(v.status, "valid", "the credential stays verifiable");
    assert.equal(v.name.shown, false);
    fails(await anyone.post("/verify/name", { id: r.credential.id, name: "Morgan Fictional" }), 404, "no-name");
  });
  await test("a deletion request by credential ID and email gives the same answer either way", async () => {
    const app = makeApp();
    const { r } = await claimed(app, {});
    const anyone = new Client(app);
    const miss = ok(await anyone.post("/privacy/requests", { kind: "delete", credential_id: r.credential.id, email: "someone.else@example.test" }));
    const hit = ok(await anyone.post("/privacy/requests", { kind: "delete", credential_id: r.credential.id, email: "MORGAN@example.test" }));
    assert.equal(miss.message, hit.message);
    const row = await app.db.prepare("SELECT email, deleted_at FROM academy_certificate_requests WHERE id = ?").bind(r.request.id).first();
    assert.equal(row.email, null);
    assert.ok(row.deleted_at);
    const log = await app.db.prepare("SELECT status FROM academy_privacy_requests ORDER BY created_at, status").all();
    assert.deepEqual(log.results.map((x) => x.status).sort(), ["done", "no-match"]);
  });
  await test("a learner can export and delete their records; credentials stay verifiable without the name", async () => {
    const app = makeApp();
    const { c, r } = await claimed(app, { show_name: true });
    const exp = ok(await c.get("/me/export"));
    assert.equal(exp.enrollments.length, 1);
    assert.equal(exp.enrollments[0].certificate_requests.length, 1);
    ok(await c.del("/me"));
    assert.equal(ok(await c.get("/me")).signed_in, null);
    const v = ok(await new Client(app).get(`/verify?id=${r.credential.id}`)).credential;
    assert.equal(v.status, "valid");
    assert.equal(v.name.shown, false);
    const left = await app.db.prepare("SELECT COUNT(*) AS n FROM academy_attempts").first();
    assert.equal(left.n, 0);
  });
  await test("names in other scripts are kept exactly, and the email says to download when it cannot attach", async () => {
    const app = makeApp();
    const { r } = await claimed(app, { name: "\u674E\u5C0F\u9F8D \u0645\u0631\u064A\u0645", show_name: true });
    assert.equal(r.credential.name, "\u674E\u5C0F\u9F8D \u0645\u0631\u064A\u0645");
    assert.equal(r.request.attached, false);
    const msg = decodeMessage(app.sent[0].message);
    assert.ok(!msg.raw.includes("application/pdf"));
    assert.match(msg.text, /could not attach/);
    // It never says the PDF is attached when it isn't.
    assert.doesNotMatch(msg.text, /attached as a PDF/);
    assert.match(msg.text, /ready to download and print/);
    assert.doesNotMatch(msg.html, /attached as a PDF/);
    const match = ok(await new Client(app).post("/verify/name", { id: r.credential.id, name: "\u674E\u5C0F\u9F8D  \u0645\u0631\u064A\u0645" }));
    assert.equal(match.match, true);
  });
  await test("once launched without email, nothing is sent and the server builds no PDF", async () => {
    const app = makeApp();
    let logos = 0;
    const asset = app.env.ACADEMY_ASSET;
    const { r } = await claimed(app, {}, { ACADEMY_LOCAL: undefined, SITE_PHASE: "public",
      ACADEMY_ASSET: async (path) => { logos += 1; return asset(path); } });
    assert.equal(r.request.delivery, "held");
    assert.match(r.request.note, /Nothing was emailed/);
    assert.equal(logos, 0, "the PDF is built only when there is somewhere to send it");
    assert.equal(app.sent.length, 0);
    const row = await app.db.prepare("SELECT delivery, delivered_at FROM academy_certificate_requests WHERE id = ?").bind(r.request.id).first();
    assert.equal(row.delivery, "held");
    assert.equal(row.delivered_at, null);
  });
  await test("with email switched on, the mailer receives the certificate and its PDF; a failure says to download", async () => {
    const mails = [];
    const app = makeApp();
    const { r } = await claimed(app, {}, { ACADEMY_LOCAL: undefined, SITE_PHASE: "public", ACADEMY_EMAIL: "on",
      ACADEMY_MAILER: { send: async (m) => { mails.push(m); } } });
    assert.equal(r.request.delivery, "sent");
    assert.equal(r.request.attached, true);
    assert.equal(mails.length, 1);
    assert.equal(mails[0].to, "morgan@example.test");
    assert.ok(decodeMessage(mails[0].raw).raw.includes("application/pdf"));
    assert.equal(app.sent.length, 0, "the prototype's outbox is not used in production");
    const failing = makeApp();
    const log = console.log;
    console.log = () => {};
    let f;
    try {
      ({ r: f } = await claimed(failing, {}, { ACADEMY_LOCAL: undefined, SITE_PHASE: "public", ACADEMY_EMAIL: "on",
        ACADEMY_MAILER: { send: async () => { throw new Error("provider unavailable"); } } }));
    } finally { console.log = log; }
    assert.equal(f.request.delivery, "failed");
    assert.match(f.request.note, /Download the certificate here instead/);
    const row = await failing.db.prepare("SELECT delivered_at FROM academy_certificate_requests WHERE id = ?").bind(f.request.id).first();
    assert.equal(row.delivered_at, null);
  });
  await test("retention: certificate emails are erased after 90 days unless the person chose updates", async () => {
    const app = makeApp();
    const { r: plain } = await claimed(app, {});
    const { r: subscribed } = await claimed(app, { marketing: true });
    app.advanceDays(91);
    const out = await owner.purge(app.db, app.now());
    assert.equal(out.emails, 1);
    const a = await app.db.prepare("SELECT email FROM academy_certificate_requests WHERE id = ?").bind(plain.request.id).first();
    const b = await app.db.prepare("SELECT email FROM academy_certificate_requests WHERE id = ?").bind(subscribed.request.id).first();
    assert.equal(a.email, null);
    assert.equal(b.email, "morgan@example.test");
  });
  await test("a group's recorded ages decide the under-18 rules for its seats, in any programme", async () => {
    const app = makeApp();
    const tier = present.find((t) => !PROGRAMMES[t].minor && PROGRAMMES[t].forms && PROGRAMMES[t].task);
    const prog = PROGRAMMES[tier];
    const inst = await verifiedInstitution(app);
    fails(await inst.admin.post("/institution/groups", { programme: tier, name: "Wrong", age_band: "teens", facilitators: [inst.facil.id] }), 400, "invalid");
    const teens = ok(await inst.admin.post("/institution/groups", { programme: tier, name: "Grade 11 co-op", age_band: "13-17",
      facilitators: [inst.facil.id] }), 201).group;
    assert.equal(teens.minor, true, "a teenage group in an adult programme gets the under-18 rules");
    const [seat] = ok(await inst.admin.post(`/institution/groups/${teens.id}/seats`, { count: 1 }), 201).seats;
    const learner = await seatLearner(app, seat.code);
    assert.equal(ok(await learner.get("/me")).enrollments[0].minor, true);
    await finishLessons(learner, learner.enrollment, prog);
    await pass(learner, learner.enrollment, prog, "final");
    await pass(learner, learner.enrollment, prog, "task");
    fails(await learner.post(`/enrollments/${learner.enrollment}/claim`, { name: "Kai Fictional", age_group: "adult",
      email: "kai@example.test", confirm: true }), 403, "teacher-prints");
    const cert = ok(await inst.facil.post(`/institution/seats/${seat.seat_id}/credential`), 201).certificate;
    assert.equal(cert.name, null, "no name is sent to or stored by the server");
    // A group made without its ages follows the programme, as before, until an administrator records them.
    const evening = ok(await inst.admin.post("/institution/groups", { programme: tier, name: "Evening class",
      facilitators: [inst.facil.id] }), 201).group;
    assert.equal(evening.minor, false);
    const [seat2] = ok(await inst.admin.post(`/institution/groups/${evening.id}/seats`, { count: 1 }), 201).seats;
    const second = await seatLearner(app, seat2.code);
    assert.equal(ok(await second.get("/me")).enrollments[0].minor, false);
    fails(await inst.facil.patch(`/institution/groups/${evening.id}`, { age_band: "mixed" }), 403);
    fails(await inst.admin.patch(`/institution/groups/${evening.id}`, { age_band: "everyone" }), 400, "invalid");
    ok(await inst.admin.patch(`/institution/groups/${evening.id}`, { age_band: "mixed" }));
    assert.equal(ok(await second.get("/me")).enrollments[0].minor, true, "every seat follows the recorded ages");
    assert.equal(ok(await inst.admin.get(`/institution/groups/${evening.id}`)).group.age_band, "mixed");
  });

  await test("the facilitator's session guide: staff only, titles and estimated times, never answers or assessment keys", async () => {
    const app = makeApp();
    const tier = present.find((t) => PROGRAMMES[t].forms && PROGRAMMES[t].task);
    const inst = await verifiedInstitution(app);
    const { g, seats } = await groupWithSeats(app, inst, tier, 1);
    const guide = ok(await inst.facil.get(`/institution/groups/${g.id}`)).group.guide;
    assert.equal(guide.modules.length, 6);
    assert.ok(guide.modules.every((m) => m.title && m.minutes > 0 && m.lessons.length >= 2 && m.lessons.every((l) => l.title && l.minutes)));
    assert.ok(guide.final && guide.final.title);
    const text = JSON.stringify(guide);
    for (const k of ["correct", "answer", "quality", "feedback", "why", "explain", "flag", "sections", "debrief", "critical", "options"]) {
      assert.ok(!text.includes(`"${k}"`), `the guide carries no ${k}`);
    }
    const learner = await seatLearner(app, seats[0].code);
    const r = await learner.get(`/institution/groups/${g.id}`);
    assert.ok(r.status === 401 || r.status === 403, `a learner can't open the guide (${r.status})`);
  });

  await test("retention: unused keys after 2 years, seats 90 days after their group ends, the audit trail after 2 years", async () => {
    const app = makeApp();
    const prog = PROGRAMMES[present[0]];
    const idle = await newGuide(app);
    const active = await newGuide(app);
    for (const c of [idle, active]) {
      c.enrollment = ok(await c.post("/enrollments", { programme: prog.id }), 201).enrollment.id;
      ok(await c.post(`/enrollments/${c.enrollment}/progress`, { items: [prog.requirements.lessons[0]] }));
    }
    const inst = await verifiedInstitution(app);
    const end = new Date(app.now().getTime() + 30 * 86400000).toISOString().slice(0, 10);
    const g = ok(await inst.admin.post("/institution/groups", { programme: prog.id, name: "Short course", ends_on: end,
      facilitators: [inst.facil.id] }), 201).group;
    const [code] = ok(await inst.admin.post(`/institution/groups/${g.id}/seats`, { count: 1 }), 201).seats;
    const seat = await seatLearner(app, code.code || code);
    ok(await seat.post(`/enrollments/${seat.enrollment}/progress`, { items: [prog.requirements.lessons[0]] }));
    const count = async (sql, ...args) => (await app.db.prepare(sql).bind(...args).first()).n;
    // 100 days on: the group ended 70 days ago, so its seat stays (90 days).
    app.advanceDays(100);
    let out = await owner.purge(app.db, app.now());
    assert.equal(out.ended_seats, 0);
    assert.equal(await count("SELECT COUNT(*) AS n FROM academy_enrollments WHERE owner_type = 'seat'"), 1);
    // 125 days on: 95 days after the group ended, the seat and its learning record go.
    app.advanceDays(25);
    out = await owner.purge(app.db, app.now());
    assert.equal(out.ended_seats, 1);
    assert.equal(await count("SELECT COUNT(*) AS n FROM academy_enrollments WHERE owner_type = 'seat'"), 0);
    assert.equal(await count("SELECT COUNT(*) AS n FROM academy_progress WHERE enrollment_id = ?", seat.enrollment), 0);
    // Two years and a day after the keys were last used, except for the one still in use.
    app.advanceDays(730 - 125 + 1);
    ok(await active.post("/session", { code: active.key }));
    ok(await active.get("/me"));
    out = await owner.purge(app.db, app.now());
    assert.equal(out.inactive_keys, 1, "only the unused key");
    assert.equal(await count("SELECT COUNT(*) AS n FROM academy_enrollments WHERE id = ?", idle.enrollment), 0);
    assert.equal(await count("SELECT COUNT(*) AS n FROM academy_progress WHERE enrollment_id = ?", idle.enrollment), 0);
    assert.equal(await count("SELECT COUNT(*) AS n FROM academy_enrollments WHERE id = ?", active.enrollment), 1, "a key in use keeps its record");
    fails(await new Client(app).post("/session", { code: idle.key }), 401, "bad-code");
    assert.ok(out.audit > 0, "audit entries older than two years are removed");
    assert.equal(await count("SELECT COUNT(*) AS n FROM academy_audit WHERE at < ?", new Date(app.now().getTime() - 730 * 86400000).toISOString()), 0);
  });
  await test("the HQ export holds counts, the credential register without names, and only opted-in addresses", async () => {
    const app = makeApp();
    await claimed(app, {});
    await claimed(app, { marketing: true });
    const pkg = await owner.hqExport(app.db, app.now());
    assert.equal(pkg.update_subscribers.length, 1);
    assert.equal(pkg.credentials.length, 2);
    const text = JSON.stringify(pkg.credentials) + JSON.stringify(pkg.report);
    assert.ok(!text.includes("Morgan"), "no names in the register or the report");
    assert.equal(pkg.report.environment, "preview");
  });
  await test("each HQ export is the complete current list: people who stop updates or are deleted drop out of the next one", async () => {
    const app = makeApp();
    for (const email of ["riley@example.test", "sasha@example.test", "morgan@example.test"]) await claimed(app, { marketing: true, email });
    const first = await owner.hqExport(app.db, app.now());
    assert.deepEqual(first.update_subscribers.map((s) => s.email).sort(), ["morgan@example.test", "riley@example.test", "sasha@example.test"]);
    assert.match(first.handling, /replace the HQ's list with it, never add to it/);
    const link = (i) => /#manage=([A-Za-z0-9_.-]+)/.exec(decodeMessage(app.sent[i].message).text)[1];
    const anyone = new Client(app);
    ok(await anyone.post("/privacy/manage", { manage: link(0), action: "stop-updates" }));
    ok(await anyone.post("/privacy/manage", { manage: link(1), action: "erase" }));
    const next = await owner.hqExport(app.db, app.now());
    assert.deepEqual(next.update_subscribers.map((s) => s.email), ["morgan@example.test"], "only the person still asking for updates");
    assert.equal(next.withdrawn_updates.length, 2, "two withdrawals, counted without their addresses");
    assert.ok(!JSON.stringify(next.withdrawn_updates).includes("@"), "withdrawals carry no address");
  });
}

section("Find my programme: the placement check (the review of Dec 14, 2026; changed in the Round 2 revised review of Dec 15, 2026)");
{
  const placementPath = join(ROOT, "static", "js", "academy-placement.js");
  const P = await import(pathToFileURL(placementPath).href);
  const lessonsPkg = JSON.parse(readFileSync(join(ROOT, "worker", "academy", "lessons.json"), "utf8")).programmes;
  const MAP = JSON.parse(readFileSync(join(ROOT, "content", "academy", "placement.json"), "utf8"));
  // The page's own index (generator/academy_pages.py): titles, ages, the first lesson, and each start the check can
  // suggest (content/academy/placement.json), with what the certificate still needs.
  const unitsOf = (x) => Object.fromEntries(x.modules.flatMap((m) => [...m.lessons.map((u) => [u.id, { u, m, kind: "lesson" }]),
    ...(m.practice ? [[m.practice.id, { u: m.practice, m, kind: "practice" }]] : [])]));
  const INDEX = Object.fromEntries(Object.entries(lessonsPkg).map(([id, x]) => {
    const units = unitsOf(x);
    const starts = Object.fromEntries(Object.entries(MAP.programmes[id] || {}).filter(([, s]) => units[s.unit]).map(([k, s]) => [k, {
      unit: s.unit, title: units[s.unit].u.title, minutes: units[s.unit].u.minutes, module: units[s.unit].m.number,
      kind: units[s.unit].kind, name: MAP.names[k], practise: s.practise || "" }]));
    return [id, { title: x.programme.title, audience: x.programme.audience, minor: Boolean(x.programme.minor), summary: x.programme.summary,
      first: { title: x.modules[0].lessons[0].title, minutes: x.modules[0].lessons[0].minutes },
      primer: JSON.stringify(x.modules[0].lessons[0]).toLowerCase().includes("a quick primer"),
      starts, needs: { lessons: x.requirements.lessons.length, practice: x.requirements.practice.length } }];
  }));
  const strongOf = (q) => q.options.find((o) => o.strong).id;
  const weakOf = (q) => q.options.find((o) => !o.strong).id;
  const answer = (set, how) => Object.fromEntries(P.QUESTIONS[set].map((q, i) => {
    const pick = how === "advanced" ? strongOf(q) : how === "novice" ? (i % 2 ? "unsure" : weakOf(q)) : (i % 2 ? strongOf(q) : "unsure");
    return [q.id, pick];
  }));
  /** Answers that show exactly these skills (and the basics), and miss the rest. */
  const showing = (set, skills) => Object.fromEntries(P.QUESTIONS[set].map((q) => [q.id,
    q.skill === "basics" || skills.includes(q.skill) ? strongOf(q) : weakOf(q)]));
  const sentences = (t) => (t.match(/[.!?](\s|$)/g) || []).length;

  await test("a 12-year-old: Junior from the beginning; when confident, Youth is offered for more challenge", async () => {
    const novice = P.recommend({ age: "8-12", answers: answer("young", "novice") }, INDEX);
    assert.equal(novice.programme, "junior");
    assert.equal(novice.level, "new");
    assert.equal(novice.minor, true, "the under-18 rules are named on the result");
    const advanced = P.recommend({ age: "8-12", answers: answer("young", "advanced") }, INDEX);
    assert.equal(advanced.programme, "junior");
    assert.deepEqual(advanced.also, ["youth"]);
    assert.match(advanced.reason, /North Star Youth is there for more challenge/);
  });

  await test("a new professional: Professional, the guided introduction, the free basics guide offered", async () => {
    // Changed Dec 15, 2026 (docs/27): the start is now a named activity, not a sentence about Module 1, lesson 1.
    const r = P.recommend({ age: "25-64", setting: "work", answers: answer("older", "novice") }, INDEX);
    assert.equal(r.programme, "professional");
    assert.equal(r.level, "new");
    assert.equal(r.basics, true);
    assert.equal(r.first.unit, "professional-m1-l1");
    assert.equal(r.first.title, INDEX.professional.first.title);
    assert.match(r.text, /^Start with the guided introduction, “Who is accountable for an agent\?”\. It explains each idea/);
  });

  await test("the founder's example: a learner who spotted the false claim starts with the permissions challenge", async () => {
    const r = P.recommend({ age: "25-64", setting: "work", answers: showing("older", ["verification", "privacy"]) }, INDEX);
    assert.equal(r.programme, "professional");
    assert.equal(r.kind, "permissions");
    assert.equal(r.first.unit, "professional-m3-l2");
    assert.equal(r.text, "Start with the permissions challenge. You spotted the false claim. Now practise deciding who can approve a payment.");
    assert.equal(r.remains, `Before your certificate, you’ll still complete the required lessons: all ${INDEX.professional.needs.lessons} lessons, all ${INDEX.professional.needs.practice} practice activities and the final check.`);
    assert.deepEqual(r.skills, { verification: "shown", privacy: "shown", permissions: "practise", oversight: "practise", basics: "shown" });
  });

  await test("an experienced older adult is never assumed to be a beginner: Professional when the setting is open, Senior when chosen", async () => {
    const open = P.recommend({ age: "65+", setting: "unsure", answers: answer("older", "advanced") }, INDEX);
    assert.equal(open.programme, "professional");
    assert.ok(open.also.includes("senior"));
    assert.equal(open.level, "experienced");
    const everyday = P.recommend({ age: "65+", setting: "everyday", answers: answer("older", "advanced") }, INDEX);
    assert.equal(everyday.programme, "senior");
    assert.equal(everyday.also[0], "professional", "the more demanding setting is offered first");
    assert.match(everyday.reason, /stretch an experienced learner/);
    const novice = P.recommend({ age: "65+", setting: "unsure", answers: answer("older", "novice") }, INDEX);
    assert.equal(novice.programme, "senior");
  });

  await test("every age and setting, every answer pattern: one sentence of reason, a real start, and no adult sent to a children's programme", async () => {
    // Changed Dec 15, 2026 (docs/27): the founder decided placement changes the first activity. The old assertion
    // "every lesson counts, so the start is the first lesson" is replaced by: the start is one of the programme's own
    // activities from content/academy/placement.json, and the result still lists every lesson as required.
    const seen = new Set();
    const units = new Set();
    for (const age of P.AGES) {
      for (const setting of P.SETTINGS.map((x) => x.id)) {
        for (const how of ["novice", "mixed", "advanced"]) {
          const set = P.questionSet(age.id);
          const r = P.recommend({ age: age.id, setting, answers: answer(set, how) }, INDEX);
          seen.add(r.programme);
          units.add(r.first.unit);
          assert.ok(INDEX[r.programme], `${age.id} ${setting} ${how}`);
          if (!age.minor) {
            assert.ok(P.ADULT_PROGRAMMES.includes(r.programme), `an adult (${age.id}) is never sent to ${r.programme}`);
            assert.ok(r.also.every((id) => P.ADULT_PROGRAMMES.includes(id)), `nor offered a children's programme (${r.also})`);
          }
          assert.equal(sentences(r.reason), 1, `one sentence: ${r.reason}`);
          assert.equal(r.first.unit, INDEX[r.programme].starts[r.kind].unit, "the start is the programme's own activity for this profile");
          assert.match(r.remains, /still complete the required lessons/);
          assert.equal(r.minor, age.minor);
          if (how === "novice") assert.equal(r.kind, "intro");
          if (how === "advanced") assert.equal(r.kind, "challenge");
        }
      }
    }
    assert.deepEqual([...seen].sort(), Object.keys(INDEX).sort(), "every programme can be suggested");
    assert.ok(units.size > 6, `different profiles enter different activities (${units.size} distinct starts)`);
    const foundations = P.recommend({ age: "18-24", setting: "study", answers: answer("older", "novice") }, INDEX);
    assert.equal(foundations.first.primer, true, "Foundations' first lesson opens with its primer");
  });

  await test("each skill profile enters a different activity in every programme, and every start is a real lesson or practice", async () => {
    for (const [id, x] of Object.entries(INDEX)) {
      const age = { kids: "4-7", junior: "8-12", youth: "13-17", foundations: "18-24", professional: "25-64", senior: "65+" }[id];
      const set = P.questionSet(age);
      const setting = { foundations: "study", professional: "work", senior: "everyday" }[id] || "unsure";
      const got = {
        intro: P.recommend({ age, setting, answers: showing(set, []) }, INDEX),
        verification: P.recommend({ age, setting, answers: showing(set, ["privacy", "permissions", "oversight"]) }, INDEX),
        privacy: P.recommend({ age, setting, answers: showing(set, ["verification"]) }, INDEX),
        permissions: P.recommend({ age, setting, answers: showing(set, ["verification", "privacy"]) }, INDEX),
        oversight: P.recommend({ age, setting, answers: showing(set, ["verification", "privacy", "permissions"]) }, INDEX),
        challenge: P.recommend({ age, setting, answers: showing(set, ["verification", "privacy", "permissions", "oversight"]) }, INDEX),
      };
      for (const [kind, r] of Object.entries(got)) {
        assert.equal(r.programme, id);
        assert.equal(r.kind, kind, `${id}: ${kind}`);
        assert.equal(r.first.unit, MAP.programmes[id][kind].unit);
        assert.ok(unitsOf(lessonsPkg[id])[r.first.unit], `${r.first.unit} is one of ${id}'s activities`);
        assert.ok(r.text.startsWith(`Start with ${MAP.names[kind]}`) || r.text.includes(`Start with ${MAP.names[kind]}`), r.text);
        assert.ok(sentences(r.text) <= 3, `short: ${r.text}`);
      }
      assert.equal(new Set(Object.values(got).map((r) => r.first.unit)).size, 6, `${id}: six profiles, six different first activities`);
      assert.equal(got.intro.first.unit, lessonsPkg[id].modules[0].lessons[0].id, "a beginner starts with the guided first lesson");
    }
  });

  await test("answer order changes between attempts, stays the same within one (Back included), and is scored by identity", async () => {
    for (const set of ["young", "older"]) {
      for (const q of P.QUESTIONS[set]) {
        const positions = new Set();
        for (let seed = 1; seed <= 200; seed += 1) {
          const a = P.orderOptions(q, seed).map((o) => o.id);
          assert.deepEqual(P.orderOptions(q, seed).map((o) => o.id), a, "the same attempt draws the same order again");
          assert.equal(a[a.length - 1], P.UNSURE.id, "“I’m not sure” stays last");
          positions.add(a.indexOf(P.QUESTIONS[set].find((x) => x.id === q.id).options.find((o) => o.strong).id));
        }
        assert.equal(positions.size, q.options.length, `${q.id}: the strong answer appears in every position across attempts`);
      }
      const ids = P.QUESTIONS[set].map((q) => q.options.findIndex((o) => o.strong));
      assert.ok(new Set(ids).size > 1, `${set}: the written order doesn't put the strong answer first everywhere`);
    }
  });

  await test("choosing the first answer every time no longer reads as experience", async () => {
    // Changed Dec 15, 2026 (docs/27): the second review found first-option-only answers produced experienced guidance.
    const kinds = new Map();
    for (let seed = 1; seed <= 300; seed += 1) {
      const answers = Object.fromEntries(P.QUESTIONS.older.map((q) => [q.id, P.orderOptions(q, seed)[0].id]));
      const k = P.recommend({ age: "25-64", setting: "work", answers }, INDEX).kind;
      kinds.set(k, (kinds.get(k) || 0) + 1);
    }
    assert.ok((kinds.get("challenge") || 0) < 30, `the advanced challenge only by chance (${kinds.get("challenge") || 0} of 300)`);
    assert.ok(kinds.size >= 4, `first-option answers spread across starts: ${[...kinds.keys()]}`);
  });

  await test("\"I'm not sure\" is always offered, and answering it everywhere still gives a suggestion", async () => {
    // Changed Dec 15, 2026 (docs/27): the young set gained a permissions and an oversight question (3 to 5).
    for (const set of ["young", "older"]) {
      const all = Object.fromEntries(P.QUESTIONS[set].map((q) => [q.id, "unsure"]));
      const r = P.recommend({ age: set === "young" ? "4-7" : "18-24", answers: all }, INDEX);
      assert.equal(r.level, "new");
      assert.equal(r.kind, "intro");
      assert.match(r.text, /^“I’m not sure” is a good answer\. Start with the guided introduction/);
      for (const q of P.QUESTIONS[set]) assert.ok(!q.options.some((o) => o.id === P.UNSURE.id), "a separate, ungraded choice");
    }
    assert.equal(P.QUESTIONS.young.length, 5);
    assert.equal(P.QUESTIONS.older.length, 6);
    const topics = new Set(P.QUESTIONS.older.map((q) => q.topic));
    for (const t of ["what AI does", "mistaken outputs", "personal information", "verification", "permissions", "human oversight"]) {
      assert.ok(topics.has(t), `a question about ${t}`);
    }
    for (const set of ["young", "older"]) {
      const skills = new Set(P.QUESTIONS[set].map((q) => q.skill));
      for (const s of ["verification", "privacy", "permissions", "oversight"]) assert.ok(skills.has(s), `${set}: a question on ${s}`);
    }
  });

  await test("placement keeps nothing and sends nothing, and uses no graded question", async () => {
    for (const f of ["academy-placement.js", "academy-find.js"]) {
      const src = readFileSync(join(ROOT, "static", "js", f), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      for (const word of ["fetch(", "api(", "localStorage", "sessionStorage", "document.cookie", "XMLHttpRequest", "sendBeacon"]) {
        assert.ok(!src.includes(word), `${f} uses ${word}`);
      }
    }
    // No answer and no identifier goes into a link: the only link with a query names the programme and where it came from.
    const find = readFileSync(join(ROOT, "static", "js", "academy-find.js"), "utf8");
    for (const m of find.matchAll(/\?[a-z]+=\$\{[^}]+\}[^`"]*/g)) {
      assert.ok(/^\?programme=\$\{encodeURIComponent\(r\.programme\)\}(&from=check)?$/.test(m[0]), `a link carries only the programme: ${m[0]}`);
    }
    const norm = (t) => String(t || "").toLowerCase().replace(/<[^>]+>/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
    const graded = new Set();
    const walk = (x) => {
      if (typeof x === "string") { const n = norm(x); if (n.length > 24) graded.add(n); return; }
      if (Array.isArray(x)) x.forEach(walk);
      else if (x && typeof x === "object") Object.values(x).forEach(walk);
    };
    walk(BANK);
    const mine = [...P.QUESTIONS.young, ...P.QUESTIONS.older].flatMap((q) => [q.prompt, ...q.options.map((o) => o.text)]).map(norm);
    for (const t of mine) assert.ok(!graded.has(t), `placement text also in a graded item: ${t}`);
  });
}

// The Round 2 revised walkthrough (Dec 15, 2026): a parent ticked "I'm the adult guiding this learner" in step 2, made
// and saved the key, and was sent back to step 2 at payment, because each redraw drew the box empty again.
await test("enrolment: the guiding adult's tick in step 2 is kept when making and saving the key redraws the form", async () => {
  const src = readFileSync(join(ROOT, "static", "js", "academy-pay.js"), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert.match(src, /function guideBox\(checked = false\)\s*\{[^}]*\bchecked\s*\}\)/, "the box can be drawn ticked");
  const who = src.slice(src.indexOf("function whoStep("), src.indexOf("function keyStep("));
  assert.ok(who.length > 0, "the who step is still there");
  assert.match(who, /guideBox\(Boolean\(state\.guideTicked\)\)/, "each redraw draws the box with the remembered tick");
  assert.match(who, /addEventListener\("change", \(\) => \{ state\.guideTicked = box\.input\.checked; \}\)/, "a tick or untick is remembered");
  assert.ok(!/guideBox\(\)/.test(who), "no redraw draws an empty box");
  // The server learns of it only with a payment, an application or a code, as before.
  assert.ok(!/api\("POST", "\/me\/guide"/.test(who), "ticking the box sends nothing by itself");
});

// ------------------------------------------------------------------------------------------------ summary
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed (${results.length} tests)`);
const at = process.argv.indexOf("--json");
if (at > 0) {
  writeFileSync(process.argv[at + 1], `${JSON.stringify({ ran_at: new Date().toISOString(), node: process.version,
    programmes: present, missing, passed: results.length - failed.length, failed: failed.length, results }, null, 2)}\n`);
}
process.exit(failed.length ? 1 : 0);
