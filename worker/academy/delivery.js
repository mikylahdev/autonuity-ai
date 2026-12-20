/**
 * AUTONUITY Academy: certificate delivery (founder directive of Dec 8, 2026, from before the Academy's rename on Dec 12:
 * "Automatically generate and email a professionally branded North Star Academy PDF certificate").
 *
 * The server draws the certificate PDF itself (static/js/academy-cert.js, the same layout the browser uses) and
 * writes the email that carries it. During the private phase NOTHING IS SENT:
 *   - the local prototype writes each message to data/outbox/ (tools/academy_server.mjs), so it can be reviewed;
 *   - production has no mailer. Messages are held until the founder chooses an email provider, its DNS records are
 *     set and the launch is authorized ("do not activate public data collection or email distribution until
 *     authorized for launch"). docs/19-autonuity-academy.md lists that decision.
 * Learners never need email: every certificate can also be downloaded, printed and verified on the site.
 */
import { fileName, layout, longDate, toPDF, winAnsi } from "../../static/js/academy-cert.js";
import { hmacHex } from "./util.js";

export const LOGO_PATH = "/static/img/brand/north-star-640.jpg";
/** The North Star symbol for the emails' header, sent inside the message so that nothing loads from the web when it is read
 * (founder brief of Dec 12, 2026: compact placements use the official symbol). */
export const MARK_PATH = "/static/img/brand/north-star-96.png";
export const MARK_CID = "north-star@academy.autonuity.ai";
export const PRIVACY_PATH = "/academy/privacy/";
export const PRIVACY_EMAIL = "privacy@autonuity.ai";
/** The official slogan (founder update, Dec 8, 2026). Certificates carry it from content/academy/academy.json. */
export const SLOGAN = "Understand. Question. Use thoughtfully.";

/** An official logo file's bytes: from the site's own static files (production) or from disk (local prototype). */
async function assetBytes(ctx, path) {
  if (typeof ctx.env.ACADEMY_ASSET === "function") return ctx.env.ACADEMY_ASSET(path);
  if (ctx.env.ASSETS) {
    const res = await ctx.env.ASSETS.fetch(new Request(new URL(path, ctx.url.origin)));
    if (res.ok) return new Uint8Array(await res.arrayBuffer());
  }
  return null;
}

async function logoBytes(ctx) {
  const bytes = await assetBytes(ctx, LOGO_PATH);
  if (!bytes) throw new Error("the certificate logo is not available");
  return bytes;
}

/** The symbol for an email's header, or null: without it the header shows the name alone, and the email still goes. */
export async function markBytes(ctx) {
  try { return await assetBytes(ctx, MARK_PATH); } catch (e) { return null; }
}

/** The images an email carries inside it: the symbol, when there is one. */
export function markParts(mark) {
  return mark ? [{ cid: MARK_CID, type: "image/png", name: "north-star.png", bytes: mark }] : [];
}

/** The emails' header band: the North Star symbol (when available), a small kicker and the Academy's name. */
export function emailHeader(kicker, mark) {
  const words = `<p style="margin:0;font:600 12px/1.4 Arial,sans-serif;letter-spacing:3px;color:#D4B465">${kicker}</p>
<p style="margin:6px 0 0;font:700 22px/1.3 Georgia,'Times New Roman',serif;color:#E0F8FF">AUTONUITY&trade; Academy</p>`;
  return `<tr><td style="background:#091E30;padding:22px 28px;border-bottom:3px solid #B08A3C">${mark
    ? `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="padding:0 16px 0 0;vertical-align:middle"><img src="cid:${MARK_CID}" width="48" height="48" alt="" style="display:block;border:0"></td><td style="vertical-align:middle">${words}</td></tr></table>`
    : words}</td></tr>`;
}

/**
 * The certificate PDF, or null when the name has letters the PDF standard fonts cannot draw (then the learner
 * downloads it from the Academy, where the browser draws any script).
 */
export async function certificatePdf(ctx, cert) {
  if (!cert.name || !winAnsi(cert.name)) return null;
  const doc = layout(cert, { name: { text: cert.name } });
  return toPDF(doc, { logo: { bytes: await logoBytes(ctx) } }, { date: ctx.now });
}

/** A private link that lets the person who received the email stop updates or erase their name and address. */
export async function manageToken(env, requestId) {
  if (!env.ACADEMY_KEY) return null;
  return (await hmacHex(env.ACADEMY_KEY, `academy-request:${requestId}`)).slice(0, 32);
}

