// Tests for the production form handler, leaving the closed early interest registry, the retired addresses and
// workshop requests (worker/index.js, forms.js, registry.js, enquiries.js; docs/28),
// run in a browser engine with a simulated Cloudflare environment: the email binding, rate limiter, D1 database,
// Turnstile and static files are stand-ins that record what the handler asks of them. Nothing leaves this computer.
// Run with tools/worker-tests/run.py.

import worker from "./worker/index.js";
import { validate, spamSignals, SECURITY_HEADERS, MAX_BODY } from "./worker/forms.js";
import { emailFingerprint, sha256, unsubscribeToken } from "./worker/registry.js";
import schema from "./worker/_schema.json";
import SQL from "./worker/registry_sql.json";
import ENQUIRY_RULES from "./worker/enquiry_rules.json";
// A fictional stand-in for the registry's closed form (tools/fixtures/legacy-registry-form.json), never built into the site.
import LEGACY from "./legacy_registry_form.js";

const ORIGIN = "https://autonuity.ai";
const FORM_FROM = "website@forms.autonuity.ai";
const FORM_TO = "hello@autonuity.ai";
const VISITOR = { name: "Sam Tester", email: "sam.tester@example.test", ip: "203.0.113.7" };
const REFERENCE = /^EAA-[A-HJ-NP-Z2-9]{6}$/;

// ---------------------------------------------------------------- console capture (no personal data in logs)
const logs = [];
for (const level of ["log", "info", "warn", "error", "debug"]) {
  const original = console[level].bind(console);
  console[level] = (...args) => { logs.push(args.map(String).join(" ")); original(...args); };
}

// ---------------------------------------------------------------- stand-ins
const UNSUBSCRIBE_KEY = "test-unsubscribe-key";

// A stand-in for the D1 database. It understands exactly the statements in worker/registry_sql.json (anything else
// fails the test), keeps the three tables in memory, and makes batch() all or nothing, as D1 does. The SQL itself
// is tested against SQLite in tools/test_registry.py.
function makeD1({ fail = null } = {}) {
  const db = { registry: [], wordings: new Map(), log: [], calls: [] };
  const person = ["email", "first_name", "last_name", "country", "affiliation", "interest"];
  function exec(sql, a) {
    db.calls.push(sql);
    if (fail && fail(sql)) throw new Error("D1_ERROR: simulated failure: SQLITE_ERROR");
    switch (sql) {
      case SQL.add_wording:
        if (!db.wordings.has(a[0])) db.wordings.set(a[0], { wording: a[1], first_used: a[2] });
        return [];
      case SQL.add_entry:
        if (db.registry.some((r) => r.ref === a[0])) throw new Error("D1_ERROR: UNIQUE constraint failed: registry.ref: SQLITE_CONSTRAINT");
        db.registry.push({ ref: a[0], created_at: a[1], email: a[2], email_key: a[3], first_name: a[4], last_name: a[5], country: a[6],
          affiliation: a[7], interest: a[8], consent_hash: a[9], page: a[10], review: a[11], withdrawn_at: null });
        return [];
      case SQL.log_given:
        db.log.push({ ref: a[0], email_key: a[1], event: "given", at: a[2], consent_hash: a[3], method: a[4], page: a[5] });
        return [];
      case SQL.find_entry: {
        const entry = db.registry.find((r) => r.ref === a[0]);
        if (!entry) return [];
        return [{ email_key: entry.email_key, active: db.registry.filter((r) => r.email_key === entry.email_key && !r.withdrawn_at).length }];
      }
      case SQL.withdraw:
        for (const r of db.registry) {
          if (r.email_key === a[0] && !r.withdrawn_at) { r.withdrawn_at = a[1]; for (const k of person) r[k] = null; }
        }
        return [];
      case SQL.log_withdrawn:
        db.log.push({ ref: a[0], email_key: a[1], event: "withdrawn", at: a[2], consent_hash: null, method: a[3], page: null });
        return [];
      default:
        throw new Error(`unexpected SQL: ${sql}`);
    }
  }
  function statement(sql, args) {
    for (const value of args) if (value === undefined) throw new Error("D1_TYPE_ERROR: undefined is not a supported value");
    return {
      sql, args,
      bind: (...values) => statement(sql, values),
      run: async () => ({ success: true, results: exec(sql, args) }),
      all: async () => ({ success: true, results: exec(sql, args) }),
      first: async () => exec(sql, args)[0] ?? null,
    };
  }
  const binding = {
    prepare: (sql) => statement(sql, []),
    batch: async (statements) => {
      const saved = structuredClone({ registry: db.registry, wordings: [...db.wordings], log: db.log });
      try {
        return statements.map((s) => ({ success: true, results: exec(s.sql, s.args) }));
      } catch (error) {
        db.registry = saved.registry; db.wordings = new Map(saved.wordings); db.log = saved.log;
        throw error;
      }
    },
  };
  return { db, binding };
}

function makeEnv(overrides = {}) {
  const sent = [];
  const limits = [];
  const assets = [];
  const d1 = makeD1();
  const env = {
    FORM_FROM,
    FORM_TO,
    SITE_PHASE: "public", // the forms as they will work after launch; the private phase is tested on its own below
    INBOX: { send: async (message) => { sent.push(structuredClone(message)); return { messageId: "test-message" }; } },
    FORM_RATE_LIMITER: { limit: async (options) => { limits.push(options); return { success: true }; } },
    ASSETS: { fetch: async (request) => { assets.push(new URL(request.url).pathname); return new Response("static file"); } },
    REGISTRY: d1.binding,
    UNSUBSCRIBE_KEY,
    ...overrides,
  };
  for (const [key, value] of Object.entries(env)) if (value === undefined) delete env[key];
  return { env, sent, limits, assets, d1: d1.db };
}

