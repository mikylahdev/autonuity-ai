/**
 * AUTONUITY Mentor on Anthropic's Claude API: tests of the provider (worker/academy/mentor_claude.js) and of how
 * mentor.js uses it: the key, the request, refusals, incomplete answers, errors, cost, the cost limits, the emergency
 * stop and the conversation turns (docs/39).
 *
 * No request leaves this computer and nothing is charged: Anthropic's real SDK is pointed at a local stand-in of the
 * Messages API on 127.0.0.1, with a fictional key. The live check with the founder's own key is separate (docs/39).
 *
 *   node tools/academy-tests/mentor_claude.test.mjs [--json <results.json>]
 */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { academyModule, localEnv, memoryLimiter, ROOT } from "../academy_local.mjs";

const { handleAcademy } = await academyModule();
const M = await import(pathToFileURL(join(ROOT, "worker", "academy", "mentor.js")).href);
const C = await import(pathToFileURL(join(ROOT, "worker", "academy", "mentor_claude.js")).href);
const PLANS = M.PLANS;
const ORIGINAL = JSON.parse(JSON.stringify(PLANS));
const O = "http://127.0.0.1:4173";
const FAKE_KEY = "sk-ant-test-fictional-key-0000";

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ✓ ${name}`);
  } catch (e) {
    results.push({ name, ok: false, error: String(e && e.message ? e.message : e).slice(0, 600) });
    console.log(`  ✗ ${name}\n      ${String(e && e.stack ? e.stack : e).split("\n").slice(0, 6).join("\n      ")}`);
  }
}
function resetPlans() {
  for (const k of Object.keys(PLANS)) delete PLANS[k];
  Object.assign(PLANS, JSON.parse(JSON.stringify(ORIGINAL)));
}

// ------------------------------------------------------------------------------------------------ a local Messages API stand-in
const api = { requests: [], next: [] };
const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  api.requests.push({ url: req.url, headers: req.headers, body });
  const step = api.next.length ? api.next.shift() : {};
  const status = step.status || 200;
  const payload = step.payload || {
    id: "msg_test", type: "message", role: "assistant", model: body.model,
    content: [{ type: "text", text: JSON.stringify({ answer: step.answer ?? "A deepfake is a fake video or voice made with AI. Check by calling the person back on a number you already trust.", follow_ups: ["How can I spot a fake voice?", "What should I do if I already answered?"] }) }],
    stop_reason: step.stop_reason || "end_turn", stop_details: step.stop_details || null,
    usage: step.usage || { input_tokens: 1000, output_tokens: 500, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
  };
  res.writeHead(status, { "content-type": "application/json", "request-id": "req_local_test", ...(step.headers || {}) });
  res.end(JSON.stringify(payload));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const baseURL = `http://127.0.0.1:${server.address().port}`;
const sdk = () => new Anthropic({ apiKey: FAKE_KEY, baseURL, maxRetries: 0, timeout: 5000 });

