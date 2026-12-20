/**
 * AUTONUITY: the form handler, running in a Cloudflare Worker (worker/index.js routes to it).
 *
 * STATUS: tested locally (tools/worker-tests/), never deployed. Before launch it must also pass on a private
 * preview on Cloudflare and be approved by the founder (docs/08-launch-plan.md).
 *
 * Route: POST /api/forms/:form
 *
 * What it does
 *  1. Accepts same-origin posts only: JSON from static/js/site.js, or a plain form post when JavaScript is off
 *     (answered with a redirect to /thanks/).
 *  2. Validates every field against _schema.json, which build.py generates from content/forms.json, so these
 *     rules cannot drift from the forms people see. validate() and spamSignals() mirror generator/forms.py.
 *  3. Flags likely spam (hidden honeypot field, submitted too fast, many links). Spam gets the same reply as
 *     everyone else, so bots learn nothing, and is then dropped. When TURNSTILE_SECRET is set, a valid
 *     Cloudflare Turnstile token is also required (the pages do not show the Turnstile widget yet).
 *  4. Delivers. No form stores anything in the Worker. (The early interest registry, the Global Summit's list,
 *     closed when the summit was retired on Dec 15, 2026, docs/28: a form that named it as its destination would
 *     be refused with 410, and the build refuses such a form. Leaving the registry still works: registry.js.)
 *       - every submission except a plain newsletter sign-up is emailed to the company inbox through the
 *         send_email binding (free when the inbox is a verified destination address);
 *       - every newsletter consent goes to the newsletter provider, which sends its own confirmation email
 *         (double opt-in). Until a provider is connected, consents are emailed to the inbox with the exact
 *         wording shown and the time, so consent can be proven under Canada's anti-spam law (CASL) and the
 *         address added to the provider by hand.
 *  5. Never logs personal information: a log line holds the form name, the reference and an error code.
 *
 * Settings (wrangler.jsonc)
 *   INBOX               send_email binding, locked to the company inbox (destination_address)
 *   FORM_FROM           sender address on the onboarded sending domain
 *   FORM_TO             the verified company inbox
 *   FORM_RATE_LIMITER   rate-limiting binding: 5 posts a minute per form and visitor, per Cloudflare location
 *   TURNSTILE_SECRET    optional secret; when set, a valid Turnstile token is required
 *   NEWSLETTER_PROVIDER optional; leave unset until subscribe() below is written for the chosen provider
 *   NEWSLETTER_API_KEY  secret used by subscribe()
 *   REGISTRY            D1 binding: the closed early interest registry (leaving it still works, with UNSUBSCRIBE_KEY,
 *                       its secret: registry.js), AUTONUITY Academy's records and workshop requests
 *   SITE_PHASE          "private" until the founder authorizes the public launch, then "public". While it is anything but
 *                       "public", every form is closed: nothing is stored, emailed or passed to a provider (see below)
 */
import schema from "./_schema.json";
import { errorCode } from "./registry.js";
import { escapeHtml, json, newReference, oneLine, page, plain, readText, respond, SECURITY_HEADERS, TooLarge } from "./shared.js";

export { json, oneLine, respond, SECURITY_HEADERS };

export const HONEYPOT = "website";
export const MAX_BODY = 64 * 1024;
const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;
const WEB_ADDRESS = /^https?:\/\/[^\s]+\.[^\s]+$/i;
const CHOICE_TYPES = new Set(["checkboxes", "radios"]);
const LIST_FOR_CONSENT = { newsletter: "newsletter", optin: "newsletter", academy: "academy", notify: "notify" };

