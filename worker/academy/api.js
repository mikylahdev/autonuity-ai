/**
 * AUTONUITY Academy: the learning records, institutions portal and credential service (founder directive, V6 Full
 * Build, Dec 8, 2026; docs/19-autonuity-academy.md).
 *
 * STATUS: tested locally (tools/academy-tests/), never deployed. On Cloudflare this answers 503 until the founder
 * authorizes the public launch (SITE_PHASE "public"); the local prototype (tools/academy_server.mjs) sets
 * ACADEMY_LOCAL, which production never has.
 *
 * Security model
 *  - No passwords and no email addresses for accounts. A learner key (NSK-\u2026), a staff key (NSS-\u2026), a seat code or a
 *    group join code signs a browser in; the server keeps only SHA-256 hashes of them. Sessions are random tokens in
 *    an HttpOnly, SameSite=Strict cookie limited to /api/academy. Every write must come from this site (Origin) as JSON.
 *  - Roles: a learner or guardian sees only their own records; a seat sees only its own enrollment; a facilitator sees
 *    only the groups assigned to them; an institution administrator sees only their own institution; the platform
 *    owner acts only through tools/academy_admin.mjs. Every query is scoped by those ids, so another institution's
 *    records are never even read.
 *  - Scores, eligibility and credentials are decided here with the keys in bank.json. Nothing a browser sends can set
 *    a score, and no role (administrators included) can change a result or issue an unearned credential.
 *  - Credentials are immutable records (database triggers); repeated requests return the same credential.
 *  - Enrolment fees (founder directive, Dec 10, 2026): payments.js. With fees on, a place (paid, subsidized, sponsored
 *    or an institution's) comes before saved progress, assessments and certificates.
 *  - Pay to begin (the founder, Mon Dec 14, 2026: "they need to pay to begin any program"): with fees on, the lessons
 *    themselves (lessons.json, written by the build) are handed out here only, and only to the learner of an enrolment
 *    that holds a place. The public curriculum files are then outlines. With fees off, every enrolment gets them.
 */
import BANK from "./bank.json";
import { needReleased } from "./payments.js";
import { mentorRoutes } from "./mentor.js";
import { purgeAccount, tutorialRoutes } from "./tutorials.js";
import LESSONS from "./lessons.json";
import { deliverCertificate, manageToken, PRIVACY_EMAIL } from "./delivery.js";
import { attestationMet, completedOn, eligibility, routeName, scoreAttempt, ScoringError } from "./scoring.js";
import { AGE_BANDS, GROUP_AGE_BANDS, HttpError, addDays, addHours, ageBand, all, cleanEmail, groupAgeBand, cleanName, cleanText, cleanZone, eraseEnrollmentStatements,
  first, groups, hmacHex, isMinor, iso, nameKeySource, newId, newToken, normalizeCode, randomChars, run, sha256Hex, stableShuffle, stmt,
  zonedDate } from "./util.js";
import { readText, respond, TooLarge } from "../shared.js";
import { accessOf, accountErasureStatements, applicationsOf, commerceMode, commerceOn, freeAccessStatement, institutionPlaces,
  ordersOf, paymentRoutes, POOL_HAS_ROOM, publicPricing, requireAccess, seatPools } from "./payments.js";

export const ACADEMY_PATH = "/api/academy";
export const PROGRAMMES = BANK.programmes;
export const CONFIG = BANK.academy;
const COOKIE = "nsa_session";
const MAX_BODY = 64 * 1024;
const KINDS = ["school", "school-board", "college", "university", "employer", "public-body", "library", "community",
  "care-home", "other"];
// Wording the certificate request form shows. Its hash is stored with every request, so the exact words a person
// agreed to can always be shown (consent records, as for the Early Interest Registry).
export const WORDING = {
  processing: "I am 18 or older, and I consent to AUTONUITY processing the information in this form to issue, "
    + "send and verify this certificate.",
  marketing: "Yes, send me educational resources, research updates and announcements from AUTONUITY. I can "
    + "unsubscribe at any time.",
};

export function academyOpen(env) {
  return env.ACADEMY_LOCAL === "1" || env.SITE_PHASE === "public";
}

function environment(env) {
  return env.ACADEMY_LOCAL === "1" || env.SITE_PHASE !== "public" ? "preview" : "production";
}

function clock(env) {
  return typeof env.ACADEMY_CLOCK === "function" ? env.ACADEMY_CLOCK() : new Date();
}

function reply(status, body, cookies = []) {
  const res = respond(JSON.stringify(body), status, { "Content-Type": "application/json; charset=utf-8" });
  for (const c of cookies) res.headers.append("Set-Cookie", c);
  return res;
}

// ------------------------------------------------------------------------------------------------ entry point
export async function handleAcademy(request, env) {
  if (!academyOpen(env)) {
    return reply(503, { ok: false, code: "not-open", message: commerceOn(env)
      ? "AUTONUITY Academy opens for enrolment when it launches."
      : "AUTONUITY Academy\u2019s online records open when the Academy launches. Every lesson can already be read without an account." });
  }
  if (!env.ACADEMY_DB) return reply(503, { ok: false, code: "not-configured", message: "The Academy\u2019s database is not set up." });
  const url = new URL(request.url);
  const path = url.pathname.slice(ACADEMY_PATH.length).replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();
  const ctx = { env, request, url, db: env.ACADEMY_DB, now: clock(env), cookies: [], principal: null,
    ip: request.headers.get("CF-Connecting-IP") || "local" };
  try {
    const found = match(method, path);
    // Payment providers' webhooks come from their own servers: no cookie and no Origin, but a signed body that their
    // handlers read and verify themselves (payments.js).
    const raw = Boolean(found && found.raw);
    if (!raw && !["GET", "HEAD"].includes(method)) guardWrite(ctx, method);
    if (!found) throw new HttpError(404, "not-found", "Not found.");
    ctx.principal = raw ? null : await currentPrincipal(ctx);
    const body = !raw && ["POST", "PATCH", "PUT"].includes(method) ? await readJson(request) : {};
    const out = await found.handler(ctx, found.params, body);
    // A private file (a learner's own tutorial video or captions: tutorials.js) is sent as it is, never as JSON.
    if (out.response) return out.response;
    return reply(out.status || 200, { ok: true, ...out.body }, ctx.cookies);
  } catch (e) {
    if (e instanceof HttpError) return reply(e.status, { ok: false, code: e.code, message: e.message, ...e.extra }, ctx.cookies);
    if (e instanceof ScoringError) return reply(400, { ok: false, code: "invalid-answer", message: e.message });
    if (e instanceof TooLarge) return reply(413, { ok: false, code: "too-large", message: "That request is too large." });
    console.log(JSON.stringify({ academy_error: String((e && e.message) || e).slice(0, 300), path }));
    return reply(500, { ok: false, code: "error", message: "Something went wrong on our side. Your work up to your last save is kept." });
  }
}

function guardWrite(ctx, method) {
  const origin = ctx.request.headers.get("Origin");
  const allowed = [ctx.url.origin, ctx.env.ACADEMY_ORIGIN].filter(Boolean);
  if (!origin || !allowed.includes(origin)) throw new HttpError(403, "cross-site", "Requests must come from this website.");
  if (method !== "DELETE" && !/^application\/json\b/i.test(ctx.request.headers.get("Content-Type") || "")) {
    throw new HttpError(415, "json-only", "Send JSON.");
  }
}

async function readJson(request) {
  const text = await readText(request, MAX_BODY);
  if (!text.trim()) return {};
  try {
    const v = JSON.parse(text);
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not an object");
    return v;
  } catch {
    throw new HttpError(400, "bad-json", "That request could not be read.");
  }
}

// ------------------------------------------------------------------------------------------------ routes
const ROUTES = [];
function on(method, pattern, handler, opts = {}) {
  ROUTES.push({ method, re: new RegExp(`^${pattern.replace(/:([a-z]+)/g, "(?<$1>[A-Za-z0-9_-]+)")}$`), handler, raw: Boolean(opts.raw) });
}
function match(method, path) {
  for (const r of ROUTES) {
    if (r.method !== method) continue;
    const m = r.re.exec(path);
    if (m) return { handler: r.handler, params: m.groups || {}, raw: r.raw };
  }
  return null;
}

