/**
 * AUTONUITY Academy: the boundary between 17 and 18 (docs/28, 28.8), run on this computer with fictional learners, an
 * in-memory database and the stand-ins for Stripe and PayPal (tools/test_providers.mjs). Nothing leaves the process.
 *
 *   node tools/academy-tests/ages.test.mjs [--json <results.json>]
 *
 * The Academy never asks for a birth date or an exact age: the programme finder asks for a range, and enrolment asks
 * who is learning (under 13, 13 to 17, or 18 or older). These tests show that 17 and 18 never share a range, that 17
 * is always on the guardian-managed side and 18 never is, in the finder, at checkout, with a place code, on a Household
 * Pass invitation and on the programme pages.
 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { academyModule, localEnv, memoryLimiter, ROOT } from "../academy_local.mjs";
import { TestProviders } from "../test_providers.mjs";

const { handleAcademy, PROGRAMMES } = await academyModule();
const fees = await import(pathToFileURL(join(ROOT, "worker", "academy", "payments_owner.js")).href);
const { AGE_BANDS, isMinor } = await import(pathToFileURL(join(ROOT, "worker", "academy", "util.js")).href);
const { AGES, recommend } = await import(pathToFileURL(join(ROOT, "static", "js", "academy-placement.js")).href);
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


/** The finder's range for an exact age, from the ranges' own ids ("13-17", "65+"). */
function rangeOf(age) {
  return AGES.find((a) => {
    const [lo, hi] = a.id.endsWith("+") ? [Number(a.id.slice(0, -1)), Infinity] : a.id.split("-").map(Number);
    return age >= lo && age <= hi;
  });
}
/** Enrolment's band for an exact age. */
const bandOf = (age) => (age < 13 ? "under-13" : age < 18 ? "13-17" : "18-plus");

function checkout(c, programme, band, extra = {}) {
  return c.post("/payments/checkout", { programme, provider: "stripe", adult_confirmed: true, age_band: band, ...extra });
}

// ================================================================================================= tests
section("The programme finder");

await test("its ranges run without gaps or overlaps, and 17 and 18 fall in different ranges", async () => {
  for (let age = 4; age <= 110; age += 1) assert.ok(rangeOf(age), `no range for ${age}`);
  const ids = AGES.map((a) => a.id);
  assert.deepEqual(ids, ["4-7", "8-12", "13-17", "18-24", "25-64", "65+"]);
  for (let i = 1; i < AGES.length; i += 1) {
    const prevEnd = Number(AGES[i - 1].id.split("-")[1]);
    const nextStart = Number(AGES[i].id.replace("+", "").split("-")[0]);
    assert.equal(nextStart, prevEnd + 1, `${AGES[i - 1].id} then ${AGES[i].id}`);
  }
  assert.equal(rangeOf(17).id, "13-17");
  assert.equal(rangeOf(18).id, "18-24");
  assert.deepEqual([rangeOf(17).minor, rangeOf(18).minor], [true, false]);
  assert.deepEqual(AGES.filter((a) => a.minor).map((a) => a.id), ["4-7", "8-12", "13-17"], "every range under 18, and only those, is a minor's");
});