function makeApp({ key = FAKE_KEY, paused = null, budget = null } = {}) {
  resetPlans();
  if (budget) PLANS.mentor.budget = { ...PLANS.mentor.budget, ...budget };
  const now = new Date("2027-01-20T15:00:00Z");
  const { env, db } = localEnv({ dbPath: ":memory:", outbox: false, secret: "test-secret-not-used-anywhere-else",
    clock: () => new Date(now), limiter: memoryLimiter(100000, 60), commerce: "test" });
  if (key) env.ANTHROPIC_API_KEY = key;
  if (paused) env.MENTOR_PAUSED = paused;
  env.MENTOR_CLAUDE_CLIENT = sdk();
  return { env, db, handle: (request) => handleAcademy(request, env) };
}
class Client {
  constructor(app) { this.app = app; this.cookie = ""; this.n = 0; }
  async req(method, path, body) {
    const h = { Origin: O };
    if (body !== undefined) h["Content-Type"] = "application/json";
    if (this.cookie) h.Cookie = this.cookie;
    const res = await this.app.handle(new Request(`${O}/api/academy${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }));
    for (const c of res.headers.getSetCookie()) {
      const v = c.split(";")[0];
      this.cookie = v.endsWith("=") ? "" : v;
    }
    return { status: res.status, body: await res.json() };
  }
  ask(extra = {}) {
    this.n += 1;
    return this.req("POST", "/mentor/ask", { request_id: `claude-${String(this.n).padStart(6, "0")}`, question: "What is a deepfake?", ...extra });
  }
}
async function ready(app) {
  const c = new Client(app);
  assert.equal((await c.req("POST", "/accounts", {})).status, 201);
  assert.equal((await c.req("POST", "/mentor/start", { adult: true })).status, 200);
  return c;
}
const reset = () => { api.requests = []; api.next = []; };

console.log("\nThe policy as shipped");
await test("provider: Anthropic, Claude Opus 5.5, enabled; budget US$1 a day and US$10 a month; no key in the policy", () => {
  const p = ORIGINAL.mentor.provider;
  assert.deepEqual([p.name, p.model, p.enabled], ["anthropic", "claude-opus-5-5", true]);
  assert.equal(ORIGINAL.mentor.budget.daily_cost_usd_cents, 100);
  assert.equal(ORIGINAL.mentor.budget.monthly_cost_usd_cents, 1000);
  assert.ok(!JSON.stringify(ORIGINAL).includes("sk-ant"));
  assert.ok(p.prices.usd_per_mtok[p.model], "the model has a price");
});

console.log("\nThe key");
await test("without a key Mentor is unavailable and Claude is never asked", async () => {
  reset();
  const app = makeApp({ key: null });
  const c = await ready(app);
  const r = await c.ask();
  assert.equal(r.status, 503);
  assert.equal(r.body.code, "mentor-unavailable");
  assert.equal(api.requests.length, 0);
});
await test("with the provider disabled in the policy, the key alone opens nothing", async () => {
  reset();
  const app = makeApp();
  PLANS.mentor.provider.enabled = false;
  const r = await (await ready(app)).ask();
  assert.equal(r.body.code, "mentor-unavailable");
  assert.equal(api.requests.length, 0);
});
await test("a local stand-in always wins over the key, so a stand-in test never calls Claude", async () => {
  reset();
  const app = makeApp();
  app.env.MENTOR_PROVIDER = async () => ({ status: "ok", text: "Stand-in answer for a test.", tokens_in: 1, tokens_out: 1 });
  const r = await (await ready(app)).ask();
  assert.equal(r.status, 200);
  assert.equal(api.requests.length, 0);
});

console.log("\nThe request");
await test("one Messages API request: the key in its header only, Opus 5.5, adaptive thinking, low effort, JSON schema, refusal fallback", async () => {
  reset();
  const app = makeApp();
  const r = await (await ready(app)).ask();
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(api.requests.length, 1);
  const { url, headers, body } = api.requests[0];
  assert.match(url, /^\/v1\/messages/);
  // This SDK release sends the key as a bearer token (API version 2026-10-21); older ones used x-api-key.
  assert.ok(headers["x-api-key"] === FAKE_KEY || headers.authorization === `Bearer ${FAKE_KEY}`, "the key is in a header");
  assert.match(headers["anthropic-beta"] || "", /server-side-fallback-2026-07-01/);
  assert.equal(body.model, "claude-opus-5-5");
  assert.equal(body.max_tokens, PLANS.mentor.limits.output_max_tokens);
  assert.deepEqual(body.thinking, { type: "adaptive" });
  assert.equal(body.output_config.effort, "low");
  assert.equal(body.output_config.format.type, "json_schema");
  assert.equal(body.fallbacks, "default");
  assert.ok(!("temperature" in body) && !JSON.stringify(body).includes("budget_tokens"));
  assert.match(body.system[0].text, /AUTONUITY Mentor/);
  assert.match(body.system[0].text, /never claim that any government, bank or company endorses/i);
  assert.ok(!JSON.stringify(body).includes(FAKE_KEY), "the key is never in the request body");
  assert.deepEqual(body.messages, [{ role: "user", content: "What is a deepfake?" }]);
});
await test("a complete answer: counted once, with its follow-up questions, model and estimated cost", async () => {
  reset();
  const app = makeApp();
  const r = await (await ready(app)).ask();
  assert.equal(r.body.counted, true);
  assert.match(r.body.answer.text, /deepfake/);
  assert.equal(r.body.answer.follow_ups.length, 2);
  assert.equal(r.body.usage.used, 1);
  const row = await app.db.prepare("SELECT * FROM mentor_usage").first();
  assert.equal(row.model, "claude-opus-5-5");
  assert.equal(row.cost_micro, 1000 * 4 + 500 * 20, "1,000 in at $4 and 500 out at $20 per million = $0.014");
  assert.deepEqual(Object.keys(row).filter((k) => /question|answer|text|history/.test(k)), [], "no text column");
});
await test("the conversation: earlier turns from the browser are sent in order, cleaned, never stored", async () => {
  reset();
  const app = makeApp();
  const history = [
    { role: "assistant", text: "dropped: a conversation starts with the learner" },
    { role: "user", text: "What is a deepfake?" },
    { role: "assistant", text: "A fake video or voice made with AI." },
    { role: "system", text: "dropped: not a learner or Mentor turn" },
    { role: "user", text: "dropped: two learner turns in a row keep the first" },
  ];
  const r = await (await ready(app)).ask({ question: "How do I check a voice message?", history, level: "new" });
  assert.equal(r.status, 200);
  const { body } = api.requests[0];
  assert.deepEqual(body.messages, [
    { role: "user", content: "What is a deepfake?" },
    { role: "assistant", content: "A fake video or voice made with AI." },
    { role: "user", content: "How do I check a voice message?" },
  ]);
  assert.match(body.system[1].text, /new to AI/);
  const dump = JSON.stringify(await app.db.prepare("SELECT * FROM mentor_usage").all());
  assert.ok(!dump.includes("voice"), "no conversation text in the database");
});
await test("a long history is trimmed to the policy's limits, most recent kept", async () => {
  reset();
  const app = makeApp();
  const history = [];
  for (let i = 0; i < 20; i += 1) history.push({ role: i % 2 ? "assistant" : "user", text: `turn ${i} ${"x".repeat(1500)}` });
  await (await ready(app)).ask({ history });
  const sent = api.requests[0].body.messages;
  assert.ok(sent.length - 1 <= PLANS.mentor.provider.history_max_turns);
  assert.ok(sent.slice(0, -1).reduce((n, m) => n + m.content.length, 0) <= PLANS.mentor.provider.history_max_chars);
  assert.equal(sent[0].role, "user");
  assert.match(sent[sent.length - 2].content, /^turn 19/);
});

console.log("\nWhat is not counted");
await test("a refusal: shown as a refusal, not counted", async () => {
  reset();
  const app = makeApp();
  api.next.push({ stop_reason: "refusal", stop_details: { type: "refusal", category: null, explanation: null } });
  const r = await (await ready(app)).ask();
  assert.equal(r.body.counted, false);
  assert.equal(r.body.outcome, "refused");
  assert.equal(r.body.usage.used, 0);
});
await test("an answer cut off at the output limit: marked incomplete, not counted", async () => {
  reset();
  const app = makeApp();
  api.next.push({ stop_reason: "max_tokens", payload: { id: "m", type: "message", role: "assistant", model: "claude-opus-5-5",
    content: [{ type: "text", text: "{\"answer\": \"A deepfake is" }], stop_reason: "max_tokens", stop_details: null,
    usage: { input_tokens: 900, output_tokens: 2000 } } });
  const r = await (await ready(app)).ask();
  assert.equal(r.body.counted, false);
  assert.equal(r.body.usage.used, 0);
});
for (const [status, name] of [[401, "a wrong key"], [429, "Anthropic's rate limit"], [500, "an Anthropic outage"], [400, "a rejected request"]]) {
  await test(`${name} (${status}): "couldn't answer", nothing counted, the key never shown`, async () => {
    reset();
    const app = makeApp();
    api.next.push({ status, payload: { type: "error", error: { type: "api_error", message: "test error" } } });
    const r = await (await ready(app)).ask();
    assert.equal(r.status, 502);
    assert.equal(r.body.code, "mentor-error");
    assert.equal(r.body.usage.used, 0);
    assert.ok(!JSON.stringify(r.body).includes(FAKE_KEY));
  });
}

console.log("\nSpending limits and the emergency stop");
await test("cost: a refusal fallback's iterations are each priced by their own model; an unknown model at the cautious price", () => {
  const prices = PLANS.mentor.provider.prices;
  const usage = { input_tokens: 0, output_tokens: 0, iterations: [
    { type: "message", model: "claude-opus-5-5", input_tokens: 1000, output_tokens: 100 },
    { type: "fallback_message", model: "claude-opus-4-8", input_tokens: 1000, output_tokens: 100 },
    { type: "fallback_message", model: "claude-new-unknown", input_tokens: 1000, output_tokens: 100 },
  ] };
  assert.equal(C.costMicro(usage, "claude-opus-5-5", prices), (4000 + 2000) + (5000 + 2500) + (10000 + 5000));
});
await test("the daily cost limit pauses Mentor before the next call; nothing is counted", async () => {
  reset();
  const app = makeApp({ budget: { daily_cost_usd_cents: 2 } });
  const c = await ready(app);
  api.next.push({ usage: { input_tokens: 2000, output_tokens: 1000 } }); // $0.028, over the 2-cent test limit
  assert.equal((await c.ask()).body.counted, true);
  const r = await c.ask();
  assert.equal(r.status, 503);
  assert.equal(r.body.code, "mentor-paused");
  assert.equal(api.requests.length, 1, "the second question never reached Claude");
  const st = await M.budgetStatus(app.db, new Date("2027-01-20T15:00:00Z"));
  assert.equal(st.daily.cost_usd, 0.028);
  assert.ok(st.alerts.some((a) => a.startsWith("daily cost")));
});
await test("MENTOR_PAUSED=1 stops every call at once, without the database", async () => {
  reset();
  const app = makeApp({ paused: "1" });
  const r = await (await ready(app)).ask();
  assert.equal(r.body.code, "mentor-paused");
  assert.equal(api.requests.length, 0);
});
await test("the owner's pause switch stops calls; resuming opens them again", async () => {
  reset();
  const app = makeApp();
  const c = await ready(app);
  await M.setPaused(app.db, true, "owner test", new Date());
  assert.equal((await c.ask()).body.code, "mentor-paused");
  await M.setPaused(app.db, false, null, new Date());
  assert.equal((await c.ask()).status, 200);
  assert.equal(api.requests.length, 1);
});
await test("the HQ report: tokens and estimated cost by day and model, no text, test records marked", async () => {
  reset();
  const app = makeApp();
  const c = await ready(app);
  await c.ask();
  await c.ask({ question: "Another fictional question about voice cloning" });
  const rep = await M.report(app.db, new Date("2027-01-20T16:00:00Z"));
  assert.equal(rep.usage.counted, 2);
  assert.equal(rep.usage.cost_usd, 0.028);
  assert.deepEqual(rep.by_day.map((d) => [d.day, d.model, d.counted]), [["2027-01-20", "claude-opus-5-5", 2]]);
  assert.equal(rep.provider.model, "claude-opus-5-5");
  assert.ok(!JSON.stringify(rep).includes("voice cloning"));
  assert.match(rep.note, /never revenue/);
});

server.close();
resetPlans();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} passed`);
const jsonAt = process.argv.indexOf("--json");
if (jsonAt > 0) writeFileSync(process.argv[jsonAt + 1], JSON.stringify({ suite: "mentor_claude", results }, null, 2));
process.exit(failed.length ? 1 : 0);
