/**
 * AUTONUITY Mentor: the monthly allowance, usage, plan entitlements and the spending guard (founder directive
 * "Subscriptions & usage implementation", Fri Dec 18, 2026; docs/34).
 *
 * STATUS: tested locally (tools/academy-tests/mentor.test.mjs, mentor_claude.test.mjs), never deployed. Since Dec 18,
 * 2026 the provider is Anthropic's Claude API (worker/academy/mentor_claude.js; founder's approval for implementation
 * and private testing, docs/39). It answers only when the server's environment holds ANTHROPIC_API_KEY, plans.json's
 * mentor.provider is enabled, every budget value is set and nothing paused Mentor (the owner's switch in the database,
 * or MENTOR_PAUSED=1 in the environment, the emergency stop that needs no database). The local tests can still put a
 * stand-in function in MENTOR_PROVIDER (ACADEMY_LOCAL only); it always wins over the key, so a test never calls Claude.
 *
 * Rules (every number comes from plans.json, which the build writes from content/plans.json):
 *  - Only a signed-in account whose holder confirmed they are 18 or older uses Mentor. Seats (institution learners)
 *    and signed-out visitors get the preview only.
 *  - Allowance periods are account-monthly: anchored on the date the account first becomes eligible (the holder
 *    confirms they are 18 or older), renewing at 00:00 in plans.json's zone (America/Toronto, the convention shared
 *    with the HQ) on that day each month, or the month's last day when it has no such day. Periods are counted from
 *    the anchor, so a short month never shifts the later ones. Nothing rolls over.
 *  - A request is reserved before the AI is asked, in one conditional INSERT, so simultaneous requests can never take
 *    more than the allowance. It is then settled: counted (a complete, substantive answer, or a regeneration the
 *    learner asked for) or released (failed, timed out, refused for safety alone, interrupted or partial, or not
 *    substantive). A reservation left unsettled for reservation_minutes stops counting.
 *  - The browser sends a request_id; the same id never counts twice and never asks the AI twice.
 *  - The internal budget (daily and monthly requests and tokens) and a per-account daily request limit apply to every
 *    provider call, counted or not. While any budget value is null, or the owner paused Mentor, no AI call is made.
 *  - No question or answer is stored: only counts, states, token numbers and times.
 *  - Paid plans come only from entitlements: a subscription that a signed provider event confirmed, a sponsored
 *    membership (AUTONUITY Access) or an institution's seat. A browser's own counter or state never grants anything.
 */
import PLANS from "./plans.json";
import { HttpError, all, first, iso, newId, run } from "./util.js";
import { commerceMode, paymentsAllowed, providersReady, ProviderError, stripeApi } from "./payments.js";
import { claudeProvider } from "./mentor_claude.js";

export { PLANS };
const ACTIVE = ["active", "trialing", "past_due"];
const PAID_ORDER = ["free", "individual", "household", "enterprise"];
const PROVIDER_TIMEOUT_MS = 30000;
// Days a paid subscription keeps access after its period end when the renewal event is late (failed or slow webhooks).
const RENEWAL_GRACE_DAYS = 3;

export function planById(id) {
  return PLANS.plans.find((p) => p.id === id) || null;
}

function freePlan() {
  return planById("free");
}

// ------------------------------------------------------------------------------------------------ periods
// The reset convention shared with the HQ (plan_policy 2027.7-1, proposed): midnight in plans.json's zone
// (America/Toronto) on the anchor day of each month, or the month's last day when it has no such day.
const ZONE = PLANS.mentor.zone || "America/Toronto";
const DAY_PARTS = new Map();

function zoneParts(date, zone = ZONE) {
  let f = DAY_PARTS.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit" });
    DAY_PARTS.set(zone, f);
  }
  const v = Object.fromEntries(f.formatToParts(date).filter((x) => x.type !== "literal").map((x) => [x.type, Number(x.value)]));
  return { y: v.year, m: v.month - 1, d: v.day, h: v.hour, min: v.minute, s: v.second };
}

function zoneOffset(date, zone = ZONE) {
  const p = zoneParts(date, zone);
  return Date.UTC(p.y, p.m, p.d, p.h, p.min, p.s) - Math.floor(date.getTime() / 1000) * 1000;
}

/** The instant of 00:00 in the zone on a calendar date (month may overflow; the day is clamped to the month). */
function zoneMidnight(y, m, d, zone = ZONE) {
  const yy = y + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  const day = Math.min(d, new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate());
  const guess = Date.UTC(yy, mm, day);
  let t = guess - zoneOffset(new Date(guess), zone);
  const again = guess - zoneOffset(new Date(t), zone);
  if (again !== t) t = again;
  return new Date(t);
}

/** The allowance period containing `now`, for an account whose allowance started at `anchorIso`. */
export function periodOf(anchorIso, now) {
  const a = zoneParts(new Date(anchorIso));
  const at = (k) => zoneMidnight(a.y, a.m + k, a.d);
  if (now < at(0)) return { start: at(0), end: at(1) };
  const n = zoneParts(now);
  let k = Math.max(0, (n.y - a.y) * 12 + n.m - a.m);
  while (k > 0 && at(k) > now) k -= 1;
  while (at(k + 1) <= now) k += 1;
  return { start: at(k), end: at(k + 1) };
}

