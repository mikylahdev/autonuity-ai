/**
 * AUTONUITY Academy: small helpers shared by the API (api.js), the owner's tools (owner.js) and certificate
 * delivery (delivery.js). Web standard APIs only, so the same code runs on Cloudflare Workers and under Node.
 */

// Letters and digits people can read out: no 0, O, 1 or I. 256 is a multiple of 32, so every letter is equally likely.
export const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export function randomChars(n) {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(bytes, (b) => ALPHABET[b % 32]).join("");
}

/** "ABCDEFGHJKLM" -> "ABCD-EFGH-JKLM" */
export function groups(text, size = 4) {
  return text.match(new RegExp(`.{1,${size}}`, "g")).join("-");
}

export function newId(prefix) {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return `${prefix}_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hmacHex(secret, text) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" },
    false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(String(text)));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** A typed code, normalized: capitals, without spaces or dashes. */
export function normalizeCode(text) {
  return String(text || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 64);
}

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g;

/** A person's name as they typed it: Unicode NFC, no control or invisible characters, single spaces. Any script. */
export function cleanName(text) {
  return String(text || "").normalize("NFC").replace(CONTROL, "").replace(/\s+/g, " ").trim();
}

/** The form a name is compared in: the same name typed twice gives the same key, whatever the capitals or spaces. */
export function nameKeySource(text) {
  return cleanName(text).toLocaleLowerCase("und");
}

export function cleanText(text, max) {
  return String(text || "").normalize("NFC").replace(CONTROL, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

const EMAIL = /^[^\s@<>()[\]\\,;:"]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

export function cleanEmail(text) {
  const e = String(text || "").trim();
  return e.length <= 254 && EMAIL.test(e) ? e : null;
}

/**
 * The time zone a browser reported, if it is a real IANA zone, otherwise UTC. It only decides which calendar date a
 * certificate shows (the learner's own "today"); it is never stored.
 */
export function cleanZone(tz) {
  const z = typeof tz === "string" ? tz.trim() : "";
  if (!z || z.length > 64 || !/^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(z)) return "UTC";
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: z });
    return z;
  } catch {
    return "UTC";
  }
}

/** The calendar date (YYYY-MM-DD) of a moment, in a time zone. */
export function zonedDate(moment, tz = "UTC") {
  const parts = {};
  for (const p of new Intl.DateTimeFormat("en-CA", { timeZone: cleanZone(tz), year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date(moment))) parts[p.type] = p.value;
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function iso(date) {
  return date.toISOString();
}

export function addDays(date, days) {
  return new Date(date.getTime() + days * 86400000);
}

export function addHours(date, hours) {
  return new Date(date.getTime() + hours * 3600000);
}

/** A stable shuffle (FNV-1a of a seed and each id), so a sequence never shows in its correct order. */
export function stableShuffle(list, seed) {
  const h = (s) => {
    let x = 0x811c9dc5;
    for (let i = 0; i < s.length; i += 1) x = Math.imul(x ^ s.charCodeAt(i), 0x01000193) >>> 0;
    return x;
  };
  const out = [...list].sort((a, b) => h(seed + a.id) - h(seed + b.id));
  if (out.length > 1 && out.every((x, i) => x.id === list[i].id)) out.push(out.shift());
  return out;
}

export async function first(db, sql, ...args) {
  return (await db.prepare(sql).bind(...args).first()) || null;
}

export async function all(db, sql, ...args) {
  const r = await db.prepare(sql).bind(...args).all();
  return (r && r.results) || [];
}

export async function run(db, sql, ...args) {
  return db.prepare(sql).bind(...args).run();
}

export function stmt(db, sql, ...args) {
  return db.prepare(sql).bind(...args);
}

export function longDate(isoDate) {
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
    "November", "December"];
  const [y, m, d] = String(isoDate).slice(0, 10).split("-").map(Number);
  return `${months[m - 1]} ${d}, ${y}`;
}

/**
 * Statements that delete enrollments' learning records: progress, attempts, attestations and the enrollments.
 * Credentials are never deleted (they stay verifiable by their ID), but their stored names are erased, and so are the
 * names and email addresses on certificate requests.
 */
export function eraseEnrollmentStatements(db, ids, when) {
  const out = [];
  for (const id of ids) {
    out.push(
      stmt(db, "DELETE FROM academy_progress WHERE enrollment_id = ?", id),
      stmt(db, "DELETE FROM academy_attempts WHERE enrollment_id = ?", id),
      stmt(db, "DELETE FROM academy_attestations WHERE enrollment_id = ?", id),
      stmt(db, `UPDATE academy_credentials SET holder_name = NULL, name_key = NULL, show_name = 0
        WHERE enrollment_id = ? AND (holder_name IS NOT NULL OR name_key IS NOT NULL)`, id),
      stmt(db, `UPDATE academy_certificate_requests SET learner_name = NULL, email = NULL, email_key = NULL,
        deleted_at = COALESCE(deleted_at, ?) WHERE enrollment_id = ?`, when, id),
      // The place record holds no personal information. It stays, so a paid or sponsored place still counts as used.
      stmt(db, `UPDATE academy_enrollment_access SET ended_at = COALESCE(ended_at, ?), ended_reason = COALESCE(ended_reason, 'erased')
        WHERE enrollment_id = ?`, when, id),
      stmt(db, "DELETE FROM academy_enrollments WHERE id = ?", id),
    );
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ who is learning
/** Who is learning: an age band only, never a date of birth or an identity document (review of Dec 14, 2026; docs/25). */
export const AGE_BANDS = { "under-13": "Under 13", "13-17": "13 to 17", "18-plus": "18 or older" };

export function ageBand(value) {
  return Object.prototype.hasOwnProperty.call(AGE_BANDS, value) ? value : null;
}

/** A group's learners: one band, or "mixed" (some under 18), which applies the under-18 rules to every seat. */
export const GROUP_AGE_BANDS = { ...AGE_BANDS, mixed: "Mixed ages, some under 18" };

export function groupAgeBand(value) {
  return Object.prototype.hasOwnProperty.call(GROUP_AGE_BANDS, value) ? value : null;
}

/** Is the learner under 18? A place recorded before age bands existed (NULL) follows its programme, as it did then. */
export function isMinor(band, prog) {
  return band ? band !== "18-plus" : Boolean(prog && prog.minor);
}
