/**
 * AUTONUITY Academy, local prototype server: answers /api/academy/* on 127.0.0.1 with the production Academy code,
 * and /api/enquiries (workshop requests, docs/28) with the production request code.
 * serve.py starts it and forwards the Academy's requests to it, so the site at http://127.0.0.1:4173 works as one.
 *
 *   node tools/academy_server.mjs [--port 4175] [--origin http://127.0.0.1:4173] [--commerce off|test]
 *
 * Records go to data/academy.sqlite3 (this Mac's user only); certificate emails and receipts go to data/outbox/ and
 * are never sent. Workshop requests are saved in the same database, marked "local": nothing is emailed and nothing
 * is passed to the Headquarters (the owner reads and exports them with tools/enquiries_admin.mjs).
 *
 * Enrolment fees follow content/pricing.json ("test" since Dec 10, 2026); --commerce off shows the free pilot approved
 * on Dec 9, 2026. Payments here are test payments only, against stand-ins for Stripe and PayPal that run inside this
 * server (tools/test_providers.mjs): their pages at /_test-provider/ take no card details, and nothing reaches Stripe
 * or PayPal. The owner's tool reaches the same stand-ins through /_test-provider/relay, from this computer only.
 */
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { academyModule, DATA, localEnv, localSecret, memoryLimiter } from "./academy_local.mjs";
import { TestProviders } from "./test_providers.mjs";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const port = Number(arg("port", 4175));
const origin = arg("origin", "http://127.0.0.1:4173");
const commerce = arg("commerce", null);
// A separate database and outbox for testing (serve.py passes ACADEMY_DB_PATH and ACADEMY_OUTBOX_PATH): data/ stays untouched.
const dbPath = arg("db", process.env.ACADEMY_DB_PATH || undefined);
const outboxPath = arg("outbox", process.env.ACADEMY_OUTBOX_PATH || undefined);
if (commerce && !["off", "test"].includes(commerce)) throw new Error("--commerce is off or test: the local prototype never takes live payments.");
const providers = new TestProviders({ pages: `http://127.0.0.1:${port}/_test-provider`, autoDeliver: true, secret: localSecret() });
const { env } = localEnv({ origin, commerce, providers, dbPath, outbox: outboxPath });
const { handleAcademy, ACADEMY_PATH } = await academyModule();
// Mentor's allowance, tried in a browser on a test port (docs/34): --mentor-test or MENTOR_TEST=1 adds a stand-in that
// answers every question with a fixed sentence saying it is a test stand-in, and a small test budget, in memory only.
// It is never on by default, the founder's preview never has it, and Cloudflare's environment can't hold a provider.
if (process.argv.includes("--mentor-test") || process.env.MENTOR_TEST === "1") {
  const { PLANS } = await import("../worker/academy/mentor.js");
  PLANS.mentor.budget = { ...PLANS.mentor.budget, daily_requests: 500, monthly_requests: 2000, daily_tokens: 200000, monthly_tokens: 800000,
    daily_cost_usd_cents: 100000, monthly_cost_usd_cents: 1000000 };
  env.MENTOR_PROVIDER = async ({ question }) => ({ status: "ok", tokens_in: Math.ceil(question.length / 4), tokens_out: 30,
    text: "Test stand-in, not Mentor: this fixed sentence checks the allowance only. No AI service was asked." });
  console.log("Mentor test stand-in ON: fixed test replies, test budget in memory. Not for the founder's preview.");
}
// Mentor on Anthropic's Claude API (docs/39): the key comes from this server's environment (ANTHROPIC_API_KEY) or this
// Mac's login Keychain (tools/mentor_key.sh set), never from a file in the website folder. Read once at start-up and
// held in memory only; never printed. --no-mentor-key (or MENTOR_KEY=off) starts without it, and the stand-in above
// always wins, so a stand-in test never calls Claude. MENTOR_PAUSED=1 is the emergency stop that needs no database.
if (!env.MENTOR_PROVIDER && !process.argv.includes("--no-mentor-key") && process.env.MENTOR_KEY !== "off") {
  let key = (process.env.ANTHROPIC_API_KEY || "").trim();
  if (!key && process.platform === "darwin") {
    try {
      const { execFileSync } = await import("node:child_process");
      key = execFileSync("/usr/bin/security", ["find-generic-password", "-s", "autonuity-mentor-anthropic", "-w"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }).trim();
    } catch {
      key = "";
    }
  }
  if (key) {
    env.ANTHROPIC_API_KEY = key;
    if (process.env.MENTOR_PAUSED === "1") env.MENTOR_PAUSED = "1";
    console.log(`Mentor: Claude key found (held in memory only). Mentor answers within its spending limits${env.MENTOR_PAUSED === "1" ? ", but MENTOR_PAUSED=1 keeps it paused" : ""}.`);
  } else {
    console.log("Mentor: no Claude key (tools/mentor_key.sh set). Mentor stays unavailable here.");
  }
}
// Mentor: Show Me How, tried in a browser on a test port (docs/36): --tutorial-test (or TUTORIAL_TEST=1) attaches the local render worker,
// a private file store beside the scratch database, and a test-only video allowance (3 a month) and render budget, in
// memory. It needs its own --db (so data/ is never touched), it is never on by default, and the founder's preview
// never has it. Cloudflare's environment can't hold a renderer.
if (process.argv.includes("--tutorial-test") || process.env.TUTORIAL_TEST === "1") {
  if (!dbPath || dbPath.startsWith(join(DATA))) throw new Error("--tutorial-test needs its own --db outside data/ (a scratch database).");
  const { localStore, startWorker, ensureRenderer } = await import("./tutorial_worker.mjs");
  ensureRenderer();
  env.TUTORIAL_RENDER = "local";
  env.TUTORIAL_STORE = localStore(join(dirname(dbPath), "tutorial-store"));
  // Fictional test values only: the real limits and budget are unset until the founder sets them (HQ plan_policy 2027.8-1).
  env.TUTORIAL_TEST_POLICY = { allowance: 3, budget: { daily_jobs: 50, monthly_jobs: 200 },
    limits: { max_video_seconds: 240, render_timeout_seconds: 300, max_attempts: 2, jobs_per_account_per_day: 3,
      concurrent_jobs_per_account: 1, concurrent_jobs_total: 2 } };
  startWorker(env);
  console.log(`Show Me How test mode ON: local renderer, test allowance 3 videos a month and fictional test limits, files in ${env.TUTORIAL_STORE.dir}.`);
}
providers.connect((request) => handleAcademy(request, env), origin);
const { handleEnquiry, ENQUIRY_PATH } = await import("../worker/enquiries.js");
// Local mode: saved on this computer only. No Headquarters address or secret is given, so nothing is ever passed on.
const enquiryEnv = { SITE_PHASE: "private", ENQUIRY_LOCAL: "1", ENQUIRY_DB: env.ACADEMY_DB, ENQUIRY_LIMITER: memoryLimiter(5, 60) };
const background = { waitUntil: (job) => Promise.resolve(job).catch(() => {}) };

