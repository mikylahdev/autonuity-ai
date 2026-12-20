/**
 * AUTONUITY Mentor: Show Me How. Tests of the verified plan, the three modes, the render job lifecycle, the video
 * allowance (reserved, counted once, released), cancel, failure and retry, isolation between accounts, deletion and
 * retention (founder directive "Mentor: Show Me How", Dec 18, 2026; worker/academy/tutorials.js; docs/36).
 * Runs on this computer with an in-memory database, a private temporary file store and the real local renderer
 * (tools/tutorial_render.swift) for the videos it actually makes. Fictional accounts only; nothing leaves the process.
 *
 *   node tools/academy-tests/tutorials.test.mjs [--json <results.json>] [--keep <dir>]
 */
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { academyModule, localEnv, memoryLimiter, ROOT } from "../academy_local.mjs";
import { ensureRenderer, localStore, runOnce } from "../tutorial_worker.mjs";

const { handleAcademy } = await academyModule();
const T = await import(pathToFileURL(join(ROOT, "worker", "academy", "tutorials.js")).href);
const M = await import(pathToFileURL(join(ROOT, "worker", "academy", "mentor.js")).href);
const PLANS = M.PLANS;
const ORIGINAL = JSON.parse(JSON.stringify(PLANS));
const TUT_ORIGINAL = JSON.parse(JSON.stringify(T.TUTORIALS));
const O = "http://127.0.0.1:4173";
const START = new Date("2027-01-12T15:00:00Z");
// Fictional test values only. The real policy leaves every limit and budget unset (HQ plan_policy 2027.8-1).
const TEST_LIMITS = { max_video_seconds: 240, render_timeout_seconds: 300, max_attempts: 2, jobs_per_account_per_day: 3,
  concurrent_jobs_per_account: 1, concurrent_jobs_total: 2 };
const POLICY = { allowance: 3, budget: { daily_jobs: 100, monthly_jobs: 500 } };
const CONTEXT = { who: "grandchild", channel: "call", stage: "now", pace: "standard" };
const keepAt = process.argv.includes("--keep") ? process.argv[process.argv.indexOf("--keep") + 1] : null;
ensureRenderer();

const results = [];
let group = "";
async function test(name, fn) {
  const full = group ? `${group}: ${name}` : name;
  try {
    await fn();
    results.push({ name: full, ok: true });
    console.log(`  ✓ ${name}`);
  } catch (e) {
    results.push({ name: full, ok: false, error: String(e && e.message ? e.message : e).slice(0, 600) });
    console.log(`  ✗ ${name}\n      ${String(e && e.stack ? e.stack : e).split("\n").slice(0, 6).join("\n      ")}`);
  }
}
function section(title) {
  group = title;
  console.log(`\n${title}`);
}
function reset() {
  for (const k of Object.keys(PLANS)) delete PLANS[k];
  Object.assign(PLANS, JSON.parse(JSON.stringify(ORIGINAL)));
  T.TUTORIALS.tutorials.splice(0, T.TUTORIALS.tutorials.length, ...JSON.parse(JSON.stringify(TUT_ORIGINAL.tutorials)));
}

const stores = [];
function makeApp({ renderer = true, policy = POLICY, local = true } = {}) {
  reset();
  let now = new Date(START);
  const { env, db } = localEnv({ dbPath: ":memory:", outbox: false, secret: "test-secret-not-used-anywhere-else",
    clock: () => new Date(now), limiter: memoryLimiter(100000, 60) });
  const dir = mkdtempSync(join(tmpdir(), "autonuity-tutorial-test-"));
  stores.push(dir);
  if (renderer) {
    env.TUTORIAL_RENDER = "local";
    env.TUTORIAL_STORE = localStore(dir);
  }
  if (policy) env.TUTORIAL_TEST_POLICY = JSON.parse(JSON.stringify({ limits: TEST_LIMITS, ...policy }));
  if (!local) {
    // As on Cloudflare once the site is public: not the local prototype.
    delete env.ACADEMY_LOCAL;
    env.SITE_PHASE = "public";
  }
  return { env, db, dir, handle: (r) => handleAcademy(r, env), now: () => new Date(now), set(d) { now = new Date(d); },
    advance(sec) { now = new Date(now.getTime() + sec * 1000); } };
}

class Client {
  constructor(app) { this.app = app; this.cookie = ""; this.n = 0; }

  async raw(method, path, body, headers = {}) {
    const h = { Origin: O, ...headers };
    if (body !== undefined) h["Content-Type"] = "application/json";
    if (this.cookie) h.Cookie = this.cookie;
    const res = await this.app.handle(new Request(`${O}/api/academy${path}`, { method, headers: h,
      body: body === undefined ? undefined : JSON.stringify(body) }));
    for (const c of res.headers.getSetCookie()) {
      const v = c.split(";")[0];
      this.cookie = v.endsWith("=") ? "" : v;
    }
    return res;
  }

  async req(method, path, body, headers) {
    const res = await this.raw(method, path, body, headers);
    return { status: res.status, body: await res.json() };
  }

