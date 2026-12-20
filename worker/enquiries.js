/**
 * AUTONUITY: workshop and organization requests, the website's side of workshop.enquiry.v1 (docs/contracts/).
 *
 * STATUS: tested locally (tools/academy-tests/enquiries.test.mjs, and the private preview through serve.py and
 * tools/academy_server.mjs); never deployed. Closed in production until the founder authorizes the public launch.
 *
 * Route: POST /api/enquiries. Nothing here reads a request back: there is no GET, and the owner reads saved requests
 * on their own computer (tools/enquiries_admin.mjs).
 *
 * 1. Same-origin posts only: JSON from static/js/site.js, or a plain form post when JavaScript is off.
 * 2. The rules come from enquiry_rules.json, which build.py makes from content/enquiries.json and
 *    content/catalogue.json: the pages that may send a request, the offers each page may name, and the few fields each
 *    page asks for. Offer versions, prices and approvals never come from the browser. Any other field is refused, so
 *    free text, resident or learner details, quiz answers, card data and passwords cannot arrive in a request.
 * 3. Durable acceptance first: the reply says "saved" only once the record is in the database. The same idempotency
 *    key with the same content returns the same reference and creates nothing; the same key with different content
 *    is set aside for a person to review and changes nothing.
 * 4. The Headquarters is reached afterwards, from the server only (enquiries_hq.js), and only once the founder has
 *    connected it. Until then every saved request waits as "blocked", ready for the owner's export.
 *
 * A request books nothing: no invoice, enrolment, calendar hold or marketing task is created here, by a first try
 * or by a retry.
 */
import RULES from "./enquiry_rules.json";
import { hqConfigured, syncPending } from "./enquiries_hq.js";
import { HONEYPOT, sameOrigin, verifyTurnstile } from "./forms.js";
import { escapeHtml, json, page, readText, respond, TooLarge } from "./shared.js";

export const ENQUIRY_PATH = "/api/enquiries";
export const SCHEMA = "workshop.enquiry.v1";
export { RULES };

const MAX_BODY = 16 * 1024;
const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;
const KEY = /^[A-Za-z0-9_-]{16,80}$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const PHONE = /^\+?[0-9 ().-]{7,25}$/;
const META = new Set(["route", "idempotency_key", HONEYPOT, "_elapsed", "cf-turnstile-response"]);
const PARTS = new Set(["morning", "afternoon", "evening", "flexible"]);
const READABLE = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g; // control, zero-width and direction marks

// ------------------------------------------------------------------------------------------------ the route

