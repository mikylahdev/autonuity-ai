/**
 * AUTONUITY: hands saved workshop requests to the Headquarters (workshop.enquiry.v1), from the server only.
 *
 * STATUS: built and tested against a stand-in for the Headquarters (tools/academy-tests/enquiries.test.mjs). NOT
 * CONNECTED. The Headquarters is a separate project behind its own security boundary, and no end-to-end test with it
 * has run. Until the founder approves the connection and sets HQ_ENQUIRY_URL and HQ_ENQUIRY_SECRET, every saved
 * request stays "blocked" here and the owner carries them over by hand (tools/enquiries_admin.mjs export).
 *
 * A browser never sees any of this: the address and the secret are server settings, and nothing here reads data
 * from the Headquarters beyond the reference and state it answers with.
 *
 * Each attempt is one POST of the stored payload, byte for byte, with:
 *   Idempotency-Key            the request's own key, the same on every attempt
 *   X-Autonuity-Contract       workshop.enquiry.v1
 *   X-Autonuity-Timestamp      seconds since 1970, UTC
 *   X-Autonuity-Signature      v1=<hex HMAC-SHA256 of "<timestamp>.<body>" with HQ_ENQUIRY_SECRET>
 * an 8-second timeout, no redirects, and a reply read up to 4 KB. A timeout, a network failure, 408, 429 or 5xx is
 * tried again later with the same key and body (2 minutes, doubling, at most 6 hours apart; 8 attempts, then
 * "failed" and kept for the owner). 409 sets the request aside for review; 400 or 422 means "rejected" and is not
 * retried; 401 or 403 stops the connection ("blocked"), as the connection itself is wrong.
 */
export const CONTRACT = "workshop.enquiry.v1";
export const MAX_ATTEMPTS = 8;
const TIMEOUT_MS = 8000;
const REPLY_LIMIT = 4096;
const CLAIM_MINUTES = 5;
const STATES = new Set(["accepted", "duplicate", "review", "rejected"]);
const REFERENCE = /^[A-Za-z0-9_-]{4,64}$/;

/** True only when the founder has set both values. Plain http is accepted only for a stand-in on this computer. */
export function hqConfigured(env) {
  const url = String(env.HQ_ENQUIRY_URL || "");
  const secret = String(env.HQ_ENQUIRY_SECRET || "");
  if (secret.length < 32) return false;
  if (/^https:\/\/[^/\s]+\/\S*$/.test(url)) return true;
  return env.ENQUIRY_LOCAL === "1" && /^http:\/\/127\.0\.0\.1:\d{2,5}\/\S*$/.test(url);
}

/** The delay before attempt n + 1, after n failed attempts: 2, 4, 8 … minutes, at most 6 hours. */
export function backoffMinutes(attempts) {
  return Math.min(360, 2 ** Math.max(0, attempts - 1) * 2);
}