// ------------------------------------------------------------------------------------------------ availability
const BUDGET_KEYS = ["daily_requests", "monthly_requests", "daily_tokens", "monthly_tokens", "daily_cost_usd_cents", "monthly_cost_usd_cents"];
const providers = new WeakMap();

/** The provider function for this environment, or null: a local stand-in first, then Claude when its key is set. */
export function provider(env) {
  if (env.ACADEMY_LOCAL === "1" && typeof env.MENTOR_PROVIDER === "function") return env.MENTOR_PROVIDER;
  const cfg = PLANS.mentor.provider;
  const key = typeof env.ANTHROPIC_API_KEY === "string" ? env.ANTHROPIC_API_KEY.trim() : "";
  if (!cfg || cfg.enabled !== true || cfg.name !== "anthropic" || !key) return null;
  if (!providers.has(env)) providers.set(env, claudeProvider(key, cfg, env.MENTOR_CLAUDE_CLIENT || null));
  return providers.get(env);
}

function budgetSet() {
  const b = PLANS.mentor.budget || {};
  return BUDGET_KEYS.every((k) => Number.isInteger(b[k]) && b[k] > 0);
}

async function control(db) {
  return (await first(db, "SELECT paused, reason, changed_at FROM mentor_control WHERE id = 1")) || { paused: 0 };
}

/** Why Mentor can't answer right now, or null when it can. Never counts against anyone's allowance. */
async function unavailable(ctx) {
  if (!provider(ctx.env)) {
    return { code: "mentor-unavailable", message: "Mentor isn’t open yet. You can still use the free scam check, the free simulation and the library, and join the waitlist." };
  }
  if (!budgetSet()) {
    return { code: "mentor-paused", message: "Mentor is paused while its spending limits are set. Nothing was counted. Free learning is still open." };
  }
  const c = await control(ctx.db);
  if (c.paused || ctx.env.MENTOR_PAUSED === "1") {
    return { code: "mentor-paused", message: "Mentor is paused for the moment. Nothing was counted. Free learning is still open." };
  }
  return null;
}

// ------------------------------------------------------------------------------------------------ entitlements
/** The plan an account holds now: its best active entitlement, or Free. */
export async function planFor(db, accountId, now) {
  const graceCut = iso(new Date(now.getTime() - RENEWAL_GRACE_DAYS * 86400000));
  const rows = await all(db, `SELECT * FROM mentor_entitlements WHERE account_id = ? AND status IN ('active', 'trialing', 'past_due')
    AND (current_period_end IS NULL OR current_period_end > ?)`, accountId, graceCut);
  let best = { plan: freePlan(), entitlement: null };
  for (const r of rows) {
    const p = planById(r.plan_id);
    if (!p) continue;
    // A sponsored or institutional entitlement ends at its own date, with no renewal grace.
    if (r.source !== "subscription" && r.current_period_end && r.current_period_end <= iso(now)) continue;
    if (PAID_ORDER.indexOf(p.id) > PAID_ORDER.indexOf(best.plan.id)) best = { plan: p, entitlement: r };
  }
  return best;
}

function allowanceOf(plan) {
  if (Number.isInteger(plan.mentor_allowance)) return { allowance: plan.mentor_allowance, pending: false };
  // A paid plan whose allowance is not approved yet gives the Free allowance, and says so. It can't be sold either.
  return { allowance: freePlan().mentor_allowance, pending: true };
}

function upgradeOffer(ctx, plan) {
  const target = planById("individual");
  const reasons = [];
  if (!target) reasons.push("no-plan");
  else {
    if (!(target.approvals && target.approvals.sale === true)) reasons.push("not-approved");
    if (!Number.isInteger(target.mentor_allowance)) reasons.push("allowance-not-set");
    if (target.gate) reasons.push("gated");
  }
  if (!paymentsAllowed(ctx.env) || !providersReady(ctx.env).stripe) reasons.push("checkout-not-live");
  if (plan.id !== "free") reasons.push("already-paid");
  const price = target && target.price_minor ? `$${(target.price_minor / 100).toFixed(2)}/month` : null;
  return { available: reasons.length === 0, plan: "individual", price_text: price, reasons,
    test: commerceMode(ctx.env) !== "live",
    allowance: target && Number.isInteger(target.mentor_allowance) ? target.mentor_allowance : null };
}

// ------------------------------------------------------------------------------------------------ usage
async function mentorAccount(db, accountId) {
  return first(db, "SELECT * FROM mentor_accounts WHERE account_id = ?", accountId);
}

function reservationCut(now) {
  return iso(new Date(now.getTime() - PLANS.mentor.reservation_minutes * 60000));
}

async function usedIn(db, accountId, periodStart, now) {
  return (await first(db, `SELECT COUNT(*) AS n FROM mentor_usage WHERE account_id = ? AND period_start = ?
    AND (state = 'counted' OR (state = 'reserved' AND created_at > ?))`, accountId, periodStart, reservationCut(now))).n;
}