// A request as Cloudflare would pass it. A standalone Headers object may carry Origin, Referer and Sec-Fetch-Site,
// which the browser's own Request object would refuse to set.
function request(path, { method = "POST", body = "", type = "application/json", headers = {} } = {}) {
  const h = new Headers({ "Origin": ORIGIN, "Sec-Fetch-Site": "same-origin", "CF-Connecting-IP": VISITOR.ip,
    "Referer": `${ORIGIN}/contact/` });
  if (type) h.set("Content-Type", type);
  const text = typeof body === "string" ? body : JSON.stringify(body);
  if (method !== "GET") h.set("Content-Length", String(new TextEncoder().encode(text).length));
  for (const [key, value] of Object.entries(headers)) {
    if (value === null) h.delete(key); else h.set(key, value);
  }
  return { method, url: ORIGIN + path, headers: h, body: method === "GET" ? null : new Response(text).body };
}

async function post(formId, data, options = {}, envOverrides = {}) {
  const ctx = makeEnv(envOverrides);
  const isForm = options.type === "application/x-www-form-urlencoded";
  const body = isForm ? encode(data) : data;
  const response = await worker.fetch(request(`/api/forms/${formId}`, { ...options, body }), ctx.env);
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* HTML or empty */ }
  return { ...ctx, response, status: response.status, text, json };
}

function encode(data) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(data)) {
    for (const item of Array.isArray(value) ? value : [value]) params.append(key, String(item));
  }
  return params.toString();
}

function validData(form, { optIn = true } = {}) {
  const data = { _elapsed: 5000 };
  for (const f of form.fields) {
    if (f.type === "email") data[f.name] = VISITOR.email;
    else if (f.type === "url") data[f.name] = "https://example.test/work";
    else if (f.type === "textarea") data[f.name] = "A short note, written for testing.";
    else if (f.type === "select" || f.type === "radios") data[f.name] = f.options[0];
    else if (f.type === "checkboxes") data[f.name] = f.options.slice(0, Math.max(1, Number(f.min || 0)));
    else if (f.type === "consent") { if (f.required || optIn) data[f.name] = "yes"; }
    else data[f.name] = f.name === "name" ? VISITOR.name : `Test ${f.name.replace(/_/g, " ")}`;
  }
  return data;
}

// ---------------------------------------------------------------- assertions
class Failure extends Error {}
function ok(condition, message) { if (!condition) throw new Failure(message); }
function eq(actual, expected, message) {
  const a = JSON.stringify(sortKeys(actual));
  const b = JSON.stringify(sortKeys(expected));
  if (a !== b) throw new Failure(`${message}\n  expected ${b}\n  received ${a}`);
}
function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((k) => [k, sortKeys(value[k])]));
  return value;
}
function hasSecurityHeaders(response, label) {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    eq(response.headers.get(name), value, `${label}: header ${name}`);
  }
}

// ---------------------------------------------------------------- tests
const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const formIds = Object.keys(schema.forms);

test("private phase: every form is closed, and nothing is stored or emailed", async () => {
  for (const phase of ["private", undefined, "Public"]) {
    for (const id of Object.keys(schema.forms)) {
      const form = schema.forms[id];
      const ctx = makeEnv({ SITE_PHASE: phase });
      const response = await worker.fetch(request(`/api/forms/${id}`, { body: validData(form) }), ctx.env);
      eq(response.status, 503, `${id} (${phase}) status`);
      const body = await response.json();
      eq(body.closed, true, `${id} (${phase}) closed`);
      eq(ctx.sent.length, 0, `${id} (${phase}) nothing emailed`);
      eq(ctx.d1.calls.length, 0, `${id} (${phase}) the database is not touched`);
      eq(ctx.limits.length, 0, `${id} (${phase}) the body is not even read`);
    }
  }
});

test("private phase: a plain form post gets a short page saying the form is not open yet", async () => {
  const id = Object.keys(schema.forms)[0];
  const ctx = makeEnv({ SITE_PHASE: "private" });
  const response = await worker.fetch(request(`/api/forms/${id}`, { body: encode(validData(schema.forms[id])), type: "application/x-www-form-urlencoded" }), ctx.env);
  eq(response.status, 503, "status");
  ok((await response.text()).includes("not open yet"), "says so");
  eq(ctx.sent.length, 0, "nothing emailed");
});

test("the schema has the eight site forms, none of them recording into the closed registry", () => {
  // Notify me (Dec 16, 2026) and the Mentor waitlist (Prompt 03, Dec 18, 2026) joined the six earlier forms.
  eq(formIds.sort(), ["academy-interest", "contact", "contribute", "mentor", "newsletter", "notify", "partnerships",
    "write-for-us"], "form list");
  eq(formIds.filter((id) => schema.forms[id].destination === "registry"), [], "no registry form");
});

// --- routing (worker/index.js)
test("GET on a form address answers 405 and names POST", async () => {
  const { env } = makeEnv();
  const response = await worker.fetch(request("/api/forms/contact", { method: "GET", type: null }), env);
  eq(response.status, 405, "status");
  eq(response.headers.get("Allow"), "POST", "Allow header");
  hasSecurityHeaders(response, "405");
});
test("an unknown form answers 404 in JSON", async () => {
  const r = await post("no-such-form", {});
  eq(r.status, 404, "status");
  eq(r.json, { ok: false, message: "Unknown form." }, "body");
  hasSecurityHeaders(r.response, "404");
});
test("other /api/ addresses answer 404, including a capitalised form name", async () => {
  const { env } = makeEnv();
  for (const path of ["/api", "/api/", "/api/other", "/api/forms/Contact", "/api/forms/contact/extra"]) {
    const response = await worker.fetch(request(path), env);
    eq(response.status, 404, `status for ${path}`);
  }
});
test("a trailing slash on the form address still works", async () => {
  const { env, sent } = makeEnv();
  const response = await worker.fetch(request("/api/forms/contact/", { body: validData(schema.forms.contact) }), env);
  eq(response.status, 200, "status");
  eq(sent.length, 1, "emails sent");
});
test("anything outside /api/ is handed to the static files", async () => {
  const { env, assets } = makeEnv();
  const response = await worker.fetch(request("/about/", { method: "GET", type: null }), env);
  eq(await response.text(), "static file", "body");
  eq(assets, ["/about/"], "asset requests");
});