  async ready() {
    assert.equal((await this.req("POST", "/accounts", {})).status, 201);
    assert.equal((await this.req("POST", "/mentor/start", { adult: true })).status, 200);
    return this;
  }

  async session(context = CONTEXT) {
    const r = await this.req("POST", "/mentor/tutorial-sessions", { tutorial: "family-voice-call", context });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body.session;
  }

  video(sessionId, extra = {}) {
    this.n += 1;
    return this.req("POST", `/mentor/tutorial-sessions/${sessionId}/video`, { request_id: `vid-${String(this.n).padStart(6, "0")}`, confirm: true, ...extra });
  }
}

const count = async (db, sql, ...args) => (await db.prepare(sql).bind(...args).first()).n;
const files = (dir) => {
  const out = [];
  const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else out.push(p); } };
  walk(dir);
  return out;
};

// ------------------------------------------------------------------------------------------------ the plan
section("The verified plan");
await test("every combination of answers resolves to cited steps with no missing word", () => {
  const t = T.TUTORIALS.tutorials[0];
  const opts = (id) => t.intake.find((q) => q.id === id).options.map((o) => o.id);
  let n = 0;
  for (const who of opts("who")) for (const channel of opts("channel")) for (const stage of opts("stage")) for (const pace of opts("pace")) {
    const ctx = { who, channel, stage, pace };
    const steps = T.resolvePlan(t, ctx);
    assert.ok(steps.length >= 4, JSON.stringify(ctx));
    for (const s of steps) {
      assert.ok(s.sources.length > 0 && s.sources.every((x) => x.checked && x.url), `${s.id} cites checked sources`);
      assert.ok(!/\{[a-z_]+\}/.test(JSON.stringify(s)), `${s.id}: unresolved word`);
    }
    const m = T.buildManifest(t, ctx, steps);
    assert.ok(m.duration <= TEST_LIMITS.max_video_seconds, `${JSON.stringify(ctx)}: ${m.duration}s`);
    n += 1;
  }
  assert.equal(n, 7 * 3 * 3 * 2);
});
await test("a learner who already paid gets the bank and police steps, not the warning signs", () => {
  const t = T.TUTORIALS.tutorials[0];
  const ids = T.resolvePlan(t, { ...CONTEXT, stage: "paid" }).map((s) => s.id);
  assert.deepEqual(ids, ["pause", "call-back", "contact-bank", "report", "family-word"]);
  const now = T.resolvePlan(t, CONTEXT).map((s) => s.id);
  assert.ok(!now.includes("contact-bank") && now.includes("payment-signs"));
});
await test("the code word is credited to AUTONUITY's own (draft) guidance, never to a government source alone", () => {
  const t = T.TUTORIALS.tutorials[0];
  const s = T.resolvePlan(t, CONTEXT).find((x) => x.id === "family-word");
  assert.match(T.sourceLine(s.sources), /^Sources: AUTONUITY guidance \(draft\);/);
  assert.match(s.why, /AUTONUITY's advice, not from the government sources/);
});
await test("answers outside the plan's own options are refused; nothing else reaches the video", () => {
  const t = T.TUTORIALS.tutorials[0];
  assert.throws(() => T.cleanContext(t, { ...CONTEXT, who: "my grandson Ben" }), /choose an answer/i);
  const clean = T.cleanContext(t, { ...CONTEXT, note: "<script>call 555-0100</script>" });
  assert.deepEqual(Object.keys(clean).sort(), ["channel", "pace", "stage", "who"]);
  const m = JSON.stringify(T.buildManifest(t, clean, T.resolvePlan(t, clean)));
  assert.ok(!m.includes("555-0100") && !m.includes("<script>"));
});
await test("captions and chapters come from the same words, in order, inside the video's length", () => {
  const t = T.TUTORIALS.tutorials[0];
  const m = T.buildManifest(t, CONTEXT, T.resolvePlan(t, CONTEXT));
  assert.equal(m.chapters.length, m.scenes.length);
  assert.equal(m.narration, "none");
  let last = 0;
  for (const c of m.captions) {
    assert.ok(c.start >= last - 0.001 && c.end > c.start && c.end <= m.duration + 0.001);
    assert.ok(c.text.length <= 84);
    last = c.end;
  }
  const vtt = T.captionsVtt(m);
  assert.ok(vtt.startsWith("WEBVTT\n") && vtt.includes(" --> "));
});

// ------------------------------------------------------------------------------------------------ honesty
section("Honest availability");
await test("off this computer the draft plan isn't served at all", async () => {
  const app = makeApp({ renderer: false, policy: null, local: false });
  const r = await new Client(app).req("GET", "/mentor/tutorials");
  assert.equal(r.status, 200);
  assert.equal(r.body.tutorials.length, 0);
});
await test("without a renderer: no job, nothing counted, the written steps and walk-through still offered", async () => {
  const app = makeApp({ renderer: false });
  const c = await new Client(app).ready();
  const s = await c.session();
  assert.equal(s.steps.length, 6);
  assert.equal(s.video.available, false);
  assert.equal(s.video.unavailable.code, "video-unavailable");
  const r = await c.video(s.id);
  assert.equal(r.status, 503);
  assert.equal(await count(app.db, "SELECT COUNT(*) AS n FROM tutorial_jobs"), 0);
});
await test("with a renderer but the real policy (limits and budget unset): nothing runs, nothing counted", async () => {
  const app = makeApp({ policy: null });
  for (const k of T.POLICY_LIMITS) assert.equal(PLANS.video.limits[k], null, `${k} is left for the founder to set`);
  const c = await new Client(app).ready();
  const s = await c.session();
  const r = await c.video(s.id);
  assert.equal(r.status, 503);
  assert.equal(r.body.code, "video-unavailable", "no limits set: no job at all");
  Object.assign(PLANS.video.limits, TEST_LIMITS);
  const r1 = await c.video(s.id);
  assert.equal(r1.body.code, "video-paused", "no budget set: paused");
  assert.equal(await count(app.db, "SELECT COUNT(*) AS n FROM tutorial_jobs"), 0, "nothing reserved while unset");
});
await test("Free: one personalized tutorial per account, in total; a second is refused and it never renews", async () => {
  const app = makeApp({ policy: null });
  const free = PLANS.plans.find((x) => x.id === "free");
  assert.deepEqual([free.video_allowance, free.video_allowance_per], [1, "account"], "the founder's decision of Dec 18, 2026");
  assert.equal(PLANS.video.free_decision.decided_by, "founder");
  Object.assign(PLANS.video.limits, TEST_LIMITS, { concurrent_jobs_per_account: 10 });
  PLANS.video.budget = { daily_jobs: 10, monthly_jobs: 10, monthly_cost_minor: null };
  const c = await new Client(app).ready();
  const s1 = await c.session();
  const u0 = (await c.req("GET", "/mentor/video-usage")).body.video;
  assert.deepEqual([u0.per, u0.allowance, u0.remaining, u0.resets_at], ["account", 1, 1, null]);
  assert.equal((await c.video(s1.id)).status, 201);
  const second = await c.video((await c.session()).id);
  assert.equal(second.status, 402);
  assert.equal(second.body.code, "video-allowance-used");
  assert.match(second.body.message, /free personalized tutorial/);
  const other = await new Client(app).ready();
  assert.equal((await other.video((await other.session()).id)).status, 201, "another account has its own");
  // Forty days on (past the month's renewal; the sign-in itself has expired by then, so the server is asked directly).
  const first = await app.db.prepare("SELECT account_id FROM tutorial_jobs ORDER BY created_at LIMIT 1").first();
  app.advance(40 * 86400);
  const later = await T.videoUsage({ env: app.env, db: app.db, now: app.now() }, first.account_id);
  assert.deepEqual([later.per, later.used, later.remaining, later.resets_at], ["account", 1, 0, null], "no renewal a month later");
});
await test("Free: a failed or canceled free video gives the free tutorial back", async () => {
  const app = makeApp({ policy: null });
  Object.assign(PLANS.video.limits, TEST_LIMITS);
  PLANS.video.budget = { daily_jobs: 10, monthly_jobs: 10, monthly_cost_minor: null };
  const c = await new Client(app).ready();
  const s = await c.session();
  const j = (await c.video(s.id)).body.job;
  assert.equal((await c.req("POST", `/mentor/tutorial-jobs/${j.id}/cancel`, {})).body.canceled, true);
  const u = (await c.req("GET", "/mentor/video-usage")).body.video;
  assert.deepEqual([u.used, u.remaining], [0, 1]);
  assert.equal((await c.video(s.id)).status, 201);
});
await test("a video is never made without the learner's confirmation", async () => {
  const app = makeApp();
  const c = await new Client(app).ready();
  const s = await c.session();
  const r = await c.req("POST", `/mentor/tutorial-sessions/${s.id}/video`, { request_id: "vid-noconfirm1" });
  assert.equal(r.status, 400);
  assert.equal(await count(app.db, "SELECT COUNT(*) AS n FROM tutorial_jobs"), 0);
});

// ------------------------------------------------------------------------------------------------ eligibility and isolation
section("Eligibility and isolation");
await test("signed out: 401; signed in but not confirmed 18 or older: 409", async () => {
  const app = makeApp();
  const out = new Client(app);
  assert.equal((await out.req("POST", "/mentor/tutorial-sessions", { tutorial: "family-voice-call", context: CONTEXT })).status, 401);
  const c = new Client(app);
  await c.req("POST", "/accounts", {});
  const r = await c.req("POST", "/mentor/tutorial-sessions", { tutorial: "family-voice-call", context: CONTEXT });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, "not-started");
});
await test("cross-site writes are refused", async () => {
  const app = makeApp();
  const c = await new Client(app).ready();
  const r = await c.req("POST", "/mentor/tutorial-sessions", { tutorial: "family-voice-call", context: CONTEXT }, { Origin: "https://evil.example" });
  assert.equal(r.status, 403);
});
let sharedReady = null;
await test("a second account can't see, play, cancel, walk, report on or delete the first one's tutorial", async () => {
  const app = makeApp();
  const a = await new Client(app).ready();
  const b = await new Client(app).ready();
  const s = await a.session();
  const v = await a.video(s.id);
  assert.equal(v.status, 201);
  const ran = await runOnce(app.env, "test-worker");
  assert.equal(ran.outcome, "ready", JSON.stringify(ran));
  const jobId = v.body.job.id;
  for (const [m, p, body] of [["GET", `/mentor/tutorial-sessions/${s.id}`], ["GET", `/mentor/tutorial-jobs/${jobId}`],
    ["POST", `/mentor/tutorial-jobs/${jobId}/cancel`, {}], ["POST", `/mentor/tutorial-sessions/${s.id}/walk`, { step: 0, answer: "done" }],
    ["POST", `/mentor/tutorial-sessions/${s.id}/feedback`, { kind: "still-stuck" }], ["DELETE", `/mentor/tutorial-sessions/${s.id}`]]) {
    assert.equal((await b.req(m, p, body)).status, 404, `${m} ${p}`);
  }
  for (const p of [`/mentor/tutorial-jobs/${jobId}/video`, `/mentor/tutorial-jobs/${jobId}/captions`]) {
    const res = await b.raw("GET", p);
    assert.equal(res.status, 404, p);
  }
  assert.equal((await b.req("GET", "/mentor/tutorial-sessions")).body.sessions.length, 0);
  sharedReady = { app, a, s, jobId };
});