await test("at 17 it suggests Youth, set up by a parent, guardian or school; at 18 an adult programme, set up by the learner", async () => {
  for (const setting of ["unsure", "school", "work", "home"]) {
    const at17 = recommend({ age: rangeOf(17).id, setting }, PROGRAMMES);
    const at18 = recommend({ age: rangeOf(18).id, setting }, PROGRAMMES);
    assert.deepEqual([at17.programme, at17.minor], ["youth", true], setting);
    assert.equal(at18.minor, false, setting);
    assert.ok(["foundations", "professional", "senior"].includes(at18.programme), `${setting}: ${at18.programme}`);
  }
  const finder = readFileSync(join(ROOT, "static", "js", "academy-find.js"), "utf8");
  assert.match(finder, /r\.minor \? notice\("info", "A parent, legal guardian or school sets up the place\."/, "the guardian notice is tied to the range");
});

section("Enrolment");

await test("17 is in the band 13 to 17, a minor's; 18 is in 18 or older, an adult's", async () => {
  assert.deepEqual([bandOf(17), bandOf(18)], ["13-17", "18-plus"]);
  assert.deepEqual([AGE_BANDS[bandOf(17)], AGE_BANDS[bandOf(18)]], ["13 to 17", "18 or older"]);
  assert.deepEqual([isMinor(bandOf(17)), isMinor(bandOf(18))], [true, false]);
  // Who is learning decides, not the programme: an 18-year-old in Youth is an adult, a 17-year-old in Foundations is not.
  assert.deepEqual([isMinor("18-plus", PROGRAMMES.youth), isMinor("13-17", PROGRAMMES.foundations)], [false, true]);
});

await test("at checkout, a 17-year-old's place waits for an adult who guides them; an 18-year-old enrols on their own", async () => {
  const app = makeApp();
  for (const programme of ["youth", "foundations"]) {
    const teen = await learner(app);
    fails(await checkout(teen, programme, bandOf(17)), 403, "guide-required");
    ok(await teen.post("/me/guide", { confirm: true }));
    const r = ok(await checkout(teen, programme, bandOf(17)), 201);
    app.providers.payStripe(lastPart(r.url), { email: "riley.guardian@example.com" });
    await app.providers.flush();
    const me = ok(await teen.get("/me"));
    assert.deepEqual([me.enrollments[0].age_band, me.enrollments[0].minor, me.holds_minor], ["13-17", true, true], programme);

    const adult = await learner(app);
    const s = ok(await checkout(adult, programme, bandOf(18)), 201);
    app.providers.payStripe(lastPart(s.url), { email: "sam.adult@example.com" });
    await app.providers.flush();
    const them = ok(await adult.get("/me"));
    assert.deepEqual([them.enrollments[0].age_band, them.enrollments[0].minor, them.holds_minor], ["18-plus", false, false], programme);
  }
});

await test("with a sponsored place code, the same: 17 needs the guiding adult, 18 doesn't", async () => {
  const app = makeApp();
  const pool = await fees.grantPlaces(app.env, app.now(), { places: 2 });
  const { codes } = await fees.makePlaceCodes(app.env, app.now(), pool.reference, 2, { programme: "youth" });
  const teen = await learner(app);
  fails(await teen.post("/places/redeem", { code: codes[0], age_band: bandOf(17) }), 403, "guide-required");
  ok(await teen.post("/me/guide", { confirm: true }));
  ok(await teen.post("/places/redeem", { code: codes[0], age_band: bandOf(17) }), 201);
  ok(await (await learner(app)).post("/places/redeem", { code: codes[1], age_band: bandOf(18) }), 201);
});

await test("with a Household Pass invitation (test mode), the same", async () => {
  const app = makeApp();
  const buyer = await learner(app);
  const r = ok(await buyer.post("/payments/household/checkout", { offer: PASS, provider: "stripe", adult_confirmed: true }), 201);
  app.providers.payStripe(lastPart(r.url), { email: "morgan.buyer@example.com" });
  await app.providers.flush();
  const codes = ok(await buyer.post(`/payments/household/${r.order.reference}/invitations`, { action: "issue" }), 201).invitations;
  const teen = await learner(app);
  fails(await teen.post("/places/redeem", { code: codes[0].code, programme: "youth", age_band: bandOf(17) }), 403, "guide-required");
  ok(await teen.post("/me/guide", { confirm: true }));
  ok(await teen.post("/places/redeem", { code: codes[0].code, programme: "youth", age_band: bandOf(17) }), 201);
  ok(await (await learner(app)).post("/places/redeem", { code: codes[1].code, programme: "youth", age_band: bandOf(18) }), 201);
});

section("What the pages say");

await test("Youth's page says 13 to 17 and that a parent, guardian or school enrols each learner under 18; Foundations' starts at 18", async () => {
  const row = (slug, key) => {
    const s = readFileSync(join(ROOT, "dist", "academy", "programmes", slug, "index.html"), "utf8");
    const m = s.match(new RegExp(`<dt[^>]*>${key}</dt>\\s*<dd[^>]*>([\\s\\S]*?)</dd>`));
    assert.ok(m, `${slug}: no ${key} row (build first)`);
    return m[1].replace(/<[^>]+>/g, "");
  };
  assert.match(row("youth", "Age guidance"), /^Ages 13 to 17\./);
  assert.match(row("youth", "Eligibility"), /A parent, guardian or school enrols each learner under 18: children never pay\./);
  assert.match(row("foundations", "Age guidance"), /^Ages 18 to 24\./);
  assert.match(row("foundations", "Eligibility"), /^Anyone may enrol\./);
});

// ------------------------------------------------------------------------------------------------ summary
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed (${results.length} tests)`);
const at = process.argv.indexOf("--json");
if (at > 0 && process.argv[at + 1]) writeFileSync(process.argv[at + 1], `${JSON.stringify({ results }, null, 1)}\n`);
process.exit(failed.length ? 1 : 0);