/** Sends the requests that are due. Returns a count per outcome. Safe to run twice at once: each row is claimed first. */
export async function syncPending(env, db, now = new Date(), { limit = 10, fetchImpl = null, timeoutMs = TIMEOUT_MS } = {}) {
  const summary = { synced: 0, retry: 0, review: 0, rejected: 0, failed: 0, blocked: 0 };
  if (!hqConfigured(env)) return summary;
  const stamp = now.toISOString();
  const due = await db.prepare(`SELECT id, idempotency_key, payload, sync_state, sync_attempts, sync_next_at FROM workshop_enquiries
    WHERE state = 'saved' AND sync_state IN ('pending', 'sending') AND (sync_next_at IS NULL OR sync_next_at <= ?)
    ORDER BY created_at LIMIT ?`).bind(stamp, limit).all();
  for (const row of due.results || []) {
    const hold = new Date(now.getTime() + CLAIM_MINUTES * 60000).toISOString();
    const claim = await db.prepare(`UPDATE workshop_enquiries SET sync_state = 'sending', sync_next_at = ?, updated_at = ?
      WHERE id = ? AND sync_state = ? AND COALESCE(sync_next_at, '') = COALESCE(?, '')`)
      .bind(hold, stamp, row.id, row.sync_state, row.sync_next_at).run();
    if (!(claim.meta && claim.meta.changes === 1)) continue;
    const r = await sendOne(env, row, now, { fetchImpl, timeoutMs });
    const attempts = row.sync_attempts + 1;
    if (r.outcome === "synced") {
      await db.prepare(`UPDATE workshop_enquiries SET sync_state = 'synced', sync_attempts = ?, hq_reference = ?, synced_at = ?,
        sync_next_at = NULL, sync_error = NULL, updated_at = ? WHERE id = ?`).bind(attempts, r.reference, stamp, stamp, row.id).run();
    } else if (r.outcome === "retry" && attempts < MAX_ATTEMPTS) {
      const next = new Date(now.getTime() + backoffMinutes(attempts) * 60000).toISOString();
      await db.prepare(`UPDATE workshop_enquiries SET sync_state = 'pending', sync_attempts = ?, sync_next_at = ?, sync_error = ?,
        updated_at = ? WHERE id = ?`).bind(attempts, next, r.error, stamp, row.id).run();
    } else {
      const state = r.outcome === "retry" ? "failed" : r.outcome;
      await db.prepare(`UPDATE workshop_enquiries SET sync_state = ?, sync_attempts = ?, sync_next_at = NULL, sync_error = ?,
        hq_reference = COALESCE(?, hq_reference), updated_at = ? WHERE id = ?`)
        .bind(state, attempts, r.error || null, r.reference || null, stamp, row.id).run();
    }
    const counted = r.outcome === "retry" && attempts >= MAX_ATTEMPTS ? "failed" : r.outcome;
    summary[counted] += 1;
    // No personal information in logs: the outcome and an error code only.
    console.log(JSON.stringify({ enquiry_sync: counted, attempt: attempts, error: r.error || undefined }));
  }
  return summary;
}

/** One attempt. Never throws: every failure becomes an outcome. */
export async function sendOne(env, row, now, { fetchImpl = null, timeoutMs = TIMEOUT_MS } = {}) {
  const body = row.payload;
  const timestamp = String(Math.floor(now.getTime() / 1000));
  const signature = await hmacHex(env.HQ_ENQUIRY_SECRET, `${timestamp}.${body}`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await (fetchImpl || fetch)(env.HQ_ENQUIRY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        Accept: "application/json",
        "Idempotency-Key": row.idempotency_key,
        "X-Autonuity-Contract": CONTRACT,
        "X-Autonuity-Timestamp": timestamp,
        "X-Autonuity-Signature": `v1=${signature}`,
      },
      body,
      redirect: "manual",
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timer);
    return { outcome: "retry", error: error && error.name === "AbortError" ? "timeout" : "network" };
  }
  let reply = null;
  try {
    reply = JSON.parse(await readLimited(res, REPLY_LIMIT, controller));
  } catch (error) {
    if (error && error.name === "AbortError") {
      clearTimeout(timer);
      return { outcome: "retry", error: "timeout" };
    }
    reply = null;
  }
  clearTimeout(timer);
  const ok = reply && typeof reply === "object" && typeof reply.reference === "string" && REFERENCE.test(reply.reference)
    && STATES.has(reply.state);
  const reference = ok ? reply.reference : null;
  if (res.status === 200 || res.status === 201) {
    if (!ok) return { outcome: "retry", error: "bad-reply" };
    if (reply.state === "accepted" || reply.state === "duplicate") return { outcome: "synced", reference };
    if (reply.state === "review") return { outcome: "review", reference, error: "review" };
    return { outcome: "rejected", reference, error: "rejected" };
  }
  if (res.status === 409) return { outcome: "review", reference, error: "http-409" };
  if (res.status === 400 || res.status === 422) return { outcome: "rejected", reference, error: `http-${res.status}` };
  if (res.status === 401 || res.status === 403) return { outcome: "blocked", error: `http-${res.status}` };
  return { outcome: "retry", error: `http-${res.status}` };
}

async function readLimited(res, limit, controller) {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      controller.abort();
      throw new Error("reply too large");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

export async function hmacHex(secret, text) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}
