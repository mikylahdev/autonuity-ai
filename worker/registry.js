/**
 * AUTONUITY: the early interest registry, kept in the website's own Cloudflare D1 database.
 *
 * The registry was the Global Summit's early interest list. It closed when the summit was retired on Dec 15, 2026
 * (docs/28): no form records into it any more (the build refuses one, and forms.js refuses the destination), and
 * the code that recorded entries was removed. Leaving keeps working, so anyone already on the list can still go.
 *
 * STATUS: tested locally (tools/worker-tests/ and tools/test_registry.py), never deployed. The database does not
 * exist yet: it is created by hand once the founder approves it (docs/09-deployment-runbook.md).
 *
 * What it does
 *  - handleUnsubscribe() answers /api/registry/unsubscribe?r=<reference>&t=<token>. GET shows a page with one
 *    button (link checkers in mail systems open links, so opening one never unsubscribes anyone). POST, from that
 *    button or from an email program's one-click unsubscribe (RFC 8058), withdraws consent for the email address:
 *    the name and other details are cleared from every entry with that address, and the withdrawal is logged.
 *    The token is an HMAC of the reference made with the UNSUBSCRIBE_KEY secret, so a link cannot be guessed or made
 *    for anyone else's entry.
 *  - Nothing personal is ever logged: a log line holds a reference and an error code.
 *
 * Settings: REGISTRY, the D1 binding (wrangler.jsonc), and UNSUBSCRIBE_KEY, a secret set with
 * `wrangler secret put UNSUBSCRIBE_KEY`. If either is missing, leaving says to try later.
 * The SQL is in registry_sql.json and the tables in migrations/; generator/registry.py is the Python twin used by
 * the local prototype (serve.py), the export and request tools and the tests.
 */
import SQL from "./registry_sql.json";
import schema from "./_schema.json";
import { escapeHtml, page, readText, respond } from "./shared.js";

export const UNSUBSCRIBE_PATH = "/api/registry/unsubscribe";
export const REFERENCE = /^EAA-[A-HJ-NP-Z2-9]{6}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
// Unsubscribe pages carry the token in their address, so they never send it on as a Referer.
const PRIVATE_PAGE = { "Referrer-Policy": "no-referrer" };

// ------------------------------------------------------------------ unsubscribing

export async function handleUnsubscribe(request, env) {
  const method = request.method;
  if (method !== "GET" && method !== "HEAD" && method !== "POST") {
    return respond("Method not allowed", 405, { Allow: "GET, POST", "Content-Type": "text/plain; charset=utf-8" });
  }
  const texts = schema.registry.unsubscribe;
  if (!env.REGISTRY || !env.UNSUBSCRIBE_KEY) {
    console.error("registry not configured: unsubscribe");
    return notice(texts.unavailable_title, texts.unavailable_html, 503);
  }
  const url = new URL(request.url);
  const reference = url.searchParams.get("r") || "";
  const token = url.searchParams.get("t") || "";
  if (!(await tokenIsValid(env.UNSUBSCRIBE_KEY, reference, token))) return notice(texts.invalid_title, texts.invalid_html, 400);

  if (method !== "POST") {
    const action = `${UNSUBSCRIBE_PATH}?r=${reference}&t=${token}`;  // both checked above: letters, digits, - and _
    return page(texts.title, `<div class="form-card"><h1>${escapeHtml(texts.title)}</h1><p class="lede">${texts.lede_html}</p>`
      + `<form method="post" action="${escapeHtml(action)}"><button class="btn btn-primary" type="submit">${escapeHtml(texts.button)}</button></form>`
      + `<p class="small muted">${texts.keep_html}</p>${sender()}</div>`, 200, PRIVATE_PAGE);
  }

  // Only the reference and token in the address matter. The body only says whether an email program sent it.
  let body = "";
  try {
    body = await readText(request, 4096);
  } catch {
    body = "";
  }
  const how = body.includes("List-Unsubscribe=One-Click") ? "one-click unsubscribe" : "unsubscribe page";
  try {
    const db = env.REGISTRY;
    const entry = await db.prepare(SQL.find_entry).bind(reference).first();
    if (!entry) return notice(texts.invalid_title, texts.invalid_html, 404);
    if (Number(entry.active) > 0) {
      const at = new Date().toISOString();
      await db.batch([
        db.prepare(SQL.withdraw).bind(entry.email_key, at),
        db.prepare(SQL.log_withdrawn).bind(reference, entry.email_key, at, how),
      ]);
    }
  } catch (error) {
    console.error(`registry unsubscribe failed: ${reference} ${errorCode(error)}`);
    return notice(texts.unavailable_title, texts.unavailable_html, 503);
  }
  // RFC 8058: answer the one-click POST itself, never with a redirect.
  return page(texts.done_title, `<div class="form-card"><h1>${escapeHtml(texts.done_title)}</h1><p>${texts.done_html}</p>`
    + `<p>${texts.rejoin_html}</p>${sender()}</div>`, 200, PRIVATE_PAGE);
}

function notice(title, html, status) {
  return page(title, `<div class="form-card"><h1>${escapeHtml(title)}</h1><p>${html}</p>${sender()}</div>`, status, PRIVATE_PAGE);
}

function sender() {
  return schema.sender ? `<p class="small muted">${escapeHtml(schema.sender)}</p>` : "";
}

/** An error code safe to log: Cloudflare's code, or the D1 or SQLite code in the message, never the message. */
export function errorCode(error) {
  if (error && typeof error.code === "string") return error.code;
  const match = /\b(D1_[A-Z_]+|SQLITE_[A-Z_]+)\b/.exec(String((error && error.message) || ""));
  return match ? match[1] : "error";
}

// ------------------------------------------------------------------ fingerprints and tokens

export async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The one-way fingerprint that matches an address to its withdrawals without keeping the address. */
export function emailFingerprint(email) {
  return sha256(String(email).trim().toLowerCase());
}

function signingKey(secret, use) {
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [use]);
}

function purpose(reference) {
  return new TextEncoder().encode(`registry-unsubscribe:${reference}`);
}

export async function unsubscribeToken(secret, reference) {
  const signature = await crypto.subtle.sign("HMAC", await signingKey(secret, "sign"), purpose(reference));
  return toBase64url(new Uint8Array(signature));
}

export async function unsubscribeLink(secret, reference) {
  return `${UNSUBSCRIBE_PATH}?r=${reference}&t=${await unsubscribeToken(secret, reference)}`;
}

async function tokenIsValid(secret, reference, token) {
  if (!REFERENCE.test(reference) || !TOKEN.test(token)) return false;
  const signature = fromBase64url(token);
  if (!signature || signature.length !== 32) return false;
  // verify() compares in constant time, so the answer's timing says nothing about a token.
  return crypto.subtle.verify("HMAC", await signingKey(secret, "verify"), signature, purpose(reference));
}

function toBase64url(bytes) {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64url(text) {
  try {
    const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4));
    return Uint8Array.from(binary, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}