// ------------------------------------------------------------------------------------------------ a real tutorial video
section("A real personalized video");
await test("the job goes queued, generating, rendering, ready; every output check passes; the allowance counts once", async () => {
  const { app, a, jobId } = sharedReady;
  const j = await app.db.prepare("SELECT * FROM tutorial_jobs WHERE id = ?").bind(jobId).first();
  assert.equal(j.state, "ready");
  assert.equal(j.allocation, "counted");
  assert.equal(j.attempts, 1);
  const checks = JSON.parse(j.checks);
  assert.ok(checks.length >= 10 && checks.every((x) => x.ok), JSON.stringify(checks));
  const u = (await a.req("GET", "/mentor/video-usage")).body.video;
  assert.deepEqual([u.allowance, u.used, u.remaining], [3, 1, 2]);
  assert.ok(u.resets_at);
  const text = (await a.req("GET", "/mentor/usage")).body.usage;
  assert.equal(text.used, 0, "a video never uses the 15 text responses");
});
await test("the video plays privately: MP4, never cached, seekable with byte ranges; captions are WebVTT", async () => {
  const { a, jobId, app } = sharedReady;
  const res = await a.raw("GET", `/mentor/tutorial-jobs/${jobId}/video`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "video/mp4");
  assert.match(res.headers.get("Cache-Control"), /no-store/);
  const bytes = new Uint8Array(await res.arrayBuffer());
  assert.equal(String.fromCharCode(...bytes.slice(4, 8)), "ftyp");
  const part = await a.raw("GET", `/mentor/tutorial-jobs/${jobId}/video`, undefined, { Range: "bytes=100-199" });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get("Content-Range"), `bytes 100-199/${bytes.length}`);
  assert.equal((await part.arrayBuffer()).byteLength, 100);
  const cap = await a.raw("GET", `/mentor/tutorial-jobs/${jobId}/captions`);
  assert.match(cap.headers.get("Content-Type"), /text\/vtt/);
  assert.ok((await cap.text()).startsWith("WEBVTT"));
  if (keepAt) {
    mkdirSync(keepAt, { recursive: true });
    writeFileSync(join(keepAt, "sample-tutorial.mp4"), bytes);
    writeFileSync(join(keepAt, "sample-tutorial.vtt"), await (await a.raw("GET", `/mentor/tutorial-jobs/${jobId}/captions`)).text());
    const j = await app.db.prepare("SELECT manifest, checks, render_ms, video_seconds, video_bytes FROM tutorial_jobs WHERE id = ?").bind(jobId).first();
    writeFileSync(join(keepAt, "sample-manifest.json"), JSON.stringify(JSON.parse(j.manifest), null, 1));
    writeFileSync(join(keepAt, "sample-checks.json"), JSON.stringify({ checks: JSON.parse(j.checks), render_ms: j.render_ms,
      video_seconds: j.video_seconds, video_bytes: j.video_bytes }, null, 1));
  }
});
await test("the session shows the output's real label, chapters for every step, and the transcript", async () => {
  const { a, s } = sharedReady;
  const view = (await a.req("GET", `/mentor/tutorial-sessions/${s.id}`)).body.session;
  assert.equal(view.job.state, "ready");
  assert.match(view.job.output.label, /No narration/);
  assert.equal(view.job.output.chapters.length, view.steps.length + 2);
  assert.equal(view.job.output.transcript.length, view.steps.length + 2);
});
await test("asking again returns the same video: nothing is rendered or counted twice without 'make it again'", async () => {
  const { app, a, s, jobId } = sharedReady;
  const r = await a.video(s.id);
  assert.equal(r.body.existing, true);
  assert.equal(r.body.job.id, jobId);
  assert.equal(await count(app.db, "SELECT COUNT(*) AS n FROM tutorial_jobs"), 1);
  const again = await a.video(s.id, { again: true });
  assert.equal(again.status, 201);
  assert.equal(again.body.video.used, 2);
  await a.req("POST", `/mentor/tutorial-jobs/${again.body.job.id}/cancel`, {});
});

