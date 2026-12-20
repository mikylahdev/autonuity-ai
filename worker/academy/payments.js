/**
 * AUTONUITY Academy: enrolment fees, payments, places, subsidies and sponsorship (founder directive of Dec 10, 2026;
 * docs/20-autonuity-academy-payments.md).
 *
 * STATUS: test mode only, tested on this Mac against stand-ins for Stripe and PayPal (tools/test_providers.mjs). No
 * provider account exists and no key is configured, so nothing can be charged. Live payments need the founder's
 * explicit approval of the commercial launch, "commerce": "live" in content/pricing.json and the secrets in docs/20.
 *
 * Rules
 *  - Every amount is computed here from pricing.json (built from content/pricing.json, which the HQ export also
 *    carries). A browser says only what it wants (a programme, a pathway, a way to pay), never an amount.
 *  - Card details never reach this server: Stripe's and PayPal's hosted pages take them.
 *  - Access follows only a verified payment (a signed webhook, or the provider's own answer to a request this server
 *    made), an owner-approved place, a sponsored place code or an institution's paid places. Each payment is checked
 *    against its order (amount, currency, test or live) first; anything unexpected waits for a person ("review").
 *  - Duplicates: one active order per learner place, an idempotency key on every request to a provider, each provider
 *    event handled once, and fulfilment that is safe to run twice at once. A second payment for a place that is
 *    already paid gives no second place: it is flagged for the owner to refund.
 *  - Test and live never mix: test mode runs only on the local prototype, with test keys; live only on the public
 *    site, with live keys.
 */
import BANK from "./bank.json";
import PRICING from "./pricing.json";
// The household offers and their approvals, built from content/catalogue.json (generator/catalogue.py).
import CATALOGUE from "./catalogue.json";
import { deliverMessage, emailHeader, markBytes, markParts } from "./delivery.js";
import { AGE_BANDS, HttpError, addDays, ageBand, all, cleanEmail, cleanName, cleanText, first, groups, hmacHex, isMinor, iso,
  newId, normalizeCode, randomChars, run, sha256Hex, stmt } from "./util.js";
import { readText } from "../shared.js";

export { PRICING, CATALOGUE };
const PROGRAMMES = BANK.programmes;
const STRIPE_API = "https://api.stripe.com";
/** Pinned, so a change on Stripe's side never changes what this code sends or receives (verified Dec 10, 2026). */
export const STRIPE_VERSION = "2026-11-18.endive";
const PAYPAL_API = { test: "https://api-m.sandbox.paypal.com", live: "https://api-m.paypal.com" };
const WEBHOOK_MAX = 512 * 1024;
/** Seconds a Stripe signature stays valid: Stripe's own default tolerance. */
const SIGNATURE_TOLERANCE = 300;

// Order states. "Active" orders hold their learner place (one at a time, by a unique index); "waiting" ones can still
// be paid; "paid-like" ones gave a place.
const ACTIVE = ["open", "pending", "paid", "partially_refunded", "disputed"];
const WAITING = ["open", "pending", "expired", "canceled", "failed", "invoiced", "requested", "quoted"];
const PAID_LIKE = ["paid", "partially_refunded", "disputed"];
const inList = (xs) => xs.map((x) => `'${x}'`).join(", ");

/** The exact words people agree to; each order keeps the fingerprint of the words it was made with. */
export const ORDER_WORDING = {
  payer: "I am 18 or older, and I am the learner or the learner’s parent or legal guardian.",
  household: "I am 18 or older. Each invitation is for one person, and a parent or guardian sets up the place of a "
    + "learner under 18.",
  institution: "I agree that AUTONUITY may use these contact details to answer this request, prepare a "
    + "quotation or invoice and arrange the enrolment.",
  sponsorship: "I agree that AUTONUITY may use these contact details to answer this offer, arrange the "
    + "sponsorship and report on the places it funds.",
};

/** Why a learner asks for a subsidized or sponsored place: a category, never a document or an explanation. */
export const REASONS = {
  "household-income": "The standard fee is a barrier for our household",
  homeschool: "We are a homeschool family",
  student: "I am a student without funding for this learning",
  community: "I am learning through a community or nonprofit programme",
  "work-transition": "I am between jobs or returning to work",
  other: "Another financial barrier",
};
export const SPONSOR_TYPES = { individual: "An individual", company: "A company", foundation: "A foundation",
  philanthropic: "A philanthropic organization", other: "Another kind of organization" };
/**
 * Who is asking for places (Round 2 revised review, Dec 15, 2026). The school rates in content/pricing.json apply only to
 * a school whose eligibility a person has checked; every other kind of institution gets a written quotation, unless the
 * founder approves a rate for it.
 */
export const INSTITUTION_TYPES = { school: "A school (kindergarten to grade 12)", postsecondary: "A college or university",
  company: "A company or employer", retirement: "A retirement home or seniors\u2019 residence", library: "A library",
  public: "A public institution or government body", community: "A community organization or charity",
  other: "Another kind of organization" };
export const FOCUS = { students: "Underserved students", schools: "Schools", communities: "Communities",
  any: "Wherever the need is greatest" };
export const PAY_PREFS = { bank: "Bank transfer", wise: "Wise Business", "stripe-invoice": "An invoice paid online through Stripe" };

// ------------------------------------------------------------------------------------------------ mode
/** off, test or live. The local prototype and its tests may run with fees off; they never run live. */
export function commerceMode(env) {
  if (env.ACADEMY_LOCAL === "1") {
    if (env.ACADEMY_COMMERCE === "off" || env.ACADEMY_COMMERCE === "test") return env.ACADEMY_COMMERCE;
    return PRICING.commerce === "off" ? "off" : "test";
  }
  return PRICING.commerce;
}

export function commerceOn(env) {
  return commerceMode(env) !== "off";
}

/** Test payments only on the local prototype, live payments only on the public site; anywhere else, none. */
export function paymentsAllowed(env) {
  const mode = commerceMode(env);
  if (mode === "test") return env.ACADEMY_LOCAL === "1";
  if (mode === "live") return env.SITE_PHASE === "public" && env.ACADEMY_LOCAL !== "1";
  return false;
}

function needCommerce(ctx) {
  if (!commerceOn(ctx.env)) throw new HttpError(409, "no-fees", "AUTONUITY Academy has no fees at the moment: enrolment is free.");
}

// ------------------------------------------------------------------------------------------------ money
export function decimal(cents) {
  return (cents / 100).toFixed(2);
}

/** 35 Canadian dollars, 7.50 Canadian dollars, 1 Canadian dollar: never a currency symbol before a number (generator/checks.py). */
export function money(cents) {
  const n = cents % 100 === 0 ? String(cents / 100) : decimal(cents);
  return `${n.replace(/\B(?=(\d{3})+(?!\d))/g, ",")} ${cents === 100 ? PRICING.currency_label.replace(/s$/, "") : PRICING.currency_label}`;
}

const CURRENCY_LABELS = { usd: "US dollars", cad: "Canadian dollars" };
// The school rates and the sponsorship benchmark keep the currency they were set in (content/pricing.json, Dec 16, 2026).
const INST_CURRENCY = PRICING.institutional.currency || PRICING.currency;
const SPONSOR_CURRENCY = PRICING.sponsorship.currency || PRICING.currency;

/**
 * An amount in words in its own currency: "49 Canadian dollars" for a household pass, never "US dollars", and the
 * Academy's fees exactly as money() writes them (content/catalogue.json: USD is never shown as CAD, or the reverse).
 */
export function moneyIn(cents, currency) {
  const c = String(currency || "").toLowerCase();
  if (c === PRICING.currency) return money(cents);
  const label = CURRENCY_LABELS[c];
  if (!label) throw new Error(`No words for the currency ${currency}.`);
  const n = cents % 100 === 0 ? String(cents / 100) : decimal(cents);
  return `${n.replace(/\B(?=(\d{3})+(?!\d))/g, ",")} ${cents === 100 ? label.replace(/s$/, "") : label}`;
}

/** "25.00" -> 2500. Anything else (a malformed amount) is NaN, which never matches an order. */
function centsOf(value) {
  const v = String(value && typeof value === "object" ? value.value : value || "");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(v)) return Number.NaN;
  const [whole, frac = ""] = v.split(".");
  return Number(whole) * 100 + Number(`${frac}00`.slice(0, 2));
}

const pathwayOf = (id) => PRICING.individual.find((x) => x.id === id);

/** The tier sizes whose rate still waits for the founder's confirmation: a written quotation until then. */
export function pendingTiers() {
  const c = PRICING.institutional.confirmation || {};
  return c.status === "confirmed" ? [] : (c.tiers || []);
}

/**
 * The school rate for this many learners, or null: only for a school, only at a published size, and never at a size
 * whose rate is still being confirmed. A rate found here is still applied only once a person has checked the
 * school's eligibility (payments_owner.js).
 */
export function schoolRate(type, students) {
  if (type !== PRICING.institutional.applies_to) return null;
  const t = PRICING.institutional.tiers.find((x) => x.students === students);
  return t && !pendingTiers().includes(t.students) ? t.per_student : null;
}

// ------------------------------------------------------------------------------------------------ providers
export class ProviderError extends Error {
  constructor(provider, status, code, message) {
    super(`${provider} ${status} ${code || ""} ${message || ""}`.replace(/\s+/g, " ").trim());
    this.provider = provider;
    this.status = status;
    this.code = code || null;
  }
}

/** Only the local prototype and its tests may stand in for Stripe and PayPal (tools/test_providers.mjs). */
function transport(env) {
  if (env.ACADEMY_LOCAL === "1" && typeof env.ACADEMY_PROVIDER_FETCH === "function") return env.ACADEMY_PROVIDER_FETCH;
  return (url, init) => fetch(url, init);
}

/** Stripe's form encoding: nested objects and lists as a[b][0][c]=v. */
export function formEncode(params, prefix = "", out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) {
      v.forEach((x, i) => (x && typeof x === "object" ? formEncode(x, `${key}[${i}]`, out) : out.append(`${key}[${i}]`, String(x))));
    } else if (typeof v === "object") formEncode(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}

/** The Stripe key for this mode, or null. A live key never works in test mode, nor a test key live. */
function stripeKey(env) {
  const key = String(env.STRIPE_SECRET_KEY || "");
  if (!key) return null;
  const ok = (commerceMode(env) === "live" ? /^(sk|rk)_live_/ : /^(sk|rk)_test_/).test(key);
  if (!ok) console.log(JSON.stringify({ academy_payments: "the Stripe key does not match the payment mode; it is not used" }));
  return ok ? key : null;
}

export function providersReady(env) {
  return {
    stripe: Boolean(stripeKey(env) && env.STRIPE_WEBHOOK_SECRET),
    paypal: Boolean(env.PAYPAL_CLIENT_ID && env.PAYPAL_CLIENT_SECRET && env.PAYPAL_WEBHOOK_ID),
  };
}

export async function stripeApi(ctx, method, path, params = null, idempotencyKey = null) {
  const key = stripeKey(ctx.env);
  if (!key) throw new ProviderError("stripe", 0, "not-configured", "No Stripe key for this payment mode.");
  const headers = { Authorization: `Bearer ${key}`, "Stripe-Version": STRIPE_VERSION };
  let url = `${STRIPE_API}${path}`;
  let body;
  if (params && method === "GET") url += `?${formEncode(params)}`;
  else if (params) {
    body = formEncode(params).toString();
    headers["Content-Type"] = "application/x-www-form-urlencoded";
  }
  if (method === "POST" && idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  const res = await transport(ctx.env)(url, { method, headers, body });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = data.error || {};
    throw new ProviderError("stripe", res.status, err.code || err.type, err.message);
  }
  return data;
}

const paypalTokens = new Map();

function paypalBase(env) {
  return PAYPAL_API[commerceMode(env) === "live" ? "live" : "test"];
}

