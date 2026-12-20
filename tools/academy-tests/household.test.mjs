/**
 * AUTONUITY Academy: tests of household passes in test mode (docs/28, 28.7; worker/academy/payments.js), run on this
 * computer against the stand-ins for Stripe and PayPal (tools/test_providers.mjs). Every buyer and learner here is
 * fictional, the database lives in memory and nothing leaves the process.
 *
 *   node tools/academy-tests/household.test.mjs [--json <results.json>]
 *
 * What they show: a pass is sold only where it is enabled for testing; its price and currency come from the server;
 * one payment makes one pool, however often it is confirmed; the invitations are issued once; four people enrol
 * separately; a fifth claim and two claims of the last place at once are refused; a cancelled invitation stops
 * working; learners under 18 are set up by an adult; a refund stops unused invitations; the owner's institution
 * commands leave a pass alone. Codes are never printed: the tests keep them in memory.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { academyModule, localEnv, memoryLimiter, ROOT } from "../academy_local.mjs";
import { TestProviders } from "../test_providers.mjs";

const { handleAcademy, PROGRAMMES } = await academyModule();
const SERVER = await import(pathToFileURL(join(ROOT, "worker", "academy", "payments.js")).href);
const fees = await import(pathToFileURL(join(ROOT, "worker", "academy", "payments_owner.js")).href);
const O = "http://127.0.0.1:4173";
const START = new Date("2026-12-16T15:00:00Z");
const PASS = "holiday-four";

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

function makeApp({ testOffers = PASS } = {}) {
  let now = new Date(START);
  const providers = new TestProviders({ clock: () => new Date(now) });
  const { env, db, sent } = localEnv({ dbPath: ":memory:", outbox: false, secret: "test-secret-not-used-anywhere-else",
    clock: () => new Date(now), limiter: memoryLimiter(10000, 60), commerce: "test", providers, testOffers, month: "2027-12" });
  if (!testOffers) delete env.ACADEMY_TEST_OFFERS;
  const handle = (request) => handleAcademy(request, env);
  providers.connect(handle, O);
  return { env, db, sent, providers, handle, now: () => new Date(now),
    advanceDays(d) { now = new Date(now.getTime() + d * 86400000); } };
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

const lastPart = (url) => new URL(url).pathname.split("/").pop();
const rows = (app, sql, ...args) => app.db.prepare(sql).bind(...args).all().then((r) => r.results);
const row = (app, sql, ...args) => app.db.prepare(sql).bind(...args).first();

async function learner(app, { guide = false } = {}) {
  const c = new Client(app);
  c.key = ok(await c.post("/accounts"), 201).key;
  ok(await c.post("/me/key-saved", { confirm: true }));
  if (guide) ok(await c.post("/me/guide", { confirm: true }));
  return c;
}

function buy(c, extra = {}) {
  return c.post("/payments/household/checkout", { offer: PASS, provider: "stripe", adult_confirmed: true, ...extra });
}

/** A buyer with a paid pass, through Stripe (default) or PayPal. */
async function paidPass(app, { provider = "stripe" } = {}) {
  const c = await learner(app);
  const r = ok(await buy(c, { provider }), 201);
  if (provider === "stripe") app.providers.payStripe(lastPart(r.url), { email: "morgan.buyer@example.com", name: "Morgan Fictional" });
  else {
    app.providers.approvePayPal(lastPart(r.url), { email: "morgan.buyer@example.com" });
    ok(await c.post(`/payments/orders/${r.order.reference}/sync`));
  }
  await app.providers.flush();
  c.reference = r.order.reference;
  return c;
}

async function issued(app) {
  const c = await paidPass(app);
  c.codes = ok(await c.post(`/payments/household/${c.reference}/invitations`, { action: "issue" }), 201).invitations;
  return c;
}

function redeem(c, code, programme, band = "18-plus") {
  return c.post("/places/redeem", { code, programme, age_band: band });
}

