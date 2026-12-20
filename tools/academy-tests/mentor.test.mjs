/**
 * AUTONUITY Mentor: tests of the monthly allowance, usage counting, the spending guard, plan entitlements and the
 * subscription lifecycle (founder directive "Subscriptions & usage implementation", Dec 18, 2026; worker/academy/mentor.js;
 * docs/34). Run on this computer with an in-memory database, a stand-in AI provider that returns fixed fictional text,
 * and the Stripe stand-in (tools/test_providers.mjs). No request leaves the process and nothing is charged.
 *
 *   node tools/academy-tests/mentor.test.mjs [--json <results.json>]
 */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { academyModule, localEnv, memoryLimiter, ROOT } from "../academy_local.mjs";
import { TestProviders } from "../test_providers.mjs";

const { handleAcademy } = await academyModule();
const M = await import(pathToFileURL(join(ROOT, "worker", "academy", "mentor.js")).href);
const PLANS = M.PLANS;
const ORIGINAL = JSON.parse(JSON.stringify(PLANS));
const O = "http://127.0.0.1:4173";
const START = new Date("2027-01-31T15:00:00Z");
const BUDGET = { daily_requests: 1000, monthly_requests: 10000, daily_tokens: 1000000, monthly_tokens: 10000000,
  daily_cost_usd_cents: 100000, monthly_cost_usd_cents: 1000000, alert_at_percent: 80 };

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
    console.log(`  ✗ ${name}\n      ${String(e && e.stack ? e.stack : e).split("\n").slice(0, 5).join("\n      ")}`);
  }
}
function section(title) {
  group = title;
  console.log(`\n${title}`);
}
function resetPlans() {
  for (const k of Object.keys(PLANS)) delete PLANS[k];
  Object.assign(PLANS, JSON.parse(JSON.stringify(ORIGINAL)));
}

/** A stand-in AI provider: answers with fixed fictional text, or as a test tells it to. Counts its calls. */
function fakeAI() {
  const ai = { calls: 0, next: [], delay: 0 };
  ai.fn = async () => {
    ai.calls += 1;
    if (ai.delay) await new Promise((r) => setTimeout(r, ai.delay));
    const step = ai.next.length ? ai.next.shift() : { status: "ok" };
    if (step.throw) throw new Error("provider down");
    return { text: "A fictional test answer about checking a caller's identity.", tokens_in: 40, tokens_out: 120, ...step };
  };
  return ai;
}

function makeApp({ ai = fakeAI(), budget = BUDGET, commerce = "test", providers = true } = {}) {
  resetPlans();
  if (budget) PLANS.mentor.budget = { ...budget };
  let now = new Date(START);
  const stand = providers ? new TestProviders({ clock: () => new Date(now) }) : null;
  const { env, db } = localEnv({ dbPath: ":memory:", outbox: false, secret: "test-secret-not-used-anywhere-else",
    clock: () => new Date(now), limiter: memoryLimiter(100000, 60), commerce, providers: stand || undefined });
  if (ai) env.MENTOR_PROVIDER = ai.fn;
  const handle = (request) => handleAcademy(request, env);
  if (stand) stand.connect(handle, O);
  return { env, db, ai, stand, handle, now: () => new Date(now), set(d) { now = new Date(d); },
    advanceMinutes(m) { now = new Date(now.getTime() + m * 60000); } };
}

class Client {
  constructor(app) { this.app = app; this.cookie = ""; this.n = 0; }

  async req(method, path, body, headers = {}) {
    const h = { Origin: O, ...headers };
    if (body !== undefined) h["Content-Type"] = "application/json";
    if (this.cookie) h.Cookie = this.cookie;
    const res = await this.app.handle(new Request(`${O}/api/academy${path}`, { method, headers: h,
      body: body === undefined ? undefined : JSON.stringify(body) }));
    for (const c of res.headers.getSetCookie()) {
      const v = c.split(";")[0];
      this.cookie = v.endsWith("=") ? "" : v;
    }
    return { status: res.status, body: await res.json() };
  }