/** What the learner sees: plan, allowance, used, remaining, the warning and exhaustion states and the exact reset. */
export async function usageView(ctx, accountId) {
  const ma = await mentorAccount(ctx.db, accountId);
  const { plan, entitlement } = await planFor(ctx.db, accountId, ctx.now);
  const { allowance, pending } = allowanceOf(plan);
  const why = await unavailable(ctx);
  const base = { plan: plan.id, plan_name: plan.name, allowance, allowance_pending: pending, rollover: false,
    available: !why, unavailable: why, keeps_after_allowance: freePlan().keeps_after_allowance || [],
    policy_version: PLANS.version };
  if (!ma) return { ...base, started: false, used: 0, remaining: allowance, warning: false, exhausted: false, resets_at: null };
  const period = periodOf(ma.anchor_at, ctx.now);
  const used = await usedIn(ctx.db, accountId, iso(period.start), ctx.now);
  const remaining = Math.max(0, allowance - used);
  const view = { ...base, started: true, used, remaining, period_start: iso(period.start), resets_at: iso(period.end),
    warning: used >= PLANS.mentor.warning_after && remaining > 0, exhausted: remaining === 0,
    entitlement: entitlement ? { source: entitlement.source, status: entitlement.status,
      cancel_at_period_end: Boolean(entitlement.cancel_at_period_end), current_period_end: entitlement.current_period_end } : null };
  if (view.exhausted) view.upgrade = upgradeOffer(ctx, plan);
  return view;
}

async function bump(ctx, event, planId) {
  await run(ctx.db, `INSERT INTO mentor_daily (day, event, plan_id, test, n) VALUES (?, ?, ?, ?, 1)
    ON CONFLICT (day, event, plan_id, test) DO UPDATE SET n = n + 1`, iso(ctx.now).slice(0, 10), event, planId,
  commerceMode(ctx.env) === "live" && ctx.env.ACADEMY_LOCAL !== "1" ? 0 : 1);
}

/** Takes one request from the daily and monthly budgets, or refuses (and pauses Mentor when a budget is used up). */
async function takeBudget(ctx) {
  const b = PLANS.mentor.budget;
  const day = `d:${iso(ctx.now).slice(0, 10)}`;
  const month = `m:${iso(ctx.now).slice(0, 7)}`;
  for (const [period, req, tok, cents] of [[day, b.daily_requests, b.daily_tokens, b.daily_cost_usd_cents],
    [month, b.monthly_requests, b.monthly_tokens, b.monthly_cost_usd_cents]]) {
    await run(ctx.db, "INSERT OR IGNORE INTO mentor_spend (period, requests, tokens) VALUES (?, 0, 0)", period);
    const s = await first(ctx.db, "SELECT requests, tokens, cost_micro FROM mentor_spend WHERE period = ?", period);
    if (s.requests >= req || s.tokens >= tok || s.cost_micro >= cents * 10000) {
      return { ok: false, scope: period.startsWith("d:") ? "daily" : "monthly" };
    }
  }
  // Both checked: take one request from each (conditional, so two requests at the edge can't both pass).
  const d = await run(ctx.db, "UPDATE mentor_spend SET requests = requests + 1 WHERE period = ? AND requests < ?", day, b.daily_requests);
  if (!d.meta.changes) return { ok: false, scope: "daily" };
  const m = await run(ctx.db, "UPDATE mentor_spend SET requests = requests + 1 WHERE period = ? AND requests < ?", month, b.monthly_requests);
  if (!m.meta.changes) {
    await run(ctx.db, "UPDATE mentor_spend SET requests = requests - 1 WHERE period = ?", day);
    return { ok: false, scope: "monthly" };
  }
  return { ok: true, day, month };
}

async function addTokens(ctx, spent, tokens, costMicro = 0) {
  if (!tokens && !costMicro) return;
  await run(ctx.db, "UPDATE mentor_spend SET tokens = tokens + ?, cost_micro = cost_micro + ? WHERE period IN (?, ?)",
    tokens, costMicro, spent.day, spent.month);
}

/** Budget alerts for the owner's report and the HQ: each budget's use as a share of its limit. */
export async function budgetStatus(db, now) {
  const b = PLANS.mentor.budget;
  const rows = Object.fromEntries((await all(db, "SELECT * FROM mentor_spend WHERE period IN (?, ?)",
    `d:${iso(now).slice(0, 10)}`, `m:${iso(now).slice(0, 7)}`)).map((r) => [r.period.slice(0, 1), r]));
  const share = (used, limit) => (Number.isInteger(limit) && limit > 0 ? Math.round((used / limit) * 100) : null);
  const d = rows.d || { requests: 0, tokens: 0, cost_micro: 0 };
  const m = rows.m || { requests: 0, tokens: 0, cost_micro: 0 };
  const usd = (micro) => Math.round((micro || 0) / 100) / 10000;
  const out = { set: budgetSet(), alert_at_percent: b.alert_at_percent,
    daily: { requests: d.requests, tokens: d.tokens, cost_usd: usd(d.cost_micro), requests_pct: share(d.requests, b.daily_requests),
      tokens_pct: share(d.tokens, b.daily_tokens), cost_pct: share((d.cost_micro || 0) / 10000, b.daily_cost_usd_cents) },
    monthly: { requests: m.requests, tokens: m.tokens, cost_usd: usd(m.cost_micro), requests_pct: share(m.requests, b.monthly_requests),
      tokens_pct: share(m.tokens, b.monthly_tokens), cost_pct: share((m.cost_micro || 0) / 10000, b.monthly_cost_usd_cents) } };
  out.alerts = [];
  for (const scope of ["daily", "monthly"]) {
    for (const k of ["requests_pct", "tokens_pct", "cost_pct"]) {
      const v = out[scope][k];
      if (v !== null && v >= b.alert_at_percent) out.alerts.push(`${scope} ${k.replace("_pct", "")} at ${v}%`);
    }
  }
  return out;
}