const offer = () => SERVER.CATALOGUE.offers.find((o) => o.id === PASS);
const poolOf = (app, c) => row(app, `SELECT p.* FROM academy_place_pools p JOIN academy_orders o ON o.id = p.source_id
  WHERE o.reference = ?`, c.reference);
const seats = async (c) => ok(await c.get(`/payments/household/${c.reference}`)).seats.map((s) => s.state);
function decode(message) {
  const raw = typeof message === "string" ? message : new TextDecoder().decode(message);
  const texts = [];
  const re = /Content-Type: text\/(plain|html); charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/g;
  for (let m = re.exec(raw); m; m = re.exec(raw)) texts.push(Buffer.from(m[2].replace(/\s+/g, ""), "base64").toString("utf8"));
  return { raw, text: texts[0] || "", html: texts[1] || "" };
}

// ================================================================================================= tests
section("The server's copy of the household offers");

await test("worker/academy/catalogue.json is built from content/catalogue.json, with every approval still off", async () => {
  const raw = readFileSync(join(ROOT, "content", "catalogue.json"));
  assert.equal(SERVER.CATALOGUE.sha256, createHash("sha256").update(raw).digest("hex"), "rebuild after changing content/catalogue.json");
  const o = offer();
  assert.deepEqual([o.price.amount_minor, o.currency, o.access.count, o.access.academy, o.status], [4900, "CAD", 4, "invitations", "disabled"]);
  assert.deepEqual(o.approvals, { display: false, fulfilment: false, sale: false });
  assert.ok(SERVER.CATALOGUE.offers.every((x) => x.kind === "household"), "only household offers reach the server");
});

section("Who may buy a pass");

await test("without local test enablement the pass isn't for sale, and nothing is recorded", async () => {
  const app = makeApp({ testOffers: "" });
  const c = await learner(app);
  fails(await buy(c), 403, "offer-unavailable");
  fails(await c.post("/payments/household/checkout", { offer: "no-such-pass", provider: "stripe", adult_confirmed: true }), 403, "offer-unavailable");
  assert.equal((await row(app, "SELECT COUNT(*) AS n FROM academy_orders")).n, 0);
});

await test("a live sale needs the founder's sale and fulfilment approvals; display approval alone sells nothing", async () => {
  const live = { SITE_PHASE: "public" };
  const before = SERVER.PRICING.commerce;
  SERVER.PRICING.commerce = "live";
  try {
    assert.equal(SERVER.householdSaleAllowed(live, offer()), false, "the offer as it stands: no approvals");
    const shown = { ...offer(), status: "preview", approvals: { display: true, fulfilment: false, sale: false } };
    assert.equal(SERVER.householdSaleAllowed(live, shown), false);
    const approved = { ...shown, approvals: { display: true, fulfilment: true, sale: true } };
    assert.equal(SERVER.householdSaleAllowed(live, approved), true);
    assert.equal(SERVER.householdSaleAllowed({ ...live, ACADEMY_TEST_OFFERS: PASS }, shown), false, "test enablement means nothing live");
  } finally {
    SERVER.PRICING.commerce = before;
  }
  assert.equal(SERVER.householdSaleAllowed({ SITE_PHASE: "private" }, offer()), false, "test mode only on this computer");
});

await test("the price and currency come from the server; a changed price stops before any payment", async () => {
  const app = makeApp();
  const c = await learner(app);
  fails(await buy(c, { expected_amount: 4500 }), 409, "price-changed");
  fails(await buy(c, { adult_confirmed: false }), 400, "confirm");
  const r = ok(await buy(c, { expected_amount: 4900 }), 201);
  assert.deepEqual([r.order.kind, r.order.amount, r.order.currency, r.order.amount_text, r.order.quantity],
    ["household", 4900, "cad", "49 Canadian dollars", 4]);
  assert.deepEqual(r.order.offer, { id: PASS, version: offer().version, name: "Household Pass" });
  const session = app.providers.stripe.sessions.get(lastPart(r.url));
  assert.deepEqual([session.amount_total, session.currency, session.metadata.kind, session.metadata.offer], [4900, "cad", "household", PASS]);
});

