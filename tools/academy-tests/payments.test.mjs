/**
 * AUTONUITY Academy: tests of enrolment fees, payments, places, subsidies and sponsorship (founder directive of
 * Dec 10, 2026; worker/academy/payments.js), run on this computer against stand-ins for Stripe and PayPal
 * (tools/test_providers.mjs). Every learner, payer, institution and sponsor here is fictional, the database lives in
 * memory and nothing leaves the process: no request reaches Stripe or PayPal, and no email is sent.
 *
 *   node tools/academy-tests/payments.test.mjs [--json <results.json>]
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { academyModule, localEnv, memoryLimiter, ownerModule, ROOT } from "../academy_local.mjs";
import { TestProviders } from "../test_providers.mjs";

const { handleAcademy, PROGRAMMES } = await academyModule();
const owner = await ownerModule();
const fees = await import(pathToFileURL(join(ROOT, "worker", "academy", "payments_owner.js")).href);
// The server's own pricing object: one test changes it in memory to stand for a pricing change, then puts it back.
const SERVER = await import(pathToFileURL(join(ROOT, "worker", "academy", "payments.js")).href);
// A school asking for places (Round 2 revised review, Dec 15, 2026: every request says what kind of institution it is).
const SCHOOL = { organisation: "Fictional Lakeside School", institution_type: "school", contact_name: "Jordan Example",
  contact_email: "jordan@example.org", contact_role: "Principal", programme: "mixed", consent: true };
const PRICING = JSON.parse(readFileSync(join(ROOT, "worker", "academy", "pricing.json"), "utf8"));
const O = "http://127.0.0.1:4173";
const START = new Date("2026-12-10T15:00:00Z");
const ADULT = Object.keys(PROGRAMMES).find((t) => !PROGRAMMES[t].minor && PROGRAMMES[t].forms && PROGRAMMES[t].task);
const MINOR = Object.keys(PROGRAMMES).find((t) => PROGRAMMES[t].minor);

// ------------------------------------------------------------------------------------------------ harness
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

function makeApp(options = {}) {
  let now = new Date(START);
  const providers = new TestProviders({ clock: () => new Date(now) });
  const { env, db, sent } = localEnv({ dbPath: ":memory:", outbox: false, secret: "test-secret-not-used-anywhere-else",
    clock: () => new Date(now), limiter: memoryLimiter(10000, 60), commerce: "test", providers, month: "2027-12", ...options });
  const handle = (request) => handleAcademy(request, env);
  providers.connect(handle, O);
  return {
    env, db, sent, providers, handle,
    advanceMinutes(m) { now = new Date(now.getTime() + m * 60000); },
    advanceDays(d) { now = new Date(now.getTime() + d * 86400000); },
    now: () => new Date(now),
  };
}

class Client {
  constructor(app) {
    this.app = app;
    this.cookie = "";
  }

  async req(method, path, body) {
    const headers = { Origin: O };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (this.cookie) headers.Cookie = this.cookie;
    const res = await this.app.handle(new Request(`${O}/api/academy${path}`, { method, headers,
      body: body === undefined ? undefined : JSON.stringify(body) }));
    for (const c of res.headers.getSetCookie()) {
      const v = c.split(";")[0];
      this.cookie = v.endsWith("=") ? "" : v;
    }
    return { ...(await res.json()), status: res.status };
  }

  get(p) { return this.req("GET", p); }
  post(p, b = {}) { return this.req("POST", p, b); }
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
async function rejects(promise, pattern) {
  await assert.rejects(promise, pattern);
}

function decodeMessage(bytes) {
  const raw = new TextDecoder().decode(bytes);
  const texts = [];
  const re = /Content-Type: text\/(plain|html); charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/g;
  for (let m = re.exec(raw); m; m = re.exec(raw)) texts.push(Buffer.from(m[2].replace(/\s+/g, ""), "base64").toString("utf8"));
  return { raw, text: texts[0] || "", html: texts[1] || "" };
}

// ------------------------------------------------------------------------------------------------ flows
const lastPart = (url) => new URL(url).pathname.split("/").pop();

async function learner(app, { guide = false } = {}) {
  const c = new Client(app);
  c.key = ok(await c.post("/accounts"), 201).key;
  // The person ticks "I've saved the key" (review of Dec 14, 2026: a new place waits until the key is saved).
  ok(await c.post("/me/key-saved", { confirm: true }));
  if (guide) ok(await c.post("/me/guide", { confirm: true }));
  return c;
}

/** Who is learning (review of Dec 14, 2026): the tests' learners are adults, except in children's programmes. */
function bandFor(programme) {
  return PROGRAMMES[programme] && PROGRAMMES[programme].minor ? "under-13" : "18-plus";
}

/** Signs in again with the learner's key (sessions end long before the 30-day windows tested here). */
async function signIn(c) {
  ok(await c.post("/session", { code: c.key }));
  return c;
}

function checkout(c, programme = ADULT, extra = {}) {
  return c.post("/payments/checkout", { programme, provider: "stripe", adult_confirmed: true, age_band: bandFor(programme), ...extra });
}

/** A learner key with one paid enrolment, through Stripe (default) or PayPal. */
async function paidLearner(app, { provider = "stripe", email = "riley.payer@example.com", programme = ADULT } = {}) {
  const c = await learner(app);
  const r = ok(await checkout(c, programme, { provider }), 201);
  if (provider === "stripe") app.providers.payStripe(lastPart(r.url), { email, name: "Riley Fictional" });
  else {
    app.providers.approvePayPal(lastPart(r.url), { email });
    ok(await c.post(`/payments/orders/${r.order.reference}/sync`));
  }
  await app.providers.flush();
  const me = ok(await c.get("/me"));
  c.enrollment = me.enrollments[0].id;
  c.reference = r.order.reference;
  return c;
}