export async function handleEnquiry(request, env, ctx = null) {
  if (request.method !== "POST") {
    return respond("Method not allowed", 405, { Allow: "POST", "Content-Type": "text/plain; charset=utf-8" });
  }
  const local = env.ENQUIRY_LOCAL === "1";
  const asJson = (request.headers.get("Content-Type") || "").includes("application/json");
  if (!sameOrigin(request)) return answer(asJson, 403, { ok: false, message: RULES.messages.origin });
  // The private development phase: nothing is stored until the founder authorizes the launch. The local prototype
  // keeps requests on the owner's own computer and says so.
  if (!local && env.SITE_PHASE !== "public") return answer(asJson, 503, { ok: false, closed: true, message: RULES.messages.closed });
  if (!env.ENQUIRY_DB) return answer(asJson, 503, { ok: false, state: "unavailable", message: RULES.messages.unavailable });
  if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY) {
    return answer(asJson, 413, { ok: false, message: RULES.messages.too_large });
  }

  let data;
  let isJson;
  try {
    ({ data, isJson } = await readPayload(request));
  } catch (error) {
    if (error instanceof TooLarge) return answer(asJson, 413, { ok: false, message: RULES.messages.too_large });
    return answer(asJson, 400, { ok: false, state: "rejected", message: RULES.messages.unreadable });
  }

  if (env.ENQUIRY_LIMITER) {
    const visitor = request.headers.get("CF-Connecting-IP") || "unknown";
    let allowed = true;
    try {
      ({ success: allowed } = await env.ENQUIRY_LIMITER.limit({ key: `enquiry:${visitor}` }));
    } catch {
      console.error("enquiry rate limiter unavailable"); // fail open: the other checks still apply
    }
    if (!allowed) return answer(isJson, 429, { ok: false, message: RULES.messages.slow_down });
  }
  if (env.TURNSTILE_SECRET && !(await verifyTurnstile(env, data, request))) {
    return answer(isJson, 400, { ok: false, message: RULES.messages.spam_check });
  }

  const now = clock(env);
  const built = await buildPayload(data, now);
  if (built.errors) {
    return isJson ? json(400, { ok: false, state: "rejected", errors: built.errors, message: built.message })
      : errorPage(built, request);
  }
  const flagged = spamSignals(data).length > 0;
  let result;
  try {
    result = await save(env.ENQUIRY_DB, built, { flagged, local, now, connected: hqConfigured(env) });
  } catch (error) {
    // No personal information in logs: the route and an error code are enough.
    console.error(`enquiry save failed: ${built.payload.route} ${errorCode(error)}`);
    return answer(isJson, 503, { ok: false, state: "unavailable", message: RULES.messages.unavailable });
  }
  if (result.state === "review") {
    const body = { ok: false, state: "review", reference: result.reference, message: RULES.messages.review };
    return isJson ? json(409, body) : notice("Already received", RULES.messages.review, result.reference, built.payload.route, 409, local);
  }
  // Downstream, after the answer is settled: it never delays the person or changes what they are told.
  if (result.state === "saved" && !flagged && hqConfigured(env)) {
    const job = syncPending(env, env.ENQUIRY_DB, now).catch((e) => console.error(`enquiry sync failed: ${errorCode(e)}`));
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(job);
  }
  return confirmation(isJson, result, built.payload.route, local);
}

// ------------------------------------------------------------------------------------------------ checking

