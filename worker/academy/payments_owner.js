/**
 * AUTONUITY Academy: what only the platform owner does with fees and places, through tools/academy_admin.mjs (never
 * over the web). Quote and invoice institutions (Stripe Invoicing), record bank and Wise transfers once they have
 * arrived, decide subsidized and sponsored applications, grant and allocate places, make sponsored place codes, refund
 * (a person approves every refund: the founder's payment plan), reconcile fees and report for the HQ.
 * docs/20-autonuity-academy-payments.md.
 */
import BANK from "./bank.json";
import { CATALOGUE, HOUSEHOLD_IDS, INSTITUTION_TYPES, PRICING, ProviderError, RECOVERY_DAYS, addRefundOnce, applyRefundTotal, commerceMode, decimal, deliverMessage, emailHeader,
  fulfil, grantSponsoredPlace, institutionPlaces, isHousehold, markBytes, markParts, money, moneyIn, orderById, paypalApi, pendingTiers, poolRoom, schoolRate, stripeApi } from "./payments.js";
import { addDays, all, first, groups, iso, newId, randomChars, run, sha256Hex } from "./util.js";

const PROGRAMMES = BANK.programmes;

function ownerCtx(env, now) {
  return { env, db: env.ACADEMY_DB, now, principal: null, actor: "owner", request: null,
    url: new URL(env.ACADEMY_ORIGIN || "https://autonuity.ai") };
}

async function log(ctx, action, target, detail, institutionId = null) {
  await run(ctx.db, `INSERT INTO academy_audit (at, actor_type, actor_id, institution_id, action, target, detail)
    VALUES (?, 'owner', NULL, ?, ?, ?, ?)`, iso(ctx.now), institutionId, action, target, detail ? JSON.stringify(detail) : null);
}

async function orderByRef(ctx, reference) {
  const o = await first(ctx.db, "SELECT * FROM academy_orders WHERE reference = ?", String(reference || "").toUpperCase());
  if (!o) throw new Error(`No order has the reference ${reference}.`);
  return o;
}

/** A household pass is paid by checkout (payments.js, docs/28, 28.7): it is never checked, quoted, linked, invoiced or
 * paid by transfer, though it is stored as an order for places. Refunds work as for any order. */
function notHousehold(o) {
  if (isHousehold(o)) {
    throw new Error("This order is a household pass, paid by checkout: there is nothing to check, quote, link, invoice or record.");
  }
}

async function institutionByRef(ctx, reference) {
  const i = await first(ctx.db, "SELECT * FROM academy_institutions WHERE reference = ?", String(reference || "").toUpperCase());
  if (!i) throw new Error(`No institution has the reference ${reference}.`);
  return i;
}

async function poolByRef(ctx, reference) {
  const p = await first(ctx.db, "SELECT * FROM academy_place_pools WHERE reference = ?", String(reference || "").toUpperCase());
  if (!p) throw new Error(`No pool of places has the reference ${reference}.`);
  return p;
}

/** "12.50" or "12" -> 1250. Anything else is an error: amounts are typed by a person and must be exact. */
export function centsFromText(text) {
  const v = String(text || "").trim();
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(v)) throw new Error(`"${text}" is not an amount: write it like 1000 or 7.50.`);
  const [whole, frac = ""] = v.split(".");
  return Number(whole) * 100 + Number(`${frac}00`.slice(0, 2));
}

// ------------------------------------------------------------------------------------------------ orders
export async function ordersList(env, { kind = null, status = null, attention = false } = {}) {
  const where = [];
  const args = [];
  if (kind) { where.push("o.kind = ?"); args.push(kind); }
  if (status) { where.push("o.status = ?"); args.push(status); }
  if (attention) where.push("o.attention IS NOT NULL");
  return all(env.ACADEMY_DB, `SELECT o.reference, o.kind, o.pathway, o.programme, o.quantity, o.amount, o.currency, o.mode, o.status,
    o.provider, o.attention, o.organisation, o.created_at, o.paid_at, o.refunded_amount, i.reference AS institution
    FROM academy_orders o LEFT JOIN academy_institutions i ON i.id = o.institution_id
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY o.created_at DESC LIMIT 500`, ...args);
}

export async function orderDetail(env, reference) {
  const ctx = ownerCtx(env, new Date());
  const o = await orderByRef(ctx, reference);
  const events = await all(ctx.db, "SELECT id, provider, type, received_at, outcome FROM academy_payment_events WHERE order_id = ? ORDER BY received_at", o.id);
  const pools = await all(ctx.db, "SELECT reference, places, institution_id, revoked_at FROM academy_place_pools WHERE source_id IN (?, ?)",
    o.id, o.sponsorship_id || "");
  const { checkout_url: _url, ...rest } = o;
  return { ...rest, amount_text: moneyIn(o.amount, o.currency), events, pools };
}

/**
 * Whether an institution is what its request says (Round 2 revised review, Dec 15, 2026): a person checks it before any
 * price. A verified school at a published size can then be quoted the school rate; anything else gets a quotation.
 * Changing the check withdraws any quotation already made: the customer is quoted again, in writing, before an invoice.
 */
export async function checkEligibility(env, now, reference, { type = null, eligible = true } = {}) {
  const ctx = ownerCtx(env, now);
  const o = await orderByRef(ctx, reference);
  notHousehold(o);
  if (o.kind !== "institution") throw new Error("Only an institution's request has an eligibility check.");
  if (!["requested", "quoted"].includes(o.status)) throw new Error(`This order is ${o.status}; its eligibility can no longer change.`);
  const kind = type || o.institution_type;
  if (!Object.prototype.hasOwnProperty.call(INSTITUTION_TYPES, kind || "")) {
    throw new Error(`Say what kind of institution it is, with --type: ${Object.keys(INSTITUTION_TYPES).join(", ")}.`);
  }
  const rate = eligible ? schoolRate(kind, o.quantity) : null;
  await run(ctx.db, `UPDATE academy_orders SET institution_type = ?, eligibility = ?, eligibility_at = ?, pathway = ?, unit_amount = 0,
    amount = 0, status = 'requested', summary_amount = NULL, summary_version = NULL, summary_at = NULL, updated_at = ? WHERE id = ?`,
  kind, eligible ? "verified" : "not-eligible", iso(now), rate ? "volume" : "quote", iso(now), o.id);
  await log(ctx, "order.eligibility", o.id, { reference: o.reference, institution_type: kind, eligible, previous_type: o.institution_type,
    previous: o.eligibility, quotation_withdrawn: o.status === "quoted" }, o.institution_id);
  const pending = kind === PRICING.institutional.applies_to && pendingTiers().includes(o.quantity);
  return { reference: o.reference, institution_type: kind, eligibility: eligible ? "verified" : "not-eligible",
    school_rate: rate ? moneyIn(rate, o.currency) : null,
    next: !eligible ? "No quotation or invoice can be made for this request."
      : rate ? "Quote the school rate with: quote <ORD-REF> --school-rate"
        : pending ? "This size's school rate is still being confirmed (content/pricing.json): quote a price per learner once you have decided it."
          : "Quote a price per learner with: quote <ORD-REF> --per-student 8.00" };
}