const prog = () => PROGRAMMES[ADULT];
const keyOf = (item, i) => item.id || `stage-${i + 1}`;
function bestPath(item) {
  const path = [];
  let node = item.start;
  for (let guard = 0; !item.nodes[node].end && guard < 50; guard += 1) {
    const choices = item.nodes[node].choices;
    const c = ["best", "ok", "unsafe"].map((q) => choices.find((x) => x.quality === q)).find(Boolean) || choices[0];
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
async function finishProgramme(c, enrollment, p) {
  const r = p.requirements;
  ok(await c.post(`/enrollments/${enrollment}/progress`, { items: [...r.lessons, ...r.practice, ...(r.final && !r.final_graded ? [r.final] : [])] }));
  for (const kind of ["final", "task"]) {
    const a = ok(await c.post(`/enrollments/${enrollment}/attempts`, { kind })).attempt;
    const items = kind === "task" ? p.task.stages : p.forms[a.form];
    ok(await c.post(`/attempts/${a.id}/submit`, { answers: Object.fromEntries(items.map((it, i) => [keyOf(it, i), correct(it)])) }));
  }
}

async function verifiedInstitution(app) {
  const applicant = new Client(app);
  const applied = ok(await applicant.post("/institutions/apply", { name: `Fictional school ${Math.random().toString(36).slice(2, 7)}`,
    kind: "school", region: "Ontario", role: "Principal" }), 201);
  const approved = await owner.approveInstitution(app.db, applied.reference, app.now());
  const admin = new Client(app);
  ok(await admin.post("/invites/redeem", { code: approved.invite, label: "Fictional administrator" }), 201);
  return { admin, reference: applied.reference };
}

const row = (app, sql, ...args) => app.db.prepare(sql).bind(...args).first();

// ================================================================================================= tests
section("The shared, versioned pricing configuration");

await test("the server's prices are built from content/pricing.json, with its version and fingerprint", async () => {
  const raw = readFileSync(join(ROOT, "content", "pricing.json"));
  const content = JSON.parse(raw);
  assert.equal(PRICING.sha256, createHash("sha256").update(raw).digest("hex"), "rebuild after changing content/pricing.json");
  assert.equal(PRICING.version, content.version);
  assert.deepEqual(PRICING.individual.map((x) => [x.id, x.amount]), [["standard", 3500], ["subsidized", 500], ["sponsored", 0]]);
  assert.deepEqual(PRICING.institutional.tiers.map((t) => [t.students, t.per_student, t.students * t.per_student]),
    [[25, 1500, 37500], [100, 1000, 100000], [500, 750, 375000], [1000, 500, 500000], [5000, 400, 2000000]]);
  assert.equal(PRICING.sponsorship.per_learner, 500);
  assert.equal(PRICING.currency, "cad");
  assert.deepEqual([PRICING.institutional.currency, PRICING.sponsorship.currency], ["usd", "usd"]);
  assert.ok(!("summit_tickets" in PRICING), "the Global Summit was retired (docs/28): nothing about it is sold");
});

await test("GET /pricing shows the same prices, in test mode, with both providers' stand-ins ready", async () => {
  const app = makeApp();
  const p = ok(await new Client(app).get("/pricing")).pricing;
  assert.equal(p.commerce, "test");
  assert.equal(p.payments_open, true);
  assert.deepEqual(p.providers, { stripe: true, paypal: true });
  assert.deepEqual(p.individual.map((x) => x.amount_text), ["35 Canadian dollars", "5 Canadian dollars", "Free to the learner"]);
  // Changed Dec 15, 2026 (docs/27): the 5,000-place rate is still being confirmed, so no total is published for it (it was
  // 15,000 US dollars); the four confirmed sizes are unchanged, and they apply to schools only.
  assert.deepEqual(p.institutional.tiers.map((t) => t.total_text), ["375 US dollars", "1,000 US dollars", "3,750 US dollars",
    "5,000 US dollars", null]);
  assert.deepEqual([p.institutional.tiers[4].pending, p.institutional.applies_to], [true, "school"]);
  assert.equal(p.institutional.tiers[2].per_student_text, "7.50 US dollars");
  assert.equal(p.sponsorship.per_learner_text, "5 US dollars");
  const status = ok(await new Client(app).get("/status"));
  assert.equal(status.commerce, "test");
});

await test("a browser never sets an amount: the server charges the configured price", async () => {
  const app = makeApp();
  const c = await learner(app);
  const r = ok(await checkout(c, ADULT, { amount: 1, unit_amount: 1, currency: "jpy", price: 0 }), 201);
  const s = app.providers.stripe.sessions.get(lastPart(r.url));
  assert.equal(s.amount_total, 3500);
  assert.equal(s.currency, "cad");
  assert.equal(r.order.amount_text, "35 Canadian dollars");
  assert.equal(r.order.pricing_version, PRICING.version);
});

section("Individual enrolment with Stripe Checkout");

await test("without a place, enrolment answers 402 with the prices; the free pilot's route is closed", async () => {
  const app = makeApp();
  const c = await learner(app);
  const r = fails(await c.post("/enrollments", { programme: ADULT }), 402, "enrolment-required");
  assert.equal(r.pricing.individual[0].amount, 3500);
});

await test("checkout needs a signed-in key, the payer's confirmation, a guide for children's programmes and a real choice", async () => {
  const app = makeApp();
  fails(await checkout(new Client(app)), 401, "signed-out");
  const c = await learner(app);
  fails(await c.post("/payments/checkout", { programme: ADULT, provider: "stripe", age_band: "18-plus" }), 400, "confirm");
  fails(await checkout(c, MINOR), 403, "guide-required");
  fails(await checkout(c, "no-such-programme"), 400, "unknown-programme");
  fails(await checkout(c, ADULT, { provider: "cash" }), 400, "provider");
  const guide = await learner(app, { guide: true });
  ok(await checkout(guide, MINOR), 201);
});

await test("a paid checkout enrols automatically after a verified event, with a receipt to the payer", async () => {
  const app = makeApp();
  const c = await learner(app);
  const r = ok(await checkout(c), 201);
  assert.match(r.url, /\/_test-provider\/stripe\/pay\/cs_test_/);
  const req = app.providers.stripe.requests.find((x) => x.path === "/v1/checkout/sessions");
  assert.equal(req.version, "2026-11-18.endive", "the API version is pinned");
  assert.match(req.idempotencyKey, /^checkout-ord_/);
  assert.equal(req.params.payment_method_types, undefined, "not sent: Stripe's current API refuses it");
  assert.ok(req.params.success_url.startsWith(`${O}/academy/enrol/complete/?order=ORD-`));
  assert.ok(!JSON.stringify(req.params).includes("@"), "no email address or name is sent to Stripe");
  assert.equal(ok(await c.get("/me")).enrollments.length, 0, "nothing before payment");
  app.providers.payStripe(lastPart(r.url), { email: "riley.payer@example.com", name: "Riley Fictional" });
  const delivered = await app.providers.flush();
  assert.deepEqual(delivered.map((d) => [d.type, d.status]), [["checkout.session.completed", 200]]);
  const me = ok(await c.get("/me"));
  assert.equal(me.enrollments.length, 1);
  assert.deepEqual(me.enrollments[0].access, { pathway: "standard", active: true, ended_reason: null });
  assert.equal(me.orders[0].status, "paid");
  assert.equal(me.orders[0].receipt.sent, "outbox");
  const receipt = app.sent.find((m) => m.id === `receipt-${r.order.reference}`);
  const msg = decodeMessage(receipt.message);
  assert.match(msg.raw, /To: <riley\.payer@example\.com>/);
  assert.match(msg.text, /Amount paid: 35 Canadian dollars/);
  assert.match(msg.text, /TEST MODE/);
  assert.match(msg.text, /not an official donation receipt for income tax purposes/);
  assert.match(msg.text, new RegExp(`Pricing version: ${PRICING.version.replace(/\./g, "\\.")}`));
  // The receipt's header shows the North Star symbol, carried inside the message (Dec 12, 2026).
  assert.match(msg.raw, /Content-ID: <north-star@academy\.autonuity\.ai>/);
  assert.match(msg.html, /src="cid:north-star@academy\.autonuity\.ai"/);
  assert.match(msg.html, /RECEIPT/);
  ok(await c.post(`/enrollments/${me.enrollments[0].id}/progress`, { item: prog().requirements.lessons[0] }));
});

await test("the return page can confirm a payment before its event arrives; the event then changes nothing", async () => {
  const app = makeApp();
  const c = await learner(app);
  const r = ok(await checkout(c), 201);
  app.providers.payStripe(lastPart(r.url));
  const synced = ok(await c.post(`/payments/orders/${r.order.reference}/sync`));
  assert.equal(synced.order.status, "paid");
  assert.ok(synced.order.enrollment_id);
  const delivered = await app.providers.flush();
  assert.equal(delivered[0].status, 200);
  assert.equal(ok(await c.get("/me")).enrollments.length, 1, "one place, not two");
  assert.equal(app.sent.filter((m) => m.id.startsWith("receipt-")).length, 1, "one receipt");
  fails(await new Client(app).get(`/payments/orders/${r.order.reference}`), 401, "signed-out");
  fails(await (await learner(app)).get(`/payments/orders/${r.order.reference}`), 404, "not-found");
});

await test("asking again for the same place resumes the same checkout: never a second one", async () => {
  const app = makeApp();
  const c = await learner(app);
  const r1 = ok(await checkout(c), 201);
  const r2 = ok(await checkout(c), 200);
  assert.equal(r2.url, r1.url);
  assert.equal(r2.resumed, true);
  assert.equal(app.providers.stripe.sessions.size, 1);
});

await test("a key already enrolled pays for another learner only when it says so", async () => {
  const app = makeApp();
  const c = await paidLearner(app);
  fails(await checkout(c), 409, "already-enrolled");
  const r = ok(await checkout(c, ADULT, { another: true }), 201);
  app.providers.payStripe(lastPart(r.url));
  await app.providers.flush();
  const me = ok(await c.get("/me"));
  assert.deepEqual(me.enrollments.map((e) => e.label).sort(), [`${prog().short} learner 1`, `${prog().short} learner 2`]);
});

await test("one key holds places for at most the pricing limit of learners in a programme", async () => {
  const app = makeApp();
  const c = await paidLearner(app);
  const e = await row(app, "SELECT id FROM academy_enrollments WHERE owner_type = 'account'");
  const most = JSON.parse(readFileSync(new URL("../../worker/academy/pricing.json", import.meta.url), "utf8")).limits.max_learners_per_key;
  for (let i = 2; i <= most; i += 1) {
    await app.db.prepare(`INSERT INTO academy_enrollments (id, owner_type, owner_id, institution_id, group_id, programme, version, mode,
      requirements, label, created_at, updated_at) SELECT ?, owner_type, owner_id, institution_id, group_id, programme, version, mode,
      requirements, ?, created_at, updated_at FROM academy_enrollments WHERE id = ?`).bind(`enr_limit_${i}`, `learner ${i}`, e.id).run();
  }
  fails(await checkout(c, ADULT, { another: true }), 409, "too-many-learners");
  assert.equal(app.providers.stripe.sessions.size, 1, "no payment page was opened for a place the key can't hold");
});

await test("two payments for one place: the first enrols, the second gives no place and is flagged for a refund", async () => {
  const app = makeApp();
  const c = await learner(app);
  const r1 = ok(await checkout(c), 201);
  const r2 = ok(await checkout(c, ADULT, { provider: "paypal" }), 201);
  // Both payment pages were open, and the payer completed both.
  app.providers.payStripe(lastPart(r1.url));
  app.providers.approvePayPal(lastPart(r2.url));
  await app.providers.flush();
  const second = ok(await c.post(`/payments/orders/${r2.order.reference}/sync`)).order;
  await app.providers.flush();
  assert.equal(second.status, "review");
  assert.equal(ok(await c.get("/me")).enrollments.length, 1);
  const flagged = await fees.ordersList(app.env, { attention: true });
  assert.deepEqual(flagged.map((o) => [o.reference, o.attention]), [[r2.order.reference, "duplicate-payment"]]);
  const refund = await fees.refundOrder(app.env, app.now(), r2.order.reference, { reason: "duplicate" });
  assert.equal(refund.outcome, "refunded");
  await app.providers.flush();
  const after = await fees.orderDetail(app.env, r2.order.reference);
  assert.equal(after.status, "refunded");
  assert.equal(after.refunded_amount, 3500);
  assert.equal(after.attention, null);
  assert.equal(ok(await c.get("/me")).enrollments[0].access.active, true, "the first payment's place is untouched");
});

await test("Stripe events count only when correctly signed, recent and in test mode; a replay changes nothing", async () => {
  const app = makeApp();
  const c = await learner(app);
  const r = ok(await checkout(c), 201);
  app.providers.payStripe(lastPart(r.url));
  const { event } = app.providers.queue.shift();
  const raw = JSON.stringify(event);
  const send = (opts) => app.providers.sendStripe(event, { raw, ...opts });
  assert.equal((await send({ signature: app.providers.stripeSignature(raw, { secret: "whsec_notthesecretatall" }) })).status, 400);
  assert.equal((await send({ signature: app.providers.stripeSignature(raw, { t: app.providers.seconds() - 301 }) })).status, 400);
  assert.equal((await app.providers.sendStripe(event, { raw: raw.replace('"amount_total":3500', '"amount_total":1'),
    signature: app.providers.stripeSignature(raw) })).status, 400, "a body changed after signing");
  const unsigned = await app.handle(new Request(`${O}/api/academy/payments/stripe/webhook`, { method: "POST",
    headers: { "Content-Type": "application/json" }, body: raw }));
  assert.equal(unsigned.status, 400);
  assert.equal((await app.providers.sendStripe({ ...event, livemode: true })).status, 400, "a live event never counts in test mode");
  assert.equal(ok(await c.get("/me")).enrollments.length, 0, "none of those changed anything");
  assert.equal((await app.providers.sendStripe(event)).status, 200);
  const replay = await app.providers.sendStripe(event);
  assert.equal(replay.status, 200);
  assert.equal(replay.body.duplicate, true);
  assert.equal(ok(await c.get("/me")).enrollments.length, 1);
});

await test("a correctly signed payment that doesn't match its order waits for a person, without access", async () => {
  const app = makeApp();
  const c = await learner(app);
  const r = ok(await checkout(c), 201);
  app.providers.tamperSession(lastPart(r.url), { amount_total: 100 });
  app.providers.payStripe(lastPart(r.url));
  await app.providers.flush();
  const me = ok(await c.get("/me"));
  assert.equal(me.enrollments.length, 0);
  assert.equal(me.orders[0].status, "review");
  const flagged = await fees.ordersList(app.env, { attention: true });
  assert.equal(flagged[0].attention, "payment-mismatch");
});

await test("a payment that settles later: pending without access, then enrolled; or failed", async () => {
  const app = makeApp();
  const c = await learner(app);
  const r = ok(await checkout(c), 201);
  app.providers.payStripe(lastPart(r.url), { outcome: "delayed" });
  await app.providers.flush();
  let me = ok(await c.get("/me"));
  assert.equal(me.orders[0].status, "pending");
  assert.equal(me.enrollments.length, 0);
  app.providers.settleStripe(lastPart(r.url), true);
  await app.providers.flush();
  me = ok(await c.get("/me"));
  assert.equal(me.orders[0].status, "paid");
  assert.equal(me.enrollments.length, 1);
  const d = await learner(app);
  const r2 = ok(await checkout(d), 201);
  app.providers.payStripe(lastPart(r2.url), { outcome: "delayed" });
  app.providers.settleStripe(lastPart(r2.url), false);
  await app.providers.flush();
  me = ok(await d.get("/me"));
  assert.equal(me.orders[0].status, "failed");
  assert.equal(me.enrollments.length, 0);
});

await test("an expired checkout closes, and the next one is a new checkout", async () => {
  const app = makeApp();
  const c = await learner(app);
  const r1 = ok(await checkout(c), 201);
  app.providers.expireStripe(lastPart(r1.url));
  await app.providers.flush();
  assert.equal(ok(await c.get("/me")).orders[0].status, "expired");
  const r2 = ok(await checkout(c), 201);
  assert.notEqual(r2.url, r1.url);
});

await test("a live key is never used in test mode", async () => {
  const app = makeApp();
  app.env.STRIPE_SECRET_KEY = ["sk", "live", "x".repeat(24)].join("_");
  const c = await learner(app);
  const log = console.log;
  console.log = () => {};
  try {
    fails(await checkout(c), 503, "provider-unavailable");
  } finally {
    console.log = log;
  }
  assert.equal(app.providers.stripe.requests.length, 0, "no request was made with it");
});

await test("on a public site, test payments and their events are refused", async () => {
  const app = makeApp();
  const c = await learner(app);
  const r = ok(await checkout(c), 201);
  app.providers.payStripe(lastPart(r.url));
  Object.assign(app.env, { ACADEMY_LOCAL: undefined, SITE_PHASE: "public" });
  fails(await checkout(await learner(app), "senior"), 503, "payments-unavailable");
  const status = ok(await c.get("/status"));
  assert.equal(status.payments_open, false);
  assert.equal((await app.providers.flush())[0].status, 503);
});

section("PayPal, the alternative");

await test("PayPal: the payer approves, the server captures once and enrols; PayPal's fee is recorded", async () => {
  const app = makeApp();
  const c = await learner(app);
  const r = ok(await checkout(c, ADULT, { provider: "paypal" }), 201);
  assert.match(r.url, /\/_test-provider\/paypal\/approve\//);
  const create = app.providers.paypal.requests.find((x) => x.path === "/v2/checkout/orders");
  assert.match(create.requestId, /^order-ord_/);
  const unit = JSON.parse(create.body).purchase_units[0];
  assert.deepEqual(unit.amount, { currency_code: "CAD", value: "35.00" });
  assert.match(unit.custom_id, /^ord_/);
  assert.equal(ok(await c.post(`/payments/orders/${r.order.reference}/sync`)).order.status, "open", "nothing happens before approval");
  assert.equal(app.providers.paypal.requests.filter((x) => x.path.endsWith("/capture")).length, 0);
  app.providers.approvePayPal(lastPart(r.url), { email: "sam.payer@example.org" });
  const synced = ok(await c.post(`/payments/orders/${r.order.reference}/sync`)).order;
  assert.equal(synced.status, "paid");
  ok(await c.post(`/payments/orders/${r.order.reference}/sync`));
  const captures = app.providers.paypal.requests.filter((x) => x.path.endsWith("/capture"));
  assert.equal(captures.length, 1, "captured once");
  assert.match(captures[0].requestId, /^capture-ord_/);
  assert.equal(captures[0].prefer, "return=representation");
  const delivered = await app.providers.flush();
  assert.ok(delivered.every((d) => d.status === 200), JSON.stringify(delivered));
  const detail = await fees.orderDetail(app.env, r.order.reference);
  assert.equal(detail.fee_amount, Math.round(3500 * 0.035) + 49);
  assert.equal(detail.net_amount, 3500 - detail.fee_amount);
  assert.match(decodeMessage(app.sent.find((m) => m.id.startsWith("receipt-")).message).raw, /To: <sam\.payer@example\.org>/);
  assert.equal(ok(await c.get("/me")).enrollments[0].access.pathway, "standard");
});

await test("PayPal events count only when PayPal verifies them, with the body exactly as received", async () => {
  const app = makeApp();
  const c = await learner(app);
  const r = ok(await checkout(c, ADULT, { provider: "paypal" }), 201);
  app.providers.approvePayPal(lastPart(r.url));
  ok(await c.post(`/payments/orders/${r.order.reference}/sync`));
  const queued = app.providers.queue.splice(0);
  const capture = queued.find((q) => q.event.event_type === "PAYMENT.CAPTURE.COMPLETED").event;
  assert.equal((await app.providers.sendPayPal(capture, { tamper: (raw) => raw.replace('"35.00"', '"1.00"') })).status, 400);
  const forged = await app.handle(new Request(`${O}/api/academy/payments/paypal/webhook`, { method: "POST",
    headers: { "Content-Type": "application/json", "PAYPAL-AUTH-ALGO": "SHA256withRSA", "PAYPAL-CERT-URL": "https://api-m.sandbox.paypal.com/x",
      "PAYPAL-TRANSMISSION-ID": "not-one-paypal-sent", "PAYPAL-TRANSMISSION-SIG": "AAAA", "PAYPAL-TRANSMISSION-TIME": app.now().toISOString() },
    body: JSON.stringify(capture) }));
  assert.equal(forged.status, 400);
  const noHeaders = await app.handle(new Request(`${O}/api/academy/payments/paypal/webhook`, { method: "POST",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(capture) }));
  assert.equal(noHeaders.status, 400);
  // The stand-in sends the event pretty-printed: it verifies only if the Academy passed those exact bytes back.
  const genuine = await app.providers.sendPayPal(capture);
  assert.equal(genuine.status, 200);
  assert.equal((await app.providers.sendPayPal(capture)).body.received, true);
});

await test("a PayPal refund counts once, whether the owner's request or PayPal's event reports it first", async () => {
  const app = makeApp();
  const c = await paidLearner(app, { provider: "paypal" });
  const out = await fees.refundOrder(app.env, app.now(), c.reference);
  assert.equal(out.outcome, "refunded");
  const refundReq = app.providers.paypal.requests.find((x) => x.path.endsWith("/refund"));
  assert.match(refundReq.requestId, /^refund-ord_/);
  await app.providers.flush();
  const o = await fees.orderDetail(app.env, c.reference);
  assert.equal(o.refunded_amount, 3500);
  assert.equal(o.status, "refunded");
  fails(await c.post(`/enrollments/${c.enrollment}/progress`, { item: prog().requirements.lessons[0] }), 402, "enrolment-ended");
});

section("Refunds and disputes");

await test("a full refund ends the enrolment; its records stay readable", async () => {
  const app = makeApp();
  const c = await paidLearner(app);
  ok(await c.post(`/enrollments/${c.enrollment}/progress`, { item: prog().requirements.lessons[0] }));
  const out = await fees.refundOrder(app.env, app.now(), c.reference);
  assert.equal(out.outcome, "refunded");
  const req = app.providers.stripe.requests.find((x) => x.path === "/v1/refunds");
  assert.match(req.idempotencyKey, /^refund-ord_/);
  assert.equal(req.params.reason, "requested_by_customer");
  const delivered = await app.providers.flush();
  assert.deepEqual(delivered.map((d) => [d.type, d.status]), [["charge.refunded", 200]]);
  assert.equal((await fees.orderDetail(app.env, c.reference)).refunded_amount, 3500, "counted once");
  fails(await c.post(`/enrollments/${c.enrollment}/progress`, { item: prog().requirements.lessons[1] }), 402, "enrolment-ended");
  const e = ok(await c.get(`/enrollments/${c.enrollment}`)).enrollment;
  assert.deepEqual(e.access, { pathway: "standard", active: false, ended_reason: "refunded" });
  assert.equal(Object.keys(e.progress).length, 1, "the learner's record is kept");
  await rejects(fees.refundOrder(app.env, app.now(), c.reference), /nothing to refund/);
});

await test("a partial refund keeps the enrolment", async () => {
  const app = makeApp();
  const c = await paidLearner(app);
  const out = await fees.refundOrder(app.env, app.now(), c.reference, { amount: "10.00" });
  assert.equal(out.outcome, "partially_refunded");
  await app.providers.flush();
  const o = await fees.orderDetail(app.env, c.reference);
  assert.equal(o.refunded_amount, 1000);
  ok(await c.post(`/enrollments/${c.enrollment}/progress`, { item: prog().requirements.lessons[0] }));
  await rejects(fees.refundOrder(app.env, app.now(), c.reference, { amount: "25.01" }), /Refund between/);
});

await test("a dispute: access continues while it is open, ends if it is lost, and a won dispute is paid again", async () => {
  const app = makeApp();
  const a = await paidLearner(app);
  const pa = (await fees.orderDetail(app.env, a.reference)).provider_payment;
  app.providers.disputeStripe(pa);
  await app.providers.flush();
  assert.equal((await fees.orderDetail(app.env, a.reference)).status, "disputed");
  ok(await a.post(`/enrollments/${a.enrollment}/progress`, { item: prog().requirements.lessons[0] }));
  app.providers.disputeStripe(pa, "lost");
  await app.providers.flush();
  assert.equal((await fees.orderDetail(app.env, a.reference)).status, "charged_back");
  fails(await a.post(`/enrollments/${a.enrollment}/progress`, { item: prog().requirements.lessons[1] }), 402, "enrolment-ended");
  const b = await paidLearner(app, { email: "kai.payer@example.com" });
  const pb = (await fees.orderDetail(app.env, b.reference)).provider_payment;
  app.providers.disputeStripe(pb);
  app.providers.disputeStripe(pb, "won");
  await app.providers.flush();
  assert.equal((await fees.orderDetail(app.env, b.reference)).status, "paid");
});

section("Subsidized and sponsored places");

await test("subsidized: a reason category, the owner's approval, then a 5 US dollar payment (homeschool families included)", async () => {
  const app = makeApp();
  const c = await learner(app);
  fails(await c.post("/applications", { programme: ADULT, age_band: "18-plus", kind: "subsidized", reason: "Our story, in our words", adult_confirmed: true }), 400, "invalid");
  const a = ok(await c.post("/applications", { programme: ADULT, age_band: "18-plus", kind: "subsidized", reason: "homeschool", adult_confirmed: true }), 201).application;
  assert.equal(a.status, "pending");
  assert.equal(a.amount_text, "5 Canadian dollars");
  fails(await c.post("/applications", { programme: ADULT, age_band: "18-plus", kind: "sponsored", reason: "homeschool", adult_confirmed: true }), 409, "application-open");
  // Each refusal names where the application stands (review of Dec 14, 2026), not only that approval is needed.
  fails(await checkout(c, ADULT, { pathway: "subsidized" }), 403, "application-pending");
  const approved = await fees.approveApplication(app.env, app.now(), a.reference);
  assert.equal(approved.status, "approved");
  const r = ok(await checkout(c, ADULT, { pathway: "subsidized" }), 201);
  assert.equal(app.providers.stripe.sessions.get(lastPart(r.url)).amount_total, 500);
  app.providers.payStripe(lastPart(r.url));
  await app.providers.flush();
  const me = ok(await c.get("/me"));
  assert.equal(me.enrollments[0].access.pathway, "subsidized");
  assert.equal(me.applications[0].status, "used");
});

await test("an approved subsidy lapses after its time, and the learner can apply again", async () => {
  const app = makeApp();
  const c = await learner(app);
  const a = ok(await c.post("/applications", { programme: ADULT, age_band: "18-plus", kind: "subsidized", reason: "student", adult_confirmed: true }), 201).application;
  await fees.approveApplication(app.env, app.now(), a.reference);
  app.advanceDays(PRICING.limits.application_days + 1);
  await signIn(c);
  fails(await checkout(c, ADULT, { pathway: "subsidized" }), 403, "application-expired");
  assert.equal(ok(await c.get("/applications")).applications[0].status, "expired");
  ok(await c.post("/applications", { programme: ADULT, age_band: "18-plus", kind: "subsidized", reason: "student", adult_confirmed: true }), 201);
});

await test("sponsored: the owner's approval gives the place at once, from sponsored or granted places", async () => {
  const app = makeApp();
  const c = await learner(app);
  const a = ok(await c.post("/applications", { programme: ADULT, age_band: "18-plus", kind: "sponsored", reason: "community", adult_confirmed: true }), 201).application;
  await rejects(fees.approveApplication(app.env, app.now(), a.reference), /No sponsored place is free/);
  const pool = await fees.grantPlaces(app.env, app.now(), { places: 1, note: "Fictional test grant" });
  const out = await fees.approveApplication(app.env, app.now(), a.reference);
  assert.equal(out.status, "used");
  assert.equal(out.pool, pool.reference);
  const me = ok(await c.get("/me"));
  assert.equal(me.enrollments[0].access.pathway, "sponsored");
  assert.equal(me.orders.length, 0, "no payment was involved");
  const d = await learner(app);
  const b = ok(await d.post("/applications", { programme: ADULT, age_band: "18-plus", kind: "sponsored", reason: "other", adult_confirmed: true }), 201).application;
  await rejects(fees.approveApplication(app.env, app.now(), b.reference), /No sponsored place is free/, "the pool had one place");
});

await test("sponsored place codes: one use each, for their programme, within their dates and their pool's size", async () => {
  const app = makeApp();
  const pool = await fees.grantPlaces(app.env, app.now(), { places: 2 });
  await rejects(fees.makePlaceCodes(app.env, app.now(), pool.reference, 3), /has 2 free places/);
  const { codes } = await fees.makePlaceCodes(app.env, app.now(), pool.reference, 2, { programme: ADULT, days: 30 });
  assert.match(codes[0], /^NSP-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  const one = await learner(app);
  const e = ok(await one.post("/places/redeem", { age_band: "18-plus", code: codes[0].toLowerCase() }), 201).enrollment;
  assert.equal(e.access.pathway, "sponsored");
  const two = await learner(app);
  fails(await two.post("/places/redeem", { age_band: "18-plus", code: codes[0] }), 400, "bad-code");
  fails(await two.post("/places/redeem", { age_band: "18-plus", code: codes[1], programme: MINOR }), 400, "other-programme");
  await rejects(fees.makePlaceCodes(app.env, app.now(), pool.reference, 1), /has 0 free places/, "an outstanding code holds its place");
  app.advanceDays(31);
  await signIn(two);
  fails(await two.post("/places/redeem", { age_band: "18-plus", code: codes[1] }), 400, "bad-code");
  const listed = (await fees.poolsList(app.env, app.now())).find((p) => p.reference === pool.reference);
  assert.equal(listed.used, 1);
  assert.equal(listed.free, 1, "the expired code's place is free again");
});

await test("every pathway gives the same programme: the same lessons, assessments and certificate rules", async () => {
  const app = makeApp();
  const paid = await paidLearner(app);
  const sub = await learner(app);
  const a = ok(await sub.post("/applications", { programme: ADULT, age_band: "18-plus", kind: "subsidized", reason: "household-income", adult_confirmed: true }), 201).application;
  await fees.approveApplication(app.env, app.now(), a.reference);
  const r = ok(await checkout(sub, ADULT, { pathway: "subsidized" }), 201);
  app.providers.payStripe(lastPart(r.url));
  await app.providers.flush();
  const pool = await fees.grantPlaces(app.env, app.now(), { places: 1 });
  const { codes } = await fees.makePlaceCodes(app.env, app.now(), pool.reference, 1, { programme: ADULT });
  const spon = await learner(app);
  ok(await spon.post("/places/redeem", { age_band: "18-plus", code: codes[0] }), 201);
  const rows = (await app.db.prepare("SELECT e.programme, e.version, e.requirements, x.pathway FROM academy_enrollments e JOIN academy_enrollment_access x ON x.enrollment_id = e.id").all()).results;
  assert.deepEqual(rows.map((x) => x.pathway).sort(), ["sponsored", "standard", "subsidized"]);
  assert.equal(new Set(rows.map((x) => `${x.programme}|${x.version}|${x.requirements}`)).size, 1);
  assert.ok(paid.enrollment);
});

section("Institutions, sponsors and the owner's tools");

await test("institutional requests: a school at a published size is told its rate, once checked; any other request is a quotation", async () => {
  const app = makeApp();
  const anyone = new Client(app);
  const base = SCHOOL;
  // Changed Dec 15, 2026 (docs/27): the 5,000-place rate is still being confirmed, so it is quoted, never totalled (it
  // was 15,000 US dollars here); the four other sizes tell a school the rate a person confirms once the school is checked.
  const totals = [];
  for (const students of [25, 100, 500, 1000]) {
    const r = ok(await anyone.post("/institutions/enrolment", { ...base, students }), 201);
    assert.equal(r.pathway, "volume");
    assert.equal(r.rate, "school-rate-once-checked");
    totals.push([students, r.per_student_text, r.total_text]);
  }
  assert.deepEqual(totals, [[25, "15 US dollars", "375 US dollars"], [100, "10 US dollars", "1,000 US dollars"],
    [500, "7.50 US dollars", "3,750 US dollars"], [1000, "5 US dollars", "5,000 US dollars"]]);
  const big = ok(await anyone.post("/institutions/enrolment", { ...base, students: 5000 }), 201);
  assert.deepEqual([big.pathway, big.rate, big.per_student_text, big.total_text], ["quote", "rate-being-confirmed", null, null]);
  const quote = ok(await anyone.post("/institutions/enrolment", { ...base, students: 300 }), 201);
  assert.equal(quote.pathway, "quote");
  assert.equal(quote.total_text, null);
  // A request never prices itself: every amount stays 0 until a person quotes it in writing.
  const listed = await fees.ordersList(app.env, { kind: "institution" });
  assert.ok(listed.every((o) => o.amount === 0 && o.status === "requested"), JSON.stringify(listed.map((o) => [o.amount, o.status])));
  const bad = fails(await anyone.post("/institutions/enrolment", { ...base, institution_type: "", students: 0, consent: false }), 400, "invalid");
  assert.ok(bad.errors.students && bad.errors.consent && bad.errors.institution_type);
  const words = await row(app, "SELECT wording FROM academy_consent_wordings WHERE wording LIKE 'I agree that AUTONUITY may use these contact details to answer this request%'");
  assert.ok(words, "the exact words agreed to are kept");
});

await test("an institution's places: a Stripe invoice, paid, then its seats draw on them, and an unused seat gives its place back", async () => {
  const app = makeApp();
  const inst = await verifiedInstitution(app);
  const g = ok(await inst.admin.post("/institution/groups", { programme: ADULT, name: "Fictional staff cohort", facilitators: [] }), 201).group;
  fails(await inst.admin.post(`/institution/groups/${g.id}/seats`, { count: 2 }), 402, "places-needed");
  const req = ok(await inst.admin.post("/institutions/enrolment", { contact_name: "Jordan Example", contact_email: "jordan@example.org",
    contact_role: "Principal", students: 25, programme: ADULT, institution_type: "school", consent: true }), 201);
  // Changed Dec 15, 2026 (docs/27): a person checks the school and quotes its rate in writing before any invoice.
  await fees.checkEligibility(app.env, app.now(), req.reference, {});
  await fees.setQuote(app.env, app.now(), req.reference, null, { schoolRate: true });
  const inv = await fees.createInvoice(app.env, app.now(), req.reference);
  assert.match(inv.url, /\/_test-provider\/stripe\/invoice\/in_/);
  const calls = app.providers.stripe.requests.map((x) => x.path);
  assert.deepEqual(calls.slice(-4), ["/v1/customers", "/v1/invoices", "/v1/invoiceitems", `/v1/invoices/${inv.invoice}/finalize`]);
  const created = app.providers.stripe.requests.find((x) => x.path === "/v1/invoices").params;
  assert.equal(created.collection_method, "send_invoice");
  assert.equal(created.days_until_due, "30");
  assert.equal(app.providers.stripe.requests.find((x) => x.path === "/v1/invoiceitems").params.amount, "37500");
  fails(await inst.admin.post(`/institution/groups/${g.id}/seats`, { count: 2 }), 402, "places-needed");
  app.providers.payInvoice(inv.invoice);
  await app.providers.flush();
  let info = ok(await inst.admin.get("/institution"));
  assert.deepEqual([info.places.total, info.places.available], [25, 25]);
  // Its fee comes from the PaymentIntent that paid the invoice, which Stripe lists among the invoice's payments.
  const rec = await fees.reconcileFees(app.env, app.now());
  assert.deepEqual([rec.checked, rec.updated, rec.problems], [1, 1, []]);
  const listed = app.providers.stripe.requests.find((x) => x.path === "/v1/invoice_payments");
  assert.deepEqual([listed.method, listed.params.invoice, listed.params.status], ["GET", inv.invoice, "paid"]);
  assert.equal((await row(app, "SELECT fee_amount FROM academy_orders WHERE reference = ?", req.reference)).fee_amount,
    Math.round(37500 * 0.03) + 30);
  ok(await inst.admin.post(`/institution/groups/${g.id}/seats`, { count: 20 }), 201);
  const tooMany = fails(await inst.admin.post(`/institution/groups/${g.id}/seats`, { count: 6 }), 402, "places-needed");
  assert.match(tooMany.message, /5 learner places left/);
  const five = ok(await inst.admin.post(`/institution/groups/${g.id}/seats`, { count: 5 }), 201).seats;
  ok(await inst.admin.del(`/institution/seats/${five[4].seat_id}`));
  info = ok(await inst.admin.get("/institution"));
  assert.equal(info.places.available, 1, "an unused seat gives its place back");
  ok(await inst.admin.post(`/institution/groups/${g.id}/seats`, { count: 1 }), 201);
});

await test("a quotation: the owner prices it first, then invoices", async () => {
  const app = makeApp();
  const req = ok(await new Client(app).post("/institutions/enrolment", { organisation: "Fictional Harbour College",
    contact_name: "Robin Example", contact_email: "robin@example.org", contact_role: "Dean", students: 300,
    institution_type: "postsecondary", consent: true }), 201);
  // Changed Dec 15, 2026 (docs/27): the eligibility check comes before any price (it was "Set the quotation's price first").
  await rejects(fees.createInvoice(app.env, app.now(), req.reference), /eligibility/);
  await rejects(fees.setQuote(app.env, app.now(), req.reference, "8.00"), /eligibility first/);
  await fees.checkEligibility(app.env, app.now(), req.reference, {});
  await rejects(fees.createInvoice(app.env, app.now(), req.reference), /Quote the price first/);
  const q = await fees.setQuote(app.env, app.now(), req.reference, "8.00");
  assert.equal(q.total, "2,400 US dollars");
  const inv = await fees.createInvoice(app.env, app.now(), req.reference);
  assert.equal(inv.amount, "2,400 US dollars");
  await rejects(fees.setQuote(app.env, app.now(), req.reference, "7.00"), /can no longer be quoted/);
});

await test("sponsorship by Wise or bank transfer: recorded once, for the exact amount, never with an account number", async () => {
  const app = makeApp();
  const anyone = new Client(app);
  const offer = { sponsor_type: "foundation", organisation: "Fictional Example Foundation", contact_name: "Casey Example",
    contact_email: "casey@example.org", learners: 1000, focus: "schools", region: "Ontario", payment_preference: "wise", consent: true };
  const s = ok(await anyone.post("/sponsorships", offer), 201);
  assert.equal(s.total_text, "5,000 US dollars", "1,000 learners at the 5 US dollar planning benchmark");
  const ref = (await fees.ordersList(app.env, { kind: "sponsorship" }))[0].reference;
  await rejects(fees.recordTransfer(app.env, app.now(), ref, { via: "wise", amount: "4999.00", transferReference: "WISE-TEST-0001" }), /amounts match/);
  await rejects(fees.recordTransfer(app.env, app.now(), ref, { via: "bank", amount: "5000.00", transferReference: "123456789" }), /account number/);
  const out = await fees.recordTransfer(app.env, app.now(), ref, { via: "wise", amount: "5000.00", transferReference: "WISE-TEST-0001" });
  assert.equal(out.outcome, "paid");
  ok(await anyone.post("/sponsorships", { ...offer, learners: 10 }), 201);
  const ref2 = (await fees.ordersList(app.env, { kind: "sponsorship", status: "requested" }))[0].reference;
  await rejects(fees.recordTransfer(app.env, app.now(), ref2, { via: "wise", amount: "50.00", transferReference: "wise-test-0001" }), /already been recorded/);
  assert.equal((await fees.sponsorshipsList(app.env)).find((x) => x.learners === 1000).status, "funded");
  const pool = (await fees.poolsList(app.env, app.now())).find((p) => p.source === "sponsorship");
  assert.equal(pool.places, 1000);
  const inst = await verifiedInstitution(app);
  const moved = await fees.allocatePlaces(app.env, app.now(), pool.reference, inst.reference, 300);
  assert.equal(moved.places_now.available, 300);
  assert.equal((await fees.poolsList(app.env, app.now())).find((p) => p.reference === pool.reference).free, 700);
  const receipt = app.sent.find((m) => m.id.startsWith("receipt-"));
  assert.match(decodeMessage(receipt.message).raw, /To: <casey@example\.org>/);
});

await test("a group join code needs a place too, and tells the learner to ask their facilitator", async () => {
  const app = makeApp();
  const inst = await verifiedInstitution(app);
  const g = ok(await inst.admin.post("/institution/groups", { programme: ADULT, name: "Fictional evening class", facilitators: [] }), 201).group;
  const code = ok(await inst.admin.post(`/institution/groups/${g.id}/join`, {}), 201).code;
  fails(await new Client(app).post("/session", { code }), 402, "places-needed");
  await fees.grantPlaces(app.env, app.now(), { places: 1, institution: inst.reference });
  ok(await new Client(app).post("/session", { code }), 201);
  const r = fails(await new Client(app).post("/session", { code }), 402, "places-needed");
  assert.match(r.message, /Ask your facilitator/);
});

section("Certificates, the HQ export and privacy");

await test("a paid learner's certificate is issued only after the programme is completed", async () => {
  const app = makeApp();
  const c = await paidLearner(app);
  const claim = { name: "Morgan Fictional", age_group: "adult", email: "morgan@example.test", confirm: true };
  fails(await c.post(`/enrollments/${c.enrollment}/claim`, claim), 409, "not-eligible");
  await finishProgramme(c, c.enrollment, prog());
  const r = ok(await c.post(`/enrollments/${c.enrollment}/claim`, claim), 201);
  assert.match(r.credential.id, /^NSA-/);
});

await test("the HQ export carries the pricing version, money by mode and currency, places and pathways, and no payer's details", async () => {
  const app = makeApp();
  const a = await paidLearner(app, { email: "riley.payer@example.com" });
  const b = await paidLearner(app, { provider: "paypal", email: "sam.payer@example.org" });
  await fees.refundOrder(app.env, app.now(), b.reference);
  await app.providers.flush();
  const s = ok(await new Client(app).post("/sponsorships", { sponsor_type: "company", organisation: "Fictional Example Company",
    contact_name: "Casey Example", contact_email: "casey@example.org", learners: 10, focus: "any", payment_preference: "bank", consent: true }), 201);
  const ref = (await fees.ordersList(app.env, { kind: "sponsorship" }))[0].reference;
  await fees.recordTransfer(app.env, app.now(), ref, { via: "bank", amount: "50.00", transferReference: "BANK-TEST-REF-7", fee: "0" });
  const rec = await fees.reconcileFees(app.env, app.now());
  assert.deepEqual([rec.checked, rec.updated], [1, 1]);
  await finishProgramme(a, a.enrollment, prog());
  ok(await a.post(`/enrollments/${a.enrollment}/claim`, { name: "Morgan Fictional", age_group: "adult", email: "morgan@example.test", confirm: true }), 201);
  const pkg = await owner.hqExport(app.db, app.now(), "test");
  const c = pkg.commerce;
  assert.equal(c.mode, "test");
  assert.equal(c.pricing.version, PRICING.version);
  assert.equal(c.pricing.sha256, PRICING.sha256);
  const t = c.report.totals.find((x) => x.mode === "test" && x.currency === "cad");
  const usd = c.report.totals.find((x) => x.mode === "test" && x.currency === "usd");
  assert.equal(usd.gross, 5000, "the sponsorship's US-dollar benchmark is counted apart from the Canadian learner fees");
  assert.equal(t.net_provisional, true, "net is marked provisional until it is matched to the providers' payouts");
  assert.match(t.net_basis, /^Provisional/);
  assert.equal(t.gross, 3500 + 3500);
  assert.equal(t.refunds, 3500);
  assert.equal(t.fees, (Math.round(3500 * 0.03) + 30) + (Math.round(3500 * 0.035) + 49));
  assert.equal(t.net, t.gross - t.refunds - t.chargebacks - t.fees);
  assert.deepEqual(c.report.enrolments_by_pathway.map((x) => [x.pathway, x.enrolments, x.active]), [["standard", 2, 1]]);
  assert.ok(c.sponsorships.some((x) => x.reference === s.reference && x.status === "funded"));
  assert.ok(c.certificates_by_pathway.some((x) => x.pathway === "standard" && x.n === 1));
  const text = JSON.stringify(c.orders) + JSON.stringify(c.report);
  for (const secret of ["riley.payer@example.com", "sam.payer@example.org", "Riley Fictional", "Avery", "acc_"]) {
    assert.ok(!text.includes(secret), `no ${secret} in the orders or the report`);
  }
  assert.match(pkg.handling, /no payer's name or email address/);
});

await test("deleting a learner key keeps its payment records for accounting, without the key, name or email address", async () => {
  const app = makeApp();
  const c = await paidLearner(app);
  ok(await c.del("/me"));
  const o = await row(app, "SELECT account_id, payer_email, payer_name, amount, status FROM academy_orders WHERE reference = ?", c.reference);
  assert.deepEqual(o, { account_id: null, payer_email: null, payer_name: null, amount: 3500, status: "paid" });
  const access = await row(app, "SELECT ended_reason FROM academy_enrollment_access WHERE enrollment_id = ?", c.enrollment);
  assert.equal(access.ended_reason, "erased");
});

await test("a payment that arrives after its key was deleted gives no place and is flagged for a refund", async () => {
  const app = makeApp();
  const c = await learner(app);
  const r = ok(await checkout(c), 201);
  ok(await c.del("/me"));
  app.providers.payStripe(lastPart(r.url));
  await app.providers.flush();
  const o = await row(app, "SELECT status, attention FROM academy_orders WHERE reference = ?", r.order.reference);
  assert.deepEqual(o, { status: "paid", attention: "account-deleted" });
  assert.equal((await row(app, "SELECT COUNT(*) AS n FROM academy_enrollments")).n, 0);
});

section("With fees off (the pilot approved on Dec 9, 2026)");

await test("fees off: enrolment is free as approved, and every payment route says so", async () => {
  const app = makeApp({ commerce: "off" });
  const c = await learner(app);
  const e = ok(await c.post("/enrollments", { programme: ADULT }), 201).enrollment;
  assert.equal(e.access.pathway, "free");
  fails(await checkout(c), 409, "no-fees");
  fails(await new Client(app).post("/sponsorships", {}), 409, "no-fees");
  assert.equal(ok(await c.get("/pricing")).pricing.commerce, "off");
  assert.equal(ok(await c.get("/me")).orders, undefined);
});

await test("the demonstration institutions get demonstration places, so their seats work with fees on", async () => {
  const app = makeApp();
  const made = await owner.seedDemo(app.db, app.now());
  const groupsMade = made.flatMap((m) => m.groups);
  const g = groupsMade.find((x) => !PROGRAMMES[x.programme].minor) || groupsMade[0];
  const seat = new Client(app);
  ok(await seat.post("/session", { code: g.seats[0] }));
  const me = ok(await seat.get("/me"));
  assert.equal(me.enrollments[0].access.pathway, "institution");
  ok(await seat.post(`/enrollments/${me.enrollments[0].id}/progress`, { item: PROGRAMMES[g.programme].requirements.lessons[0] }));
});

section("Pay to begin (the founder, Dec 14, 2026: \"they need to pay to begin any program\")");

const LESSONS = JSON.parse(readFileSync(join(ROOT, "worker", "academy", "lessons.json"), "utf8"));
const hasText = (pkg) => pkg.modules.every((m) => m.lessons.every((l) => Array.isArray(l.sections) && l.sections.length));
const lessonsOf = (c, id) => c.get(`/enrollments/${id}/lessons`);

await test("a paid place opens the lessons, for its own learner only; nobody else gets them", async () => {
  const app = makeApp();
  const c = await paidLearner(app);
  const r = ok(await lessonsOf(c, c.enrollment));
  assert.equal(r.lessons.programme.id, ADULT);
  assert.ok(hasText(r.lessons), "every lesson comes with its text");
  assert.deepEqual(r.lessons, LESSONS.programmes[ADULT], "exactly the lessons the build wrote for the server");
  fails(await lessonsOf(new Client(app), c.enrollment), 401, "signed-out");
  const other = await learner(app);
  fails(await lessonsOf(other, c.enrollment), 404, "not-found");
  fails(await lessonsOf(c, "enr_not-a-real-one"), 404, "not-found");
});

await test("a key with no place gets no lessons: enrolling without paying is refused", async () => {
  const app = makeApp();
  const c = await learner(app);
  fails(await c.post("/enrollments", { programme: ADULT }), 402, "enrolment-required");
  const started = ok(await checkout(c), 201);
  assert.ok(started.url, "a checkout was opened but never paid");
  const me = ok(await c.get("/me"));
  assert.equal(me.enrollments.length, 0, "an unpaid checkout gives no enrolment, so there is nothing to open");
});

await test("a refund closes the lessons; the records stay, and paying again opens them", async () => {
  const app = makeApp();
  const c = await paidLearner(app);
  ok(await c.post(`/enrollments/${c.enrollment}/progress`, { item: prog().requirements.lessons[0] }));
  await fees.refundOrder(app.env, app.now(), c.reference);
  await app.providers.flush();
  const closed = fails(await lessonsOf(c, c.enrollment), 402, "enrolment-ended");
  assert.equal(closed.ended_reason, "refunded");
  assert.match(closed.message, /lessons are closed/);
  assert.doesNotMatch(closed.message, /can still be read/);
  const e = ok(await c.get(`/enrollments/${c.enrollment}`)).enrollment;
  assert.equal(Object.keys(e.progress).length, 1, "the learner's record is kept");
  const again = ok(await checkout(c, ADULT, { another: true }), 201);
  app.providers.payStripe(lastPart(again.url));
  await app.providers.flush();
  const me = ok(await c.get("/me"));
  const fresh = me.enrollments.find((x) => x.id !== c.enrollment);
  ok(await lessonsOf(c, fresh.id));
});

await test("sponsored and institution places open the lessons too; staff and the closed service hand out none", async () => {
  const app = makeApp();
  const pool = await fees.grantPlaces(app.env, app.now(), { places: 1 });
  const { codes } = await fees.makePlaceCodes(app.env, app.now(), pool.reference, 1, { programme: ADULT });
  const spon = await learner(app);
  const e = ok(await spon.post("/places/redeem", { age_band: "18-plus", code: codes[0] }), 201).enrollment;
  assert.equal(e.access.pathway, "sponsored");
  assert.ok(hasText(ok(await lessonsOf(spon, e.id)).lessons));
  const made = await owner.seedDemo(app.db, app.now());
  const inst = made.find((m) => m.groups.some((x) => !PROGRAMMES[x.programme].minor));
  const g = inst.groups.find((x) => !PROGRAMMES[x.programme].minor);
  const seat = new Client(app);
  ok(await seat.post("/session", { code: g.seats[0] }));
  const mine = ok(await seat.get("/me")).enrollments[0];
  assert.equal(ok(await lessonsOf(seat, mine.id)).lessons.programme.id, g.programme);
  // The group's facilitator sees the seat's progress in the portal, never its lessons.
  const staff = new Client(app);
  ok(await staff.post("/session", { code: inst.facilitator_key }));
  ok(await staff.get(`/enrollments/${mine.id}`));
  fails(await lessonsOf(staff, mine.id), 404, "not-found");
  // Before launch, on Cloudflare, the service is closed: it hands out nothing, and says enrolment opens at launch.
  const closedEnv = { ...app.env, ACADEMY_LOCAL: undefined, SITE_PHASE: "private" };
  const shut = await handleAcademy(new Request(`${O}/api/academy/enrollments/${mine.id}/lessons`, { headers: { Origin: O } }), closedEnv);
  const body = await shut.json();
  assert.equal(shut.status, 503);
  assert.equal(body.message, "AUTONUITY Academy opens for enrolment when it launches.");
});

await test("fees off: every enrolment gets its lessons, as in the pilot", async () => {
  const app = makeApp({ commerce: "off" });
  const c = await learner(app);
  const e = ok(await c.post("/enrollments", { programme: ADULT }), 201).enrollment;
  assert.ok(hasText(ok(await lessonsOf(c, e.id)).lessons));
});

await test("with fees on, the public curriculum file is an outline: titles, times and aims, never a lesson's words", async () => {
  const file = JSON.parse(readFileSync(join(ROOT, "dist", "academy", "data", `${ADULT}.json`), "utf8"));
  assert.equal(file.outline, true, "the development build (content/pricing.json, fees in test mode) writes the outline");
  const units = file.modules.flatMap((m) => [...m.lessons, ...(m.practice ? [m.practice] : [])]);
  assert.ok(units.length > 0);
  for (const u of units) {
    assert.ok(u.title && u.minutes, "each part keeps its title and time");
    assert.equal(u.sections, undefined, `${u.id} carries no lesson text`);
    assert.equal(u.intro, undefined, `${u.id} carries no introduction`);
  }
  const text = JSON.stringify(file);
  const strings = [];
  const walk = (x) => {
    if (typeof x === "string") strings.push(x.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
    else if (x && typeof x === "object") Object.values(x).forEach(walk);
  };
  for (const m of LESSONS.programmes[ADULT].modules) for (const l of m.lessons) walk(l.sections);
  const passages = strings.filter((s) => s.length >= 60 && /^[\w\s,.;:’'()?-]+$/.test(s));
  assert.ok(passages.length >= 10, "passages to look for");
  for (const p of passages) assert.equal(text.includes(p.slice(0, 60)), false, `a lesson's words are in the public file: ${p.slice(0, 60)}`);
});

// ------------------------------------------------------------------------------------------------ the review of Dec 14
section("The review of Dec 14, 2026: the right price, the right learner, a saved key");

/** A key (the adult guiding it) with an approved subsidized place for its next learner in a programme. */
async function approvedFamily(app, programme = "junior", band = "under-13") {
  const c = await learner(app, { guide: true });
  const a = ok(await c.post("/applications", { programme, age_band: band, kind: "subsidized", reason: "homeschool", adult_confirmed: true }), 201).application;
  await fees.approveApplication(app.env, app.now(), a.reference);
  return { c, a };
}
const quoteOf = (c, programme, extra = {}) => c.post("/payments/quote", { programme, age_band: bandFor(programme), ...extra });
const receiptText = (app, ref) => decodeMessage(app.sent.find((m) => m.id === `receipt-${ref}`).message).text;

await test("an approved Junior homeschool place is offered first at 5 Canadian dollars, after a reload and after signing out and in", async () => {
  const app = makeApp();
  const { c, a } = await approvedFamily(app);
  let s = ok(await quoteOf(c, "junior")).summary;
  assert.equal(s.pathway, "subsidized");
  assert.equal(s.amount, 500);
  assert.equal(s.total_text, "5 Canadian dollars");
  assert.equal(s.offer.reference, a.reference);
  assert.equal(s.learner, "Junior learner 1");
  // A reload or a return asks the server again: nothing on the page decides the price.
  ok(await c.del("/session"));
  await signIn(c);
  s = ok(await quoteOf(c, "junior")).summary;
  assert.equal(s.amount, 500, "still the approved place after signing out and back in");
  // Continuing without naming a pathway opens the approved place, never the standard fee.
  const r = ok(await checkout(c, "junior", { expected_amount: 500 }), 201);
  assert.equal(r.order.pathway, "subsidized");
  assert.equal(app.providers.stripe.sessions.get(lastPart(r.url)).amount_total, 500);
});

await test("the standard fee replaces an approved place only once the family confirms the difference; cancelling keeps the approval", async () => {
  const app = makeApp();
  const { c, a } = await approvedFamily(app);
  const refused = fails(await checkout(c, "junior", { pathway: "standard" }), 409, "offer-available");
  assert.equal(refused.offer.amount, 500);
  assert.equal(app.providers.stripe.sessions.size, 0, "no checkout was opened");
  assert.equal(ok(await quoteOf(c, "junior", { pathway: "standard" })).summary.full_price_difference, "30 Canadian dollars");
  const full = ok(await checkout(c, "junior", { pathway: "standard", full_price_confirmed: true, expected_amount: 3500 }), 201);
  assert.equal(app.providers.stripe.sessions.get(lastPart(full.url)).amount_total, 3500);
  // The family leaves the payment page and comes back: the approval is still there, and the retry is 5 US dollars.
  assert.equal(ok(await quoteOf(c, "junior")).summary.offer.reference, a.reference);
  const again = ok(await checkout(c, "junior", { expected_amount: 500 }), 201);
  assert.equal(again.order.amount, 500);
  assert.equal(ok(await c.get(`/payments/orders/${full.order.reference}`)).order.status, "canceled", "the full-price checkout was set aside");
  app.providers.payStripe(lastPart(again.url));
  await app.providers.flush();
  const me = ok(await c.get("/me"));
  assert.equal(me.enrollments.length, 1);
  assert.equal(me.enrollments[0].access.pathway, "subsidized");
  assert.equal(me.applications.find((x) => x.reference === a.reference).status, "used");
  assert.match(receiptText(app, again.order.reference), /Amount paid: 5 Canadian dollars/, "the receipt keeps the confirmed amount");
});

await test("PayPal keeps the approved price too", async () => {
  const app = makeApp();
  const { c } = await approvedFamily(app);
  const r = ok(await checkout(c, "junior", { provider: "paypal", expected_amount: 500 }), 201);
  assert.equal(app.providers.paypal.orders.get(lastPart(r.url)).purchase_units[0].amount.value, "5.00");
  app.providers.approvePayPal(lastPart(r.url));
  ok(await c.post(`/payments/orders/${r.order.reference}/sync`));
  assert.equal(ok(await c.get("/me")).enrollments[0].access.pathway, "subsidized");
});

await test("a full-price payment closes that learner's approval; it never passes to a brother or sister", async () => {
  const app = makeApp();
  const { c, a } = await approvedFamily(app);
  const r = ok(await checkout(c, "junior", { pathway: "standard", full_price_confirmed: true }), 201);
  app.providers.payStripe(lastPart(r.url));
  await app.providers.flush();
  assert.equal(ok(await c.get("/me")).applications.find((x) => x.reference === a.reference).status, "withdrawn");
  const s = ok(await quoteOf(c, "junior", { another: true })).summary;
  assert.equal(s.learner, "Junior learner 2");
  assert.equal(s.pathway, "standard");
  assert.equal(s.offer, null);
  fails(await checkout(c, "junior", { pathway: "subsidized", another: true }), 403, "approval-needed");
});

await test("two siblings in one programme: each approval belongs to its own learner", async () => {
  const app = makeApp();
  const { c } = await approvedFamily(app);
  const one = ok(await checkout(c, "junior", { expected_amount: 500 }), 201);
  app.providers.payStripe(lastPart(one.url));
  await app.providers.flush();
  const a2 = ok(await c.post("/applications", { programme: "junior", age_band: "under-13", kind: "subsidized", reason: "homeschool", adult_confirmed: true,
    another: true }), 201).application;
  assert.equal(a2.learner, "Junior learner 2");
  fails(await checkout(c, "junior", { pathway: "subsidized", another: true }), 403, "application-pending");
  await fees.approveApplication(app.env, app.now(), a2.reference);
  const two = ok(await checkout(c, "junior", { another: true, expected_amount: 500 }), 201);
  app.providers.payStripe(lastPart(two.url));
  await app.providers.flush();
  const me = ok(await c.get("/me"));
  assert.deepEqual(me.enrollments.map((e) => e.label).sort(), ["Junior learner 1", "Junior learner 2"]);
  assert.deepEqual(me.applications.map((x) => x.status), ["used", "used"]);
  assert.deepEqual(me.orders.map((o) => o.amount), [500, 500]);
});

await test("an approval that ends while its checkout is open is still honoured at 5 Canadian dollars, once", async () => {
  const app = makeApp();
  const { c, a } = await approvedFamily(app);
  app.advanceMinutes(PRICING.limits.application_days * 1440 - 10);
  await signIn(c);
  const r = ok(await checkout(c, "junior", { expected_amount: 500 }), 201);
  app.advanceMinutes(20);
  assert.equal(ok(await c.get("/applications")).applications[0].status, "expired", "the approval ended during the checkout");
  app.providers.payStripe(lastPart(r.url));
  await app.providers.flush();
  const me = ok(await c.get("/me"));
  assert.equal(me.enrollments.length, 1);
  assert.equal(me.orders[0].amount, 500);
  assert.equal(me.applications.find((x) => x.reference === a.reference).status, "used");
});

await test("a price that changed after the summary is never charged", async () => {
  const app = makeApp();
  const c = await learner(app);
  fails(await checkout(c, ADULT, { expected_amount: 500 }), 409, "price-changed");
  assert.equal(app.providers.stripe.sessions.size, 0);
  const r = ok(await checkout(c, ADULT, { expected_amount: 3500 }), 201);
  assert.equal(r.order.confirmed_amount, 3500);
});

await test("each state of an application is told apart, and the key shows where every one stands", async () => {
  const app = makeApp();
  const c = await learner(app, { guide: true });
  const a = ok(await c.post("/applications", { programme: "junior", age_band: "under-13", kind: "subsidized", reason: "homeschool", adult_confirmed: true }), 201).application;
  fails(await checkout(c, "junior", { pathway: "subsidized" }), 403, "application-pending");
  await fees.declineApplication(app.env, app.now(), a.reference);
  fails(await checkout(c, "junior", { pathway: "subsidized" }), 403, "application-declined");
  const listed = ok(await c.get("/me")).applications[0];
  assert.equal(listed.status, "declined");
  assert.equal(listed.learner, "Junior learner 1");
  // Declined: the standard fee is open without any extra confirmation, because there is no approved place to protect.
  ok(await checkout(c, "junior", { pathway: "standard" }), 201);
});

await test("a new key must be saved before any new place: a reload can't skip it", async () => {
  const app = makeApp();
  const c = new Client(app);
  c.key = ok(await c.post("/accounts"), 201).key;
  // The page reloads before "I've saved the key": the server remembers it wasn't confirmed.
  assert.equal(ok(await c.get("/me")).key_saved, false);
  fails(await checkout(c), 409, "key-not-saved");
  fails(await c.post("/applications", { programme: ADULT, age_band: "18-plus", kind: "subsidized", reason: "student", adult_confirmed: true }), 409, "key-not-saved");
  const pool = await fees.grantPlaces(app.env, app.now(), { places: 1 });
  const { codes } = await fees.makePlaceCodes(app.env, app.now(), pool.reference, 1, { programme: ADULT });
  fails(await c.post("/places/redeem", { age_band: "18-plus", code: codes[0] }), 409, "key-not-saved");
  assert.equal(ok(await c.post("/payments/quote", { programme: ADULT, age_band: "18-plus" })).key_saved, false);
  // Signing in with the key proves it was kept.
  const other = new Client(app);
  ok(await other.post("/session", { code: c.key }));
  assert.equal(ok(await other.get("/me")).key_saved, true);
  ok(await checkout(other), 201);
});

await test("an unsaved key can restart safely: a new key for the same record, its approved place kept", async () => {
  const app = makeApp();
  const { c, a } = await approvedFamily(app);
  // A key made before the save step was enforced, never confirmed as saved.
  await app.db.prepare("UPDATE academy_accounts SET key_saved_at = NULL").run();
  fails(await checkout(c, "junior"), 409, "key-not-saved");
  const fresh = ok(await c.post("/me/key/replace")).key;
  assert.match(fresh, /^NSK-/);
  assert.notEqual(fresh, c.key);
  fails(await new Client(app).post("/session", { code: c.key }), 401, "bad-code");
  c.key = fresh;
  assert.equal(ok(await c.get("/me")).key_saved, false, "the new key is shown once, and must be saved too");
  ok(await c.post("/me/key-saved", { confirm: true }));
  fails(await c.post("/me/key/replace"), 409, "key-saved");
  const s = ok(await quoteOf(c, "junior")).summary;
  assert.equal(s.offer.reference, a.reference, "the approval stayed with the record");
  assert.equal(s.amount, 500);
  const audit = (await app.db.prepare("SELECT detail FROM academy_audit").all()).results.map((x) => x.detail || "").join(" ");
  assert.equal(audit.includes(fresh.replace(/-/g, "").slice(3, 12)), false, "no key in the audit trail");
});

await test("the order summary says everything before payment, and marks every term not yet decided", async () => {
  const app = makeApp();
  const c = await learner(app);
  const s = ok(await c.post("/payments/quote", { programme: "professional", age_band: "18-plus" })).summary;
  assert.equal(s.programme.id, "professional");
  assert.equal(s.learners, 1);
  assert.equal(s.pathway_name, "Standard enrolment");
  assert.equal(s.amount_text, "35 Canadian dollars");
  assert.equal(s.tax.amount, 0);
  assert.equal(s.total_text, "35 Canadian dollars");
  assert.deepEqual(s.credential.types, ["achievement"]);
  assert.match(s.credential.text[0], /Certificate of Achievement/);
  assert.match(s.progress, /saved/);
  assert.match(s.terms.access.text, /2 years/);
  for (const k of ["access", "refunds", "tax", "support"]) {
    assert.notEqual(s.terms[k].status, "approved", `${k} is not approved by the founder`);
    assert.ok(s.terms[k].text.length > 20);
  }
  const senior = ok(await c.post("/payments/quote", { programme: "senior", age_band: "18-plus" })).summary;
  assert.deepEqual([...senior.credential.types].sort(), ["achievement", "completion"], "Senior shows both routes before checkout");
  const adultJunior = ok(await c.post("/payments/quote", { programme: "junior", age_band: "18-plus" })).summary;
  assert.match(adultJunior.observer, /another adult/, "an adult in Junior is told about the observer's check");
  assert.equal(ok(await c.post("/payments/quote", { programme: "junior", age_band: "under-13" })).summary.observer, null);
});

await test("each receipt names the certificate its programme awards: Professional never promises Completion", async () => {
  const app = makeApp();
  const cases = [["professional", /Certificate of Achievement/, /Certificate of Completion/], ["kids", /Certificate of Completion/, /Certificate of Achievement/],
    ["junior", /Certificate of Completion/, /Certificate of Achievement/], ["senior", /Certificate of Achievement[\s\S]*Certificate of Completion/, null]];
  for (const [programme, want, never] of cases) {
    const c = await learner(app, { guide: true });
    const r = ok(await checkout(c, programme), 201);
    app.providers.payStripe(lastPart(r.url));
    await app.providers.flush();
    const text = receiptText(app, r.order.reference);
    assert.match(text, want, programme);
    if (never) assert.doesNotMatch(text, never, programme);
    assert.doesNotMatch(text, /certificate of completion, at no/i, "the old fixed sentence is gone");
  }
});

await test("who is learning decides the under-18 rules, not the programme: a teenager in Professional, an adult in Junior", async () => {
  const app = makeApp();
  const c = await learner(app);
  fails(await checkout(c, "professional", { age_band: undefined }), 400, "age-band");
  fails(await checkout(c, "professional", { age_band: "13-17" }), 403, "guide-required");
  ok(await c.post("/me/guide", { confirm: true }));
  const r = ok(await checkout(c, "professional", { age_band: "13-17" }), 201);
  app.providers.payStripe(lastPart(r.url));
  await app.providers.flush();
  const me = ok(await c.get("/me"));
  assert.equal(me.enrollments[0].age_band, "13-17");
  assert.equal(me.enrollments[0].minor, true);
  assert.equal(me.holds_minor, true);
  const grown = await learner(app);
  ok(await checkout(grown, "junior", { age_band: "18-plus" }), 201); // an adult learner in Junior needs no guiding adult
  const pool = await fees.grantPlaces(app.env, app.now(), { places: 1 });
  const { codes } = await fees.makePlaceCodes(app.env, app.now(), pool.reference, 1, { programme: "youth" });
  const sponsored = await learner(app);
  fails(await sponsored.post("/places/redeem", { code: codes[0], age_band: "13-17" }), 403, "guide-required");
});

await test("on a key that holds a learner under 18, the adult's actions need the key typed again", async () => {
  const app = makeApp();
  const c = await learner(app, { guide: true });
  const r = ok(await checkout(c, "kids"), 201);
  app.providers.payStripe(lastPart(r.url));
  await app.providers.flush();
  const e = ok(await c.get("/me")).enrollments[0];
  ok(await c.get("/me/export")); // just after the key was typed
  app.advanceMinutes(16);
  fails(await c.get("/me/export"), 403, "adult-check");
  fails(await c.del("/me"), 403, "adult-check");
  fails(await c.post(`/enrollments/${e.id}/attest`, { kind: "picture-prompts", detail: {} }), 403, "adult-check");
  ok(await lessonsOf(c, e.id)); // learning never needs the adult
  fails(await c.post("/me/adult", { key: "NSK-AAAA-BBBB-CCCC-DDDD-EEEE-FFFF" }), 401, "bad-code");
  ok(await c.post("/me/adult", { key: c.key }));
  assert.equal(ok(await c.get("/me")).adult, true);
  ok(await c.get("/me/export"));
  ok(await c.del("/me/adult"));
  fails(await c.get("/me/export"), 403, "adult-check", "handing the device back to the learner closes the adult's actions");
  const grown = await paidLearner(app);
  app.advanceMinutes(16);
  ok(await grown.get("/me/export")); // an adult's own key needs no extra check
});

/** The confirmation a programme asks for, every point met. */
await test("minute 16 on a shared device: two siblings on one key; the parent types the key, confirms once and claims one certificate; verification hides the child", async () => {
  // Round 2 revised review (Dec 15, 2026; docs/27): the family's path at minute 16, as the browser drives it.
  const app = makeApp();
  const c = await learner(app, { guide: true });
  const first = ok(await checkout(c, "kids"), 201);
  app.providers.payStripe(lastPart(first.url));
  await app.providers.flush();
  const second = ok(await checkout(c, "kids", { another: true }), 201);
  app.providers.payStripe(lastPart(second.url));
  await app.providers.flush();
  const [a, b] = ok(await c.get("/me")).enrollments;
  assert.ok(a && b && a.id !== b.id, "two places on one key, one for each sibling");
  const p = PROGRAMMES.kids;
  const r = p.requirements;
  ok(await c.post(`/enrollments/${a.id}/progress`, { items: [...r.lessons, ...r.practice, r.final] }));
  app.advanceMinutes(16);
  ok(await lessonsOf(c, b.id)); // the sibling keeps learning without the adult
  const detail = attestationFor(p.verification);
  fails(await c.post(`/enrollments/${a.id}/attest`, { kind: p.verification.kind, detail }), 403, "adult-check");
  fails(await c.post("/me/adult", { key: "NSK-AAAA-BBBB-CCCC-DDDD-EEEE-FFFF" }), 401, "bad-code");
  ok(await c.post("/me/adult", { key: c.key })); // the same session: the parent never signs out
  assert.equal(ok(await c.post(`/enrollments/${a.id}/attest`, { kind: p.verification.kind, detail })).attestation.met, true);
  const claim = { name: "Robin Fictional", age_group: "minor", email: "parent.fictional@example.com", confirm: true };
  const one = ok(await c.post(`/enrollments/${a.id}/claim`, claim));
  const two = ok(await c.post(`/enrollments/${a.id}/claim`, claim));
  assert.deepEqual([two.credential.id, two.existing], [one.credential.id, true], "a second request gives the same certificate");
  ok(await c.del("/me/adult"));
  fails(await c.post(`/enrollments/${b.id}/attest`, { kind: p.verification.kind, detail }), 403, "adult-check", "Return to learner closes it at once");
  const v = JSON.stringify(ok(await new Client(app).get(`/verify?id=${one.credential.id}`)));
  assert.ok(!v.includes("Robin") && !v.includes("parent.fictional@example.com"), "no child's name and no guardian email in public verification");
});

function attestationFor(ver) {
  if (ver.kind === "rubric") return Object.fromEntries(ver.criteria.map((x) => [x.id, "secure"]));
  if (ver.kind === "picture-prompts") return Object.fromEntries(ver.prompts.map((x) => [x.id, true]));
  return Object.fromEntries(ver.statements.map((x) => [x.id, true]));
}

await test("an adult taking Junior: an adult's own account and email, and the programme's check by another adult who watched", async () => {
  const app = makeApp();
  const c = await learner(app); // no guiding-adult confirmation: the learner is the adult
  const r = ok(await checkout(c, "junior", { age_band: "18-plus" }), 201);
  app.providers.payStripe(lastPart(r.url));
  await app.providers.flush();
  const e = ok(await c.get("/me")).enrollments[0];
  assert.equal(e.minor, false);
  const p = PROGRAMMES.junior;
  const req = p.requirements;
  ok(await c.post(`/enrollments/${e.id}/progress`, { items: [...req.lessons, ...req.practice, ...(req.final && !req.final_graded ? [req.final] : [])] }));
  app.advanceMinutes(16); // well after the key was typed: an adult's own key needs no extra check
  ok(await c.post(`/enrollments/${e.id}/attest`, { kind: p.verification.kind, detail: attestationFor(p.verification) }));
  const claim = ok(await c.post(`/enrollments/${e.id}/claim`, { name: "Avery Fictional", age_group: "minor", email: "avery.learner@example.com", confirm: true }), 201);
  const v = ok(await new Client(app).get(`/verify?id=${claim.credential.id}`)).credential;
  assert.match(v.verified_by, /another adult who watched the learner/);
  assert.doesNotMatch(v.verified_by, /parent or guardian/);
  const row = await app.db.prepare("SELECT age_group, email_role, marketing_consent FROM academy_certificate_requests").first();
  assert.deepEqual({ ...row }, { age_group: "adult", email_role: "learner", marketing_consent: 0 },
    "the recorded age band decides, not the form; updates stay off unless ticked");
});

await test("a shared family device: siblings on one key keep their own progress, and signing out hands the device over cleanly", async () => {
  const app = makeApp();
  const fam = await learner(app, { guide: true });
  for (const another of [false, true]) {
    const r = ok(await checkout(fam, "junior", another ? { another: true } : {}), 201);
    app.providers.payStripe(lastPart(r.url));
    await app.providers.flush();
  }
  const [one, two] = ok(await fam.get("/me")).enrollments;
  assert.notEqual(one.id, two.id);
  const [l1, l2] = PROGRAMMES.junior.requirements.lessons;
  ok(await fam.post(`/enrollments/${one.id}/progress`, { items: [l1] }));
  ok(await fam.post(`/enrollments/${two.id}/progress`, { items: [l2] }));
  const after = Object.fromEntries(ok(await fam.get("/me")).enrollments.map((x) => [x.id, Object.keys(x.progress)]));
  assert.deepEqual(after[one.id], [l1], "the first learner's record holds only their own lesson");
  assert.deepEqual(after[two.id], [l2], "the second learner's record holds only their own lesson");
  // The device is handed to another family: sign out, then their key.
  ok(await fam.del("/session"));
  assert.equal(ok(await fam.get("/me")).signed_in, null);
  fails(await fam.get(`/enrollments/${one.id}`), 401);
  const other = await learner(app, { guide: true });
  fam.cookie = other.cookie; // the same device, now signed in with the other family's key
  const theirs = ok(await fam.get("/me"));
  assert.equal(theirs.enrollments.length, 0, "nothing of the first family shows");
  fails(await fam.get(`/enrollments/${one.id}`), 404);
  fails(await fam.post(`/enrollments/${one.id}/progress`, { items: [l1] }), 404);
});

await test("after a learner deletes their key, no table holds their name, an email address or the key; the rest is listed", async () => {
  const app = makeApp();
  const c = await paidLearner(app, { email: "sky.payer@example.com" });
  await finishProgramme(c, c.enrollment, prog());
  const claim = ok(await c.post(`/enrollments/${c.enrollment}/claim`, { name: "Sky Fictional", age_group: "adult",
    email: "sky.learner@example.com", confirm: true, show_name: true }), 201);
  ok(await c.post("/accounts")); // a second key on this device would be separate: it must not be touched either
  ok(await c.post("/session", { code: c.key }));
  ok(await c.del("/me"));
  const personal = [/Sky Fictional/i, /Riley Fictional/i, /sky\.payer@example\.com/i, /sky\.learner@example\.com/i,
    new RegExp(c.key.replace(/-/g, "").slice(3), "i"), new RegExp(c.key, "i")];
  const tables = (await app.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()).results.map((r) => r.name);
  const hits = [];
  const kept = {};
  for (const t of tables) {
    const rows = (await app.db.prepare(`SELECT * FROM ${t}`).all()).results;
    if (rows.length) kept[t] = rows.length;
    for (const r of rows) {
      for (const [k, v] of Object.entries(r)) if (v !== null && personal.some((re) => re.test(String(v)))) hits.push(`${t}.${k}`);
    }
  }
  assert.deepEqual(hits, [], "nothing that names or reaches the person remains");
  const v = ok(await new Client(app).get(`/verify?id=${claim.credential.id}`)).credential;
  assert.equal(v.name.shown, false, "the certificate stays verifiable by its ID, without the name");
  if (process.env.PRIVACY_REPORT) writeFileSync(process.env.PRIVACY_REPORT, `${JSON.stringify(kept, null, 2)}\n`);
});

await test("a paid learner who lost the key: a person checks the request, a one-time code gives the same place a new key, nothing is charged", async () => {
  const app = makeApp();
  const c = await paidLearner(app, { email: "riley.payer@example.com" });
  const before = ok(await c.get("/me"));
  const receipt = before.orders[0].reference;
  const stranger = new Client(app);
  // The answer is the same whether or not anything matched.
  const wrong = ok(await stranger.post("/recovery", { order: receipt, email: "someone.else@example.com" }), 202);
  const unknown = ok(await stranger.post("/recovery", { order: "ORD-ZZZZ-ZZZZ", email: "riley.payer@example.com" }), 202);
  const right = ok(await stranger.post("/recovery", { order: receipt.toLowerCase(), email: "Riley.Payer@example.com" }), 202);
  assert.equal(wrong.message, right.message);
  assert.equal(unknown.message, right.message);
  ok(await stranger.post("/recovery", { order: receipt, email: "riley.payer@example.com" }), 202);
  fails(await stranger.post("/recovery", { order: "12345", email: "nope" }), 400, "invalid");
  const pending = await fees.recoveriesList(app.env);
  assert.equal(pending.length, 1, "one request, however often it is sent");
  assert.equal(pending[0].receipt, receipt);
  const approved = await fees.approveRecovery(app.env, app.now(), pending[0].reference);
  assert.equal(approved.delivery, "outbox");
  const email = decodeMessage(app.sent.find((m) => m.id === `recovery-${pending[0].reference}`).message);
  assert.match(email.raw, /To: <riley\.payer@example\.com>/, "only to the receipt's address");
  const code = /NSR-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}/.exec(email.text)[0];
  const row = await app.db.prepare("SELECT code_hash FROM academy_access_recovery").first();
  assert.notEqual(row.code_hash, code.replace(/-/g, ""), "only a hash of the code is kept");
  // The code is used once, on any device: the same record, a new key shown once, the lost key retired.
  const device = new Client(app);
  const r = ok(await device.post("/recovery/redeem", { code }));
  assert.match(r.key, /^NSK-/);
  fails(await new Client(app).post("/session", { code: c.key }), 401, "bad-code");
  assert.equal(ok(await c.get("/me")).signed_in, null, "the old key's sessions end too");
  const after = ok(await device.get("/me"));
  assert.equal(after.key_saved, false, "the new key must be saved like any new key");
  assert.deepEqual(after.enrollments.map((e) => e.id), before.enrollments.map((e) => e.id), "the same place and its progress");
  assert.equal(after.orders.length, 1, "nothing was charged again");
  fails(await new Client(app).post("/recovery/redeem", { code }), 400, "bad-code", "the code works once");
  const audit = (await app.db.prepare("SELECT detail FROM academy_audit").all()).results.map((x) => x.detail || "").join(" ");
  assert.equal(audit.includes(code.replace(/-/g, "").slice(3)), false, "no code in the audit trail");
  assert.equal(audit.includes(r.key.replace(/-/g, "").slice(3, 12)), false, "no key in the audit trail");
});

await test("a request that doesn't check out is declined; an approved code expires unused", async () => {
  const app = makeApp();
  const c = await paidLearner(app, { email: "jordan.payer@example.com" });
  const receipt = ok(await c.get("/me")).orders[0].reference;
  ok(await new Client(app).post("/recovery", { order: receipt, email: "jordan.payer@example.com" }), 202);
  let [req] = await fees.recoveriesList(app.env);
  const declined = await fees.declineRecovery(app.env, app.now(), req.reference);
  assert.equal(declined.status, "declined");
  assert.match(decodeMessage(app.sent.find((m) => m.id === `recovery-${req.reference}`).message).text, /couldn.t match/);
  await assert.rejects(fees.approveRecovery(app.env, app.now(), req.reference), /declined/);
  ok(await new Client(app).post("/recovery", { order: receipt, email: "jordan.payer@example.com" }), 202);
  [req] = await fees.recoveriesList(app.env);
  await fees.approveRecovery(app.env, app.now(), req.reference);
  const text = decodeMessage(app.sent.filter((m) => m.id === `recovery-${req.reference}`).at(-1).message).text;
  const code = /NSR-[A-Z2-9-]{14}/.exec(text)[0];
  app.advanceDays(8);
  fails(await new Client(app).post("/recovery/redeem", { code }), 400, "bad-code");
  ok(await new Client(app).post("/session", { code: c.key }), 200, "the key still works if it turns up");
});

await test("the sums the review checked: 5,000 places, 26 places, 25 sponsored places, and the rate still to confirm", async () => {
  const app = makeApp();
  const anyone = new Client(app);
  const base = SCHOOL;
  const big = ok(await anyone.post("/institutions/enrolment", { ...base, students: 5000 }), 201);
  // Changed Dec 15, 2026 (docs/27): an unconfirmed rate is never shown as the customer's total (it was 15,000 US dollars).
  assert.equal(big.total_text, null);
  const odd = ok(await anyone.post("/institutions/enrolment", { ...base, students: 26 }), 201);
  assert.equal(odd.pathway, "quote", "26 isn't a published size: a quotation");
  assert.equal(odd.total_text, null);
  const s = ok(await anyone.post("/sponsorships", { sponsor_type: "individual", contact_name: "Casey Example", contact_email: "casey@example.org",
    learners: 25, focus: "schools", payment_preference: "bank", consent: true }), 201);
  assert.equal(s.total_text, "125 US dollars");
  const pub = ok(await anyone.get("/pricing")).pricing;
  assert.equal(pub.institutional.confirmation.status, "pending", "the 5,000-place rate is marked as waiting for the founder");
  assert.equal(PRICING.institutional.confirmation.status, "pending");
  // Each is a request: nothing is invoiced or charged until a person acts.
  const orders = await fees.ordersList(app.env, { kind: "institution" });
  assert.ok(orders.every((o) => ["requested", "review"].includes(o.status)), orders.map((o) => o.status).join(", "));
});

section("Round 2 revised review (Dec 15, 2026): school quotations, eligibility and the invoice's steps");

await test("5,000 school places stay a quotation until the founder confirms the rate: no school-rate quote, invoice or transfer", async () => {
  const app = makeApp();
  const r = ok(await new Client(app).post("/institutions/enrolment", { ...SCHOOL, students: 5000 }), 201);
  assert.equal(r.total_text, null, "no unconfirmed total is shown as the customer's");
  await rejects(fees.createInvoice(app.env, app.now(), r.reference), /eligibility/);
  await rejects(fees.recordTransfer(app.env, app.now(), r.reference, { via: "bank", amount: "15000.00", transferReference: "TEST-FIVE-THOUSAND" }),
    /quotation's price first/);
  await fees.checkEligibility(app.env, app.now(), r.reference, {});
  await rejects(fees.setQuote(app.env, app.now(), r.reference, null, { schoolRate: true }), /still being confirmed/);
  await rejects(fees.createInvoice(app.env, app.now(), r.reference), /Quote the price first/);
  assert.equal(app.providers.stripe.invoices.size, 0, "no invoice exists, not even a draft");
  const o = await fees.orderDetail(app.env, r.reference);
  assert.deepEqual([o.status, o.amount, o.pathway, o.eligibility], ["requested", 0, "quote", "verified"]);
});

await test("a company asking for 25 places through the same form gets a quotation, never the school rate", async () => {
  const app = makeApp();
  const company = { ...SCHOOL, organisation: "Fictional Harbour Logistics", institution_type: "company", contact_role: "Training lead", students: 25 };
  const r = ok(await new Client(app).post("/institutions/enrolment", company), 201);
  assert.deepEqual([r.pathway, r.rate, r.per_student_text, r.total_text], ["quote", "quotation", null, null]);
  await fees.checkEligibility(app.env, app.now(), r.reference, {});
  await rejects(fees.setQuote(app.env, app.now(), r.reference, null, { schoolRate: true }), /No school rate applies/);
  // A request that says "school" but comes from a company is classified again by the person who checks it.
  const s = ok(await new Client(app).post("/institutions/enrolment", { ...SCHOOL, students: 25 }), 201);
  const checked = await fees.checkEligibility(app.env, app.now(), s.reference, { type: "company" });
  assert.deepEqual([checked.institution_type, checked.school_rate], ["company", null]);
  await rejects(fees.setQuote(app.env, app.now(), s.reference, null, { schoolRate: true }), /No school rate applies/);
  const q = await fees.setQuote(app.env, app.now(), r.reference, "20.00");
  assert.equal(q.total, "500 US dollars", "the owner's own quotation for the company");
  // Found not eligible: nothing can be quoted or invoiced.
  const x = ok(await new Client(app).post("/institutions/enrolment", { ...SCHOOL, students: 100 }), 201);
  await fees.checkEligibility(app.env, app.now(), x.reference, { eligible: false });
  await rejects(fees.setQuote(app.env, app.now(), x.reference, null, { schoolRate: true }), /not eligible/);
  await rejects(fees.createInvoice(app.env, app.now(), x.reference), /eligibility/);
});

await test("25 school places: the school rate only after the eligibility check, quoted in writing, then invoiced at 375 US dollars", async () => {
  const app = makeApp();
  const r = ok(await new Client(app).post("/institutions/enrolment", { ...SCHOOL, students: 25 }), 201);
  await rejects(fees.setQuote(app.env, app.now(), r.reference, null, { schoolRate: true }), /eligibility first/);
  await rejects(fees.createInvoice(app.env, app.now(), r.reference), /eligibility/);
  await fees.checkEligibility(app.env, app.now(), r.reference, {});
  await rejects(fees.setQuote(app.env, app.now(), r.reference, "16.00"), /quote it with --school-rate/);
  const q = await fees.setQuote(app.env, app.now(), r.reference, null, { schoolRate: true });
  assert.deepEqual([q.per_student, q.total, q.summary], ["15 US dollars", "375 US dollars", "outbox"]);
  const summary = decodeMessage(app.sent.find((m) => m.id.startsWith(`quote-${r.reference}-`)).message).text;
  assert.match(summary, /25 learner places at 15 US dollars each: 375 US dollars in total/);
  assert.match(summary, /not an invoice/);
  const inv = await fees.createInvoice(app.env, app.now(), r.reference);
  assert.equal(inv.state, "finalized");
  const item = app.providers.stripe.requests.find((x) => x.path === "/v1/invoiceitems").params;
  assert.deepEqual([item.amount, /\(school rate\)/.test(item.description)], ["37500", true]);
  // 26 is not a published size: a quotation, even for a school.
  const odd = ok(await new Client(app).post("/institutions/enrolment", { ...SCHOOL, students: 26 }), 201);
  assert.deepEqual([odd.pathway, odd.rate, odd.total_text], ["quote", "quotation", null]);
});

await test("a saved request from before a pricing change is quoted again in writing; invoices and paid places made before stay as they were", async () => {
  const app = makeApp();
  const client = new Client(app);
  const paid = ok(await client.post("/institutions/enrolment", { ...SCHOOL, students: 25 }), 201);
  const open = ok(await client.post("/institutions/enrolment", { ...SCHOOL, students: 100 }), 201);
  const quoted = ok(await client.post("/institutions/enrolment", { ...SCHOOL, students: 25 }), 201);
  const saved = ok(await client.post("/institutions/enrolment", { ...SCHOOL, students: 25 }), 201);
  for (const x of [paid, open, quoted]) {
    await fees.checkEligibility(app.env, app.now(), x.reference, {});
    await fees.setQuote(app.env, app.now(), x.reference, null, { schoolRate: true });
  }
  const paidInvoice = await fees.createInvoice(app.env, app.now(), paid.reference);
  app.providers.payInvoice(paidInvoice.invoice);
  await app.providers.flush();
  const openInvoice = await fees.createInvoice(app.env, app.now(), open.reference);
  const live = SERVER.PRICING;
  const tier = live.institutional.tiers.find((t) => t.students === 25);
  const before = { version: live.version, per: tier.per_student };
  // A pricing change, in memory and for this test only: a new version and a 25-place rate of 16 US dollars.
  live.version = "2099-01-01.1";
  tier.per_student = 1600;
  try {
    await rejects(fees.createInvoice(app.env, app.now(), quoted.reference), /pricing changed/);
    await fees.checkEligibility(app.env, app.now(), saved.reference, {});
    assert.equal((await fees.setQuote(app.env, app.now(), saved.reference, null, { schoolRate: true })).total, "400 US dollars");
    const again = await fees.setQuote(app.env, app.now(), quoted.reference, null, { schoolRate: true });
    assert.equal(again.total, "400 US dollars", "reviewed at the new rate");
    assert.equal(app.sent.filter((m) => m.id.startsWith(`quote-${quoted.reference}-`)).length, 2, "and a fresh written summary");
    assert.equal((await fees.createInvoice(app.env, app.now(), quoted.reference)).amount, "400 US dollars");
    const p = await fees.orderDetail(app.env, paid.reference);
    assert.deepEqual([p.status, p.amount, p.pricing_version, p.pools.length], ["paid", 37500, before.version, 1], "paid places stay");
    const u = await fees.orderDetail(app.env, open.reference);
    assert.deepEqual([u.status, u.amount], ["invoiced", 100000], "an invoice made before the change stays as it was");
    app.providers.payInvoice(openInvoice.invoice);
    await app.providers.flush();
    assert.equal((await fees.orderDetail(app.env, open.reference)).status, "paid", "and can still be paid");
  } finally {
    live.version = before.version;
    tier.per_student = before.per;
  }
});

await test("an invoice's steps: finalized and not sent; sent once, only with the owner's go-ahead; refused and lost answers retried without a second send", async () => {
  const app = makeApp();
  const r = ok(await new Client(app).post("/institutions/enrolment", { ...SCHOOL, students: 25 }), 201);
  await fees.checkEligibility(app.env, app.now(), r.reference, {});
  await fees.setQuote(app.env, app.now(), r.reference, null, { schoolRate: true });
  const first = await fees.createInvoice(app.env, app.now(), r.reference);
  assert.deepEqual([first.state, first.sent, first.existing], ["finalized", false, false]);
  const again = await fees.createInvoice(app.env, app.now(), r.reference);
  assert.deepEqual([again.invoice, again.state, again.existing], [first.invoice, "finalized", true]);
  assert.equal(app.providers.stripe.invoices.size, 1, "a second run reuses the same invoice");
  await rejects(fees.createInvoice(app.env, app.now(), r.reference, { send: true }), /explicit go-ahead/);
  app.providers.failNextStripe("/send", "refuse");
  const refused = await fees.createInvoice(app.env, app.now(), r.reference, { send: true, authorized: true });
  assert.deepEqual([refused.state, refused.sent, refused.unclear], ["failed", false, false]);
  app.providers.failNextStripe("/send", "lose");
  const lost = await fees.createInvoice(app.env, app.now(), r.reference, { send: true, authorized: true });
  assert.deepEqual([lost.state, lost.sent, lost.unclear], ["attempted", false, true], "unknown: neither sent nor failed");
  const retry = await fees.createInvoice(app.env, app.now(), r.reference, { send: true, authorized: true });
  assert.deepEqual([retry.state, retry.sent], ["sent", true]);
  assert.equal(app.providers.stripe.invoiceSends.get(first.invoice), 1, "the invoice went out exactly once");
  const done = await fees.createInvoice(app.env, app.now(), r.reference, { send: true, authorized: true });
  assert.deepEqual([done.state, done.existing], ["sent", true]);
  assert.equal(app.providers.stripe.invoiceSends.get(first.invoice), 1, "asking again sends nothing");
  const keys = app.providers.stripe.requests.filter((x) => x.path.endsWith("/send")).map((x) => x.idempotencyKey);
  assert.equal(keys.length, 3, "refused, lost and the retry: the fourth request never reached Stripe");
  assert.notEqual(keys[0], keys[1], "a clear refusal gets a new key for the next try");
  assert.equal(keys[1], keys[2], "the retry after a lost answer reuses its key");
  const o = await fees.orderDetail(app.env, r.reference);
  assert.deepEqual([o.status, o.invoice_state, o.invoice_attempts, Boolean(o.invoice_sent_at)], ["invoiced", "sent", 1, true]);
  // Another invoice: a 500, then a lost answer settled by Stripe's own invoice.sent notice, with no further request.
  const b = ok(await new Client(app).post("/institutions/enrolment", { ...SCHOOL, students: 100 }), 201);
  await fees.checkEligibility(app.env, app.now(), b.reference, {});
  await fees.setQuote(app.env, app.now(), b.reference, null, { schoolRate: true });
  const bi = await fees.createInvoice(app.env, app.now(), b.reference);
  app.providers.failNextStripe("/send", "server");
  const five = await fees.createInvoice(app.env, app.now(), b.reference, { send: true, authorized: true });
  assert.deepEqual([five.state, five.unclear], ["attempted", true]);
  app.providers.failNextStripe("/send", "lose");
  await fees.createInvoice(app.env, app.now(), b.reference, { send: true, authorized: true });
  await app.providers.flush();
  assert.equal((await fees.orderDetail(app.env, b.reference)).invoice_state, "sent", "Stripe's notice settled it");
  const before = app.providers.stripe.requests.length;
  const settled = await fees.createInvoice(app.env, app.now(), b.reference, { send: true, authorized: true });
  assert.deepEqual([settled.state, settled.existing, app.providers.stripe.requests.length], ["sent", true, before]);
  assert.equal(app.providers.stripe.invoiceSends.get(bi.invoice), 1);
});

await test("1 US dollar is singular; a 1 US dollar refund on a 5 US dollar place keeps the lessons open, and the other 4 close them", async () => {
  assert.deepEqual([0, 100, 150, 500, 2500, 375000].map(SERVER.money),
    ["0 Canadian dollars", "1 Canadian dollar", "1.50 Canadian dollars", "5 Canadian dollars", "25 Canadian dollars", "3,750 Canadian dollars"]);
  const app = makeApp();
  const { c } = await approvedFamily(app);
  const r = ok(await checkout(c, "junior", { expected_amount: 500 }), 201);
  app.providers.payStripe(lastPart(r.url));
  await app.providers.flush();
  const enrollment = ok(await c.get("/me")).enrollments[0].id;
  const one = await fees.refundOrder(app.env, app.now(), r.order.reference, { amount: "1.00" });
  assert.deepEqual([one.outcome, one.refunded], ["partially_refunded", "1 Canadian dollar"]);
  await app.providers.flush();
  ok(await lessonsOf(c, enrollment));
  assert.equal((await fees.orderDetail(app.env, r.order.reference)).refunded_amount, 100);
  const rest = await fees.refundOrder(app.env, app.now(), r.order.reference, { amount: "4.00" });
  assert.equal(rest.refunded, "4 Canadian dollars");
  await app.providers.flush();
  fails(await lessonsOf(c, enrollment), 402, "enrolment-ended");
  assert.equal((await fees.orderDetail(app.env, r.order.reference)).status, "refunded");
});

for (const provider of ["stripe", "paypal"]) {
  await test(`${provider}: cancel, retry, a confirmation after the tab closed, duplicate notices, a failure, a refund and a dispute`, async () => {
    const app = makeApp();
    const c = await learner(app);
    const open = async () => ok(await checkout(c, ADULT, { provider }));
    const pay = (r) => (provider === "stripe" ? app.providers.payStripe(lastPart(r.url)) : app.providers.approvePayPal(lastPart(r.url)));
    // Cancelled on the provider's page: no place, nothing charged.
    const first = await open();
    const back = ok(await c.post(`/payments/orders/${first.order.reference}/sync`)).order;
    assert.equal(back.status, "open");
    assert.equal(ok(await c.get("/me")).enrollments.length, 0, "no access before a confirmed payment");
    // Retry: the same unfinished checkout is resumed, never a second one.
    const retry = await open();
    assert.equal(retry.order.reference, first.order.reference);
    // Paid, then the tab closed: the provider's notice alone confirms it. Delivered twice: one place, one receipt.
    pay(retry);
    const queued = [...app.providers.queue];
    await app.providers.flush();
    for (const { event } of queued) {
      if (provider === "stripe") await app.providers.sendStripe(event);
      else await app.providers.sendPayPal(event);
    }
    await app.providers.flush();
    let me = ok(await c.get("/me"));
    assert.equal(me.enrollments.length, 1, "exactly one place");
    assert.equal(me.enrollments[0].programme, ADULT, "no change of programme");
    assert.equal(app.sent.filter((m) => m.id === `receipt-${retry.order.reference}`).length, 1, "exactly one receipt");
    // A failed payment for a second learner gives no place.
    const second = ok(await checkout(c, ADULT, { provider, another: true }), 201);
    if (provider === "stripe") {
      app.providers.payStripe(lastPart(second.url), { outcome: "unpaid" });
      await app.providers.flush();
      app.providers.settleStripe(lastPart(second.url), false);
    } else {
      app.providers.paypal.orders.get(lastPart(second.url)).nextCapture = "DECLINED";
      app.providers.approvePayPal(lastPart(second.url));
    }
    await app.providers.flush();
    me = ok(await c.get("/me"));
    assert.equal(me.enrollments.length, 1, "a failed payment gives no place");
    assert.equal(me.orders.find((o) => o.reference === second.order.reference).status, "failed");
    // A dispute keeps access while it is open; a full refund ends it, and the records stay.
    const paid = (await fees.ordersList(app.env, { kind: "enrolment" })).find((o) => o.reference === retry.order.reference);
    const detail = await fees.orderDetail(app.env, paid.reference);
    if (provider === "stripe") app.providers.disputeStripe(detail.provider_payment || app.providers.stripe.sessions.get(lastPart(retry.url)).payment_intent);
    else app.providers.disputePayPal(detail.provider_payment);
    await app.providers.flush();
    me = ok(await c.get("/me"));
    assert.equal(me.enrollments[0].access.active, true, "access continues during an open dispute");
    await fees.refundOrder(app.env, app.now(), retry.order.reference, {});
    await app.providers.flush();
    me = ok(await c.get("/me"));
    assert.equal(me.enrollments.length, 1, "the records stay");
    assert.equal(me.enrollments[0].access.active, false, "a full refund ends access");
  });
}

// ------------------------------------------------------------------------------------------------ summary
section("Workshop seats at /unlock (Launch Playbook, Dec 16, 2026, pages 101 to 105)");

/**
 * A booking's code for the adult programme the other tests use, on the day these tests start. Workshops were retired on
 * Dec 18, 2026 (docs/41): these tests build records from before the retirement with the local tests' legacy switch.
 */
const legacy = (app) => { app.env.WORKSHOP_LEGACY_TEST = "1"; return app; };
const workshop = (app, extra = {}) => fees.issueWorkshopCode(legacy(app).env, app.now(), { booking: "Fictional Residence A",
  programme: ADULT, seats: 2, date: "2026-12-10", ...extra });
const unlock = (c, code, extra = {}) => c.post("/places/redeem", { code, programme: ADULT, age_band: "18-plus", ...extra });

await test("each person activates one seat at no charge; the same person claiming twice still uses one", async () => {
  const app = makeApp();
  const w = await workshop(app);
  assert.match(w.code, /^NSP-/);
  const a = await learner(app);
  const first = ok(await unlock(a, w.code), 201);
  assert.deepEqual([first.total, first.total_text], [0, "0 Canadian dollars"]);
  const again = ok(await unlock(a, w.code), 200);
  assert.equal(again.already, true);
  assert.equal(again.enrollment.id, first.enrollment.id, "the same seat, not a second one");
  assert.equal((await row(app, "SELECT COUNT(*) AS n FROM academy_orders")).n, 0, "no order and no payment details");
  assert.equal(app.providers.stripe.sessions.size, 0);
  ok(await unlock(await learner(app), w.code), 201);
  fails(await unlock(await learner(app), w.code), 409, "places-used");
  const [r] = await fees.workshopReport(app.env, app.now());
  assert.deepEqual([r.seats, r.activated, r.completed, r.activation, r.group_services], [2, 2, 0, "open", "active"]);
  assert.ok(!JSON.stringify(r).includes("NSP"), "the report never carries the code");
});

await test("a wrong course, a closed programme, an expired code and a key already enrolled are refused", async () => {
  const app = makeApp();
  const w = await workshop(app);
  const other = Object.keys(PROGRAMMES).find((t) => t !== ADULT && !PROGRAMMES[t].minor);
  fails(await unlock(await learner(app), w.code, { programme: other }), 400, "other-programme");
  const paid = await paidLearner(app);
  fails(await unlock(paid, w.code), 409, "already-enrolled");
  assert.equal((await fees.workshopReport(app.env, app.now()))[0].activated, 0, "a refused claim uses no seat");
  app.advanceDays(61);
  fails(await unlock(await learner(app), w.code), 409, "code-expired");
  const january = makeApp({ month: "2027-01" });
  const later = await fees.issueWorkshopCode(legacy(january).env, january.now(), { booking: "Fictional Office B", programme: "professional",
    seats: 20, date: "2026-12-10" });
  const c = await learner(january);
  fails(await c.post("/places/redeem", { code: later.code, programme: "professional", age_band: "18-plus" }), 409, "not-released");
  await assert.rejects(fees.issueWorkshopCode(app.env, app.now(), { booking: "Fictional Residence A", programme: ADULT, seats: 2,
    date: "2026-12-10" }), /already has a code/);
  await assert.rejects(fees.issueWorkshopCode(app.env, app.now(), { booking: "Fictional Residence C", programme: "senior", seats: 31,
    date: "2026-12-10", offer: "residence-90" }), /includes 30 seats/);
});

await test("lessons, the assessment and the certificate work, and the course stays after 60 days and the licence year", async () => {
  const app = makeApp();
  const w = await workshop(app);
  const c = await learner(app);
  const id = ok(await unlock(c, w.code), 201).enrollment.id;
  ok(await lessonsOf(c, id));
  await finishProgramme(c, id, prog());
  const claim = ok(await c.post(`/enrollments/${id}/claim`, { name: "Morgan Fictional", age_group: "adult", email: "morgan@example.test",
    confirm: true }), 201);
  assert.match(claim.credential.id, /^NSA-/);
  app.advanceDays(400);
  await signIn(c);
  ok(await lessonsOf(c, id)); // still the learner's after the code's 60 days and the 12-month licence
  const [r] = await fees.workshopReport(app.env, app.now());
  assert.deepEqual([r.activated, r.completed, r.activation, r.group_services], [1, 1, "closed", "renewal due"]);
  const renewed = await fees.renewWorkshop(app.env, app.now(), "Fictional Residence A");
  assert.ok(renewed.admin_until > app.now().toISOString());
  assert.equal((await fees.workshopReport(app.env, app.now()))[0].group_services, "active");
});

await test("retired (Dec 18, 2026): no new code, no renewal, no new seat; a seat already activated stays the learner's", async () => {
  const app = makeApp();
  await assert.rejects(fees.issueWorkshopCode(app.env, app.now(), { booking: "Fictional Residence D", programme: ADULT, seats: 2,
    date: "2026-12-10" }), /Workshops were retired/);
  const w = await workshop(app); // a code from before the retirement
  const kept = await learner(app);
  const id = ok(await unlock(kept, w.code), 201).enrollment.id;
  delete app.env.WORKSHOP_LEGACY_TEST; // the retirement
  await assert.rejects(fees.renewWorkshop(app.env, app.now(), "Fictional Residence A"), /Workshops were retired/);
  fails(await unlock(await learner(app), w.code), 410, "workshop-retired");
  assert.equal((await fees.workshopReport(app.env, app.now()))[0].activated, 1, "the refused claim used no seat");
  assert.equal(ok(await unlock(kept, w.code), 200).already, true, "the earlier seat is still theirs");
  ok(await lessonsOf(kept, id));
  assert.equal((await row(app, "SELECT COUNT(*) AS n FROM academy_orders")).n, 0, "nothing charged");
});

await test("the family rate: 25 Canadian dollars, only once a workshop seat is activated", async () => {
  const app = makeApp({ testOffers: "family-addition" });
  const buy = (c) => c.post("/payments/household/checkout", { offer: "family-addition", provider: "stripe", adult_confirmed: true });
  const without = await learner(app);
  fails(await buy(without), 409, "needs-workshop-seat");
  assert.equal(app.providers.stripe.sessions.size, 0);
  const w = await workshop(app);
  const c = await learner(app);
  ok(await unlock(c, w.code), 201);
  const r = ok(await buy(c), 201);
  const s = app.providers.stripe.sessions.get(lastPart(r.url));
  assert.deepEqual([s.amount_total, s.currency], [2500, "cad"]);
});

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed (${results.length} tests)`);
// ------------------------------------------------------------------------------------------------ the 2027 roadmap
section("The founder's 2027 roadmap (Dec 16, 2026): Q1 is Senior (65+) only");
await test("in the built month only Senior takes a place: quote, checkout, applications and enrolment refuse the rest", async () => {
  const app = makeApp({ month: undefined });
  const c = await learner(app);
  for (const tier of ["kids", "junior", "youth", "foundations", "professional"]) {
    fails(await checkout(c, tier), 409, "not-released");
    fails(await c.post("/payments/quote", { programme: tier, age_band: bandFor(tier) }), 409, "not-released");
    fails(await c.post("/applications", { programme: tier, kind: "subsidized", reason: "A fictional reason." }), 409, "not-released");
    fails(await c.post("/enrollments", { programme: tier, age_band: bandFor(tier) }), 409, "not-released");
  }
  ok(await c.post("/payments/quote", { programme: "senior", age_band: "18-plus" }));
  assert.equal(SERVER.CATALOGUE.schedule.programmes.senior <= SERVER.CATALOGUE.schedule.current, true);
});
await test("a preview month counts only on this computer, and the December pass waits for December", async () => {
  const later = { id: "professional", title: "North Star Professional" };
  assert.equal(SERVER.releaseMonth({ ACADEMY_TEST_MONTH: "2027-12" }), SERVER.CATALOGUE.schedule.current);
  assert.equal(SERVER.needReleased({ env: { ACADEMY_LOCAL: "1", ACADEMY_TEST_MONTH: "2027-04" } }, later), later);
  assert.throws(() => SERVER.needReleased({ env: { ACADEMY_LOCAL: "1" } }, later), (e) => e.status === 409);
  assert.equal(SERVER.householdOffer("holiday-four").launch, "2027-12");
  assert.ok(SERVER.householdOffer("holiday-four").launch > SERVER.releaseMonth({ ACADEMY_LOCAL: "1" }));
});

const at = process.argv.indexOf("--json");
if (at > 0) {
  writeFileSync(process.argv[at + 1], `${JSON.stringify({ ran_at: new Date().toISOString(), node: process.version,
    pricing_version: PRICING.version, passed: results.length - failed.length, failed: failed.length, results }, null, 2)}\n`);
}
process.exit(failed.length ? 1 : 0);