await test("pressing again resumes the same checkout; two presses at once open one", async () => {
  const app = makeApp();
  const c = await learner(app);
  const [a, b] = await Promise.all([buy(c), buy(c)]);
  const opened = [a, b].filter((x) => x.status === 201);
  assert.equal(opened.length, 1, `one checkout opens: ${a.status} ${a.code || ""} / ${b.status} ${b.code || ""}`);
  const again = ok(await buy(c), 200);
  assert.equal(again.resumed, true);
  assert.equal(again.order.reference, opened[0].order.reference);
  assert.equal((await row(app, "SELECT COUNT(*) AS n FROM academy_orders WHERE status = 'open'")).n, 1);
});

section("Payment, receipt and the pass");

await test("one payment makes one pool of four places and a receipt in Canadian dollars", async () => {
  const app = makeApp();
  const c = await paidPass(app);
  const view = ok(await c.get(`/payments/household/${c.reference}`));
  assert.equal(view.order.status, "paid");
  assert.deepEqual(view.seats.map((s) => s.state), ["not-issued", "not-issued", "not-issued", "not-issued"]);
  const pool = await poolOf(app, c);
  assert.deepEqual([pool.places, pool.institution_id, pool.programme], [4, null, null]);
  const receipts = app.sent.filter((m) => m.id.startsWith("receipt-"));
  assert.equal(receipts.length, 1);
  const { text } = decode(receipts[0].message);
  assert.match(text, /TEST MODE/);
  assert.match(text, /Amount paid: 49 Canadian dollars/);
  assert.match(text, /Household Pass in AUTONUITY Academy: Up to four different people/);
  assert.doesNotMatch(text, /US dollars|\$/);
});

await test("a repeated confirmation changes nothing: one pool, no invitations until the buyer issues them", async () => {
  const app = makeApp();
  const c = await learner(app);
  const r = ok(await buy(c), 201);
  app.providers.payStripe(lastPart(r.url));
  const { event } = app.providers.queue.shift();
  assert.equal((await app.providers.sendStripe(event)).status, 200);
  assert.equal((await app.providers.sendStripe(event)).status, 200);
  ok(await c.post(`/payments/orders/${r.order.reference}/sync`));
  assert.equal((await row(app, "SELECT COUNT(*) AS n FROM academy_place_pools")).n, 1);
  assert.equal((await row(app, "SELECT COUNT(*) AS n FROM academy_place_codes")).n, 0);
  assert.equal(app.sent.filter((m) => m.id.startsWith("receipt-")).length, 1, "one receipt");
});

await test("PayPal works the same way", async () => {
  const app = makeApp();
  const c = await paidPass(app, { provider: "paypal" });
  assert.equal(ok(await c.get(`/payments/household/${c.reference}`)).order.status, "paid");
  assert.equal((await poolOf(app, c)).places, 4);
});

await test("before payment, no invitations; another key can't see the pass", async () => {
  const app = makeApp();
  const c = await learner(app);
  const r = ok(await buy(c), 201);
  fails(await c.post(`/payments/household/${r.order.reference}/invitations`, { action: "issue" }), 409, "not-paid");
  const other = await learner(app);
  fails(await other.get(`/payments/household/${r.order.reference}`), 404, "not-found");
});

section("Invitations: issued once, four people, never a fifth");

await test("the four invitations are issued once; issuing again, even at the same moment, adds none", async () => {
  const app = makeApp();
  const c = await paidPass(app);
  const [a, b] = await Promise.all([c.post(`/payments/household/${c.reference}/invitations`, { action: "issue" }),
    c.post(`/payments/household/${c.reference}/invitations`, { action: "issue" })]);
  const won = [a, b].filter((x) => x.status === 201);
  assert.equal(won.length, 1);
  fails([a, b].find((x) => x.status !== 201), 409, "already-issued");
  const codes = won[0].invitations;
  assert.deepEqual(codes.map((x) => x.seat), [1, 2, 3, 4]);
  assert.ok(codes.every((x) => /^NSP-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(x.code)));
  assert.equal(new Set(codes.map((x) => x.code)).size, 4);
  fails(await c.post(`/payments/household/${c.reference}/invitations`, { action: "issue" }), 409, "already-issued");
  assert.equal((await row(app, "SELECT COUNT(*) AS n FROM academy_place_codes")).n, 4);
  assert.deepEqual(await seats(c), ["invited", "invited", "invited", "invited"]);
  const stored = await rows(app, "SELECT code_hash FROM academy_place_codes");
  assert.ok(stored.every((s) => /^[0-9a-f]{64}$/.test(s.code_hash)), "only hashes are kept");
  const view = JSON.stringify(ok(await c.get(`/payments/household/${c.reference}`)));
  assert.ok(codes.every((x) => !view.includes(x.code.replace(/-/g, "").slice(3))), "the codes are never shown again");
});

