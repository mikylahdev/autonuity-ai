/**
 * AUTONUITY: helpers shared by the form handler (forms.js) and the Early Interest Registry (registry.js).
 * Every response the Worker builds goes through respond(), so each one carries the site's security headers.
 */

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g;

// The _headers file applies to static files only, never to responses made by a Worker, so every response
// built here carries the site's security headers itself.
export const SECURITY_HEADERS = {
  "Content-Security-Policy": "default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Robots-Tag": "noindex",
  "Cache-Control": "no-store",
};

export function respond(body, status, headers = {}) {
  return new Response(body, { status, headers: { ...SECURITY_HEADERS, ...headers } });
}

export function json(status, body) {
  return respond(JSON.stringify(body), status, { "Content-Type": "application/json; charset=utf-8" });
}

export function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export function oneLine(text, max = 200) {
  return String(text).replace(CONTROL_CHARACTERS, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** Markdown from content/forms.json as plain text: bold dropped, links written as "text (address)". */
export function plain(markdown) {
  return markdown.replace(/\*\*/g, "").replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)");
}

/**
 * A small page in the site's style, for the few answers the Worker gives as HTML (no-JavaScript form posts and
 * the registry's unsubscribe pages). `inner` must already be safe HTML. Never indexed by search engines.
 */
export function page(title, inner, status = 200, headers = {}) {
  const html = `<!DOCTYPE html><html lang="en-CA"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${escapeHtml(title)} · AUTONUITY</title><link rel="stylesheet" href="/static/css/site.css"></head>
<body><main id="main" class="section"><div class="wrap wrap--narrow">${inner}</div></main></body></html>`;
  return respond(html, status, { "Content-Type": "text/html; charset=utf-8", ...headers });
}

export class TooLarge extends Error {}

/** A request body as text, read in pieces and abandoned as soon as it passes `limit` bytes. */
export async function readText(request, limit) {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new TooLarge();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** A reference people can read out: EAA- and six letters or digits, without 0, O, 1 or I. */
export function newReference() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return `EAA-${Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("")}`;
}