export async function handleForm(request, env, formId) {
  const form = Object.prototype.hasOwnProperty.call(schema.forms, formId) ? schema.forms[formId] : null;
  if (!form) return json(404, { ok: false, message: "Unknown form." });
  // The early interest registry closed with the Global Summit (docs/28): nothing records into it again.
  if (form.destination === "registry") return retiredReply(request);
  if (!sameOrigin(request)) return json(403, { ok: false, message: "This form only accepts submissions from this site." });
  // The private development phase (founder directive, Dec 8, 2026): no public newsletter sign-ups, community
  // registrations or workshop news until the founder authorizes the launch. Even on an Access-protected preview,
  // a closed form reads nothing and records nothing. tools/deploy.py keeps SITE_PHASE in step with content/site.json.
  if (env.SITE_PHASE !== "public") return closedReply(request);
  if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY) {
    return json(413, { ok: false, message: "The submission is too large." });
  }

  let payload;
  try {
    payload = await readPayload(request);
  } catch (error) {
    if (error instanceof TooLarge) return json(413, { ok: false, message: "The submission is too large." });
    return json(400, { ok: false, message: "The submission could not be read." });
  }
  const { data, isJson } = payload;

  if (env.FORM_RATE_LIMITER) {
    const visitor = request.headers.get("CF-Connecting-IP") || "unknown";
    let allowed = true;
    try {
      ({ success: allowed } = await env.FORM_RATE_LIMITER.limit({ key: `${formId}:${visitor}` }));
    } catch {
      console.error(`form rate limiter unavailable: ${formId}`); // fail open: the spam checks still apply
    }
    if (!allowed) return json(429, { ok: false, message: "Too many attempts. Please wait a few minutes." });
  }
  if (env.TURNSTILE_SECRET && !(await verifyTurnstile(env, data, request))) {
    return json(400, { ok: false, message: "Please complete the spam check and try again." });
  }

  const { clean, errors } = validate(form, data);
  if (Object.keys(errors).length) {
    return isJson ? json(400, { ok: false, errors }) : errorPage(form, errors, request);
  }

  const flagged = spamSignals(data).length > 0;

  const reference = newReference();
  if (!flagged) {
    try {
      await deliver(env, formId, form, clean, reference, request);
    } catch (error) {
      // No personal information in logs: the form, the reference and Cloudflare's error code are enough.
      console.error(`form delivery failed: ${formId} ${reference} ${errorCode(error)}`);
      return json(502, { ok: false, message: "Sorry, we couldn't send that just now. Please try again later." });
    }
  }

  if (!isJson) return respond(null, 303, { Location: "/thanks/" });
  const pending = form.destination === "newsletter" && !env.NEWSLETTER_PROVIDER;
  return json(200, {
    ok: true,
    reference,
    title: pending ? "Thank you: request received" : form.success.title,
    message: pending
      ? "We will send you an email asking you to confirm. Nothing else is sent until you do."
      : form.success.message,
  });
}

export const CLOSED_MESSAGE = "This form is not open yet. Nothing was sent or saved.";

export const RETIRED_MESSAGE = "The early interest list closed when the Global Summit was retired. Nothing was recorded.";

function retiredReply(request) {
  if ((request.headers.get("Content-Type") || "").includes("application/json")) {
    return json(410, { ok: false, retired: true, message: RETIRED_MESSAGE });
  }
  return page("Closed", `<div class="error-summary"><h1>Closed</h1><p>${escapeHtml(RETIRED_MESSAGE)}</p>`
    + `<p><a href="/">Back to the home page</a></p></div>`, 410);
}

function closedReply(request) {
  if ((request.headers.get("Content-Type") || "").includes("application/json")) {
    return json(503, { ok: false, closed: true, message: CLOSED_MESSAGE });
  }
  return page("Not open yet", `<div class="error-summary"><h1>Not open yet</h1><p>${escapeHtml(CLOSED_MESSAGE)}</p>`
    + `<p><a href="/">Back to the home page</a></p></div>`, 503);
}

// ------------------------------------------------------------------ checks

export function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) return false;
  const site = request.headers.get("Sec-Fetch-Site");
  return site === null || site === "same-origin" || site === "none";
}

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
  for (const [key, value] of new URLSearchParams(raw)) {
    data[key] = key in data ? [].concat(data[key], value) : value;
  }
  return { data, isJson: false };
}

function asList(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value.map(String) : [String(value)];
}

// Mirrors generator/forms.py validate(): same rules, same messages.
export function validate(form, data) {
  const clean = {};
  const errors = {};
  for (const field of form.fields) {
    const { name, type } = field;
    const required = Boolean(field.required);
    if (CHOICE_TYPES.has(type)) {
      const allowed = new Set(field.options);
      const values = asList(data[name]).filter(Boolean);
      if (values.some((v) => !allowed.has(v))) { errors[name] = "Choose from the options shown."; continue; }
      if (type === "radios" && values.length > 1) { errors[name] = "Choose one option."; continue; }
      if (required && values.length < Math.max(1, Number(field.min || 0))) {
        errors[name] = type === "radios" ? "A choice is required." : "Choose at least one option.";
        continue;
      }
      clean[name] = type === "checkboxes" ? values : (values[0] || "");
      continue;
    }
    if (type === "consent") {
      const given = ["yes", "on", "true", "1"].includes(String(data[name] ?? "").toLowerCase());
      if (required && !given) { errors[name] = field.message || "Please confirm to continue."; continue; }
      clean[name] = given;
      continue;
    }
    let raw = data[name];
    if (Array.isArray(raw)) raw = raw.length ? raw[0] : "";
    if (raw === undefined || raw === null) raw = ""; // a JSON null counts as empty
    const value = String(raw).replace(/\r\n/g, "\n").trim();
    if (required && !value) { errors[name] = "This field is required."; continue; }
    const limit = Number(field.max || 5000);
    if (value.length > limit) { errors[name] = `Please shorten this to ${limit} characters or fewer.`; continue; }
    if (value && type === "email" && !EMAIL.test(value)) {
      errors[name] = "Enter an email address in the format name@example.com.";
      continue;
    }
    if (value && type === "url" && !WEB_ADDRESS.test(value)) {
      errors[name] = "Enter a full web address, starting with https://";
      continue;
    }
    if (value && type === "select" && !field.options.includes(value)) {
      errors[name] = "Choose from the options shown.";
      continue;
    }
    clean[name] = value;
  }
  return { clean, errors };
}