/** The browser's fields become a workshop.enquiry.v1 payload, or a list of what to fix. Nothing else is kept. */
export async function buildPayload(data, now) {
  const errors = {};
  const route = typeof data.route === "string" ? data.route : "";
  const rules = Object.prototype.hasOwnProperty.call(RULES.routes, route) ? RULES.routes[route] : null;
  if (!rules) return { errors: { _form: RULES.messages.stale }, message: RULES.messages.stale, route: null };
  const fields = rules.fields;
  const unexpected = Object.keys(data).filter((k) => !META.has(k) && k !== "offer" && !Object.prototype.hasOwnProperty.call(fields, k));
  if (unexpected.length) return { errors: { _form: RULES.messages.unexpected }, message: RULES.messages.unexpected, route };

  const text = (name) => {
    const v = data[name];
    if (v === undefined || v === null) return "";
    if (typeof v !== "string") {
      errors[name] = RULES.messages.invalid;
      return "";
    }
    return v.replace(CONTROL, " ").replace(/\s+/g, " ").trim();
  };
  const need = (name, value) => {
    if (!value && fields[name] && fields[name].required && !errors[name]) errors[name] = RULES.messages.required;
    return value;
  };

  // A page with one offer names it itself; a page with several asks which one.
  const offerIds = Object.keys(rules.offers);
  let offerId = text("offer");
  if (!offerId && offerIds.length === 1) [offerId] = offerIds;
  if (!offerId) errors.offer = RULES.messages.choose_offer;
  else if (!Object.prototype.hasOwnProperty.call(rules.offers, offerId)) errors.offer = RULES.messages.offer;

  const org = need("organization", text("organization"));
  if (org) plainName(org, fields.organization.max, "organization", errors);
  const name = need("contact_name", text("contact_name"));
  if (name) plainName(name, fields.contact_name.max, "contact_name", errors);
  let email = need("work_email", text("work_email"));
  if (email) {
    if (email.length > 254 || !EMAIL.test(email)) errors.work_email = RULES.messages.email;
    else email = `${email.slice(0, email.lastIndexOf("@"))}@${email.slice(email.lastIndexOf("@") + 1).toLowerCase()}`;
  }

  let phone = "";
  if (fields.phone) {
    phone = text("phone");
    const digits = phone.replace(/\D/g, "").length;
    if (phone && (!PHONE.test(phone) || digits < 7 || digits > 15)) errors.phone = RULES.messages.phone;
  }

  const options = [];
  const today = torontoDate(now);
  for (const field of ["date_1", "date_2"]) {
    if (!fields[field]) continue;
    const v = need(field, text(field));
    if (!v) continue;
    const problem = dateProblem(v, today);
    if (problem) errors[field] = problem;
    else if (options.some((o) => o.date === v)) errors[field] = RULES.messages.date_twice;
    else options.push({ date: v, part_of_day: "flexible" });
  }
  if (fields.part_of_day) {
    const part = text("part_of_day") || "flexible";
    if (!PARTS.has(part)) errors.part_of_day = RULES.messages.invalid;
    else options.forEach((o) => { o.part_of_day = part; });
  }

  let headcount = null;
  if (fields.headcount) {
    const raw = need("headcount", text("headcount"));
    if (raw) {
      const n = /^\d{1,5}$/.test(raw) ? Number(raw) : NaN;
      const max = fields.headcount.max || 5000;
      if (!Number.isInteger(n) || n < 1 || n > max) errors.headcount = RULES.messages.headcount.replace("{max}", String(max));
      else headcount = n;
    }
  }

  let room = [];
  if (fields.room && data.room !== undefined) {
    const allowed = fields.room.options || RULES.room_options;
    const values = Array.isArray(data.room) ? data.room : [data.room];
    if (values.some((v) => typeof v !== "string" || !allowed.includes(v)) || values.length > allowed.length) {
      errors.room = RULES.messages.invalid;
    } else {
      room = allowed.filter((v) => values.includes(v));
    }
  }

  let marketing = null;
  if (fields.marketing) {
    const v = data.marketing;
    if (v !== undefined && v !== "yes" && v !== true) errors.marketing = RULES.messages.invalid;
    marketing = v === "yes" || v === true;
  }

  let key = data.idempotency_key;
  if (key !== undefined && (typeof key !== "string" || !KEY.test(key))) errors._form = RULES.messages.stale;

  if (Object.keys(errors).length) return { errors, message: RULES.messages.check, route };

  const content = {
    route, offer: { id: offerId, version: rules.offers[offerId] }, organization: { name: org },
    contact: { name, work_email: email, ...(phone ? { phone } : {}) },
    preferred_dates: { timezone: RULES.timezone, options },
    ...(headcount !== null ? { headcount } : {}),
    ...(room.length ? { room_request: room } : {}),
    ...(marketing !== null ? { marketing_choice: marketing } : {}),
  };
  const contentHash = await sha256Hex(JSON.stringify(content));
  // Without JavaScript there is no key from the page: the same content then makes the same key, so a second press
  // of the button, or the browser sending the form again, finds the first request.
  if (key === undefined) key = `nojs_${contentHash.slice(0, 40)}`;
  const createdAt = now.toISOString();
  const payload = {
    schema: SCHEMA,
    enquiry_id: `enq_${randomFrom(BASE32, 26)}`,
    idempotency_key: key,
    created_at: createdAt,
    route,
    offer: content.offer,
    organization: content.organization,
    contact: content.contact,
    preferred_dates: content.preferred_dates,
  };
  if (headcount !== null) payload.headcount = headcount;
  if (room.length) payload.room_request = room;
  if (marketing !== null) {
    payload.marketing_consent = { choice: marketing, purpose: RULES.consent.purpose, copy_version: RULES.consent.version,
      source: route, timestamp: createdAt };
  }
  return { payload, contentHash };
}