/**
 * A written quotation for an institution's request, once its eligibility is checked: the school rate for a verified
 * school at a published size (--school-rate), otherwise the price per learner the owner types. The customer gets the
 * quotation as a summary (the local outbox while private); an invoice can only match it, under the same pricing version.
 */
export async function setQuote(env, now, reference, perStudentText = null, { schoolRate: atSchoolRate = false } = {}) {
  const ctx = ownerCtx(env, now);
  const o = await orderByRef(ctx, reference);
  notHousehold(o);
  if (o.kind !== "institution") throw new Error("Only an institution's request is quoted.");
  if (!["requested", "quoted"].includes(o.status)) throw new Error(`This order is ${o.status}; it can no longer be quoted.`);
  if (o.eligibility === "not-eligible") throw new Error("This institution was found not eligible: no quotation can be made.");
  if (o.eligibility !== "verified") throw new Error("Check the institution's eligibility first (eligibility <ORD-REF> --type ...).");
  const rate = schoolRate(o.institution_type, o.quantity);
  let per;
  if (atSchoolRate) {
    if (!rate) {
      throw new Error(o.institution_type === PRICING.institutional.applies_to && pendingTiers().includes(o.quantity)
        ? `The school rate for ${o.quantity.toLocaleString("en-CA")} learners is still being confirmed (content/pricing.json): no quotation is made at it.`
        : "No school rate applies to this request: quote a price per learner with --per-student.");
    }
    per = rate;
  } else {
    if (perStudentText === null || perStudentText === undefined || perStudentText === "") {
      throw new Error("Give the price per learner with --per-student, or quote a verified school's rate with --school-rate.");
    }
    per = centsFromText(perStudentText);
    if (per <= 0) throw new Error("A quotation needs a price per learner.");
    if (rate && per !== rate) {
      throw new Error(`This school's request matches the school rate of ${money(rate)} per learner: quote it with --school-rate. `
        + "A different price for a school at a published size needs a pricing decision recorded in content/pricing.json first.");
    }
  }
  const total = per * o.quantity;
  const stamp = iso(now).replace(/[^0-9]/g, "").slice(0, 14);
  const delivery = o.contact_email
    ? await deliverMessage(ctx, `quote-${o.reference}-${stamp}`, o.contact_email, quoteEmail(o, per, total, await markBytes(ctx)))
    : "none";
  await run(ctx.db, `UPDATE academy_orders SET unit_amount = ?, amount = ?, status = 'quoted', pricing_version = ?, summary_amount = ?,
    summary_version = ?, summary_at = ?, updated_at = ? WHERE id = ?`, per, total, PRICING.version, total, PRICING.version, iso(now), iso(now), o.id);
  await log(ctx, "order.quote", o.id, { reference: o.reference, per_student: per, students: o.quantity, school_rate: Boolean(atSchoolRate),
    pricing_version: PRICING.version, previous_version: o.pricing_version, delivery }, o.institution_id);
  return { reference: o.reference, students: o.quantity, per_student: moneyIn(per, o.currency), total: moneyIn(total, o.currency), pricing_version: PRICING.version,
    summary: delivery };
}