async function paypalToken(ctx) {
  const { PAYPAL_CLIENT_ID: id, PAYPAL_CLIENT_SECRET: secret } = ctx.env;
  if (!id || !secret) throw new ProviderError("paypal", 0, "not-configured", "No PayPal credentials for this payment mode.");
  const cacheKey = `${paypalBase(ctx.env)}|${id}|${await sha256Hex(secret)}`;
  const hit = paypalTokens.get(cacheKey);
  if (hit && hit.until > Date.now()) return hit.token;
  const res = await transport(ctx.env)(`${paypalBase(ctx.env)}/v1/oauth2/token`, {
    method: "POST", body: "grant_type=client_credentials",
    headers: { Authorization: `Basic ${btoa(`${id}:${secret}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new ProviderError("paypal", res.status, data.error, data.error_description);
  paypalTokens.set(cacheKey, { token: data.access_token, until: Date.now() + Math.max(60, (Number(data.expires_in) || 300) - 120) * 1000 });
  return data.access_token;
}

export async function paypalApi(ctx, method, path, { json = null, raw = null, requestId = null, representation = false } = {}) {
  const token = await paypalToken(ctx);
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  if (requestId) headers["PayPal-Request-Id"] = requestId;
  if (representation) headers.Prefer = "return=representation";
  const body = raw !== null ? raw : json !== null ? JSON.stringify(json) : undefined;
  const res = await transport(ctx.env)(`${paypalBase(ctx.env)}${path}`, { method, headers, body });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ProviderError("paypal", res.status, data.name === "UNPROCESSABLE_ENTITY" && data.details && data.details[0]
      ? data.details[0].issue : data.name, data.message);
  }
  return data;
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Stripe-Signature: t=<seconds>,v1=<hex>[,v1=<hex>]. Valid when any v1 is the HMAC-SHA256 of "<t>.<raw body>" with the
 * endpoint's signing secret and t is within five minutes. Compared in constant time; v0 and other schemes are ignored.
 */
export async function verifyStripeSignature(raw, header, secret, nowSeconds) {
  if (!header || !secret || header.length > 4096) return false;
  let t = null;
  const v1 = [];
  for (const part of String(header).split(",")) {
    const at = part.indexOf("=");
    if (at < 0) continue;
    const k = part.slice(0, at).trim();
    const v = part.slice(at + 1).trim();
    if (k === "t") t = v;
    else if (k === "v1" && /^[0-9a-f]{64}$/.test(v)) v1.push(v);
  }
  if (!t || !/^\d{1,12}$/.test(t) || !v1.length) return false;
  if (Math.abs(nowSeconds - Number(t)) > SIGNATURE_TOLERANCE) return false;
  const expected = await hmacHex(secret, `${t}.${raw}`);
  return v1.some((sig) => safeEqual(sig, expected));
}

// ------------------------------------------------------------------------------------------------ records
export async function orderById(db, id) {
  return first(db, "SELECT * FROM academy_orders WHERE id = ?", id);
}

async function wording(ctx, text) {
  const hash = await sha256Hex(text);
  await run(ctx.db, "INSERT OR IGNORE INTO academy_consent_wordings (hash, wording, first_used) VALUES (?, ?, ?)", hash, text, iso(ctx.now));
  return hash;
}

/** An audit row for payment work: by the signed-in person, a provider's event, the owner's tool or the system. */
async function note(ctx, action, order, detail = null) {
  const p = ctx.principal;
  await run(ctx.db, `INSERT INTO academy_audit (at, actor_type, actor_id, institution_id, action, target, detail)
    VALUES (?, ?, ?, ?, ?, ?, ?)`, iso(ctx.now), p ? p.kind : ctx.actor || "system", p ? p.id : null,
  (order && order.institution_id) || (p && p.institution_id) || null, action, order ? order.id : null,
  JSON.stringify({ ...(order ? { reference: order.reference } : {}), ...(detail || {}) }));
}

function siteOrigin(ctx) {
  const origin = ctx.request && ctx.request.headers.get("Origin");
  const allowed = [ctx.url && ctx.url.origin, ctx.env.ACADEMY_ORIGIN].filter(Boolean);
  return origin && allowed.includes(origin) ? origin : ctx.env.ACADEMY_ORIGIN || ctx.url.origin;
}

/** The place an individual order pays for: the next learner of this programme on this key. */
/** The learner number a new place on this key would get: one key holds a family's learners, up to the pricing limit. */
async function nextSlot(ctx, accountId, programme) {
  const slot = (await first(ctx.db, `SELECT COUNT(*) AS n FROM academy_enrollments WHERE owner_type = 'account' AND owner_id = ?
    AND programme = ?`, accountId, programme)).n + 1;
  const most = PRICING.limits.max_learners_per_key;
  if (slot > most) {
    throw new HttpError(409, "too-many-learners", `One learner key holds places for up to ${most} learners in each programme. `
      + "Create another learner key for the next learner.");
  }
  return slot;
}

async function enrolmentRoom(ctx, accountId) {
  const n = (await first(ctx.db, "SELECT COUNT(*) AS n FROM academy_enrollments WHERE owner_type = 'account' AND owner_id = ?", accountId)).n;
  if (n >= BANK.academy.limits.enrollments_per_account) throw new HttpError(409, "too-many", "This key already has the most programmes it can hold.");
}

/**
 * Who is learning, asked before every new place (review of Dec 14, 2026; docs/25): the learner's age band only. It is
 * kept apart from the programme (anyone may choose any programme), from the adult guiding the learner and from the payer.
 */
function learnerBand(body) {
  const band = ageBand(body.age_band);
  if (!band) throw new HttpError(400, "age-band", "Choose who is learning: under 13, 13 to 17, or 18 or older.");
  return band;
}

/** A learner under 18, whatever the programme, is set up by an adult guiding them: a parent, guardian or educator. */
function guideCheck(p, prog, band = null) {
  if (isMinor(band, prog) && !p.account.guide_confirmed_at) {
    throw new HttpError(403, "guide-required", "A parent, guardian or educator sets up a place for a learner under 18. Please confirm that you are the adult guiding the learner.");
  }
}

/** The key is the only way back to a place: a new place waits until its holder has confirmed saving it (or signed in with it). */
function keySavedCheck(p) {
  if (!p.account.key_saved_at) {
    throw new HttpError(409, "key-not-saved", "Save the learner key first: it\u2019s the only way back to this place. Confirm that you\u2019ve saved it, or sign in with it.");
  }
}

/** The learner number this request is about: the next one on the key, and a second learner only when the page says so. */
async function placeSlot(ctx, accountId, prog, another) {
  await enrolmentRoom(ctx, accountId);
  const slot = await nextSlot(ctx, accountId, prog.id);
  if (slot > 1 && another !== true) {
    throw new HttpError(409, "already-enrolled", "This key is already enrolled in this programme. To pay for another "
      + "learner\u2019s place, choose Enrol another learner.");
  }
  return slot;
}

/** Approved subsidized places not used in time lapse. */
async function expireApplications(ctx, accountId) {
  await run(ctx.db, "UPDATE academy_applications SET status = 'expired' WHERE account_id = ? AND status = 'approved' AND expires_at <= ?",
    accountId, iso(ctx.now));
}

/**
 * The latest application of one kind for one learner's place (a key, a programme, a learner number). An approval
 * belongs to that learner only: a brother's or sister's place on the same key never uses it.
 */
async function slotApplication(ctx, accountId, programme, slot, kind = "subsidized") {
  await expireApplications(ctx, accountId);
  return first(ctx.db, `SELECT * FROM academy_applications WHERE account_id = ? AND programme = ? AND slot = ? AND kind = ?
    ORDER BY created_at DESC LIMIT 1`, accountId, programme, slot, kind);
}

const OFFER_REFUSED = {
  pending: ["application-pending", "Your application for a subsidized place is still waiting for a decision. Nothing was charged."],
  declined: ["application-declined", "Your application for a subsidized place wasn\u2019t approved. Nothing was charged."],
  expired: ["application-expired", "Your approved subsidized place expired before it was paid. You can apply again. Nothing was charged."],
  used: ["application-used", "This approval has already been used for a place. Nothing was charged."],
  withdrawn: ["application-withdrawn", "This application was withdrawn. You can apply again. Nothing was charged."],
};

/** An approved, unexpired, unused subsidized place for exactly this learner, checked again on the server. */
function activeOffer(app, now) {
  return app && app.status === "approved" && app.expires_at > iso(now) ? app : null;
}

function offerView(app) {
  if (!app) return null;
  const amount = pathwayOf("subsidized").amount;
  return { reference: app.reference, status: app.status, amount, amount_text: money(amount), currency: PRICING.currency,
    expires_at: app.expires_at, slot: app.slot, programme: app.programme };
}

const PATHWAY_NAMES = { standard: "Standard enrolment", subsidized: "Subsidized enrolment", volume: "Institutional enrolment",
  quote: "Institutional enrolment (quotation)", sponsor: "Sponsorship of learner places" };
const PROVIDER_NAMES = { stripe: "Stripe", paypal: "PayPal", "stripe-invoice": "Stripe invoice",
  bank: "Bank transfer", wise: "Wise Business" };

/** An order as its owner sees it: no provider secrets, no other person's details. */
export function orderView(o) {
  const prog = o.programme ? PROGRAMMES[o.programme] : null;
  const paid = PAID_LIKE.includes(o.status) || o.status === "refunded" || o.status === "charged_back";
  // A household pass is stored as an order for places (household passes, below); its owner sees it as what it is.
  const pass = isHousehold(o) ? householdOffer(o.offer_id) : null;
  const m = (cents) => moneyIn(cents, o.currency);
  return {
    reference: o.reference, kind: pass ? "household" : o.kind, pathway: o.pathway,
    pathway_name: pass ? pass.name : PATHWAY_NAMES[o.pathway] || o.pathway,
    programme: o.programme, title: prog ? prog.title : null, quantity: o.quantity, amount: o.amount,
    amount_text: m(o.amount), currency: o.currency, pricing_version: o.pricing_version, mode: o.mode, status: o.status,
    provider: o.provider, provider_name: PROVIDER_NAMES[o.provider] || null, created_at: o.created_at, paid_at: o.paid_at,
    refunded_amount: o.refunded_amount, refunded_text: o.refunded_amount ? m(o.refunded_amount) : null,
    enrollment_id: paid && o.status !== "review" ? o.enrollment_id : null, slot: o.slot || null,
    learner: prog && o.slot ? `${prog.short} learner ${o.slot}` : null, confirmed_amount: o.confirmed_amount ?? null,
    credential: o.kind === "enrolment" && prog ? credentialOf(prog) : null,
    receipt: paid ? { number: o.reference, paid_at: o.paid_at, amount_text: m(o.amount), sent: o.receipt_delivery || null } : null,
    ...(pass ? { offer: { id: pass.id, version: o.offer_version, name: pass.name },
      invitations: { places: o.quantity, issued_at: o.invites_issued_at || null } } : {}),
  };
}

// ------------------------------------------------------------------------------------------------ the order summary
const TERM_KEYS = ["access", "refunds", "tax", "support"];

/** The certificate this programme awards, from its own rules (generator/academy.py, credential_sentences). */
/** "the Certificate of Achievement", or both, as the programme's own rules name them. */
function certificateNames(prog) {
  const names = { achievement: "the Certificate of Achievement", completion: "the Certificate of Completion" };
  const list = credentialOf(prog).types.map((t) => names[t]).filter(Boolean);
  return list.length ? list.join(" or ") : "the programme\u2019s certificate";
}

function credentialOf(prog) {
  const c = prog.credential || {};
  return { types: [...new Set((c.routes || []).map((r) => r.type))], text: c.text || [] };
}

/**
 * Everything a person sees before paying for one learner's place: the programme, the learner, the pathway, the one-time
 * amount, tax and total, the certificate and its conditions, saved progress, how long access lasts, refunds and support
 * (review of Dec 14, 2026). Terms the founder hasn't decided say so: nothing here is invented (content/pricing.json).
 */
function summaryOf(prog, slot, pathway, band, offer, env) {
  const id = pathway === "subsidized" ? "subsidized" : "standard";
  const amount = pathwayOf(id).amount;
  const standard = pathwayOf("standard").amount;
  const terms = PRICING.terms || {};
  return {
    programme: { id: prog.id, title: prog.title, audience: prog.audience }, learner: `${prog.short} learner ${slot}`, slot,
    learners: 1, age_band: band, age_band_text: band ? AGE_BANDS[band] : null, pathway: id, pathway_name: PATHWAY_NAMES[id],
    amount, amount_text: money(amount), currency: PRICING.currency, currency_label: PRICING.currency_label,
    fee_type: PRICING.fee_type, tax: { amount: 0, text: (terms.tax || {}).text || "" },
    total: amount, total_text: money(amount), credential: credentialOf(prog),
    progress: "Progress is saved on the learner key, on any device.",
    observer: !isMinor(band, prog) && prog.minor
      ? "This programme’s certificate needs another adult who watched the activities to complete the final check." : null,
    terms: Object.fromEntries(TERM_KEYS.map((k) => [k, { status: (terms[k] || {}).status || "pending", text: (terms[k] || {}).text || "" }])),
    offer: offerView(offer), full_price_difference: offer && id === "standard" ? money(standard - pathwayOf("subsidized").amount) : null,
    mode: commerceMode(env),
  };
}

async function quote(ctx, h, body) {
  const p = h.need(ctx, "account");
  needCommerce(ctx);
  const prog = h.programmeOf(String(body.programme || ""), ctx);
  const slot = await placeSlot(ctx, p.id, prog, body.another === true);
  const app = await slotApplication(ctx, p.id, prog.id, slot);
  // A reload forgets who is learning; an application for this learner remembers it.
  const band = ageBand(body.age_band) || (app && ageBand(app.age_band)) || null;
  const offer = activeOffer(app, ctx.now);
  // With an approved place for this learner, the summary is the subsidized one unless the family asks for full price.
  const pathway = body.pathway === "standard" || body.pathway === "subsidized" ? body.pathway : offer ? "subsidized" : "standard";
  return { body: { summary: summaryOf(prog, slot, pathway, band, offer, ctx.env),
    application: app ? applicationView(app) : null, key_saved: Boolean(p.account.key_saved_at) } };
}

// ------------------------------------------------------------------------------------------------ checkout
async function checkout(ctx, h, body) {
  const p = h.need(ctx, "account");
  needCommerce(ctx);
  const prog = h.programmeOf(String(body.programme || ""), ctx);
  keySavedCheck(p);
  const band = learnerBand(body);
  guideCheck(p, prog, band);
  if (body.adult_confirmed !== true) {
    throw new HttpError(400, "confirm", "Please confirm that you are 18 or older and the learner or their parent or legal guardian.");
  }
  const provider = ["stripe", "paypal"].includes(body.provider) ? body.provider : null;
  if (!provider) throw new HttpError(400, "provider", "Choose how to pay.");
  if (!paymentsAllowed(ctx.env)) throw new HttpError(503, "payments-unavailable", "Payments aren’t open here. Nothing was charged.");
  if (!providersReady(ctx.env)[provider]) {
    throw new HttpError(503, "provider-unavailable", provider === "paypal" ? "PayPal isn’t available right now. Nothing was charged."
      : "Card payments aren’t available right now. Nothing was charged.");
  }
  if (await h.limited(ctx, "checkout")) throw new HttpError(429, "slow-down", "Too many payment attempts from this connection. Please wait a minute.");
  const slot = await placeSlot(ctx, p.id, prog, body.another === true);
  // The learner's own approval, checked again here: status, expiry, prior use, amount and currency (review of Dec 14).
  const app = await slotApplication(ctx, p.id, prog.id, slot);
  const offer = activeOffer(app, ctx.now);
  const pathway = body.pathway === "subsidized" ? "subsidized" : body.pathway === "standard" ? "standard" : offer ? "subsidized" : "standard";
  if (pathway === "subsidized" && !offer) {
    const [code, message] = OFFER_REFUSED[app && app.status] || ["approval-needed", "A subsidized place needs an approved application for this learner first. Nothing was charged."];
    throw new HttpError(403, code, message, { application: app ? applicationView(app) : null });
  }
  if (pathway === "standard" && offer && body.full_price_confirmed !== true) {
    // Never a silent switch to the higher price: the family keeps the approved place unless they choose otherwise.
    throw new HttpError(409, "offer-available", `This learner has an approved subsidized place at ${money(pathwayOf("subsidized").amount)}. `
      + "Nothing was charged. To pay the standard fee instead, confirm the difference first.", { offer: offerView(offer) });
  }
  const amount = pathwayOf(pathway).amount;
  if (body.expected_amount !== undefined && body.expected_amount !== amount) {
    throw new HttpError(409, "price-changed", "The price isn’t the one in your summary any more. Nothing was charged. Look at the summary again.",
      { summary: summaryOf(prog, slot, pathway, band, offer, ctx.env) });
  }
  const active = await first(ctx.db, `SELECT * FROM academy_orders WHERE kind = 'enrolment' AND account_id = ? AND programme = ?
    AND slot = ? AND status IN (${inList(ACTIVE)})`, p.id, prog.id, slot);
  if (active) {
    // Never a second charge for one place: an unfinished payment is finished, a finished one is reported.
    const o = await syncOrder(ctx, active);
    if (o.status !== "open") return { status: 200, body: { order: orderView(o), already: o.status } };
    const fresh = o.checkout_expires_at && o.checkout_expires_at > iso(new Date(ctx.now.getTime() + 5 * 60000));
    if (o.provider === provider && o.pathway === pathway && o.amount === amount && o.checkout_url && fresh) {
      return { status: 200, body: { order: orderView(o), url: o.checkout_url, resumed: true } };
    }
    // Another way to pay, or another price: this checkout is set aside. A payment that still completes on it is
    // honoured at its own amount if the place is still unpaid, and otherwise flagged for a refund (fulfilEnrolment).
    await setStatus(ctx, o, "canceled", ["open"]);
  }
  const order = { id: newId("ord"), reference: `ORD-${groups(randomChars(8))}`, enrollment: newId("enr") };
  try {
    await run(ctx.db, `INSERT INTO academy_orders (id, reference, kind, pathway, programme, slot, quantity, unit_amount, amount,
      currency, pricing_version, mode, status, account_id, application_id, provider, enrollment_id, consent_at, consent_wording,
      created_at, updated_at, age_band, confirmed_amount) VALUES (?, ?, 'enrolment', ?, ?, ?, 1, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    order.id, order.reference, pathway, prog.id, slot, amount, amount, PRICING.currency, PRICING.version, commerceMode(ctx.env),
    p.id, offer && pathway === "subsidized" ? offer.id : null, provider, order.enrollment, iso(ctx.now),
    await wording(ctx, ORDER_WORDING.payer), iso(ctx.now), iso(ctx.now), band,
    Number.isInteger(body.expected_amount) ? body.expected_amount : null);
  } catch (e) {
    if (/UNIQUE/i.test(String(e && e.message))) {
      throw new HttpError(409, "checkout-in-progress", "A payment for this place has just started. Wait a moment, then try again.");
    }
    throw e;
  }
  const back = `${siteOrigin(ctx)}/academy/enrol/complete/?order=${order.reference}`;
  try {
    const made = provider === "stripe" ? await createStripeCheckout(ctx, order, prog, pathway, amount, back)
      : await createPayPalOrder(ctx, order, prog, amount, back);
    await run(ctx.db, "UPDATE academy_orders SET provider_ref = ?, checkout_url = ?, checkout_expires_at = ?, updated_at = ? WHERE id = ?",
      made.ref, made.url, made.expires, iso(ctx.now), order.id);
  } catch (e) {
    await run(ctx.db, "UPDATE academy_orders SET status = 'failed', closed_at = ?, updated_at = ? WHERE id = ?", iso(ctx.now), iso(ctx.now), order.id);
    if (e instanceof ProviderError) {
      console.log(JSON.stringify({ academy_checkout_failed: order.reference, error: e.message.slice(0, 200) }));
      throw new HttpError(502, "provider-error", "The payment page couldn’t be opened. Nothing was charged. Please try again in a moment.");
    }
    throw e;
  }
  const o = await orderById(ctx.db, order.id);
  await note(ctx, "order.checkout", o, { programme: prog.id, pathway, provider, amount, mode: o.mode, offer: offer ? offer.reference : undefined });
  return { status: 201, body: { order: orderView(o), url: o.checkout_url } };
}

async function createStripeCheckout(ctx, order, prog, pathway, amount, back, item = null) {
  const expires = Math.floor(ctx.now.getTime() / 1000) + PRICING.limits.checkout_minutes * 60;
  // An enrolment's line, unless the caller names another (a household pass: its own currency, name and metadata).
  const it = item || { currency: PRICING.currency, name: `AUTONUITY Academy: ${prog.title}`,
    description: `${pathwayOf(pathway).label}: a one-time programme fee, not a subscription. Full programme access; `
      + `${certificateNames(prog)}, issued only when its conditions are met.`,
    metadata: { kind: "enrolment", programme: prog.id, pathway, pricing_version: PRICING.version } };
  // No payment_method_types: since Stripe's 2026-09-30 API it is no longer accepted. Checkout offers what the account
  // has enabled in its payment methods settings (cards, Apple Pay and Google Pay among them; docs/20).
  const s = await stripeApi(ctx, "POST", "/v1/checkout/sessions", {
    mode: "payment",
    line_items: [{ quantity: 1, price_data: { currency: it.currency, unit_amount: amount, product_data: {
      name: it.name, description: it.description } } }],
    success_url: back,
    cancel_url: `${back}&canceled=1`,
    client_reference_id: order.id,
    metadata: { order: order.reference, ...it.metadata },
    payment_intent_data: { description: `AUTONUITY Academy ${order.reference}`, metadata: { order: order.reference } },
    expires_at: expires,
    submit_type: "pay",
  }, `checkout-${order.id}`);
  if (Boolean(s.livemode) !== (commerceMode(ctx.env) === "live")) throw new ProviderError("stripe", 0, "wrong-mode", "The session's mode does not match.");
  if (s.amount_total !== amount || s.currency !== it.currency || !s.url || !s.id) {
    throw new ProviderError("stripe", 0, "unexpected", "The session does not match the order.");
  }
  return { ref: s.id, url: s.url, expires: iso(new Date((s.expires_at || expires) * 1000)) };
}

async function createPayPalOrder(ctx, order, prog, amount, back, item = null) {
  const o = await paypalApi(ctx, "POST", "/v2/checkout/orders", { requestId: `order-${order.id}`, json: {
    intent: "CAPTURE",
    purchase_units: [{
      reference_id: order.reference, custom_id: order.id, invoice_id: order.reference,
      description: (item ? item.paypal : `AUTONUITY Academy: ${prog.title} (one-time programme fee)`).slice(0, 127),
      amount: { currency_code: (item ? item.currency : PRICING.currency).toUpperCase(), value: decimal(amount) },
    }],
    payment_source: { paypal: { experience_context: { brand_name: "AUTONUITY", user_action: "PAY_NOW",
      shipping_preference: "NO_SHIPPING", return_url: back, cancel_url: `${back}&canceled=1` } } },
  } });
  const link = (o.links || []).find((l) => l.rel === "payer-action" || l.rel === "approve");
  if (!o.id || !link) throw new ProviderError("paypal", 0, "unexpected", "The order has no approval link.");
  return { ref: o.id, url: link.href, expires: iso(new Date(ctx.now.getTime() + PRICING.limits.checkout_minutes * 60000)) };
}

// ------------------------------------------------------------------------------------------------ fulfilment
/** Asks the provider where an unfinished payment stands, and acts on the answer (the return page, a repeat checkout). */
export async function syncOrder(ctx, order) {
  if (!order || !order.provider_ref || !["open", "pending", "canceled", "expired"].includes(order.status)) return order;
  if (!paymentsAllowed(ctx.env) || order.mode !== commerceMode(ctx.env)) return order;
  try {
    if (order.provider === "stripe") {
      await applyStripeSession(ctx, order, await stripeApi(ctx, "GET", `/v1/checkout/sessions/${encodeURIComponent(order.provider_ref)}`));
    } else if (order.provider === "paypal") {
      await applyPayPalOrder(ctx, order, await paypalApi(ctx, "GET", `/v2/checkout/orders/${encodeURIComponent(order.provider_ref)}`));
    }
  } catch (e) {
    if (!(e instanceof ProviderError)) throw e;
    console.log(JSON.stringify({ academy_payment_sync: order.reference, error: e.message.slice(0, 200) }));
  }
  return orderById(ctx.db, order.id);
}

async function applyStripeSession(ctx, order, s) {
  if (!s || s.id !== order.provider_ref || (s.client_reference_id && s.client_reference_id !== order.id)) return null;
  if (s.status === "complete" && s.payment_status === "paid") {
    const pi = typeof s.payment_intent === "string" ? s.payment_intent : s.payment_intent && s.payment_intent.id;
    const who = s.customer_details || {};
    return fulfil(ctx, order, { amount: s.amount_total, currency: s.currency, livemode: s.livemode, payment: pi,
      email: who.email, name: who.name });
  }
  if (s.status === "complete") return setStatus(ctx, order, "pending", ["open", "canceled", "expired"]);
  if (s.status === "expired") return setStatus(ctx, order, "expired", ["open"]);
  return null;
}

function captureOf(o) {
  const unit = ((o && o.purchase_units) || [])[0] || {};
  return ((unit.payments || {}).captures || [])[0] || null;
}

function payerOf(o) {
  const p = (o && o.payer) || {};
  const n = p.name || {};
  return { email: p.email_address || null, name: [n.given_name, n.surname].filter(Boolean).join(" ") || null };
}

async function applyPayPalOrder(ctx, order, o) {
  if (!o || o.id !== order.provider_ref) return null;
  if (o.status === "APPROVED") return capturePayPal(ctx, order);
  if (o.status === "COMPLETED" && captureOf(o)) return applyPayPalCapture(ctx, order, captureOf(o), payerOf(o));
  if (o.status === "VOIDED") return setStatus(ctx, order, "canceled", ["open"]);
  if (order.status === "open" && order.checkout_expires_at && order.checkout_expires_at < iso(ctx.now)) {
    return setStatus(ctx, order, "expired", ["open"]);
  }
  return null;
}

/** Takes an approved PayPal payment. Safe to repeat: the same request id gives PayPal's first answer again. */
async function capturePayPal(ctx, order) {
  let o;
  try {
    o = await paypalApi(ctx, "POST", `/v2/checkout/orders/${encodeURIComponent(order.provider_ref)}/capture`,
      { requestId: `capture-${order.id}`, representation: true });
  } catch (e) {
    if (!(e instanceof ProviderError)) throw e;
    if (e.code === "ORDER_ALREADY_CAPTURED") o = await paypalApi(ctx, "GET", `/v2/checkout/orders/${encodeURIComponent(order.provider_ref)}`);
    else if (e.code === "INSTRUMENT_DECLINED") return setStatus(ctx, order, "open", ["open"]);
    else throw e;
  }
  const cap = captureOf(o);
  return cap ? applyPayPalCapture(ctx, order, cap, payerOf(o)) : null;
}

async function applyPayPalCapture(ctx, order, cap, payer = {}) {
  if (cap.status === "COMPLETED") {
    const b = cap.seller_receivable_breakdown || {};
    return fulfil(ctx, order, { amount: centsOf(cap.amount), currency: String((cap.amount || {}).currency_code || "").toLowerCase(),
      livemode: commerceMode(ctx.env) === "live", payment: cap.id, email: payer.email, name: payer.name,
      fee: b.paypal_fee ? centsOf(b.paypal_fee) : null, net: b.net_amount ? centsOf(b.net_amount) : null,
      feeCurrency: b.paypal_fee ? String(b.paypal_fee.currency_code || "").toLowerCase() : null });
  }
  if (cap.status === "PENDING") return setStatus(ctx, order, "pending", ["open", "canceled", "expired"], { provider_payment: cap.id });
  if (["DECLINED", "FAILED"].includes(cap.status)) return setStatus(ctx, order, "failed", ["open", "pending"], { provider_payment: cap.id });
  return null;
}

const num = (v) => (Number.isFinite(v) ? v : null);

/**
 * A confirmed payment: checked against its order, then the order is marked paid and access follows in the same
 * transaction. Safe to run twice at once: only one run changes anything.
 * pay: { amount (cents), currency, livemode, payment (the provider's payment id), email, name, fee, net, feeCurrency, rate }
 */
export async function fulfil(ctx, order, pay) {
  const problems = [];
  if (!Number.isInteger(pay.amount) || pay.amount !== order.amount) problems.push("amount");
  if (String(pay.currency || "").toLowerCase() !== order.currency) problems.push("currency");
  if (Boolean(pay.livemode) !== (order.mode === "live")) problems.push("mode");
  const now = iso(ctx.now);
  const details = [pay.payment || null, cleanEmail(pay.email) || null, pay.name ? cleanName(pay.name).slice(0, 160) || null : null,
    num(pay.fee), pay.feeCurrency || null, num(pay.net), num(pay.rate), now];
  const SET = `provider_payment = COALESCE(?, provider_payment), payer_email = COALESCE(?, payer_email),
    payer_name = COALESCE(?, payer_name), fee_amount = COALESCE(?, fee_amount), fee_currency = COALESCE(?, fee_currency),
    net_amount = COALESCE(?, net_amount), exchange_rate = COALESCE(?, exchange_rate), updated_at = ?`;
  const waiting = `status IN (${inList(WAITING)})`;
  if (problems.length) {
    const r = await run(ctx.db, `UPDATE academy_orders SET status = 'review', attention = 'payment-mismatch', ${SET}
      WHERE id = ? AND ${waiting}`, ...details, order.id);
    if (r.meta && r.meta.changes) await note(ctx, "order.review", order, { problems });
    return { outcome: "review" };
  }
  if (order.kind === "enrolment") return fulfilEnrolment(ctx, order, details, SET, waiting, now);
  return fulfilPlaces(ctx, order, details, SET, waiting, now);
}

async function fulfilEnrolment(ctx, order, details, SET, waiting, now) {
  const prog = PROGRAMMES[order.programme];
  const statements = [
    // The learner's enrollment, only while this order still waits and its key still exists.
    stmt(ctx.db, `INSERT INTO academy_enrollments (id, owner_type, owner_id, institution_id, group_id, programme, version, mode,
      requirements, label, created_at, updated_at, age_band) SELECT ?, 'account', o.account_id, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, o.age_band
      FROM academy_orders o JOIN academy_accounts a ON a.id = o.account_id WHERE o.id = ? AND o.${waiting}
      AND NOT EXISTS (SELECT 1 FROM academy_enrollments WHERE id = ?)`,
    order.enrollment_id, prog.id, prog.version, prog.minor ? "guided" : "self", JSON.stringify(prog.requirements),
    `${prog.short} learner ${order.slot}`, now, now, order.id, order.enrollment_id),
    stmt(ctx.db, `INSERT OR IGNORE INTO academy_enrollment_access (enrollment_id, pathway, source, order_id, created_at)
      SELECT ?, ?, 'order', ?, ? WHERE EXISTS (SELECT 1 FROM academy_enrollments WHERE id = ?)`,
    order.enrollment_id, order.pathway, order.id, now, order.enrollment_id),
    // The approval this order used. An approval that expired while its checkout was open is still honoured at the
    // amount shown when the checkout opened, so it is marked used too (review of Dec 14, 2026).
    stmt(ctx.db, `UPDATE academy_applications SET status = 'used', used_at = ? WHERE id = ? AND status IN ('approved', 'expired')
      AND EXISTS (SELECT 1 FROM academy_orders WHERE id = ? AND ${waiting})`, now, order.application_id, order.id),
    // This learner now has a place: an application still open for it (pending, or approved and not used) is closed.
    stmt(ctx.db, `UPDATE academy_applications SET status = 'withdrawn', decided_at = COALESCE(decided_at, ?) WHERE account_id = ?
      AND programme = ? AND slot = ? AND status IN ('pending', 'approved') AND id IS NOT ?
      AND EXISTS (SELECT 1 FROM academy_orders WHERE id = ? AND ${waiting})`,
    now, order.account_id, order.programme, order.slot, order.application_id, order.id),
    // Other unpaid checkouts for this place close: the first payment wins.
    stmt(ctx.db, `UPDATE academy_orders SET status = 'canceled', closed_at = ?, updated_at = ? WHERE kind = 'enrolment'
      AND account_id = ? AND programme = ? AND slot = ? AND id <> ? AND status = 'open'
      AND EXISTS (SELECT 1 FROM academy_orders WHERE id = ? AND ${waiting})`,
    now, now, order.account_id, order.programme, order.slot, order.id, order.id),
    stmt(ctx.db, `UPDATE academy_orders SET status = 'paid', paid_at = ?, closed_at = NULL,
      attention = CASE WHEN EXISTS (SELECT 1 FROM academy_enrollments WHERE id = ?) THEN attention ELSE 'account-deleted' END,
      ${SET} WHERE id = ? AND ${waiting}`, now, order.enrollment_id, ...details, order.id),
  ];
  let results;
  try {
    results = await ctx.db.batch(statements);
  } catch (e) {
    if (!/UNIQUE/i.test(String(e && e.message))) throw e;
    // A second payment for a place that is already paid: no second place. The owner refunds it (docs/20).
    const r = await run(ctx.db, `UPDATE academy_orders SET status = 'review', attention = 'duplicate-payment', ${SET}
      WHERE id = ? AND ${waiting}`, ...details, order.id);
    if (r.meta && r.meta.changes) await note(ctx, "order.duplicate_payment", order);
    return { outcome: "duplicate" };
  }
  if (!(results[5].meta && results[5].meta.changes === 1)) return { outcome: "already" };
  const paid = await orderById(ctx.db, order.id);
  await note(ctx, "order.paid", paid, { amount: paid.amount, provider: paid.provider, attention: paid.attention || undefined });
  await sendReceipt(ctx, paid);
  return { outcome: "paid" };
}

async function fulfilPlaces(ctx, order, details, SET, waiting, now) {
  const source = order.kind === "sponsorship" ? "sponsorship" : "order";
  const sourceId = order.kind === "sponsorship" ? order.sponsorship_id : order.id;
  const results = await ctx.db.batch([
    stmt(ctx.db, `UPDATE academy_orders SET status = 'paid', paid_at = ?, closed_at = NULL, ${SET} WHERE id = ? AND ${waiting}`,
      now, ...details, order.id),
    stmt(ctx.db, `INSERT INTO academy_place_pools (id, reference, source, source_id, institution_id, places, programme, created_at)
      SELECT ?, ?, ?, ?, o.institution_id, o.quantity, o.programme, ? FROM academy_orders o WHERE o.id = ? AND o.status = 'paid'
      AND NOT EXISTS (SELECT 1 FROM academy_place_pools WHERE source = ? AND source_id = ?)`,
    newId("pool"), `PLC-${groups(randomChars(8))}`, source, sourceId, now, order.id, source, sourceId),
    stmt(ctx.db, "UPDATE academy_sponsorships SET status = 'funded', updated_at = ? WHERE id = ? AND status IN ('requested', 'invoiced')",
      now, order.sponsorship_id),
  ]);
  if (!(results[0].meta && results[0].meta.changes === 1)) return { outcome: "already" };
  const paid = await orderById(ctx.db, order.id);
  await note(ctx, "order.paid", paid, { amount: paid.amount, provider: paid.provider, places: paid.quantity });
  await sendReceipt(ctx, paid);
  return { outcome: "paid" };
}

async function setStatus(ctx, order, status, from, extra = {}) {
  const cols = Object.keys(extra);
  const closing = ["expired", "canceled", "failed", "void", "declined"].includes(status);
  const r = await run(ctx.db, `UPDATE academy_orders SET status = ?, updated_at = ?${closing ? ", closed_at = ?" : ""}
    ${cols.map((c) => `, ${c} = ?`).join("")} WHERE id = ? AND status IN (${inList(from)})`,
  status, iso(ctx.now), ...(closing ? [iso(ctx.now)] : []), ...cols.map((c) => extra[c]), order.id);
  if (r.meta && r.meta.changes && status !== order.status) await note(ctx, `order.${status}`, order);
  return r;
}

/** A refund the provider confirms: the total refunded so far, in cents. A full refund ends the enrolment it paid for. */
export async function applyRefundTotal(ctx, order, total) {
  if (!Number.isInteger(total) || total <= 0) return { outcome: "ignored" };
  const full = total >= order.amount;
  const now = iso(ctx.now);
  const r = await run(ctx.db, `UPDATE academy_orders SET refunded_amount = ?, updated_at = ?,
    status = CASE WHEN status IN ('disputed', 'charged_back') THEN status ELSE ? END,
    closed_at = CASE WHEN ? = 1 THEN ? ELSE closed_at END,
    attention = CASE WHEN kind <> 'enrolment' AND ? = 1 THEN 'refund-review' WHEN attention = 'duplicate-payment' AND ? = 1 THEN NULL ELSE attention END
    WHERE id = ? AND refunded_amount < ?`, total, now, full ? "refunded" : "partially_refunded", full ? 1 : 0, now,
  full ? 1 : 0, full ? 1 : 0, order.id, total);
  if (!(r.meta && r.meta.changes)) return { outcome: "already" };
  if (full && order.kind === "enrolment") await endAccess(ctx, order, "refunded");
  if (full && isHousehold(order)) await closeHousehold(ctx, order, "refunded");
  await note(ctx, full ? "order.refunded" : "order.partially_refunded", order, { refunded: total });
  return { outcome: full ? "refunded" : "partially_refunded" };
}

/** Each refund counted once, whether the owner's request or the provider's event reports it first. */
export async function addRefundOnce(ctx, order, key, amount) {
  if (!Number.isInteger(amount) || amount <= 0) return { outcome: "ignored" };
  const r = await run(ctx.db, `INSERT OR IGNORE INTO academy_payment_events (id, provider, type, livemode, order_id, received_at, outcome)
    VALUES (?, ?, 'refund', ?, ?, ?, 'refund')`, key, order.provider || "manual", order.mode === "live" ? 1 : 0, order.id, iso(ctx.now));
  if (!(r.meta && r.meta.changes)) return { outcome: "already" };
  const fresh = await orderById(ctx.db, order.id);
  return applyRefundTotal(ctx, fresh, fresh.refunded_amount + amount);
}

export async function applyDispute(ctx, order, phase, detail = null) {
  const now = iso(ctx.now);
  if (phase === "opened") {
    const r = await run(ctx.db, `UPDATE academy_orders SET status = 'disputed', dispute_status = ?, updated_at = ?
      WHERE id = ? AND status IN ('paid', 'partially_refunded', 'disputed')`, cleanText(detail, 40) || "open", now, order.id);
    if (r.meta && r.meta.changes) await note(ctx, "order.dispute_opened", order);
    return { outcome: "disputed" };
  }
  if (phase === "won") {
    await run(ctx.db, `UPDATE academy_orders SET status = CASE WHEN refunded_amount > 0 THEN 'partially_refunded' ELSE 'paid' END,
      dispute_status = 'won', updated_at = ? WHERE id = ? AND status = 'disputed'`, now, order.id);
    await note(ctx, "order.dispute_won", order);
    return { outcome: "dispute-won" };
  }
  const r = await run(ctx.db, `UPDATE academy_orders SET status = 'charged_back', dispute_status = 'lost', closed_at = ?, updated_at = ?,
    attention = CASE WHEN kind <> 'enrolment' THEN 'refund-review' ELSE attention END
    WHERE id = ? AND status IN ('paid', 'partially_refunded', 'disputed')`, now, now, order.id);
  if (r.meta && r.meta.changes) {
    if (order.kind === "enrolment") await endAccess(ctx, order, "charged-back");
    else if (isHousehold(order)) await closeHousehold(ctx, order, "charged-back");
    await note(ctx, "order.charged_back", order);
  }
  return { outcome: "charged-back" };
}

async function endAccess(ctx, order, reason) {
  await run(ctx.db, "UPDATE academy_enrollment_access SET ended_at = ?, ended_reason = ? WHERE order_id = ? AND ended_at IS NULL",
    iso(ctx.now), reason, order.id);
}

// ------------------------------------------------------------------------------------------------ receipts
function receiptContent(ctx, o, mark = null) {
  const prog = o.programme ? PROGRAMMES[o.programme] : null;
  const seller = PRICING.seller || {};
  const date = new Date(o.paid_at).toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
  const pass = isHousehold(o) ? householdOffer(o.offer_id) : null;
  const what = pass ? `${pass.name} in AUTONUITY Academy: ${pass.term.text}` : o.kind === "enrolment"
    ? `${PATHWAY_NAMES[o.pathway]} in ${prog ? prog.title : "AUTONUITY Academy"}: a one-time programme fee, not a subscription`
    : o.kind === "institution"
      ? `${o.quantity.toLocaleString("en-CA")} learner places in AUTONUITY Academy at ${money(o.unit_amount)} each`
      : `Sponsorship of ${o.quantity.toLocaleString("en-CA")} learner places in AUTONUITY Academy`;
  const lines = [
    ["Receipt number", o.reference], ["Paid on", `${date} (UTC)`], ["For", what], ["Amount paid", moneyIn(o.amount, o.currency)],
    ["Paid through", PROVIDER_NAMES[o.provider] || o.provider],
    pass ? ["Offer version", o.offer_version] : ["Pricing version", o.pricing_version],
  ];
  const test = o.mode === "test" ? "TEST MODE: this receipt is for a test payment. No real payment was made." : null;
  // The certificate as this programme awards it, from its own rules (generator/academy.py, credential_sentences): the
  // review of Dec 14, 2026 found a Professional receipt promising a Certificate of Completion.
  const cred = o.kind === "enrolment" && prog ? credentialOf(prog).text : [];
  const included = pass ? `Included: ${(pass.includes || []).map((x, i) => (i ? x[0].toLowerCase() + x.slice(1) : x)).join("; ")}.`
    : o.kind === "enrolment" ? ["Included, at no additional cost: full programme access, with progress saved on the "
    + "learner key, and the digital certificate, issued only when its conditions are met.", ...cred].join(" ") : null;
  const plain = "This receipt confirms your payment. It is not an official donation receipt for income tax purposes.";
  const contact = `Questions about this payment: ${seller.contact || "hello@autonuity.ai"}. Privacy: ${seller.privacy || "privacy@autonuity.ai"}.`;
  const sellerLine = [seller.name || "AUTONUITY", seller.mailing_address].filter(Boolean).join(", ");
  const text = [test, "AUTONUITY Academy receipt", "", ...lines.map(([k, v]) => `${k}: ${v}`), "", included, plain, "",
    `Seller: ${sellerLine}`, contact].filter((x) => x !== null).join("\n");
  const e = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const html = `<!doctype html><html lang="en"><body style="font-family:Arial,sans-serif;color:#0b1b33;line-height:1.5">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 0 18px">${emailHeader("RECEIPT", mark)}</table>
${test ? `<p style="background:#fff4d6;padding:8px 12px"><strong>${e(test)}</strong></p>` : ""}
<h1 style="font-size:20px">Your receipt</h1>
<table style="border-collapse:collapse">${lines.map(([k, v]) => `<tr><th style="text-align:left;padding:4px 16px 4px 0">${e(k)}</th><td>${e(v)}</td></tr>`).join("")}</table>
${included ? `<p>${e(included)}</p>` : ""}<p>${e(plain)}</p><p>Seller: ${e(sellerLine)}<br>${e(contact)}</p></body></html>`;
  return { subject: `${o.mode === "test" ? "[Test] " : ""}AUTONUITY Academy receipt ${o.reference}`, text, html, inline: markParts(mark) };
}

async function sendReceipt(ctx, o) {
  const to = o.kind === "enrolment" || isHousehold(o) ? o.payer_email : o.contact_email;
  const status = to ? await deliverMessage(ctx, `receipt-${o.reference}`, to, receiptContent(ctx, o, await markBytes(ctx))) : "none";
  await run(ctx.db, "UPDATE academy_orders SET receipt_delivery = ?, receipt_at = ? WHERE id = ?", status, iso(ctx.now), o.id);
}

// ------------------------------------------------------------------------------------------------ webhooks
async function stripeWebhook(ctx) {
  ctx.actor = "provider";
  const raw = await readText(ctx.request, WEBHOOK_MAX);
  if (!paymentsAllowed(ctx.env) || !ctx.env.STRIPE_WEBHOOK_SECRET) throw new HttpError(503, "payments-unavailable", "Payments are not open here.");
  const valid = await verifyStripeSignature(raw, ctx.request.headers.get("Stripe-Signature"), ctx.env.STRIPE_WEBHOOK_SECRET,
    Math.floor(ctx.now.getTime() / 1000));
  if (!valid) throw new HttpError(400, "bad-signature", "The signature did not match.");
  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    throw new HttpError(400, "bad-json", "The event could not be read.");
  }
  if (!event || typeof event.id !== "string" || typeof event.type !== "string" || !event.data || !event.data.object) {
    throw new HttpError(400, "bad-event", "The event could not be read.");
  }
  if (Boolean(event.livemode) !== (commerceMode(ctx.env) === "live")) {
    throw new HttpError(400, "wrong-mode", "Test events never reach live payments, and live events never reach test ones.");
  }
  return recordEvent(ctx, "stripe", event.id, event.type, event.livemode, () => stripeEvent(ctx, event));
}

async function recordEvent(ctx, provider, id, type, livemode, handle) {
  const key = `${provider}:${id}`;
  if (await first(ctx.db, "SELECT 1 AS y FROM academy_payment_events WHERE id = ?", key)) return { body: { received: true, duplicate: true } };
  const { outcome, order } = await handle();
  // Recorded once handled: if handling fails, the provider sends the event again, and handling is safe to repeat.
  await run(ctx.db, `INSERT OR IGNORE INTO academy_payment_events (id, provider, type, livemode, order_id, received_at, outcome)
    VALUES (?, ?, ?, ?, ?, ?, ?)`, key, provider, String(type).slice(0, 80), livemode ? 1 : 0, order ? order.id : null,
  iso(ctx.now), String(outcome || "handled").slice(0, 40));
  return { body: { received: true } };
}

async function orderWhere(ctx, sql, ...args) {
  return args.some((a) => a === null || a === undefined || a === "") ? null : first(ctx.db, `SELECT * FROM academy_orders WHERE ${sql}`, ...args);
}

async function stripeEvent(ctx, event) {
  const obj = event.data.object;
  // Mentor's subscriptions (Subscriptions & usage, Dec 18, 2026) share this verified, de-duplicated endpoint.
  const mentor = await import("./mentor.js");
  if (mentor.isSubscriptionEvent(event)) return mentor.subscriptionEvent(ctx, event);
  const done = async (order, result) => ({ order, outcome: (result && result.outcome) || (order ? (await orderById(ctx.db, order.id)).status : "unknown-order") });
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
    case "checkout.session.expired": {
      const order = await orderWhere(ctx, "provider = 'stripe' AND provider_ref = ?", obj.id);
      if (!order) return { outcome: "unknown-order" };
      return done(order, await applyStripeSession(ctx, order, obj));
    }
    case "checkout.session.async_payment_failed": {
      const order = await orderWhere(ctx, "provider = 'stripe' AND provider_ref = ?", obj.id);
      if (!order) return { outcome: "unknown-order" };
      return done(order, await setStatus(ctx, order, "failed", ["open", "pending", "canceled", "expired"]));
    }
    case "charge.refunded": {
      const order = await orderWhere(ctx, "provider = 'stripe' AND provider_payment = ?", obj.payment_intent);
      if (!order) return { outcome: "unmatched" };
      return done(order, await applyRefundTotal(ctx, order, obj.amount_refunded));
    }
    case "charge.dispute.created":
    case "charge.dispute.closed": {
      const order = await orderWhere(ctx, "provider = 'stripe' AND provider_payment = ?", obj.payment_intent);
      if (!order) return { outcome: "unmatched" };
      const phase = event.type === "charge.dispute.created" ? "opened" : obj.status === "lost" ? "lost" : "won";
      return done(order, await applyDispute(ctx, order, phase, obj.status));
    }
    case "invoice.paid": {
      const order = await orderWhere(ctx, "provider = 'stripe-invoice' AND provider_ref = ?", obj.id);
      if (!order) return { outcome: "unknown-order" };
      return done(order, await fulfil(ctx, order, { amount: obj.amount_paid, currency: obj.currency, livemode: obj.livemode, payment: obj.id }));
    }
    case "invoice.sent": {
      // Stripe's own word that the invoice went out: it settles a send whose answer was lost (docs/27).
      const order = await orderWhere(ctx, "provider = 'stripe-invoice' AND provider_ref = ?", obj.id);
      if (!order) return { outcome: "unknown-order" };
      await run(ctx.db, `UPDATE academy_orders SET invoice_state = 'sent', invoice_sent_at = COALESCE(invoice_sent_at, ?), invoice_error = NULL,
        updated_at = ? WHERE id = ?`, iso(ctx.now), iso(ctx.now), order.id);
      return { order, outcome: "invoice-sent" };
    }
    case "invoice.voided":
    case "invoice.marked_uncollectible": {
      const order = await orderWhere(ctx, "provider = 'stripe-invoice' AND provider_ref = ?", obj.id);
      if (!order) return { outcome: "unknown-order" };
      return done(order, await setStatus(ctx, order, event.type === "invoice.voided" ? "void" : "failed", ["invoiced"]));
    }
    case "invoice.payment_failed": {
      const order = await orderWhere(ctx, "provider = 'stripe-invoice' AND provider_ref = ?", obj.id);
      if (!order) return { outcome: "unknown-order" };
      await run(ctx.db, "UPDATE academy_orders SET attention = 'invoice-payment-failed', updated_at = ? WHERE id = ?", iso(ctx.now), order.id);
      return { order, outcome: "attention" };
    }
    default:
      return { outcome: "ignored" };
  }
}

async function paypalWebhook(ctx) {
  ctx.actor = "provider";
  const raw = await readText(ctx.request, WEBHOOK_MAX);
  if (!paymentsAllowed(ctx.env) || !ctx.env.PAYPAL_WEBHOOK_ID) throw new HttpError(503, "payments-unavailable", "Payments are not open here.");
  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    throw new HttpError(400, "bad-json", "The event could not be read.");
  }
  if (!event || typeof event !== "object" || Array.isArray(event) || typeof event.id !== "string" || typeof event.event_type !== "string") {
    throw new HttpError(400, "bad-event", "The event could not be read.");
  }
  const header = (name) => ctx.request.headers.get(name);
  const fields = { auth_algo: header("PAYPAL-AUTH-ALGO"), cert_url: header("PAYPAL-CERT-URL"),
    transmission_id: header("PAYPAL-TRANSMISSION-ID"), transmission_sig: header("PAYPAL-TRANSMISSION-SIG"),
    transmission_time: header("PAYPAL-TRANSMISSION-TIME") };
  if (Object.values(fields).some((v) => !v || v.length > 4096)) throw new HttpError(400, "bad-signature", "The event could not be verified.");
  // PayPal verifies the event exactly as it was sent: the body goes back unchanged, never parsed and re-serialized.
  const check = `{${Object.entries(fields).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(",")},`
    + `"webhook_id":${JSON.stringify(ctx.env.PAYPAL_WEBHOOK_ID)},"webhook_event":${raw}}`;
  let verdict;
  try {
    verdict = await paypalApi(ctx, "POST", "/v1/notifications/verify-webhook-signature", { raw: check });
  } catch (e) {
    if (e instanceof ProviderError) throw new HttpError(502, "verify-failed", "The event could not be verified just now.");
    throw e;
  }
  if (!verdict || verdict.verification_status !== "SUCCESS") throw new HttpError(400, "bad-signature", "The event could not be verified.");
  return recordEvent(ctx, "paypal", event.id, event.event_type, commerceMode(ctx.env) === "live", () => paypalEvent(ctx, event));
}

function upLink(resource) {
  const up = ((resource && resource.links) || []).find((l) => l.rel === "up");
  const m = up && /\/captures\/([^/?#]+)/.exec(up.href || "");
  return m ? decodeURIComponent(m[1]) : null;
}

async function orderForCapture(ctx, cap) {
  const related = cap && cap.supplementary_data && cap.supplementary_data.related_ids;
  return (await orderWhere(ctx, "provider = 'paypal' AND id = ?", cap && cap.custom_id))
    || (await orderWhere(ctx, "provider = 'paypal' AND provider_ref = ?", related && related.order_id))
    || orderWhere(ctx, "provider = 'paypal' AND provider_payment = ?", cap && cap.id);
}

async function paypalEvent(ctx, event) {
  const r = event.resource || {};
  const done = async (order, result) => ({ order, outcome: (result && result.outcome) || (await orderById(ctx.db, order.id)).status });
  switch (event.event_type) {
    case "CHECKOUT.ORDER.APPROVED": {
      // The payer approved on PayPal's page but may never come back (the tab closed): the payment is taken here, with
      // the same request id as the return page uses, so it is taken once whichever arrives first (review of Dec 14).
      const order = await orderWhere(ctx, "provider = 'paypal' AND provider_ref = ?", r.id);
      if (!order) return { outcome: "unknown-order" };
      if (order.status !== "open") return done(order, null);
      return done(order, await syncOrder(ctx, order) && null);
    }
    case "PAYMENT.CAPTURE.COMPLETED":
    case "PAYMENT.CAPTURE.PENDING":
    case "PAYMENT.CAPTURE.DENIED":
    case "PAYMENT.CAPTURE.DECLINED": {
      const order = await orderForCapture(ctx, r);
      if (!order) return { outcome: "unknown-order" };
      let payer = {};
      if (r.status === "COMPLETED" && !order.payer_email && order.provider_ref) {
        try {
          payer = payerOf(await paypalApi(ctx, "GET", `/v2/checkout/orders/${encodeURIComponent(order.provider_ref)}`));
        } catch (e) {
          if (!(e instanceof ProviderError)) throw e;
        }
      }
      return done(order, await applyPayPalCapture(ctx, order, r, payer));
    }
    case "PAYMENT.CAPTURE.REFUNDED": {
      const capture = upLink(r);
      const order = (await orderWhere(ctx, "provider = 'paypal' AND provider_payment = ?", capture))
        || (await orderWhere(ctx, "provider = 'paypal' AND id = ?", r.custom_id));
      if (!order) return { outcome: "unmatched" };
      return done(order, await addRefundOnce(ctx, order, `paypal-refund:${r.id}`, centsOf(r.amount)));
    }
    case "PAYMENT.CAPTURE.REVERSED": {
      const order = await orderWhere(ctx, "provider = 'paypal' AND provider_payment = ?", r.id);
      if (!order) return { outcome: "unmatched" };
      return done(order, await applyDispute(ctx, order, "lost"));
    }
    case "CUSTOMER.DISPUTE.CREATED":
    case "CUSTOMER.DISPUTE.RESOLVED": {
      const tx = ((r.disputed_transactions || [])[0] || {}).seller_transaction_id;
      const order = await orderWhere(ctx, "provider = 'paypal' AND provider_payment = ?", tx);
      if (!order) return { outcome: "unmatched" };
      if (event.event_type === "CUSTOMER.DISPUTE.CREATED") return done(order, await applyDispute(ctx, order, "opened", r.status));
      const code = String((r.dispute_outcome || {}).outcome_code || "");
      return done(order, await applyDispute(ctx, order, /BUYER/.test(code) ? "lost" : "won"));
    }
    default:
      return { outcome: "ignored" };
  }
}

// ------------------------------------------------------------------------------------------------ access
/** How an enrollment got its place, and whether the place is still active. */
export async function accessOf(db, enrollmentId) {
  const a = await first(db, "SELECT pathway, source, created_at, ended_at, ended_reason FROM academy_enrollment_access WHERE enrollment_id = ?", enrollmentId);
  return a ? { pathway: a.pathway, active: !a.ended_at, ended_reason: a.ended_reason || null } : null;
}

/** With fees on, the lessons, saving progress, assessments and certificates need an active place (pay to begin, the
 * founder, Dec 14, 2026). */
export async function requireAccess(ctx, e) {
  if (!commerceOn(ctx.env)) return;
  const a = await accessOf(ctx.db, e.id);
  if (a && a.active) return;
  if (a) {
    throw new HttpError(402, "enrolment-ended", "This enrolment has ended, so its lessons are closed and new work can’t be "
      + "saved. Your records are kept.", { ended_reason: a.ended_reason });
  }
  throw new HttpError(402, "enrolment-required", "This programme needs an enrolment first: a paid, subsidized or sponsored place.");
}

/** Statements that create the place record of a new enrollment made without a payment (free, or an institution's pool). */
export function freeAccessStatement(db, enrollmentId, now) {
  return stmt(db, `INSERT OR IGNORE INTO academy_enrollment_access (enrollment_id, pathway, source, created_at)
    SELECT ?, 'free', 'free', ? WHERE EXISTS (SELECT 1 FROM academy_enrollments WHERE id = ?)`, enrollmentId, now, enrollmentId);
}

/** When a learner key is deleted: its orders stay for accounting, unlinked and without the payer's name and address. */
export function accountErasureStatements(db, accountId, now) {
  return [
    stmt(db, `UPDATE academy_orders SET account_id = NULL, payer_email = NULL, payer_name = NULL, updated_at = ?,
      status = CASE WHEN status = 'open' THEN 'canceled' ELSE status END,
      closed_at = CASE WHEN status = 'open' THEN ? ELSE closed_at END WHERE account_id = ?`, now, now, accountId),
    stmt(db, `UPDATE academy_applications SET account_id = NULL,
      status = CASE WHEN status IN ('pending', 'approved') THEN 'withdrawn' ELSE status END WHERE account_id = ?`, accountId),
  ];
}

// ------------------------------------------------------------------------------------------------ places
const USED = "(a.ended_reason IS NULL OR a.ended_reason <> 'released')";

/** An institution's learner places: paid for, sponsored or granted, and how many its seats use. */
export async function institutionPlaces(db, institutionId) {
  const pools = await all(db, `SELECT p.id, p.reference, p.source, p.places, p.programme, p.created_at,
    (SELECT COUNT(*) FROM academy_enrollment_access a WHERE a.pool_id = p.id AND ${USED}) AS used
    FROM academy_place_pools p WHERE p.institution_id = ? AND p.revoked_at IS NULL ORDER BY p.created_at`, institutionId);
  const total = pools.reduce((s, p) => s + p.places, 0);
  const used = pools.reduce((s, p) => s + Math.min(p.used, p.places), 0);
  return { total, used, available: Math.max(0, total - used), pools };
}

/**
 * Which pool each of `count` new seats draws on (oldest first), for a group of `programme`. Throws 402 when there are
 * not enough places. The seats' own inserts check the pool again, so two requests at once can't overdraw it.
 */
export async function seatPools(db, institutionId, programme, count) {
  const { pools } = await institutionPlaces(db, institutionId);
  const plan = [];
  let left = 0;
  for (const p of pools) {
    if (p.programme && p.programme !== programme) continue;
    const free = Math.max(0, p.places - p.used);
    left += free;
    for (let i = 0; i < free && plan.length < count; i += 1) plan.push(p.id);
  }
  if (plan.length < count) {
    throw new HttpError(402, "places-needed", left
      ? `Your institution has ${left} learner ${left === 1 ? "place" : "places"} left for this programme. Ask for more places on the For institutions page.`
      : "Your institution has no learner places left for this programme. Ask for more places on the For institutions page.",
    { places_left: left });
  }
  return plan;
}

export const POOL_HAS_ROOM = `(SELECT places FROM academy_place_pools WHERE id = ? AND revoked_at IS NULL)
  > (SELECT COUNT(*) FROM academy_enrollment_access a WHERE a.pool_id = ? AND ${USED})`;

/** Free places left in a pool for individuals, after places used and codes still outstanding. */
export async function poolRoom(db, poolId, now) {
  const p = await first(db, `SELECT p.places, (SELECT COUNT(*) FROM academy_enrollment_access a WHERE a.pool_id = p.id AND ${USED}) AS used,
    (SELECT COUNT(*) FROM academy_place_codes c WHERE c.pool_id = p.id AND c.used_at IS NULL AND c.expires_at > ?) AS codes,
    (SELECT COALESCE(SUM(k.places), 0) FROM academy_place_pools k WHERE k.parent_id = p.id AND k.revoked_at IS NULL) AS allocated
    FROM academy_place_pools p WHERE p.id = ? AND p.revoked_at IS NULL`, now, poolId);
  return p ? Math.max(0, p.places - p.used - p.codes - p.allocated) : 0;
}

async function redeemCode(ctx, h, body) {
  const p = h.need(ctx, "account");
  needCommerce(ctx);
  const code = normalizeCode(body.code);
  const fail = async () => {
    if (await h.limited(ctx, "signin")) throw new HttpError(429, "slow-down", "Too many tries. Please wait a minute and try again.");
    throw new HttpError(400, "bad-code", "That code didn’t work. Check it, or ask whoever gave it to you.");
  };
  if (!/^NSP[A-Z2-9]{12}$/.test(code)) return fail();
  const hash = await sha256Hex(code);
  const row = await first(ctx.db, `SELECT c.*, pl.revoked_at AS pool_revoked, pl.source AS pool_source,
    pl.source_id AS pool_source_id FROM academy_place_codes c JOIN academy_place_pools pl ON pl.id = c.pool_id
    WHERE c.code_hash = ?`, hash);
  if (!row) {
    // A workshop booking's shared code (Launch Playbook, Dec 16, 2026): many people, one seat each.
    const w = await first(ctx.db, `SELECT w.*, pl.revoked_at AS pool_revoked FROM academy_workshop_codes w
      JOIN academy_place_pools pl ON pl.id = w.pool_id WHERE w.code_hash = ?`, hash);
    if (w) return redeemWorkshop(ctx, h, p, body, hash, w, fail);
  }
  if (!row || row.used_at || row.revoked_at || row.pool_revoked || row.expires_at <= iso(ctx.now)) return fail();
  // A household pass's invitation (docs/28, 28.7): one person, on a path the pass covers.
  const pass = row.pool_source === "order" ? await passOfOrder(ctx, row.pool_source_id) : null;
  const wanted = String(body.programme || "");
  if (row.programme && wanted && wanted !== row.programme) {
    throw new HttpError(400, "other-programme", `This code is for ${PROGRAMMES[row.programme].title}.`);
  }
  const prog = h.programmeOf(row.programme || wanted, ctx);
  if (pass && !(pass.limits.programmes || []).includes(prog.id)) {
    throw new HttpError(400, "other-programme", `This invitation is for ${pass.limits.programmes.map((t) => PROGRAMMES[t].title).join(", ")}.`);
  }
  keySavedCheck(p);
  await h.needAdult(ctx);
  const band = learnerBand(body);
  guideCheck(p, prog, band);
  // The same rule as a paid place: a key already enrolled in this programme takes another learner only when asked.
  const slot = await placeSlot(ctx, p.id, prog, body.another);
  const enr = newId("enr");
  const now = iso(ctx.now);
  await ctx.db.batch([
    // Used once, never once revoked, never past its pool's places, and one learner for each seat of a household pass:
    // checked in the same statement that uses the code, so two people at once can never both get the last place.
    stmt(ctx.db, `UPDATE academy_place_codes SET used_at = ?, used_enrollment = ? WHERE code_hash = ? AND used_at IS NULL
      AND revoked_at IS NULL AND expires_at > ? AND ${POOL_HAS_ROOM}
      AND (seat IS NULL OR NOT EXISTS (SELECT 1 FROM academy_place_codes x WHERE x.pool_id = academy_place_codes.pool_id
        AND x.seat = academy_place_codes.seat AND x.used_at IS NOT NULL))`,
    now, enr, hash, now, row.pool_id, row.pool_id),
    stmt(ctx.db, `INSERT INTO academy_enrollments (id, owner_type, owner_id, institution_id, group_id, programme, version, mode,
      requirements, label, created_at, updated_at, age_band) SELECT ?, 'account', ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE EXISTS (SELECT 1 FROM academy_place_codes WHERE code_hash = ? AND used_enrollment = ?)`,
    enr, p.id, prog.id, prog.version, prog.minor ? "guided" : "self", JSON.stringify(prog.requirements),
    `${prog.short} learner ${slot}`, now, now, band, hash, enr),
    stmt(ctx.db, `INSERT INTO academy_enrollment_access (enrollment_id, pathway, source, pool_id, created_at)
      SELECT ?, ?, 'code', ?, ? WHERE EXISTS (SELECT 1 FROM academy_enrollments WHERE id = ?)`,
    // A household seat is a place someone else bought in a block; the access table's list of pathways can't grow
    // without rebuilding it, so it is recorded as 'institution', with the pass's own pool.
    enr, pass ? "institution" : "sponsored", row.pool_id, now, enr),
    // This learner now has a place: an application still open for it is closed (it never moves to a sibling).
    stmt(ctx.db, `UPDATE academy_applications SET status = 'withdrawn', decided_at = COALESCE(decided_at, ?) WHERE account_id = ?
      AND programme = ? AND slot = ? AND status IN ('pending', 'approved') AND EXISTS (SELECT 1 FROM academy_enrollments WHERE id = ?)`,
    now, p.id, prog.id, slot, enr),
  ]);
  const e = await first(ctx.db, "SELECT * FROM academy_enrollments WHERE id = ?", enr);
  if (!e) {
    const room = await first(ctx.db, `SELECT ${POOL_HAS_ROOM} AS room`, row.pool_id, row.pool_id);
    if (room && !room.room) throw new HttpError(409, "places-used", "Every place this code draws on is in use. Nothing was added.");
    throw new HttpError(409, "code-used", "That code has just been used.");
  }
  await h.audit(ctx, "place.redeem", enr, { programme: prog.id, pool: row.pool_id, pass: pass ? pass.id : undefined,
    seat: row.seat || undefined });
  return { status: 201, body: { enrollment: await h.enrollmentSummary(ctx, e) } };
}

/**
 * A workshop booking's private code (Launch Playbook, Dec 16, 2026, pages 101 to 105), activated at /unlock: one code
 * for the booking, shared in the room. Each person gets one seat in the named programme at no charge, with no payment
 * details, until the booking's seats are used or 60 days after the workshop. The same person claiming again uses no
 * second seat, and the course stays theirs for life: it never depends on the host renewing its group services.
 */
async function redeemWorkshop(ctx, h, p, body, hash, w, fail) {
  if (w.revoked_at || w.pool_revoked) return fail();
  const wanted = String(body.programme || "");
  if (wanted && wanted !== w.programme) {
    throw new HttpError(400, "other-programme", `This workshop code is for ${PROGRAMMES[w.programme].title}.`);
  }
  const free = { total: 0, total_text: moneyIn(0, "cad") };
  const claimed = () => first(ctx.db, `SELECT e.* FROM academy_workshop_claims c JOIN academy_enrollments e ON e.id = c.enrollment_id
    WHERE c.code_hash = ? AND c.account_id = ?`, hash, p.id);
  const mine = await claimed();
  if (mine) return { status: 200, body: { enrollment: await h.enrollmentSummary(ctx, mine), already: true, ...free } };
  // Workshops were retired with every workshop part on Fri Dec 18, 2026 (the founder: "All workshop parts"; docs/41).
  // A seat already activated stays the learner's for life (above); no new seat is activated. Test-only legacy switch:
  // the local tests set WORKSHOP_LEGACY_TEST to build records from before the retirement, never a server.
  if (!(ctx.env.ACADEMY_LOCAL === "1" && ctx.env.WORKSHOP_LEGACY_TEST === "1")) {
    throw new HttpError(410, "workshop-retired", "AUTONUITY no longer offers workshops, so workshop seat codes can’t be activated. "
      + "Nothing was charged. If you were promised a seat, please contact us.");
  }
  if (w.expires_at <= iso(ctx.now)) {
    throw new HttpError(409, "code-expired", "The 60 days to activate this workshop seat have passed. Nothing was charged. "
      + "Ask the workshop host or AUTONUITY for help.");
  }
  const prog = h.programmeOf(w.programme, ctx);
  keySavedCheck(p);
  await h.needAdult(ctx);
  const band = learnerBand(body);
  guideCheck(p, prog, band);
  const slot = await placeSlot(ctx, p.id, prog, false);
  const enr = newId("enr");
  const now = iso(ctx.now);
  await ctx.db.batch([
    // The seat is taken in the same statement that checks the booking still has one, so two people at once can never
    // both get the last seat, and one person pressing twice gets one.
    stmt(ctx.db, `INSERT OR IGNORE INTO academy_workshop_claims (code_hash, account_id, enrollment_id, created_at)
      SELECT ?, ?, ?, ? WHERE ${POOL_HAS_ROOM}`, hash, p.id, enr, now, w.pool_id, w.pool_id),
    stmt(ctx.db, `INSERT INTO academy_enrollments (id, owner_type, owner_id, institution_id, group_id, programme, version, mode,
      requirements, label, created_at, updated_at, age_band) SELECT ?, 'account', ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE EXISTS (SELECT 1 FROM academy_workshop_claims WHERE code_hash = ? AND account_id = ? AND enrollment_id = ?)`,
    enr, p.id, prog.id, prog.version, prog.minor ? "guided" : "self", JSON.stringify(prog.requirements),
    `${prog.short} learner ${slot}`, now, now, band, hash, p.id, enr),
    stmt(ctx.db, `INSERT INTO academy_enrollment_access (enrollment_id, pathway, source, pool_id, created_at)
      SELECT ?, 'sponsored', 'code', ?, ? WHERE EXISTS (SELECT 1 FROM academy_enrollments WHERE id = ?)`, enr, w.pool_id, now, enr),
    stmt(ctx.db, `UPDATE academy_applications SET status = 'withdrawn', decided_at = COALESCE(decided_at, ?) WHERE account_id = ?
      AND programme = ? AND slot = ? AND status IN ('pending', 'approved') AND EXISTS (SELECT 1 FROM academy_enrollments WHERE id = ?)`,
    now, p.id, prog.id, slot, enr),
  ]);
  const e = await first(ctx.db, "SELECT * FROM academy_enrollments WHERE id = ?", enr);
  if (!e) {
    const again = await claimed();
    if (again) return { status: 200, body: { enrollment: await h.enrollmentSummary(ctx, again), already: true, ...free } };
    throw new HttpError(409, "places-used", "Every seat for this workshop has been activated. Nothing was charged. "
      + "Ask the workshop host or AUTONUITY for help.");
  }
  await h.audit(ctx, "workshop.redeem", enr, { programme: prog.id, booking: w.booking, pool: w.pool_id });
  return { status: 201, body: { enrollment: await h.enrollmentSummary(ctx, e), ...free } };
}

/** Whether this key holds a seat activated from a workshop booking's code: the family rate is for those learners. */
async function hasWorkshopSeat(ctx, accountId) {
  return Boolean(await first(ctx.db, `SELECT 1 FROM academy_workshop_claims c JOIN academy_enrollments e ON e.id = c.enrollment_id
    WHERE c.account_id = ? LIMIT 1`, accountId));
}

// ------------------------------------------------------------------------------------------------ applications
function applicationView(a) {
  const prog = PROGRAMMES[a.programme] || {};
  return { reference: a.reference, programme: a.programme, title: prog.title, kind: a.kind, slot: a.slot,
    learner: prog.short ? `${prog.short} learner ${a.slot}` : null, age_band: a.age_band || null,
    reason: a.reason, status: a.status, created_at: a.created_at, decided_at: a.decided_at, expires_at: a.expires_at,
    amount: a.kind === "subsidized" ? pathwayOf("subsidized").amount : 0,
    amount_text: a.kind === "subsidized" ? money(pathwayOf("subsidized").amount) : "Free to the learner" };
}

async function createApplication(ctx, h, body) {
  const p = h.need(ctx, "account");
  needCommerce(ctx);
  const prog = h.programmeOf(String(body.programme || ""), ctx);
  keySavedCheck(p);
  await h.needAdult(ctx);
  const band = learnerBand(body);
  guideCheck(p, prog, band);
  const kind = ["subsidized", "sponsored"].includes(body.kind) ? body.kind : null;
  const errors = {};
  if (!kind) errors.kind = "Choose a subsidized or a sponsored place.";
  if (!Object.prototype.hasOwnProperty.call(REASONS, body.reason)) errors.reason = "Choose the reason closest to yours.";
  if (body.adult_confirmed !== true) errors.adult_confirmed = "Please confirm.";
  if (Object.keys(errors).length) throw new HttpError(400, "invalid", "Please check the form.", { errors });
  if (await h.limited(ctx, "apply")) throw new HttpError(429, "slow-down", "Too many applications from this connection.");
  // An application is for the next learner on the key; its approval belongs to that learner's place only.
  const slot = await placeSlot(ctx, p.id, prog, body.another);
  const a = { id: newId("app"), reference: `APP-${groups(randomChars(8))}` };
  try {
    await run(ctx.db, `INSERT INTO academy_applications (id, reference, account_id, programme, slot, kind, reason, status, created_at,
      age_band) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`, a.id, a.reference, p.id, prog.id, slot, kind, body.reason, iso(ctx.now), band);
  } catch (e) {
    if (/UNIQUE/i.test(String(e && e.message))) {
      throw new HttpError(409, "application-open", "There is already an application for this place. Its decision will show here.");
    }
    throw e;
  }
  await h.audit(ctx, "application.create", a.id, { programme: prog.id, kind, reason: body.reason });
  return { status: 201, body: { application: applicationView(await first(ctx.db, "SELECT * FROM academy_applications WHERE id = ?", a.id)) } };
}

export async function applicationsOf(ctx, accountId) {
  // Approved subsidized places not used in time lapse; the learner can apply again.
  await expireApplications(ctx, accountId);
  return (await all(ctx.db, "SELECT * FROM academy_applications WHERE account_id = ? ORDER BY created_at DESC", accountId)).map(applicationView);
}

async function withdrawApplication(ctx, h, reference) {
  const p = h.need(ctx, "account");
  await h.needAdult(ctx);
  const r = await run(ctx.db, `UPDATE academy_applications SET status = 'withdrawn', decided_at = COALESCE(decided_at, ?)
    WHERE reference = ? AND account_id = ? AND status IN ('pending', 'approved')`, iso(ctx.now), String(reference).toUpperCase(), p.id);
  if (!(r.meta && r.meta.changes)) throw new HttpError(404, "not-found", "That application doesn’t exist, or it can no longer be withdrawn.");
  await h.audit(ctx, "application.withdraw", reference);
  return { body: { withdrawn: true } };
}

/**
 * The owner approves a sponsored place: the learner's enrollment starts at once, drawing on a sponsored or granted
 * pool (automatic access after an approved sponsored enrolment). Returns the enrollment id, or throws.
 */
export async function grantSponsoredPlace(ctx, a, poolId) {
  const prog = PROGRAMMES[a.programme];
  const now = iso(ctx.now);
  const enr = newId("enr");
  const slot = a.account_id ? await nextSlot(ctx, a.account_id, a.programme) : 1;
  const results = await ctx.db.batch([
    stmt(ctx.db, `INSERT INTO academy_enrollments (id, owner_type, owner_id, institution_id, group_id, programme, version, mode,
      requirements, label, created_at, updated_at, age_band) SELECT ?, 'account', ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE EXISTS (SELECT 1 FROM academy_accounts WHERE id = ?) AND EXISTS (SELECT 1 FROM academy_applications WHERE id = ? AND status = 'pending')
      AND ${POOL_HAS_ROOM}`,
    enr, a.account_id, prog.id, prog.version, prog.minor ? "guided" : "self", JSON.stringify(prog.requirements),
    `${prog.short} learner ${slot}`, now, now, a.age_band || null, a.account_id, a.id, poolId, poolId),
    stmt(ctx.db, `INSERT INTO academy_enrollment_access (enrollment_id, pathway, source, pool_id, created_at)
      SELECT ?, 'sponsored', 'application', ?, ? WHERE EXISTS (SELECT 1 FROM academy_enrollments WHERE id = ?)`, enr, poolId, now, enr),
    stmt(ctx.db, `UPDATE academy_applications SET status = 'used', decided_at = ?, used_at = ?, pool_id = ?
      WHERE id = ? AND EXISTS (SELECT 1 FROM academy_enrollments WHERE id = ?)`, now, now, poolId, a.id, enr),
  ]);
  if (!(results[0].meta && results[0].meta.changes)) return null;
  return enr;
}

// ------------------------------------------------------------------------------------------------ institutions, sponsors
async function institutionRequest(ctx, h, body) {
  needCommerce(ctx);
  if (await h.limited(ctx, "apply")) throw new HttpError(429, "slow-down", "Too many requests from this connection. Please wait a minute.");
  const staff = ctx.principal && ctx.principal.kind === "staff" ? ctx.principal : null;
  const errors = {};
  const organisation = cleanText(body.organisation, 160) || (staff ? staff.staff.institution_name : "");
  const contactName = cleanName(body.contact_name).slice(0, 120);
  const email = cleanEmail(body.contact_email);
  const role = cleanText(body.contact_role, 80);
  const students = Number.parseInt(body.students, 10);
  const programme = body.programme && body.programme !== "mixed" ? String(body.programme) : null;
  if (organisation.length < 2) errors.organisation = "Enter the institution’s or organization’s name.";
  if (contactName.length < 2) errors.contact_name = "Enter your name.";
  if (!email) errors.contact_email = "Enter a work email address we can reply to.";
  if (role.length < 2) errors.contact_role = "Enter your role, for example Principal or Training lead.";
  if (!Number.isInteger(students) || students < 1 || students > PRICING.institutional.max_students) {
    errors.students = `Enter the number of learners, from 1 to ${PRICING.institutional.max_students.toLocaleString("en-CA")}.`;
  }
  const type = Object.prototype.hasOwnProperty.call(INSTITUTION_TYPES, body.institution_type) ? body.institution_type : null;
  if (!type) errors.institution_type = "Choose what kind of institution this is.";
  if (programme && !PROGRAMMES[programme]) errors.programme = "Choose a programme.";
  if (body.consent !== true) errors.consent = "Please agree, so that we can answer.";
  if (Object.keys(errors).length) throw new HttpError(400, "invalid", "Please check the form.", { errors });
  // A request is never priced by itself (Round 2 revised review, Dec 15, 2026): its amount stays 0 until a person has
  // checked the institution and written the price in a quotation (payments_owner.js). A school at a published size is
  // told the school rate it will be quoted once its eligibility is checked; everyone else, a written quotation.
  const per = schoolRate(type, students);
  const pending = type === PRICING.institutional.applies_to && pendingTiers().includes(students);
  const o = { id: newId("ord"), reference: `ORD-${groups(randomChars(8))}`, pathway: per ? "volume" : "quote" };
  await run(ctx.db, `INSERT INTO academy_orders (id, reference, kind, pathway, programme, quantity, unit_amount, amount, currency,
    pricing_version, mode, status, institution_id, organisation, contact_name, contact_email, contact_role, note, consent_at,
    consent_wording, institution_type, eligibility, created_at, updated_at)
    VALUES (?, ?, 'institution', ?, ?, ?, 0, 0, ?, ?, ?, 'requested', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unverified', ?, ?)`,
  o.id, o.reference, o.pathway, programme, students, INST_CURRENCY, PRICING.version,
  commerceMode(ctx.env), staff ? staff.institution_id : null, organisation, contactName, email, role,
  cleanText(body.note, 500) || null, iso(ctx.now), await wording(ctx, ORDER_WORDING.institution), type, iso(ctx.now), iso(ctx.now));
  await note(ctx, "order.institution_request", { id: o.id, reference: o.reference, institution_id: staff ? staff.institution_id : null },
    { students, pathway: o.pathway, institution_type: type });
  return { status: 201, body: { reference: o.reference, pathway: o.pathway, students, institution_type: type,
    rate: per ? "school-rate-once-checked" : pending ? "rate-being-confirmed" : "quotation",
    per_student_text: per ? moneyIn(per, INST_CURRENCY) : null, total_text: per ? moneyIn(per * students, INST_CURRENCY) : null } };
}

async function sponsorshipRequest(ctx, h, body) {
  needCommerce(ctx);
  if (await h.limited(ctx, "apply")) throw new HttpError(429, "slow-down", "Too many requests from this connection. Please wait a minute.");
  const errors = {};
  const type = Object.prototype.hasOwnProperty.call(SPONSOR_TYPES, body.sponsor_type) ? body.sponsor_type : null;
  const organisation = cleanText(body.organisation, 160);
  const contactName = cleanName(body.contact_name).slice(0, 120);
  const email = cleanEmail(body.contact_email);
  const learners = Number.parseInt(body.learners, 10);
  const focus = Object.prototype.hasOwnProperty.call(FOCUS, body.focus) ? body.focus : null;
  const pref = Object.prototype.hasOwnProperty.call(PAY_PREFS, body.payment_preference) ? body.payment_preference : null;
  if (!type) errors.sponsor_type = "Choose who is sponsoring.";
  if (type && type !== "individual" && organisation.length < 2) errors.organisation = "Enter the organization’s name.";
  if (contactName.length < 2) errors.contact_name = "Enter your name.";
  if (!email) errors.contact_email = "Enter an email address we can reply to.";
  if (!Number.isInteger(learners) || learners < 1 || learners > PRICING.sponsorship.max_learners) {
    errors.learners = `Enter the number of learners, from 1 to ${PRICING.sponsorship.max_learners.toLocaleString("en-CA")}.`;
  }
  if (!focus) errors.focus = "Choose who the places are for.";
  if (!pref) errors.payment_preference = "Choose how you would prefer to pay.";
  if (body.consent !== true) errors.consent = "Please agree, so that we can answer.";
  if (Object.keys(errors).length) throw new HttpError(400, "invalid", "Please check the form.", { errors });
  const per = PRICING.sponsorship.per_learner;
  const s = { id: newId("sps"), reference: `SPS-${groups(randomChars(8))}`, order: newId("ord"), orderRef: `ORD-${groups(randomChars(8))}` };
  const now = iso(ctx.now);
  const hash = await wording(ctx, ORDER_WORDING.sponsorship);
  await ctx.db.batch([
    stmt(ctx.db, `INSERT INTO academy_sponsorships (id, reference, sponsor_type, organisation, contact_name, contact_email, learners,
      focus, region, payment_preference, benchmark_amount, currency, pricing_version, mode, status, consent_at, consent_wording,
      order_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'requested', ?, ?, ?, ?, ?)`,
    s.id, s.reference, type, organisation || null, contactName, email, learners, focus, cleanText(body.region, 80) || null, pref,
    per * learners, SPONSOR_CURRENCY, PRICING.version, commerceMode(ctx.env), now, hash, s.order, now, now),
    // The sponsor sees this total in the reply: it is the written summary an invoice must match (docs/27).
    stmt(ctx.db, `INSERT INTO academy_orders (id, reference, kind, pathway, quantity, unit_amount, amount, currency, pricing_version,
      mode, status, sponsorship_id, organisation, contact_name, contact_email, consent_at, consent_wording, summary_amount,
      summary_version, summary_at, created_at, updated_at)
      VALUES (?, ?, 'sponsorship', 'sponsor', ?, ?, ?, ?, ?, ?, 'requested', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    s.order, s.orderRef, learners, per, per * learners, SPONSOR_CURRENCY, PRICING.version, commerceMode(ctx.env), s.id,
    organisation || null, contactName, email, now, hash, per * learners, PRICING.version, now, now, now),
  ]);
  await note(ctx, "sponsorship.request", { id: s.order, reference: s.orderRef }, { sponsorship: s.reference, learners, focus, preference: pref });
  return { status: 201, body: { reference: s.reference, learners, per_learner_text: moneyIn(per, SPONSOR_CURRENCY), total_text: moneyIn(per * learners, SPONSOR_CURRENCY) } };
}

// ------------------------------------------------------------------------------------------------ household passes
/**
 * Household passes (docs/28, 28.7): one payment for a set number of single-use invitations, one per person, each
 * learner with their own progress. Sold only in test mode on this computer, and only for an offer enabled for testing
 * (ACADEMY_TEST_OFFERS); a live sale needs the founder's sale and fulfilment approvals in content/catalogue.json, and
 * display approval alone never sells anything.
 *
 * The orders table's list of kinds can't grow without rebuilding the table (migrations stay additive), so a pass is
 * stored as an order for places with no institution, naming its catalogue offer and version. Payment creates its pool
 * (fulfilPlaces). The buyer issues the invitations once; each is a place code for one numbered seat. Cancelling an
 * unused invitation and issuing a new one never adds a place, and a code can never take a pool past its places
 * (redeemCode), so a four-person pass can never enrol a fifth learner.
 */
// ------------------------------------------------------------------------------------------------ the 2027 roadmap
/**
 * The founder's roadmap (Dec 16, 2026; content/catalogue.json, schedule): a programme or pass takes a place or payment
 * only from its release month, the month the site was built for. Q1 is Senior (65+) only. A test on this computer may
 * preview a later month (ACADEMY_TEST_MONTH, set only by tools/academy_local.mjs for tests); production ignores it.
 */
const MONTH = /^[0-9]{4}-(0[1-9]|1[0-2])$/;
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
  "November", "December"];
export function releaseMonth(env) {
  const test = env && env.ACADEMY_LOCAL === "1" ? String(env.ACADEMY_TEST_MONTH || "") : "";
  return MONTH.test(test) ? test : CATALOGUE.schedule.current;
}
function monthName(m) {
  const [year, n] = String(m).split("-");
  return `${MONTH_NAMES[Number(n) - 1]} ${year}`;
}
export function needReleased(ctx, prog) {
  const opens = (CATALOGUE.schedule.programmes || {})[prog.id];
  if (!opens || opens > releaseMonth(ctx.env)) {
    throw new HttpError(409, "not-released", opens
      ? `${prog.title} opens in ${monthName(opens)}. Enrolment and payment aren’t available until then. Nothing was charged.`
      : `${prog.title} isn’t available yet. Nothing was charged.`);
  }
  return prog;
}

const NO_EXPIRY = "9999-12-31T23:59:59.999Z";
export const HOUSEHOLD_IDS = CATALOGUE.offers.filter((o) => o.kind === "household").map((o) => o.id);

export function householdOffer(id) {
  return CATALOGUE.offers.find((o) => o.id === id && o.kind === "household") || null;
}

export function isHousehold(o) {
  return Boolean(o && o.kind === "institution" && o.offer_id && !o.institution_id && householdOffer(o.offer_id));
}

export function householdSaleAllowed(env, offer) {
  if (!offer || !paymentsAllowed(env)) return false;
  const mode = commerceMode(env);
  if (mode === "test") return String(env.ACADEMY_TEST_OFFERS || "").split(",").map((s) => s.trim()).includes(offer.id);
  const a = offer.approvals || {};
  return mode === "live" && a.sale === true && a.fulfilment === true && !["disabled", "proposed"].includes(offer.status);
}

async function passOfOrder(ctx, orderId) {
  const o = orderId ? await orderById(ctx.db, orderId) : null;
  return isHousehold(o) ? householdOffer(o.offer_id) : null;
}

/**
 * A full refund or a lost dispute: the pass's unused invitations stop working at once. Learners already enrolled keep
 * their places until a person decides (attention: refund-review), because the refund policy is still to be decided.
 */
async function closeHousehold(ctx, order, reason) {
  const now = iso(ctx.now);
  await ctx.db.batch([
    stmt(ctx.db, "UPDATE academy_place_pools SET revoked_at = COALESCE(revoked_at, ?) WHERE source = 'order' AND source_id = ?",
      now, order.id),
    stmt(ctx.db, `UPDATE academy_place_codes SET revoked_at = ? WHERE used_at IS NULL AND revoked_at IS NULL
      AND pool_id IN (SELECT id FROM academy_place_pools WHERE source = 'order' AND source_id = ?)`, now, order.id),
  ]);
  await note(ctx, "household.closed", order, { reason });
}

async function householdCheckout(ctx, h, body) {
  const p = h.need(ctx, "account");
  needCommerce(ctx);
  const offer = householdOffer(String(body.offer || ""));
  if (!householdSaleAllowed(ctx.env, offer)) {
    throw new HttpError(403, "offer-unavailable", "This pass isn’t for sale here. Nothing was charged.");
  }
  if (!offer.launch || offer.launch > releaseMonth(ctx.env)) {
    throw new HttpError(409, "not-released", offer.launch ? `This pass opens in ${monthName(offer.launch)}. Nothing was charged.`
      : "This pass isn’t available. Nothing was charged.");
  }
  keySavedCheck(p);
  await h.needAdult(ctx);
  if (body.adult_confirmed !== true) throw new HttpError(400, "confirm", "Please confirm that you are 18 or older.");
  // The workshop family addition (Launch Playbook, Dec 16, 2026): for someone who has activated an included seat.
  if ((offer.limits || {}).requires === "workshop-seat" && !(await hasWorkshopSeat(ctx, p.id))) {
    throw new HttpError(409, "needs-workshop-seat", "The family rate is for someone who has activated an included workshop seat. "
      + "Nothing was charged.");
  }
  const provider = ["stripe", "paypal"].includes(body.provider) ? body.provider : null;
  if (!provider) throw new HttpError(400, "provider", "Choose how to pay.");
  if (!providersReady(ctx.env)[provider]) {
    throw new HttpError(503, "provider-unavailable", provider === "paypal" ? "PayPal isn’t available right now. Nothing was charged."
      : "Card payments aren’t available right now. Nothing was charged.");
  }
  if (await h.limited(ctx, "checkout")) throw new HttpError(429, "slow-down", "Too many payment attempts from this connection. Please wait a minute.");
  const amount = offer.price.amount_minor;
  const currency = offer.currency.toLowerCase();
  if (body.expected_amount !== undefined && body.expected_amount !== amount) {
    throw new HttpError(409, "price-changed", "The price isn’t the one you saw any more. Nothing was charged. Look at it again.",
      { amount, amount_text: moneyIn(amount, currency) });
  }
  // An unfinished checkout for this pass on this key is resumed or set aside: never two open at once (a unique index
  // in migration 0006 holds even when two presses arrive together).
  const open = await first(ctx.db, `SELECT * FROM academy_orders WHERE kind = 'institution' AND offer_id = ? AND account_id = ?
    AND institution_id IS NULL AND status IN ('open', 'pending') ORDER BY created_at DESC LIMIT 1`, offer.id, p.id);
  if (open) {
    const o = await syncOrder(ctx, open);
    if (o.status !== "open") return { status: 200, body: { order: orderView(o), already: o.status } };
    const fresh = o.checkout_expires_at && o.checkout_expires_at > iso(new Date(ctx.now.getTime() + 5 * 60000));
    if (o.provider === provider && o.amount === amount && o.checkout_url && fresh) {
      return { status: 200, body: { order: orderView(o), url: o.checkout_url, resumed: true } };
    }
    await setStatus(ctx, o, "canceled", ["open"]);
  }
  const order = { id: newId("ord"), reference: `ORD-${groups(randomChars(8))}` };
  try {
    // The unit is the pass: one amount for its places, kept with the catalogue version it was bought on.
    await run(ctx.db, `INSERT INTO academy_orders (id, reference, kind, pathway, programme, slot, quantity, unit_amount, amount,
      currency, pricing_version, mode, status, account_id, provider, consent_at, consent_wording, created_at, updated_at,
      confirmed_amount, offer_id, offer_version)
      VALUES (?, ?, 'institution', 'volume', NULL, NULL, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    order.id, order.reference, offer.access.count, amount, amount, currency, offer.version, commerceMode(ctx.env), p.id,
    provider, iso(ctx.now), await wording(ctx, ORDER_WORDING.household), iso(ctx.now), iso(ctx.now),
    Number.isInteger(body.expected_amount) ? body.expected_amount : null, offer.id, offer.version);
  } catch (e) {
    if (/UNIQUE/i.test(String(e && e.message))) {
      throw new HttpError(409, "checkout-in-progress", "A payment for this pass has just started. Wait a moment, then try again.");
    }
    throw e;
  }
  const back = `${siteOrigin(ctx)}/academy/enrol/complete/?order=${order.reference}`;
  const item = { currency, name: `AUTONUITY Academy: ${offer.name}`,
    description: [(offer.includes || [])[0], offer.term.text].filter(Boolean).join(". "),
    paypal: `AUTONUITY Academy: ${offer.name} (one payment, no automatic renewal)`,
    metadata: { kind: "household", offer: offer.id, offer_version: offer.version } };
  try {
    const made = provider === "stripe" ? await createStripeCheckout(ctx, order, null, null, amount, back, item)
      : await createPayPalOrder(ctx, order, null, amount, back, item);
    await run(ctx.db, "UPDATE academy_orders SET provider_ref = ?, checkout_url = ?, checkout_expires_at = ?, updated_at = ? WHERE id = ?",
      made.ref, made.url, made.expires, iso(ctx.now), order.id);
  } catch (e) {
    await run(ctx.db, "UPDATE academy_orders SET status = 'failed', closed_at = ?, updated_at = ? WHERE id = ?", iso(ctx.now), iso(ctx.now), order.id);
    if (e instanceof ProviderError) {
      console.log(JSON.stringify({ academy_checkout_failed: order.reference, error: e.message.slice(0, 200) }));
      throw new HttpError(502, "provider-error", "The payment page couldn’t be opened. Nothing was charged. Please try again in a moment.");
    }
    throw e;
  }
  const o = await orderById(ctx.db, order.id);
  await note(ctx, "order.checkout", o, { offer: offer.id, version: offer.version, provider, amount, currency, mode: o.mode });
  return { status: 201, body: { order: orderView(o), url: o.checkout_url } };
}

async function ownPass(ctx, h, reference) {
  const p = h.need(ctx, "account");
  const o = await first(ctx.db, `SELECT * FROM academy_orders WHERE reference = ? AND account_id = ? AND kind = 'institution'
    AND offer_id IS NOT NULL AND institution_id IS NULL`, String(reference || "").toUpperCase(), p.id);
  if (!isHousehold(o)) throw new HttpError(404, "not-found", "That pass doesn’t exist, or it belongs to another learner key.");
  return o;
}

function poolOfPass(ctx, order) {
  return first(ctx.db, "SELECT * FROM academy_place_pools WHERE source = 'order' AND source_id = ?", order.id);
}

/** Each seat of a pass, never its code: not issued, invited, used, cancelled or expired. */
async function seatsOf(ctx, order, pool) {
  const codes = pool ? await all(ctx.db, `SELECT seat, batch, created_at, expires_at, used_at, revoked_at
    FROM academy_place_codes WHERE pool_id = ? ORDER BY seat, rowid`, pool.id) : [];
  const now = iso(ctx.now);
  return Array.from({ length: order.quantity }, (_, i) => {
    const mine = codes.filter((c) => c.seat === i + 1);
    const used = mine.find((c) => c.used_at);
    const live = mine.find((c) => !c.used_at && !c.revoked_at && c.expires_at > now);
    const last = mine[mine.length - 1];
    const state = used ? "used" : live ? "invited" : !last ? "not-issued" : last.revoked_at ? "cancelled" : "expired";
    const c = used || live || last;
    return { seat: i + 1, state, batch: c ? c.batch : null, issued_at: c ? c.created_at : null,
      expires_at: c && c.expires_at !== NO_EXPIRY ? c.expires_at : null, used_at: used ? used.used_at : null };
  });
}

async function passView(ctx, h, reference) {
  const o = await syncOrder(ctx, await ownPass(ctx, h, reference));
  return { body: { order: orderView(o), seats: await seatsOf(ctx, o, await poolOfPass(ctx, o)) } };
}

/**
 * The buyer's invitations: issue all of them once; cancel an unused one; or replace an unused one (cancel it and
 * issue a new code for the same seat). A code is shown only in the answer that makes it: only its hash is kept.
 * No expiry unless the offer sets access.invitation_days: the access term is still to be decided, and the playbook
 * lists Ontario's gift card guidance among the rules to check first (p. 66).
 */
async function invitations(ctx, h, reference, body) {
  const o = await ownPass(ctx, h, reference);
  await h.needAdult(ctx);
  if (o.status !== "paid") {
    throw new HttpError(409, "not-paid", ["open", "pending"].includes(o.status)
      ? "Invitations are issued once the payment is confirmed." : `This pass is ${o.status}: it can’t issue invitations.`);
  }
  const pool = await poolOfPass(ctx, o);
  if (!pool || pool.revoked_at) throw new HttpError(409, "pass-closed", "This pass can’t issue invitations any more.");
  const offer = householdOffer(o.offer_id);
  const days = Number.isInteger(offer.access.invitation_days) && offer.access.invitation_days > 0 ? offer.access.invitation_days : null;
  const now = iso(ctx.now);
  const expires = days ? iso(addDays(ctx.now, days)) : NO_EXPIRY;
  // Each new code is written only if this request's own batch token is the order's: a second request at the same
  // moment never adds codes of its own.
  const make = async (seat, token) => {
    const code = `NSP${randomChars(12)}`;
    return { seat, code: `NSP-${groups(code.slice(3))}`, statement: stmt(ctx.db, `INSERT INTO academy_place_codes (code_hash,
      pool_id, programme, created_at, expires_at, batch, seat) SELECT ?, ?, NULL, ?, ?, ?, ?
      WHERE EXISTS (SELECT 1 FROM academy_orders WHERE id = ? AND invite_batch = ?)`,
    await sha256Hex(code), pool.id, now, expires, token.split(":")[0], seat, o.id, token) };
  };
  const action = String(body.action || "");
  if (action === "issue") {
    const token = `1:${randomChars(8)}`;
    const made = [];
    for (let seat = 1; seat <= o.quantity; seat += 1) made.push(await make(seat, token));
    const results = await ctx.db.batch([
      stmt(ctx.db, `UPDATE academy_orders SET invite_batch = ?, invites_issued_at = ?, updated_at = ? WHERE id = ?
        AND invites_issued_at IS NULL AND status = 'paid'`, token, now, now, o.id),
      ...made.map((m) => m.statement),
    ]);
    if (!(results[0].meta && results[0].meta.changes === 1)) {
      throw new HttpError(409, "already-issued", "This pass’s invitations were issued already. To replace one that hasn’t "
        + "been used, cancel it and issue a new one.");
    }
    await note(ctx, "household.issued", o, { seats: o.quantity, batch: 1 });
    return { status: 201, body: { invitations: made.map((m) => ({ seat: m.seat, code: m.code })), shown_once: true,
      seats: await seatsOf(ctx, o, pool) } };
  }
  if (action !== "cancel" && action !== "replace") throw new HttpError(400, "action", "Choose issue, cancel or replace.");
  const seat = Number(body.seat);
  if (!Number.isInteger(seat) || seat < 1 || seat > o.quantity) {
    throw new HttpError(400, "seat", `Choose an invitation from 1 to ${o.quantity}.`);
  }
  if (!o.invites_issued_at) throw new HttpError(409, "not-issued", "Issue the pass’s invitations first.");
  const usedMessage = "This invitation has been used: its learner keeps their place, and it can’t be cancelled or replaced.";
  if (await first(ctx.db, "SELECT 1 AS y FROM academy_place_codes WHERE pool_id = ? AND seat = ? AND used_at IS NOT NULL", pool.id, seat)) {
    throw new HttpError(409, "seat-used", usedMessage);
  }
  const revoke = stmt(ctx.db, `UPDATE academy_place_codes SET revoked_at = ? WHERE pool_id = ? AND seat = ? AND used_at IS NULL
    AND revoked_at IS NULL`, now, pool.id, seat);
  if (action === "cancel") {
    const [r] = await ctx.db.batch([revoke]);
    if (!(r.meta && r.meta.changes)) throw new HttpError(409, "nothing-to-cancel", "This invitation isn’t active: there is nothing to cancel.");
    await note(ctx, "household.cancelled", o, { seat });
    return { body: { cancelled: seat, seats: await seatsOf(ctx, o, pool) } };
  }
  const number = (Number.parseInt(String(o.invite_batch || "1"), 10) || 1) + 1;
  const token = `${number}:${randomChars(8)}`;
  const m = await make(seat, token);
  const results = await ctx.db.batch([
    revoke,
    // A new invitation only while the seat is unused, whatever else happens at the same moment.
    stmt(ctx.db, `UPDATE academy_orders SET invite_batch = ?, updated_at = ? WHERE id = ? AND status = 'paid'
      AND NOT EXISTS (SELECT 1 FROM academy_place_codes WHERE pool_id = ? AND seat = ? AND used_at IS NOT NULL)`,
    token, now, o.id, pool.id, seat),
    m.statement,
  ]);
  if (!(results[1].meta && results[1].meta.changes === 1)) throw new HttpError(409, "seat-used", usedMessage);
  await note(ctx, "household.replaced", o, { seat, batch: number });
  return { status: 201, body: { invitations: [{ seat, code: m.code }], shown_once: true, seats: await seatsOf(ctx, o, pool) } };
}

// ------------------------------------------------------------------------------------------------ what the pages read
export function publicPricing(env) {
  const ready = providersReady(env);
  return {
    version: PRICING.version, commerce: commerceMode(env), payments_open: paymentsAllowed(env) && (ready.stripe || ready.paypal),
    providers: { stripe: paymentsAllowed(env) && ready.stripe, paypal: paymentsAllowed(env) && ready.paypal },
    currency: PRICING.currency, currency_label: PRICING.currency_label, fee_type: PRICING.fee_type,
    individual: PRICING.individual.map((x) => ({ id: x.id, label: x.label, who: x.who, amount: x.amount,
      amount_text: x.amount ? money(x.amount) : "Free to the learner" })),
    institutional: { applies_to: PRICING.institutional.applies_to, types: INSTITUTION_TYPES,
      tiers: PRICING.institutional.tiers.map((t) => (pendingTiers().includes(t.students)
        ? { students: t.students, pending: true, per_student_text: null, total_text: null }
        : { ...t, pending: false, per_student_text: moneyIn(t.per_student, INST_CURRENCY),
          total_text: moneyIn(t.per_student * t.students, INST_CURRENCY) })),
      currency: INST_CURRENCY, currency_label: CURRENCY_LABELS[INST_CURRENCY],
      max_students: PRICING.institutional.max_students,
      confirmation: { status: ((PRICING.institutional.confirmation || {}).status) || "pending", tiers: pendingTiers() } },
    sponsorship: { per_learner: PRICING.sponsorship.per_learner, per_learner_text: moneyIn(PRICING.sponsorship.per_learner, SPONSOR_CURRENCY),
      currency: SPONSOR_CURRENCY, currency_label: CURRENCY_LABELS[SPONSOR_CURRENCY],
      max_learners: PRICING.sponsorship.max_learners },
    reasons: REASONS, sponsor_types: SPONSOR_TYPES, focus: FOCUS, payment_preferences: PAY_PREFS, wording: ORDER_WORDING,
    age_bands: AGE_BANDS, terms: PRICING.terms || {},
  };
}

async function ownOrder(ctx, h, reference) {
  const p = h.need(ctx, "account");
  const o = await first(ctx.db, `SELECT * FROM academy_orders WHERE reference = ? AND account_id = ? AND (kind = 'enrolment'
    OR (kind = 'institution' AND offer_id IS NOT NULL AND institution_id IS NULL))`, String(reference || "").toUpperCase(), p.id);
  if (!o) throw new HttpError(404, "not-found", "That order doesn’t exist, or it belongs to another learner key.");
  return o;
}

// ------------------------------------------------------------------------------------------------ lost access after payment
/**
 * A paid learner who lost the key (review of Dec 14, 2026; docs/25). Never automatic: the person gives the receipt
 * number and the email address the receipt went to; the owner checks the request (tools/academy_admin.mjs recoveries);
 * an approval emails a one-time code, kept here only as a hash, which gives the same record a new key, shown once.
 * Nothing is charged again, no child's email address is asked for, and the answer to the form is the same whether or
 * not anything matched.
 */
export const RECOVERY_DAYS = 7;
const RECOVERY_ANSWER = "If this receipt number and email address belong to a paid place, a person will check the request "
  + "and answer at that email address. Nothing is charged, and nothing else is needed from you now.";

async function requestRecovery(ctx, h, body) {
  needCommerce(ctx);
  if (await h.limited(ctx, "recovery")) throw new HttpError(429, "slow-down", "Too many requests from this connection. Please wait a minute.");
  const ref = String(body.order || "").trim().toUpperCase();
  const email = cleanEmail(body.email);
  const errors = {};
  if (!/^ORD-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(ref)) errors.order = "Enter the receipt number. It looks like ORD-ABCD-EFGH.";
  if (!email) errors.email = "Enter the email address the receipt was sent to.";
  if (Object.keys(errors).length) throw new HttpError(400, "invalid", "Please check the form.", { errors });
  const o = await first(ctx.db, `SELECT * FROM academy_orders WHERE reference = ? AND kind = 'enrolment' AND account_id IS NOT NULL
    AND status IN (${inList(PAID_LIKE)})`, ref);
  if (o && o.payer_email && o.payer_email.toLowerCase() === email.toLowerCase()) {
    const open = await first(ctx.db, "SELECT id FROM academy_access_recovery WHERE order_id = ? AND status IN ('pending', 'approved')", o.id);
    if (!open) {
      await run(ctx.db, `INSERT INTO academy_access_recovery (id, reference, order_id, account_id, status, created_at)
        VALUES (?, ?, ?, ?, 'pending', ?)`, newId("rec"), `REC-${groups(randomChars(8))}`, o.id, o.account_id, iso(ctx.now));
      await note(ctx, "recovery.request", o);
    }
  }
  return { status: 202, body: { received: true, message: RECOVERY_ANSWER } };
}

async function redeemRecovery(ctx, h, body) {
  needCommerce(ctx);
  const code = normalizeCode(body.code);
  const fail = async () => {
    if (await h.limited(ctx, "signin")) throw new HttpError(429, "slow-down", "Too many tries. Please wait a minute and try again.");
    throw new HttpError(400, "bad-code", "That code didn\u2019t work. Check the email, or ask for help again.");
  };
  if (!/^NSR[A-Z2-9]{12}$/.test(code)) return fail();
  const r = await first(ctx.db, `SELECT * FROM academy_access_recovery WHERE code_hash = ? AND status = 'approved' AND expires_at > ?`,
    await sha256Hex(code), iso(ctx.now));
  if (!r || !r.account_id || !(await first(ctx.db, "SELECT 1 AS y FROM academy_accounts WHERE id = ?", r.account_id))) return fail();
  const used = await run(ctx.db, "UPDATE academy_access_recovery SET status = 'used', used_at = ?, code_hash = NULL WHERE id = ? AND status = 'approved'",
    iso(ctx.now), r.id);
  if (!(used.meta && used.meta.changes === 1)) return fail();
  const key = `NSK${randomChars(24)}`;
  await ctx.db.batch([
    stmt(ctx.db, "UPDATE academy_accounts SET key_hash = ?, key_saved_at = NULL WHERE id = ?", await sha256Hex(key), r.account_id),
    // The lost key stops working everywhere.
    stmt(ctx.db, "DELETE FROM academy_sessions WHERE kind = 'account' AND principal_id = ?", r.account_id),
  ]);
  await h.startSession(ctx, "account", r.account_id, { adult: true });
  await note(ctx, "recovery.used", null, { recovery: r.reference });
  return { body: { key: `NSK-${groups(key.slice(3))}` } };
}

export async function ordersOf(ctx, accountId) {
  return (await all(ctx.db, "SELECT * FROM academy_orders WHERE account_id = ? AND kind = 'enrolment' ORDER BY created_at DESC LIMIT 50",
    accountId)).map(orderView);
}

/** The payment routes, registered on the Academy's router (api.js) with its helpers. */
export function paymentRoutes(on, h) {
  on("GET", "/pricing", async (ctx) => ({ body: { pricing: publicPricing(ctx.env) } }));
  on("POST", "/payments/quote", (ctx, _, body) => quote(ctx, h, body));
  on("POST", "/payments/checkout", (ctx, _, body) => checkout(ctx, h, body));
  on("GET", "/payments/orders/:reference", async (ctx, { reference }) => ({ body: { order: orderView(await ownOrder(ctx, h, reference)) } }));
  on("POST", "/payments/orders/:reference/sync", async (ctx, { reference }) => {
    const o = await syncOrder(ctx, await ownOrder(ctx, h, reference));
    return { body: { order: orderView(o) } };
  });
  on("POST", "/payments/stripe/webhook", (ctx) => stripeWebhook(ctx), { raw: true });
  on("POST", "/payments/paypal/webhook", (ctx) => paypalWebhook(ctx), { raw: true });
  on("POST", "/places/redeem", (ctx, _, body) => redeemCode(ctx, h, body));
  on("POST", "/payments/household/checkout", (ctx, _, body) => householdCheckout(ctx, h, body));
  on("GET", "/payments/household/:reference", (ctx, { reference }) => passView(ctx, h, reference));
  on("POST", "/payments/household/:reference/invitations", (ctx, { reference }, body) => invitations(ctx, h, reference, body));
  on("POST", "/recovery", (ctx, _, body) => requestRecovery(ctx, h, body));
  on("POST", "/recovery/redeem", (ctx, _, body) => redeemRecovery(ctx, h, body));
  on("POST", "/applications", (ctx, _, body) => createApplication(ctx, h, body));
  on("GET", "/applications", async (ctx) => ({ body: { applications: await applicationsOf(ctx, h.need(ctx, "account").id) } }));
  on("DELETE", "/applications/:reference", (ctx, { reference }) => withdrawApplication(ctx, h, reference));
  on("POST", "/institutions/enrolment", (ctx, _, body) => institutionRequest(ctx, h, body));
  on("POST", "/sponsorships", (ctx, _, body) => sponsorshipRequest(ctx, h, body));
}

export const TEST_ONLY = { centsOf, receiptContent };
export { emailHeader, markBytes, markParts, deliverMessage, PATHWAY_NAMES };