// --- each form, valid
for (const id of formIds) {
  const form = schema.forms[id];
  test(`${id}: a valid submission is accepted and emailed to the company inbox`, async () => {
    const data = validData(form);
    const r = await post(id, data);
    eq(r.status, 200, "status");
    ok(r.json && r.json.ok === true, "ok is true");
    ok(REFERENCE.test(r.json.reference), `reference format: ${r.json.reference}`);
    const pending = form.destination === "newsletter";
    eq(r.json.title, pending ? "Thank you: request received" : form.success.title, "success title");
    hasSecurityHeaders(r.response, "200");
    eq(r.sent.length, 1, "one email");
    const mail = r.sent[0];
    eq(mail.to, FORM_TO, "to");
    eq(mail.from, { email: FORM_FROM, name: "AUTONUITY website" }, "from");
    eq(mail.replyTo, VISITOR.email, "reply-to is the visitor");
    ok(mail.subject.startsWith(`[${id}] ${r.json.reference}`), `subject: ${mail.subject}`);
    ok(!/[\r\n]/.test(mail.subject), "subject is one line");
    ok(mail.text.includes(`Reference: ${r.json.reference}`), "reference in body");
    for (const field of form.fields) {
      if (field.type === "consent") {
        const wording = schema.consent_texts[field.text].replace(/\*\*/g, "").replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)");
        ok(mail.text.includes(`${field.label || field.name}: ${data[field.name] ? "given" : "not given"}`), `consent line for ${field.name}`);
        if (data[field.name]) ok(mail.text.includes(`Wording shown: "${wording}"`), `consent wording for ${field.name}`);
        continue;
      }
      const value = Array.isArray(data[field.name]) ? data[field.name].join(", ") : String(data[field.name]);
      ok(mail.text.includes(`${field.label || field.name}:\n${value}`), `field ${field.name} in body`);
    }
    const caslConsents = form.fields.filter((f) => f.type === "consent" && f.casl && data[f.name]);
    eq(mail.text.includes("ACTION NEEDED"), caslConsents.length > 0, "ACTION NEEDED note when a newsletter consent is given");
  });
  test(`${id}: an empty submission lists every required field and sends nothing`, async () => {
    const r = await post(id, { _elapsed: 5000 });
    eq(r.status, 400, "status");
    const required = form.fields.filter((f) => f.required).map((f) => f.name).sort();
    eq(Object.keys(r.json.errors).sort(), required, "fields with errors");
    eq(r.sent.length, 0, "no email");
    eq(r.d1.calls.length, 0, "nothing stored");
  });
  test(`${id}: works without JavaScript (form post, then /thanks/)`, async () => {
    const data = validData(form);
    delete data._elapsed;
    const r = await post(id, data, { type: "application/x-www-form-urlencoded" });
    eq(r.status, 303, "status");
    eq(r.response.headers.get("Location"), "/thanks/", "redirect");
    eq(r.sent.length, 1, "one email");
  });
}

// --- the early interest registry (worker/registry.js). It was the Global Summit's list and closed when the summit
// was retired (docs/28): no form records into it, and people already on it can still leave. The entries below are
// fictional, written as the closed form wrote them, to test leaving.
const LINK = /^\/api\/registry\/unsubscribe\?r=(EAA-[A-HJ-NP-Z2-9]{6})&t=([A-Za-z0-9_-]{43})$/;
const LEGACY_WORDING = LEGACY.consent_text.replace(/\*\*/g, "").replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)");
const REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
let seededCount = 0;

function personalDataIn(text) {
  return [VISITOR.email, "Test first name", "Test last name", "Test Lab", "Canada"].filter((v) => text.includes(v));
}
// The unsubscribe address, as the visitor's browser or an email program would ask for it.
function unsubscribeRequest(link, { method = "GET", body = "", headers = {} } = {}) {
  return request(link, { method, body, type: method === "POST" ? "application/x-www-form-urlencoded" : null,
    headers: { Origin: null, "Sec-Fetch-Site": null, Referer: null, ...headers } });
}
/** A fictional entry made before the registry closed, with its consent record, and the link to leave. */
async function seeded(ctx, overrides = {}) {
  let n = (seededCount += 1);
  let code = "";
  for (let i = 0; i < 6; i += 1) { code = REF_ALPHABET[n % 32] + code; n = Math.floor(n / 32); }
  const reference = `EAA-${code}`;
  const email = overrides.email ?? VISITOR.email;
  const [emailKey, consentHash] = await Promise.all([emailFingerprint(email), sha256(LEGACY_WORDING)]);
  const at = "2026-12-01T10:00:00.000Z";
  ctx.d1.registry.push({ ref: reference, created_at: at, email, email_key: emailKey, first_name: "Test first name",
    last_name: "Test last name", country: "Canada", affiliation: "Test Lab", interest: "researcher", consent_hash: consentHash,
    page: "/former-interest-form/", review: "ok", withdrawn_at: null });
  ctx.d1.log.push({ ref: reference, email_key: emailKey, event: "given", at, consent_hash: consentHash, method: "web form",
    page: "/former-interest-form/" });
  return { reference, unsubscribe: `/api/registry/unsubscribe?r=${reference}&t=${await unsubscribeToken(UNSUBSCRIBE_KEY, reference)}` };
}

test("registry closed: a form that names it is refused with 410, and nothing is stored or emailed", async () => {
  schema.forms[LEGACY.form_id] = LEGACY.form;
  try {
    for (const type of ["application/json", "application/x-www-form-urlencoded"]) {
      const data = { first_name: "Sam", last_name: "Tester", email: VISITOR.email, interest: "researcher", consent: "yes", _elapsed: 5000 };
      const r = await post(LEGACY.form_id, data, { type });
      eq(r.status, 410, `status (${type})`);
      if (type === "application/json") eq([r.json.ok, r.json.retired], [false, true], "body");
      else ok(r.text.includes("<h1>Closed</h1>"), "a page saying it is closed");
      eq(r.d1.calls.length, 0, "nothing stored");
      eq(r.sent.length, 0, "nothing emailed");
      hasSecurityHeaders(r.response, `410 (${type})`);
    }
  } finally {
    delete schema.forms[LEGACY.form_id];
  }
});
test("registry closed: the retired form's address is unknown now (404)", async () => {
  const r = await post("summit-interest", { _elapsed: 5000 });
  eq(r.status, 404, "status");
  eq(r.d1.calls.length, 0, "nothing stored");
});

