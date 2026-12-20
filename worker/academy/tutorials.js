/**
 * AUTONUITY Mentor: Show Me How. Verified learning plans in three modes (Explain it, Show me how, Walk me through it),
 * personalized tutorial videos rendered as jobs, a video allowance kept apart from Mentor's text allowance, and the
 * learner's own deletion (founder directive "Mentor: Show Me How", Fri Dec 18, 2026; docs/36).
 *
 * STATUS: tested locally (tools/academy-tests/tutorials.test.mjs), never deployed. On Cloudflare no renderer exists,
 * every paid video allowance and the rendering budget are unset (null) and the only plan is a draft, so this module
 * answers "not available" there. A renderer is attached only by the local server (tools/academy_server.mjs with
 * --tutorial-test), which also supplies a test-only allowance and budget, in memory.
 *
 * Rules:
 *  - One plan (worker/academy/tutorials.json, built from content/tutorials/) powers all three modes. A session pins
 *    the plan's version and fingerprint; a job for a session whose plan has changed fails without using the allowance.
 *  - Personalization comes only from the learner's multiple-choice answers. No free text is used, rendered or stored,
 *    except an optional note on a report.
 *  - Jobs move queued -> generating -> rendering -> ready, or to failed or canceled. Each step is one conditional
 *    UPDATE, so two workers, a cancel and a late result can't both win. A worker holds a lease; a lease that runs out
 *    returns the job to the queue until max_attempts, then the job fails.
 *  - The video allowance is reserved when a job is created (one conditional INSERT, so simultaneous requests can't
 *    take more than the allowance), counted once when the checked video is stored, and released on failure or
 *    cancellation. The same request_id never creates a second job. A finished video is never rendered again for the
 *    same session unless the learner asks for it again explicitly.
 *  - Every route checks the signed-in account owns the session, job and files. Videos are served privately, never
 *    cached, and deleted with the session, by the retention sweep, or with the account.
 */
import PLANS from "./plans.json";
import TUTORIALS from "./tutorials.json";
import { periodOf, planFor } from "./mentor.js";
import { HttpError, all, first, iso, newId, run } from "./util.js";
import { respond } from "../shared.js";

export { TUTORIALS };
const ACTIVE = ["queued", "generating", "rendering"];
const WALK_ANSWERS = ["done", "different", "stuck", "simpler"];
const REPORT_REASONS = ["wrong-step", "unclear", "out-of-date", "unsafe", "other"];
const FPS = 24;
const WPM = { standard: 145, slower: 110 };
export const OUTPUT_KIND = "timed-visual-video";
export const OUTPUT_LABEL = "Personalized timed visual tutorial (MP4 video, captions and transcript). No narration: a voice provider is not approved yet.";

function video() {
  return PLANS.video;
}

function isLocal(env) {
  return env.ACADEMY_LOCAL === "1";
}

/** The local test policy (allowance, budget and limits), only on this computer, only when the local server sets it. */
function testPolicy(env) {
  const p = env.TUTORIAL_TEST_POLICY;
  return isLocal(env) && p && typeof p === "object" ? p : null;
}

/** The limits the founder sets (HQ plan_policy 2027.8-1: none is set yet), never a number written here. */
export const POLICY_LIMITS = ["max_video_seconds", "render_timeout_seconds", "max_attempts", "jobs_per_account_per_day",
  "concurrent_jobs_per_account", "concurrent_jobs_total"];

/** The limits in force: the plan policy's, or a fictional local test's, plus the software's own engineering safeguards. */
export function videoLimits(env = {}) {
  const tp = testPolicy(env);
  const policy = tp && tp.limits ? tp.limits : video().limits;
  const out = {};
  for (const k of POLICY_LIMITS) out[k] = Number.isInteger(policy[k]) && policy[k] > 0 ? policy[k] : null;
  for (const [k, x] of Object.entries(video().engineering)) if (!k.startsWith("_")) out[k] = x;
  return out;
}

function limitsSet(env) {
  const L = videoLimits(env);
  return POLICY_LIMITS.every((k) => L[k] !== null);
}

// ------------------------------------------------------------------------------------------------ plans
export function tutorialById(id, env) {
  const t = TUTORIALS.tutorials.find((x) => x.id === id);
  if (!t) return null;
  // A draft plan is served on this computer only, never on Cloudflare.
  if (t.status !== "approved" && !isLocal(env)) return null;
  return t;
}

function visibleTutorials(env) {
  return TUTORIALS.tutorials.filter((t) => t.status === "approved" || isLocal(env));
}

function matches(when, context) {
  return Object.entries(when || {}).every(([k, v]) => context[k] === v);
}

/** The learner's answers, checked against the plan's own options. Anything else is refused. */
export function cleanContext(t, raw) {
  const out = {};
  for (const q of t.intake) {
    const v = raw && typeof raw === "object" ? raw[q.id] : undefined;
    if (!q.options.some((o) => o.id === v)) {
      throw new HttpError(400, "bad-context", "Please choose an answer for each question.", { question: q.id });
    }
    out[q.id] = v;
  }
  return out;
}

/** The steps for these answers: the same rules as generator/tutorials.py resolve(), which checks every combination. */
export function resolvePlan(t, context) {
  const phrases = Object.fromEntries(t.intake.map((q) => [q.id, Object.fromEntries(q.options.map((o) => [o.id, o.phrase]))]));
  const words = Object.fromEntries(Object.entries(context).map(([k, v]) => [k, phrases[k] && phrases[k][v]]));
  const fields = ["title", "action", "why", "expected", "caution", "simpler", "sources", "visual"];
  const steps = [];
  for (const s of t.steps) {
    if (s.only_when && !matches(s.only_when, context)) continue;
    if (s.skip_when && matches(s.skip_when, context)) continue;
    const step = {};
    for (const k of fields) if (k in s) step[k] = s[k];
    for (const v of s.variants || []) if (matches(v.when, context)) for (const k of fields) if (k in v) step[k] = v[k];
    for (const k of ["title", "action", "why", "expected", "caution", "simpler"]) {
      if (typeof step[k] === "string") step[k] = step[k].replace(/\{([a-z_]+)\}/g, (m, w) => words[w] || m);
    }
    step.id = s.id;
    step.sources = (step.sources || []).map((id) => ({ id, ...t.sources[id] }));
    steps.push(step);
  }
  return steps;
}

function contextWords(t, context) {
  return t.intake.filter((q) => q.id !== "pace").map((q) => q.options.find((o) => o.id === context[q.id]).label);
}