async function callProvider(ctx, fn, input) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(() => fn(input)),
      new Promise((resolve) => { timer = setTimeout(() => resolve({ status: "error", reason: "timeout" }), PROVIDER_TIMEOUT_MS); }),
    ]);
  } catch {
    return { status: "error", reason: "exception" };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The earlier turns of this conversation, as the learner's own browser kept them (the server stores none). Only
 * alternating user and assistant turns, at most provider.history_max_turns and history_max_chars in all, most recent
 * kept; anything else is dropped. They give Mentor context; they never change what is counted.
 */
function cleanHistory(value) {
  const cfg = PLANS.mentor.provider || {};
  const maxTurns = Number.isInteger(cfg.history_max_turns) ? cfg.history_max_turns : 0;
  const maxChars = Number.isInteger(cfg.history_max_chars) ? cfg.history_max_chars : 0;
  if (!Array.isArray(value) || !maxTurns || !maxChars) return [];
  const turns = value.filter((t) => t && (t.role === "user" || t.role === "assistant") && typeof t.text === "string" && t.text.trim())
    .map((t) => ({ role: t.role, text: t.text.trim().slice(0, 4000) })).slice(-maxTurns);
  let chars = 0;
  const kept = [];
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    chars += turns[i].text.length;
    if (chars > maxChars) break;
    kept.unshift(turns[i]);
  }
  while (kept.length && kept[0].role !== "user") kept.shift();
  // Strict alternation, ending with an assistant turn (the new question follows as the user's turn).
  const out = [];
  for (const t of kept) if (!out.length || out[out.length - 1].role !== t.role) out.push(t);
  while (out.length && out[out.length - 1].role !== "assistant") out.pop();
  return out;
}

function cleanRequestId(value) {
  const id = String(value || "");
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) throw new HttpError(400, "bad-request-id", "Each question needs its own request id.");
  return id;
}