// Mirrors generator/forms.py spam_signals().
export function spamSignals(data) {
  const signals = [];
  if (data[HONEYPOT] !== undefined && String(data[HONEYPOT]).trim()) signals.push("honeypot filled");
  if (data._elapsed !== undefined && data._elapsed !== null) {
    const elapsed = data._elapsed;
    // Python's float() accepts numbers and numeric text only; an empty string or a list is malformed there too.
    const ms = typeof elapsed === "number" || typeof elapsed === "boolean" || (typeof elapsed === "string" && elapsed.trim() !== "")
      ? Number(elapsed) : NaN;
    if (Number.isNaN(ms)) signals.push("malformed timing field");
    else if (ms < 2500) signals.push("submitted in under 2.5 seconds");
  }
  const text = Object.values(data).filter((v) => typeof v === "string").join(" ");
  if ((text.match(/https?:\/\//g) || []).length > 5) signals.push("more than five links");
  return signals;
}

export async function verifyTurnstile(env, data, request) {
  const token = String(data["cf-turnstile-response"] || "");
  if (!token) return false;
  const body = new FormData();
  body.append("secret", env.TURNSTILE_SECRET);
  body.append("response", token);
  const ip = request.headers.get("CF-Connecting-IP");
  if (ip) body.append("remoteip", ip);
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
    const out = await res.json();
    return out.success === true;
  } catch {
    return false;
  }
}

// ------------------------------------------------------------------ delivery

async function deliver(env, formId, form, clean, reference, request) {
  const received = new Date().toISOString();
  const consents = form.fields.filter((f) => f.type === "consent" && f.casl && clean[f.name] === true);
  let unsent = [];
  if (consents.length && clean.email) {
    if (env.NEWSLETTER_PROVIDER) {
      const lists = [...new Set(consents.map((f) => LIST_FOR_CONSENT[f.text] || "newsletter"))];
      await subscribe(env, { email: clean.email, firstName: clean.first_name || clean.name || "", lists, source: formId });
    } else {
      unsent = consents;
    }
  }
  if (formId === "newsletter" && unsent.length === 0) return;

  const lines = [
    `${form.title}`,
    `Reference: ${reference}`,
    `Received: ${received}`,
    `Page: ${oneLine(request.headers.get("Referer") || "unknown", 500)}`,
    "",
  ];
  for (const field of form.fields) {
    if (field.type === "consent") continue;
    const value = clean[field.name];
    if (value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) continue;
    lines.push(`${field.label || field.name}:`, Array.isArray(value) ? value.join(", ") : String(value), "");
  }
  for (const field of form.fields.filter((f) => f.type === "consent")) {
    const wording = plain(schema.consent_texts[field.text] || "");
    lines.push(`${field.label || field.name}: ${clean[field.name] ? "given" : "not given"}`);
    if (clean[field.name]) lines.push(`  Wording shown: "${wording}"`, `  Given at ${received} on the ${formId} form.`);
  }
  if (unsent.length) {
    lines.push("", "ACTION NEEDED: no newsletter provider is connected yet. Add this address to the provider",
      "so it sends its own confirmation email. Keep this message as the record of consent.");
  }

  const subject = oneLine(`[${formId}] ${reference}${clean.name ? ` from ${clean.name}` : ""}`);
  const message = {
    to: env.FORM_TO,
    from: { email: env.FORM_FROM, name: "AUTONUITY website" },
    subject,
    text: lines.join("\n"),
  };
  // The address passed EMAIL validation above, which rules out spaces, line breaks and angle brackets.
  if (clean.email) message.replyTo = clean.email;
  await env.INBOX.send(message);
}

async function subscribe(env, subscriber) {
  // Write this for the chosen provider (see docs/07-hosting-and-operating-costs.md): call its subscriber API
  // with env.NEWSLETTER_API_KEY, add the lists or tags in subscriber.lists, and ask it to send its confirmation
  // email, so the person is subscribed only after they confirm (double opt-in).
  void subscriber;
  throw new Error(`newsletter provider "${env.NEWSLETTER_PROVIDER}" is not implemented`);
}

// ------------------------------------------------------------------ helpers

function errorPage(form, errors, request) {
  const origin = new URL(request.url).origin;
  const referer = request.headers.get("Referer") || "";
  const back = referer.startsWith(`${origin}/`) ? referer : "/";
  const labels = Object.fromEntries(form.fields.map((f) => [f.name, f.label || f.name]));
  const items = Object.entries(errors).map(([name, msg]) => `<li><b>${escapeHtml(labels[name] || name)}:</b> ${escapeHtml(msg)}</li>`).join("");
  return page("Please check the form", `<div class="error-summary"><h1>Please check the form</h1>
<ul>${items}</ul><p><a href="${escapeHtml(back)}">Go back to the form</a> and try again.</p></div>`, 400);
}