// --- retired addresses (worker/retired.json, docs/28)
test("retired: /summit, /unlock and everything below them answer 410 with the retired page, for every method", async () => {
  const { env, assets } = makeEnv();
  for (const path of ["/summit", "/summit/", "/summit/interest/", "/summit/participate/", "/summit/timeline/",
    "/summit/register", "/summit/index.html", "/summit/?from=old-link", "/unlock", "/unlock/", "/unlock/?code=EXAMPLE"]) {
    for (const method of ["GET", "HEAD", "POST"]) {
      const response = await worker.fetch(request(path, { method, type: method === "POST" ? "application/x-www-form-urlencoded" : null }), env);
      eq(response.status, 410, `${method} ${path}`);
      const text = await response.text();
      if (method === "HEAD") eq(text, "", `HEAD ${path} has no body`);
      else ok(text.includes("This page has been retired") && text.includes('href="/academy/"'), `${method} ${path}: the retired page`);
      eq(response.headers.get("X-Robots-Tag"), "noindex", "never indexed");
      ok((response.headers.get("Content-Security-Policy") || "").includes("default-src 'self'"), "the site's CSP");
      eq(response.headers.get("Location"), null, "no redirect");
    }
  }
  eq(assets, [], "never handed to the static files");
});
test("retired: look-alike addresses are not retired (/summits, /summit-news, /SUMMIT/, /about/summit/)", async () => {
  const { env, assets } = makeEnv();
  for (const path of ["/summits/", "/summit-news/", "/SUMMIT/", "/about/summit/"]) {
    const response = await worker.fetch(request(path, { method: "GET", type: null }), env);
    eq(await response.text(), "static file", path);
  }
  eq(assets.length, 4, "each handed to the static files");
});