function quoteEmail(o, per, total, mark) {
  const e = (x) => String(x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const lines = [`Your quotation for ${o.organisation || "your institution"}, request ${o.reference}.`, "",
    `${o.quantity.toLocaleString("en-CA")} learner places at ${moneyIn(per, o.currency)} each: ${moneyIn(total, o.currency)} in total, a one-time fee.`,
    `Pricing version ${PRICING.version}. No tax is added in this test version.`, "",
    "This is a quotation, not an invoice: nothing is charged by it. Reply to this email to go ahead or to ask a question. "
    + "An invoice is made only for this total. If the price has to change, we send you a new quotation first."];
  const text = lines.join("\n");
  const html = `<!doctype html><html lang="en"><body style="font-family:Arial,sans-serif;color:#0b1b33;line-height:1.5">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 0 18px">${emailHeader("QUOTATION", mark)}</table>
${lines.filter(Boolean).map((l) => `<p>${e(l)}</p>`).join("")}</body></html>`;
  return { subject: `Your AUTONUITY Academy quotation ${o.reference}`, text, html, inline: markParts(mark) };
}

/**
 * What must be true before an invoice is made (Round 2 revised review, Dec 15, 2026): the price was approved and written
 * to the customer under the current pricing version, and for an institution, a person checked its eligibility.
 */
function invoiceBlock(o) {
  if (o.kind === "institution") {
    if (o.status !== "quoted") {
      return o.eligibility === "verified" ? "Quote the price first (quote), so the customer has it in writing."
        : "Check the institution's eligibility (eligibility), then quote the price (quote), before any invoice.";
    }
    if (o.eligibility !== "verified") return "Check the institution's eligibility first (eligibility).";
  } else if (!(o.status === "requested" && o.amount > 0)) {
    return `This order is ${o.status}.`;
  }
  if (o.pricing_version !== PRICING.version || o.summary_version !== PRICING.version) {
    return `The pricing changed since the customer's summary (${o.summary_version || o.pricing_version} to ${PRICING.version}): `
      + (o.kind === "institution" ? "review it with quote, which sends a fresh quotation, before invoicing."
        : "review the sponsorship with the sponsor and record a fresh summary before invoicing.");
  }
  if (o.kind === "institution" && o.pathway === "volume" && schoolRate(o.institution_type, o.quantity) !== o.unit_amount) {
    return "The school rate for this size changed since the quotation: quote it again (quote --school-rate) before invoicing.";
  }
  if (o.summary_amount !== o.amount) return "The customer hasn't seen this total in writing: quote it first.";
  return null;
}

/** Connects an institution's order (and the places it paid for) to its workspace in the Academy. */
export async function linkInstitution(env, now, reference, institutionRef) {
  const ctx = ownerCtx(env, now);
  const o = await orderByRef(ctx, reference);
  notHousehold(o);
  const i = await institutionByRef(ctx, institutionRef);
  if (o.kind !== "institution") throw new Error("Only an institution's order is linked to an institution.");
  await run(ctx.db, "UPDATE academy_orders SET institution_id = ?, updated_at = ? WHERE id = ?", i.id, iso(now), o.id);
  await run(ctx.db, "UPDATE academy_place_pools SET institution_id = ? WHERE source = 'order' AND source_id = ? AND institution_id IS NULL", i.id, o.id);
  await log(ctx, "order.link", o.id, { reference: o.reference, institution: i.reference }, i.id);
  return { reference: o.reference, institution: i.reference, name: i.name };
}

/**
 * Stripe Invoicing for an institution's places or a sponsorship, in steps that are each kept (Round 2 revised review,
 * Dec 15, 2026): draft (a customer and an invoice with one line), finalized (Stripe's page can be paid within 30 days),
 * then, only with the owner's explicit go-ahead, attempted and sent (or failed). A retry reuses the same invoice and
 * never sends it twice: an answer that never arrived is retried with the same idempotency key, and Stripe's own
 * invoice.sent notice settles it. Payment is confirmed only by Stripe's signed invoice.paid event.
 */
export async function createInvoice(env, now, reference, { send = false, authorized = false } = {}) {
  const ctx = ownerCtx(env, now);
  let o = await orderByRef(ctx, reference);
  notHousehold(o);
  if (!["institution", "sponsorship"].includes(o.kind)) throw new Error("Only institutions' orders and sponsorships are invoiced.");
  if (send && !authorized) throw new Error("Sending an invoice needs the owner's explicit go-ahead (the tool asks before it sends).");
  if (o.status !== "invoiced") {
    const block = invoiceBlock(o);
    if (block) throw new Error(block);
    if (!o.contact_email) throw new Error("This order has no contact email for the invoice.");
  }
  const reload = async () => first(ctx.db, "SELECT * FROM academy_orders WHERE id = ?", o.id);
  let made = false;
  let customerId = null;
  if (o.status !== "invoiced" && !(o.provider === "stripe-invoice" && o.provider_ref)) {
    const customer = await stripeApi(ctx, "POST", "/v1/customers", { name: o.organisation || o.contact_name, email: o.contact_email,
      metadata: { order: o.reference } }, `customer-${o.id}`);
    const invoice = await stripeApi(ctx, "POST", "/v1/invoices", { customer: customer.id, collection_method: "send_invoice",
      days_until_due: PRICING.institutional.days_until_due, metadata: { order: o.reference, kind: o.kind },
      description: "One-time fee. AUTONUITY does not issue official donation receipts for income tax purposes." }, `invoice-${o.id}`);
    await run(ctx.db, `UPDATE academy_orders SET provider = 'stripe-invoice', provider_ref = ?, invoice_state = 'draft', updated_at = ?
      WHERE id = ? AND provider_ref IS NULL`, invoice.id, iso(now), o.id);
    await log(ctx, "order.invoice_draft", o.id, { reference: o.reference, invoice: invoice.id }, o.institution_id);
    customerId = customer.id;
    o = await reload();
    made = true;
  }
  if (o.status !== "invoiced") {
    const what = o.kind === "institution"
      ? `AUTONUITY Academy: ${o.quantity.toLocaleString("en-CA")} learner places at ${moneyIn(o.unit_amount, o.currency)} each${o.pathway === "volume" ? " (school rate)" : " (quotation)"}`
      : `AUTONUITY Academy: sponsorship of ${o.quantity.toLocaleString("en-CA")} learner places (planning benchmark of ${moneyIn(o.unit_amount, o.currency)} each)`;
    // Resuming a draft: the same idempotency key gives back the same customer.
    customerId = customerId || (await stripeApi(ctx, "POST", "/v1/customers", { name: o.organisation || o.contact_name,
      email: o.contact_email, metadata: { order: o.reference } }, `customer-${o.id}`)).id;
    await stripeApi(ctx, "POST", "/v1/invoiceitems", { customer: customerId, invoice: o.provider_ref, amount: o.amount,
      currency: o.currency, description: what, metadata: { order: o.reference } }, `item-${o.id}`);
    const final = await stripeApi(ctx, "POST", `/v1/invoices/${encodeURIComponent(o.provider_ref)}/finalize`, null, `finalize-${o.id}`);
    if (final.amount_due !== o.amount || final.currency !== o.currency) {
      throw new Error(`Stripe's invoice is for ${final.amount_due} ${final.currency}, not ${o.amount} ${o.currency}: void it in Stripe and check the order.`);
    }
    await run(ctx.db, `UPDATE academy_orders SET status = 'invoiced', invoice_state = 'finalized', checkout_url = ?, updated_at = ?
      WHERE id = ? AND status IN ('requested', 'quoted')`, final.hosted_invoice_url || null, iso(now), o.id);
    if (o.sponsorship_id) await run(ctx.db, "UPDATE academy_sponsorships SET status = 'invoiced', updated_at = ? WHERE id = ?", iso(now), o.sponsorship_id);
    await log(ctx, "order.invoice", o.id, { reference: o.reference, invoice: o.provider_ref, finalized: true }, o.institution_id);
    o = await reload();
    made = true;
  }
  // Invoices finalized before Dec 15, 2026 have no invoice_state: the audit log says whether they were sent.
  let state = o.invoice_state || (await legacySent(ctx, o) ? "sent" : "finalized");
  const result = (extra = {}) => ({ reference: o.reference, invoice: o.provider_ref, url: o.checkout_url || null, amount: moneyIn(o.amount, o.currency),
    state, sent: state === "sent", existing: !made, ...extra });
  if (!send || state === "sent") return result();
  // A clear refusal changes the idempotency key for the next try; an answer that never arrived keeps it, so that a
  // retry can't send the invoice a second time.
  const attempt = o.invoice_attempts || 0;
  await run(ctx.db, "UPDATE academy_orders SET invoice_state = 'attempted', updated_at = ? WHERE id = ? AND invoice_state IS NOT 'sent'", iso(now), o.id);
  try {
    await stripeApi(ctx, "POST", `/v1/invoices/${encodeURIComponent(o.provider_ref)}/send`, null, `send-${o.id}-${attempt}`);
  } catch (e) {
    const answered = e instanceof ProviderError && e.status > 0;
    const unclear = !answered || e.status >= 500 || e.status === 409;
    const message = String((e && e.message) || e).slice(0, 300);
    // No answer: retry with the same key. A 5xx or 409 is unclear too, but Stripe repeats its first answer for a key, so the
    // next try uses a new one; Stripe's invoice.sent notice, if the first did go out, marks it sent and stops the retry.
    await run(ctx.db, `UPDATE academy_orders SET invoice_state = ?, invoice_attempts = invoice_attempts + ?, invoice_error = ?, updated_at = ?
      WHERE id = ? AND invoice_state IS NOT 'sent'`, unclear ? "attempted" : "failed", answered ? 1 : 0, message, iso(now), o.id);
    await log(ctx, unclear ? "order.invoice_send_unclear" : "order.invoice_send_failed", o.id, { reference: o.reference, error: message }, o.institution_id);
    o = await reload();
    state = o.invoice_state;
    return result({ error: message, unclear });
  }
  await run(ctx.db, `UPDATE academy_orders SET invoice_state = 'sent', invoice_sent_at = COALESCE(invoice_sent_at, ?), invoice_error = NULL,
    updated_at = ? WHERE id = ?`, iso(now), iso(now), o.id);
  await log(ctx, "order.invoice_sent", o.id, { reference: o.reference, invoice: o.provider_ref, attempt }, o.institution_id);
  o = await reload();
  state = "sent";
  return result({ existing: false });
}

async function legacySent(ctx, o) {
  const rows = await all(ctx.db, "SELECT detail FROM academy_audit WHERE action = 'order.invoice' AND target = ?", o.id);
  return rows.some((r) => { try { return JSON.parse(r.detail || "{}").sent === true; } catch { return false; } });
}

/**
 * A bank transfer or Wise payment that has arrived (checked in the bank or Wise account first: the founder's plan,
 * "verify ... reconciled bank transfers before granting access"). The transfer's reference can be recorded only once.
 * Never type a bank account or routing number here: only the payment's own reference.
 */
export async function recordTransfer(env, now, reference, { via, amount, transferReference, fee = null }) {
  const ctx = ownerCtx(env, now);
  const o = await orderByRef(ctx, reference);
  if (!["bank", "wise"].includes(via)) throw new Error("Record a transfer as bank or wise.");
  notHousehold(o);
  if (!["institution", "sponsorship"].includes(o.kind)) throw new Error("Individual enrolments are paid through Stripe or PayPal.");
  if (!["requested", "quoted", "invoiced"].includes(o.status)) throw new Error(`This order is ${o.status}.`);
  if (o.amount <= 0) throw new Error("Set the quotation's price first (quote).");
  // A transfer pays only a price the customer was given in writing, after the checks an invoice needs (docs/27).
  if (o.status !== "invoiced") {
    const block = invoiceBlock(o);
    if (block) throw new Error(block);
  }
  const cents = centsFromText(amount);
  if (cents !== o.amount) throw new Error(`The order is for ${moneyIn(o.amount, o.currency)}; the transfer was ${moneyIn(cents, o.currency)}. Record it only when the amounts match, or settle the difference with the payer first.`);
  const ref = String(transferReference || "").trim().slice(0, 120);
  if (ref.length < 4) throw new Error("Give the transfer's reference, as the bank or Wise shows it.");
  if (/^\d{6,}$/.test(ref.replace(/[\s-]/g, ""))) throw new Error("That looks like an account number. Use the payment's reference instead.");
  const key = `${via}:${await sha256Hex(ref.toUpperCase())}`;
  try {
    await run(ctx.db, "UPDATE academy_orders SET provider = ?, provider_ref = ?, updated_at = ? WHERE id = ?", via, key, iso(now), o.id);
  } catch (e) {
    if (/UNIQUE/i.test(String(e && e.message))) throw new Error("That transfer has already been recorded against another order.");
    throw e;
  }
  const result = await fulfil(ctx, await orderById(ctx.db, o.id), { amount: cents, currency: o.currency,
    livemode: o.mode === "live", payment: key, fee: fee === null ? null : centsFromText(fee), feeCurrency: fee === null ? null : o.currency });
  await log(ctx, "order.transfer_recorded", o.id, { reference: o.reference, via, outcome: result.outcome }, o.institution_id);
  return { reference: o.reference, outcome: result.outcome };
}

/** A refund, approved by the person running this command. A full refund of an enrolment ends its access. */
export async function refundOrder(env, now, reference, { amount = null, reason = "requested_by_customer", manual = false } = {}) {
  const ctx = ownerCtx(env, now);
  const o = await orderByRef(ctx, reference);
  if (!["paid", "partially_refunded", "review", "disputed"].includes(o.status)) throw new Error(`This order is ${o.status}; nothing to refund.`);
  const left = o.amount - o.refunded_amount;
  const cents = amount === null ? left : centsFromText(amount);
  if (cents <= 0 || cents > left) throw new Error(`Refund between 0.01 and ${decimal(left)} ${o.currency.toUpperCase()}.`);
  const reasons = ["duplicate", "fraudulent", "requested_by_customer"];
  const why = reasons.includes(reason) ? reason : "requested_by_customer";
  let result;
  if (manual || ["bank", "wise", "stripe-invoice"].includes(o.provider)) {
    if (!manual) throw new Error("Refund this one where it was paid (the bank, Wise or the Stripe Dashboard), then record it with --manual.");
    result = await applyRefundTotal(ctx, o, o.refunded_amount + cents);
  } else if (o.provider === "stripe") {
    if (!o.provider_payment) throw new Error("This order has no Stripe payment to refund.");
    const r = await stripeApi(ctx, "POST", "/v1/refunds", { payment_intent: o.provider_payment, amount: cents, reason: why,
      metadata: { order: o.reference } }, `refund-${o.id}-${o.refunded_amount}-${cents}`);
    if (["failed", "canceled"].includes(r.status)) throw new Error(`Stripe did not make the refund (${r.status}).`);
    // The total refunded so far, as Stripe's charge.refunded event also reports it: whichever arrives first counts.
    result = r.status === "succeeded" ? await applyRefundTotal(ctx, o, o.refunded_amount + cents) : { outcome: r.status };
  } else if (o.provider === "paypal") {
    if (!o.provider_payment) throw new Error("This order has no PayPal capture to refund.");
    const r = await paypalApi(ctx, "POST", `/v2/payments/captures/${encodeURIComponent(o.provider_payment)}/refund`, {
      requestId: `refund-${o.id}-${o.refunded_amount}-${cents}`, representation: true,
      json: { amount: { value: decimal(cents), currency_code: o.currency.toUpperCase() } },
    });
    if (r.status !== "COMPLETED") return { reference: o.reference, outcome: String(r.status || "pending").toLowerCase() };
    result = await addRefundOnce(ctx, o, `paypal-refund:${r.id}`, cents);
  } else {
    throw new Error("This order was not paid through a provider.");
  }
  await log(ctx, "order.refund", o.id, { reference: o.reference, amount: cents, reason: why, manual }, o.institution_id);
  return { reference: o.reference, refunded: moneyIn(cents, o.currency), outcome: result.outcome };
}

/** Stripe's fee, net amount and exchange rate for paid card payments, from each payment's balance transaction. */
export async function reconcileFees(env, now) {
  const ctx = ownerCtx(env, now);
  const rows = await all(ctx.db, `SELECT * FROM academy_orders WHERE fee_amount IS NULL
    AND ((provider = 'stripe' AND provider_payment IS NOT NULL) OR (provider = 'stripe-invoice' AND provider_ref IS NOT NULL))
    AND status IN ('paid', 'partially_refunded', 'refunded', 'disputed', 'charged_back')`);
  let updated = 0;
  const problems = [];
  for (const o of rows) {
    try {
      let intent = o.provider === "stripe" ? o.provider_payment : null;
      if (o.provider === "stripe-invoice") {
        // An invoice is paid through a PaymentIntent, which Stripe lists among the invoice's payments
        // (GET /v1/invoice_payments, API reference read Dec 10, 2026; to confirm in the sandbox).
        const list = await stripeApi(ctx, "GET", "/v1/invoice_payments", { invoice: o.provider_ref, status: "paid" });
        const paid = (list.data || []).find((x) => x.payment && x.payment.type === "payment_intent" && x.payment.payment_intent);
        intent = paid ? (typeof paid.payment.payment_intent === "string" ? paid.payment.payment_intent : paid.payment.payment_intent.id) : null;
        if (!intent) {
          problems.push(`${o.reference}: Stripe lists no card or bank payment for invoice ${o.provider_ref} (paid outside Stripe?)`);
          continue;
        }
      }
      const pi = await stripeApi(ctx, "GET", `/v1/payment_intents/${encodeURIComponent(intent)}`,
        { expand: ["latest_charge.balance_transaction"] });
      const bt = pi.latest_charge && pi.latest_charge.balance_transaction;
      if (!bt || typeof bt !== "object") continue;
      await run(ctx.db, `UPDATE academy_orders SET fee_amount = ?, fee_currency = ?, net_amount = ?, exchange_rate = ?, updated_at = ?
        WHERE id = ?`, bt.fee, bt.currency, bt.net, bt.exchange_rate === undefined ? null : bt.exchange_rate, iso(now), o.id);
      updated += 1;
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e;
      problems.push(`${o.reference}: ${e.message}`);
    }
  }
  await log(ctx, "orders.reconcile_fees", null, { checked: rows.length, updated });
  return { checked: rows.length, updated, problems };
}

// ------------------------------------------------------------------------------------------------ applications
export async function applicationsList(env, { status = "pending" } = {}) {
  return all(env.ACADEMY_DB, `SELECT reference, programme, kind, reason, status, created_at, decided_at, expires_at
    FROM academy_applications ${status === "all" ? "" : "WHERE status = ?"} ORDER BY created_at LIMIT 500`, ...(status === "all" ? [] : [status]));
}

async function pickPool(ctx, programme) {
  const pools = await all(ctx.db, `SELECT * FROM academy_place_pools WHERE institution_id IS NULL AND revoked_at IS NULL
    AND (programme IS NULL OR programme = ?) AND source IN ('sponsorship', 'grant') ORDER BY created_at`, programme);
  for (const p of pools) if (await poolRoom(ctx.db, p.id, iso(ctx.now)) > 0) return p;
  return null;
}

/**
 * Approves an application. Subsidized: the learner may pay the subsidized fee within the configured days. Sponsored: the
 * place is given at once from a sponsorship's or the organization's own places (automatic access).
 */
export async function approveApplication(env, now, reference, { pool = null } = {}) {
  const ctx = ownerCtx(env, now);
  const a = await first(ctx.db, "SELECT * FROM academy_applications WHERE reference = ?", String(reference || "").toUpperCase());
  if (!a) throw new Error(`No application has the reference ${reference}.`);
  if (a.status !== "pending") throw new Error(`This application is ${a.status}.`);
  if (!a.account_id) throw new Error("The learner key behind this application was deleted.");
  if (a.kind === "subsidized") {
    const expires = iso(addDays(now, PRICING.limits.application_days));
    await run(ctx.db, "UPDATE academy_applications SET status = 'approved', decided_at = ?, expires_at = ? WHERE id = ? AND status = 'pending'",
      iso(now), expires, a.id);
    await log(ctx, "application.approve", a.id, { reference: a.reference, kind: a.kind });
    return { reference: a.reference, kind: a.kind, status: "approved", fee: money(PRICING.individual.find((x) => x.id === "subsidized").amount), expires_at: expires };
  }
  const p = pool ? await poolByRef(ctx, pool) : await pickPool(ctx, a.programme);
  if (!p || p.institution_id || p.revoked_at || (p.programme && p.programme !== a.programme)) {
    throw new Error("No sponsored place is free for this programme. Record a sponsorship's payment or grant places first.");
  }
  if (await poolRoom(ctx.db, p.id, iso(now)) < 1) throw new Error(`The pool ${p.reference} has no free place.`);
  const enrollment = await grantSponsoredPlace(ctx, a, p.id);
  if (!enrollment) throw new Error("The place could not be given: the key was deleted, the application changed or the pool filled up.");
  await log(ctx, "application.approve", a.id, { reference: a.reference, kind: a.kind, pool: p.reference });
  return { reference: a.reference, kind: a.kind, status: "used", pool: p.reference, enrollment };
}

export async function declineApplication(env, now, reference) {
  const ctx = ownerCtx(env, now);
  const r = await run(ctx.db, "UPDATE academy_applications SET status = 'declined', decided_at = ? WHERE reference = ? AND status = 'pending'",
    iso(now), String(reference || "").toUpperCase());
  if (!(r.meta && r.meta.changes)) throw new Error("No pending application has that reference.");
  await log(ctx, "application.decline", reference, null);
  return { reference: String(reference).toUpperCase(), status: "declined" };
}

// ------------------------------------------------------------------------------------------------ places
export async function poolsList(env, now = new Date()) {
  const db = env.ACADEMY_DB;
  const pools = await all(db, `SELECT p.*, i.reference AS institution, k.reference AS parent FROM academy_place_pools p
    LEFT JOIN academy_institutions i ON i.id = p.institution_id LEFT JOIN academy_place_pools k ON k.id = p.parent_id ORDER BY p.created_at`);
  const out = [];
  for (const p of pools) {
    const used = (await first(db, `SELECT COUNT(*) AS n FROM academy_enrollment_access WHERE pool_id = ?
      AND (ended_reason IS NULL OR ended_reason <> 'released')`, p.id)).n;
    out.push({ reference: p.reference, source: p.source, institution: p.institution, parent: p.parent, programme: p.programme,
      places: p.places, used, free: p.institution ? Math.max(0, p.places - used) : await poolRoom(db, p.id, iso(now)),
      revoked: Boolean(p.revoked_at), note: p.note, created_at: p.created_at });
  }
  return out;
}

/** Places the organization funds itself (no payment): for an institution, or for sponsored codes and applications. */
export async function grantPlaces(env, now, { places, institution = null, programme = null, note = null }) {
  const ctx = ownerCtx(env, now);
  const n = Number.parseInt(places, 10);
  if (!Number.isInteger(n) || n < 1 || n > 100000) throw new Error("Grant from 1 to 100,000 places.");
  if (programme && !PROGRAMMES[programme]) throw new Error(`No programme is called ${programme}.`);
  const inst = institution ? await institutionByRef(ctx, institution) : null;
  const reference = `PLC-${groups(randomChars(8))}`;
  await run(ctx.db, `INSERT INTO academy_place_pools (id, reference, source, institution_id, places, programme, note, created_at)
    VALUES (?, ?, 'grant', ?, ?, ?, ?, ?)`, newId("pool"), reference, inst ? inst.id : null, n, programme, note ? String(note).slice(0, 200) : null, iso(now));
  await log(ctx, "places.grant", reference, { places: n, institution: inst ? inst.reference : null, programme }, inst ? inst.id : null);
  return { reference, places: n, institution: inst ? inst.reference : null };
}

/** Moves sponsored or granted places to an institution, which its seats then draw on. */
export async function allocatePlaces(env, now, poolRef, institutionRef, places) {
  const ctx = ownerCtx(env, now);
  const p = await poolByRef(ctx, poolRef);
  const inst = await institutionByRef(ctx, institutionRef);
  const n = Number.parseInt(places, 10);
  if (p.institution_id || p.revoked_at) throw new Error("Allocate from a sponsorship's or granted pool that belongs to no institution.");
  if (!Number.isInteger(n) || n < 1) throw new Error("Allocate at least one place.");
  const room = await poolRoom(ctx.db, p.id, iso(now));
  if (n > room) throw new Error(`The pool ${p.reference} has ${room} free places.`);
  const reference = `PLC-${groups(randomChars(8))}`;
  await run(ctx.db, `INSERT INTO academy_place_pools (id, reference, source, parent_id, institution_id, places, programme, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, newId("pool"), reference, p.source, p.id, inst.id, n, p.programme,
  `Allocated from ${p.reference}`, iso(now));
  await log(ctx, "places.allocate", reference, { from: p.reference, places: n, institution: inst.reference }, inst.id);
  return { reference, from: p.reference, institution: inst.reference, places: n, places_now: await institutionPlaces(ctx.db, inst.id) };
}

/** Sponsored place codes for individuals, shown once and stored as hashes. */
export async function makePlaceCodes(env, now, poolRef, count, { programme = null, days = PRICING.limits.code_days } = {}) {
  const ctx = ownerCtx(env, now);
  const p = await poolByRef(ctx, poolRef);
  const n = Number.parseInt(count, 10);
  if (p.institution_id || p.revoked_at) throw new Error("Codes come from a sponsorship's or granted pool that belongs to no institution.");
  if (!Number.isInteger(n) || n < 1 || n > 500) throw new Error("Make from 1 to 500 codes at a time.");
  const prog = programme || p.programme;
  if (prog && !PROGRAMMES[prog]) throw new Error(`No programme is called ${prog}.`);
  if (p.programme && prog !== p.programme) throw new Error(`This pool's places are for ${p.programme}.`);
  const room = await poolRoom(ctx.db, p.id, iso(now));
  if (n > room) throw new Error(`The pool ${p.reference} has ${room} free places.`);
  const d = Math.max(1, Math.min(730, Number.parseInt(days, 10) || PRICING.limits.code_days));
  const codes = [];
  for (let i = 0; i < n; i += 1) {
    const code = `NSP${randomChars(12)}`;
    await run(ctx.db, "INSERT INTO academy_place_codes (code_hash, pool_id, programme, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
      await sha256Hex(code), p.id, prog || null, iso(now), iso(addDays(now, d)));
    codes.push(`NSP-${groups(code.slice(3))}`);
  }
  await log(ctx, "places.codes", p.reference, { count: n, programme: prog || null, days: d });
  return { pool: p.reference, programme: prog || null, expires_in_days: d, codes };
}

/** Stops a pool from giving further places. Learners already enrolled from it keep their places. */
export async function revokePool(env, now, poolRef) {
  const ctx = ownerCtx(env, now);
  const p = await poolByRef(ctx, poolRef);
  await run(ctx.db, "UPDATE academy_place_pools SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ? OR parent_id = ?", iso(now), p.id, p.id);
  await run(ctx.db, "UPDATE academy_place_codes SET expires_at = ? WHERE pool_id = ? AND used_at IS NULL AND expires_at > ?", iso(now), p.id, iso(now));
  await log(ctx, "places.revoke", p.reference, null, p.institution_id);
  return { reference: p.reference, revoked: true };
}

// ------------------------------------------------------------------------------------------------ workshop seats at /unlock
/**
 * A workshop booking's private code (Launch Playbook, Dec 16, 2026, pages 101 to 105): one code per booking, for one
 * programme, with the seats the booking includes. Each attendee activates one seat at /unlock at no charge, within 60
 * days of the workshop (to the end of that day, Toronto standard time). Group administration and reporting run 12
 * months from the workshop and renew yearly; learners keep their courses either way. The code is shown once.
 */
export async function issueWorkshopCode(env, now, { booking, programme, seats, date, offer = null }) {
  workshopsRetired(env);
  const ctx = ownerCtx(env, now);
  const ref = String(booking || "").trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._-]{2,59}$/.test(ref)) {
    throw new Error("Name the booking in 3 to 60 letters, digits, spaces, dots, dashes or underscores, without a resident's name.");
  }
  if (!PROGRAMMES[programme]) throw new Error(`No programme is called ${programme}.`);
  const n = Number.parseInt(seats, 10);
  if (!Number.isInteger(n) || n < 1 || n > 1000) throw new Error("Give from 1 to 1,000 seats.");
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(date || ""))) throw new Error("Give the workshop date as YYYY-MM-DD.");
  const day = new Date(`${date}T23:59:59-05:00`);
  if (Number.isNaN(day.getTime())) throw new Error("Give a real workshop date.");
  const o = offer ? (CATALOGUE.seats || {})[offer] : null;
  if (offer && !o) throw new Error(`No workshop with included seats is called ${offer}.`);
  const own = o ? o.programme : null;
  if (own && own !== programme) throw new Error(`${offer} includes ${own} seats, not ${programme}.`);
  const cap = o ? o.places : null;
  if (Number.isInteger(cap) && n > cap) throw new Error(`${offer} includes ${cap} seats.`);
  if (await first(ctx.db, "SELECT 1 FROM academy_workshop_codes WHERE booking = ? AND revoked_at IS NULL", ref)) {
    throw new Error(`The booking ${ref} already has a code. Revoke its pool first to replace it.`);
  }
  const pool = { id: newId("pool"), reference: `PLC-${groups(randomChars(8))}` };
  const code = `NSP${randomChars(12)}`;
  const activateBy = iso(addDays(day, 60));
  const adminUntil = iso(addDays(day, 365));
  await run(ctx.db, `INSERT INTO academy_place_pools (id, reference, source, institution_id, places, programme, note, created_at)
    VALUES (?, ?, 'grant', NULL, ?, ?, ?, ?)`, pool.id, pool.reference, n, programme, `Workshop booking ${ref}`.slice(0, 200), iso(now));
  await run(ctx.db, `INSERT INTO academy_workshop_codes (code_hash, pool_id, booking, offer_id, programme, workshop_date, expires_at,
    admin_until, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, await sha256Hex(code), pool.id, ref, offer, programme, date,
  activateBy, adminUntil, iso(now));
  await log(ctx, "workshop.code", pool.reference, { booking: ref, programme, seats: n, offer, activate_by: activateBy });
  return { booking: ref, pool: pool.reference, programme, seats: n, activate_by: activateBy, admin_until: adminUntil,
    code: `NSP-${groups(code.slice(3))}` };
}

/**
 * Workshops were retired with every workshop part on Fri Dec 18, 2026 (the founder: "All workshop parts"; docs/41): no new
 * code and no renewal. The report below stays, as a record of what was issued. The local tests alone may switch this off
 * (WORKSHOP_LEGACY_TEST) to build records from before the retirement.
 */
function workshopsRetired(env) {
  if (env.ACADEMY_LOCAL === "1" && env.WORKSHOP_LEGACY_TEST === "1") return;
  throw new Error("Workshops were retired on Dec 18, 2026: no new workshop code is issued and no booking is renewed. "
    + "Learners who activated a seat keep their course. Reports of past bookings: workshop-report.");
}

/** Each booking in aggregate: seats, activated, completed with a certificate, and its dates. No names, keys or emails. */
export async function workshopReport(env, now, { booking = null } = {}) {
  const rows = await all(env.ACADEMY_DB, `SELECT w.booking, w.offer_id AS offer, w.programme, w.workshop_date,
    w.expires_at AS activate_by, w.admin_until, p.reference AS pool, p.places AS seats, COALESCE(w.revoked_at, p.revoked_at) AS revoked_at,
    (SELECT COUNT(*) FROM academy_workshop_claims c WHERE c.code_hash = w.code_hash) AS activated,
    (SELECT COUNT(DISTINCT k.enrollment_id) FROM academy_workshop_claims c JOIN academy_credentials k ON k.enrollment_id = c.enrollment_id
      WHERE c.code_hash = w.code_hash) AS completed
    FROM academy_workshop_codes w JOIN academy_place_pools p ON p.id = w.pool_id ${booking ? "WHERE w.booking = ?" : ""}
    ORDER BY w.created_at`, ...(booking ? [String(booking)] : []));
  const at = iso(now);
  return rows.map((r) => ({ ...r, activation: r.revoked_at ? "revoked" : r.activate_by > at ? "open" : "closed",
    group_services: r.admin_until > at ? "active" : "renewal due" }));
}

/** Renews a booking's group administration and reporting for 12 more months. Learners keep their courses either way. */
export async function renewWorkshop(env, now, booking) {
  workshopsRetired(env);
  const ctx = ownerCtx(env, now);
  const w = await first(ctx.db, "SELECT * FROM academy_workshop_codes WHERE booking = ? ORDER BY created_at DESC LIMIT 1", String(booking || ""));
  if (!w) throw new Error(`No workshop booking is called ${booking}.`);
  const until = iso(addDays(w.admin_until > iso(now) ? new Date(w.admin_until) : now, 365));
  await run(ctx.db, "UPDATE academy_workshop_codes SET admin_until = ? WHERE code_hash = ?", until, w.code_hash);
  await log(ctx, "workshop.renew", w.booking, { admin_until: until });
  return { booking: w.booking, admin_until: until };
}

export async function sponsorshipsList(env) {
  return all(env.ACADEMY_DB, `SELECT s.reference, s.sponsor_type, s.organisation, s.learners, s.focus, s.region, s.payment_preference,
    s.benchmark_amount, s.currency, s.status, s.created_at, o.reference AS order_reference FROM academy_sponsorships s
    LEFT JOIN academy_orders o ON o.id = s.order_id ORDER BY s.created_at DESC LIMIT 500`);
}

// ------------------------------------------------------------------------------------------------ reports, HQ
const RECEIVED = `(o.status IN ('paid', 'partially_refunded', 'refunded', 'disputed', 'charged_back')
  OR (o.status = 'review' AND o.provider_payment IS NOT NULL))`;

/** Money by payment mode and currency: gross received, processing fees, refunds, chargebacks and net receipts. */
export async function paymentsReport(db) {
  const money_ = await all(db, `SELECT o.mode, o.currency, COUNT(*) AS payments, SUM(o.amount) AS gross,
    SUM(o.refunded_amount) AS refunds, SUM(CASE WHEN o.status = 'charged_back' THEN o.amount - o.refunded_amount ELSE 0 END) AS chargebacks,
    SUM(CASE WHEN o.fee_currency = o.currency THEN COALESCE(o.fee_amount, 0) ELSE 0 END) AS fees,
    SUM(CASE WHEN o.fee_amount IS NULL THEN 1 ELSE 0 END) AS fees_unknown
    FROM academy_orders o WHERE ${RECEIVED} GROUP BY o.mode, o.currency ORDER BY o.mode, o.currency`);
  const otherFees = await all(db, `SELECT o.mode, o.fee_currency AS currency, SUM(o.fee_amount) AS fees FROM academy_orders o
    WHERE ${RECEIVED} AND o.fee_amount IS NOT NULL AND o.fee_currency <> o.currency GROUP BY o.mode, o.fee_currency`);
  const byPathway = await all(db, `SELECT o.mode, o.kind, o.pathway, o.provider, COUNT(*) AS payments, SUM(o.amount) AS gross
    FROM academy_orders o WHERE ${RECEIVED} GROUP BY o.mode, o.kind, o.pathway, o.provider ORDER BY o.mode, o.kind, o.pathway`);
  const statuses = await all(db, "SELECT mode, kind, status, COUNT(*) AS n FROM academy_orders GROUP BY mode, kind, status ORDER BY mode, kind, status");
  const access = await all(db, `SELECT pathway, COUNT(*) AS enrolments, SUM(CASE WHEN ended_at IS NULL THEN 1 ELSE 0 END) AS active
    FROM academy_enrollment_access GROUP BY pathway ORDER BY pathway`);
  const applications = await all(db, "SELECT kind, reason, status, COUNT(*) AS n FROM academy_applications GROUP BY kind, reason, status");
  const attention = await all(db, "SELECT reference, kind, status, attention FROM academy_orders WHERE attention IS NOT NULL ORDER BY updated_at");
  return {
    // Net is provisional (review of Dec 14, 2026): it is not yet matched to the providers' payouts and settlement dates,
    // fees charged in another currency are listed apart and not subtracted, and a fee not yet recorded counts as zero.
    // The provider's own statements and the accountant's reconciliation are the record.
    totals: money_.map((r) => ({ ...r, net: r.gross - r.refunds - r.chargebacks - r.fees, net_provisional: true,
      net_basis: "Provisional: gross received less refunds, chargebacks and fees recorded in the same currency. Not yet "
        + "matched to the providers' payouts and settlement dates; fees charged in another currency are listed apart.",
      note: r.fees_unknown ? `fees not recorded yet for ${r.fees_unknown} of these payments (Stripe's: run reconcile)` : undefined })),
    fees_in_other_currencies: otherFees, by_pathway: byPathway, order_statuses: statuses, enrolments_by_pathway: access,
    applications, needs_attention: attention,
  };
}