/** The step's sources in the order it cites them (AUTONUITY's own advice named as such), with the date they were checked. */
export function sourceLine(sources) {
  if (!sources.length) return "";
  const names = [...new Set(sources.map((s) => (s.own ? `${s.publisher} guidance${/draft/i.test(s.jurisdiction || "") ? " (draft)" : ""}` : s.publisher)))];
  const shown = names.slice(0, 2).join("; ") + (names.length > 2 ? `; and ${names.length - 2} more` : "");
  const checked = sources.map((s) => s.checked).sort().pop();
  const when = new Date(`${checked}T12:00:00Z`).toLocaleDateString("en-CA", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return `${names.length > 1 ? "Sources" : "Source"}: ${shown}. Checked ${when}.`;
}

function cues(text, start, end) {
  // Sentences, then pieces of at most 84 characters, each timed by its share of the characters.
  const pieces = [];
  for (const sentence of text.match(/[^.!?]+[.!?]*\s*/g) || [text]) {
    let line = "";
    for (const word of sentence.trim().split(/\s+/)) {
      if ((line + " " + word).trim().length > 84 && line) {
        pieces.push(line.trim());
        line = word;
      } else line = `${line} ${word}`;
    }
    if (line.trim()) pieces.push(line.trim());
  }
  const total = pieces.reduce((n, p) => n + p.length, 0) || 1;
  const lead = Math.min(0.6, (end - start) / 10);
  let t = start + lead;
  const span = end - start - lead - 0.2;
  return pieces.map((p) => {
    const d = (p.length / total) * span;
    const cue = { start: round(t), end: round(t + d), text: p };
    t += d;
    return cue;
  });
}

function round(x) {
  return Math.round(x * 1000) / 1000;
}

/**
 * The render manifest: every scene, its on-screen words and picture, its caption cues and its chapter. Built only from
 * the plan and the learner's answer ids, so no learner text can reach the video. The renderer draws exactly this.
 */
export function buildManifest(t, context, steps) {
  const wpm = WPM[context.pace] || WPM.standard;
  // Each scene lasts a whole number of frames, so a scene's first frame is exact for the renderer and the check.
  const timed = (text, min) => Math.round(Math.max(min, (text.split(/\s+/).length / wpm) * 60 + 2.5) * FPS) / FPS;
  const scenes = [];
  const said = t.intake.filter((q) => q.id !== "pace").map((q) => q.options.find((o) => o.id === context[q.id]).phrase);
  const intro = `Your tutorial: ${t.title}. Made for your answers: ${said.join(", ")}. ${steps.length} steps. You can pause, replay or change the speed at any time.`;
  scenes.push({ kind: "intro", title: t.title, lines: contextWords(t, context), narration: intro, duration: timed(intro, 7) });
  steps.forEach((s, i) => {
    const narration = `Step ${i + 1}. ${s.title}. ${s.action} ${s.why}`;
    scenes.push({ kind: "step", step_id: s.id, index: i + 1, of: steps.length, title: s.title, action: s.action,
      caution: s.caution || "", visual: s.visual, source: sourceLine(s.sources), narration, duration: timed(narration, 8) });
  });
  const closing = `${t.closing.title}. ${t.closing.text} ${t.closing.help}`;
  scenes.push({ kind: "closing", title: t.closing.title, text: t.closing.text, help: t.closing.help, narration: closing, duration: timed(closing, 7) });
  let at = 0;
  const captions = [];
  const chapters = [];
  for (const s of scenes) {
    s.first_frame = Math.round(at * FPS);
    s.start = round(s.first_frame / FPS);
    s.end = round((s.first_frame + Math.round(s.duration * FPS)) / FPS);
    captions.push(...cues(s.narration, s.start, s.end));
    chapters.push({ title: s.kind === "step" ? `${s.index}. ${s.title}` : s.title, start: s.start, step_id: s.step_id || null });
    at += s.duration;
  }
  return { format: "autonuity-tutorial-render/1", tutorial: t.id, plan_version: t.version, plan_sha256: t.sha256,
    output_kind: OUTPUT_KIND, label: t.visuals.label, width: 1280, height: 720, fps: FPS, duration: round(at),
    frames: scenes[scenes.length - 1].first_frame + Math.round(scenes[scenes.length - 1].duration * FPS), narration: "none", scenes, captions, chapters,
    transcript: scenes.map((s) => ({ start: s.start, title: s.kind === "step" ? `Step ${s.index}: ${s.title}` : s.title, text: s.narration })),
    sources: Object.values(t.sources).map((s) => ({ publisher: s.publisher, title: s.title, url: s.url, checked: s.checked })) };
}

function vttTime(sec) {
  const ms = Math.round(sec * 1000);
  const h = String(Math.floor(ms / 3600000)).padStart(2, "0");
  const m = String(Math.floor((ms % 3600000) / 60000)).padStart(2, "0");
  const s = String(Math.floor((ms % 60000) / 1000)).padStart(2, "0");
  return `${h}:${m}:${s}.${String(ms % 1000).padStart(3, "0")}`;
}

/** WebVTT captions from the manifest (the same words as the transcript). */
export function captionsVtt(manifest) {
  return `WEBVTT\n\n${manifest.captions.map((c, i) => `${i + 1}\n${vttTime(c.start)} --> ${vttTime(c.end)}\n${c.text}\n`).join("\n")}`;
}

// ------------------------------------------------------------------------------------------------ allowance
async function bump(ctx, event, tutorialId) {
  await run(ctx.db, `INSERT INTO tutorial_daily (day, event, tutorial_id, test, n) VALUES (?, ?, ?, ?, 1)
    ON CONFLICT (day, event, tutorial_id, test) DO UPDATE SET n = n + 1`, iso(ctx.now).slice(0, 10), event, tutorialId,
  isLocal(ctx.env) ? 1 : 0);
}

function budgetOf(env) {
  const tp = testPolicy(env);
  return tp && tp.budget ? tp.budget : video().budget;
}

function budgetSet(env) {
  const b = budgetOf(env);
  return ["daily_jobs", "monthly_jobs"].every((k) => Number.isInteger(b[k]) && b[k] > 0);
}

function allowanceFor(env, plan) {
  const tp = testPolicy(env);
  if (tp && Number.isInteger(tp.allowance)) return tp.allowance;
  return Number.isInteger(plan.video_allowance) ? plan.video_allowance : null;
}

/** "month": renews with the account's month. "account": once per account, in total, never renewing (Free, Dec 18, 2026). */
function allowancePer(env, plan) {
  const tp = testPolicy(env);
  if (tp && Number.isInteger(tp.allowance)) return tp.per === "account" ? "account" : "month";
  return plan.video_allowance_per === "account" ? "account" : "month";
}

/** The SQL condition, and its values, for the videos that count against this allowance. */
function usedScope(per, accountId, planId, periodStart) {
  return per === "account"
    ? { where: "account_id = ? AND plan_id = ?", args: [accountId, planId] }
    : { where: "account_id = ? AND period_start = ?", args: [accountId, periodStart] };
}

function rendererAttached(env) {
  return isLocal(env) && env.TUTORIAL_RENDER === "local" && Boolean(env.TUTORIAL_STORE);
}

async function control(db) {
  return (await first(db, "SELECT paused, reason FROM tutorial_control WHERE id = 1")) || { paused: 0 };
}

/** Why a personalized video can't be made for this account now, or null. Never uses any allowance. */
async function videoUnavailable(ctx, plan) {
  if (!rendererAttached(ctx.env) || !limitsSet(ctx.env)) {
    return { code: "video-unavailable", message: "Personalized videos aren’t available yet. The written steps and the step-by-step walk-through work now." };
  }
  if (!budgetSet(ctx.env) || (await control(ctx.db)).paused) {
    return { code: "video-paused", message: "Personalized videos are paused for the moment. Nothing was counted. The written steps and the walk-through still work." };
  }
  const allowance = allowanceFor(ctx.env, plan);
  if (allowance === null) {
    return { code: "video-not-in-plan", message: "Your plan doesn’t include personalized videos yet. The written steps and the walk-through are included." };
  }
  if (allowance === 0) {
    return { code: "video-sample-only", message: "Free accounts don’t include personalized videos. The written steps and the walk-through are included." };
  }
  return null;
}

async function videoUsed(db, scope) {
  return (await first(db, `SELECT COUNT(*) AS n FROM tutorial_jobs WHERE ${scope.where}
    AND allocation IN ('reserved', 'counted')`, ...scope.args)).n;
}

/** What the learner sees about videos: available or why not, and the allowance, used, remaining and reset. */
export async function videoUsage(ctx, accountId) {
  const ma = await first(ctx.db, "SELECT * FROM mentor_accounts WHERE account_id = ?", accountId);
  const { plan } = await planFor(ctx.db, accountId, ctx.now);
  const why = await videoUnavailable(ctx, plan);
  const allowance = allowanceFor(ctx.env, plan);
  const out = { available: !why, unavailable: why, plan: plan.id, allowance, separate_from_text: true,
    test: Boolean(testPolicy(ctx.env)), sample_approved: Boolean(PLANS.video.sample_approved), output_label: OUTPUT_LABEL };
  const per = allowancePer(ctx.env, plan);
  out.per = per;
  if (!ma || !Number.isInteger(allowance)) return { ...out, used: null, remaining: null, resets_at: null };
  const period = periodOf(ma.anchor_at, ctx.now);
  const used = await videoUsed(ctx.db, usedScope(per, accountId, plan.id, iso(period.start)));
  return { ...out, used, remaining: Math.max(0, allowance - used), resets_at: per === "account" ? null : iso(period.end) };
}

async function takeBudget(ctx) {
  const b = budgetOf(ctx.env);
  const day = `d:${iso(ctx.now).slice(0, 10)}`;
  const month = `m:${iso(ctx.now).slice(0, 7)}`;
  for (const p of [day, month]) await run(ctx.db, "INSERT OR IGNORE INTO tutorial_spend (period, jobs, cost_minor) VALUES (?, 0, 0)", p);
  const d = await run(ctx.db, "UPDATE tutorial_spend SET jobs = jobs + 1 WHERE period = ? AND jobs < ?", day, b.daily_jobs);
  if (!d.meta.changes) return false;
  const m = await run(ctx.db, "UPDATE tutorial_spend SET jobs = jobs + 1 WHERE period = ? AND jobs < ?", month, b.monthly_jobs);
  if (!m.meta.changes) {
    await run(ctx.db, "UPDATE tutorial_spend SET jobs = jobs - 1 WHERE period = ?", day);
    return false;
  }
  return true;
}

// ------------------------------------------------------------------------------------------------ views
function cleanRequestId(value) {
  const id = String(value || "");
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) throw new HttpError(400, "bad-request-id", "Each request needs its own request id.");
  return id;
}