// ------------------------------------------------------------------------------------------------ sessions
function cookieValue(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

/** How long adult-only actions stay open after the key is typed (review of Dec 14, 2026; docs/25). */
export const ADULT_MINUTES = 15;

async function startSession(ctx, kind, principalId, { adult = false } = {}) {
  const token = newToken();
  const hours = CONFIG.limits.session_hours[kind];
  await run(ctx.db, `INSERT INTO academy_sessions (token_hash, kind, principal_id, created_at, expires_at, adult_until)
    VALUES (?, ?, ?, ?, ?, ?)`, await sha256Hex(token), kind, principalId, iso(ctx.now), iso(addHours(ctx.now, hours)),
  adult ? iso(new Date(ctx.now.getTime() + ADULT_MINUTES * 60000)) : null);
  const secure = ctx.url.protocol === "https:" ? "; Secure" : "";
  ctx.cookies.push(`${COOKIE}=${token}; Path=${ACADEMY_PATH}; HttpOnly; SameSite=Strict; Max-Age=${hours * 3600}${secure}`);
}

function endSessionCookie(ctx) {
  const secure = ctx.url.protocol === "https:" ? "; Secure" : "";
  ctx.cookies.push(`${COOKIE}=; Path=${ACADEMY_PATH}; HttpOnly; SameSite=Strict; Max-Age=0${secure}`);
}

async function currentPrincipal(ctx) {
  const token = cookieValue(ctx.request, COOKIE);
  if (!token || token.length > 100) return null;
  const s = await first(ctx.db, "SELECT * FROM academy_sessions WHERE token_hash = ?", await sha256Hex(token));
  if (!s || s.expires_at <= iso(ctx.now)) return null;
  if (s.kind === "account") {
    const a = await first(ctx.db, "SELECT * FROM academy_accounts WHERE id = ?", s.principal_id);
    return a ? { kind: "account", id: a.id, account: a, token, adult_until: s.adult_until || null } : null;
  }
  if (s.kind === "staff") {
    const st = await first(ctx.db, `SELECT s.*, i.status AS institution_status, i.name AS institution_name, i.kind AS
      institution_kind FROM academy_staff s JOIN academy_institutions i ON i.id = s.institution_id WHERE s.id = ?`, s.principal_id);
    if (!st || st.revoked_at || st.institution_status !== "verified") return null;
    return { kind: "staff", id: st.id, staff: st, role: st.role, institution_id: st.institution_id, token };
  }
  const seat = await first(ctx.db, `SELECT s.*, g.archived_at AS group_archived, g.programme AS programme, i.status AS
    institution_status, i.kind AS institution_kind FROM academy_seats s JOIN academy_groups g ON g.id = s.group_id
    JOIN academy_institutions i ON i.id = s.institution_id WHERE s.id = ?`, s.principal_id);
  if (!seat || seat.revoked_at || seat.group_archived || seat.expires_at <= iso(ctx.now) || seat.institution_status !== "verified") return null;
  return { kind: "seat", id: seat.id, seat, institution_id: seat.institution_id, group_id: seat.group_id, token };
}

function need(ctx, ...kinds) {
  if (!ctx.principal) throw new HttpError(401, "signed-out", "Please sign in with your key or code.");
  if (kinds.length && !kinds.includes(ctx.principal.kind)) throw new HttpError(403, "forbidden", "You don\u2019t have access to that.");
  return ctx.principal;
}

function needAdmin(ctx) {
  const p = need(ctx, "staff");
  if (p.role !== "admin") throw new HttpError(403, "admins-only", "Only an administrator of your institution can do that.");
  return p;
}

async function limited(ctx, what) {
  const limiter = ctx.env.ACADEMY_LIMITER;
  if (!limiter) return false;
  const { success } = await limiter.limit({ key: `academy:${what}:${ctx.ip}` });
  return !success;
}

async function audit(ctx, action, target, detail = null, institutionId = null) {
  const p = ctx.principal;
  await run(ctx.db, `INSERT INTO academy_audit (at, actor_type, actor_id, institution_id, action, target, detail)
    VALUES (?, ?, ?, ?, ?, ?, ?)`, iso(ctx.now), p ? p.kind : "public", p ? p.id : null,
  institutionId || (p && p.institution_id) || null, action, target || null, detail ? JSON.stringify(detail) : null);
}

// ------------------------------------------------------------------------------------------------ status, sign-in
on("GET", "/status", async (ctx) => ({ body: {
  open: true, environment: environment(ctx.env), signed_in: ctx.principal ? ctx.principal.kind : null,
  programmes: Object.fromEntries(Object.values(PROGRAMMES).map((p) => [p.id, p.version])),
  thresholds: CONFIG.thresholds, email_delivery: Boolean(ctx.env.ACADEMY_MAILER),
  // The certificate request form shows these exact words, and each request stores their fingerprint.
  wording: WORDING,
  // Enrolment fees (payments.js): off, test or live, and whether a payment can be made here.
  commerce: commerceMode(ctx.env), payments_open: publicPricing(ctx.env).payments_open } }));

on("POST", "/accounts", async (ctx) => {
  if (await limited(ctx, "create")) throw new HttpError(429, "slow-down", "Too many new keys from this connection. Please wait a minute.");
  const key = `NSK${randomChars(24)}`;
  const id = newId("acc");
  await run(ctx.db, "INSERT INTO academy_accounts (id, key_hash, created_at, last_seen_at) VALUES (?, ?, ?, ?)",
    id, await sha256Hex(key), iso(ctx.now), iso(ctx.now));
  await startSession(ctx, "account", id, { adult: true });
  ctx.principal = { kind: "account", id };
  await audit(ctx, "account.create", id);
  return { status: 201, body: { key: formatKey(key), account: { id, created_at: iso(ctx.now) } } };
});

function formatKey(key) {
  return `${key.slice(0, 3)}-${groups(key.slice(3))}`;
}

on("POST", "/session", async (ctx, _, body) => {
  const code = normalizeCode(body.code);
  const fail = async () => {
    if (await limited(ctx, "signin")) throw new HttpError(429, "slow-down", "Too many tries. Please wait a minute and try again.");
    throw new HttpError(401, "bad-code", "That key or code didn\u2019t work. Check it and try again.");
  };
  if (code.length < 12) return fail();
  const hash = await sha256Hex(code);
  if (code.startsWith("NSK")) {
    const a = await first(ctx.db, "SELECT * FROM academy_accounts WHERE key_hash = ?", hash);
    if (!a) return fail();
    // Signing in with the key proves it was kept: that counts as saving it (a non-secret note, never the key).
    await run(ctx.db, "UPDATE academy_accounts SET last_seen_at = ?, key_saved_at = COALESCE(key_saved_at, ?) WHERE id = ?",
      iso(ctx.now), iso(ctx.now), a.id);
    await startSession(ctx, "account", a.id, { adult: true });
    return { body: { signed_in: "account" } };
  }
  if (code.startsWith("NSS")) {
    const st = await first(ctx.db, `SELECT s.* FROM academy_staff s JOIN academy_institutions i ON i.id = s.institution_id
      WHERE s.key_hash = ? AND s.revoked_at IS NULL AND i.status = 'verified'`, hash);
    if (!st) return fail();
    await startSession(ctx, "staff", st.id);
    ctx.principal = { kind: "staff", id: st.id, institution_id: st.institution_id };
    await audit(ctx, "staff.signin", st.id);
    return { body: { signed_in: "staff", role: st.role } };
  }
  if (code.startsWith("JOIN")) return joinGroup(ctx, hash, fail);
  const seat = await first(ctx.db, `SELECT s.* FROM academy_seats s JOIN academy_groups g ON g.id = s.group_id
    JOIN academy_institutions i ON i.id = s.institution_id WHERE s.code_hash = ? AND s.revoked_at IS NULL
    AND s.expires_at > ? AND g.archived_at IS NULL AND i.status = 'verified'`, hash, iso(ctx.now));
  if (!seat) return fail();
  await startSession(ctx, "seat", seat.id);
  return { body: { signed_in: "seat" } };
});

async function joinGroup(ctx, hash, fail) {
  const g = await first(ctx.db, `SELECT g.* FROM academy_groups g JOIN academy_institutions i ON i.id = g.institution_id
    WHERE g.join_hash = ? AND g.join_expires_at > ? AND g.archived_at IS NULL AND i.status = 'verified'`, hash, iso(ctx.now));
  if (!g) return fail();
  const count = (await first(ctx.db, "SELECT COUNT(*) AS n FROM academy_seats WHERE group_id = ?", g.id)).n;
  if (count >= CONFIG.limits.seats_per_group) throw new HttpError(409, "group-full", "This group is full. Ask your facilitator.");
  let seat;
  try {
    [seat] = await makeSeats(ctx, g, 1, "Joined learner");
  } catch (e) {
    if (e instanceof HttpError && e.code === "places-needed") {
      throw new HttpError(402, "places-needed", "This group has no learner places left. Ask your facilitator.");
    }
    throw e;
  }
  await startSession(ctx, "seat", seat.seat_id);
  ctx.principal = { kind: "seat", id: seat.seat_id, institution_id: g.institution_id };
  await audit(ctx, "seat.join", seat.seat_id, { group: g.id });
  return { status: 201, body: { signed_in: "seat", seat_code: seat.code, label: seat.label, minor: isMinor(g.age_band, programmeOf(g.programme)) } };
}

on("DELETE", "/session", async (ctx) => {
  if (ctx.principal) await run(ctx.db, "DELETE FROM academy_sessions WHERE token_hash = ?", await sha256Hex(ctx.principal.token));
  endSessionCookie(ctx);
  return { body: { signed_in: null } };
});

// ------------------------------------------------------------------------------------------------ the learner
on("GET", "/me", async (ctx) => {
  const p = ctx.principal;
  if (!p) return { body: { signed_in: null } };
  if (p.kind === "staff") {
    return { body: { signed_in: "staff", role: p.role, label: p.staff.label,
      institution: { id: p.institution_id, name: p.staff.institution_name, kind: p.staff.institution_kind } } };
  }
  const rows = await all(ctx.db, "SELECT * FROM academy_enrollments WHERE owner_type = ? AND owner_id = ? ORDER BY created_at",
    p.kind, p.id);
  const enrollments = [];
  for (const e of rows) enrollments.push(await enrollmentSummary(ctx, e));
  const body = { signed_in: p.kind, enrollments, commerce: commerceMode(ctx.env) };
  if (p.kind === "account") {
    await run(ctx.db, "UPDATE academy_accounts SET last_seen_at = ? WHERE id = ?", iso(ctx.now), p.id);
    body.guide_confirmed = Boolean(p.account.guide_confirmed_at);
    body.key_saved = Boolean(p.account.key_saved_at);
    body.holds_minor = enrollments.some((e) => e.minor);
    body.adult = adultActive(ctx);
    body.adult_until = body.adult ? p.adult_until : null;
    body.age_bands = AGE_BANDS;
    if (commerceOn(ctx.env)) {
      body.orders = await ordersOf(ctx, p.id);
      body.applications = await applicationsOf(ctx, p.id);
    }
  } else {
    body.seat = { label: p.seat.label, programme: p.seat.programme };
  }
  return { body };
});

/**
 * A key that holds a learner under 18 separates the learner's view from the adult's actions (review of Dec 14, 2026):
 * confirmations, certificate requests, the data download, key changes and deletion need the key typed again, which
 * opens them for ADULT_MINUTES on this device. Creating the key or signing in with it opens them too. A learner using
 * the same device without the key can keep learning, and can't do these.
 */
function adultActive(ctx) {
  const p = ctx.principal;
  return Boolean(p && p.kind === "account" && p.adult_until && p.adult_until > iso(ctx.now));
}

async function holdsMinor(ctx, accountId) {
  const rows = await all(ctx.db, "SELECT programme, age_band FROM academy_enrollments WHERE owner_type = 'account' AND owner_id = ?", accountId);
  return rows.some((r) => isMinor(r.age_band, PROGRAMMES[r.programme]));
}

async function needAdult(ctx) {
  const p = ctx.principal;
  if (!p || p.kind !== "account" || adultActive(ctx)) return;
  if (await holdsMinor(ctx, p.id)) {
    throw new HttpError(403, "adult-check", "A parent or guardian needs to confirm this step. Enter the saved learner key below.");
  }
}

on("POST", "/me/adult", async (ctx, _, body) => {
  const p = need(ctx, "account");
  if (await limited(ctx, "signin")) throw new HttpError(429, "slow-down", "Too many tries. Please wait a minute and try again.");
  const code = normalizeCode(body.key);
  if (!code.startsWith("NSK") || (await sha256Hex(code)) !== p.account.key_hash) {
    throw new HttpError(401, "bad-code", "That isn\u2019t this learner key. Check it and try again.");
  }
  const until = iso(new Date(ctx.now.getTime() + ADULT_MINUTES * 60000));
  await ctx.db.batch([
    stmt(ctx.db, "UPDATE academy_sessions SET adult_until = ? WHERE token_hash = ?", until, await sha256Hex(p.token)),
    stmt(ctx.db, "UPDATE academy_accounts SET key_saved_at = COALESCE(key_saved_at, ?) WHERE id = ?", iso(ctx.now), p.id),
  ]);
  await audit(ctx, "account.adult_check", p.id);
  return { body: { adult: true, adult_until: until } };
});

on("DELETE", "/me/adult", async (ctx) => {
  const p = need(ctx, "account");
  await run(ctx.db, "UPDATE academy_sessions SET adult_until = NULL WHERE token_hash = ?", await sha256Hex(p.token));
  return { body: { adult: false } };
});

/** "I've saved the key": a note that it was saved, tied to this key (a new key starts without it). Never the key itself. */
on("POST", "/me/key-saved", async (ctx, _, body) => {
  const p = need(ctx, "account");
  if (body.confirm !== true) throw new HttpError(400, "confirm", "Please confirm that you\u2019ve saved the learner key.");
  await run(ctx.db, "UPDATE academy_accounts SET key_saved_at = COALESCE(key_saved_at, ?) WHERE id = ?", iso(ctx.now), p.id);
  await audit(ctx, "account.key_saved", p.id);
  return { body: { key_saved: true } };
});

/**
 * A safe restart for a key that was never confirmed as saved (a page reload can hide a new key before it is saved):
 * the same record gets a new key, shown once. Its places, applications and approved offers stay on it. A key that was
 * saved can't be replaced this way; a lost saved key after a payment goes through the reviewed recovery (docs/25).
 */
on("POST", "/me/key/replace", async (ctx) => {
  const p = need(ctx, "account");
  if (p.account.key_saved_at) {
    throw new HttpError(409, "key-saved", "This key was saved, so it can\u2019t be replaced here. Sign in with it, or ask for help if it\u2019s lost.");
  }
  // Only a key that holds no place yet (the review of Dec 14: "a safe restart for an unused, unsaved key"). Such a key
  // holds no child's place, so no adult check is needed, and none is possible: the holder never had the key to type.
  if (await first(ctx.db, "SELECT 1 AS y FROM academy_enrollments WHERE owner_type = 'account' AND owner_id = ? LIMIT 1", p.id)) {
    throw new HttpError(409, "key-in-use", "This key already holds a place, so it can\u2019t be swapped here. If you still have it, "
      + "confirm that it\u2019s saved. If it\u2019s lost after a payment, use \u201CLost your learner key?\u201D on the enrolment page.");
  }
  if (await limited(ctx, "create")) throw new HttpError(429, "slow-down", "Too many new keys from this connection. Please wait a minute.");
  const key = `NSK${randomChars(24)}`;
  const mine = await sha256Hex(p.token);
  await ctx.db.batch([
    stmt(ctx.db, "UPDATE academy_accounts SET key_hash = ?, key_saved_at = NULL WHERE id = ? AND key_saved_at IS NULL", await sha256Hex(key), p.id),
    // Other devices signed in with the old key are signed out; this one stays signed in.
    stmt(ctx.db, "DELETE FROM academy_sessions WHERE kind = 'account' AND principal_id = ? AND token_hash <> ?", p.id, mine),
  ]);
  await audit(ctx, "account.key_replaced", p.id);
  return { body: { key: formatKey(key) } };
});

on("POST", "/me/guide", async (ctx, _, body) => {
  const p = need(ctx, "account");
  if (body.confirm !== true) throw new HttpError(400, "confirm", "Please confirm that you are the adult guiding this learner.");
  await run(ctx.db, "UPDATE academy_accounts SET guide_confirmed_at = COALESCE(guide_confirmed_at, ?) WHERE id = ?", iso(ctx.now), p.id);
  await audit(ctx, "account.guide_confirmed", p.id);
  return { body: { guide_confirmed: true } };
});

on("GET", "/me/export", async (ctx) => {
  const p = need(ctx, "account", "seat");
  await needAdult(ctx);
  const enrollments = await all(ctx.db, "SELECT * FROM academy_enrollments WHERE owner_type = ? AND owner_id = ?", p.kind, p.id);
  const out = [];
  for (const e of enrollments) {
    out.push({ ...e, requirements: JSON.parse(e.requirements),
      progress: await all(ctx.db, "SELECT item_id, status, updated_at FROM academy_progress WHERE enrollment_id = ?", e.id),
      attempts: (await all(ctx.db, "SELECT id, kind, form, started_at, submitted_at, percent, passed, critical_ok FROM academy_attempts WHERE enrollment_id = ?", e.id)),
      attestations: await all(ctx.db, "SELECT kind, by_type, met, created_at, withdrawn_at FROM academy_attestations WHERE enrollment_id = ?", e.id),
      credentials: await all(ctx.db, "SELECT id, credential_type, programme_title, issued_at, issued_on, completed_on, status, holder_name FROM academy_credentials WHERE enrollment_id = ?", e.id),
      certificate_requests: await all(ctx.db, "SELECT id, credential_id, created_at, learner_name, age_group, email, email_role, marketing_consent, marketing_withdrawn_at, delivery FROM academy_certificate_requests WHERE enrollment_id = ? AND deleted_at IS NULL", e.id) });
  }
  return { body: { exported_at: iso(ctx.now), kind: p.kind, enrollments: out } };
});

on("DELETE", "/me", async (ctx) => {
  const p = need(ctx, "account", "seat");
  if (p.kind === "seat") throw new HttpError(403, "institution-managed", "Your institution manages this record. Ask your facilitator to delete it.");
  await needAdult(ctx);
  await deleteEnrollments(ctx, "account", p.id);
  // Mentor: Show Me How (docs/36): the learner's tutorials, videos and captions go with the account.
  await purgeAccount(ctx, p.id);
  await ctx.db.batch([
    // Payment records stay for accounting, without the key, the payer's name or their email address (payments.js).
    ...accountErasureStatements(ctx.db, p.id, iso(ctx.now)),
    stmt(ctx.db, "DELETE FROM academy_sessions WHERE kind = 'account' AND principal_id = ?", p.id),
    stmt(ctx.db, "DELETE FROM academy_accounts WHERE id = ?", p.id),
  ]);
  await audit(ctx, "account.delete", p.id);
  endSessionCookie(ctx);
  return { body: { deleted: true } };
});

/** Deletes learning records. Credentials stay verifiable by their ID, but every stored name and email is erased. */
async function deleteEnrollments(ctx, ownerType, ownerId) {
  const rows = await all(ctx.db, "SELECT id FROM academy_enrollments WHERE owner_type = ? AND owner_id = ?", ownerType, ownerId);
  if (rows.length) await ctx.db.batch(eraseEnrollmentStatements(ctx.db, rows.map((r) => r.id), iso(ctx.now)));
  return rows.length;
}

// ------------------------------------------------------------------------------------------------ enrollments
function programmeOf(id, ctx = null) {
  const p = PROGRAMMES[id];
  if (!p) throw new HttpError(400, "unknown-programme", "That programme doesn\u2019t exist.");
  // A new place only in a programme the roadmap has released (content/catalogue.json, schedule).
  return ctx ? needReleased(ctx, p) : p;
}

on("POST", "/enrollments", async (ctx, _, body) => {
  const p = need(ctx, "account");
  const prog = programmeOf(String(body.programme || ""), ctx);
  if (body.age_band !== undefined && !ageBand(body.age_band)) {
    throw new HttpError(400, "age-band", "Choose who is learning: under 13, 13 to 17, or 18 or older.");
  }
  const band = ageBand(body.age_band);
  if (isMinor(band, prog) && !p.account.guide_confirmed_at) {
    throw new HttpError(403, "guide-required", "A parent, guardian or educator sets up a place for a learner under 18. Please confirm that you are the adult guiding the learner.");
  }
  if (commerceOn(ctx.env)) {
    // With fees on, a place comes from a payment, a sponsored place code or an approved application (payments.js).
    throw new HttpError(402, "enrolment-required", "Enrolling needs a place: paid, subsidized or sponsored.",
      { pricing: publicPricing(ctx.env) });
  }
  const count = (await first(ctx.db, "SELECT COUNT(*) AS n FROM academy_enrollments WHERE owner_type = 'account' AND owner_id = ?", p.id)).n;
  if (count >= CONFIG.limits.enrollments_per_account) throw new HttpError(409, "too-many", "This key already has the most programmes it can hold.");
  const same = (await first(ctx.db, "SELECT COUNT(*) AS n FROM academy_enrollments WHERE owner_type = 'account' AND owner_id = ? AND programme = ?", p.id, prog.id)).n;
  const id = newId("enr");
  const mode = prog.minor ? "guided" : "self";
  const label = `${prog.short} learner ${same + 1}`;
  await ctx.db.batch([
    stmt(ctx.db, `INSERT INTO academy_enrollments (id, owner_type, owner_id, institution_id, group_id, programme, version,
      mode, requirements, label, created_at, updated_at, age_band) VALUES (?, 'account', ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, p.id, prog.id, prog.version, mode, JSON.stringify(prog.requirements), label, iso(ctx.now), iso(ctx.now), band),
    freeAccessStatement(ctx.db, id, iso(ctx.now)),
  ]);
  await audit(ctx, "enrollment.create", id, { programme: prog.id, version: prog.version, mode });
  const e = await first(ctx.db, "SELECT * FROM academy_enrollments WHERE id = ?", id);
  return { status: 201, body: { enrollment: await enrollmentSummary(ctx, e) } };
});

/** The enrollment, if this principal may see it. Staff see only enrollments in groups they may manage. */
async function enrollmentFor(ctx, id, { learnerOnly = false } = {}) {
  const p = need(ctx);
  const e = await first(ctx.db, "SELECT * FROM academy_enrollments WHERE id = ?", id);
  const own = e && ((p.kind === "account" && e.owner_type === "account" && e.owner_id === p.id)
    || (p.kind === "seat" && e.owner_type === "seat" && e.owner_id === p.id));
  if (own) return e;
  if (!learnerOnly && e && p.kind === "staff" && e.institution_id === p.institution_id && await staffCanManageGroup(ctx, e.group_id)) return e;
  // The same answer whether it doesn't exist or belongs to someone else: nothing about other records is revealed.
  throw new HttpError(404, "not-found", "That record doesn\u2019t exist, or you don\u2019t have access to it.");
}

async function staffCanManageGroup(ctx, groupId) {
  const p = ctx.principal;
  if (!p || p.kind !== "staff" || !groupId) return false;
  const g = await first(ctx.db, "SELECT institution_id FROM academy_groups WHERE id = ?", groupId);
  if (!g || g.institution_id !== p.institution_id) return false;
  if (p.role === "admin") return true;
  return Boolean(await first(ctx.db, "SELECT 1 AS y FROM academy_group_staff WHERE group_id = ? AND staff_id = ?", groupId, p.id));
}

async function learningData(ctx, e) {
  const progressRows = await all(ctx.db, "SELECT item_id, status, updated_at FROM academy_progress WHERE enrollment_id = ?", e.id);
  const attempts = await all(ctx.db, `SELECT a.id, a.kind, a.form, a.started_at, a.submitted_at, a.percent, a.passed, a.critical_ok,
    CASE WHEN r.attempt_id IS NOT NULL AND (r.resolved_at IS NULL OR r.resolution = 'not-counted') THEN 1 ELSE 0 END AS review_held
    FROM academy_attempts a LEFT JOIN academy_attempt_reviews r ON r.attempt_id = a.id WHERE a.enrollment_id = ? ORDER BY a.started_at`, e.id);
  const attestations = await all(ctx.db, `SELECT id, kind, by_type, met, created_at, withdrawn_at FROM academy_attestations
    WHERE enrollment_id = ? ORDER BY created_at`, e.id);
  const done = new Set(progressRows.filter((r) => r.status === "done").map((r) => r.item_id));
  return { progressRows, attempts: attempts.map((a) => ({ ...a, passed: a.passed === 1, critical_ok: a.critical_ok === 1, review_held: a.review_held === 1 })),
    attestations: attestations.map((a) => ({ ...a, met: a.met === 1 })), done };
}

function enrollmentProgramme(e) {
  const prog = programmeOf(e.programme);
  return { ...prog, requirements: JSON.parse(e.requirements) };
}

async function enrollmentSummary(ctx, e) {
  const prog = enrollmentProgramme(e);
  const data = await learningData(ctx, e);
  const elig = eligibility(prog, { requirements: prog.requirements }, data, CONFIG.thresholds);
  const credentials = await all(ctx.db, `SELECT id, credential_type, status, issued_at, issued_on, completed_on, name_mode
    FROM academy_credentials WHERE enrollment_id = ? ORDER BY issued_at`, e.id);
  return {
    id: e.id, programme: e.programme, title: prog.title, version: e.version, mode: e.mode, label: e.label,
    institution: Boolean(e.institution_id), created_at: e.created_at, age_band: e.age_band || null,
    minor: isMinor(e.age_band, prog),
    progress: Object.fromEntries(data.progressRows.map((r) => [r.item_id, r.status])),
    attempts: data.attempts, attestations: data.attestations.map(({ kind, by_type, met, created_at, withdrawn_at }) =>
      ({ kind, by_type, met, created_at, withdrawn_at })),
    eligibility: elig, credentials, access: await accessOf(ctx.db, e.id),
  };
}

on("GET", "/enrollments/:id", async (ctx, { id }) => {
  const e = await enrollmentFor(ctx, id);
  return { body: { enrollment: await enrollmentSummary(ctx, e) } };
});

// Pay to begin: the lessons, for the learner (or the guiding adult) of an enrolment with a place. With fees on, an
// enrolment whose place ended (refunded, charged back, removed by the institution) keeps its records but not its
// lessons (402, as for saving progress). Staff see progress in the portal, not lessons.
on("GET", "/enrollments/:id/lessons", async (ctx, { id }) => {
  const e = await enrollmentFor(ctx, id, { learnerOnly: true });
  await requireAccess(ctx, e);
  const lessons = LESSONS.programmes[e.programme];
  if (!lessons) throw new HttpError(404, "not-found", "That programme isn\u2019t available.");
  return { body: { lessons } };
});

on("POST", "/enrollments/:id/progress", async (ctx, { id }, body) => {
  const e = await enrollmentFor(ctx, id, { learnerOnly: true });
  await requireAccess(ctx, e);
  const req = JSON.parse(e.requirements);
  const allowed = new Set([...req.lessons, ...req.practice, ...(req.final && !req.final_graded ? [req.final] : [])]);
  const items = Array.isArray(body.items) ? body.items.map(String) : [String(body.item || "")];
  const status = body.status === "started" ? "started" : "done";
  if (!items.length || items.length > 200 || !items.every((i) => allowed.has(i))) {
    throw new HttpError(400, "unknown-item", "That lesson or task isn\u2019t part of this programme.");
  }
  const batch = items.map((item) => stmt(ctx.db, `INSERT INTO academy_progress (enrollment_id, item_id, status, updated_at)
    VALUES (?, ?, ?, ?) ON CONFLICT (enrollment_id, item_id) DO UPDATE SET
    status = CASE WHEN academy_progress.status = 'done' THEN 'done' ELSE excluded.status END,
    updated_at = CASE WHEN academy_progress.status = 'done' THEN academy_progress.updated_at ELSE excluded.updated_at END`,
  e.id, item, status, iso(ctx.now)));
  batch.push(stmt(ctx.db, "UPDATE academy_enrollments SET updated_at = ? WHERE id = ?", iso(ctx.now), e.id));
  await ctx.db.batch(batch);
  return { body: { enrollment: await enrollmentSummary(ctx, e) } };
});

// ------------------------------------------------------------------------------------------------ attempts
/**
 * An item as an attempt shows it: no keys, qualities, feedback or rationales. Choice options come in an order of their
 * own for each attempt (seeded by the attempt), so the position of an option never gives the answer away.
 */
export function publicItem(item, seed = "") {
  const b = JSON.parse(JSON.stringify(item));
  for (const k of ["why", "explain", "critical"]) delete b[k];
  for (const o of b.options || []) { delete o.correct; delete o.feedback; }
  for (const i of b.items || []) { delete i.answer; delete i.flag; delete i.feedback; delete i.critical; }
  for (const s of b.steps || []) delete s.note;
  if (b.type === "sequence") b.steps = stableShuffle(b.steps, b.id || "");
  if (b.type === "choice" && Array.isArray(b.options)) b.options = stableShuffle(b.options, `${seed}:${b.id || ""}`);
  for (const node of Object.values(b.nodes || {})) {
    delete node.debrief; delete node.outcome; delete node.critical;
    if (node.end) node.end = true;
    for (const c of node.choices || []) { delete c.quality; delete c.feedback; }
  }
  return b;
}

function itemsFor(prog, kind, form) {
  if (kind === "baseline") return prog.baseline || [];
  if (kind === "final") return (prog.forms || {})[form] || [];
  return (prog.task && prog.task.stages) || [];
}

function attemptView(prog, a) {
  const items = itemsFor(prog, a.kind, a.form).map((item) => publicItem(item, a.id));
  const view = { id: a.id, kind: a.kind, form: a.kind === "final" ? a.form : null, started_at: a.started_at,
    submitted_at: a.submitted_at, items };
  if (a.kind === "task") view.task = { title: prog.task.title, summary: prog.task.summary };
  if (a.submitted_at) {
    view.result = JSON.parse(a.result);
    view.percent = a.percent;
    view.passed = a.passed === null ? null : a.passed === 1;
    view.critical_ok = a.critical_ok === 1;
  }
  return view;
}

on("POST", "/enrollments/:id/attempts", async (ctx, { id }, body) => {
  const e = await enrollmentFor(ctx, id, { learnerOnly: true });
  await requireAccess(ctx, e);
  const prog = enrollmentProgramme(e);
  const kind = String(body.kind || "");
  if (!["baseline", "final", "task"].includes(kind)) throw new HttpError(400, "unknown-kind", "Unknown assessment.");
  if (kind === "task" ? !prog.task : !(prog.forms && prog.baseline)) {
    throw new HttpError(400, "no-assessment", "This programme is completed with a facilitator\u2019s check, not an assessment.");
  }
  const open = await first(ctx.db, "SELECT * FROM academy_attempts WHERE enrollment_id = ? AND kind = ? AND submitted_at IS NULL", e.id, kind);
  if (open) return { body: { attempt: attemptView(prog, open), resumed: true } };
  const data = await learningData(ctx, e);
  if (kind === "baseline" && data.attempts.some((a) => a.kind === "baseline" && a.submitted_at)) {
    throw new HttpError(409, "baseline-done", "You\u2019ve already taken the starting check.");
  }
  if (kind !== "baseline") {
    const req = prog.requirements;
    const missing = [...req.lessons, ...req.practice].filter((i) => !data.done.has(i));
    if (missing.length) throw new HttpError(409, "modules-first", `Finish every lesson and practice task first (${missing.length} to go).`);
  }
  let form = "A";
  if (kind === "final") {
    const forms = Object.keys(prog.forms).sort();
    const taken = data.attempts.filter((a) => a.kind === "final").length;
    form = forms[taken % forms.length];
  }
  const attemptId = newId("att");
  await run(ctx.db, "INSERT INTO academy_attempts (id, enrollment_id, kind, form, started_at) VALUES (?, ?, ?, ?, ?)",
    attemptId, e.id, kind, form, iso(ctx.now));
  const a = await first(ctx.db, "SELECT * FROM academy_attempts WHERE id = ?", attemptId);
  return { status: 201, body: { attempt: attemptView(prog, a) } };
});

async function attemptFor(ctx, id) {
  const a = await first(ctx.db, "SELECT * FROM academy_attempts WHERE id = ?", id);
  if (!a) throw new HttpError(404, "not-found", "That record doesn\u2019t exist, or you don\u2019t have access to it.");
  const e = await enrollmentFor(ctx, a.enrollment_id, { learnerOnly: true });
  return { a, e, prog: enrollmentProgramme(e) };
}

on("GET", "/attempts/:id", async (ctx, { id }) => {
  const { a, prog } = await attemptFor(ctx, id);
  const view = attemptView(prog, a);
  const r = await first(ctx.db, "SELECT resolved_at, resolution FROM academy_attempt_reviews WHERE attempt_id = ?", a.id);
  if (r) view.review = r.resolved_at ? r.resolution : "open";
  return { body: { attempt: view } };
});

on("POST", "/attempts/:id/submit", async (ctx, { id }, body) => {
  const { a, e, prog } = await attemptFor(ctx, id);
  await requireAccess(ctx, e);
  if (a.submitted_at) throw new HttpError(409, "already-submitted", "This attempt was already submitted. You can start a new one for free.");
  const items = itemsFor(prog, a.kind, a.form);
  const pass = a.kind === "baseline" ? null : a.kind === "task" ? CONFIG.thresholds.task_pass_percent : CONFIG.thresholds.pass_percent;
  const answers = body.answers && typeof body.answers === "object" ? body.answers : {};
  const scored = scoreAttempt(items, answers, pass);
  // Only the first submission counts: a second, racing submission changes nothing.
  const res = await run(ctx.db, `UPDATE academy_attempts SET submitted_at = ?, answers = ?, score = ?, max = ?, percent = ?,
    critical_ok = ?, passed = ?, result = ? WHERE id = ? AND submitted_at IS NULL`, iso(ctx.now),
  JSON.stringify(answers).slice(0, 60000), scored.score, scored.max, scored.percent, scored.critical_ok ? 1 : 0,
  scored.passed === null ? null : (scored.passed ? 1 : 0), JSON.stringify(scored.items), a.id);
  if (!res.meta || res.meta.changes !== 1) throw new HttpError(409, "already-submitted", "This attempt was already submitted.");
  await audit(ctx, "attempt.submit", a.id, { kind: a.kind, form: a.form, percent: scored.percent, passed: scored.passed,
    critical_ok: scored.critical_ok }, e.institution_id);
  const done = await first(ctx.db, "SELECT * FROM academy_attempts WHERE id = ?", a.id);
  return { body: { attempt: attemptView(prog, done), enrollment: await enrollmentSummary(ctx, e) } };
});

// ------------------------------------------------------------------------------------------------ attestations
async function recordAttestation(ctx, e, body, byType) {
  const prog = enrollmentProgramme(e);
  const kind = String(body.kind || "");
  const route = prog.credential.routes.find((r) => r.attestation === kind);
  if (!route) throw new HttpError(400, "wrong-kind", "This programme doesn\u2019t use that kind of confirmation.");
  if (byType === "account" && kind !== "support" && e.mode !== "guided") {
    throw new HttpError(403, "guide-only", "Only the adult guiding the learner can confirm this.");
  }
  const data = await learningData(ctx, e);
  const req = prog.requirements;
  const missing = [...req.lessons, ...req.practice].filter((i) => !data.done.has(i)).length;
  if (missing) throw new HttpError(409, "activities-first", `Finish the activities first (${missing} to go).`);
  if (route.requires.includes("final") && !data.done.has(req.final)) throw new HttpError(409, "final-first", "Finish the final task first.");
  if (route.requires.includes("task-attempted") && !data.attempts.some((a) => a.kind === "task" && a.submitted_at)) {
    throw new HttpError(409, "task-first", "Complete the final task first.");
  }
  const met = attestationMet(prog.verification, kind, body.detail);
  const detail = JSON.stringify(body.detail && typeof body.detail === "object" ? body.detail : {}).slice(0, 4000);
  const attId = newId("ats");
  await ctx.db.batch([
    stmt(ctx.db, "UPDATE academy_attestations SET withdrawn_at = ? WHERE enrollment_id = ? AND kind = ? AND withdrawn_at IS NULL",
      iso(ctx.now), e.id, kind),
    stmt(ctx.db, `INSERT INTO academy_attestations (id, enrollment_id, kind, by_type, by_id, detail, met, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, attId, e.id, kind, byType, ctx.principal.id, detail, met ? 1 : 0, iso(ctx.now)),
  ]);
  await audit(ctx, "attestation.record", e.id, { kind, met }, e.institution_id);
  return { body: { attestation: { kind, met }, enrollment: await enrollmentSummary(ctx, e) } };
}

on("POST", "/enrollments/:id/attest", async (ctx, { id }, body) => {
  need(ctx, "account");
  const e = await enrollmentFor(ctx, id, { learnerOnly: true });
  await requireAccess(ctx, e);
  await needAdult(ctx);
  return recordAttestation(ctx, e, body, "account");
});

// ------------------------------------------------------------------------------------------------ credentials
function verifiedBy(route, e, byType) {
  if (route.requires.includes("assessment")) return "Final assessment and graded final task scored by the AUTONUITY Academy server";
  // An adult taking a children's programme keeps the programme's observation, by another adult who watched, rather
  // than by a "parent or guardian" (review of Dec 14, 2026).
  const adultLearner = e.owner_type === "account" && e.age_band && !isMinor(e.age_band, enrollmentProgramme(e));
  const who = e.institution_id ? "a facilitator at a verified institution"
    : adultLearner ? "another adult who watched the learner" : "the learner\u2019s parent or guardian";
  if (route.attestation === "picture-prompts") return `Completion confirmed by ${who}, using the programme\u2019s picture prompts`;
  if (route.attestation === "rubric") return `Completion confirmed by ${who}, using the programme\u2019s rubric`;
  if (route.attestation === "support") {
    return byType === "staff" || e.institution_id ? "Completed with support, confirmed by a facilitator at a verified institution"
      : "Completed with support, as reported by the learner (not independently verified)";
  }
  return "Checked by the AUTONUITY Academy server";
}

/**
 * Issues a credential, or returns the one already issued. Eligibility is recomputed here, at the moment of issue.
 * opts: { type, nameMode: 'stored'|'local', holderName, showName, ageGroup }
 */
export async function issueCredential(ctx, e, opts) {
  const prog = enrollmentProgramme(e);
  const data = await learningData(ctx, e);
  const elig = eligibility(prog, { requirements: prog.requirements }, data, CONFIG.thresholds);
  const wanted = opts.type ? [opts.type] : ["achievement", "completion"];
  const route = elig.routes.find((r) => r.eligible && wanted.includes(r.type));
  if (!route) {
    throw new HttpError(409, "not-eligible", "Not every requirement is met yet.", { eligibility: elig });
  }
  const existing = await first(ctx.db, "SELECT * FROM academy_credentials WHERE enrollment_id = ? AND credential_type = ? AND status = 'valid'",
    e.id, route.type);
  if (existing) return { credential: existing, existing: true };
  const revoked = await first(ctx.db, "SELECT id FROM academy_credentials WHERE enrollment_id = ? AND credential_type = ? AND status = 'revoked'",
    e.id, route.type);
  if (revoked) throw new HttpError(409, "revoked", "A credential for this programme was revoked. Please contact us.");
  const ruleRoute = prog.credential.routes.find((r) => routeName(r) === route.route);
  const byType = data.attestations.find((a) => a.met && !a.withdrawn_at)?.by_type || null;
  const id = `NSA-${groups(randomChars(12))}`;
  const name = opts.nameMode === "stored" ? cleanName(opts.holderName) : null;
  const evidence = { checked_at: iso(ctx.now), route: route.route, requirements: route.requirements };
  const issued = iso(ctx.now);
  // Both dates are calendar dates where the learner (or facilitator) is: the zone their browser reports, else UTC.
  const tz = cleanZone(opts.timeZone);
  try {
    await ctx.db.batch([
      stmt(ctx.db, `INSERT INTO academy_credentials (id, enrollment_id, programme, programme_title, audience, credential_type,
        route, version, issued_at, issued_on, completed_on, name_mode, holder_name, name_key, show_name, age_group, verified_by,
        evidence, environment, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'valid')`,
      id, e.id, prog.id, prog.title, prog.audience, route.type, route.route, e.version, issued, zonedDate(issued, tz),
      completedOn(ruleRoute, data, tz, ctx.now), opts.nameMode, name, name ? await sha256Hex(nameKeySource(name)) : null,
      opts.showName && opts.ageGroup === "adult" ? 1 : 0, opts.ageGroup || null, verifiedBy(ruleRoute, e, byType),
      JSON.stringify(evidence), environment(ctx.env)),
      stmt(ctx.db, `INSERT INTO academy_audit (at, actor_type, actor_id, institution_id, action, target, detail)
        VALUES (?, ?, ?, ?, 'credential.issue', ?, ?)`, issued, ctx.principal.kind, ctx.principal.id, e.institution_id, id,
      JSON.stringify({ enrollment: e.id, type: route.type, route: route.route })),
    ]);
  } catch (err) {
    // Two requests at once: the unique index lets exactly one insert succeed. The other gets that same credential.
    if (/UNIQUE/i.test(String(err && err.message))) {
      const winner = await first(ctx.db, "SELECT * FROM academy_credentials WHERE enrollment_id = ? AND credential_type = ? AND status = 'valid'",
        e.id, route.type);
      if (winner) return { credential: winner, existing: true };
    }
    throw err;
  }
  return { credential: await first(ctx.db, "SELECT * FROM academy_credentials WHERE id = ?", id), existing: false };
}

/** The issue date a certificate shows (records made before issued_on existed fall back to the UTC date). */
function issuedOn(c) {
  return c.issued_on || String(c.issued_at).slice(0, 10);
}

function verifyUrl(ctx, id) {
  const origin = ctx.env.ACADEMY_ORIGIN || ctx.url.origin;
  return `${origin}${CONFIG.verification.path}?id=${encodeURIComponent(id)}`;
}

/** Everything a certificate shows, for the people allowed to download it. */
export function certificateData(ctx, c) {
  const cert = CONFIG.certificate;
  const prog = PROGRAMMES[c.programme] || {};
  return {
    id: c.id, type: c.credential_type, title: cert.titles[c.credential_type], programme: c.programme,
    programme_title: c.programme_title, audience: c.audience, version: c.version, issued_on: issuedOn(c),
    completed_on: c.completed_on, name_mode: c.name_mode, name: c.holder_name || null, status: c.status,
    statement: (prog.statement || {})[c.credential_type] || null, verified_by: c.verified_by, environment: c.environment,
    verify_url: verifyUrl(ctx, c.id), issuer: cert.issuer, academy: cert.academy, tagline: cert.tagline,
    founder_name: cert.founder_name, founder_title: cert.founder_title, signature: cert.signature || null,
    disclaimer: cert.disclaimer,
  };
}

on("GET", "/credentials/:id", async (ctx, { id }) => {
  need(ctx);
  const c = await first(ctx.db, "SELECT * FROM academy_credentials WHERE id = ?", String(id).toUpperCase());
  if (!c) throw new HttpError(404, "not-found", "That record doesn\u2019t exist, or you don\u2019t have access to it.");
  await enrollmentFor(ctx, c.enrollment_id);
  return { body: { certificate: certificateData(ctx, c) } };
});

/**
 * The certificate request form (founder directive, Dec 8, 2026). Name, age group, the email of the adult learner or of
 * the parent or legal guardian, the required confirmation, and a separate, optional consent to updates. Issuance never
 * depends on that second consent.
 */
on("POST", "/enrollments/:id/claim", async (ctx, { id }, body) => {
  const p = need(ctx, "account", "seat");
  const e = await enrollmentFor(ctx, id, { learnerOnly: true });
  await requireAccess(ctx, e);
  const prog = enrollmentProgramme(e);
  if (p.kind === "seat" && isMinor(e.age_band, prog)) {
    throw new HttpError(403, "teacher-prints", "Your facilitator prints certificates for this programme. No email address is needed.");
  }
  await needAdult(ctx);
  if (await limited(ctx, "claim")) throw new HttpError(429, "slow-down", "Too many requests. Please wait a minute.");
  const errors = {};
  const name = cleanName(body.name);
  if (!name || name.length > 120 || !/\p{L}/u.test(name)) errors.name = "Enter the learner\u2019s full name (up to 120 characters).";
  // A learner recorded as under 18 gets a certificate through a parent's or guardian's email address only, whatever
  // the form says (review of Dec 14, 2026). A place recorded before age bands existed keeps the form's answer.
  const asked = body.age_group === "adult" ? "adult" : body.age_group === "minor" ? "minor" : null;
  const ageGroup = e.age_band ? (isMinor(e.age_band, prog) ? "minor" : "adult") : asked;
  if (!ageGroup) errors.age_group = "Choose 18 or older, or under 18.";
  const email = cleanEmail(body.email);
  if (!email) errors.email = ageGroup === "minor" ? "Enter the parent\u2019s or legal guardian\u2019s email address." : "Enter your email address.";
  if (body.confirm !== true) errors.confirm = "This confirmation is required to issue the certificate.";
  if (Object.keys(errors).length) throw new HttpError(400, "invalid", "Please check the form.", { errors });
  const issued = await issueCredential(ctx, e, { nameMode: "stored", holderName: name, ageGroup,
    showName: ageGroup === "adult" && body.show_name === true, timeZone: body.time_zone });
  const c = issued.credential;
  const priorRequest = async () => {
    const prior = await first(ctx.db, "SELECT id, delivery FROM academy_certificate_requests WHERE credential_id = ? AND deleted_at IS NULL", c.id);
    return prior && { body: { credential: certificateData(ctx, c), request: { id: prior.id, delivery: prior.delivery }, existing: true } };
  };
  if (issued.existing) {
    // One credential per completion, in one name: a different name is a correction, which only the owner makes.
    if (c.name_mode === "stored" && !c.holder_name) {
      throw new HttpError(409, "name-removed", "The name on this certificate was removed at the holder\u2019s request. Download the certificate from the dashboard, or write to us.");
    }
    if (c.name_mode === "stored" && c.name_key !== await sha256Hex(nameKeySource(name))) {
      throw new HttpError(409, "already-issued", "A certificate was already issued for this programme, in another name. To correct the name, write to us.");
    }
    const prior = await priorRequest();
    if (prior) return prior;
  }
  const [pHash, mHash] = await Promise.all([sha256Hex(WORDING.processing), sha256Hex(WORDING.marketing)]);
  const marketing = body.marketing === true;
  const reqId = newId("req");
  const emailKey = await emailKeyOf(ctx.env, email);
  try {
    await ctx.db.batch([
    stmt(ctx.db, "INSERT OR IGNORE INTO academy_consent_wordings (hash, wording, first_used) VALUES (?, ?, ?)", pHash, WORDING.processing, iso(ctx.now)),
    stmt(ctx.db, "INSERT OR IGNORE INTO academy_consent_wordings (hash, wording, first_used) VALUES (?, ?, ?)", mHash, WORDING.marketing, iso(ctx.now)),
    stmt(ctx.db, `INSERT INTO academy_certificate_requests (id, credential_id, enrollment_id, created_at, learner_name, age_group,
      email, email_key, email_role, processing_consent_at, processing_wording, marketing_consent, marketing_wording, delivery)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'held')`, reqId, c.id, e.id, iso(ctx.now), name, ageGroup, email, emailKey,
    ageGroup === "minor" ? "guardian" : "learner", iso(ctx.now), pHash, marketing ? 1 : 0, marketing ? mHash : null),
    ]);
  } catch (err) {
    // Two requests at the same moment: the database keeps one open request per credential (0002_academy.sql).
    const prior = /UNIQUE/i.test(String(err && err.message)) ? await priorRequest() : null;
    if (prior) return prior;
    throw err;
  }
  await audit(ctx, "certificate.request", c.id, { request: reqId, age_group: ageGroup, marketing }, e.institution_id);
  const delivery = await deliverCertificate(ctx, certificateData(ctx, c), { id: reqId, email, age_group: ageGroup, marketing });
  await run(ctx.db, "UPDATE academy_certificate_requests SET delivery = ?, delivered_at = ? WHERE id = ?", delivery.status,
    delivery.status === "sent" || delivery.status === "outbox" ? iso(ctx.now) : null, reqId);
  return { status: 201, body: { credential: certificateData(ctx, c), request: { id: reqId, delivery: delivery.status,
    attached: delivery.attached, note: delivery.note }, existing: issued.existing } };
});

/** A keyed fingerprint of an email address, so a deletion or withdrawal request can find its records. */
export async function emailKeyOf(env, email) {
  const e = String(email || "").trim().toLowerCase();
  return env.ACADEMY_KEY ? hmacHex(env.ACADEMY_KEY, e) : sha256Hex(`email:${e}`);
}

// ------------------------------------------------------------------------------------------------ verification
function publicCredential(c) {
  const cert = CONFIG.certificate;
  const name = c.name_mode === "local"
    ? { shown: false, note: "This certificate was personalized on the learner\u2019s device. AUTONUITY does not record or verify the names of young learners in institution groups." }
    : !c.holder_name ? { shown: false, note: "The holder has removed their name from our records." }
      : c.age_group !== "adult" ? { shown: false, note: "The names of learners under 18 are never shown or checked here." }
        : c.show_name ? { shown: true, value: c.holder_name }
          : { shown: false, note: "The holder hasn\u2019t chosen to share their name. You can check whether a name matches.", checkable: true };
  return {
    id: c.id, status: c.status, type: c.credential_type, title: cert.titles[c.credential_type], programme: c.programme,
    programme_title: c.programme_title, audience: c.audience, issued_on: issuedOn(c), completed_on: c.completed_on,
    version: c.version, verified_by: c.verified_by, issuer: cert.issuer, environment: c.environment,
    status_reason: c.status === "valid" ? null : c.status_reason, superseded_by: c.superseded_by || null, name,
    disclaimer: cert.disclaimer,
  };
}

const CREDENTIAL_ID = /^NSA-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

function credentialId(text) {
  const raw = normalizeCode(text);
  const id = raw.startsWith("NSA") && raw.length === 15 ? `NSA-${groups(raw.slice(3))}` : "";
  return CREDENTIAL_ID.test(id) ? id : null;
}

on("GET", "/verify", async (ctx) => {
  const id = credentialId(ctx.url.searchParams.get("id"));
  if (!id) throw new HttpError(400, "bad-id", "A credential ID looks like NSA-ABCD-EFGH-JKLM.");
  const c = await first(ctx.db, "SELECT * FROM academy_credentials WHERE id = ?", id);
  if (!c) {
    if (await limited(ctx, "verify")) throw new HttpError(429, "slow-down", "Too many checks. Please wait a minute.");
    throw new HttpError(404, "no-credential", "No credential has this ID. Check the ID on the certificate and try again.");
  }
  return { body: { credential: publicCredential(c) } };
});

on("POST", "/verify/name", async (ctx, _, body) => {
  if (await limited(ctx, "namecheck")) throw new HttpError(429, "slow-down", "Too many checks. Please wait a minute.");
  const id = credentialId(body.id);
  const c = id ? await first(ctx.db, "SELECT * FROM academy_credentials WHERE id = ?", id) : null;
  if (!c || c.name_mode !== "stored" || !c.holder_name || c.age_group !== "adult") {
    throw new HttpError(404, "no-name", "There\u2019s no name to compare for this credential.");
  }
  const given = cleanName(body.name);
  const match = given.length > 0 && (await sha256Hex(nameKeySource(given))) === c.name_key;
  return { body: { match } };
});

// ------------------------------------------------------------------------------------------------ privacy
// "Privacy and data deletion information is clearly accessible" (founder directive, Dec 8, 2026). Every certificate
// email carries a private link (/academy/privacy/#manage=<request>.<token>) to stop updates or erase the name and
// email address. People without the email can ask with the credential ID and the address they used; the answer is
// the same whether or not anything matched, so the form reveals nothing about anyone.

async function requestByToken(ctx, body) {
  const [rid, token] = String(body.manage || "").split(".");
  const expected = rid ? await manageToken(ctx.env, rid) : null;
  const ok = expected && typeof token === "string" && token.length === expected.length
    && [...token].reduce((d, ch, i) => d | (ch.charCodeAt(0) ^ expected.charCodeAt(i)), 0) === 0;
  const r = ok ? await first(ctx.db, "SELECT * FROM academy_certificate_requests WHERE id = ?", rid) : null;
  if (!r) {
    if (await limited(ctx, "privacy")) throw new HttpError(429, "slow-down", "Too many tries. Please wait a minute.");
    throw new HttpError(404, "bad-link", `This link didn\u2019t work. Write to ${PRIVACY_EMAIL} and we\u2019ll help.`);
  }
  return r;
}

async function stopUpdates(ctx, r) {
  if (r.marketing_consent === 1 && !r.marketing_withdrawn_at) {
    await run(ctx.db, "UPDATE academy_certificate_requests SET marketing_withdrawn_at = ? WHERE id = ?", iso(ctx.now), r.id);
  }
}

async function eraseRequest(ctx, r) {
  await ctx.db.batch([
    stmt(ctx.db, `UPDATE academy_certificate_requests SET learner_name = NULL, email = NULL, email_key = NULL,
      marketing_withdrawn_at = CASE WHEN marketing_consent = 1 AND marketing_withdrawn_at IS NULL THEN ? ELSE marketing_withdrawn_at END,
      deleted_at = COALESCE(deleted_at, ?) WHERE id = ?`, iso(ctx.now), iso(ctx.now), r.id),
    stmt(ctx.db, `UPDATE academy_credentials SET holder_name = NULL, name_key = NULL, show_name = 0 WHERE id = ?
      AND (holder_name IS NOT NULL OR name_key IS NOT NULL)`, r.credential_id),
  ]);
}

on("POST", "/privacy/manage", async (ctx, _, body) => {
  const r = await requestByToken(ctx, body);
  const action = String(body.action || "status");
  if (action === "stop-updates") {
    await stopUpdates(ctx, r);
    await run(ctx.db, "INSERT INTO academy_privacy_requests (id, created_at, kind, credential_id, status, done_at) VALUES (?, ?, 'withdraw-marketing', ?, 'done', ?)",
      newId("prv"), iso(ctx.now), r.credential_id, iso(ctx.now));
    await audit(ctx, "privacy.stop_updates", r.id);
  } else if (action === "erase") {
    await eraseRequest(ctx, r);
    await run(ctx.db, "INSERT INTO academy_privacy_requests (id, created_at, kind, credential_id, status, done_at) VALUES (?, ?, 'delete', ?, 'done', ?)",
      newId("prv"), iso(ctx.now), r.credential_id, iso(ctx.now));
    await audit(ctx, "privacy.erase", r.id);
  } else if (action !== "status") throw new HttpError(400, "unknown-action", "Unknown request.");
  const now = await first(ctx.db, "SELECT * FROM academy_certificate_requests WHERE id = ?", r.id);
  const c = await first(ctx.db, "SELECT programme_title, credential_type FROM academy_credentials WHERE id = ?", r.credential_id);
  return { body: { request: { credential_id: r.credential_id, programme_title: c && c.programme_title,
    updates: now.marketing_consent === 1 && !now.marketing_withdrawn_at, erased: Boolean(now.deleted_at) } } };
});

on("POST", "/privacy/requests", async (ctx, _, body) => {
  if (await limited(ctx, "privacy")) throw new HttpError(429, "slow-down", "Too many requests. Please wait a minute.");
  const kind = body.kind === "withdraw-marketing" ? "withdraw-marketing" : body.kind === "delete" ? "delete" : null;
  const id = credentialId(body.credential_id);
  const email = cleanEmail(body.email);
  const errors = {};
  if (!kind) errors.kind = "Choose what you\u2019d like us to do.";
  if (!id) errors.credential_id = "Enter the credential ID from the certificate, for example NSA-ABCD-EFGH-JKLM.";
  if (!email) errors.email = "Enter the email address the certificate was sent to.";
  if (Object.keys(errors).length) throw new HttpError(400, "invalid", "Please check the form.", { errors });
  const key = await emailKeyOf(ctx.env, email);
  const rows = await all(ctx.db, "SELECT * FROM academy_certificate_requests WHERE credential_id = ? AND email_key = ? AND deleted_at IS NULL", id, key);
  for (const r of rows) {
    if (kind === "delete") await eraseRequest(ctx, r);
    else await stopUpdates(ctx, r);
  }
  await run(ctx.db, "INSERT INTO academy_privacy_requests (id, created_at, kind, credential_id, status, done_at) VALUES (?, ?, ?, ?, ?, ?)",
    newId("prv"), iso(ctx.now), kind, id, rows.length ? "done" : "no-match", rows.length ? iso(ctx.now) : null);
  return { body: { message: `If these details match a certificate request, we\u2019ve done what you asked. If you need anything else, write to ${PRIVACY_EMAIL}.` } };
});

// ------------------------------------------------------------------------------------------------ institutions
on("POST", "/institutions/apply", async (ctx, _, body) => {
  if (await limited(ctx, "apply")) throw new HttpError(429, "slow-down", "Too many applications from this connection.");
  const name = cleanText(body.name, 160);
  const kind = KINDS.includes(body.kind) ? body.kind : null;
  const region = cleanText(body.region, 80);
  const role = cleanText(body.role, 80);
  const errors = {};
  if (name.length < 2) errors.name = "Enter the institution\u2019s name.";
  if (!kind) errors.kind = "Choose the kind of institution.";
  if (region.length < 2) errors.region = "Enter the province, state or country.";
  if (role.length < 2) errors.role = "Enter your role, for example Principal or Training lead.";
  if (Object.keys(errors).length) throw new HttpError(400, "invalid", "Please check the form.", { errors });
  const id = newId("ins");
  const reference = `INS-${randomChars(6)}`;
  await run(ctx.db, `INSERT INTO academy_institutions (id, reference, name, kind, region, applicant_role, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`, id, reference, name, kind, region, role, iso(ctx.now));
  await audit(ctx, "institution.apply", id, { kind }, id);
  return { status: 201, body: { reference, status: "pending" } };
});

on("GET", "/institution", async (ctx) => {
  const p = need(ctx, "staff");
  const inst = await first(ctx.db, "SELECT id, reference, name, kind, region, status, verified_at FROM academy_institutions WHERE id = ?", p.institution_id);
  const staff = p.role === "admin"
    ? await all(ctx.db, "SELECT id, role, label, created_at, revoked_at FROM academy_staff WHERE institution_id = ? ORDER BY created_at", p.institution_id)
    : [];
  const groupRows = p.role === "admin"
    ? await all(ctx.db, "SELECT * FROM academy_groups WHERE institution_id = ? ORDER BY created_at", p.institution_id)
    : await all(ctx.db, `SELECT g.* FROM academy_groups g JOIN academy_group_staff gs ON gs.group_id = g.id
        WHERE g.institution_id = ? AND gs.staff_id = ? ORDER BY g.created_at`, p.institution_id, p.id);
  const groupsOut = [];
  for (const g of groupRows) {
    const counts = await first(ctx.db, `SELECT COUNT(*) AS seats, SUM(CASE WHEN revoked_at IS NULL THEN 1 ELSE 0 END) AS active
      FROM academy_seats WHERE group_id = ?`, g.id);
    const facilitators = await all(ctx.db, `SELECT s.id, s.label FROM academy_group_staff gs JOIN academy_staff s ON s.id = gs.staff_id
      WHERE gs.group_id = ?`, g.id);
    groupsOut.push({ id: g.id, name: g.name, programme: g.programme, title: (PROGRAMMES[g.programme] || {}).title, ends_at: g.ends_at,
      archived: Boolean(g.archived_at), seats: counts.seats, active: counts.active || 0, facilitators,
      join_open: Boolean(g.join_hash && g.join_expires_at > iso(ctx.now)), join_expires_at: g.join_expires_at });
  }
  return { body: { institution: inst, me: { id: p.id, role: p.role, label: p.staff.label }, staff, groups: groupsOut,
    commerce: commerceMode(ctx.env), places: commerceOn(ctx.env) ? await institutionPlaces(ctx.db, p.institution_id) : null,
    programmes: Object.values(PROGRAMMES).map((x) => ({ id: x.id, title: x.title, audience: x.audience, minor: x.minor })),
    age_bands: GROUP_AGE_BANDS } };
});

on("POST", "/institution/invites", async (ctx, _, body) => {
  const p = needAdmin(ctx);
  const role = body.role === "admin" ? "admin" : "facilitator";
  const label = cleanText(body.label, 80);
  if (label.length < 2) throw new HttpError(400, "invalid", "Enter a label for this person, for example their role.", { errors: { label: "Required" } });
  const code = `INV${randomChars(12)}`;
  await run(ctx.db, `INSERT INTO academy_invites (code_hash, institution_id, role, label, created_by, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`, await sha256Hex(code), p.institution_id, role, label, p.id, iso(ctx.now),
  iso(addDays(ctx.now, CONFIG.limits.invite_days)));
  await audit(ctx, "invite.create", null, { role });
  return { status: 201, body: { code: `INV-${groups(code.slice(3))}`, role, expires_in_days: CONFIG.limits.invite_days } };
});

on("POST", "/invites/redeem", async (ctx, _, body) => {
  const code = normalizeCode(body.code);
  const inv = code.startsWith("INV") ? await first(ctx.db, `SELECT v.* FROM academy_invites v JOIN academy_institutions i
    ON i.id = v.institution_id WHERE v.code_hash = ? AND v.used_at IS NULL AND v.expires_at > ? AND i.status = 'verified'`,
  await sha256Hex(code), iso(ctx.now)) : null;
  if (!inv) {
    if (await limited(ctx, "signin")) throw new HttpError(429, "slow-down", "Too many tries. Please wait a minute.");
    throw new HttpError(401, "bad-code", "That invitation code didn\u2019t work, or it has expired.");
  }
  const key = `NSS${randomChars(24)}`;
  const staffId = newId("stf");
  const res = await run(ctx.db, "UPDATE academy_invites SET used_at = ?, used_by = ? WHERE code_hash = ? AND used_at IS NULL",
    iso(ctx.now), staffId, inv.code_hash);
  if (!res.meta || res.meta.changes !== 1) throw new HttpError(401, "bad-code", "That invitation code was already used.");
  await run(ctx.db, "INSERT INTO academy_staff (id, institution_id, role, label, key_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    staffId, inv.institution_id, inv.role, cleanText(body.label, 80) || inv.label, await sha256Hex(key), iso(ctx.now));
  await startSession(ctx, "staff", staffId);
  ctx.principal = { kind: "staff", id: staffId, institution_id: inv.institution_id };
  await audit(ctx, "staff.join", staffId, { role: inv.role });
  return { status: 201, body: { key: formatKey(key), role: inv.role } };
});

on("DELETE", "/institution/staff/:id", async (ctx, { id }) => {
  const p = needAdmin(ctx);
  const st = await first(ctx.db, "SELECT * FROM academy_staff WHERE id = ? AND institution_id = ?", id, p.institution_id);
  if (!st) throw new HttpError(404, "not-found", "That record doesn\u2019t exist, or you don\u2019t have access to it.");
  if (st.role === "admin") {
    const admins = (await first(ctx.db, "SELECT COUNT(*) AS n FROM academy_staff WHERE institution_id = ? AND role = 'admin' AND revoked_at IS NULL", p.institution_id)).n;
    if (admins <= 1) throw new HttpError(409, "last-admin", "An institution needs at least one administrator.");
  }
  await ctx.db.batch([
    stmt(ctx.db, "UPDATE academy_staff SET revoked_at = ? WHERE id = ?", iso(ctx.now), id),
    stmt(ctx.db, "DELETE FROM academy_sessions WHERE kind = 'staff' AND principal_id = ?", id),
    stmt(ctx.db, "DELETE FROM academy_group_staff WHERE staff_id = ?", id),
  ]);
  await audit(ctx, "staff.revoke", id);
  return { body: { revoked: true } };
});

/**
 * The facilitator's printable session guide (review of Dec 14, 2026): module and lesson titles with their estimated
 * minutes, as the programme page shows them. Staff only, and never any lesson text, answers or assessment keys.
 */
function sessionGuide(id) {
  const pkg = LESSONS.programmes[id];
  if (!pkg) return null;
  const p = pkg.programme;
  return {
    title: p.title, audience: p.audience, duration: p.duration, note: (p.timing && p.timing.note) || "",
    modules: pkg.modules.map((m) => ({ number: m.number, title: m.title, objective: m.objective, minutes: m.minutes,
      lessons: m.lessons.map((l) => ({ title: l.title, minutes: l.minutes || null })),
      practice: m.practice ? { title: m.practice.title, minutes: m.practice.minutes || null } : null })),
    final: pkg.final ? { title: pkg.final.title, minutes: pkg.final.minutes || null } : null,
  };
}

async function groupFor(ctx, gid) {
  const p = need(ctx, "staff");
  const g = await first(ctx.db, "SELECT * FROM academy_groups WHERE id = ? AND institution_id = ?", gid, p.institution_id);
  if (!g || !(await staffCanManageGroup(ctx, g.id))) throw new HttpError(404, "not-found", "That record doesn\u2019t exist, or you don\u2019t have access to it.");
  return g;
}

on("POST", "/institution/groups", async (ctx, _, body) => {
  const p = needAdmin(ctx);
  const prog = programmeOf(String(body.programme || ""), ctx);
  const name = cleanText(body.name, 80);
  if (name.length < 2) throw new HttpError(400, "invalid", "Name the group, for example Grade 9, Room 12.", { errors: { name: "Required" } });
  const count = (await first(ctx.db, "SELECT COUNT(*) AS n FROM academy_groups WHERE institution_id = ?", p.institution_id)).n;
  if (count >= CONFIG.limits.groups_per_institution) throw new HttpError(409, "too-many", "Your institution has the most groups it can hold.");
  let ends = body.ends_on ? new Date(`${String(body.ends_on).slice(0, 10)}T23:59:59Z`) : addDays(ctx.now, 365);
  if (Number.isNaN(ends.getTime()) || ends <= ctx.now) throw new HttpError(400, "invalid", "The end date must be in the future.", { errors: { ends_on: "Invalid" } });
  if (ends > addDays(ctx.now, 730)) ends = addDays(ctx.now, 730);
  const facilitators = Array.isArray(body.facilitators) ? body.facilitators.map(String).slice(0, 20) : [];
  for (const f of facilitators) {
    if (!(await first(ctx.db, "SELECT 1 AS y FROM academy_staff WHERE id = ? AND institution_id = ? AND revoked_at IS NULL", f, p.institution_id))) {
      throw new HttpError(400, "invalid", "Choose facilitators from your own institution.");
    }
  }
  // The learners' ages, as the institution records them (review of Dec 14, 2026): a seat for a learner under 18 in any
  // programme gets the under-18 rules, so the facilitator prints the certificate and no learner gives an email address.
  const band = body.age_band ? groupAgeBand(body.age_band) : null;
  if (body.age_band && !band) throw new HttpError(400, "invalid", "Choose the learners\u2019 ages.", { errors: { age_band: "Invalid" } });
  const gid = newId("grp");
  await ctx.db.batch([
    stmt(ctx.db, `INSERT INTO academy_groups (id, institution_id, name, programme, created_by, created_at, ends_at, age_band)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, gid, p.institution_id, name, prog.id, p.id, iso(ctx.now), iso(ends), band),
    ...facilitators.map((f) => stmt(ctx.db, "INSERT OR IGNORE INTO academy_group_staff (group_id, staff_id) VALUES (?, ?)", gid, f)),
  ]);
  await audit(ctx, "group.create", gid, { programme: prog.id, age_band: band });
  return { status: 201, body: { group: { id: gid, name, programme: prog.id, ends_at: iso(ends), facilitators, age_band: band,
    minor: isMinor(band, prog) } } };
});

on("PATCH", "/institution/groups/:gid", async (ctx, { gid }, body) => {
  const p = needAdmin(ctx);
  const g = await groupFor(ctx, gid);
  const batch = [];
  if (Array.isArray(body.facilitators)) {
    const ids = body.facilitators.map(String).slice(0, 20);
    for (const f of ids) {
      if (!(await first(ctx.db, "SELECT 1 AS y FROM academy_staff WHERE id = ? AND institution_id = ? AND revoked_at IS NULL", f, p.institution_id))) {
        throw new HttpError(400, "invalid", "Choose facilitators from your own institution.");
      }
    }
    batch.push(stmt(ctx.db, "DELETE FROM academy_group_staff WHERE group_id = ?", g.id),
      ...ids.map((f) => stmt(ctx.db, "INSERT INTO academy_group_staff (group_id, staff_id) VALUES (?, ?)", g.id, f)));
  }
  if (typeof body.name === "string" && cleanText(body.name, 80).length >= 2) {
    batch.push(stmt(ctx.db, "UPDATE academy_groups SET name = ? WHERE id = ?", cleanText(body.name, 80), g.id));
  }
  // The learners' ages can be recorded or corrected later; every seat's place follows. A certificate already issued
  // keeps the age group it was issued with.
  if (body.age_band !== undefined) {
    const band = groupAgeBand(body.age_band);
    if (!band) throw new HttpError(400, "invalid", "Choose the learners\u2019 ages.", { errors: { age_band: "Invalid" } });
    batch.push(stmt(ctx.db, "UPDATE academy_groups SET age_band = ? WHERE id = ?", band, g.id),
      stmt(ctx.db, "UPDATE academy_enrollments SET age_band = ?, updated_at = ? WHERE group_id = ? AND owner_type = 'seat'", band, iso(ctx.now), g.id));
  }
  if (body.archived === true) {
    batch.push(stmt(ctx.db, "UPDATE academy_groups SET archived_at = ?, join_hash = NULL, join_expires_at = NULL WHERE id = ?", iso(ctx.now), g.id),
      stmt(ctx.db, "DELETE FROM academy_sessions WHERE kind = 'seat' AND principal_id IN (SELECT id FROM academy_seats WHERE group_id = ?)", g.id));
  }
  if (batch.length) await ctx.db.batch(batch);
  await audit(ctx, "group.update", g.id, { facilitators: Array.isArray(body.facilitators), archived: body.archived === true,
    age_band: body.age_band !== undefined ? groupAgeBand(body.age_band) : undefined });
  return { body: { updated: true } };
});

async function makeSeats(ctx, g, count, prefix = "Seat") {
  const prog = programmeOf(g.programme);
  const existing = (await first(ctx.db, "SELECT COUNT(*) AS n FROM academy_seats WHERE group_id = ?", g.id)).n;
  // With fees on, each seat uses one of the institution's paid, sponsored or granted places (payments.js).
  const pools = commerceOn(ctx.env) ? await seatPools(ctx.db, g.institution_id, prog.id, count) : null;
  const now = iso(ctx.now);
  const out = [];
  const batch = [];
  for (let i = 0; i < count; i += 1) {
    const code = randomChars(12);
    const seatId = newId("seat");
    const label = `${prefix} ${existing + i + 1}`;
    const enrId = newId("enr");
    const pool = pools ? pools[i] : null;
    batch.push(
      // The pool is checked again as each seat is made, so two requests at once can't use more places than there are.
      stmt(ctx.db, `INSERT INTO academy_seats (id, institution_id, group_id, label, code_hash, created_at, expires_at)
        SELECT ?, ?, ?, ?, ?, ?, ? WHERE ${pool ? POOL_HAS_ROOM : "1 = 1"}`, seatId, g.institution_id, g.id, label,
      await sha256Hex(code), now, g.ends_at, ...(pool ? [pool, pool] : [])),
      stmt(ctx.db, `INSERT INTO academy_enrollments (id, owner_type, owner_id, institution_id, group_id, programme, version, mode,
        requirements, label, created_at, updated_at, age_band) SELECT ?, 'seat', ?, ?, ?, ?, ?, 'institution', ?, ?, ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM academy_seats WHERE id = ?)`,
      enrId, seatId, g.institution_id, g.id, prog.id, prog.version, JSON.stringify(prog.requirements), label, now, now,
      g.age_band || null, seatId),
      pool
        ? stmt(ctx.db, `INSERT INTO academy_enrollment_access (enrollment_id, pathway, source, pool_id, created_at)
            SELECT ?, 'institution', 'pool', ?, ? WHERE EXISTS (SELECT 1 FROM academy_enrollments WHERE id = ?)`, enrId, pool, now, enrId)
        : freeAccessStatement(ctx.db, enrId, now),
    );
    out.push({ seat_id: seatId, enrollment_id: enrId, label, code: groups(code) });
  }
  await ctx.db.batch(batch);
  if (!pools) return out;
  const made = [];
  for (const s of out) if (await first(ctx.db, "SELECT 1 AS y FROM academy_seats WHERE id = ?", s.seat_id)) made.push(s);
  if (!made.length) throw new HttpError(402, "places-needed", "Your institution has no learner places left for this programme.");
  return made;
}

on("POST", "/institution/groups/:gid/seats", async (ctx, { gid }, body) => {
  const g = await groupFor(ctx, gid);
  if (g.archived_at) throw new HttpError(409, "archived", "This group is archived.");
  const count = Math.max(1, Math.min(60, Number.parseInt(body.count, 10) || 0));
  const existing = (await first(ctx.db, "SELECT COUNT(*) AS n FROM academy_seats WHERE group_id = ?", g.id)).n;
  if (existing + count > CONFIG.limits.seats_per_group) throw new HttpError(409, "group-full", `A group holds up to ${CONFIG.limits.seats_per_group} learners.`);
  const seats = await makeSeats(ctx, g, count);
  await audit(ctx, "seats.create", g.id, { count });
  return { status: 201, body: { seats: seats.map(({ seat_id, label, code }) => ({ seat_id, label, code })), group: g.name } };
});

on("POST", "/institution/groups/:gid/join", async (ctx, { gid }, body) => {
  const g = await groupFor(ctx, gid);
  if (g.archived_at) throw new HttpError(409, "archived", "This group is archived.");
  const days = Math.max(1, Math.min(CONFIG.limits.join_code_days * 2, Number.parseInt(body.days, 10) || CONFIG.limits.join_code_days));
  const code = `JOIN${randomChars(8)}`;
  await run(ctx.db, "UPDATE academy_groups SET join_hash = ?, join_expires_at = ? WHERE id = ?", await sha256Hex(code),
    iso(addDays(ctx.now, days)), g.id);
  await audit(ctx, "group.join_code", g.id, { days });
  return { status: 201, body: { code: `JOIN-${groups(code.slice(4))}`, expires_in_days: days } };
});

on("DELETE", "/institution/groups/:gid/join", async (ctx, { gid }) => {
  const g = await groupFor(ctx, gid);
  await run(ctx.db, "UPDATE academy_groups SET join_hash = NULL, join_expires_at = NULL WHERE id = ?", g.id);
  await audit(ctx, "group.join_closed", g.id);
  return { body: { closed: true } };
});

on("GET", "/institution/groups/:gid", async (ctx, { gid }) => {
  const g = await groupFor(ctx, gid);
  const prog = programmeOf(g.programme);
  const seats = await all(ctx.db, "SELECT * FROM academy_seats WHERE group_id = ? ORDER BY created_at", g.id);
  const roster = [];
  for (const s of seats) {
    const e = await first(ctx.db, "SELECT * FROM academy_enrollments WHERE owner_type = 'seat' AND owner_id = ?", s.id);
    const sum = e ? await enrollmentSummary(ctx, e) : null;
    const req = e ? JSON.parse(e.requirements) : { lessons: [], practice: [] };
    const required = [...req.lessons, ...req.practice];
    const modulesDone = e ? Object.values(req.modules || {}).filter((ids) => ids.every((i) => sum.progress[i] === "done")).length : 0;
    const best = (kind) => (sum ? sum.attempts.filter((a) => a.kind === kind && a.submitted_at)
      .reduce((b, a) => (!b || a.percent > b.percent ? a : b), null) : null);
    const fin = best("final");
    const task = best("task");
    const base = best("baseline");
    roster.push({
      seat_id: s.id, enrollment_id: e && e.id, label: s.label, revoked: Boolean(s.revoked_at),
      done: sum ? required.filter((i) => sum.progress[i] === "done").length : 0, required: required.length, modules_done: modulesDone,
      final_done: Boolean(req.final && sum && sum.progress[req.final] === "done"),
      baseline: base && { percent: base.percent }, assessment: fin && { percent: fin.percent, passed: fin.passed, critical_ok: fin.critical_ok },
      task: task && { percent: task.percent, passed: task.passed, critical_ok: task.critical_ok },
      attested: sum ? sum.attestations.some((a) => a.met && !a.withdrawn_at) : false,
      eligible: sum ? sum.eligibility.eligible : [], credentials: sum ? sum.credentials : [],
    });
  }
  return { body: { group: { id: g.id, name: g.name, programme: g.programme, title: prog.title, minor: isMinor(g.age_band, prog),
    age_band: g.age_band || null, ends_at: g.ends_at, archived: Boolean(g.archived_at), join_open: Boolean(g.join_hash && g.join_expires_at > iso(ctx.now)),
    join_expires_at: g.join_expires_at, verification: prog.verification || null, routes: prog.credential.routes,
    guide: sessionGuide(g.programme) }, roster } };
});

async function seatEnrollment(ctx, sid) {
  const p = need(ctx, "staff");
  const s = await first(ctx.db, "SELECT * FROM academy_seats WHERE id = ? AND institution_id = ?", sid, p.institution_id);
  if (!s || !(await staffCanManageGroup(ctx, s.group_id))) throw new HttpError(404, "not-found", "That record doesn\u2019t exist, or you don\u2019t have access to it.");
  const e = await first(ctx.db, "SELECT * FROM academy_enrollments WHERE owner_type = 'seat' AND owner_id = ?", s.id);
  return { s, e };
}

on("POST", "/institution/seats/:sid/reset", async (ctx, { sid }) => {
  const { s } = await seatEnrollment(ctx, sid);
  const code = randomChars(12);
  await ctx.db.batch([
    stmt(ctx.db, "UPDATE academy_seats SET code_hash = ? WHERE id = ?", await sha256Hex(code), s.id),
    stmt(ctx.db, "DELETE FROM academy_sessions WHERE kind = 'seat' AND principal_id = ?", s.id),
  ]);
  await audit(ctx, "seat.reset", s.id);
  return { body: { seat_id: s.id, label: s.label, code: groups(code) } };
});

on("DELETE", "/institution/seats/:sid", async (ctx, { sid }) => {
  const { s } = await seatEnrollment(ctx, sid);
  await ctx.db.batch([
    stmt(ctx.db, "UPDATE academy_seats SET revoked_at = ? WHERE id = ?", iso(ctx.now), s.id),
    stmt(ctx.db, "DELETE FROM academy_sessions WHERE kind = 'seat' AND principal_id = ?", s.id),
    // A seat removed before any work gives its place back; one that was used keeps its place counted as used.
    stmt(ctx.db, `UPDATE academy_enrollment_access SET ended_at = COALESCE(ended_at, ?), ended_reason = COALESCE(ended_reason,
      CASE WHEN EXISTS (SELECT 1 FROM academy_progress pr WHERE pr.enrollment_id = academy_enrollment_access.enrollment_id)
        OR EXISTS (SELECT 1 FROM academy_attempts t WHERE t.enrollment_id = academy_enrollment_access.enrollment_id)
      THEN 'revoked' ELSE 'released' END)
      WHERE enrollment_id IN (SELECT id FROM academy_enrollments WHERE owner_type = 'seat' AND owner_id = ?)`, iso(ctx.now), s.id),
  ]);
  const purged = ctx.url.searchParams.get("purge") === "1" ? await deleteEnrollments(ctx, "seat", s.id) : 0;
  await audit(ctx, "seat.revoke", s.id, { purged });
  return { body: { revoked: true, purged: purged > 0 } };
});

on("POST", "/institution/seats/:sid/attest", async (ctx, { sid }, body) => {
  const { e } = await seatEnrollment(ctx, sid);
  await requireAccess(ctx, e);
  return recordAttestation(ctx, e, body, "staff");
});

on("POST", "/institution/seats/:sid/credential", async (ctx, { sid }, body) => {
  const { e } = await seatEnrollment(ctx, sid);
  await requireAccess(ctx, e);
  const prog = programmeOf(e.programme);
  if (!isMinor(e.age_band, prog)) {
    throw new HttpError(409, "learner-claims", "Adult learners claim their own certificate with the request form, so their name is spelled as they want it.");
  }
  // Young learners' certificates are personalized on the facilitator's device: no name is sent to us or stored.
  const out = await issueCredential(ctx, e, { nameMode: "local", timeZone: body && body.time_zone });
  return { status: out.existing ? 200 : 201, body: { certificate: certificateData(ctx, out.credential), existing: out.existing } };
});

on("GET", "/institution/report", async (ctx) => {
  const p = needAdmin(ctx);
  const rows = await all(ctx.db, `SELECT g.programme AS programme, COUNT(DISTINCT s.id) AS seats,
    COUNT(DISTINCT CASE WHEN pr.item_id IS NOT NULL THEN s.id END) AS active
    FROM academy_groups g LEFT JOIN academy_seats s ON s.group_id = g.id
    LEFT JOIN academy_enrollments e ON e.owner_type = 'seat' AND e.owner_id = s.id
    LEFT JOIN academy_progress pr ON pr.enrollment_id = e.id
    WHERE g.institution_id = ? GROUP BY g.programme`, p.institution_id);
  const creds = await all(ctx.db, `SELECT c.programme, c.credential_type, COUNT(*) AS n FROM academy_credentials c
    JOIN academy_enrollments e ON e.id = c.enrollment_id WHERE e.institution_id = ? AND c.status = 'valid'
    GROUP BY c.programme, c.credential_type`, p.institution_id);
  const attempts = await all(ctx.db, `SELECT e.programme, a.kind, COUNT(*) AS n, SUM(CASE WHEN a.passed = 1 THEN 1 ELSE 0 END) AS passed,
    AVG(a.percent) AS average FROM academy_attempts a JOIN academy_enrollments e ON e.id = a.enrollment_id
    WHERE e.institution_id = ? AND a.submitted_at IS NOT NULL GROUP BY e.programme, a.kind`, p.institution_id);
  return { body: { report: { generated_at: iso(ctx.now), learners: rows, credentials: creds, attempts,
    note: "Counts for your institution only. Registrations, completions and assessed competencies are counted separately." } } };
});

// ------------------------------------------------------------------------------------------------ fees and payments
paymentRoutes(on, { need, needAdmin, needAdult, limited, audit, programmeOf, enrollmentSummary, startSession });

// ------------------------------------------------------------------------------------------------ Mentor allowance and plans
// Subscriptions & usage (Dec 18, 2026): mentor.js. Mentor answers only where a provider is configured (never on Cloudflare yet).
mentorRoutes(on, { need, limited, audit });
tutorialRoutes(on, { need, limited, audit });