async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 1024 * 1024) throw new Error("too large");
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

function send(res, status, headers, payload) {
  res.writeHead(status, headers);
  res.end(payload);
}

/** The stand-ins' payment pages, and the owner's tool's way to the stand-ins. */
async function testProvider(req, res, path) {
  const raw = await body(req);
  if (path === "/relay") {
    // From this computer's owner's tool only: JSON (which a web page can't send here without a preflight this server
    // never answers), no browser Origin, and the stand-ins still check the test credentials in each request.
    if (req.method !== "POST" || req.headers.origin || !String(req.headers["content-type"] || "").startsWith("application/json")) {
      return send(res, 403, { "Content-Type": "text/plain" }, "Forbidden");
    }
    let r;
    try {
      const q = JSON.parse(raw.toString("utf8"));
      r = await providers.fetch(String(q.url), { method: q.method, headers: q.headers || {}, body: q.body });
    } catch (e) {
      return send(res, 400, { "Content-Type": "application/json" }, JSON.stringify({ error: String(e.message || e) }));
    }
    return send(res, 200, { "Content-Type": "application/json" }, JSON.stringify({ status: r.status, body: await r.text() }));
  }
  const form = Object.fromEntries(new URLSearchParams(raw.toString("utf8")));
  const page = await providers.page(req.method, path, form);
  return send(res, page.status, page.headers, page.body);
}

const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, "http://127.0.0.1").pathname;
    if (path.startsWith("/_test-provider/")) return await testProvider(req, res, path.slice("/_test-provider".length));
    const enquiry = path === ENQUIRY_PATH || path === `${ENQUIRY_PATH}/`;
    if (!enquiry && !req.url.startsWith(ACADEMY_PATH)) return send(res, 404, { "Content-Type": "text/plain" }, "Not found");
    const raw = await body(req);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (Array.isArray(v)) v.forEach((x) => headers.append(k, x));
      else if (typeof v === "string") headers.set(k, v);
    }
    headers.set("CF-Connecting-IP", String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "local"));
    const host = req.headers["x-forwarded-host"] || new URL(origin).host;
    const request = new Request(`http://${host}${req.url}`, {
      method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : raw,
    });
    const response = enquiry ? await handleEnquiry(request, enquiryEnv, background) : await handleAcademy(request, env);
    const out = {};
    response.headers.forEach((v, k) => { if (k !== "set-cookie") out[k] = v; });
    const cookies = response.headers.getSetCookie();
    if (cookies.length) out["set-cookie"] = cookies;
    send(res, response.status, out, Buffer.from(await response.arrayBuffer()));
  } catch (e) {
    console.error(e);
    send(res, 500, { "Content-Type": "application/json" }, JSON.stringify({ ok: false, message: "The local Academy server failed." }));
  }
});
server.listen(port, "127.0.0.1", () => {
  console.log(`AUTONUITY Academy (local prototype) on http://127.0.0.1:${port}${ACADEMY_PATH}/ for ${origin}`);
  console.log(`Enrolment fees: ${env.ACADEMY_COMMERCE || "as in content/pricing.json"}; test payments only, against stand-ins for Stripe and PayPal at http://127.0.0.1:${port}/_test-provider/`);
});