function jobView(j) {
  if (!j) return null;
  const out = { id: j.id, state: j.state, progress: j.progress, created_at: j.created_at, finished_at: j.finished_at,
    allocation: j.allocation, error: j.error || null };
  if (j.state === "ready") {
    const m = JSON.parse(j.manifest);
    out.output = { kind: j.output_kind, label: OUTPUT_LABEL, seconds: j.video_seconds, bytes: j.video_bytes,
      video: `/api/academy/mentor/tutorial-jobs/${j.id}/video`, captions: `/api/academy/mentor/tutorial-jobs/${j.id}/captions`,
      chapters: m.chapters, transcript: m.transcript, narration: m.narration, plan_version: m.plan_version };
  }
  return out;
}

async function ownedSession(ctx, accountId, id) {
  const s = await first(ctx.db, "SELECT * FROM tutorial_sessions WHERE id = ? AND account_id = ?", id, accountId);
  if (!s || s.expires_at <= iso(ctx.now)) throw new HttpError(404, "no-session", "That tutorial isn’t here. It may have been deleted.");
  return s;
}

async function sessionView(ctx, s) {
  const t = tutorialById(s.tutorial_id, ctx.env);
  const context = JSON.parse(s.context);
  const current = Boolean(t && t.version === s.plan_version && t.sha256 === s.plan_sha256);
  const steps = t ? resolvePlan(t, context) : [];
  const job = await first(ctx.db, `SELECT * FROM tutorial_jobs WHERE session_id = ? AND account_id = ? AND state <> 'canceled'
    ORDER BY created_at DESC LIMIT 1`, s.id, s.account_id);
  return { id: s.id, tutorial: s.tutorial_id, title: t ? t.title : null, plan_version: s.plan_version, plan_current: current,
    status: t ? t.status : null, context, context_words: t ? contextWords(t, context) : [], objective: t ? t.objective : null,
    prerequisites: t ? t.prerequisites : [], scope: t ? t.scope : null, visuals: t ? t.visuals : null,
    closing: t ? t.closing : null, steps, walk: { step: s.walk_step, of: steps.length, log: JSON.parse(s.walk_log) },
    outcome: s.outcome, created_at: s.created_at, expires_at: s.expires_at, job: jobView(job),
    video: await videoUsage(ctx, s.account_id) };
}