await test("four different people enrol separately; under-18s only through an adult who guides them", async () => {
  const app = makeApp();
  const c = await issued(app);
  const [k1, k2, k3, k4] = c.codes.map((x) => x.code);
  const grandparent = await learner(app);
  ok(await redeem(grandparent, k1, "senior"), 201);
  const parent = await learner(app);
  ok(await redeem(parent, k2, "professional"), 201);
  const guardian = await learner(app);
  fails(await redeem(guardian, k3, "kids", "under-13"), 403, "guide-required");
  ok(await guardian.post("/me/guide", { confirm: true }));
  ok(await redeem(guardian, k3, "kids", "under-13"), 201);
  ok(await redeem(guardian, k4, "youth", "13-17"), 201);
  const access = await rows(app, `SELECT a.enrollment_id, a.pathway, a.source, e.owner_id, e.programme FROM academy_enrollment_access a
    JOIN academy_enrollments e ON e.id = a.enrollment_id WHERE a.pool_id = ? ORDER BY e.programme`, (await poolOf(app, c)).id);
  assert.equal(access.length, 4);
  assert.equal(new Set(access.map((a) => a.enrollment_id)).size, 4, "four separate enrolments, each with its own progress");
  assert.deepEqual(access.map((a) => a.programme), ["kids", "professional", "senior", "youth"]);
  assert.ok(access.every((a) => a.pathway === "institution" && a.source === "code"));
  assert.deepEqual(await seats(c), ["used", "used", "used", "used"]);
});

await test("a fifth claim is refused: a used code, an unknown code, and even an extra code planted in the database", async () => {
  const app = makeApp();
  const c = await issued(app);
  const people = [];
  for (const [i, x] of c.codes.entries()) {
    const p = await learner(app);
    ok(await redeem(p, x.code, ["senior", "professional", "foundations", "senior"][i]), 201);
    people.push(p);
  }
  const fifth = await learner(app);
  for (const x of c.codes) fails(await redeem(fifth, x.code, "senior"), 400, "bad-code");
  fails(await redeem(fifth, "NSP-ABCD-EFGH-JKLM", "senior"), 400, "bad-code");
  // A fault elsewhere (or a leaked extra code) can't add a learner either: the pool itself has no room.
  const extra = "NSPPLANTED23456";
  await app.db.prepare(`INSERT INTO academy_place_codes (code_hash, pool_id, programme, created_at, expires_at, batch, seat)
    VALUES (?, ?, NULL, ?, '9999-12-31T23:59:59.999Z', '9', 5)`).bind(createHash("sha256").update(extra).digest("hex"),
    (await poolOf(app, c)).id, app.now().toISOString()).run();
  fails(await redeem(fifth, "NSP-PLAN-TED2-3456", "senior"), 409, "places-used");
  assert.equal((await row(app, "SELECT COUNT(*) AS n FROM academy_enrollment_access WHERE pool_id = ?", (await poolOf(app, c)).id)).n, 4);
  assert.equal(ok(await fifth.get("/me")).enrollments.length, 0, "the fifth person has no enrolment");
});