function plainName(value, max, name, errors) {
  if (value.length < 2) errors[name] = RULES.messages.too_short;
  else if (value.length > (max || 120)) errors[name] = RULES.messages.too_long.replace("{max}", String(max || 120));
  // A name, not a message: no addresses, links or long numbers (which could be a phone, card or account number).
  else if (/@|https?:|www\.|\d{6,}/i.test(value.replace(/[\s-]/g, ""))) errors[name] = RULES.messages.name_only;
}

function dateProblem(value, today) {
  const m = DATE.exec(value);
  if (!m) return RULES.messages.date;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (d.toISOString().slice(0, 10) !== value) return RULES.messages.date;
  if (value <= today) return RULES.messages.date_future;
  const last = new Date(`${today}T00:00:00Z`);
  last.setUTCDate(last.getUTCDate() + RULES.max_days_ahead);
  if (value > last.toISOString().slice(0, 10)) return RULES.messages.date_far;
  return null;
}

/** Today's date in Toronto, as YYYY-MM-DD. */
export function torontoDate(now) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: RULES.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function spamSignals(data) {
  const signals = [];
  if (data[HONEYPOT] !== undefined && String(data[HONEYPOT]).trim()) signals.push("honeypot filled");
  if (data._elapsed !== undefined && data._elapsed !== null) {
    const ms = Number(data._elapsed);
    if (Number.isNaN(ms)) signals.push("malformed timing field");
    else if (ms < 2500) signals.push("submitted in under 2.5 seconds");
  }
  return signals;
}

// ------------------------------------------------------------------------------------------------ saving

/** Saves once per idempotency key. Returns { state: "saved" | "duplicate" | "review", reference }. */
export async function save(db, built, { flagged = false, local = false, now = new Date(), connected = false } = {}) {
  const { payload, contentHash } = built;
  const key = payload.idempotency_key;
  const known = await db.prepare("SELECT id, reference, content_hash FROM workshop_enquiries WHERE idempotency_key = ?").bind(key).first();
  if (known) return known.content_hash === contentHash ? { state: "duplicate", reference: known.reference } : setAside(db, known, built, now);
  const stamp = now.toISOString();
  const syncState = flagged ? "held" : connected ? "pending" : "blocked";
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const reference = `AUT-${randomFrom(READABLE, 4)}-${randomFrom(READABLE, 4)}`;
    try {
      const r = await db.prepare(`INSERT INTO workshop_enquiries (id, reference, idempotency_key, content_hash, schema, route,
        offer_id, offer_version, payload, state, mode, sync_state, sync_attempts, sync_next_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?) ON CONFLICT(idempotency_key) DO NOTHING`).bind(
        payload.enquiry_id, reference, key, contentHash, SCHEMA, payload.route, payload.offer.id, payload.offer.version,
        JSON.stringify(payload), flagged ? "flagged" : "saved", local ? "local" : "production", syncState,
        syncState === "pending" ? stamp : null, stamp, stamp).run();
      if (r.meta && r.meta.changes === 1) return { state: flagged ? "flagged" : "saved", reference };
      // Another request with this key won the race a moment ago: answer as for a repeat.
      const won = await db.prepare("SELECT id, reference, content_hash FROM workshop_enquiries WHERE idempotency_key = ?").bind(key).first();
      if (!won) throw new Error("enquiry vanished");
      return won.content_hash === contentHash ? { state: "duplicate", reference: won.reference } : setAside(db, won, built, now);
    } catch (error) {
      if (/UNIQUE/i.test(String(error && error.message)) && /reference/i.test(String(error.message))) continue;
      throw error;
    }
  }
  throw new Error("no free reference");
}

async function setAside(db, known, built, now) {
  await db.prepare(`INSERT INTO workshop_enquiry_conflicts (id, idempotency_key, enquiry_id, content_hash, payload, created_at)
    SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM workshop_enquiry_conflicts WHERE idempotency_key = ? AND content_hash = ?)`)
    .bind(`cnf_${randomFrom(BASE32, 26)}`, built.payload.idempotency_key, known.id, built.contentHash, JSON.stringify(built.payload),
      now.toISOString(), built.payload.idempotency_key, built.contentHash).run();
  return { state: "review", reference: known.reference };
}