  async account() {
    const r = await this.req("POST", "/accounts", {});
    assert.equal(r.status, 201);
    return r.body;
  }

  async start() {
    const r = await this.req("POST", "/mentor/start", { adult: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.usage;
  }

  ask(extra = {}) {
    this.n += 1;
    return this.req("POST", "/mentor/ask", { request_id: `req-${String(this.n).padStart(6, "0")}`, question: "How can I check a caller is really my bank?", ...extra });
  }

  usage() { return this.req("GET", "/mentor/usage").then((r) => r.body.usage); }
}

async function signedIn(app) {
  const c = new Client(app);
  const acct = await c.account();
  return { c, id: acct.account.id };
}

// ------------------------------------------------------------------------------------------------ periods
section("Allowance periods");
await test("midnight Toronto time on the anchor day; the month's last day when shorter; never drifting", () => {
  const a = "2027-01-31T15:00:00.000Z"; // 10:00 on Jan 31 in Toronto
  const at = (d) => M.periodOf(a, new Date(d));
  assert.equal(at("2027-01-31T16:00:00Z").start.toISOString(), "2027-01-31T05:00:00.000Z", "midnight EST on the anchor day");
  assert.equal(at("2027-02-10T00:00:00Z").end.toISOString(), "2027-02-28T05:00:00.000Z", "Feb 28, 00:00 EST");
  assert.equal(at("2027-03-01T00:00:00Z").end.toISOString(), "2027-03-31T04:00:00.000Z", "back to the 31st, 00:00 EDT after the clocks change");
  assert.equal(at("2027-04-30T04:00:00Z").start.toISOString(), "2027-04-30T04:00:00.000Z", "a period starts exactly at midnight");
  assert.equal(at("2027-04-30T03:59:59Z").start.toISOString(), "2027-03-31T04:00:00.000Z");
  assert.equal(at("2027-12-31T05:00:00Z").end.toISOString(), "2028-01-31T05:00:00.000Z", "across a year");
});
await test("the HQ's examples: anchor Mar 31, 2027 renews Feb 29, 2028; anchor on the 15th keeps the 15th", () => {
  const p = M.periodOf("2027-03-31T16:00:00.000Z", new Date("2028-02-15T00:00:00Z"));
  assert.equal(p.end.toISOString(), "2028-02-29T05:00:00.000Z");
  const q = M.periodOf("2027-01-15T13:30:00.000Z", new Date("2027-06-20T00:00:00Z"));
  assert.equal(q.start.toISOString(), "2027-06-15T04:00:00.000Z");
  assert.equal(q.end.toISOString(), "2027-07-15T04:00:00.000Z");
});
await test("an account started late in the evening in Toronto anchors on Toronto's date, not UTC's", () => {
  const p = M.periodOf("2027-02-01T03:30:00.000Z", new Date("2027-02-10T00:00:00Z")); // 22:30 Jan 31 in Toronto
  assert.equal(p.end.toISOString(), "2027-02-28T05:00:00.000Z");
});

// ------------------------------------------------------------------------------------------------ availability
section("Honest availability");
await test("with no AI provider (as on Cloudflare today) Mentor says it isn't open and counts nothing", async () => {
  const app = makeApp({ ai: null });
  const { c } = await signedIn(app);
  await c.start();
  const r = await c.ask();
  assert.equal(r.status, 503);
  assert.equal(r.body.code, "mentor-unavailable");
  assert.equal(r.body.usage.used, 0);
  assert.equal((await app.db.prepare("SELECT COUNT(*) AS n FROM mentor_usage").first()).n, 0);
});
await test("with any budget value unset, Mentor is paused and no AI call is made", async () => {
  const app = makeApp({ budget: { ...BUDGET, monthly_cost_usd_cents: null } });
  const { c } = await signedIn(app);
  await c.start();
  const r = await c.ask();
  assert.equal(r.status, 503);
  assert.equal(r.body.code, "mentor-paused");
  assert.equal(app.ai.calls, 0);
});
await test("the shipped policy: Free is 15 a month, warning after 12, no card, test budget US$10 a month, paid allowances unset", () => {
  assert.equal(ORIGINAL.plans.find((p) => p.id === "free").mentor_allowance, 15);
  assert.equal(ORIGINAL.plans.find((p) => p.id === "free").card_required, false);
  assert.equal(ORIGINAL.mentor.warning_after, 12);
  // Private testing budget set by the founder on Dec 18, 2026 (docs/39): US$1 a day, US$10 a month.
  assert.equal(ORIGINAL.mentor.budget.daily_cost_usd_cents, 100);
  assert.equal(ORIGINAL.mentor.budget.monthly_cost_usd_cents, 1000);
  assert.equal(ORIGINAL.plans.find((p) => p.id === "individual").mentor_allowance, null);
  assert.ok(ORIGINAL.plans.every((p) => p.approvals.sale === false), "nothing is approved for sale");
});

// ------------------------------------------------------------------------------------------------ the journey
section("The free journey, 1 to 15");
await test("a new account needs no card and starts at 0 of 15", async () => {
  const app = makeApp();
  const { c } = await signedIn(app);
  const before = await c.usage();
  assert.equal(before.started, false);
  assert.equal(before.allowance, 15);
  const u = await c.start();
  assert.equal(u.used, 0);
  assert.equal(u.remaining, 15);
  assert.equal(u.resets_at, "2027-02-28T05:00:00.000Z");
  assert.equal((await app.db.prepare("SELECT COUNT(*) AS n FROM academy_orders").first()).n, 0, "no order, no card");
});
await test("signed out, or without confirming age, Mentor is refused", async () => {
  const app = makeApp();
  const anon = new Client(app);
  assert.equal((await anon.ask()).status, 401);
  const { c } = await signedIn(app);
  assert.equal((await c.req("POST", "/mentor/start", { adult: false })).status, 400);
  assert.equal((await c.ask()).body.code, "not-started");
});
await test("no prompt through 12; after 12, 3 left; then 2, 1; after 15, exhausted with the reset date", async () => {
  const app = makeApp();
  const { c } = await signedIn(app);
  await c.start();
  for (let i = 1; i <= 15; i += 1) {
    const r = await c.ask();
    assert.equal(r.status, 200, `response ${i}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.counted, true);
    const u = r.body.usage;
    assert.equal(u.used, i);
    if (i < 12) assert.equal(u.warning, false, `no warning at ${i}`);
    if (i === 12) assert.deepEqual([u.warning, u.remaining], [true, 3]);
    if (i === 13) assert.deepEqual([u.warning, u.remaining], [true, 2]);
    if (i === 14) assert.deepEqual([u.warning, u.remaining], [true, 1]);
    if (i === 15) {
      assert.deepEqual([u.warning, u.exhausted, u.remaining], [false, true, 0]);
      assert.equal(u.resets_at, "2027-02-28T05:00:00.000Z");
      assert.equal(u.upgrade.available, false, "no upgrade offered while the plan isn't approved or checkout isn't live");
      assert.ok(u.upgrade.reasons.includes("not-approved") && u.upgrade.reasons.includes("allowance-not-set"));
      assert.ok(u.keeps_after_allowance.includes("Saved progress"));
    }
  }
  const r16 = await c.ask();
  assert.equal(r16.status, 402);
  assert.equal(r16.body.code, "allowance-used");
  assert.match(r16.body.message, /used your 15 free Mentor responses for this month/);
  assert.equal(app.ai.calls, 15, "the 16th never reaches the AI");
  const daily = await app.db.prepare("SELECT event, n, test FROM mentor_daily ORDER BY event").all();
  const by = Object.fromEntries(daily.results.map((x) => [x.event, x]));
  assert.equal(by["quota.warning"].n, 1);
  assert.equal(by["quota.exhausted"].n, 1);
  assert.equal(by["quota.blocked"].n, 1);
  assert.ok(daily.results.every((x) => x.test === 1), "local records are marked test");
});
await test("after exhaustion the account, its other records and the Academy still work", async () => {
  const app = makeApp();
  const { c } = await signedIn(app);
  await c.start();
  for (let i = 0; i < 15; i += 1) await c.ask();
  assert.equal((await c.req("GET", "/status")).status, 200);
  assert.equal((await c.req("GET", "/me")).status, 200);
  const u = await c.usage();
  assert.equal(u.exhausted, true);
  assert.equal(u.signed_in, true);
});
await test("the allowance renews at the exact reset time and does not roll over", async () => {
  const app = makeApp();
  const { c } = await signedIn(app);
  await c.start();
  for (let i = 0; i < 4; i += 1) await c.ask();
  app.set("2027-02-28T04:59:59Z");
  assert.equal((await c.usage()).used, 4);
  app.set("2027-02-28T05:00:00Z");
  const u = await c.usage();
  assert.deepEqual([u.used, u.remaining, u.allowance], [0, 15, 15], "11 unused do not carry over");
  assert.equal(u.resets_at, "2027-03-31T04:00:00.000Z");
});

// ------------------------------------------------------------------------------------------------ counting rules
section("What counts");
await test("a failure is not counted and says so; a retry with a new id is answered", async () => {
  const app = makeApp();
  const { c } = await signedIn(app);
  await c.start();
  app.ai.next.push({ status: "error" }, { throw: true });
  const a = await c.ask();
  assert.equal(a.status, 502);
  assert.match(a.body.message, /Nothing was counted/);
  const b = await c.ask();
  assert.equal(b.status, 502);
  const ok = await c.ask();
  assert.equal(ok.body.counted, true);
  assert.equal(ok.body.usage.used, 1);
});
await test("a safety-only refusal, a partial answer and a non-substantive reply are not counted", async () => {
  const app = makeApp();
  const { c } = await signedIn(app);
  await c.start();
  app.ai.next.push({ status: "refused", text: "I can't help with that." }, { status: "partial", text: "Half an ans" }, { status: "ok", substantive: false });
  const r1 = await c.ask();
  assert.deepEqual([r1.body.counted, r1.body.outcome, r1.body.answer.refusal], [false, "refused", true]);
  const r2 = await c.ask();
  assert.deepEqual([r2.body.counted, r2.body.outcome, r2.body.answer.complete], [false, "partial", false]);
  const r3 = await c.ask();
  assert.equal(r3.body.counted, false);
  assert.equal(r3.body.usage.used, 0);
  const spend = await app.db.prepare("SELECT requests FROM mentor_spend WHERE period LIKE 'd:%'").first();
  assert.equal(spend.requests, 3, "uncounted requests still use the internal budget");
});
await test("a regeneration the learner asks for counts once", async () => {
  const app = makeApp();
  const { c } = await signedIn(app);
  await c.start();
  await c.ask();
  const r = await c.ask({ regenerate: true });
  assert.equal(r.body.counted, true);
  assert.equal(r.body.usage.used, 2);
  const kinds = await app.db.prepare("SELECT kind FROM mentor_usage ORDER BY created_at, kind").all();
  assert.deepEqual(kinds.results.map((x) => x.kind).sort(), ["answer", "regeneration"]);
});
await test("the same request id twice: one AI call, one count", async () => {
  const app = makeApp();
  const { c } = await signedIn(app);
  await c.start();
  const body = { request_id: "same-request-0001", question: "What is a deepfake?" };
  const a = await c.req("POST", "/mentor/ask", body);
  const b = await c.req("POST", "/mentor/ask", body);
  assert.equal(a.body.counted, true);
  assert.deepEqual([b.body.duplicate, b.body.counted, b.body.usage.used], [true, false, 1]);
  assert.equal(app.ai.calls, 1);
});
await test("no question or answer text is stored", async () => {
  const app = makeApp();
  const { c } = await signedIn(app);
  await c.start();
  await c.ask({ question: "A fictional private worry about my neighbour Zebulon" });
  const dump = JSON.stringify((await app.db.prepare("SELECT * FROM mentor_usage").all()).results);
  assert.ok(!dump.includes("Zebulon") && !dump.includes("fictional test answer"));
});
await test("a client's own counter or plan claim changes nothing", async () => {
  const app = makeApp();
  const { c } = await signedIn(app);
  await c.start();
  for (let i = 0; i < 15; i += 1) await c.ask();
  const r = await c.ask({ used: 0, remaining: 15, plan: "individual", allowance: 999 });
  assert.equal(r.status, 402);
});
await test("a cross-site request is refused", async () => {
  const app = makeApp();
  const { c } = await signedIn(app);
  await c.start();
  const r = await c.req("POST", "/mentor/ask", { request_id: "cross-site-0001", question: "Hi" }, { Origin: "https://evil.example" });
  assert.equal(r.status, 403);
});

// ------------------------------------------------------------------------------------------------ concurrency
section("Simultaneous requests and reservations");
await test("20 simultaneous questions with 15 left: exactly 15 counted, never more", async () => {
  const app = makeApp();
  app.ai.delay = 5;
  const { c } = await signedIn(app);
  await c.start();
  const all = await Promise.all(Array.from({ length: 20 }, (_, i) => c.req("POST", "/mentor/ask", { request_id: `burst-${String(i).padStart(4, "0")}`, question: "Hello?" })));
  const counted = all.filter((r) => r.status === 200 && r.body.counted).length;
  const refused = all.filter((r) => r.status === 402).length;
  assert.equal(counted, 15);
  assert.equal(refused, 5);
  assert.equal((await c.usage()).used, 15);
  assert.equal(app.ai.calls, 15);
});
await test("a reservation left unsettled stops counting after reservation_minutes", async () => {
  const app = makeApp();
  const { c, id } = await signedIn(app);
  const u = await c.start();
  await app.db.prepare(`INSERT INTO mentor_usage (id, account_id, request_id, period_start, plan_id, kind, state, created_at)
    VALUES ('mu_stuck', ?, 'stuck-request-1', ?, 'free', 'answer', 'reserved', ?)`).bind(id, u.period_start, app.now().toISOString()).run();
  assert.equal((await c.usage()).used, 1);
  app.advanceMinutes(PLANS.mentor.reservation_minutes + 1);
  assert.equal((await c.usage()).used, 0);
});

// ------------------------------------------------------------------------------------------------ guard
section("Spending guard and abuse limits");
await test("the per-account daily limit refuses without counting", async () => {
  const app = makeApp();
  PLANS.mentor.limits.requests_per_account_per_day = 3;
  const { c } = await signedIn(app);
  await c.start();
  app.ai.next.push({ status: "error" }, { status: "error" }, { status: "error" });
  for (let i = 0; i < 3; i += 1) await c.ask();
  const r = await c.ask();
  assert.equal(r.status, 429);
  assert.equal(r.body.code, "daily-limit");
});
await test("reaching the daily budget pauses Mentor; nothing counted; the owner resumes it", async () => {
  const app = makeApp({ budget: { ...BUDGET, daily_requests: 2 } });
  const { c } = await signedIn(app);
  await c.start();
  await c.ask();
  await c.ask();
  const r = await c.ask();
  assert.equal(r.status, 503);
  assert.equal(r.body.code, "mentor-paused");
  assert.equal(r.body.usage.used, 2);
  const rep = await M.report(app.db, app.now());
  assert.equal(rep.paused, true);
  assert.ok(rep.budget.alerts.some((a) => a.startsWith("daily requests")));
  PLANS.mentor.budget.daily_requests = 100;
  await M.setPaused(app.db, false, null, app.now());
  assert.equal((await c.ask()).body.counted, true);
});
await test("the owner's pause stops every AI call", async () => {
  const app = makeApp();
  const { c } = await signedIn(app);
  await c.start();
  await M.setPaused(app.db, true, "test", app.now());
  const r = await c.ask();
  assert.equal(r.status, 503);
  assert.equal(app.ai.calls, 0);
});
await test("an over-long question is refused before anything is reserved", async () => {
  const app = makeApp();
  const { c } = await signedIn(app);
  await c.start();
  const r = await c.ask({ question: "x".repeat(PLANS.mentor.limits.question_max_chars + 1) });
  assert.equal(r.status, 400);
  assert.equal((await app.db.prepare("SELECT COUNT(*) AS n FROM mentor_usage").first()).n, 0);
});

// ------------------------------------------------------------------------------------------------ checkout
function approveIndividual(allowance = 200) {
  const p = PLANS.plans.find((x) => x.id === "individual");
  p.approvals.sale = true;
  p.approvals.display = true;
  p.mentor_allowance = allowance;
}

async function subscribe(app, c) {
  const r = await c.req("POST", "/mentor/checkout", { plan: "individual", request_id: "checkout-0001" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const sid = r.body.url.split("/").pop();
  return app.stand.subscribeStripe(sid);
}

section("Paid plans (test mode only)");
await test("checkout is refused while the plan is not approved, with honest reasons", async () => {
  const app = makeApp();
  const { c } = await signedIn(app);
  await c.start();
  const r = await c.req("POST", "/mentor/checkout", { plan: "individual", request_id: "checkout-0001" });
  assert.equal(r.status, 409);
  assert.deepEqual(r.body.blockers, ["not-approved", "allowance-not-set"]);
  assert.equal((await c.req("POST", "/mentor/checkout", { plan: "household", request_id: "checkout-0002" })).body.blockers.includes("gated"), true);
});
await test("without payment credentials checkout is refused even when approved", async () => {
  const app = makeApp({ providers: false });
  approveIndividual();
  const { c } = await signedIn(app);
  await c.start();
  const r = await c.req("POST", "/mentor/checkout", { plan: "individual", request_id: "checkout-0001" });
  assert.deepEqual(r.body.blockers, ["checkout-not-live"]);
});
await test("approved in test mode: the terms come first, and a cancelled checkout changes nothing", async () => {
  const app = makeApp();
  approveIndividual();
  const { c } = await signedIn(app);
  await c.start();
  const r = await c.req("POST", "/mentor/checkout", { plan: "individual", request_id: "checkout-0001" });
  assert.equal(r.status, 201);
  assert.deepEqual(r.body.terms, { plan: "individual", price_minor: 999, currency: "CAD", interval: "month", mentor_allowance: 200, policy_version: PLANS.version });
  assert.equal(r.body.test, true);
  const u = await c.usage();
  assert.deepEqual([u.plan, u.allowance], ["free", 15], "no access until a verified event");
});
await test("a completed test checkout gives the paid allowance; the duplicate event changes nothing", async () => {
  const app = makeApp();
  approveIndividual();
  const { c } = await signedIn(app);
  await c.start();
  for (let i = 0; i < 15; i += 1) await c.ask();
  const ex = await c.usage();
  assert.equal(ex.upgrade.available, true, "upgrade offered when approved and checkout is live (test)");
  assert.equal(ex.upgrade.price_text, "$9.99/month");
  const s = await subscribe(app, c);
  assert.equal((await app.stand.sendStripe(s.completed)).status, 200);
  const created = await app.stand.sendStripe(s.created);
  assert.equal(created.status, 200);
  const again = await app.stand.sendStripe(s.created);
  assert.equal(again.body.duplicate, true);
  const u = await c.usage();
  assert.deepEqual([u.plan, u.allowance, u.used, u.remaining, u.exhausted], ["individual", 200, 15, 185, false]);
  assert.equal((await c.ask()).body.counted, true);
  assert.equal((await app.db.prepare("SELECT COUNT(*) AS n FROM mentor_entitlements").first()).n, 1);
});
await test("out of order: the subscription event before checkout's still works, once", async () => {
  const app = makeApp();
  approveIndividual();
  const { c } = await signedIn(app);
  await c.start();
  const s = await subscribe(app, c);
  await app.stand.sendStripe(s.created);
  await app.stand.sendStripe(s.completed);
  assert.equal((await c.usage()).plan, "individual");
  assert.equal((await app.db.prepare("SELECT COUNT(*) AS n FROM mentor_entitlements").first()).n, 1);
});
await test("an older event never overwrites a newer one", async () => {
  const app = makeApp();
  approveIndividual();
  const { c } = await signedIn(app);
  await c.start();
  const s = await subscribe(app, c);
  await app.stand.sendStripe(s.completed);
  const t = s.created.created;
  await app.stand.sendStripe(app.stand.stripeEvent("customer.subscription.updated", { ...s.subscription, status: "active" }, t + 100));
  const stale = await app.stand.sendStripe(app.stand.stripeEvent("customer.subscription.updated", { ...s.subscription, status: "unpaid" }, t + 50));
  assert.equal(stale.status, 200);
  assert.equal((await c.usage()).plan, "individual");
});
await test("cancellation at period end keeps access until the end, then Free; history is kept", async () => {
  const app = makeApp();
  approveIndividual();
  const { c } = await signedIn(app);
  await c.start();
  const s = await subscribe(app, c);
  await app.stand.sendStripe(s.completed);
  await app.stand.sendStripe(s.created);
  await c.ask();
  const t = s.created.created;
  await app.stand.sendStripe(app.stand.stripeEvent("customer.subscription.updated", { ...s.subscription, cancel_at_period_end: true }, t + 10));
  const mid = await c.usage();
  assert.deepEqual([mid.plan, mid.entitlement.cancel_at_period_end], ["individual", true]);
  await app.stand.sendStripe(app.stand.stripeEvent("customer.subscription.deleted", { ...s.subscription, status: "canceled" }, t + 20));
  const after = await c.usage();
  assert.deepEqual([after.plan, after.allowance, after.used], ["free", 15, 1]);
  const late = await app.stand.sendStripe(app.stand.stripeEvent("customer.subscription.updated", { ...s.subscription, status: "active" }, t + 30));
  assert.equal(late.status, 200);
  assert.equal((await c.usage()).plan, "free", "an ended subscription is not revived by a stray event");
});
await test("a failed payment keeps access while retried (past_due), then Free when unpaid", async () => {
  const app = makeApp();
  approveIndividual();
  const { c } = await signedIn(app);
  await c.start();
  const s = await subscribe(app, c);
  await app.stand.sendStripe(s.completed);
  await app.stand.sendStripe(s.created);
  const t = s.created.created;
  await app.stand.sendStripe(app.stand.stripeEvent("invoice.payment_failed", { id: "in_test_1", object: "invoice", subscription: s.subscription.id }, t + 5));
  await app.stand.sendStripe(app.stand.stripeEvent("customer.subscription.updated", { ...s.subscription, status: "past_due" }, t + 6));
  assert.equal((await c.usage()).plan, "individual");
  await app.stand.sendStripe(app.stand.stripeEvent("customer.subscription.updated", { ...s.subscription, status: "unpaid" }, t + 7));
  assert.equal((await c.usage()).plan, "free");
  const failed = await app.db.prepare("SELECT n FROM mentor_daily WHERE event = 'subscription.payment_failed'").first();
  assert.equal(failed.n, 1);
});
await test("a refund ends access through the owner's revocation, keeping history", async () => {
  const app = makeApp();
  approveIndividual();
  const { c } = await signedIn(app);
  await c.start();
  const s = await subscribe(app, c);
  await app.stand.sendStripe(s.completed);
  await app.stand.sendStripe(s.created);
  const e = await app.db.prepare("SELECT id FROM mentor_entitlements").first();
  assert.equal(await M.revokeEntitlement(app.db, e.id, app.now()), true);
  assert.equal((await c.usage()).plan, "free");
});
await test("a wrong amount, a bad signature and a live event in test mode give no access", async () => {
  const app = makeApp();
  approveIndividual();
  const { c } = await signedIn(app);
  await c.start();
  const s = await subscribe(app, c);
  const wrong = app.stand.stripeEvent("checkout.session.completed", { ...s.completed.data.object, amount_total: 1 });
  assert.equal((await app.stand.sendStripe(wrong)).body.ok, true);
  assert.equal((await c.usage()).plan, "free");
  const forged = await app.stand.sendStripe(s.created, { signature: "t=1,v1=" + "0".repeat(64) });
  assert.equal(forged.status, 400);
  const live = { ...s.created, id: "evt_live_1", livemode: true };
  assert.equal((await app.stand.sendStripe(live)).status, 400);
  assert.equal((await c.usage()).plan, "free");
});
await test("self-service billing opens the provider's page for a subscriber only", async () => {
  const app = makeApp();
  approveIndividual();
  const { c } = await signedIn(app);
  await c.start();
  assert.equal((await c.req("POST", "/mentor/billing", {})).status, 404);
  const s = await subscribe(app, c);
  await app.stand.sendStripe(s.completed);
  await app.stand.sendStripe(s.created);
  const r = await c.req("POST", "/mentor/billing", {});
  assert.equal(r.status, 200);
  assert.match(r.body.url, /\/stripe\/billing\/cus_/);
});
await test("a subscriber can't buy the same plan twice", async () => {
  const app = makeApp();
  approveIndividual();
  const { c } = await signedIn(app);
  await c.start();
  const s = await subscribe(app, c);
  await app.stand.sendStripe(s.completed);
  await app.stand.sendStripe(s.created);
  const r = await c.req("POST", "/mentor/checkout", { plan: "individual", request_id: "checkout-0009" });
  assert.equal(r.body.code, "already-subscribed");
});

// ------------------------------------------------------------------------------------------------ funded access
section("Sponsored and institutional access");
await test("a sponsored membership gives the plan, is never charged, and ends on its date", async () => {
  const app = makeApp();
  approveIndividual();
  const { c, id } = await signedIn(app);
  await c.start();
  await M.grantFunded(app.db, { accountId: id, planId: "individual", source: "sponsored", endsAt: "2027-03-01T00:00:00.000Z", reference: "fictional-sponsor-1" }, app.now());
  const u = await c.usage();
  assert.deepEqual([u.plan, u.entitlement.source], ["individual", "sponsored"]);
  const r = await c.req("POST", "/mentor/checkout", { plan: "individual", request_id: "checkout-0001" });
  assert.equal(r.body.code, "already-funded");
  app.set("2027-03-01T00:00:01Z");
  assert.equal((await c.usage()).plan, "free");
});
await test("funded entitlements stay apart from subscriptions in the report; test records are marked", async () => {
  const app = makeApp();
  approveIndividual();
  const { c, id } = await signedIn(app);
  await c.start();
  await M.grantFunded(app.db, { accountId: id, planId: "individual", source: "institution", endsAt: null }, app.now());
  await c.ask();
  const rep = await M.report(app.db, app.now());
  assert.deepEqual(rep.active_entitlements.map((x) => [x.plan_id, x.source]), [["individual", "institution"]]);
  assert.equal(rep.usage.counted, 1);
  assert.match(rep.note, /never revenue/);
});

resetPlans();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} passed`);
const jsonAt = process.argv.indexOf("--json");
if (jsonAt > 0) writeFileSync(process.argv[jsonAt + 1], JSON.stringify({ suite: "mentor", results }, null, 2));
process.exit(failed.length ? 1 : 0);