// ------------------------------------------------------------------------------------------------ routes
export function mentorRoutes(on, h) {
  on("GET", "/mentor/usage", async (ctx) => {
    if (!ctx.principal || ctx.principal.kind !== "account") {
      const why = await unavailable(ctx);
      return { body: { usage: { signed_in: false, available: !why, unavailable: why, allowance: freePlan().mentor_allowance,
        policy_version: PLANS.version } } };
    }
    return { body: { usage: { signed_in: true, ...(await usageView(ctx, ctx.principal.id)) } } };
  });

  // Starts Mentor for an account: the holder confirms they are 18 or older, and the first allowance period begins.
  on("POST", "/mentor/start", async (ctx, _, body) => {
    const p = h.need(ctx, "account");
    if (body.adult !== true) throw new HttpError(400, "adults-only", "Mentor is for adults 18 and older. Please confirm your age to continue.");
    await run(ctx.db, `INSERT OR IGNORE INTO mentor_accounts (account_id, anchor_at, adult_confirmed_at, created_at)
      VALUES (?, ?, ?, ?)`, p.id, iso(ctx.now), iso(ctx.now), iso(ctx.now));
    await h.audit(ctx, "mentor.start", p.id);
    return { body: { usage: { signed_in: true, ...(await usageView(ctx, p.id)) } } };
  });

  on("POST", "/mentor/ask", async (ctx, _, body) => {
    const p = h.need(ctx, "account");
    const requestId = cleanRequestId(body.request_id);
    const question = typeof body.question === "string" ? body.question.trim() : "";
    const limits = PLANS.mentor.limits;
    if (!question) throw new HttpError(400, "empty", "Please type a question.");
    if ([...question].length > limits.question_max_chars) {
      throw new HttpError(400, "too-long", `Please keep your question under ${limits.question_max_chars} characters.`);
    }
    const kind = body.regenerate === true ? "regeneration" : "answer";
    const history = cleanHistory(body.history);
    const level = ["new", "some", "confident"].includes(body.level) ? body.level : null;
    const ma = await mentorAccount(ctx.db, p.id);
    if (!ma) throw new HttpError(409, "not-started", "Please confirm you are 18 or older to start Mentor.");
    if (await h.limited(ctx, "mentor")) throw new HttpError(429, "slow-down", "Too many questions from this connection. Please wait a minute.");

    // The same request id is answered once: a repeat never counts and never asks the AI again.
    const prior = await first(ctx.db, "SELECT * FROM mentor_usage WHERE account_id = ? AND request_id = ?", p.id, requestId);
    if (prior) {
      if (prior.state === "reserved" && prior.created_at > reservationCut(ctx.now)) {
        throw new HttpError(409, "in-progress", "That question is still being answered.");
      }
      return { body: { duplicate: true, counted: false, outcome: prior.outcome, usage: await usageView(ctx, p.id) } };
    }

    const why = await unavailable(ctx);
    if (why) throw new HttpError(503, why.code, why.message, { usage: await usageView(ctx, p.id) });

    const dayStart = `${iso(ctx.now).slice(0, 10)}T00:00:00.000Z`;
    const today = (await first(ctx.db, "SELECT COUNT(*) AS n FROM mentor_usage WHERE account_id = ? AND created_at >= ?", p.id, dayStart)).n;
    if (today >= limits.requests_per_account_per_day) {
      throw new HttpError(429, "daily-limit", "You’ve reached today’s limit of Mentor requests. Please try again tomorrow. Nothing was counted.");
    }

    const { plan } = await planFor(ctx.db, p.id, ctx.now);
    const { allowance } = allowanceOf(plan);
    const period = periodOf(ma.anchor_at, ctx.now);
    const periodStart = iso(period.start);
    const id = newId("mu");
    // The reservation: one statement, so simultaneous requests can never take more than the allowance.
    const res = await run(ctx.db, `INSERT OR IGNORE INTO mentor_usage (id, account_id, request_id, period_start, plan_id, kind, state, created_at)
      SELECT ?, ?, ?, ?, ?, ?, 'reserved', ? WHERE (SELECT COUNT(*) FROM mentor_usage WHERE account_id = ? AND period_start = ?
        AND (state = 'counted' OR (state = 'reserved' AND created_at > ?))) < ?`,
    id, p.id, requestId, periodStart, plan.id, kind, iso(ctx.now), p.id, periodStart, reservationCut(ctx.now), allowance);
    if (!res.meta.changes) {
      const again = await first(ctx.db, "SELECT * FROM mentor_usage WHERE account_id = ? AND request_id = ?", p.id, requestId);
      if (again) throw new HttpError(409, "in-progress", "That question is still being answered.");
      await bump(ctx, "quota.blocked", plan.id);
      const usage = await usageView(ctx, p.id);
      throw new HttpError(402, "allowance-used", `You’ve used your ${allowance} free Mentor responses for this month.`, { usage });
    }

    const release = async (outcome, tokens = {}) => {
      await run(ctx.db, `UPDATE mentor_usage SET state = 'released', outcome = ?, tokens_in = ?, tokens_out = ?, model = ?, cost_micro = ?,
        settled_at = ? WHERE id = ? AND state = 'reserved'`, outcome, tokens.in || 0, tokens.out || 0, tokens.model || null,
      tokens.cost || 0, iso(ctx.now), id);
    };
    const spent = await takeBudget(ctx);
    if (!spent.ok) {
      await release("budget");
      await run(ctx.db, "UPDATE mentor_control SET paused = 1, reason = ?, changed_at = ? WHERE id = 1", `${spent.scope} budget reached`, iso(ctx.now));
      throw new HttpError(503, "mentor-paused", "Mentor is paused for the moment. Nothing was counted. Free learning is still open.",
        { usage: await usageView(ctx, p.id) });
    }

    const out = await callProvider(ctx, provider(ctx.env), { question, kind, max_tokens: limits.output_max_tokens, history, level });
    const tokens = { in: Math.max(0, Number(out && out.tokens_in) || 0), out: Math.max(0, Number(out && out.tokens_out) || 0),
      cost: Math.max(0, Math.ceil(Number(out && out.cost_micro) || 0)), model: out && typeof out.model === "string" ? out.model.slice(0, 64) : null };
    await addTokens(ctx, spent, tokens.in + tokens.out, tokens.cost);
    const status = out && out.status;
    const text = typeof (out && out.text) === "string" ? out.text : "";
    const counted = status === "ok" && text.trim().length > 0 && out.substantive !== false;
    if (!counted) {
      const outcome = status === "refused" ? "refused" : status === "partial" ? "partial" : status === "ok" ? "not-substantive" : "error";
      await release(outcome, tokens);
      const usage = await usageView(ctx, p.id);
      if (outcome === "error") {
        throw new HttpError(502, "mentor-error", "Mentor couldn’t answer just now. Nothing was counted. Please try again.", { usage });
      }
      return { body: { counted: false, outcome, answer: text ? { text, complete: false, refusal: outcome === "refused" } : null, usage } };
    }
    const settled = await run(ctx.db, `UPDATE mentor_usage SET state = 'counted', outcome = 'ok', tokens_in = ?, tokens_out = ?, model = ?,
      cost_micro = ?, settled_at = ? WHERE id = ? AND state = 'reserved'`, tokens.in, tokens.out, tokens.model, tokens.cost, iso(ctx.now), id);
    if (!settled.meta.changes) {
      // The reservation expired while the AI was answering: it may no longer fit the allowance, so it isn't counted.
      await run(ctx.db, "UPDATE mentor_usage SET outcome = 'expired', settled_at = ? WHERE id = ?", iso(ctx.now), id);
    }
    const usage = await usageView(ctx, p.id);
    const warnAt = PLANS.mentor.warning_after;
    if (settled.meta.changes && usage.used === warnAt && usage.remaining > 0) await bump(ctx, "quota.warning", plan.id);
    if (settled.meta.changes && usage.exhausted && usage.used === allowance) await bump(ctx, "quota.exhausted", plan.id);
    const followUps = Array.isArray(out.follow_ups) ? out.follow_ups.filter((f) => typeof f === "string").slice(0, 3) : [];
    return { body: { counted: Boolean(settled.meta.changes), outcome: "ok", answer: { text, complete: true, follow_ups: followUps }, usage } };
  });

  // Hosted checkout for a paid plan: only when the plan is approved for sale with a set allowance and payments are
  // open here (test mode on this Mac, or live after the founder's approval). The page shows the terms first.
  on("POST", "/mentor/checkout", async (ctx, _, body) => {
    const p = h.need(ctx, "account");
    const plan = planById(String(body.plan || ""));
    if (!plan || plan.route || !plan.price_minor) throw new HttpError(404, "no-plan", "That plan doesn’t exist.");
    if (!(await mentorAccount(ctx.db, p.id))) throw new HttpError(409, "not-started", "Please confirm you are 18 or older first.");
    const blockers = [];
    if (!(plan.approvals && plan.approvals.sale === true)) blockers.push("not-approved");
    if (!Number.isInteger(plan.mentor_allowance)) blockers.push("allowance-not-set");
    if (plan.gate) blockers.push("gated");
    if (!paymentsAllowed(ctx.env) || !providersReady(ctx.env).stripe) blockers.push("checkout-not-live");
    if (blockers.length) {
      throw new HttpError(409, "not-available", `The ${plan.name} plan isn’t available to buy yet. Free learning stays open.`, { blockers });
    }
    const current = await planFor(ctx.db, p.id, ctx.now);
    if (PAID_ORDER.indexOf(current.plan.id) >= PAID_ORDER.indexOf(plan.id)) {
      const funded = current.entitlement && current.entitlement.source !== "subscription";
      throw new HttpError(409, funded ? "already-funded" : "already-subscribed", funded
        ? "Your membership is already funded, so there is nothing to pay."
        : "You already have this plan. You can manage it from your account.");
    }
    const requestId = cleanRequestId(body.request_id);
    const origin = ctx.env.ACADEMY_ORIGIN || ctx.url.origin;
    let session;
    try {
      session = await stripeApi(ctx, "POST", "/v1/checkout/sessions", {
        mode: "subscription", client_reference_id: p.id,
        line_items: [{ quantity: 1, price_data: { currency: PLANS.currency.toLowerCase(), unit_amount: plan.price_minor,
          recurring: { interval: PLANS.checkout.interval }, product_data: { name: `AUTONUITY ${plan.name}` } } }],
        metadata: { account: p.id, plan: plan.id, plans_version: PLANS.version },
        subscription_data: { metadata: { account: p.id, plan: plan.id, plans_version: PLANS.version } },
        success_url: `${origin}/account/plan/?checkout=done`, cancel_url: `${origin}/account/plan/?checkout=canceled`,
      }, `mentor-checkout:${p.id}:${plan.id}:${requestId}`);
    } catch (e) {
      if (e instanceof ProviderError) throw new HttpError(502, "provider-error", "Checkout couldn’t start just now. Nothing was charged. Please try again.");
      throw e;
    }
    await bump(ctx, "checkout.started", plan.id);
    await h.audit(ctx, "mentor.checkout", p.id, { plan: plan.id, test: commerceMode(ctx.env) !== "live" });
    return { status: 201, body: { url: session.url, test: commerceMode(ctx.env) !== "live",
      terms: { plan: plan.id, price_minor: plan.price_minor, currency: PLANS.currency, interval: PLANS.checkout.interval,
        mentor_allowance: plan.mentor_allowance, policy_version: PLANS.version } } };
  });

  // Self-service billing and cancellation, on the provider's own hosted page.
  on("POST", "/mentor/billing", async (ctx) => {
    const p = h.need(ctx, "account");
    const e = await first(ctx.db, `SELECT * FROM mentor_entitlements WHERE account_id = ? AND source = 'subscription'
      AND provider_customer IS NOT NULL ORDER BY updated_at DESC LIMIT 1`, p.id);
    if (!e) throw new HttpError(404, "no-subscription", "There is no subscription on this account.");
    if (!paymentsAllowed(ctx.env) || !providersReady(ctx.env).stripe) throw new HttpError(503, "payments-unavailable", "Billing isn’t open here.");
    const origin = ctx.env.ACADEMY_ORIGIN || ctx.url.origin;
    try {
      const s = await stripeApi(ctx, "POST", "/v1/billing_portal/sessions", { customer: e.provider_customer, return_url: `${origin}/account/plan/` });
      return { body: { url: s.url } };
    } catch (err) {
      if (err instanceof ProviderError) throw new HttpError(502, "provider-error", "Billing couldn’t open just now. Please try again.");
      throw err;
    }
  });
}