async function needStarted(ctx, h) {
  const p = h.need(ctx, "account");
  if (!(await first(ctx.db, "SELECT 1 AS ok FROM mentor_accounts WHERE account_id = ?", p.id))) {
    throw new HttpError(409, "not-started", "Please confirm you are 18 or older to start Mentor.");
  }
  return p;
}

// ------------------------------------------------------------------------------------------------ storage
async function removeFiles(env, job) {
  const store = env.TUTORIAL_STORE;
  if (!store) return;
  for (const key of [job.video_key, job.captions_key]) if (key) await store.delete(key);
}

/** Removes a session's content: running jobs cancelled (allowance released), files deleted, words scrubbed. */
async function eraseSession(ctx, s, reason) {
  await run(ctx.db, `UPDATE tutorial_jobs SET state = 'canceled', allocation = 'released', error = ?, finished_at = ?
    WHERE session_id = ? AND state IN ('queued', 'generating', 'rendering')`, reason, iso(ctx.now), s.id);
  for (const j of await all(ctx.db, "SELECT * FROM tutorial_jobs WHERE session_id = ?", s.id)) await removeFiles(ctx.env, j);
  // Counted allocations stay (a delivered video was used), without any content or link to the session.
  await run(ctx.db, `UPDATE tutorial_jobs SET session_id = 'deleted', manifest = NULL, checks = NULL, video_key = NULL,
    captions_key = NULL WHERE session_id = ?`, s.id);
  await run(ctx.db, "DELETE FROM tutorial_sessions WHERE id = ?", s.id);
}

/** Everything for an account, when the account is deleted (api.js DELETE /me). */
export async function purgeAccount(ctx, accountId) {
  for (const s of await all(ctx.db, "SELECT * FROM tutorial_sessions WHERE account_id = ?", accountId)) await eraseSession(ctx, s, "account-deleted");
  for (const j of await all(ctx.db, "SELECT * FROM tutorial_jobs WHERE account_id = ?", accountId)) await removeFiles(ctx.env, j);
  await run(ctx.db, "DELETE FROM tutorial_jobs WHERE account_id = ?", accountId);
}

/** The retention sweep: sessions past their date are erased like a learner's own deletion. Returns how many. */
export async function sweepExpired(env, now) {
  const ctx = { env, db: env.ACADEMY_DB, now };
  const old = await all(ctx.db, "SELECT * FROM tutorial_sessions WHERE expires_at <= ?", iso(now));
  for (const s of old) await eraseSession(ctx, s, "expired");
  return old.length;
}

function rangeOf(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header || "");
  if (!m || (!m[1] && !m[2])) return null;
  let start = m[1] ? Number(m[1]) : size - Number(m[2]);
  let end = m[1] && m[2] ? Number(m[2]) : size - 1;
  start = Math.max(0, start);
  end = Math.min(size - 1, end);
  return start <= end ? { start, end } : "bad";
}

const PRIVATE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