/** The fees and payments part of the HQ export (owner.js hqExport): no payer's name or email address, no learner key. */
export async function commerceExport(db, mode) {
  const { sha256, ...config } = PRICING;
  return {
    mode,
    pricing: { version: PRICING.version, sha256, effective_from: PRICING.effective_from, config },
    report: await paymentsReport(db),
    orders: await all(db, `SELECT o.reference, o.kind, o.pathway, o.programme, o.quantity, o.unit_amount, o.amount, o.currency,
      o.pricing_version, o.mode, o.status, o.provider, o.provider_ref, o.provider_payment, o.fee_amount, o.fee_currency, o.net_amount,
      o.exchange_rate, o.refunded_amount, o.dispute_status, o.attention, o.receipt_delivery, o.created_at, o.paid_at, o.closed_at,
      i.reference AS institution, s.reference AS sponsorship, a.reference AS application
      FROM academy_orders o LEFT JOIN academy_institutions i ON i.id = o.institution_id
      LEFT JOIN academy_sponsorships s ON s.id = o.sponsorship_id LEFT JOIN academy_applications a ON a.id = o.application_id
      ORDER BY o.created_at`),
    institutional_requests: await all(db, `SELECT o.reference, o.organisation, o.contact_name, o.contact_email, o.contact_role, o.quantity AS students,
      o.programme, o.pathway, o.amount, o.status, i.reference AS institution, o.created_at FROM academy_orders o
      LEFT JOIN academy_institutions i ON i.id = o.institution_id WHERE o.kind = 'institution'
      AND NOT (o.offer_id IS NOT NULL AND o.institution_id IS NULL) ORDER BY o.created_at`),
    sponsorships: await all(db, `SELECT reference, sponsor_type, organisation, contact_name, contact_email, learners, focus, region,
      payment_preference, benchmark_amount, currency, pricing_version, mode, status, created_at FROM academy_sponsorships ORDER BY created_at`),
    places: await poolsList({ ACADEMY_DB: db }),
    certificates_by_pathway: await all(db, `SELECT COALESCE(a.pathway, 'unknown') AS pathway, c.credential_type AS type, c.status,
      COUNT(*) AS n FROM academy_credentials c LEFT JOIN academy_enrollment_access a ON a.enrollment_id = c.enrollment_id
      GROUP BY COALESCE(a.pathway, 'unknown'), c.credential_type, c.status`),
    provider_events: await all(db, "SELECT provider, type, outcome, COUNT(*) AS n FROM academy_payment_events GROUP BY provider, type, outcome"),
  };
}