// ------------------------------------------------------------------------------------------------ provider events
function subscriptionIdOf(obj) {
  if (!obj) return null;
  if (typeof obj.subscription === "string") return obj.subscription;
  const d = obj.parent && obj.parent.subscription_details;
  return d && typeof d.subscription === "string" ? d.subscription : null;
}

/** Whether a verified Stripe event belongs to Mentor's subscriptions rather than to an Academy order. */
export function isSubscriptionEvent(event) {
  const obj = event.data.object || {};
  if (event.type.startsWith("customer.subscription.")) return true;
  if (event.type.startsWith("checkout.session.")) return obj.mode === "subscription";
  if (event.type.startsWith("invoice.")) return Boolean(subscriptionIdOf(obj));
  return false;
}

function periodEndOf(sub) {
  const s = sub.current_period_end || (sub.items && sub.items.data && sub.items.data[0] && sub.items.data[0].current_period_end);
  return Number.isInteger(s) ? iso(new Date(s * 1000)) : null;
}

/**
 * Applies a verified, not-yet-seen Stripe event (payments.js checks the signature, the mode and duplicates first).
 * Order-safe: each subscription row keeps the time of the newest event applied, and an older event changes nothing.
 */
export async function subscriptionEvent(ctx, event) {
  const obj = event.data.object;
  const at = Number(event.created) || 0;
  const live = Boolean(event.livemode);
  if (event.type === "checkout.session.completed") {
    const md = obj.metadata || {};
    const plan = planById(md.plan);
    const acct = md.account && (await first(ctx.db, "SELECT id FROM academy_accounts WHERE id = ?", md.account));
    if (!plan || plan.route || !acct || obj.client_reference_id !== md.account) return { outcome: "unmatched" };
    if (obj.amount_total !== plan.price_minor || String(obj.currency || "").toLowerCase() !== PLANS.currency.toLowerCase()) {
      return { outcome: "amount-mismatch" };
    }
    if (!obj.subscription) return { outcome: "no-subscription" };
    await run(ctx.db, `INSERT INTO mentor_entitlements (id, account_id, plan_id, source, provider, provider_ref, provider_customer, status,
      livemode, event_at, created_at, updated_at) VALUES (?, ?, ?, 'subscription', 'stripe', ?, ?, 'incomplete', ?, 0, ?, ?)
      ON CONFLICT (provider, provider_ref) DO UPDATE SET provider_customer = COALESCE(mentor_entitlements.provider_customer, excluded.provider_customer)`,
    newId("ment"), md.account, plan.id, obj.subscription, obj.customer || null, live ? 1 : 0, iso(ctx.now), iso(ctx.now));
    return { outcome: "linked" };
  }
  if (event.type.startsWith("checkout.session.")) return { outcome: "ignored" };
  if (event.type.startsWith("customer.subscription.")) {
    const md = obj.metadata || {};
    const status = event.type === "customer.subscription.deleted" ? "ended" : String(obj.status || "incomplete");
    const existing = await first(ctx.db, "SELECT * FROM mentor_entitlements WHERE provider = 'stripe' AND provider_ref = ?", obj.id);
    if (!existing) {
      // Out of order: the subscription event came before checkout's. Create it only from metadata that checks out.
      const plan = planById(md.plan);
      const acct = md.account && (await first(ctx.db, "SELECT id FROM academy_accounts WHERE id = ?", md.account));
      if (!plan || plan.route || !acct) return { outcome: "unmatched" };
      await run(ctx.db, `INSERT INTO mentor_entitlements (id, account_id, plan_id, source, provider, provider_ref, provider_customer, status,
        current_period_end, cancel_at_period_end, livemode, event_at, created_at, updated_at)
        VALUES (?, ?, ?, 'subscription', 'stripe', ?, ?, ?, ?, ?, ?, ?, ?, ?)`, newId("ment"), md.account, plan.id, obj.id,
      obj.customer || null, status, periodEndOf(obj), obj.cancel_at_period_end ? 1 : 0, live ? 1 : 0, at, iso(ctx.now), iso(ctx.now));
      await countStatus(ctx, null, status, plan.id);
      return { outcome: status };
    }
    // Newer events only; the plan never changes from an event's metadata after the row exists.
    const res = await run(ctx.db, `UPDATE mentor_entitlements SET status = ?, current_period_end = COALESCE(?, current_period_end),
      cancel_at_period_end = ?, provider_customer = COALESCE(provider_customer, ?), event_at = ?, updated_at = ?
      WHERE id = ? AND event_at <= ? AND status NOT IN ('ended', 'revoked')`, status, periodEndOf(obj), obj.cancel_at_period_end ? 1 : 0,
    obj.customer || null, at, iso(ctx.now), existing.id, at);
    if (!res.meta.changes) return { outcome: "stale" };
    await countStatus(ctx, existing.status, status, existing.plan_id);
    return { outcome: status };
  }
  if (event.type === "invoice.payment_failed") {
    const e = await first(ctx.db, "SELECT plan_id FROM mentor_entitlements WHERE provider = 'stripe' AND provider_ref = ?", subscriptionIdOf(obj));
    if (e) await bump(ctx, "subscription.payment_failed", e.plan_id);
    return { outcome: e ? "payment-failed" : "unmatched" };
  }
  return { outcome: "ignored" };
}