// ------------------------------------------------------------------------------------------------ allowance
section("The video allowance");
await test("the same request id never creates a second job", async () => {
  const app = makeApp();
  const c = await new Client(app).ready();
  const s = await c.session();
  const body = { request_id: "vid-same-000001", confirm: true };
  const r1 = await c.req("POST", `/mentor/tutorial-sessions/${s.id}/video`, body);
  const r2 = await c.req("POST", `/mentor/tutorial-sessions/${s.id}/video`, body);
  assert.equal(r1.status, 201);
  assert.equal(r2.body.duplicate, true);
  assert.equal(r2.body.job.id, r1.body.job.id);
  assert.equal(await count(app.db, "SELECT COUNT(*) AS n FROM tutorial_jobs"), 1);
});
await test("20 simultaneous requests from one account (different sessions): exactly the allowance is reserved", async () => {
  const app = makeApp();
  app.env.TUTORIAL_TEST_POLICY.limits.concurrent_jobs_per_account = 50;
  app.env.TUTORIAL_TEST_POLICY.limits.jobs_per_account_per_day = 50;
  const c = await new Client(app).ready();
  const sessions = [];
  for (let i = 0; i < 20; i += 1) sessions.push(await c.session());
  const rs = await Promise.all(sessions.map((s, i) => c.req("POST", `/mentor/tutorial-sessions/${s.id}/video`, { request_id: `vid-race-${String(i).padStart(4, "0")}`, confirm: true })));
  assert.equal(rs.filter((r) => r.status === 201).length, 3);
  assert.equal(rs.filter((r) => r.status === 402).length, 17);
  assert.equal(await count(app.db, "SELECT COUNT(*) AS n FROM tutorial_jobs WHERE allocation = 'reserved'"), 3);
});
await test("a cancelled job releases its allocation; a used-up month says so and keeps the free modes", async () => {
  const app = makeApp({ policy: { ...POLICY, allowance: 1 } });
  const c = await new Client(app).ready();
  const s1 = await c.session();
  const j = await c.video(s1.id);
  assert.equal(j.body.video.remaining, 0);
  const x = await c.req("POST", `/mentor/tutorial-jobs/${j.body.job.id}/cancel`, {});
  assert.equal(x.body.canceled, true);
  assert.equal(x.body.job.state, "canceled");
  assert.equal(x.body.video.remaining, 1, "released");
  const j2 = await c.video(s1.id);
  assert.equal(j2.status, 201);
  const s2 = await c.session();
  const blocked = await c.video(s2.id);
  assert.equal(blocked.status, 429, "one at a time first");
  await app.db.prepare("UPDATE tutorial_jobs SET state = 'ready', allocation = 'counted' WHERE id = ?").bind(j2.body.job.id).run();
  const used = await c.video(s2.id);
  assert.equal(used.status, 402);
  assert.equal(used.body.code, "video-allowance-used");
  const walk = await c.req("POST", `/mentor/tutorial-sessions/${s2.id}/walk`, { step: 0, answer: "done" });
  assert.equal(walk.status, 200, "walking through still works");
});
await test("the daily per-account limit and the render budget stop new jobs without counting", async () => {
  const app = makeApp({ policy: { allowance: 10, budget: { daily_jobs: 2, monthly_jobs: 100 } } });
  app.env.TUTORIAL_TEST_POLICY.limits.concurrent_jobs_per_account = 10;
  const c = await new Client(app).ready();
  const ss = [await c.session(), await c.session(), await c.session()];
  assert.equal((await c.video(ss[0].id)).status, 201);
  assert.equal((await c.video(ss[1].id)).status, 201);
  const third = await c.video(ss[2].id);
  assert.equal(third.status, 503);
  assert.equal(third.body.code, "video-paused");
  assert.equal(await count(app.db, "SELECT COUNT(*) AS n FROM tutorial_jobs WHERE allocation IN ('reserved', 'counted')"), 2);
  const app2 = makeApp({ policy: { allowance: 10, budget: { daily_jobs: 100, monthly_jobs: 100 } } });
  app2.env.TUTORIAL_TEST_POLICY.limits.concurrent_jobs_per_account = 10;
  app2.env.TUTORIAL_TEST_POLICY.limits.jobs_per_account_per_day = 1;
  const d = await new Client(app2).ready();
  const s1 = await d.session();
  const s2 = await d.session();
  assert.equal((await d.video(s1.id)).status, 201);
  const lim = await d.video(s2.id);
  assert.equal(lim.status, 429);
  assert.equal(lim.body.code, "daily-limit");
});

