/**
 * Workshop requests (workshop.enquiry.v1; docs/contracts/, docs/28): tests of the production request code
 * (worker/enquiries.js, worker/enquiries_hq.js and their route in worker/index.js), run on this computer under Node.js.
 * Every organization and person in here is fictional (example.org), the database lives in memory, and the
 * "Headquarters" is a stand-in on 127.0.0.1 started by this file: nothing reaches the real one, which has never been
 * connected and has had no end-to-end test.
 *
 *   node tools/academy-tests/enquiries.test.mjs [--json <results.json>]
 */
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createServer } from "node:http";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { LocalD1, memoryLimiter, ROOT } from "../academy_local.mjs";
import { check } from "./schema_lite.mjs";

const enq = await import(pathToFileURL(join(ROOT, "worker", "enquiries.js")).href);
const hq = await import(pathToFileURL(join(ROOT, "worker", "enquiries_hq.js")).href);
const worker = await import(pathToFileURL(join(ROOT, "worker", "index.js")).href);
const { handleEnquiry, RULES, ENQUIRY_PATH } = enq;
const { syncPending, backoffMinutes, MAX_ATTEMPTS } = hq;

const CONTRACTS = join(ROOT, "docs", "contracts");
const SCHEMA = JSON.parse(readFileSync(join(CONTRACTS, "workshop.enquiry.v1.schema.json"), "utf8"));
const REPLY_SCHEMA = JSON.parse(readFileSync(join(CONTRACTS, "workshop.enquiry.v1.response.schema.json"), "utf8"));
const PUBLIC = JSON.parse(readFileSync(join(CONTRACTS, "catalogue.public.json"), "utf8"));
const PRICING = JSON.parse(readFileSync(join(ROOT, "content", "pricing.json"), "utf8"));
const FIXTURES = join(CONTRACTS, "fixtures", "workshop.enquiry.v1");
const O = "http://127.0.0.1:4183";
const URL_ = `${O}${ENQUIRY_PATH}`;
const START = new Date("2026-12-16T15:00:00Z");
const SECRET = "stand-in-secret-for-tests-only-0123456789abcdef";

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
    console.log(`  ✗ ${name}\n      ${String(e && e.stack ? e.stack : e).split("\n").slice(0, 4).join("\n      ")}`);
  }
}
function section(title) {
  group = title;
  console.log(`\n${title}`);
}

// ------------------------------------------------------------------------------------------------ helpers
function makeApp(extra = {}) {
  let now = new Date(START);
  const db = new LocalD1(":memory:");
  const jobs = [];
  const env = { SITE_PHASE: "private", ENQUIRY_LOCAL: "1", ENQUIRY_DB: db, ENQUIRY_LIMITER: memoryLimiter(10000, 60),
    ENQUIRY_CLOCK: () => new Date(now), ...extra };
  const ctx = { waitUntil: (p) => jobs.push(p) };
  return {
    env, db, ctx, jobs,
    now: () => new Date(now),
    advanceMinutes(m) { now = new Date(now.getTime() + m * 60000); },
    async settle() { while (jobs.length) await jobs.shift(); },
    rows: () => db.sqlite.prepare("SELECT * FROM workshop_enquiries ORDER BY created_at, id").all(),
    conflicts: () => db.sqlite.prepare("SELECT * FROM workshop_enquiry_conflicts").all(),
  };
}

const SENIORS = {
  route: "/workshops/seniors/", offer: "residence-90", organization: "Example Residence", contact_name: "Alex Example",
  work_email: "alex@example.org", phone: "+1 416 555 0100", date_1: "2027-02-16", date_2: "2027-02-23",
  part_of_day: "afternoon", headcount: "24", room: ["step-free", "hearing-loop"],
};
let keyCounter = 0;
const newKey = () => `testkey_${String(++keyCounter).padStart(4, "0")}_abcdefghij`;

function post(app, data, { json = true, origin = O, headers = {}, ip = "198.51.100.7" } = {}) {
  const body = json ? JSON.stringify(data) : new URLSearchParams(Object.entries(data).flatMap(([k, v]) =>
    Array.isArray(v) ? v.map((x) => [k, x]) : [[k, v]])).toString();
  const h = { "Content-Type": json ? "application/json" : "application/x-www-form-urlencoded", "CF-Connecting-IP": ip, ...headers };
  if (origin) h.Origin = origin;
  return handleEnquiry(new Request(URL_, { method: "POST", headers: h, body }), app.env, app.ctx);
}