async function countStatus(ctx, before, after, planId) {
  if (after === before) return;
  if (ACTIVE.includes(after) && !ACTIVE.includes(before || "")) await bump(ctx, "subscription.active", planId);
  if (["ended", "canceled", "unpaid"].includes(after) && ACTIVE.includes(before || "")) await bump(ctx, "subscription.canceled", planId);
}

// ------------------------------------------------------------------------------------------------ owner
/** Pauses or resumes every AI call (tools/academy_admin.mjs mentor-pause / mentor-resume). */
export async function setPaused(db, paused, reason, now) {
  await run(db, "UPDATE mentor_control SET paused = ?, reason = ?, changed_at = ? WHERE id = 1", paused ? 1 : 0,
    paused ? String(reason || "paused by the owner").slice(0, 200) : null, iso(now));
}

/**
 * A sponsored membership (AUTONUITY Access) or an institution's seat for an account: the same entitlement system,
 * never charged to the learner. Ends on its own date.
 */
export async function grantFunded(db, { accountId, planId, source, endsAt, reference }, now) {
  if (!["sponsored", "institution"].includes(source)) throw new Error("source must be sponsored or institution");
  if (!planById(planId)) throw new Error("unknown plan");
  const id = newId("ment");
  await run(db, `INSERT INTO mentor_entitlements (id, account_id, plan_id, source, provider, provider_ref, status, current_period_end,
    created_at, updated_at) VALUES (?, ?, ?, ?, 'owner', ?, 'active', ?, ?, ?)`, id, accountId, planId, source, reference || id,
  endsAt || null, iso(now), iso(now));
  return id;
}