await test("two people claiming the last place at once: exactly one gets it", async () => {
  const app = makeApp();
  const c = await issued(app);
  for (const x of c.codes.slice(0, 3)) ok(await redeem(await learner(app), x.code, "senior"), 201);
  const [a, b] = [await learner(app), await learner(app)];
  const both = await Promise.all([redeem(a, c.codes[3].code, "senior"), redeem(b, c.codes[3].code, "professional")]);
  console.log(`      (outcomes: ${both.map((x) => `${x.status} ${x.code || "ok"}`).join(", ")})`);
  assert.equal(both.filter((x) => x.status === 201).length, 1);
  const lost = both.find((x) => x.status !== 201);
  assert.ok((lost.status === 409 && lost.code === "code-used") || (lost.status === 400 && lost.code === "bad-code"), `${lost.status} ${lost.code}`);
  assert.equal((await row(app, "SELECT COUNT(*) AS n FROM academy_enrollment_access WHERE pool_id = ?", (await poolOf(app, c)).id)).n, 4);
});

await test("two different codes for one last place at once: the pool still holds four learners", async () => {
  const app = makeApp();
  const c = await issued(app);
  for (const x of c.codes.slice(0, 3)) ok(await redeem(await learner(app), x.code, "senior"), 201);
  const extra = "NSPEXTRAS234567";
  await app.db.prepare(`INSERT INTO academy_place_codes (code_hash, pool_id, programme, created_at, expires_at, batch, seat)
    VALUES (?, ?, NULL, ?, '9999-12-31T23:59:59.999Z', '9', 5)`).bind(createHash("sha256").update(extra).digest("hex"),
    (await poolOf(app, c)).id, app.now().toISOString()).run();
  const [a, b] = [await learner(app), await learner(app)];
  const both = await Promise.all([redeem(a, c.codes[3].code, "senior"), redeem(b, "NSP-EXTR-AS23-4567", "senior")]);
  console.log(`      (outcomes: ${both.map((x) => `${x.status} ${x.code || "ok"}`).join(", ")})`);
  assert.deepEqual(both.map((x) => x.status).sort(), [201, 409]);
  assert.equal(both.find((x) => x.status === 409).code, "places-used");
  assert.equal((await row(app, "SELECT COUNT(*) AS n FROM academy_enrollment_access WHERE pool_id = ?", (await poolOf(app, c)).id)).n, 4);
});

await test("a cancelled invitation stops working; its replacement works once; a used seat can't be cancelled or replaced", async () => {
  const app = makeApp();
  const c = await issued(app);
  const path = `/payments/household/${c.reference}/invitations`;
  ok(await redeem(await learner(app), c.codes[0].code, "senior"), 201);
  fails(await c.post(path, { action: "cancel", seat: 1 }), 409, "seat-used");
  fails(await c.post(path, { action: "replace", seat: 1 }), 409, "seat-used");
  fails(await c.post(path, { action: "replace", seat: 5 }), 400, "seat");
  ok(await c.post(path, { action: "cancel", seat: 4 }));
  assert.deepEqual(await seats(c), ["used", "invited", "invited", "cancelled"]);
  fails(await c.post(path, { action: "cancel", seat: 4 }), 409, "nothing-to-cancel");
  const someone = await learner(app);
  fails(await redeem(someone, c.codes[3].code, "senior"), 400, "bad-code");
  const fresh = ok(await c.post(path, { action: "replace", seat: 4 }), 201).invitations[0];
  assert.equal(fresh.seat, 4);
  assert.notEqual(fresh.code, c.codes[3].code);
  ok(await redeem(someone, fresh.code, "senior"), 201);
  fails(await redeem(await learner(app), c.codes[3].code, "senior"), 400, "bad-code");
  // Replacing an unused invitation directly cancels the old code too.
  const again = ok(await c.post(path, { action: "replace", seat: 2 }), 201).invitations[0];
  fails(await redeem(await learner(app), c.codes[1].code, "senior"), 400, "bad-code");
  ok(await redeem(await learner(app), again.code, "senior"), 201);
  assert.deepEqual(await seats(c), ["used", "used", "invited", "used"]);
  assert.equal((await row(app, "SELECT COUNT(*) AS n FROM academy_place_codes WHERE pool_id = ? AND revoked_at IS NULL AND used_at IS NULL",
    (await poolOf(app, c)).id)).n, 1, "one live invitation left, for seat 3");
});