export { commerceMode };

// ------------------------------------------------------------------------------------------------ lost access after payment
/** Requests to get back into a paid place without the key (payments.js, requestRecovery), for a person to check. */
export async function recoveriesList(env, { status = "pending" } = {}) {
  const rows = await all(env.ACADEMY_DB, `SELECT r.reference, r.status, r.created_at, r.decided_at, r.expires_at, o.reference AS receipt,
    o.programme, o.slot, o.paid_at, o.payer_email, o.amount, o.currency FROM academy_access_recovery r JOIN academy_orders o ON o.id = r.order_id
    ${status === "all" ? "" : "WHERE r.status = ?"} ORDER BY r.created_at`, ...(status === "all" ? [] : [status]));
  return rows.map((r) => ({ ...r, programme: (PROGRAMMES[r.programme] || {}).title || r.programme, amount: moneyIn(r.amount, r.currency) }));
}

function recoveryEmail(kind, code, mark) {
  const e = (x) => String(x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const lines = kind === "approved"
    ? ["We checked your request to get back into your AUTONUITY Academy place.", "",
      `Your one-time code: ${code}`, "",
      `Enter it on the enrolment page, under \u201CLost your learner key?\u201D, within ${RECOVERY_DAYS} days. It gives you a new learner key, `
      + "shown once: save it. Your progress and your place stay as they were. Nothing is charged.",
      "If you didn\u2019t ask for this, you can ignore this email: the code works only once."]
    : ["We checked your request to get back into an AUTONUITY Academy place, and we couldn\u2019t match it to a paid place.",
      "Nothing was changed and nothing was charged. If you think this is a mistake, reply to this email."];
  const text = lines.join("\n");
  const html = `<!doctype html><html lang="en"><body style="font-family:Arial,sans-serif;color:#0b1b33;line-height:1.5">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 0 18px">${emailHeader("YOUR PLACE", mark)}</table>
${lines.filter(Boolean).map((l) => `<p>${e(l)}</p>`).join("")}</body></html>`;
  return { subject: kind === "approved" ? "Your AUTONUITY Academy access code" : "Your AUTONUITY Academy request", text, html, inline: markParts(mark) };
}

async function recoveryByRef(ctx, reference) {
  const r = await first(ctx.db, `SELECT r.*, o.payer_email, o.reference AS receipt FROM academy_access_recovery r
    JOIN academy_orders o ON o.id = r.order_id WHERE r.reference = ?`, String(reference || "").toUpperCase());
  if (!r) throw new Error(`No request has the reference ${reference}.`);
  if (r.status !== "pending") throw new Error(`This request is ${r.status}.`);
  return r;
}

/** Approves a request: a one-time code (only its hash is kept) goes to the receipt's email address. */
export async function approveRecovery(env, now, reference) {
  const ctx = ownerCtx(env, now);
  const r = await recoveryByRef(ctx, reference);
  if (!r.account_id || !r.payer_email) throw new Error("The key behind this payment was deleted, or the payment has no email address.");
  const code = `NSR${randomChars(12)}`;
  const expires = iso(addDays(now, RECOVERY_DAYS));
  await run(ctx.db, `UPDATE academy_access_recovery SET status = 'approved', decided_at = ?, expires_at = ?, code_hash = ?
    WHERE id = ? AND status = 'pending'`, iso(now), expires, await sha256Hex(code), r.id);
  const delivery = await deliverMessage(ctx, `recovery-${r.reference}`, r.payer_email,
    recoveryEmail("approved", `NSR-${groups(code.slice(3))}`, await markBytes(ctx)));
  await log(ctx, "recovery.approve", r.id, { reference: r.reference, receipt: r.receipt, delivery });
  return { reference: r.reference, status: "approved", expires_at: expires, delivery };
}

export async function declineRecovery(env, now, reference) {
  const ctx = ownerCtx(env, now);
  const r = await recoveryByRef(ctx, reference);
  await run(ctx.db, "UPDATE academy_access_recovery SET status = 'declined', decided_at = ? WHERE id = ? AND status = 'pending'", iso(now), r.id);
  const delivery = r.payer_email ? await deliverMessage(ctx, `recovery-${r.reference}`, r.payer_email,
    recoveryEmail("declined", null, await markBytes(ctx))) : "none";
  await log(ctx, "recovery.decline", r.id, { reference: r.reference, delivery });
  return { reference: r.reference, status: "declined", delivery };
}