// ------------------------------------------------------------------------------------------------ routes
export function tutorialRoutes(on, h) {
  // The supported tutorials, for the intake (no sign-in needed: it's the plan's public text).
  on("GET", "/mentor/tutorials", async (ctx) => ({ body: { tutorials: visibleTutorials(ctx.env).map((t) => ({
    id: t.id, title: t.title, question: t.question, keywords: t.keywords, minutes: t.minutes, status: t.status,
    audience: t.audience, version: t.version })) } }));

  on("GET", "/mentor/tutorials/:id", async (ctx, params) => {
    const t = tutorialById(params.id, ctx.env);
    if (!t) throw new HttpError(404, "no-tutorial", "That tutorial isn’t available.");
    return { body: { tutorial: { id: t.id, title: t.title, question: t.question, objective: t.objective, status: t.status,
      version: t.version, scope: t.scope, prerequisites: t.prerequisites, intake: t.intake, visuals: t.visuals,
      sources: t.sources, minutes: t.minutes } } };
  });

  on("GET", "/mentor/video-usage", async (ctx) => {
    const p = h.need(ctx, "account");
    return { body: { video: await videoUsage(ctx, p.id) } };
  });

  on("POST", "/mentor/tutorial-sessions", async (ctx, _, body) => {
    const p = await needStarted(ctx, h);
    const t = tutorialById(String(body.tutorial || ""), ctx.env);
    if (!t) throw new HttpError(404, "no-tutorial", "That tutorial isn’t available.");
    const context = cleanContext(t, body.context);
    const count = (await first(ctx.db, "SELECT COUNT(*) AS n FROM tutorial_sessions WHERE account_id = ? AND created_at >= ?",
      p.id, `${iso(ctx.now).slice(0, 10)}T00:00:00.000Z`)).n;
    if (count >= 30) throw new HttpError(429, "slow-down", "That’s a lot of new tutorials today. Please use one you already have.");
    const id = newId("tus");
    const expires = iso(new Date(ctx.now.getTime() + video().retention_days * 86400000));
    await run(ctx.db, `INSERT INTO tutorial_sessions (id, account_id, tutorial_id, plan_version, plan_sha256, context, created_at,
      updated_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, p.id, t.id, t.version, t.sha256, JSON.stringify(context),
    iso(ctx.now), iso(ctx.now), expires);
    await bump(ctx, "session.created", t.id);
    const s = await ownedSession(ctx, p.id, id);
    return { status: 201, body: { session: await sessionView(ctx, s) } };
  });

  on("GET", "/mentor/tutorial-sessions", async (ctx) => {
    const p = h.need(ctx, "account");
    const rows = await all(ctx.db, `SELECT id, tutorial_id, context, created_at, expires_at, outcome FROM tutorial_sessions
      WHERE account_id = ? AND expires_at > ? ORDER BY created_at DESC LIMIT 50`, p.id, iso(ctx.now));
    return { body: { sessions: rows.map((r) => {
      const t = tutorialById(r.tutorial_id, ctx.env);
      return { id: r.id, title: t ? t.title : r.tutorial_id, context_words: t ? contextWords(t, JSON.parse(r.context)) : [],
        created_at: r.created_at, expires_at: r.expires_at, outcome: r.outcome };
    }), retention_days: video().retention_days } };
  });

  on("GET", "/mentor/tutorial-sessions/:id", async (ctx, params) => {
    const p = h.need(ctx, "account");
    return { body: { session: await sessionView(ctx, await ownedSession(ctx, p.id, params.id)) } };
  });

  // Walk me through it: the learner says what happened at a step. Only "done" moves on; nothing is assumed.
  on("POST", "/mentor/tutorial-sessions/:id/walk", async (ctx, params, body) => {
    const p = h.need(ctx, "account");
    const s = await ownedSession(ctx, p.id, params.id);
    const t = tutorialById(s.tutorial_id, ctx.env);
    if (!t) throw new HttpError(404, "no-tutorial", "That tutorial isn’t available.");
    const steps = resolvePlan(t, JSON.parse(s.context));
    const answer = String(body.answer || "");
    if (!WALK_ANSWERS.includes(answer)) throw new HttpError(400, "bad-answer", "Choose one of the answers.");
    const index = Number.isInteger(body.step) ? body.step : -1;
    if (index !== s.walk_step || index < 0 || index >= steps.length) {
      throw new HttpError(409, "step-moved", "This step has changed. The page shows where you are now.");
    }
    const log = JSON.parse(s.walk_log).slice(-199);
    log.push({ step: steps[index].id, answer, at: iso(ctx.now) });
    const next = answer === "done" ? index + 1 : index;
    const res = await run(ctx.db, `UPDATE tutorial_sessions SET walk_step = ?, walk_log = ?, updated_at = ?
      WHERE id = ? AND account_id = ? AND walk_step = ?`, next, JSON.stringify(log), iso(ctx.now), s.id, p.id, index);
    if (!res.meta.changes) throw new HttpError(409, "step-moved", "This step has changed. The page shows where you are now.");
    if (next === steps.length && answer === "done") await bump(ctx, "walk.completed", t.id);
    if (answer === "stuck") await bump(ctx, "walk.stuck", t.id);
    return { body: { session: await sessionView(ctx, await ownedSession(ctx, p.id, s.id)) } };
  });

  on("POST", "/mentor/tutorial-sessions/:id/restart-walk", async (ctx, params) => {
    const p = h.need(ctx, "account");
    const s = await ownedSession(ctx, p.id, params.id);
    await run(ctx.db, "UPDATE tutorial_sessions SET walk_step = 0, updated_at = ? WHERE id = ? AND account_id = ?", iso(ctx.now), s.id, p.id);
    return { body: { session: await sessionView(ctx, await ownedSession(ctx, p.id, s.id)) } };
  });

  // Only the learner's own word on whether it helped. Mentor never claims a problem was solved.
  on("POST", "/mentor/tutorial-sessions/:id/outcome", async (ctx, params, body) => {
    const p = h.need(ctx, "account");
    const s = await ownedSession(ctx, p.id, params.id);
    const outcome = String(body.outcome || "");
    if (!["helped", "not-yet"].includes(outcome)) throw new HttpError(400, "bad-outcome", "Choose one of the answers.");
    await run(ctx.db, "UPDATE tutorial_sessions SET outcome = ?, updated_at = ? WHERE id = ? AND account_id = ?", outcome, iso(ctx.now), s.id, p.id);
    await run(ctx.db, `INSERT INTO tutorial_feedback (id, tutorial_id, plan_version, kind, test, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      newId("tfb"), s.tutorial_id, s.plan_version, outcome, isLocal(ctx.env) ? 1 : 0, iso(ctx.now));
    await bump(ctx, `outcome.${outcome}`, s.tutorial_id);
    return { body: { session: await sessionView(ctx, await ownedSession(ctx, p.id, s.id)) } };
  });

  // Report a step that seems wrong, unclear, out of date or unsafe, or say you're still stuck: read by a person.
  on("POST", "/mentor/tutorial-sessions/:id/feedback", async (ctx, params, body) => {
    const p = h.need(ctx, "account");
    const s = await ownedSession(ctx, p.id, params.id);
    if (await h.limited(ctx, "tutorial-feedback")) throw new HttpError(429, "slow-down", "Please wait a minute and try again.");
    const kind = String(body.kind || "");
    if (!["report", "still-stuck"].includes(kind)) throw new HttpError(400, "bad-kind", "Choose report or still stuck.");
    const reason = kind === "report" ? String(body.reason || "") : null;
    if (kind === "report" && !REPORT_REASONS.includes(reason)) throw new HttpError(400, "bad-reason", "Choose what’s wrong.");
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
    const steps = resolvePlan(tutorialById(s.tutorial_id, ctx.env) || { intake: [], steps: [] }, JSON.parse(s.context));
    const stepId = steps.some((x) => x.id === body.step_id) ? body.step_id : null;
    await run(ctx.db, `INSERT INTO tutorial_feedback (id, tutorial_id, plan_version, step_id, kind, reason, note, test, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, newId("tfb"), s.tutorial_id, s.plan_version, stepId, kind, reason, note || null,
    isLocal(ctx.env) ? 1 : 0, iso(ctx.now));
    await bump(ctx, kind === "report" ? "report" : "still-stuck", s.tutorial_id);
    return { status: 201, body: { received: true } };
  });

  on("DELETE", "/mentor/tutorial-sessions/:id", async (ctx, params) => {
    const p = h.need(ctx, "account");
    const s = await ownedSession(ctx, p.id, params.id);
    await eraseSession(ctx, s, "deleted-by-learner");
    await bump(ctx, "session.deleted", s.tutorial_id);
    return { body: { deleted: true } };
  });

  // Show me how: a render job for this session's plan and answers.
  on("POST", "/mentor/tutorial-sessions/:id/video", async (ctx, params, body) => {
    const p = await needStarted(ctx, h);
    const s = await ownedSession(ctx, p.id, params.id);
    const requestId = cleanRequestId(body.request_id);
    if (body.confirm !== true) throw new HttpError(400, "confirm", "Please confirm before a video is made.");
    const prior = await first(ctx.db, "SELECT * FROM tutorial_jobs WHERE account_id = ? AND request_id = ?", p.id, requestId);
    if (prior) return { body: { duplicate: true, job: jobView(prior), video: await videoUsage(ctx, p.id) } };
    const t = tutorialById(s.tutorial_id, ctx.env);
    if (!t || t.version !== s.plan_version || t.sha256 !== s.plan_sha256) {
      throw new HttpError(409, "plan-updated", "This tutorial’s steps were updated. Please start it again to get the current steps.");
    }
    const existing = await first(ctx.db, `SELECT * FROM tutorial_jobs WHERE session_id = ? AND account_id = ?
      AND state IN ('queued', 'generating', 'rendering', 'ready') ORDER BY created_at DESC LIMIT 1`, s.id, p.id);
    if (existing && (existing.state !== "ready" || body.again !== true)) {
      return { body: { existing: true, job: jobView(existing), video: await videoUsage(ctx, p.id) } };
    }
    const { plan } = await planFor(ctx.db, p.id, ctx.now);
    const why = await videoUnavailable(ctx, plan);
    if (why) throw new HttpError(503, why.code, why.message, { video: await videoUsage(ctx, p.id) });
    const L = videoLimits(ctx.env);
    if (await h.limited(ctx, "tutorial-video")) throw new HttpError(429, "slow-down", "Please wait a minute and try again.");
    const today = (await first(ctx.db, "SELECT COUNT(*) AS n FROM tutorial_jobs WHERE account_id = ? AND created_at >= ?",
      p.id, `${iso(ctx.now).slice(0, 10)}T00:00:00.000Z`)).n;
    if (today >= L.jobs_per_account_per_day) {
      throw new HttpError(429, "daily-limit", "You’ve reached today’s limit for tutorial videos. Nothing was counted. Please try tomorrow.");
    }
    const running = (await first(ctx.db, `SELECT COUNT(*) AS n FROM tutorial_jobs WHERE account_id = ? AND state IN
      ('queued', 'generating', 'rendering')`, p.id)).n;
    if (running >= L.concurrent_jobs_per_account) {
      throw new HttpError(429, "one-at-a-time", "One video is already being made. Please wait for it to finish.");
    }
    const ma = await first(ctx.db, "SELECT * FROM mentor_accounts WHERE account_id = ?", p.id);
    const periodStart = iso(periodOf(ma.anchor_at, ctx.now).start);
    const allowance = allowanceFor(ctx.env, plan);
    const per = allowancePer(ctx.env, plan);
    const scope = usedScope(per, p.id, plan.id, periodStart);
    const id = newId("tjob");
    // The reservation: one statement, so simultaneous requests can never take more than the allowance.
    const res = await run(ctx.db, `INSERT OR IGNORE INTO tutorial_jobs (id, account_id, session_id, request_id, period_start, plan_id,
      state, allocation, test, created_at) SELECT ?, ?, ?, ?, ?, ?, 'queued', 'reserved', ?, ?
      WHERE (SELECT COUNT(*) FROM tutorial_jobs WHERE ${scope.where} AND allocation IN ('reserved', 'counted')) < ?`,
    id, p.id, s.id, requestId, periodStart, plan.id, isLocal(ctx.env) ? 1 : 0, iso(ctx.now), ...scope.args, allowance);
    if (!res.meta.changes) {
      const again = await first(ctx.db, "SELECT * FROM tutorial_jobs WHERE account_id = ? AND request_id = ?", p.id, requestId);
      if (again) return { body: { duplicate: true, job: jobView(again), video: await videoUsage(ctx, p.id) } };
      await bump(ctx, "video.blocked", t.id);
      throw new HttpError(402, "video-allowance-used", per === "account"
        ? "You’ve used your free personalized tutorial. The written steps and the walk-through still work."
        : "You’ve used this month’s tutorial videos. The written steps and the walk-through still work.",
        { video: await videoUsage(ctx, p.id) });
    }
    if (!(await takeBudget(ctx))) {
      await run(ctx.db, "UPDATE tutorial_jobs SET state = 'canceled', allocation = 'released', error = 'budget', finished_at = ? WHERE id = ?", iso(ctx.now), id);
      await run(ctx.db, "UPDATE tutorial_control SET paused = 1, reason = 'budget reached', changed_at = ? WHERE id = 1", iso(ctx.now));
      throw new HttpError(503, "video-paused", "Personalized videos are paused for the moment. Nothing was counted.", { video: await videoUsage(ctx, p.id) });
    }
    await bump(ctx, "video.requested", t.id);
    await h.audit(ctx, "tutorial.video", id, { tutorial: t.id, version: t.version });
    const job = await first(ctx.db, "SELECT * FROM tutorial_jobs WHERE id = ?", id);
    return { status: 201, body: { job: jobView(job), video: await videoUsage(ctx, p.id) } };
  });

  on("GET", "/mentor/tutorial-jobs/:id", async (ctx, params) => {
    const p = h.need(ctx, "account");
    const j = await first(ctx.db, "SELECT * FROM tutorial_jobs WHERE id = ? AND account_id = ?", params.id, p.id);
    if (!j || j.session_id === "deleted") throw new HttpError(404, "no-job", "That video isn’t here.");
    return { body: { job: jobView(j), video: await videoUsage(ctx, p.id) } };
  });

  on("POST", "/mentor/tutorial-jobs/:id/cancel", async (ctx, params) => {
    const p = h.need(ctx, "account");
    const res = await run(ctx.db, `UPDATE tutorial_jobs SET state = 'canceled', allocation = 'released', error = 'canceled-by-learner',
      finished_at = ? WHERE id = ? AND account_id = ? AND state IN ('queued', 'generating', 'rendering')`, iso(ctx.now), params.id, p.id);
    const j = await first(ctx.db, "SELECT * FROM tutorial_jobs WHERE id = ? AND account_id = ?", params.id, p.id);
    if (!j) throw new HttpError(404, "no-job", "That video isn’t here.");
    if (res.meta.changes) await bump(ctx, "video.canceled", "all");
    return { body: { canceled: Boolean(res.meta.changes), job: jobView(j), video: await videoUsage(ctx, p.id) } };
  });

  on("GET", "/mentor/tutorial-jobs/:id/video", async (ctx, params) => {
    const p = h.need(ctx, "account");
    const j = await first(ctx.db, "SELECT * FROM tutorial_jobs WHERE id = ? AND account_id = ? AND state = 'ready'", params.id, p.id);
    if (!j || !j.video_key || !ctx.env.TUTORIAL_STORE) throw new HttpError(404, "no-video", "That video isn’t here.");
    const obj = await ctx.env.TUTORIAL_STORE.get(j.video_key);
    if (!obj) throw new HttpError(404, "no-video", "That video isn’t here.");
    const size = obj.bytes.byteLength;
    const range = rangeOf(ctx.request.headers.get("Range"), size);
    const base = { ...PRIVATE, "Content-Type": "video/mp4", "Accept-Ranges": "bytes", "Content-Disposition": "inline" };
    if (range === "bad") return { response: respond(null, 416, { ...base, "Content-Range": `bytes */${size}` }) };
    if (range) {
      return { response: respond(obj.bytes.slice(range.start, range.end + 1), 206, { ...base,
        "Content-Range": `bytes ${range.start}-${range.end}/${size}`, "Content-Length": String(range.end - range.start + 1) }) };
    }
    return { response: respond(obj.bytes, 200, { ...base, "Content-Length": String(size) }) };
  });

  on("GET", "/mentor/tutorial-jobs/:id/captions", async (ctx, params) => {
    const p = h.need(ctx, "account");
    const j = await first(ctx.db, "SELECT * FROM tutorial_jobs WHERE id = ? AND account_id = ? AND state = 'ready'", params.id, p.id);
    if (!j || !j.captions_key || !ctx.env.TUTORIAL_STORE) throw new HttpError(404, "no-captions", "Those captions aren’t here.");
    const obj = await ctx.env.TUTORIAL_STORE.get(j.captions_key);
    if (!obj) throw new HttpError(404, "no-captions", "Those captions aren’t here.");
    return { response: respond(obj.bytes, 200, { ...PRIVATE, "Content-Type": "text/vtt; charset=utf-8" }) };
  });
}

// ------------------------------------------------------------------------------------------------ the render worker's side
// Called by the renderer process (tools/tutorial_worker.mjs), never by a browser: it runs beside the database.

function workerCtx(env, now) {
  return { env, db: env.ACADEMY_DB, now: now || (typeof env.ACADEMY_CLOCK === "function" ? env.ACADEMY_CLOCK() : new Date()) };
}

/** Jobs whose lease ran out: back to the queue, or failed (allowance released) after max_attempts. */
export async function expireLeases(env, now) {
  const ctx = workerCtx(env, now);
  const L = videoLimits(env);
  const stale = await all(ctx.db, "SELECT * FROM tutorial_jobs WHERE state IN ('generating', 'rendering') AND lease_until <= ?", iso(ctx.now));
  for (const j of stale) {
    if (j.attempts >= L.max_attempts) {
      await run(ctx.db, `UPDATE tutorial_jobs SET state = 'failed', allocation = 'released', error = 'timed-out', finished_at = ?,
        lease_until = NULL WHERE id = ? AND state = ? AND lease_until = ?`, iso(ctx.now), j.id, j.state, j.lease_until);
      await bump(ctx, "video.failed", "all");
    } else {
      await run(ctx.db, `UPDATE tutorial_jobs SET state = 'queued', progress = 0, lease_until = NULL, worker = NULL
        WHERE id = ? AND state = ? AND lease_until = ?`, j.id, j.state, j.lease_until);
    }
  }
  return stale.length;
}

/** Takes the oldest queued job, if the total concurrency allows, and prepares its manifest (state generating). */
export async function claimJob(env, workerId, now) {
  const ctx = workerCtx(env, now);
  const L = videoLimits(env);
  await expireLeases(env, ctx.now);
  const busy = (await first(ctx.db, "SELECT COUNT(*) AS n FROM tutorial_jobs WHERE state IN ('generating', 'rendering')")).n;
  if (busy >= L.concurrent_jobs_total) return null;
  const next = await first(ctx.db, "SELECT * FROM tutorial_jobs WHERE state = 'queued' ORDER BY created_at LIMIT 1");
  if (!next) return null;
  const lease = iso(new Date(ctx.now.getTime() + L.lease_seconds * 1000));
  const got = await run(ctx.db, `UPDATE tutorial_jobs SET state = 'generating', attempts = attempts + 1, lease_until = ?, worker = ?,
    started_at = COALESCE(started_at, ?), progress = 0 WHERE id = ? AND state = 'queued'`, lease, workerId, iso(ctx.now), next.id);
  if (!got.meta.changes) return null;
  const s = await first(ctx.db, "SELECT * FROM tutorial_sessions WHERE id = ? AND account_id = ?", next.session_id, next.account_id);
  const t = s && tutorialById(s.tutorial_id, env);
  if (!s || !t || t.version !== s.plan_version || t.sha256 !== s.plan_sha256) {
    await failJob(env, next.id, workerId, s ? "plan-updated" : "session-gone", { retry: false }, ctx.now);
    return null;
  }
  const context = JSON.parse(s.context);
  const manifest = buildManifest(t, cleanContext(t, context), resolvePlan(t, context));
  if (manifest.duration > L.max_video_seconds) {
    await failJob(env, next.id, workerId, "too-long", { retry: false }, ctx.now);
    return null;
  }
  await run(ctx.db, "UPDATE tutorial_jobs SET manifest = ?, output_kind = ?, progress = 5 WHERE id = ? AND worker = ? AND state = 'generating'",
    JSON.stringify(manifest), OUTPUT_KIND, next.id, workerId);
  return { id: next.id, account_id: next.account_id, attempt: next.attempts + 1, manifest };
}

/** The worker's progress, which also renews its lease. Returns false when the job was cancelled or taken away. */
export async function heartbeat(env, jobId, workerId, { state = "rendering", progress = 0 } = {}, now) {
  const ctx = workerCtx(env, now);
  const lease = iso(new Date(ctx.now.getTime() + videoLimits(env).lease_seconds * 1000));
  const r = await run(ctx.db, `UPDATE tutorial_jobs SET state = ?, progress = ?, lease_until = ? WHERE id = ? AND worker = ?
    AND state IN ('generating', 'rendering')`, state, Math.max(0, Math.min(99, Math.round(progress))), lease, jobId, workerId);
  return r.meta.changes > 0;
}

/** A failure: retried while attempts remain and the failure can be retried, otherwise failed with the allowance released. */
export async function failJob(env, jobId, workerId, code, { retry = true, renderMs = 0 } = {}, now) {
  const ctx = workerCtx(env, now);
  const j = await first(ctx.db, "SELECT * FROM tutorial_jobs WHERE id = ?", jobId);
  if (!j) return "missing";
  await run(ctx.db, "UPDATE tutorial_jobs SET render_ms = COALESCE(render_ms, 0) + ? WHERE id = ?", Math.max(0, renderMs | 0), jobId);
  if (retry && j.attempts < videoLimits(env).max_attempts) {
    const r = await run(ctx.db, `UPDATE tutorial_jobs SET state = 'queued', progress = 0, lease_until = NULL, worker = NULL, error = ?
      WHERE id = ? AND worker = ? AND state IN ('generating', 'rendering')`, String(code).slice(0, 60), jobId, workerId);
    return r.meta.changes ? "retrying" : "not-held";
  }
  const r = await run(ctx.db, `UPDATE tutorial_jobs SET state = 'failed', allocation = 'released', error = ?, lease_until = NULL,
    finished_at = ? WHERE id = ? AND worker = ? AND state IN ('generating', 'rendering')`, String(code).slice(0, 60), iso(ctx.now), jobId, workerId);
  if (r.meta.changes) await bump(ctx, "video.failed", "all");
  return r.meta.changes ? "failed" : "not-held";
}

/**
 * Checks a finished render against its manifest, stores it privately and settles the allowance once. Any failed check
 * fails the job (a deterministic render isn't retried): the learner keeps the written steps and the walk-through.
 */
export async function completeJob(env, jobId, workerId, result, now) {
  const ctx = workerCtx(env, now);
  const j = await first(ctx.db, "SELECT * FROM tutorial_jobs WHERE id = ? AND worker = ?", jobId, workerId);
  if (!j || j.state !== "rendering") return { outcome: "not-held" };
  const m = JSON.parse(j.manifest);
  const L = videoLimits(env);
  const bytes = result.video;
  const probe = result.probe || {};
  const report = result.report || {};
  const checks = [
    ["a video file was made", bytes && bytes.byteLength > 1000],
    ["it is an MP4 file", bytes && bytes.byteLength > 12 && String.fromCharCode(...bytes.slice(4, 8)) === "ftyp"],
    ["it is within the size limit", bytes && bytes.byteLength <= L.max_video_bytes],
    ["H.264 video at 1280 by 720", probe.codec === "avc1" && probe.width === m.width && probe.height === m.height],
    ["its length matches the plan", Math.abs((probe.duration || 0) - m.duration) <= 0.5],
    ["every frame was drawn", report.frames === m.frames],
    ["no text overflowed its space", report.overflow === 0],
    ["each step starts on its own frame", Array.isArray(report.scene_frames) && report.scene_frames.length === m.scenes.length
      && report.scene_frames.every((f, i) => f === m.scenes[i].first_frame)],
    ["every caption ends inside the video", m.captions.every((c) => c.end <= m.duration + 0.001 && c.start < c.end)],
    ["every step has a chapter", m.chapters.length === m.scenes.length],
    ["only conceptual pictures", m.scenes.every((s) => !s.visual || ["pause", "callback", "network", "flags", "report", "codeword"].includes(s.visual.kind))],
  ].map(([name, ok]) => ({ name, ok: Boolean(ok) }));
  const renderMs = Math.max(0, result.renderMs | 0);
  if (checks.some((c) => !c.ok)) {
    await run(ctx.db, "UPDATE tutorial_jobs SET checks = ? WHERE id = ?", JSON.stringify(checks), jobId);
    await failJob(env, jobId, workerId, "output-check", { retry: false, renderMs }, ctx.now);
    return { outcome: "failed", checks };
  }
  const store = env.TUTORIAL_STORE;
  const base = `tutorials/${j.account_id}/${j.id}`;
  await store.put(`${base}/video.mp4`, bytes, "video/mp4");
  await store.put(`${base}/captions.vtt`, new TextEncoder().encode(captionsVtt(m)), "text/vtt");
  const r = await run(ctx.db, `UPDATE tutorial_jobs SET state = 'ready', allocation = 'counted', progress = 100, lease_until = NULL,
    video_key = ?, captions_key = ?, video_bytes = ?, video_seconds = ?, render_ms = COALESCE(render_ms, 0) + ?, checks = ?,
    finished_at = ? WHERE id = ? AND worker = ? AND state = 'rendering' AND allocation = 'reserved'`,
  `${base}/video.mp4`, `${base}/captions.vtt`, bytes.byteLength, probe.duration, renderMs, JSON.stringify(checks), iso(ctx.now), jobId, workerId);
  if (!r.meta.changes) {
    // Cancelled (or deleted) while rendering: the files are removed and nothing is counted.
    await store.delete(`${base}/video.mp4`);
    await store.delete(`${base}/captions.vtt`);
    return { outcome: "discarded" };
  }
  await bump(ctx, "video.ready", m.tutorial);
  return { outcome: "ready", checks };
}

// ------------------------------------------------------------------------------------------------ owner
export async function setVideoPaused(db, paused, reason, now) {
  await run(db, "UPDATE tutorial_control SET paused = ?, reason = ?, changed_at = ? WHERE id = 1", paused ? 1 : 0,
    paused ? String(reason || "paused by the owner").slice(0, 200) : null, iso(now));
  if (!paused) return 0;
  // Pausing ends every job not yet delivered: canceled, its allocation released. A worker drawing one stops at its next
  // progress report, and a finished file arriving afterwards is discarded. Written Mentor and free learning stay open.
  const r = await run(db, `UPDATE tutorial_jobs SET state = 'canceled', allocation = 'released', error = 'paused', lease_until = NULL,
    finished_at = ? WHERE state IN ('queued', 'generating', 'rendering')`, iso(now));
  return r.meta.changes;
}

/** Aggregate figures only (no account, no text): for the owner and the HQ's Product, Finance and Customer Experience. */
export async function tutorialReport(db, now) {
  const since = iso(new Date(now.getTime() - 30 * 86400000));
  const events = await all(db, "SELECT event, tutorial_id, test, SUM(n) AS n FROM tutorial_daily WHERE day >= ? GROUP BY event, tutorial_id, test ORDER BY event", since.slice(0, 10));
  const jobs = await first(db, `SELECT COUNT(*) AS jobs, SUM(state = 'ready') AS ready, SUM(state = 'failed') AS failed,
    SUM(state = 'canceled') AS canceled, SUM(allocation = 'counted') AS counted, SUM(render_ms) AS render_ms,
    AVG(CASE WHEN state = 'ready' THEN render_ms END) AS avg_ready_render_ms, SUM(CASE WHEN state = 'failed' THEN render_ms ELSE 0 END) AS failed_render_ms,
    AVG(CASE WHEN state = 'ready' THEN video_seconds END) AS avg_video_seconds, SUM(video_bytes) AS stored_bytes,
    SUM(cost_minor) AS cost_minor, MIN(test) AS all_test FROM tutorial_jobs WHERE created_at >= ?`, since);
  const feedback = await all(db, "SELECT kind, reason, status, test, COUNT(*) AS n FROM tutorial_feedback WHERE created_at >= ? GROUP BY kind, reason, status, test", since);
  return { generated_at: iso(now), window_days: 30, paused: (await control(db)).paused === 1, jobs, events, feedback,
    cost_note: "No paid provider is used, so cost is unknown (null). render_ms is this computer's own compute time.",
    note: "Counts only. Rows marked test=1 are test records." };
}

/** Reports waiting for a person, with their optional notes (the owner's tool). */
export async function openReports(db) {
  return all(db, "SELECT id, tutorial_id, plan_version, step_id, kind, reason, note, created_at, test FROM tutorial_feedback WHERE kind IN ('report', 'still-stuck') AND status = 'new' ORDER BY created_at");
}