await test("no expiry unless the offer sets one; with one, an expired invitation fails and can be replaced", async () => {
  const app = makeApp();
  const c = await issued(app);
  assert.ok(ok(await c.get(`/payments/household/${c.reference}`)).seats.every((s) => s.expires_at === null));
  const access = offer().access;
  access.invitation_days = 30;
  try {
    const d = await issued(app);
    app.advanceDays(31);
    ok(await d.post("/session", { code: d.key }), null);
    fails(await redeem(await learner(app), d.codes[0].code, "senior"), 400, "bad-code");
    assert.equal((await seats(d))[0], "expired");
    const fresh = ok(await d.post(`/payments/household/${d.reference}/invitations`, { action: "replace", seat: 1 }), 201).invitations[0];
    ok(await redeem(await learner(app), fresh.code, "senior"), 201);
  } finally {
    delete access.invitation_days;
  }
  ok(await redeem(await learner(app), c.codes[0].code, "senior"), 201, "the first pass's invitations never expire");
});

await test("an invitation is for the programmes the pass covers", async () => {
  const app = makeApp();
  const c = await issued(app);
  const limits = offer().limits;
  const before = limits.programmes;
  limits.programmes = ["senior", "professional"];
  try {
    fails(await redeem(await learner(app, { guide: true }), c.codes[0].code, "kids", "under-13"), 400, "other-programme");
  } finally {
    limits.programmes = before;
  }
});

section("Refunds and the owner's tools");

await test("a full refund stops unused invitations at once; learners already enrolled keep their places until a person decides", async () => {
  const app = makeApp();
  const c = await issued(app);
  const enrolled = await learner(app);
  ok(await redeem(enrolled, c.codes[0].code, "senior"), 201);
  const out = await fees.refundOrder(app.env, app.now(), c.reference);
  assert.equal(out.outcome, "refunded");
  await app.providers.flush();
  const after = await fees.orderDetail(app.env, c.reference);
  assert.deepEqual([after.status, after.refunded_amount, after.attention], ["refunded", 4900, "refund-review"]);
  fails(await redeem(await learner(app), c.codes[1].code, "senior"), 400, "bad-code");
  assert.deepEqual(await seats(c), ["used", "cancelled", "cancelled", "cancelled"]);
  fails(await c.post(`/payments/household/${c.reference}/invitations`, { action: "replace", seat: 2 }), 409, "not-paid");
  const me = ok(await enrolled.get("/me"));
  assert.equal(me.enrollments[0].access.active, true);
});

await test("the owner's institution commands leave a pass alone, and the HQ export doesn't list it as an institution", async () => {
  const app = makeApp();
  const c = await paidPass(app);
  for (const run of [() => fees.checkEligibility(app.env, app.now(), c.reference), () => fees.setQuote(app.env, app.now(), c.reference, "10"),
    () => fees.createInvoice(app.env, app.now(), c.reference), () => fees.linkInstitution(app.env, app.now(), c.reference, "INS-ABCD-EFGH"),
    () => fees.recordTransfer(app.env, app.now(), c.reference, { via: "bank", amount: "49", transferReference: "T-1" })]) {
    await assert.rejects(run(), /household pass/);
  }
  const hq = await fees.commerceExport(app.db, "test");
  assert.ok(!JSON.stringify(hq.institutional_requests || []).includes(c.reference));
  const report = await fees.paymentsReport(app.db);
  const cad = report.totals.find((t) => t.currency === "cad");
  assert.equal(cad.gross, 4900, "Canadian dollars are counted apart from US dollars");
});

// ------------------------------------------------------------------------------------------------ summary
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed (${results.length} tests)`);
const at = process.argv.indexOf("--json");
if (at > 0 && process.argv[at + 1]) writeFileSync(process.argv[at + 1], `${JSON.stringify({ results }, null, 1)}\n`);
process.exit(failed.length ? 1 : 0);