/** Ends an entitlement now (a refund or a revoked funding), keeping the learner's saved learning. */
export async function revokeEntitlement(db, id, now) {
  const r = await run(db, "UPDATE mentor_entitlements SET status = 'revoked', updated_at = ? WHERE id = ? AND status <> 'revoked'", iso(now), id);
  return r.meta.changes > 0;
}

/** Aggregate figures only (no account, no text), test records marked: for the owner and the HQ's Finance and Growth. */
export async function report(db, now) {
  const since = iso(new Date(now.getTime() - 30 * 86400000)).slice(0, 10);
  const events = await all(db, "SELECT event, plan_id, test, SUM(n) AS n FROM mentor_daily WHERE day >= ? GROUP BY event, plan_id, test ORDER BY event", since);
  const usage = await first(db, `SELECT COUNT(*) AS requests, SUM(CASE WHEN state = 'counted' THEN 1 ELSE 0 END) AS counted,
    SUM(CASE WHEN state = 'released' THEN 1 ELSE 0 END) AS released, SUM(tokens_in) AS tokens_in, SUM(tokens_out) AS tokens_out,
    SUM(tokens_in + tokens_out) AS tokens, SUM(cost_micro) AS cost_micro, COUNT(DISTINCT account_id) AS accounts
    FROM mentor_usage WHERE created_at >= ?`, `${since}T00:00:00.000Z`);
  const byDay = await all(db, `SELECT substr(created_at, 1, 10) AS day, model, COUNT(*) AS requests,
    SUM(CASE WHEN state = 'counted' THEN 1 ELSE 0 END) AS counted, SUM(tokens_in) AS tokens_in, SUM(tokens_out) AS tokens_out,
    SUM(cost_micro) AS cost_micro FROM mentor_usage WHERE created_at >= ? GROUP BY day, model ORDER BY day, model`, `${since}T00:00:00.000Z`);
  const subs = await all(db, `SELECT plan_id, source, livemode, COUNT(*) AS n FROM mentor_entitlements
    WHERE status IN ('active', 'trialing', 'past_due') GROUP BY plan_id, source, livemode`);
  return { generated_at: iso(now), window: `${since} to ${iso(now).slice(0, 10)} (UTC)`, policy_version: PLANS.version,
    paused: (await control(db)).paused === 1, pause_reason: (await control(db)).reason || null,
    provider: PLANS.mentor.provider ? { name: PLANS.mentor.provider.name, model: PLANS.mentor.provider.model, enabled: PLANS.mentor.provider.enabled === true } : null,
    budget: await budgetStatus(db, now), usage: { ...usage, cost_usd: Math.round((usage.cost_micro || 0) / 100) / 10000 }, by_day: byDay,
    events, active_entitlements: subs,
    note: "Counts, tokens and estimated AI cost only; no question or answer text. Cost is estimated from each call's token usage and plans.json's price table (US dollars, before tax); Anthropic's own invoice is the record. Rows marked test=1 or livemode=0 are test records and are never revenue. Revenue and MRR come from the payment provider's and the bank's records, not from here." };
}