function siteOrigin(ctx) {
  return ctx.env.ACADEMY_ORIGIN || ctx.url.origin;
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function base64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function wrap76(b64) {
  return b64.replace(/.{1,76}/g, "$&\r\n");
}

function headerText(s) {
  return /^[\x20-\x7E]*$/.test(s) ? s : `=?UTF-8?B?${base64(new TextEncoder().encode(s))}?=`;
}

// When the emailed PDF can't draw the name's letters, the learner downloads it instead: the browser draws any script.
const NOT_ATTACHED = "We could not attach the certificate to this email because the name uses letters our emailed certificate cannot draw yet. Download it from AUTONUITY Academy with the same learner key or code: there it is drawn in your browser, in any script.";

/** The email's words, as plain text and as HTML. */
export function emailContent(ctx, cert, request, links) {
  const guardian = request.age_group === "minor";
  const date = longDate(cert.issued_on);
  const preview = cert.environment !== "production";
  const name = cert.name || "";
  // Say "attached" only when the PDF really is attached.
  const where = links.attached ? "attached as a PDF to save and print" : "ready to download and print from AUTONUITY Academy";
  const intro = guardian
    ? `${name} has completed ${cert.programme_title} (${cert.audience}) at AUTONUITY Academy. As the parent or legal guardian who asked for this certificate, you will find it ${where}.`
    : `You have completed ${cert.programme_title} at AUTONUITY Academy. Your ${cert.title} is ${where}.`;
  const lines = [];
  if (preview) lines.push("PRIVATE PREVIEW: written to the prototype\u2019s local outbox. It was not sent.", "");
  lines.push(guardian ? `Congratulations to ${name}.` : `Congratulations, ${name}.`, "");
  lines.push(intro);
  if (!links.attached) lines.push("", NOT_ATTACHED);
  lines.push("", `Programme: ${cert.programme_title} (${cert.audience})`, `Completed on: ${longDate(cert.completed_on)}`,
    `Credential ID: ${cert.id}`, `Verify: ${cert.verify_url}`, "",
    "Anyone you share the certificate with can check it with its QR code or at the address above.", "",
    "Why you received this email");
  lines.push(guardian
    ? `You asked for this certificate on ${name}'s behalf on ${date}. We never ask for a child\u2019s email address.`
    : `You asked for this certificate on ${date}.`);
  lines.push(request.marketing
    ? "You also chose to receive educational resources, research updates and announcements from AUTONUITY. You can stop them at any time with the private link below."
    : "You did not sign up for updates, so we will not send you anything else unless you ask.");
  lines.push("", "Your information",
    request.marketing
      ? "We use the name and this email address to issue, send and verify this certificate, and the email address for the updates you chose. We never sell personal information, and we never use it to train AI models."
      : "We use the name and this email address only to issue, send and verify this certificate. We never sell personal information, and we never use it to train AI models.");
  if (links.manage) lines.push(`To stop updates, or to delete the name and this email address from our records, use this private link: ${links.manage}`);
  lines.push(`You can also write to ${PRIVACY_EMAIL}. How AUTONUITY Academy handles information: ${links.privacy}`, "",
    "AUTONUITY\u2122 Academy", cert.tagline || SLOGAN);
  const text = lines.join("\r\n");

  const p = (t) => `<p style="margin:0 0 14px;font:15px/1.55 Georgia,'Times New Roman',serif;color:#0B2038">${t}</p>`;
  const html = `<!DOCTYPE html><html lang="en-CA"><head><meta charset="utf-8"><title>Your AUTONUITY Academy certificate</title></head>
<body style="margin:0;background:#F4F1E8;padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #D4B465">
${emailHeader("CERTIFICATE", links.mark)}
<tr><td style="padding:26px 28px 8px">
${preview ? `<p style="margin:0 0 16px;padding:10px 12px;background:#FFF4D6;border:1px solid #D4B465;font:13px/1.45 Arial,sans-serif;color:#5A4410"><strong>Private preview.</strong> Written to the prototype\u2019s local outbox. It was not sent.</p>` : ""}
${p(`<strong>${esc(guardian ? `Congratulations to ${name}.` : `Congratulations, ${name}.`)}</strong>`)}
${p(esc(intro))}
${links.attached ? "" : p(esc(NOT_ATTACHED))}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 18px;font:14px/1.6 Arial,sans-serif;color:#0B2038">
<tr><td style="padding-right:14px;color:#55627A">Programme</td><td>${esc(cert.programme_title)} (${esc(cert.audience)})</td></tr>
<tr><td style="padding-right:14px;color:#55627A">Completed on</td><td>${esc(longDate(cert.completed_on))}</td></tr>
<tr><td style="padding-right:14px;color:#55627A">Credential ID</td><td>${esc(cert.id)}</td></tr>
</table>
<p style="margin:0 0 22px"><a href="${esc(cert.verify_url)}" style="display:inline-block;background:#091E30;color:#FFFFFF;text-decoration:none;font:600 14px/1 Arial,sans-serif;padding:12px 18px;border:1px solid #B08A3C">Verify this credential</a></p>
<p style="margin:0 0 6px;font:700 13px/1.4 Arial,sans-serif;color:#0B2038">Why you received this email</p>
<p style="margin:0 0 16px;font:13px/1.55 Arial,sans-serif;color:#33415C">${esc(guardian ? `You asked for this certificate on ${name}'s behalf on ${date}. We never ask for a child\u2019s email address.` : `You asked for this certificate on ${date}.`)}
${esc(request.marketing ? "You also chose to receive educational resources, research updates and announcements from AUTONUITY. You can stop them at any time with the private link below." : "You did not sign up for updates, so we will not send you anything else unless you ask.")}</p>
<p style="margin:0 0 6px;font:700 13px/1.4 Arial,sans-serif;color:#0B2038">Your information</p>
<p style="margin:0 0 22px;font:13px/1.55 Arial,sans-serif;color:#33415C">${request.marketing ? "We use the name and this email address to issue, send and verify this certificate, and the email address for the updates you chose." : "We use the name and this email address only to issue, send and verify this certificate."} We never sell personal information, and we never use it to train AI models.
${links.manage ? `<a href="${esc(links.manage)}" style="color:#0B4F8A">Stop updates or delete this information</a>.` : ""}
You can also write to <a href="mailto:${PRIVACY_EMAIL}" style="color:#0B4F8A">${PRIVACY_EMAIL}</a>. <a href="${esc(links.privacy)}" style="color:#0B4F8A">How AUTONUITY Academy handles information</a>.</p>
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #E3DCC6;font:12px/1.5 Arial,sans-serif;color:#55627A">AUTONUITY&trade; Academy &middot; ${esc(cert.tagline || SLOGAN)}</td></tr>
</table></body></html>`;
  return { subject: "Your AUTONUITY Academy certificate", text, html, inline: markParts(links.mark) };
}

/** A complete email message (RFC 5322 with MIME parts), as bytes. */
export function mimeMessage(ctx, cert, request, content, pdf) {
  const rnd = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(16).padStart(2, "0")).join("");
  const mixed = `=_nsa_${rnd()}`;
  const alt = `=_alt_${rnd()}`;
  const related = `=_rel_${rnd()}`;
  const inline = (content.inline || []).filter((p) => p && p.bytes);
  const from = ctx.env.ACADEMY_FROM || "AUTONUITY Academy <hello@autonuity.ai>";
  const enc = new TextEncoder();
  const head = [
    `From: ${from}`,
    `To: <${request.email}>`,
    `Subject: ${headerText(content.subject)}`,
    `Date: ${ctx.now.toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${request.id}@academy.autonuity.ai>`,
    "MIME-Version: 1.0",
    "Auto-Submitted: auto-generated",
    `Content-Type: multipart/mixed; boundary="${mixed}"`,
  ];
  const body = [
    `Content-Type: multipart/alternative; boundary="${alt}"`, "",
    `--${alt}`, "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64", "",
    wrap76(base64(enc.encode(content.text))),
    `--${alt}`, "Content-Type: text/html; charset=utf-8", "Content-Transfer-Encoding: base64", "",
    wrap76(base64(enc.encode(content.html))),
    `--${alt}--`,
  ];
  // Images the HTML shows (the symbol in the header) travel inside the message, beside the words: multipart/related.
  const parts = inline.length
    ? [`--${mixed}`, `Content-Type: multipart/related; boundary="${related}"; type="multipart/alternative"`, "",
      `--${related}`, ...body,
      ...inline.flatMap((p) => [`--${related}`, `Content-Type: ${p.type}; name="${p.name}"`, `Content-ID: <${p.cid}>`,
        `Content-Disposition: inline; filename="${p.name}"`, "Content-Transfer-Encoding: base64", "", wrap76(base64(p.bytes))]),
      `--${related}--`]
    : [`--${mixed}`, ...body];
  if (pdf) {
    const name = fileName(cert);
    parts.push(`--${mixed}`, `Content-Type: application/pdf; name="${name}"`, `Content-Disposition: attachment; filename="${name}"`,
      "Content-Transfer-Encoding: base64", "", wrap76(base64(pdf)));
  }
  parts.push(`--${mixed}--`, "");
  return enc.encode(`${head.join("\r\n")}\r\n\r\n${parts.join("\r\n")}`);
}

/**
 * Sends (or, while private, stores) a plain message with no attachment, such as a payment receipt. Returns the delivery
 * status: outbox (the local prototype), sent, failed or held (production while email is off, as for certificates).
 */
export async function deliverMessage(ctx, id, to, content) {
  const outbox = ctx.env.ACADEMY_LOCAL === "1" && typeof ctx.env.ACADEMY_OUTBOX === "function";
  const mailer = ctx.env.ACADEMY_EMAIL === "on" && ctx.env.ACADEMY_MAILER && typeof ctx.env.ACADEMY_MAILER.send === "function";
  if (!outbox && !mailer) return "held";
  const message = mimeMessage(ctx, null, { id, email: to }, content, null);
  if (outbox) {
    await ctx.env.ACADEMY_OUTBOX(id, message, null);
    return "outbox";
  }
  try {
    await ctx.env.ACADEMY_MAILER.send({ to, raw: message });
    return "sent";
  } catch (e) {
    console.log(JSON.stringify({ academy_email_failed: id, error: String((e && e.message) || e).slice(0, 200) }));
    return "failed";
  }
}

/**
 * Sends (or, while private, stores) the certificate email. Returns { status, note } where status is one of the
 * academy_certificate_requests.delivery values: outbox, sent, failed or held.
 */
export async function deliverCertificate(ctx, cert, request) {
  const outbox = ctx.env.ACADEMY_LOCAL === "1" && typeof ctx.env.ACADEMY_OUTBOX === "function";
  const mailer = ctx.env.ACADEMY_EMAIL === "on" && ctx.env.ACADEMY_MAILER && typeof ctx.env.ACADEMY_MAILER.send === "function";
  // With nowhere to send it, the PDF is not built: the learner downloads it from the page, and the request stays
  // within the CPU time a free Worker allows (docs/07).
  if (!outbox && !mailer) return { status: "held", attached: false, note: "Nothing was emailed. Download the certificate here." };
  const pdf = await certificatePdf(ctx, cert);
  const token = await manageToken(ctx.env, request.id);
  const origin = siteOrigin(ctx);
  const links = { attached: Boolean(pdf), privacy: `${origin}${PRIVACY_PATH}`,
    manage: token ? `${origin}${PRIVACY_PATH}#manage=${request.id}.${token}` : null, mark: await markBytes(ctx) };
  const content = emailContent(ctx, cert, request, links);
  const message = mimeMessage(ctx, cert, request, content, pdf);
  if (outbox) {
    await ctx.env.ACADEMY_OUTBOX(request.id, message, pdf);
    return { status: "outbox", attached: Boolean(pdf), note: pdf
      ? "A copy of the email, with the PDF attached, is in the prototype\u2019s outbox folder (data/outbox/)."
      : "A copy of the email is in the prototype\u2019s outbox folder (data/outbox/). Download the PDF here." };
  }
  // Production sends only when the founder has switched email on and a mailer is bound (docs/19).
  try {
    await ctx.env.ACADEMY_MAILER.send({ to: request.email, raw: message });
    return { status: "sent", attached: Boolean(pdf), note: pdf
      ? "It\u2019s on its way to the email address in the form, with the PDF attached. You can also download it here."
      : "It\u2019s on its way to the email address in the form. Download the PDF here: the email explains why it isn\u2019t attached." };
  } catch (e) {
    console.log(JSON.stringify({ academy_email_failed: request.id, error: String((e && e.message) || e).slice(0, 200) }));
    return { status: "failed", attached: Boolean(pdf), note: "Download the certificate here instead. It\u2019s the same PDF." };
  }
}