async function body(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Rows saved while not connected wait as "blocked"; this is what the owner's release does once it is connected. */
function connect(app) {
  app.db.sqlite.prepare("UPDATE workshop_enquiries SET sync_state = 'pending', sync_next_at = NULL WHERE sync_state = 'blocked'").run();
}
const answer = (d) => (d.response ? { status: d.response.status, body: d.response.body ?? "" } : "hang");

/** A stand-in for the Headquarters' receiving end, on 127.0.0.1 only. It checks the signature like the real one must. */
async function standIn() {
  const state = { requests: [], records: new Map(), setAside: 0, script: [], suppressed: new Set(), marketingTasks: 0, n: 0 };
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString("utf8");
    const ts = String(req.headers["x-autonuity-timestamp"] || "");
    const expected = `v1=${createHmac("sha256", SECRET).update(`${ts}.${raw}`).digest("hex")}`;
    const signed = req.headers["x-autonuity-signature"] === expected;
    state.requests.push({ headers: req.headers, raw, signed });
    const step = state.script.length ? state.script.shift() : "auto";
    const reply = (status, data, type = "application/json") => {
      res.writeHead(status, { "Content-Type": type });
      res.end(typeof data === "string" ? data : JSON.stringify(data));
    };
    if (step === "hang") return; // never answers
    if (typeof step === "object") return reply(step.status, step.body === undefined ? "" : step.body);
    if (step === "garbage") return reply(200, "<html>not json</html>", "text/html");
    if (step === "huge") return reply(200, JSON.stringify({ reference: "HQ-1", state: "accepted", pad: "x".repeat(10000) }));
    if (step === "redirect") {
      res.writeHead(302, { Location: "http://127.0.0.1:9/elsewhere" });
      return res.end();
    }
    if (!signed || req.headers["x-autonuity-contract"] !== "workshop.enquiry.v1") return reply(401, { error: "unauthorized" });
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch {
      return reply(400, { reference: "REJ-BADJSON", state: "rejected" });
    }
    if (check(SCHEMA, payload).length) return reply(422, { reference: `REJ-${++state.n}`, state: "rejected" });
    const key = req.headers["idempotency-key"];
    const hash = createHash("sha256").update(raw).digest("hex");
    const known = state.records.get(key);
    if (known) {
      if (known.hash === hash) return reply(200, { reference: known.reference, state: "duplicate" });
      state.setAside += 1;
      return reply(409, { reference: known.reference, state: "review" });
    }
    const reference = `HQ-TEST-${String(++state.n).padStart(4, "0")}`;
    state.records.set(key, { hash, reference });
    if (payload.marketing_consent && payload.marketing_consent.choice && !state.suppressed.has(payload.contact.work_email)) state.marketingTasks += 1;
    return reply(201, { reference, state: "accepted" });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}/enquiries/v1`;
  return {
    state, url,
    env: { HQ_ENQUIRY_URL: url, HQ_ENQUIRY_SECRET: SECRET },
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }),
  };
}

// ================================================================================================= tests
section("The shared contract and catalogue");

await test("the server's rules come from the build: every page's offers, at the catalogue's current versions", async () => {
  const byId = Object.fromEntries(PUBLIC.offers.map((o) => [o.id, o]));
  assert.equal(RULES.schema, "workshop.enquiry.v1");
  assert.equal(RULES.catalogue_version, PUBLIC.version);
  for (const [route, r] of Object.entries(RULES.routes)) {
    for (const [id, version] of Object.entries(r.offers)) {
      assert.ok(byId[id], `${route}: ${id} is in the public catalogue`);
      assert.equal(version, byId[id].version, `${route}: ${id} at its catalogue version`);
      assert.ok(["preview", "custom"].includes(byId[id].status), `${route}: ${id} is open to requests`);
    }
    for (const name of ["organization", "contact_name", "work_email"]) assert.equal(r.fields[name].required, true, `${route}: ${name} required`);
    assert.ok(!r.fields.marketing || r.fields.marketing.required === false, `${route}: the news box is optional`);
  }
  assert.deepEqual(Object.keys(RULES.routes).sort(), [...SCHEMA.properties.route.enum].sort(), "the contract lists the same pages");
});

await test("the public catalogue keeps approvals and routing private, and every amount has its currency", async () => {
  for (const o of PUBLIC.offers) {
    for (const k of ["approvals", "enquiry", "page", "pricing_ref"]) assert.ok(!(k in o), `${o.id} has no ${k}`);
    if (o.price && "amount_minor" in o.price) {
      assert.ok(Number.isInteger(o.price.amount_minor), `${o.id}: whole cents`);
      assert.ok(["CAD", "USD"].includes(o.currency), `${o.id}: currency`);
    }
  }
  const by = Object.fromEntries(PUBLIC.offers.map((o) => [o.id, o]));
  assert.deepEqual([by.standard.currency, by.standard.price.amount_minor], ["CAD", 3500]);
  assert.deepEqual([by.subsidized.currency, by.subsidized.price.amount_minor], ["CAD", 500]);
  assert.deepEqual([by["residence-90"].currency, by["residence-90"].price.amount_minor], ["CAD", 75000]);
  assert.deepEqual(by["school-rates"].price.tiers.map((t) => [t.seats, t.per_seat_minor, t.status]),
    PRICING.institutional.tiers.map((t) => [t.students, t.per_student, t.students === 5000 ? "pending" : "planning"]));
  assert.equal(by["school-rates"].price.interpolation, false);
  assert.equal(by["school-flagship"].limits.seats, 600);
  assert.equal(by["holiday-four"].limits.learners, 4);
  assert.equal(by["holiday-four"].lifetime.enabled, false);
  assert.equal(by["membership-updates"].payment.recurring_enabled, false);
});

await test("the redacted example and every fixture fit the contract, with example addresses only", async () => {
  const files = readdirSync(FIXTURES).filter((f) => f.endsWith(".json")).sort();
  assert.ok(files.includes("request.example.json"));
  const example = JSON.parse(readFileSync(join(FIXTURES, "request.example.json"), "utf8"));
  assert.deepEqual(check(SCHEMA, example), []);
  const seen = new Set();
  for (const f of files.filter((x) => x !== "request.example.json")) {
    const fx = JSON.parse(readFileSync(join(FIXTURES, f), "utf8"));
    seen.add(fx.scenario);
    for (const d of fx.deliveries) {
      const problems = check(SCHEMA, d.request.body);
      if (fx.scenario === "rejection") assert.ok(problems.length > 0, `${f}: the rejected body breaks the schema`);
      else assert.deepEqual(problems, [], f);
      if (d.response && d.response.body) assert.deepEqual(check(REPLY_SCHEMA, d.response.body), [], `${f}: reply`);
      assert.ok(!/HQ_ENQUIRY_SECRET|[0-9a-f]{64}/.test(JSON.stringify(d.request.headers)), `${f}: no secret or real signature`);
    }
  }
  for (const s of ["success", "duplicate", "conflict", "rejection", "timeout", "retry", "suppression", "unauthorized"]) assert.ok(seen.has(s), s);
  const all = files.map((f) => readFileSync(join(FIXTURES, f), "utf8")).join("\n");
  for (const m of all.matchAll(/[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g)) assert.equal(m[1], "example.org", `only example.org: ${m[0]}`);
});

section("Retired with the workshops (Prompt 03, Fri Dec 18, 2026)");

await test("no route opens an offer, so a complete request is refused and nothing is saved or handed over", async () => {
  for (const [route, r] of Object.entries(RULES.routes)) assert.deepEqual(r.offers, {}, `${route}: no offer is open`);
  assert.deepEqual([...PUBLIC.retired.kinds].sort(), ["sponsorship", "workshop"]);
  const app = makeApp();
  const sponsor = { route: "/workshops/sponsor/", offer: "guardian-sponsor", organization: "Example Credit Union",
    contact_name: "Jordan Example", work_email: "jordan@example.org" };
  for (const data of [SENIORS, sponsor]) {
    const res = await post(app, { ...data, idempotency_key: newKey() });
    const b = await body(res);
    assert.equal(res.status, 400, data.route);
    assert.equal(b.state, "rejected", data.route);
    assert.equal(b.errors.offer, RULES.messages.offer, data.route);
  }
  await app.settle();
  assert.equal(app.rows().length, 0);
});

// The request code stays because the Headquarters contract does (docs/contracts/README.md). The tests below run it on a
// fictional reopening: the January offers as they were before the retirement, at their catalogue versions.
const VERSIONS = Object.fromEntries(PUBLIC.offers.map((o) => [o.id, o.version]));
for (const [route, ids] of Object.entries({ "/workshops/seniors/": ["residence-90"],
  "/workshops/sponsor/": ["guardian-sponsor", "corridor-sponsor", "sponsor-custom"] })) {
  RULES.routes[route].offers = Object.fromEntries(ids.map((id) => [id, VERSIONS[id]]));
}

section("Saving a request on this computer (local mode)");

await test("a valid request is saved once, answers with its reference, and says plainly that nothing was sent", async () => {
  const app = makeApp();
  const key = newKey();
  const res = await post(app, { ...SENIORS, idempotency_key: key });
  const b = await body(res);
  assert.equal(res.status, 201);
  assert.equal(b.ok, true);
  assert.equal(b.state, "saved");
  assert.match(b.reference, /^AUT-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(b.local_only, true);
  assert.match(b.note, /No email was sent and nothing was passed on/);
  assert.ok(!/sent you|emailed you|check your inbox/i.test(JSON.stringify(b)), "never claims an email was sent");
  const rows = app.rows();
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].state, rows[0].mode, rows[0].sync_state, rows[0].reference], ["saved", "local", "blocked", b.reference]);
  const payload = JSON.parse(rows[0].payload);
  assert.deepEqual(check(SCHEMA, payload), []);
  assert.deepEqual(payload.offer, { id: "residence-90", version: RULES.routes["/workshops/seniors/"].offers["residence-90"] });
  assert.equal(payload.idempotency_key, key);
  assert.deepEqual(payload.preferred_dates, { timezone: "America/Toronto", options: [
    { date: "2027-02-16", part_of_day: "afternoon" }, { date: "2027-02-23", part_of_day: "afternoon" }] });
  assert.equal(payload.headcount, 24);
  assert.deepEqual(payload.room_request, ["step-free", "hearing-loop"]);
  assert.equal(payload.marketing_consent.choice, false, "the news box defaults to no");
  assert.equal(payload.created_at, START.toISOString());
  for (const k of ["reference", "price", "approvals", "notes", "message"]) assert.ok(!(k in payload), `no ${k} in the payload`);
  assert.deepEqual(Object.keys(b).sort(), ["local_only", "message", "note", "ok", "paragraphs", "reference", "state", "title"],
    "the reply is minimal: it never echoes the person's details");
});

await test("three quick presses with one key make one request and one reference", async () => {
  const app = makeApp();
  const key = newKey();
  const replies = await Promise.all([1, 2, 3].map(() => post(app, { ...SENIORS, idempotency_key: key }).then(body)));
  assert.equal(new Set(replies.map((r) => r.reference)).size, 1);
  assert.deepEqual(replies.map((r) => r.state).sort(), ["duplicate", "duplicate", "saved"]);
  assert.equal(app.rows().length, 1);
  const again = await body(await post(app, { ...SENIORS, idempotency_key: key }));
  assert.equal(again.reference, replies[0].reference);
  assert.match(again.note, /nothing new was created/);
});

await test("the same key with different details is set aside for a person, and changes nothing", async () => {
  const app = makeApp();
  const key = newKey();
  const first = await body(await post(app, { ...SENIORS, idempotency_key: key }));
  const res = await post(app, { ...SENIORS, headcount: "30", idempotency_key: key });
  const b = await body(res);
  assert.equal(res.status, 409);
  assert.deepEqual([b.ok, b.state, b.reference], [false, "review", first.reference]);
  assert.equal(app.rows().length, 1);
  assert.equal(JSON.parse(app.rows()[0].payload).headcount, 24, "the first request is unchanged");
  assert.equal(app.conflicts().length, 1);
  await post(app, { ...SENIORS, headcount: "30", idempotency_key: key });
  assert.equal(app.conflicts().length, 1, "the same conflict is kept once");
});

await test("without JavaScript, the same form sent twice finds the first request; the page says it was saved locally", async () => {
  const app = makeApp();
  const form = { ...SENIORS, website: "" };
  const r1 = await post(app, form, { json: false, headers: { Referer: `${O}/workshops/seniors/` } });
  const r2 = await post(app, form, { json: false });
  const [p1, p2] = [await r1.text(), await r2.text()];
  assert.equal(r1.status, 201);
  assert.equal(r2.status, 200);
  const ref = /<span class="ref">([^<]+)<\/span>/;
  assert.equal(p1.match(ref)[1], p2.match(ref)[1]);
  assert.match(p1, /Saved locally/);
  assert.match(p1, /Private preview: nothing was sent\./);
  assert.match(p1, /<meta name="robots" content="noindex">/);
  assert.equal(app.rows().length, 1);
  assert.match(app.rows()[0].idempotency_key, /^nojs_[0-9a-f]{40}$/);
});

await test("missing and wrong answers come back field by field, and nothing is saved", async () => {
  const app = makeApp();
  const cases = [
    [{ organization: "" }, "organization", RULES.messages.required],
    [{ contact_name: " " }, "contact_name", RULES.messages.required],
    [{ work_email: "alex@" }, "work_email", RULES.messages.email],
    [{ date_1: "2026-12-16" }, "date_1", RULES.messages.date_future],
    [{ date_1: "2029-06-01" }, "date_1", RULES.messages.date_far],
    [{ date_1: "2027-02-30" }, "date_1", RULES.messages.date],
    [{ date_2: "2027-02-16" }, "date_2", RULES.messages.date_twice],
    [{ headcount: "0" }, "headcount", RULES.messages.headcount.replace("{max}", "200")],
    [{ headcount: "201" }, "headcount", RULES.messages.headcount.replace("{max}", "200")],
    [{ headcount: "twelve" }, "headcount", RULES.messages.headcount.replace("{max}", "200")],
    [{ phone: "call me" }, "phone", RULES.messages.phone],
    [{ organization: "Example Residence https://example.org" }, "organization", RULES.messages.name_only],
    [{ contact_name: "Alex alex@example.org" }, "contact_name", RULES.messages.name_only],
    [{ contact_name: "Alex 4111111111111111" }, "contact_name", RULES.messages.name_only],
    [{ organization: "x".repeat(121) }, "organization", RULES.messages.too_long.replace("{max}", "120")],
    [{ offer: "workplace-essentials" }, "offer", RULES.messages.offer],
    [{ room: ["virtual"] }, "room", RULES.messages.invalid],
    [{ part_of_day: "midnight" }, "part_of_day", RULES.messages.invalid],
    [{ marketing: "maybe" }, "marketing", RULES.messages.invalid],
  ];
  for (const [change, field, message] of cases) {
    const res = await post(app, { ...SENIORS, ...change, idempotency_key: newKey() });
    const b = await body(res);
    assert.equal(res.status, 400, JSON.stringify(change));
    assert.equal(b.state, "rejected");
    assert.equal(b.errors[field], message, JSON.stringify(change));
  }
  // An empty choice is an error where several offers are open: on the sponsor page (the seniors page has one open in
  // the first quarter of 2027, which the server names itself).
  const res = await post(app, { route: "/workshops/sponsor/", offer: "", organization: "Example Credit Union",
    contact_name: "Jordan Example", work_email: "jordan@example.org", idempotency_key: newKey() });
  assert.equal(res.status, 400);
  assert.equal((await body(res)).errors.offer, RULES.messages.choose_offer);
  assert.equal(app.rows().length, 0);
});

await test("fields the contract forbids are refused whole: notes, resident details, card data, passwords, prices", async () => {
  const app = makeApp();
  for (const extra of [{ notes: "Resident in room 12" }, { resident_names: "A, B" }, { card_number: "4242424242424242" },
    { password: "hunter2" }, { price: "1" }, { offer_version: "2020-01-01.1" }, { approvals: "yes" }, { child_email: "kid@example.org" }]) {
    const b = await body(await post(app, { ...SENIORS, ...extra, idempotency_key: newKey() }));
    assert.equal(b.state, "rejected", JSON.stringify(extra));
    assert.equal(b.errors._form, RULES.messages.unexpected);
  }
  assert.equal(app.rows().length, 0);
});

await test("a page with one offer names it itself; the browser never chooses a version", async () => {
  const app = makeApp();
  // In the first quarter of 2027 the seniors page has one offer open (content/catalogue.json, schedule).
  assert.deepEqual(Object.keys(RULES.routes["/workshops/seniors/"].offers), ["residence-90"]);
  const { offer, ...noChoice } = SENIORS;
  const b = await body(await post(app, { ...noChoice, idempotency_key: newKey() }));
  assert.equal(b.state, "saved");
  assert.deepEqual(JSON.parse(app.rows()[0].payload).offer, { id: "residence-90",
    version: RULES.routes["/workshops/seniors/"].offers["residence-90"] });
  const stale = await body(await post(app, { ...SENIORS, route: "/workshops/old-page/", idempotency_key: newKey() }));
  assert.equal(stale.errors._form, RULES.messages.stale);
});

await test("a page whose offers open in a later quarter takes no request, whatever is sent", async () => {
  const app = makeApp();
  for (const route of ["/academy/institutions/corporations/", "/academy/institutions/schools/",
    "/academy/institutions/universities-and-colleges/"]) {
    assert.deepEqual(RULES.routes[route].offers, {}, route);
    for (const [offerId, message] of [["", RULES.messages.choose_offer], ["workplace-essentials", RULES.messages.offer],
      ["orientation-50", RULES.messages.offer]]) {
      const res = await post(app, { route, offer: offerId, organization: "Example College", contact_name: "Sam Example",
        work_email: "sam@example.org", date_1: "2027-08-24", headcount: "50", idempotency_key: newKey() });
      const b = await body(res);
      assert.equal(res.status, 400, `${route} ${offerId}`);
      assert.equal(b.errors.offer, message, `${route} ${offerId}`);
    }
  }
  assert.equal(app.rows().length, 0, "nothing is saved");
});

await test("a sponsor's request needs no dates; its news box, when ticked, records the exact wording's version", async () => {
  const app = makeApp();
  const b = await body(await post(app, { route: "/workshops/sponsor/", offer: "guardian-sponsor", organization: "Example Credit Union",
    contact_name: "Jordan Example", work_email: "jordan@example.org", marketing: "yes", idempotency_key: newKey() }));
  assert.equal(b.state, "saved");
  const p = JSON.parse(app.rows()[0].payload);
  assert.deepEqual(check(SCHEMA, p), []);
  assert.deepEqual(p.preferred_dates.options, []);
  assert.deepEqual(p.marketing_consent, { choice: true, purpose: "workshop-news", copy_version: RULES.consent.version,
    source: "/workshops/sponsor/", timestamp: START.toISOString() });
  assert.match(RULES.consent.version, /^workshop-news-v1:[0-9a-f]{12}$/);
});

await test("other sites, other methods, other formats and oversized bodies are turned away before anything is read", async () => {
  const app = makeApp();
  const foreign = await post(app, { ...SENIORS, idempotency_key: newKey() }, { origin: "https://example.com" });
  assert.equal(foreign.status, 403);
  const get = await handleEnquiry(new Request(URL_, { method: "GET" }), app.env, app.ctx);
  assert.equal(get.status, 405);
  assert.equal(get.headers.get("Allow"), "POST");
  const text = await handleEnquiry(new Request(URL_, { method: "POST", headers: { Origin: O, "Content-Type": "text/plain" },
    body: "hello" }), app.env, app.ctx);
  assert.equal(text.status, 400);
  const big = await post(app, { ...SENIORS, organization: "x".repeat(20000), idempotency_key: newKey() });
  assert.equal(big.status, 413);
  assert.equal(app.rows().length, 0);
});

await test("production stays closed until the public launch, and no setting can switch it into local mode", async () => {
  const app = makeApp({ ENQUIRY_LOCAL: undefined });
  const res = await post(app, { ...SENIORS, idempotency_key: newKey() });
  assert.equal(res.status, 503);
  assert.equal((await body(res)).closed, true);
  assert.equal(app.rows().length, 0);
  // Through the Worker's own front door, with a stray ENQUIRY_LOCAL secret: still closed.
  const db = new LocalD1(":memory:");
  const env = { SITE_PHASE: "private", ENQUIRY_LOCAL: "1", REGISTRY: db, FORM_RATE_LIMITER: memoryLimiter(100, 60) };
  const r = await worker.default.fetch(new Request(URL_, { method: "POST", headers: { Origin: O, "Content-Type": "application/json" },
    body: JSON.stringify({ ...SENIORS, idempotency_key: newKey() }) }), env, { waitUntil() {} });
  assert.equal(r.status, 503);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM workshop_enquiries").get().n, 0);
  assert.equal(worker.enquiryEnv({ ENQUIRY_LOCAL: "1", ENQUIRY_CLOCK: "x", REGISTRY: db }).ENQUIRY_LOCAL, undefined);
  // Public, but no database: unavailable, never a false success.
  const none = await handleEnquiry(new Request(URL_, { method: "POST", headers: { Origin: O, "Content-Type": "application/json" },
    body: JSON.stringify({ ...SENIORS, idempotency_key: newKey() }) }), { SITE_PHASE: "public" }, null);
  assert.equal(none.status, 503);
  assert.equal((await body(none)).state, "unavailable");
});

await test("when the save fails, the person is told nothing was saved: never a false success", async () => {
  const app = makeApp();
  const broken = { prepare() { throw Object.assign(new Error("disk full"), { code: "SQLITE_FULL" }); } };
  app.env.ENQUIRY_DB = broken;
  const res = await post(app, { ...SENIORS, idempotency_key: newKey() });
  const b = await body(res);
  assert.equal(res.status, 503);
  assert.deepEqual([b.ok, b.state, b.message], [false, "unavailable", RULES.messages.unavailable]);
});

await test("a filled honeypot or an instant submission is kept apart, unsent, while the reply looks the same", async () => {
  const app = makeApp();
  const trap = await body(await post(app, { ...SENIORS, website: "http://spam.example.org", idempotency_key: newKey() }));
  const fast = await body(await post(app, { ...SENIORS, _elapsed: "400", idempotency_key: newKey() }));
  for (const b of [trap, fast]) assert.deepEqual([b.ok, b.state], [true, "saved"]);
  assert.deepEqual(app.rows().map((r) => [r.state, r.sync_state]), [["flagged", "held"], ["flagged", "held"]]);
});

await test("a burst from one connection is slowed down", async () => {
  const app = makeApp({ ENQUIRY_LIMITER: memoryLimiter(5, 60) });
  const statuses = [];
  for (let i = 0; i < 6; i += 1) statuses.push((await post(app, { ...SENIORS, idempotency_key: newKey() })).status);
  assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429]);
  assert.equal((await post(app, { ...SENIORS, idempotency_key: newKey() }, { ip: "198.51.100.8" })).status, 201);
});

section("Handing requests to the Headquarters (a stand-in on this computer)");

await test("until the founder connects it, requests wait as 'blocked' and nothing is sent", async () => {
  const s = await standIn();
  try {
    const app = makeApp();
    await post(app, { ...SENIORS, idempotency_key: newKey() });
    await app.settle();
    assert.deepEqual(await syncPending(app.env, app.db, app.now()), { synced: 0, retry: 0, review: 0, rejected: 0, failed: 0, blocked: 0 });
    assert.equal(app.rows()[0].sync_state, "blocked");
    assert.equal(s.state.requests.length, 0);
    // A plain-http address is accepted only for a stand-in on this computer, and only in local mode.
    assert.equal(hq.hqConfigured({ HQ_ENQUIRY_URL: s.url, HQ_ENQUIRY_SECRET: SECRET }), false);
    assert.equal(hq.hqConfigured({ HQ_ENQUIRY_URL: "https://hq.example.org/in", HQ_ENQUIRY_SECRET: "short" }), false);
    assert.equal(hq.hqConfigured({ HQ_ENQUIRY_URL: "https://hq.example.org/in", HQ_ENQUIRY_SECRET: SECRET }), true);
  } finally {
    await s.close();
  }
});

await test("once connected, a saved request is handed over once, signed, byte for byte, after the person's answer", async () => {
  const s = await standIn();
  try {
    const app = makeApp(s.env);
    const reply = await body(await post(app, { ...SENIORS, idempotency_key: newKey() }));
    assert.equal(reply.state, "saved", "the person's answer doesn't wait for the hand-over");
    await app.settle();
    const row = app.rows()[0];
    assert.deepEqual([row.sync_state, row.sync_attempts], ["synced", 1]);
    assert.match(row.hq_reference, /^HQ-TEST-\d{4}$/);
    assert.equal(s.state.requests.length, 1);
    const sent = s.state.requests[0];
    assert.equal(sent.signed, true);
    assert.equal(sent.raw, row.payload, "exactly the stored payload");
    assert.equal(sent.headers["idempotency-key"], row.idempotency_key);
    assert.equal(sent.headers["x-autonuity-contract"], "workshop.enquiry.v1");
    assert.ok(!sent.headers.cookie && !sent.headers.authorization, "no cookie or browser credential");
    await syncPending(app.env, app.db, app.now());
    assert.equal(s.state.requests.length, 1, "a synced request is never sent again");
  } finally {
    await s.close();
  }
});

await test("a failed attempt is retried later with the same key and body, and the stand-in ends with one record", async () => {
  const s = await standIn();
  try {
    const app = makeApp(s.env);
    s.state.script.push({ status: 503 });
    await post(app, { ...SENIORS, idempotency_key: newKey() });
    await app.settle();
    let row = app.rows()[0];
    assert.deepEqual([row.sync_state, row.sync_attempts, row.sync_error], ["pending", 1, "http-503"]);
    assert.equal(row.sync_next_at, new Date(START.getTime() + backoffMinutes(1) * 60000).toISOString());
    await syncPending(app.env, app.db, app.now());
    assert.equal(s.state.requests.length, 1, "nothing is sent before the next attempt is due");
    app.advanceMinutes(2);
    await syncPending(app.env, app.db, app.now());
    row = app.rows()[0];
    assert.equal(row.sync_state, "synced");
    assert.equal(s.state.requests.length, 2);
    assert.equal(s.state.requests[0].raw, s.state.requests[1].raw);
    assert.equal(s.state.requests[0].headers["idempotency-key"], s.state.requests[1].headers["idempotency-key"]);
    assert.equal(s.state.records.size, 1);
  } finally {
    await s.close();
  }
});

await test("a lost answer, then a retry: the stand-in says 'duplicate' and still holds one record", async () => {
  const s = await standIn();
  try {
    const app = makeApp(s.env);
    await post(app, { ...SENIORS, idempotency_key: newKey() });
    await app.settle();
    const row = app.rows()[0];
    // As if the first answer had been lost: send the stored row again.
    const again = await hq.sendOne(app.env, row, app.now());
    assert.deepEqual([again.outcome, again.reference], ["synced", row.hq_reference]);
    assert.equal(s.state.records.size, 1);
  } finally {
    await s.close();
  }
});

await test("no answer within the time limit is a retry, never a failure or a second record", async () => {
  const s = await standIn();
  try {
    const app = makeApp();
    await post(app, { ...SENIORS, idempotency_key: newKey() });
    connect(app);
    s.state.script.push("hang");
    const summary = await syncPending({ ...app.env, ...s.env }, app.db, app.now(), { timeoutMs: 200 });
    const row = app.rows()[0];
    assert.equal(summary.retry, 1);
    assert.deepEqual([row.sync_state, row.sync_error], ["pending", "timeout"]);
  } finally {
    await s.close();
  }
});

await test("conflict, rejection, wrong credentials and odd answers each end in their own state", async () => {
  const s = await standIn();
  try {
    const outcomes = [];
    for (const step of [{ status: 409, body: { reference: "HQ-TEST-9000", state: "review" } },
      { status: 422, body: { reference: "REJ-9001", state: "rejected" } }, { status: 401, body: { error: "unauthorized" } },
      "garbage", "huge", "redirect", { status: 429 }]) {
      const app = makeApp();
      await post(app, { ...SENIORS, idempotency_key: newKey() });
      connect(app);
      s.state.script.length = 0;
      s.state.script.push(step);
      await syncPending({ ...app.env, ...s.env }, app.db, app.now(), { timeoutMs: 2000 });
      const row = app.rows()[0];
      outcomes.push([row.sync_state, row.sync_error]);
    }
    assert.deepEqual(outcomes, [["review", "http-409"], ["rejected", "http-422"], ["blocked", "http-401"],
      ["pending", "bad-reply"], ["pending", "bad-reply"], ["pending", "http-302"], ["pending", "http-429"]]);
  } finally {
    await s.close();
  }
});

await test("after eight failed attempts a request is kept as 'failed' for the owner, never dropped", async () => {
  const s = await standIn();
  try {
    const app = makeApp(s.env);
    for (let i = 0; i < MAX_ATTEMPTS + 2; i += 1) s.state.script.push({ status: 500 });
    await post(app, { ...SENIORS, idempotency_key: newKey() });
    await app.settle();
    for (let i = 1; i < MAX_ATTEMPTS; i += 1) {
      app.advanceMinutes(backoffMinutes(i));
      await syncPending(app.env, app.db, app.now());
    }
    const row = app.rows()[0];
    assert.deepEqual([row.sync_state, row.sync_attempts, row.state], ["failed", MAX_ATTEMPTS, "saved"]);
    assert.equal(s.state.requests.length, MAX_ATTEMPTS);
    assert.equal(backoffMinutes(20), 360, "at most six hours apart");
  } finally {
    await s.close();
  }
});

await test("two hand-overs running at once send each request once", async () => {
  const s = await standIn();
  try {
    const app = makeApp();
    for (let i = 0; i < 4; i += 1) await post(app, { ...SENIORS, idempotency_key: newKey() });
    app.db.sqlite.prepare("UPDATE workshop_enquiries SET sync_state = 'pending'").run();
    const env = { ...app.env, ...s.env };
    const [a, b] = await Promise.all([syncPending(env, app.db, app.now()), syncPending(env, app.db, app.now())]);
    assert.equal(a.synced + b.synced, 4);
    assert.equal(s.state.requests.length, 4);
    assert.equal(s.state.records.size, 4);
  } finally {
    await s.close();
  }
});

await test("requests kept apart as possible spam are never handed over", async () => {
  const s = await standIn();
  try {
    const app = makeApp(s.env);
    await post(app, { ...SENIORS, website: "spam", idempotency_key: newKey() });
    await app.settle();
    await syncPending(app.env, app.db, app.now());
    assert.equal(s.state.requests.length, 0);
    assert.equal(app.rows()[0].sync_state, "held");
  } finally {
    await s.close();
  }
});

section("The fixtures, played against the code");

await test("each fixture's answers lead to the state it promises on the website's side", async () => {
  // A fixture lists what the receiver sees. The website sees those answers in order, except in two scenarios:
  // "duplicate" is a retry after the first answer was lost (the website saw no answer), and "conflict" is the
  // second, changed delivery (the website that sent it sees only the 409).
  const seen = { duplicate: (d) => ["hang", answer(d[1])], conflict: (d) => [answer(d[1])] };
  const s = await standIn();
  try {
    const files = readdirSync(FIXTURES).filter((x) => /^\d{2}-.*\.json$/.test(x)).sort();
    assert.equal(files.length, 8);
    for (const f of files) {
      const fx = JSON.parse(readFileSync(join(FIXTURES, f), "utf8"));
      const app = makeApp();
      await post(app, { ...SENIORS, idempotency_key: newKey() });
      connect(app);
      s.state.script.length = 0;
      s.state.script.push(...(seen[fx.scenario] ? seen[fx.scenario](fx.deliveries) : fx.deliveries.map(answer)));
      const env = { ...app.env, ...s.env };
      await syncPending(env, app.db, app.now(), { timeoutMs: 200 });
      if (fx.scenario !== "timeout" && app.rows()[0].sync_state === "pending") {
        app.advanceMinutes(backoffMinutes(app.rows()[0].sync_attempts));
        await syncPending(env, app.db, app.now(), { timeoutMs: 200 });
      }
      const row = app.rows()[0];
      const w = fx.expect.website;
      assert.equal(row.sync_state, w.sync_state, `${f}: state`);
      if (w.attempts !== undefined) assert.equal(row.sync_attempts, w.attempts, `${f}: attempts`);
      if (w.hq_reference) assert.equal(row.hq_reference, w.hq_reference, `${f}: reference`);
      if (w.error) assert.equal(row.sync_error, w.error, `${f}: error`);
      if (w.next_attempt_after_minutes) {
        assert.equal(row.sync_next_at, new Date(app.now().getTime() + w.next_attempt_after_minutes * 60000).toISOString(), `${f}: next`);
      }
      if (w.retried === false) assert.equal(row.sync_next_at, null, `${f}: not retried`);
    }
  } finally {
    await s.close();
  }
});

await test("a second delivery with changed content (the conflict fixture) is set aside, and the website records 'review'", async () => {
  const s = await standIn();
  try {
    const app = makeApp(s.env);
    const key = newKey();
    await post(app, { ...SENIORS, idempotency_key: key });
    await app.settle();
    // The same key reaches the receiver again with different bytes (as a second website copy might send it).
    const row = { ...app.rows()[0] };
    const changed = JSON.parse(row.payload);
    changed.headcount = 30;
    const r = await hq.sendOne(app.env, { ...row, payload: JSON.stringify(changed) }, app.now());
    assert.deepEqual([r.outcome, r.error], ["review", "http-409"]);
    assert.equal(s.state.setAside, 1);
    assert.equal(s.state.records.size, 1);
  } finally {
    await s.close();
  }
});

section("The owner's tool (tools/enquiries_admin.mjs): reads, never changes, never sends");

await test("list, show, conflicts and export work on a copy, leave the database unchanged, and skip possible spam", async () => {
  const dir = mkdtempSync(join(tmpdir(), "autonuity-enquiries-"));
  const path = join(dir, "academy.sqlite3");
  const db = new LocalD1(path);
  const app = makeApp({ ENQUIRY_DB: db });
  const a = await body(await post(app, { ...SENIORS, idempotency_key: newKey() }));
  const key = newKey();
  await post(app, { ...SENIORS, organization: "Example Lodge", idempotency_key: key });
  await post(app, { ...SENIORS, organization: "Example Lodge", headcount: "12", idempotency_key: key });
  await post(app, { ...SENIORS, website: "spam", idempotency_key: newKey() });
  const before = JSON.stringify(db.sqlite.prepare("SELECT * FROM workshop_enquiries ORDER BY id").all());
  db.close();
  const tool = (...args) => execFileSync(process.execPath, [join(ROOT, "tools", "enquiries_admin.mjs"), ...args, "--db", path],
    { encoding: "utf8" });
  const list = tool("list");
  assert.match(list, new RegExp(`${a.reference}  2026-12-16 10:00  /workshops/seniors/  residence-90@\\S+  Example Residence  \\[blocked\\]  \\(local\\)`));
  assert.match(list, /possible spam/);
  assert.match(list, /3 request\(s\): /);
  assert.match(list, /2 blocked/);
  assert.match(list, /1 held/);
  const shown = tool("show", a.reference.toLowerCase());
  assert.match(shown, /"work_email": "alex@example.org"/);
  assert.match(tool("conflicts"), /a second version with different details/);
  const out = join(dir, "export.json");
  assert.match(tool("export", "--out", out), /2 request\(s\) written .* Nothing was sent\./);
  const file = JSON.parse(readFileSync(out, "utf8"));
  assert.equal(file.count, 2);
  assert.deepEqual(file.enquiries.map((e) => e.payload.organization.name).sort(), ["Example Lodge", "Example Residence"]);
  for (const e of file.enquiries) assert.deepEqual(check(SCHEMA, e.payload), []);
  assert.equal(statSync(out).mode & 0o777, 0o600);
  const again = new DatabaseSync(path, { readOnly: true });
  assert.equal(JSON.stringify(again.prepare("SELECT * FROM workshop_enquiries ORDER BY id").all()), before, "nothing changed");
  again.close();
});

section("Migration 0006 and its rollback (disposable databases)");

function schemaOf(sqlite) {
  const tables = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
  const out = {};
  for (const { name } of tables) {
    out[name] = {
      columns: sqlite.prepare(`PRAGMA table_xinfo(${name})`).all().map((c) => [c.name, c.type, c.notnull, c.dflt_value, c.pk]),
      foreign: sqlite.prepare(`PRAGMA foreign_key_list(${name})`).all().map((f) => [f.table, f.from, f.to]),
    };
  }
  out._indexes = sqlite.prepare("SELECT name, tbl_name, sql FROM sqlite_master WHERE type = 'index' ORDER BY name").all()
    .map((i) => [i.name, i.tbl_name, i.sql]);
  out._triggers = sqlite.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' ORDER BY name").all().map((t) => [t.name, t.sql]);
  return out;
}

function before0006() {
  const sqlite = new DatabaseSync(":memory:");
  const sql = (f) => readFileSync(join(ROOT, "worker", "migrations", f), "utf8");
  sqlite.exec(sql("0002_academy.sql"));
  sqlite.exec(sql("0003_academy_payments.sql"));
  const migrate = LocalD1.prototype.migrate.bind({ sqlite });
  migrate(sql("0004_academy_audit_repairs.sql"));
  migrate(sql("0005_round_2_revised.sql"));
  return { sqlite, migrate, sql };
}

await test("0006 adds tables and columns only, and its rollback returns the database to exactly what it was", async () => {
  const reference = schemaOf(before0006().sqlite);
  const { sqlite, migrate, sql } = before0006();
  migrate(sql("0006_2027_implementation.sql"));
  const up = schemaOf(sqlite);
  for (const [name, t] of Object.entries(reference)) {
    if (name.startsWith("_")) continue;
    const kept = up[name].columns.slice(0, t.columns.length);
    assert.deepEqual(kept, t.columns, `${name}: every earlier column unchanged`);
  }
  for (const i of reference._indexes) assert.ok(up._indexes.some((x) => JSON.stringify(x) === JSON.stringify(i)), `index ${i[0]} kept`);
  assert.deepEqual(up._triggers, reference._triggers, "triggers unchanged");
  assert.ok(up.workshop_enquiries && up.workshop_enquiry_conflicts);
  migrate(sql("0006_2027_implementation.sql")); // running it twice changes nothing
  assert.deepEqual(schemaOf(sqlite), up);
  sqlite.exec(readFileSync(join(ROOT, "tools", "migrations-rollback", "0006_2027_implementation.down.sql"), "utf8"));
  assert.deepEqual(schemaOf(sqlite), reference);
});

await test("fictional rows made before 0006 survive the migration and its rollback unchanged", async () => {
  const { sqlite, migrate, sql } = before0006();
  const t = "2026-12-01T12:00:00.000Z";
  sqlite.prepare(`INSERT INTO academy_orders (id, reference, kind, pathway, programme, quantity, unit_amount, amount, currency,
    pricing_version, mode, status, payer_email, created_at, updated_at) VALUES ('ord_fictional', 'EAO-TEST-0001', 'enrolment',
    'standard', 'senior', 1, 2500, 2500, 'usd', '2026-12-15.1', 'test', 'paid', 'payer@example.org', ?, ?)`).run(t, t);
  sqlite.prepare(`INSERT INTO academy_place_pools (id, reference, source, places, created_at) VALUES ('pool_fictional', 'EAP-TEST-0001',
    'grant', 3, ?)`).run(t);
  sqlite.prepare(`INSERT INTO academy_place_codes (code_hash, pool_id, programme, created_at, expires_at) VALUES ('hash_fictional',
    'pool_fictional', 'senior', ?, '2027-12-01T12:00:00.000Z')`).run(t);
  const snapshot = Object.fromEntries(["academy_orders", "academy_place_pools", "academy_place_codes"]
    .map((name) => [name, sqlite.prepare(`SELECT * FROM ${name}`).all()]));
  migrate(sql("0006_2027_implementation.sql"));
  sqlite.prepare("UPDATE academy_orders SET offer_id = 'holiday-four', offer_version = '2026-12-15.1'").run();
  sqlite.prepare("UPDATE academy_place_codes SET batch = 'b1', seat = 1").run();
  sqlite.exec(readFileSync(join(ROOT, "tools", "migrations-rollback", "0006_2027_implementation.down.sql"), "utf8"));
  for (const [name, rows] of Object.entries(snapshot)) assert.deepEqual(sqlite.prepare(`SELECT * FROM ${name}`).all(), rows, name);
});

// ------------------------------------------------------------------------------------------------ summary
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} passed`);
const i = process.argv.indexOf("--json");
if (i > 0) writeFileSync(process.argv[i + 1], JSON.stringify({ suite: "enquiries", results }, null, 1));
process.exit(failed.length ? 1 : 0);