// ------------------------------------------------------------------------------------------------ failure, retry, cancel
section("Failure, retry and cancel");
await test("a crash is retried once, then the job fails, the allowance is released and the compute time is kept", async () => {
  const app = makeApp();
  const c = await new Client(app).ready();
  const s = await c.session();
  const j = (await c.video(s.id)).body.job;
  let job = await T.claimJob(app.env, "w1");
  assert.equal(job.id, j.id);
  assert.equal(await T.failJob(app.env, j.id, "w1", "render-crash", { retry: true, renderMs: 1200 }), "retrying");
  let row = await app.db.prepare("SELECT * FROM tutorial_jobs WHERE id = ?").bind(j.id).first();
  assert.deepEqual([row.state, row.allocation], ["queued", "reserved"]);
  job = await T.claimJob(app.env, "w1");
  assert.equal(await T.failJob(app.env, j.id, "w1", "render-crash", { retry: true, renderMs: 800 }), "failed");
  row = await app.db.prepare("SELECT * FROM tutorial_jobs WHERE id = ?").bind(j.id).first();
  assert.deepEqual([row.state, row.allocation, row.attempts, row.render_ms], ["failed", "released", 2, 2000]);
  const view = (await c.req("GET", `/mentor/tutorial-jobs/${j.id}`)).body;
  assert.equal(view.job.state, "failed");
  assert.equal(view.video.used, 0);
  // The learner's own "Try again": a new job, reserved once, the failed one staying released.
  const again = await c.video(s.id);
  assert.equal(again.status, 201);
  assert.notEqual(again.body.job.id, j.id);
  assert.equal(await count(app.db, "SELECT COUNT(*) AS n FROM tutorial_jobs WHERE allocation = 'reserved'"), 1);
  assert.equal(await count(app.db, "SELECT COUNT(*) AS n FROM tutorial_jobs WHERE id = ? AND allocation = 'released'", j.id), 1);
});
await test("a lost worker's lease runs out: the job returns to the queue, then fails after the last attempt", async () => {
  const app = makeApp();
  const c = await new Client(app).ready();
  const s = await c.session();
  const j = (await c.video(s.id)).body.job;
  await T.claimJob(app.env, "w-lost", app.now());
  app.advance(PLANS.video.engineering.lease_seconds + 1);
  assert.equal(await T.expireLeases(app.env, app.now()), 1);
  let row = await app.db.prepare("SELECT state FROM tutorial_jobs WHERE id = ?").bind(j.id).first();
  assert.equal(row.state, "queued");
  await T.claimJob(app.env, "w-lost-2", app.now());
  app.advance(PLANS.video.engineering.lease_seconds + 1);
  await T.expireLeases(app.env, app.now());
  row = await app.db.prepare("SELECT state, allocation, error FROM tutorial_jobs WHERE id = ?").bind(j.id).first();
  assert.deepEqual([row.state, row.allocation, row.error], ["failed", "released", "timed-out"]);
});
await test("a worker that lost its lease can't finish or fail the job", async () => {
  const app = makeApp();
  const c = await new Client(app).ready();
  const s = await c.session();
  const j = (await c.video(s.id)).body.job;
  await T.claimJob(app.env, "w-a", app.now());
  assert.equal(await T.heartbeat(app.env, j.id, "w-b", { progress: 50 }, app.now()), false);
  assert.equal(await T.failJob(app.env, j.id, "w-b", "render-crash", { retry: false }), "not-held");
  assert.equal((await T.completeJob(app.env, j.id, "w-b", { video: new Uint8Array(10) })).outcome, "not-held");
});
await test("cancelling while rendering stops the renderer, stores nothing and counts nothing", async () => {
  const app = makeApp();
  const c = await new Client(app).ready();
  const s = await c.session();
  const j = (await c.video(s.id)).body.job;
  const running = runOnce(app.env, "w-cancel");
  for (let i = 0; i < 400; i += 1) {
    const row = await app.db.prepare("SELECT state, progress FROM tutorial_jobs WHERE id = ?").bind(j.id).first();
    if (row.state === "rendering" && row.progress > 15) break;
    await new Promise((r) => setTimeout(r, 20));
  }
  const x = await c.req("POST", `/mentor/tutorial-jobs/${j.id}/cancel`, {});
  assert.equal(x.body.canceled, true);
  const out = await running;
  assert.ok(["canceled", "not-held"].includes(out.outcome) || out.outcome === "discarded", JSON.stringify(out));
  const row = await app.db.prepare("SELECT state, allocation, video_key FROM tutorial_jobs WHERE id = ?").bind(j.id).first();
  assert.deepEqual([row.state, row.allocation, row.video_key], ["canceled", "released", null]);
  assert.equal(files(app.dir).length, 0);
});
await test("pausing stops new jobs and ends running ones as canceled, released; the written steps stay open", async () => {
  const app = makeApp({ policy: { allowance: 10, budget: POLICY.budget } });
  app.env.TUTORIAL_TEST_POLICY.limits.concurrent_jobs_per_account = 10;
  const c = await new Client(app).ready();
  const s1 = await c.session();
  const s2 = await c.session();
  const a = (await c.video(s1.id)).body.job;
  const b = (await c.video(s2.id)).body.job;
  const running = runOnce(app.env, "w-pause");
  for (let i = 0; i < 400; i += 1) {
    const row = await app.db.prepare("SELECT state, progress FROM tutorial_jobs WHERE id = ?").bind(a.id).first();
    if (row.state === "rendering" && row.progress > 15) break;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.equal(await T.setVideoPaused(app.db, true, "test pause", app.now()), 2, "the running job and the queued one");
  const out = await running;
  assert.ok(["canceled", "not-held", "discarded"].includes(out.outcome), JSON.stringify(out));
  const rows = await app.db.prepare("SELECT state, allocation FROM tutorial_jobs ORDER BY created_at").all();
  assert.deepEqual(rows.results.map((x) => [x.state, x.allocation]), [["canceled", "released"], ["canceled", "released"]]);
  assert.equal(files(app.dir).length, 0);
  const again = await c.video((await c.session()).id);
  assert.equal(again.body.code, "video-paused", "no new job while paused");
  const usage = await c.req("GET", "/mentor/video-usage");
  assert.equal(usage.body.video.used, 0, "nothing counted");
  assert.equal((await c.req("GET", `/mentor/tutorial-sessions/${s2.id}`)).status, 200, "the written steps stay open");
  assert.equal((await c.req("POST", `/mentor/tutorial-sessions/${s2.id}/walk`, { step: 0, answer: "done" })).status, 200, "the walk-through stays open");
  assert.equal(b.state, "queued");
});
await test("a video that fails its checks is never delivered: failed, released, no files", async () => {
  const app = makeApp();
  const c = await new Client(app).ready();
  const s = await c.session();
  const j = (await c.video(s.id)).body.job;
  const claimed = await T.claimJob(app.env, "w-bad", app.now());
  await T.heartbeat(app.env, j.id, "w-bad", { state: "rendering", progress: 50 }, app.now());
  const fake = new Uint8Array(5000);
  fake.set([0, 0, 0, 32, 102, 116, 121, 112]);
  const r = await T.completeJob(app.env, j.id, "w-bad", { video: fake, probe: { codec: "avc1", width: 1280, height: 720, duration: claimed.manifest.duration },
    report: { frames: claimed.manifest.frames, overflow: 1, scene_frames: claimed.manifest.scenes.map((x) => x.first_frame) } }, app.now());
  assert.equal(r.outcome, "failed");
  assert.ok(r.checks.find((x) => x.name === "no text overflowed its space").ok === false);
  const row = await app.db.prepare("SELECT state, allocation FROM tutorial_jobs WHERE id = ?").bind(j.id).first();
  assert.deepEqual([row.state, row.allocation], ["failed", "released"]);
  assert.equal(files(app.dir).length, 0);
});
await test("no more than the total render limit run at once", async () => {
  const app = makeApp({ policy: { allowance: 10, budget: POLICY.budget } });
  app.env.TUTORIAL_TEST_POLICY.limits.concurrent_jobs_per_account = 10;
  const accounts = [await new Client(app).ready(), await new Client(app).ready(), await new Client(app).ready()];
  for (const a of accounts) await a.video((await a.session()).id);
  assert.ok(await T.claimJob(app.env, "w1", app.now()));
  assert.ok(await T.claimJob(app.env, "w2", app.now()));
  assert.equal(await T.claimJob(app.env, "w3", app.now()), null);
});
await test("if the plan's steps change, a queued job fails without counting and a new video is refused until restarted", async () => {
  const app = makeApp();
  const c = await new Client(app).ready();
  const s = await c.session();
  const j = (await c.video(s.id)).body.job;
  T.TUTORIALS.tutorials[0].version = "2099-01-01.1";
  T.TUTORIALS.tutorials[0].sha256 = "changed";
  assert.equal(await T.claimJob(app.env, "w1", app.now()), null);
  const row = await app.db.prepare("SELECT state, allocation, error FROM tutorial_jobs WHERE id = ?").bind(j.id).first();
  assert.deepEqual([row.state, row.allocation, row.error], ["failed", "released", "plan-updated"]);
  const again = await c.video(s.id, { again: true });
  assert.equal(again.status, 409);
  assert.equal(again.body.code, "plan-updated");
  const view = (await c.req("GET", `/mentor/tutorial-sessions/${s.id}`)).body.session;
  assert.equal(view.plan_current, false);
});

// ------------------------------------------------------------------------------------------------ walk me through it
section("Walk me through it");
await test("only 'done' moves on; 'something else', 'stuck' and 'simpler' stay; the step must match", async () => {
  const app = makeApp({ renderer: false });
  const c = await new Client(app).ready();
  const s = await c.session();
  for (const answer of ["different", "stuck", "simpler"]) {
    const r = await c.req("POST", `/mentor/tutorial-sessions/${s.id}/walk`, { step: 0, answer });
    assert.equal(r.body.session.walk.step, 0, answer);
  }
  assert.equal((await c.req("POST", `/mentor/tutorial-sessions/${s.id}/walk`, { step: 3, answer: "done" })).status, 409);
  let view;
  for (let i = 0; i < s.steps.length; i += 1) view = (await c.req("POST", `/mentor/tutorial-sessions/${s.id}/walk`, { step: i, answer: "done" })).body.session;
  assert.equal(view.walk.step, s.steps.length);
  assert.equal(view.walk.log.length, 3 + s.steps.length);
  assert.equal(view.outcome, null, "finishing the steps never claims the problem is solved");
  const back = await c.req("POST", `/mentor/tutorial-sessions/${s.id}/restart-walk`, {});
  assert.equal(back.body.session.walk.step, 0);
});
await test("whether it helped is only ever the learner's own answer", async () => {
  const app = makeApp({ renderer: false });
  const c = await new Client(app).ready();
  const s = await c.session();
  assert.equal((await c.req("POST", `/mentor/tutorial-sessions/${s.id}/outcome`, { outcome: "solved" })).status, 400);
  const r = await c.req("POST", `/mentor/tutorial-sessions/${s.id}/outcome`, { outcome: "not-yet" });
  assert.equal(r.body.session.outcome, "not-yet");
});
await test("a report of a wrong step reaches a person; no account is attached to it", async () => {
  const app = makeApp({ renderer: false });
  const c = await new Client(app).ready();
  const s = await c.session();
  assert.equal((await c.req("POST", `/mentor/tutorial-sessions/${s.id}/feedback`, { kind: "report", reason: "nonsense" })).status, 400);
  const r = await c.req("POST", `/mentor/tutorial-sessions/${s.id}/feedback`, { kind: "report", reason: "out-of-date", step_id: "report", note: "x".repeat(900) });
  assert.equal(r.status, 201);
  const open = await T.openReports(app.db);
  assert.equal(open.length, 1);
  assert.equal(open[0].step_id, "report");
  assert.equal(open[0].note.length, 500);
  const cols = (await app.db.prepare("PRAGMA table_info(tutorial_feedback)").all()).results.map((x) => x.name);
  assert.ok(!cols.includes("account_id"));
});

// ------------------------------------------------------------------------------------------------ deletion and retention
section("Deletion and retention");
await test("deleting a tutorial removes its video, captions and words; a delivered video stays counted", async () => {
  const app = makeApp();
  const c = await new Client(app).ready();
  const s = await c.session();
  const j = (await c.video(s.id)).body.job;
  assert.equal((await runOnce(app.env, "w-del")).outcome, "ready");
  assert.equal(files(app.dir).length, 2);
  const d = await c.req("DELETE", `/mentor/tutorial-sessions/${s.id}`);
  assert.equal(d.status, 200);
  assert.equal(files(app.dir).length, 0);
  assert.equal((await c.req("GET", `/mentor/tutorial-sessions/${s.id}`)).status, 404);
  assert.equal((await c.raw("GET", `/mentor/tutorial-jobs/${j.id}/video`)).status, 404);
  const row = await app.db.prepare("SELECT session_id, manifest, video_key, allocation FROM tutorial_jobs WHERE id = ?").bind(j.id).first();
  assert.deepEqual([row.session_id, row.manifest, row.video_key, row.allocation], ["deleted", null, null, "counted"]);
  assert.equal((await c.req("GET", "/mentor/video-usage")).body.video.used, 1, "deleting doesn't refund a delivered video");
});
await test("after the retention period the sweep erases a tutorial and its files", async () => {
  const app = makeApp();
  const c = await new Client(app).ready();
  const s = await c.session();
  await c.video(s.id);
  assert.equal((await runOnce(app.env, "w-ret")).outcome, "ready");
  app.advance((PLANS.video.retention_days - 1) * 86400);
  assert.equal(await T.sweepExpired(app.env, app.now()), 0);
  app.advance(2 * 86400);
  assert.equal(await T.sweepExpired(app.env, app.now()), 1);
  assert.equal(files(app.dir).length, 0);
  assert.equal(await count(app.db, "SELECT COUNT(*) AS n FROM tutorial_sessions"), 0);
});
await test("deleting the account deletes every tutorial, job and file", async () => {
  const app = makeApp();
  const c = await new Client(app).ready();
  const s = await c.session();
  await c.video(s.id);
  assert.equal((await runOnce(app.env, "w-acct")).outcome, "ready");
  const r = await c.req("DELETE", "/me");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(await count(app.db, "SELECT COUNT(*) AS n FROM tutorial_sessions"), 0);
  assert.equal(await count(app.db, "SELECT COUNT(*) AS n FROM tutorial_jobs"), 0);
  assert.equal(files(app.dir).length, 0);
});

// ------------------------------------------------------------------------------------------------ reporting
section("Reporting for the owner and the HQ");
await test("the report has counts and compute time only, test records marked, cost unknown rather than invented", async () => {
  const { app } = sharedReady;
  const r = await T.tutorialReport(app.db, app.now());
  assert.ok(r.jobs.jobs >= 1 && r.jobs.ready >= 1);
  assert.equal(r.jobs.cost_minor, null);
  assert.equal(r.jobs.all_test, 1);
  const text = JSON.stringify(r);
  assert.ok(!/acc_[0-9a-f]{24}/.test(text) && !text.includes("grandchild"));
});

for (const d of stores) rmSync(d, { recursive: true, force: true });
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} passed`);
const jsonAt = process.argv.indexOf("--json");
if (jsonAt > 0) writeFileSync(process.argv[jsonAt + 1], JSON.stringify({ suite: "tutorials", results }, null, 1));
process.exit(failed.length ? 1 : 0);