// ------------------------------------------------------------------------------------------------ answers

function confirmation(isJson, result, route, local) {
  const texts = RULES.routes[route].success || RULES.success;
  const repeat = result.state === "duplicate";
  const notes = [];
  if (repeat) notes.push(RULES.messages.duplicate);
  if (isJson) {
    return json(repeat ? 200 : 201, {
      ok: true, state: result.state === "flagged" ? "saved" : result.state, reference: result.reference,
      title: texts.title, paragraphs: texts.paragraphs, message: texts.paragraphs[0],
      ...(local ? { local_only: true, note: [RULES.messages.local, ...notes].join(" ") } : notes.length ? { note: notes.join(" ") } : {}),
    });
  }
  const paras = texts.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("");
  const localNote = local ? `<p class="fs-local" role="note"><strong>Private preview: nothing was sent.</strong> ${escapeHtml(RULES.messages.local)}</p>` : "";
  return page(texts.title, `<div class="form-success">${localNote}<h1>${escapeHtml(local ? "Saved locally" : texts.title)}</h1>
<p class="fs-meta">${local ? "Local reference" : "Your reference"}: <span class="ref">${escapeHtml(result.reference)}</span></p>
${notes.map((n) => `<p>${escapeHtml(n)}</p>`).join("")}${paras}<p><a href="${escapeHtml(route)}">Back to the page</a></p></div>`,
  repeat ? 200 : 201);
}

function notice(title, message, reference, route, status, local) {
  const localNote = local ? `<p class="fs-local" role="note"><strong>Private preview: nothing was sent.</strong></p>` : "";
  return page(title, `<div class="error-summary">${localNote}<h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>
<p>Reference: <span class="ref">${escapeHtml(reference)}</span></p><p><a href="${escapeHtml(route)}">Back to the page</a></p></div>`, status);
}

function answer(isJson, status, body) {
  if (isJson) return json(status, body);
  return page(status === 503 && body.closed ? "Not open yet" : "Not sent", `<div class="error-summary"><h1>${status === 503 && body.closed
    ? "Not open yet" : "Not sent"}</h1><p>${escapeHtml(body.message || "")}</p><p><a href="/workshops/">Back to workshops</a></p></div>`, status);
}

function errorPage(built, request) {
  const origin = new URL(request.url).origin;
  const referer = request.headers.get("Referer") || "";
  const back = referer.startsWith(`${origin}/`) ? referer : "/workshops/";
  const labels = (built.route && RULES.routes[built.route] && RULES.routes[built.route].labels) || RULES.labels || {};
  const items = Object.entries(built.errors)
    .map(([name, msg]) => `<li>${name === "_form" ? "" : `<b>${escapeHtml(labels[name] || "This field")}:</b> `}${escapeHtml(msg)}</li>`).join("");
  return page("Please check the form", `<div class="error-summary"><h1>Please check the form</h1><ul>${items}</ul>
<p><a href="${escapeHtml(back)}">Go back to the form</a> and try again. Nothing was saved.</p></div>`, 400);
}

// ------------------------------------------------------------------------------------------------ helpers

async function readPayload(request) {
  const type = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json" && type !== "application/x-www-form-urlencoded") throw new Error("unsupported content type");
  const raw = await readText(request, MAX_BODY);
  if (type === "application/json") {
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("not an object");
    return { data, isJson: true };
  }
  const data = {};
  for (const [key, value] of new URLSearchParams(raw)) data[key] = key in data ? [].concat(data[key], value) : value;
  return { data, isJson: false };
}

function clock(env) {
  return typeof env.ENQUIRY_CLOCK === "function" ? env.ENQUIRY_CLOCK() : new Date();
}

function randomFrom(alphabet, n) {
  // 256 is a multiple of 32, so every letter is equally likely.
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function errorCode(error) {
  return String((error && (error.code || error.name)) || "error").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
}