// --- unsubscribing
test("unsubscribe: opening the link only shows a page with one button", async () => {
  const ctx = makeEnv();
  const entry = await seeded(ctx);
  const calls = ctx.d1.calls.length;
  const response = await worker.fetch(unsubscribeRequest(entry.unsubscribe), ctx.env);
  const text = await response.text();
  eq(response.status, 200, "status");
  eq(response.headers.get("Referrer-Policy"), "no-referrer", "the token is never sent on");
  ok(text.includes(`<form method="post" action="${entry.unsubscribe.replace("&", "&amp;")}">`), "button posts to the same link");
  ok(text.includes(schema.sender), "sender identified");
  eq(ctx.d1.calls.length, calls, "database untouched");
  eq(ctx.d1.registry[0].withdrawn_at, null, "still on the registry");
});
test("unsubscribe: the button withdraws consent, deletes the details and logs it, once", async () => {
  const ctx = makeEnv();
  const entry = await seeded(ctx);
  const response = await worker.fetch(unsubscribeRequest(entry.unsubscribe, { method: "POST", headers: { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin" } }), ctx.env);
  const text = await response.text();
  eq(response.status, 200, "status");
  ok(text.includes(schema.registry.unsubscribe.done_title), "done page");
  eq(response.headers.get("Referrer-Policy"), "no-referrer", "no Referer");
  const row = ctx.d1.registry[0];
  ok(row.withdrawn_at, "withdrawn");
  eq([row.email, row.first_name, row.last_name, row.country, row.affiliation, row.interest], [null, null, null, null, null, null], "details deleted");
  ok(row.email_key && row.consent_hash, "fingerprint and consent record kept");
  eq(ctx.d1.log.map((l) => [l.event, l.method]), [["given", "web form"], ["withdrawn", "unsubscribe page"]], "consent log");
  const again = await worker.fetch(unsubscribeRequest(entry.unsubscribe, { method: "POST" }), ctx.env);
  eq(again.status, 200, "second time");
  eq(ctx.d1.log.length, 2, "logged once");
});
test("unsubscribe: one-click from an email program (RFC 8058) works cross-site and answers without a redirect", async () => {
  const ctx = makeEnv();
  const entry = await seeded(ctx);
  const response = await worker.fetch(unsubscribeRequest(entry.unsubscribe, { method: "POST", body: "List-Unsubscribe=One-Click",
    headers: { Origin: "https://mail.example", "Sec-Fetch-Site": "cross-site" } }), ctx.env);
  eq(response.status, 200, "status");
  eq(response.headers.get("Location"), null, "no redirect");
  eq(ctx.d1.log[1].method, "one-click unsubscribe", "method");
});
test("unsubscribe: leaving covers every entry for the address, whatever its capitals", async () => {
  const ctx = makeEnv();
  const first = await seeded(ctx);
  await seeded(ctx, { email: "SAM.Tester@Example.TEST" });
  await seeded(ctx, { email: "someone.else@example.test" });
  await worker.fetch(unsubscribeRequest(first.unsubscribe, { method: "POST" }), ctx.env);
  eq(ctx.d1.registry.map((r) => Boolean(r.withdrawn_at)), [true, true, false], "withdrawn entries");
});
test("unsubscribe: someone who left and joined again before the registry closed can leave with any of their links", async () => {
  const ctx = makeEnv();
  const old = await seeded(ctx);
  await worker.fetch(unsubscribeRequest(old.unsubscribe, { method: "POST" }), ctx.env);
  await seeded(ctx);
  eq(ctx.d1.registry.map((r) => Boolean(r.withdrawn_at)), [true, false], "rejoined");
  await worker.fetch(unsubscribeRequest(old.unsubscribe, { method: "POST" }), ctx.env);
  eq(ctx.d1.registry.map((r) => Boolean(r.withdrawn_at)), [true, true], "left again with the old link");
  eq(ctx.d1.log.map((l) => l.event), ["given", "withdrawn", "given", "withdrawn"], "consent log");
});
test("unsubscribe: a forged, altered or malformed link changes nothing (400)", async () => {
  const ctx = makeEnv();
  const entry = await seeded(ctx);
  const [, ref, token] = LINK.exec(entry.unsubscribe);
  const other = ref === "EAA-AAAAAA" ? "EAA-BBBBBB" : "EAA-AAAAAA";
  const flipped = (token[0] === "A" ? "B" : "A") + token.slice(1);
  const calls = ctx.d1.calls.length;
  for (const link of [`/api/registry/unsubscribe?r=${other}&t=${token}`, `/api/registry/unsubscribe?r=${ref}&t=${flipped}`,
    `/api/registry/unsubscribe?r=${ref}&t=${await unsubscribeToken("another-key", ref)}`, `/api/registry/unsubscribe?r=${ref}`,
    `/api/registry/unsubscribe?r=${ref}&t=${token}x`, `/api/registry/unsubscribe?r=<script>&t=${token}`, "/api/registry/unsubscribe"]) {
    for (const method of ["GET", "POST"]) {
      const response = await worker.fetch(unsubscribeRequest(link, { method }), ctx.env);
      eq(response.status, 400, `${method} ${link}`);
      ok(!(await response.text()).includes("<script>"), "escaped");
    }
  }
  eq(ctx.d1.calls.length, calls, "database untouched");
  eq(ctx.d1.registry[0].withdrawn_at, null, "still on the registry");
});
test("unsubscribe: a valid link for an entry that no longer exists answers 404", async () => {
  const ctx = makeEnv();
  const ref = "EAA-ZZZZZZ";
  const response = await worker.fetch(unsubscribeRequest(`/api/registry/unsubscribe?r=${ref}&t=${await unsubscribeToken(UNSUBSCRIBE_KEY, ref)}`, { method: "POST" }), ctx.env);
  eq(response.status, 404, "status");
  ok((await response.text()).includes(schema.registry.unsubscribe.invalid_title), "page");
});
test("unsubscribe: if the database cannot be reached, it says so and logs no personal data (503)", async () => {
  const ctx = makeEnv();
  const entry = await seeded(ctx);
  const before = logs.length;
  const failing = makeD1({ fail: () => true });
  const response = await worker.fetch(unsubscribeRequest(entry.unsubscribe, { method: "POST" }), { ...ctx.env, REGISTRY: failing.binding });
  eq(response.status, 503, "status");
  eq(logs.slice(before).filter((l) => l.startsWith("registry unsubscribe failed")), [`registry unsubscribe failed: ${entry.reference} D1_ERROR`], "log line");
});
test("unsubscribe: without the database or the secret, it says to try later (503)", async () => {
  for (const missing of ["REGISTRY", "UNSUBSCRIBE_KEY"]) {
    const ctx = makeEnv({ [missing]: undefined });
    const ref = "EAA-ABCDEF";
    const response = await worker.fetch(unsubscribeRequest(`/api/registry/unsubscribe?r=${ref}&t=${await unsubscribeToken(UNSUBSCRIBE_KEY, ref)}`), ctx.env);
    eq(response.status, 503, `without ${missing}`);
  }
});
test("unsubscribe: other methods answer 405, and every page carries the security headers", async () => {
  const ctx = makeEnv();
  const entry = await seeded(ctx);
  const put = await worker.fetch(unsubscribeRequest(entry.unsubscribe, { method: "PUT" }), ctx.env);
  eq(put.status, 405, "PUT");
  for (const method of ["GET", "POST"]) {
    const response = await worker.fetch(unsubscribeRequest(entry.unsubscribe, { method }), ctx.env);
    hasSecurityHeaders(new Response(null, { headers: [...response.headers].filter(([k]) => k.toLowerCase() !== "referrer-policy")
      .concat([["Referrer-Policy", SECURITY_HEADERS["Referrer-Policy"]]]) }), `${method} page`);
    eq(response.headers.get("Referrer-Policy"), "no-referrer", `${method} Referrer-Policy`);
  }
});
test("parity: unsubscribe tokens, address fingerprints and the consent fingerprint match the Python registry", async () => {
  const v = await (await fetch("./registry_vectors.json")).json();
  for (const c of v.tokens) eq(await unsubscribeToken(c.secret, c.ref), c.token, `token for ${c.ref} with ${JSON.stringify(c.secret)}`);
  for (const c of v.fingerprints) eq(await emailFingerprint(c.email), c.key, `fingerprint of ${JSON.stringify(c.email)}`);
  eq(LEGACY_WORDING, v.wording.text, "consent wording as stored");
  eq(await sha256(LEGACY_WORDING), v.wording.hash, "consent fingerprint");
});

// --- no-JavaScript errors
test("without JavaScript, errors come back as a page with a safe link back", async () => {
  const r = await post("contact", { name: "<script>alert(1)</script>", email: "nope" },
    { type: "application/x-www-form-urlencoded", headers: { Referer: `${ORIGIN}/contact/?a="><b>` } });
  eq(r.status, 400, "status");
  ok(r.response.headers.get("Content-Type").startsWith("text/html"), "HTML");
  ok(r.text.includes("Please check the form"), "heading");
  ok(r.text.includes("Enter an email address in the format name@example.com."), "email message");
  ok(!r.text.includes("<script>") && !r.text.includes('"><b>'), "everything is escaped");
  ok(r.text.includes(`href="${ORIGIN}/contact/?a=&quot;&gt;&lt;b&gt;"`), "same-site link back, escaped");
  hasSecurityHeaders(r.response, "error page");
});
test("the link back never points to another site", async () => {
  for (const referer of ["https://evil.example/", "javascript:alert(1)", `${ORIGIN}.evil.example/`]) {
    const r = await post("contact", {}, { type: "application/x-www-form-urlencoded", headers: { Referer: referer } });
    ok(r.text.includes('<a href="/">'), `back link for ${referer}`);
  }
});

// --- spam handling: same reply, nothing sent
for (const [label, change] of [
  ["the hidden honeypot field is filled", (d) => { d.website = "https://spam.example"; }],
  ["it was sent in under 2.5 seconds", (d) => { d._elapsed = 400; }],
  ["the timing field is malformed", (d) => { d._elapsed = "soon"; }],
  ["it contains more than five links", (d) => { d.message = Array.from({ length: 6 }, (_, i) => `https://x${i}.example`).join(" "); }],
]) {
  test(`spam: when ${label}, the reply looks normal and nothing is sent`, async () => {
    const data = validData(schema.forms.contact);
    change(data);
    const r = await post("contact", data);
    eq(r.status, 200, "status");
    ok(r.json.ok && REFERENCE.test(r.json.reference), "normal-looking reply");
    eq(r.sent.length, 0, "no email");
  });
}

// --- origin, content type and size
for (const [label, headers, expected] of [
  ["from another site", { Origin: "https://evil.example" }, 403],
  ["marked cross-site", { "Sec-Fetch-Site": "cross-site" }, 403],
  ["marked same-site (a sibling subdomain)", { "Sec-Fetch-Site": "same-site" }, 403],
  ["with no Origin or Sec-Fetch-Site (non-browser client)", { Origin: null, "Sec-Fetch-Site": null }, 200],
  ["typed into the address bar (Sec-Fetch-Site: none)", { Origin: null, "Sec-Fetch-Site": "none" }, 200],
]) {
  test(`a post ${label} answers ${expected}`, async () => {
    const r = await post("contact", validData(schema.forms.contact), { headers });
    eq(r.status, expected, "status");
    eq(r.sent.length, expected === 200 ? 1 : 0, "emails");
  });
}
for (const [label, options, expected] of [
  ["plain text", { type: "text/plain" }, 400],
  ["multipart form data", { type: "multipart/form-data; boundary=x" }, 400],
  ["no content type", { type: null }, 400],
]) {
  test(`a body sent as ${label} answers ${expected}`, async () => {
    const r = await post("contact", validData(schema.forms.contact), options);
    eq(r.status, expected, "status");
    eq(r.sent.length, 0, "no email");
  });
}
test("a JSON list, broken JSON or JSON null answers 400", async () => {
  const { env, sent } = makeEnv();
  for (const body of ["[1,2]", "{not json", "null", "\"text\""]) {
    const response = await worker.fetch(request("/api/forms/contact", { body }), env);
    eq(response.status, 400, `status for ${body}`);
  }
  eq(sent.length, 0, "no email");
});
test("a body declared larger than 64 KB answers 413 before it is read", async () => {
  const r = await post("contact", validData(schema.forms.contact), { headers: { "Content-Length": String(MAX_BODY + 1) } });
  eq(r.status, 413, "status");
});
test("a body larger than 64 KB with no declared length answers 413", async () => {
  const data = validData(schema.forms.contact);
  data.message = "x".repeat(MAX_BODY + 10);
  const r = await post("contact", data, { headers: { "Content-Length": null } });
  eq(r.status, 413, "status");
  eq(r.sent.length, 0, "no email");
});
test("a field longer than its limit is refused with the limit in the message", async () => {
  const data = validData(schema.forms.contact);
  const max = schema.forms.contact.fields.find((f) => f.name === "message").max || 5000;
  data.message = "x".repeat(max + 1);
  const r = await post("contact", data);
  eq(r.status, 400, "status");
  eq(r.json.errors.message, `Please shorten this to ${max} characters or fewer.`, "message");
});

// --- rate limiting
test("the rate limiter is asked per form and visitor", async () => {
  const r = await post("contact", validData(schema.forms.contact));
  eq(r.limits, [{ key: `contact:${VISITOR.ip}` }], "limiter calls");
});
test("over the limit: 429 with a plain message, nothing sent", async () => {
  const r = await post("contact", validData(schema.forms.contact), {}, {
    FORM_RATE_LIMITER: { limit: async () => ({ success: false }) },
  });
  eq(r.status, 429, "status");
  eq(r.json.message, "Too many attempts. Please wait a few minutes.", "message");
  eq(r.sent.length, 0, "no email");
  hasSecurityHeaders(r.response, "429");
});
test("if the rate limiter fails, the form still works and the failure is logged", async () => {
  const before = logs.length;
  const r = await post("contact", validData(schema.forms.contact), {}, {
    FORM_RATE_LIMITER: { limit: async () => { throw new Error("unavailable"); } },
  });
  eq(r.status, 200, "status");
  ok(logs.slice(before).some((line) => line.includes("form rate limiter unavailable: contact")), "logged");
});
test("without a rate limiter binding the form still works", async () => {
  const r = await post("contact", validData(schema.forms.contact), {}, { FORM_RATE_LIMITER: undefined });
  eq(r.status, 200, "status");
});

// --- Turnstile (optional)
async function withFetch(fake, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = fake;
  try { return await fn(); } finally { globalThis.fetch = original; }
}
test("Turnstile on: a post without a token is refused", async () => {
  const r = await post("contact", validData(schema.forms.contact), {}, { TURNSTILE_SECRET: "test-secret" });
  eq(r.status, 400, "status");
  eq(r.json.message, "Please complete the spam check and try again.", "message");
  eq(r.sent.length, 0, "no email");
});
test("Turnstile on: a valid token is checked with Cloudflare, then accepted", async () => {
  const calls = [];
  const r = await withFetch(async (url, init) => {
    calls.push({ url: String(url), secret: init.body.get("secret"), response: init.body.get("response"), ip: init.body.get("remoteip") });
    return new Response(JSON.stringify({ success: true }));
  }, () => post("contact", { ...validData(schema.forms.contact), "cf-turnstile-response": "token-123" }, {}, { TURNSTILE_SECRET: "test-secret" }));
  eq(r.status, 200, "status");
  eq(calls, [{ url: "https://challenges.cloudflare.com/turnstile/v0/siteverify", secret: "test-secret", response: "token-123", ip: VISITOR.ip }], "siteverify call");
});
test("Turnstile on: if Cloudflare cannot be reached, the post is refused rather than let through", async () => {
  const r = await withFetch(async () => { throw new TypeError("network down"); },
    () => post("contact", { ...validData(schema.forms.contact), "cf-turnstile-response": "token-123" }, {}, { TURNSTILE_SECRET: "test-secret" }));
  eq(r.status, 400, "status");
});

// --- delivery
test("if the email cannot be sent: 502, a plain message, and a log line without personal data", async () => {
  const before = logs.length;
  const failing = { send: async () => { const e = new Error(`could not send to ${VISITOR.email}`); e.code = "E_RECIPIENT_NOT_ALLOWED"; throw e; } };
  const r = await post("contact", validData(schema.forms.contact), {}, { INBOX: failing });
  eq(r.status, 502, "status");
  eq(r.json.message, "Sorry, we couldn't send that just now. Please try again later.", "message");
  hasSecurityHeaders(r.response, "502");
  const line = logs.slice(before).find((l) => l.startsWith("form delivery failed"));
  ok(line && /^form delivery failed: contact EAA-[A-Z2-9]{6} E_RECIPIENT_NOT_ALLOWED$/.test(line), `log line: ${line}`);
});
test("newsletter: until a provider is connected, the sign-up is emailed with the consent record", async () => {
  const r = await post("newsletter", validData(schema.forms.newsletter));
  eq(r.status, 200, "status");
  eq(r.json.message, "We will send you an email asking you to confirm. Nothing else is sent until you do.", "message");
  eq(r.sent.length, 1, "one email");
  ok(r.sent[0].text.includes("ACTION NEEDED: no newsletter provider is connected yet."), "action note");
  ok(/Given at \d{4}-\d{2}-\d{2}T[\d:.]+Z on the newsletter form\./.test(r.sent[0].text), "time of consent");
});
test("newsletter: with a provider named but not yet written, the sign-up fails safely (502)", async () => {
  const r = await post("newsletter", validData(schema.forms.newsletter), {}, { NEWSLETTER_PROVIDER: "mailerlite" });
  eq(r.status, 502, "status");
  eq(r.sent.length, 0, "no email");
});
test("an unticked newsletter box is recorded as not given, with no action note", async () => {
  const r = await post("contact", validData(schema.forms.contact, { optIn: false }));
  eq(r.status, 200, "status");
  ok(r.sent[0].text.includes("Newsletter: not given") || /: not given/.test(r.sent[0].text), "not given line");
  ok(!r.sent[0].text.includes("ACTION NEEDED"), "no action note");
});
test("line breaks in a name cannot add email headers", async () => {
  const data = validData(schema.forms.contact);
  data.name = "Sam\r\nBcc: someone@example.test\nX-Test: 1";
  const r = await post("contact", data);
  eq(r.status, 200, "status");
  ok(!/[\r\n]/.test(r.sent[0].subject), `subject: ${JSON.stringify(r.sent[0].subject)}`);
  eq(Object.keys(r.sent[0]).sort(), ["from", "replyTo", "subject", "text", "to"], "only the expected message fields");
});
test("an email address with a line break or angle brackets is refused", async () => {
  for (const email of ["sam@example.test\nBcc: x@example.test", "<sam@example.test>", "sam@example.test, x@example.test"]) {
    const r = await post("contact", { ...validData(schema.forms.contact), email });
    eq(r.status, 400, `status for ${JSON.stringify(email)}`);
    eq(r.sent.length, 0, "no email");
  }
});
test("a long or multi-line Referer stays on one line in the email", async () => {
  const r = await post("contact", validData(schema.forms.contact), { headers: { Referer: `${ORIGIN}/contact/` + "a".repeat(900) } });
  const line = r.sent[0].text.split("\n").find((l) => l.startsWith("Page: "));
  ok(line && line.length <= 506, "short page line");
});

// --- the rules match the Python validator exactly (generator/forms.py)
test("parity: every test case gives the same result as the Python validator", async () => {
  const vectors = await (await fetch("./vectors.json")).json();
  ok(vectors.length > 100, `enough cases (${vectors.length})`);
  const mismatches = [];
  for (const v of vectors) {
    const { clean, errors } = validate(schema.forms[v.form], structuredClone(v.data));
    const spam = spamSignals(structuredClone(v.data));
    const a = JSON.stringify(sortKeys({ clean, errors, spam }));
    const b = JSON.stringify(sortKeys({ clean: v.clean, errors: v.errors, spam: v.spam }));
    if (a !== b) mismatches.push(`${v.form} / ${v.label}\n    python ${b}\n    worker ${a}`);
  }
  ok(mismatches.length === 0, `${mismatches.length} of ${vectors.length} differ:\n  ${mismatches.slice(0, 5).join("\n  ")}`);
});

// --- runs last: nothing personal ever reached the logs
test("no log line contains the visitor's name, email or IP address", () => {
  const leaks = logs.filter((l) => l.includes(VISITOR.email) || l.includes(VISITOR.name) || l.includes(VISITOR.ip) || l.includes("example.test"));
  eq(leaks, [], "log lines with personal data");
  ok(logs.length > 0, "logs were captured");
});

// ---------------------------------------------------------------- workshop requests (worker/enquiries.js; docs/28)
// A stand-in for D1 that understands exactly the statements a request is saved with; anything else fails the test.
// The statements themselves run against SQLite in tools/academy-tests/enquiries.test.mjs.
function makeEnquiryD1() {
  const rows = [];
  const conflicts = [];
  const binding = {
    prepare(sql) {
      const s = sql.replace(/\s+/g, " ").trim();
      return {
        bind(...a) {
          return {
            async first() {
              if (s.startsWith("SELECT id, reference, content_hash FROM workshop_enquiries WHERE idempotency_key = ?")) {
                const r = rows.find((x) => x.idempotency_key === a[0]);
                return r ? { id: r.id, reference: r.reference, content_hash: r.content_hash } : null;
              }
              throw new Error(`unexpected SQL: ${s.slice(0, 80)}`);
            },
            async run() {
              if (s.startsWith("INSERT INTO workshop_enquiries ")) {
                if (rows.some((x) => x.idempotency_key === a[2])) return { meta: { changes: 0 } };
                rows.push({ id: a[0], reference: a[1], idempotency_key: a[2], content_hash: a[3], route: a[5], offer: a[6],
                  version: a[7], payload: a[8], state: a[9], mode: a[10], sync_state: a[11] });
                return { meta: { changes: 1 } };
              }
              if (s.startsWith("INSERT INTO workshop_enquiry_conflicts")) {
                conflicts.push(a);
                return { meta: { changes: 1 } };
              }
              throw new Error(`unexpected SQL: ${s.slice(0, 80)}`);
            },
          };
        },
      };
    },
  };
  return { binding, rows, conflicts };
}

function inDays(n) {
  const d = new Date(Date.now() + n * 86400000);
  return d.toISOString().slice(0, 10);
}

function enquiry(overrides = {}) {
  return { route: "/workshops/seniors/", offer: "residence-90", organization: "Example Residence", contact_name: "Alex Example",
    work_email: "alex@example.org", date_1: inDays(40), headcount: "24", ...overrides };
}

async function postEnquiry(env, data, options = {}) {
  const response = await worker.fetch(request("/api/enquiries", { body: data, ...options }), env, { waitUntil() {} });
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* HTML */ }
  return { status: response.status, json, text, response };
}

test("workshop requests: closed in the private phase, even with a stray local flag; nothing is read or stored", async () => {
  const d1 = makeEnquiryD1();
  const { env, sent } = makeEnv({ SITE_PHASE: "private", ENQUIRY_LOCAL: "1", REGISTRY: d1.binding });
  const r = await postEnquiry(env, enquiry({ idempotency_key: "webkit_key_closed_000001" }));
  eq(r.status, 503, "status");
  eq(r.json.closed, true, "closed");
  eq(d1.rows.length, 0, "rows");
  eq(sent.length, 0, "emails");
  hasSecurityHeaders(r.response, "closed reply");
});

test("workshop requests: GET answers 405 and names POST; nothing lists saved requests", async () => {
  const { env } = makeEnv({ REGISTRY: makeEnquiryD1().binding });
  const response = await worker.fetch(request("/api/enquiries", { method: "GET", type: null }), env, { waitUntil() {} });
  eq(response.status, 405, "status");
  eq(response.headers.get("Allow"), "POST", "Allow");
  const other = await worker.fetch(request("/api/enquiries/list", { method: "GET", type: null }), env, { waitUntil() {} });
  eq(other.status, 404, "no other address under /api/enquiries");
});

test("workshop requests (after launch): retired with the workshops (Prompt 03), every request is refused unsaved", async () => {
  for (const [route, r] of Object.entries(ENQUIRY_RULES.routes)) eq(Object.keys(r.offers), [], `${route}: no offer is open`);
  const d1 = makeEnquiryD1();
  const { env, sent } = makeEnv({ REGISTRY: d1.binding });
  const r = await postEnquiry(env, enquiry({ idempotency_key: "webkit_key_retired_000001" }));
  eq(r.status, 400, "status");
  eq(r.json.errors.offer, ENQUIRY_RULES.messages.offer, "the offer is refused");
  eq(d1.rows.length, 0, "rows");
  eq(sent.length, 0, "emails");
});

// The request code stays because the Headquarters contract does (docs/contracts/README.md). The tests below run it on a
// fictional reopening of the seniors page's January offer, at the version it had before the retirement.
function reopenForTests() {
  ENQUIRY_RULES.routes["/workshops/seniors/"].offers = { "residence-90": "2026-12-16.1" };
}

test("workshop requests (after launch, reopened for the test): saved once with the server's version; three presses give one reference", async () => {
  reopenForTests();
  const d1 = makeEnquiryD1();
  const { env, sent } = makeEnv({ REGISTRY: d1.binding });
  const key = "webkit_key_saved_0000001";
  const replies = [];
  for (let i = 0; i < 3; i += 1) replies.push(await postEnquiry(env, enquiry({ idempotency_key: key })));
  eq(replies.map((r) => r.status), [201, 200, 200], "statuses");
  ok(/^AUT-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(replies[0].json.reference), "reference");
  eq(new Set(replies.map((r) => r.json.reference)).size, 1, "one reference");
  eq(d1.rows.length, 1, "one row");
  eq([d1.rows[0].state, d1.rows[0].mode, d1.rows[0].sync_state], ["saved", "production", "blocked"], "states");
  eq(d1.rows[0].version, ENQUIRY_RULES.routes["/workshops/seniors/"].offers["residence-90"], "the server's version");
  const payload = JSON.parse(d1.rows[0].payload);
  eq(payload.preferred_dates, { timezone: "America/Toronto", options: [{ date: inDays(40), part_of_day: "flexible" }] }, "dates");
  ok(/^enq_[a-z2-7]{26}$/.test(payload.enquiry_id), "opaque id");
  ok(!("local_only" in replies[0].json), "not marked local in production");
  eq(sent.length, 0, "no email is sent for a request");
});

test("workshop requests: Toronto's date decides what 'after today' means; a past date is refused", async () => {
  const d1 = makeEnquiryD1();
  const { env } = makeEnv({ REGISTRY: d1.binding });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const r = await postEnquiry(env, enquiry({ date_1: today, idempotency_key: "webkit_key_today_0000001" }));
  eq(r.status, 400, "status");
  eq(r.json.errors.date_1, ENQUIRY_RULES.messages.date_future, "message");
  eq(d1.rows.length, 0, "nothing saved");
});

// ---------------------------------------------------------------- runner
async function runAll() {
  const results = [];
  for (const t of tests) {
    const started = performance.now();
    try {
      await t.fn();
      results.push({ name: t.name, ok: true, ms: Math.round(performance.now() - started) });
    } catch (error) {
      results.push({ name: t.name, ok: false, error: error instanceof Failure ? error.message : `${error.name}: ${error.message}` });
    }
  }
  const list = document.getElementById("list");
  for (const r of results) {
    const li = document.createElement("li");
    li.className = r.ok ? "pass" : "fail";
    li.textContent = `${r.ok ? "PASS" : "FAIL"}  ${r.name}`;
    if (!r.ok) { const pre = document.createElement("pre"); pre.textContent = r.error; li.append(pre); }
    list.append(li);
  }
  const failed = results.filter((r) => !r.ok).length;
  document.getElementById("summary").textContent = `${results.length - failed} of ${results.length} passed in ${navigator.userAgent.includes("Chrome") ? "Chromium (V8)" : "WebKit (JavaScriptCore)"}.`;
  return results;
}

window.__testsDone = runAll().catch((error) => [{ name: "test runner", ok: false, error: String(error && error.stack || error) }]);
