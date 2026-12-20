/**
 * Stand-ins for Stripe and PayPal, for AUTONUITY Academy's local prototype and tests only. Never deployed, and they
 * never contact Stripe or PayPal. They answer the requests the Academy's code makes to the real services
 * (worker/academy/payments.js), check them as the real services are documented to (an API key or token, the pinned
 * Stripe API version, idempotency keys, Stripe's refusal of payment_method_types since its 2026-09-30 API), keep their
 * own records in memory and send events back to the Academy, signed the way the real services sign them.
 * docs/20-autonuity-academy-payments.md lists what was checked against the providers' documentation and what remains
 * to confirm in a real sandbox.
 *
 * Their "payment pages" take no card details: they only ask which outcome to simulate. The fees they report are
 * illustrative numbers for testing the reports, not Stripe's or PayPal's prices.
 */
import { createHmac, randomBytes, randomUUID } from "node:crypto";


const STRIPE = "https://api.stripe.com";
const PAYPAL = "https://api-m.sandbox.paypal.com";
const VERSION = "2026-11-18.endive";

const hex = (n) => randomBytes(n).toString("hex");
const upper = (n) => randomBytes(n).toString("hex").toUpperCase().slice(0, n * 2 - 1);
const clone = (x) => JSON.parse(JSON.stringify(x));
const reply = (status, body) => ({ status, body });
const ok = (body) => reply(200, body);
const toCents = (v) => Math.round(Number(v) * 100);
const dec = (c) => (c / 100).toFixed(2);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

/** Stripe's form encoding, read back: a[b][0][c]=v -> { a: { b: [{ c: v }] } }. */
export function decodeForm(text) {
  const out = {};
  for (const [key, value] of new URLSearchParams(text)) {
    const parts = key.replace(/\]/g, "").split("[");
    let node = out;
    parts.forEach((p, i) => {
      if (i === parts.length - 1) node[p] = value;
      else node = node[p] = node[p] || (/^\d+$/.test(parts[i + 1]) ? [] : {});
    });
  }
  return out;
}

/**
 * The stand-ins' test credentials. From a secret (the local prototype's own, in data/), the local server and the
 * owner's tool derive the same ones; without one they are random (the tests). Never real keys: Stripe and PayPal
 * would refuse them.
 */
export function standInCredentials(secret = null) {
  const part = (label, n) => (secret ? createHmac("sha256", secret).update(`test-provider:${label}`).digest("hex") : hex(32)).slice(0, n);
  return { stripeKey: `sk_test_local${part("stripe-key", 24)}`, webhookSecret: `whsec_local${part("stripe-webhook", 32)}`,
    paypalId: `local-${part("paypal-id", 12)}`, paypalSecret: part("paypal-secret", 36),
    webhookId: `WH-LOCAL-${part("paypal-webhook", 8).toUpperCase()}` };
}

function credentialsEnv(c) {
  return { STRIPE_SECRET_KEY: c.stripeKey, STRIPE_WEBHOOK_SECRET: c.webhookSecret, PAYPAL_CLIENT_ID: c.paypalId,
    PAYPAL_CLIENT_SECRET: c.paypalSecret, PAYPAL_WEBHOOK_ID: c.webhookId };
}

/**
 * For the owner's tool: the stand-ins run inside the local server (tools/academy_server.mjs), so its requests to
 * "Stripe" and "PayPal" travel there through a relay on 127.0.0.1, as they would travel over the internet to the real
 * services. The stand-ins check them exactly as before.
 */
export function relayProviders({ secret, server = "http://127.0.0.1:4175" }) {
  const relay = `${server}/_test-provider/relay`;
  return {
    attach(env) {
      Object.assign(env, credentialsEnv(standInCredentials(secret)), {
        ACADEMY_PROVIDER_FETCH: async (url, init = {}) => {
          let res;
          try {
            res = await fetch(relay, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
              url, method: init.method || "GET", headers: Object.fromEntries(new Headers(init.headers || {})),
              body: init.body === undefined || init.body === null ? null : String(init.body) }) });
          } catch {
            throw new Error("The test stand-ins for Stripe and PayPal run inside the local prototype: start it first (python3 serve.py).");
          }
          if (!res.ok) throw new Error(`The local prototype's relay answered ${res.status}.`);
          const out = await res.json();
          return new Response(out.body, { status: out.status, headers: { "Content-Type": "application/json" } });
        },
      });
    },
  };
}

function stripeError(status, type, code, message, param = undefined) {
  return reply(status, { error: { type, code, message, param } });
}

function paypalError(status, name, issue, message) {
  return reply(status, { name, message, details: issue ? [{ issue, description: message }] : [] });
}

export class TestProviders {
  /**
   * clock: () => Date (the tests' clock); pages: where the stand-in payment pages are served (the local server);
   * autoDeliver: send events by themselves shortly after they happen (the local server) instead of on flush() (tests).
   */
  constructor({ clock = () => new Date(), pages = "http://127.0.0.1:4175/_test-provider", autoDeliver = false, secret = null } = {}) {
    this.clock = clock;
    this.pages = pages;
    this.autoDeliver = autoDeliver;
    this.secrets = standInCredentials(secret);
    this.stripe = { sessions: new Map(), intents: new Map(), charges: new Map(), customers: new Map(), invoices: new Map(), invoicePayments: new Map(),
      invoiceSends: new Map(), failNext: null,
      refunds: new Map(), idempotency: new Map(), requests: [] };
    this.paypal = { tokens: new Set(), orders: new Map(), captures: new Map(), idempotency: new Map(), sent: new Map(), requests: [] };
    this.queue = [];
    this.delivered = [];
    this.academy = null;
    this.webhookOrigin = "http://127.0.0.1:4173";
  }

  /** Gives the Academy's environment the stand-ins' test credentials and routes its provider requests here. */
  attach(env) {
    Object.assign(env, credentialsEnv(this.secrets), { ACADEMY_PROVIDER_FETCH: (url, init) => this.fetch(url, init) });
    this.env = env;
  }

  /** academy: the Academy's handler, (Request) => Promise<Response>, which receives the events. */
  connect(academy, origin = null) {
    this.academy = academy;
    if (origin) {
      this.webhookOrigin = origin;
      // The stand-in's pages send the payer back to the site they came from, whichever port a test run uses.
      FORM_TARGETS.add(new URL(origin).origin);
    }
  }

  seconds() {
    return Math.floor(this.clock().getTime() / 1000);
  }

  async fetch(url, init = {}) {
    const u = new URL(url);
    const method = String(init.method || "GET").toUpperCase();
    const headers = new Headers(init.headers || {});
    const body = init.body === undefined || init.body === null ? "" : String(init.body);
    if (u.origin === STRIPE) return this.stripeRequest(method, u, headers, body);
    if (u.origin === PAYPAL) return this.paypalRequest(method, u, headers, body);
    throw new Error(`The test providers do not answer ${u.origin}.`);
  }

  // ---------------------------------------------------------------------------------------------- Stripe
  async stripeRequest(method, u, headers, body) {
    this.stripe.requests.push({ method, path: u.pathname, idempotencyKey: headers.get("Idempotency-Key"),
      version: headers.get("Stripe-Version"), params: method === "GET" ? decodeForm(u.search.slice(1)) : decodeForm(body) });
    if (headers.get("Authorization") !== `Bearer ${this.secrets.stripeKey}`) {
      return json(401, { error: { type: "invalid_request_error", message: "Invalid API Key provided." } });
    }
    if (headers.get("Stripe-Version") !== VERSION) {
      return json(400, { error: { type: "invalid_request_error", message: `This stand-in expects the pinned version ${VERSION}.` } });
    }
    const params = method === "GET" ? decodeForm(u.search.slice(1)) : decodeForm(body);
    const key = method === "POST" ? headers.get("Idempotency-Key") : null;
    const fail = this.stripe.failNext;
    if (fail && u.pathname.endsWith(fail.suffix)) {
      this.stripe.failNext = null;
      if (fail.mode === "refuse") {
        return json(400, { error: { type: "invalid_request_error", code: "test_refusal", message: "The stand-in refused this request (test control)." } });
      }
      if (fail.mode === "server") return json(500, { error: { type: "api_error", message: "The stand-in failed (test control)." } });
      if (fail.mode === "lose") {
        // Stripe does the work and keeps the answer for the idempotency key, but the answer never arrives.
        const res = this.stripeRoute(method, u.pathname, params);
        if (key) this.stripe.idempotency.set(key, { fingerprint: `${u.pathname}?${body}`, ...res });
        throw new Error("The connection to the stand-in was lost before its answer arrived (test control).");
      }
    }
    if (key) {
      const seen = this.stripe.idempotency.get(key);
      const fingerprint = `${u.pathname}?${body}`;
      if (seen) {
        if (seen.fingerprint !== fingerprint) {
          return json(400, { error: { type: "idempotency_error", message: "Keys for idempotent requests can only be used with the same parameters they were first used with." } });
        }
        return json(seen.status, seen.body);
      }
      const res = this.stripeRoute(method, u.pathname, params);
      this.stripe.idempotency.set(key, { fingerprint, ...res });
      return json(res.status, res.body);
    }
    const res = this.stripeRoute(method, u.pathname, params);
    return json(res.status, res.body);
  }

  stripeRoute(method, path, p) {
    let m;
    if (method === "POST" && path === "/v1/checkout/sessions") return this.createSession(p);
    if (method === "GET" && (m = /^\/v1\/checkout\/sessions\/([^/]+)$/.exec(path))) {
      const s = this.stripe.sessions.get(decodeURIComponent(m[1]));
      return s ? ok(this.sessionView(s)) : stripeError(404, "invalid_request_error", "resource_missing", "No such checkout.session");
    }
    if (method === "POST" && path === "/v1/refunds") return this.refund(p);
    if (method === "POST" && path === "/v1/billing_portal/sessions") {
      if (!p.customer || !this.stripe.customers.has(p.customer)) return stripeError(400, "invalid_request_error", "resource_missing", "No such customer.", "customer");
      return ok({ id: `bps_${hex(12)}`, object: "billing_portal.session", customer: p.customer, livemode: false,
        return_url: p.return_url || null, url: `${this.pages}/stripe/billing/${p.customer}` });
    }
    if (method === "GET" && (m = /^\/v1\/payment_intents\/([^/]+)$/.exec(path))) return this.intentView(decodeURIComponent(m[1]), p);
    if (method === "POST" && path === "/v1/customers") {
      const c = { id: `cus_${hex(7)}`, object: "customer", name: p.name || null, email: p.email || null, metadata: p.metadata || {}, livemode: false };
      this.stripe.customers.set(c.id, c);
      return ok(c);
    }
    if (method === "GET" && path === "/v1/invoice_payments") {
      // As in the API reference: a list of invoice_payment objects, filtered by invoice and status.
      const data = [...this.stripe.invoicePayments.values()].filter((x) => (!p.invoice || x.invoice === p.invoice) && (!p.status || x.status === p.status));
      return ok({ object: "list", url: "/v1/invoice_payments", has_more: false, data: clone(data) });
    }
    if (method === "POST" && path === "/v1/invoices") return this.createInvoice(p);
    if (method === "POST" && path === "/v1/invoiceitems") return this.createInvoiceItem(p);
    if (method === "POST" && (m = /^\/v1\/invoices\/([^/]+)\/finalize$/.exec(path))) return this.finalizeInvoice(decodeURIComponent(m[1]));
    if (method === "POST" && (m = /^\/v1\/invoices\/([^/]+)\/send$/.exec(path))) {
      const inv = this.stripe.invoices.get(decodeURIComponent(m[1]));
      if (!inv || inv.status !== "open") return stripeError(400, "invalid_request_error", "invoice_not_open", "Only open invoices can be sent.");
      // Stripe sends no email for a test-mode invoice; this stand-in sends nothing at all. It counts each send.
      this.stripe.invoiceSends.set(inv.id, (this.stripe.invoiceSends.get(inv.id) || 0) + 1);
      this.emitStripe("invoice.sent", inv);
      return ok(inv);
    }
    return stripeError(404, "invalid_request_error", null, `Unrecognized request URL (${method}: ${path}).`);
  }

  createSession(p) {
    // Stripe's 2026-09-30 API removed payment_method_types from Checkout Session creation.
    if (p.payment_method_types !== undefined) {
      return stripeError(400, "invalid_request_error", "parameter_unknown", "Received unknown parameter: payment_method_types", "payment_method_types");
    }
    if (p.mode !== "payment" && p.mode !== "subscription") return stripeError(400, "invalid_request_error", "parameter_invalid", "This stand-in makes payment and subscription sessions only.", "mode");
    const items = p.line_items;
    const item = Array.isArray(items) && items.length === 1 ? items[0] : null;
    const pd = item && item.price_data;
    if (!pd || !/^\d+$/.test(String(pd.unit_amount)) || !/^[a-z]{3}$/.test(String(pd.currency)) || !pd.product_data || !pd.product_data.name) {
      return stripeError(400, "invalid_request_error", "parameter_missing", "Each line item needs price_data with a currency, a whole unit_amount and a product name.", "line_items");
    }
    // Subscriptions (Mentor's plans, docs/32): a recurring price is required, and nothing else may be recurring.
    if (p.mode === "subscription" && !(pd.recurring && ["day", "week", "month", "year"].includes(pd.recurring.interval))) {
      return stripeError(400, "invalid_request_error", "parameter_missing", "A subscription needs price_data[recurring][interval].", "line_items");
    }
    if (p.mode === "payment" && pd.recurring) {
      return stripeError(400, "invalid_request_error", "parameter_invalid", "A payment session can't have a recurring price.", "line_items");
    }
    if (String(item.quantity) !== "1") return stripeError(400, "invalid_request_error", "parameter_invalid", "Quantity 1 only here.", "line_items[0][quantity]");
    if (!p.success_url) return stripeError(400, "invalid_request_error", "parameter_missing", "Missing required param: success_url.", "success_url");
    const now = this.seconds();
    const exp = p.expires_at === undefined ? now + 86400 : Number(p.expires_at);
    if (!(exp >= now + 1800 && exp <= now + 86400)) {
      return stripeError(400, "invalid_request_error", "parameter_invalid", "expires_at must be between 30 minutes and 24 hours from now.", "expires_at");
    }
    if (p.client_reference_id && String(p.client_reference_id).length > 200) {
      return stripeError(400, "invalid_request_error", "parameter_invalid", "client_reference_id is too long.", "client_reference_id");
    }
    const amount = Number(pd.unit_amount);
    const s = { id: `cs_test_${hex(24)}`, object: "checkout.session", mode: p.mode, status: "open", payment_status: "unpaid",
      amount_subtotal: amount, amount_total: amount, currency: pd.currency, client_reference_id: p.client_reference_id || null,
      metadata: p.metadata || {}, livemode: false, expires_at: exp, created: now, success_url: p.success_url,
      cancel_url: p.cancel_url || null, submit_type: p.submit_type || null, payment_intent: null, customer_details: null,
      _product: { name: pd.product_data.name, description: pd.product_data.description || "" },
      _intent: p.payment_intent_data || {}, _subscription: p.subscription_data || {}, _interval: pd.recurring ? pd.recurring.interval : null,
      subscription: null, customer: null };
    this.stripe.sessions.set(s.id, s);
    return ok(this.sessionView(s));
  }

  /**
   * The payer completes a subscription checkout (Mentor's plans, docs/32). Returns the events Stripe would send, without
   * sending them, so a test can deliver them in any order, twice, or not at all.
   */
  subscribeStripe(sessionId) {
    const s = this.stripe.sessions.get(sessionId);
    if (!s || s.mode !== "subscription" || s.status !== "open") throw new Error("no open subscription session");
    const now = this.seconds();
    const c = { id: `cus_${hex(7)}`, object: "customer", name: "Avery Example", email: "payer@example.com", metadata: {}, livemode: false };
    this.stripe.customers.set(c.id, c);
    const sub = { id: `sub_${hex(14)}`, object: "subscription", customer: c.id, status: "active", cancel_at_period_end: false,
      metadata: clone(s._subscription.metadata || {}), livemode: false, created: now,
      items: { object: "list", data: [{ id: `si_${hex(10)}`, current_period_start: now, current_period_end: now + 30 * 86400,
        price: { currency: s.currency, unit_amount: s.amount_total, recurring: { interval: s._interval } } }] } };
    this.stripe.subscriptions = this.stripe.subscriptions || new Map();
    this.stripe.subscriptions.set(sub.id, sub);
    Object.assign(s, { status: "complete", payment_status: "paid", subscription: sub.id, customer: c.id });
    return { session: this.sessionView(s), subscription: clone(sub),
      completed: this.stripeEvent("checkout.session.completed", this.sessionView(s)),
      created: this.stripeEvent("customer.subscription.created", sub) };
  }

  /** A Stripe event object (not sent), at an optional time: for subscription lifecycle tests. */
  stripeEvent(type, object, created = this.seconds()) {
    return { id: `evt_${hex(12)}`, object: "event", api_version: VERSION, created, livemode: false, type, data: { object: clone(object) } };
  }

  sessionView(s) {
    const { _product, _intent, _subscription, _interval, ...out } = s;
    return { ...clone(out), url: s.status === "open" ? `${this.pages}/stripe/pay/${s.id}` : null };
  }

  /** Test control: change what Stripe will report for a session (to test that mismatches are caught). */
  tamperSession(id, fields) {
    Object.assign(this.stripe.sessions.get(id), fields);
  }

  chargeFor(pi) {
    const fee = Math.round(pi.amount * 0.03) + 30; // illustrative, not Stripe's pricing
    const bt = { id: `txn_${hex(12)}`, object: "balance_transaction", amount: pi.amount, fee, net: pi.amount - fee,
      currency: pi.currency, exchange_rate: null, status: "pending" };
    const ch = { id: `ch_${hex(12)}`, object: "charge", amount: pi.amount, amount_refunded: 0, refunded: false, currency: pi.currency,
      payment_intent: pi.id, balance_transaction: bt.id, status: "succeeded", livemode: false, _bt: bt };
    this.stripe.charges.set(ch.id, ch);
    pi.latest_charge = ch.id;
    pi.status = "succeeded";
  }

  chargeView(ch, expandBt = false) {
    const { _bt, ...out } = ch;
    return { ...clone(out), balance_transaction: expandBt ? clone(_bt) : _bt.id };
  }

  /** Test control: the buyer completes the payment page. outcome: paid, or delayed (a method that settles later). */
  payStripe(sessionId, { email = "payer@example.com", name = "Avery Example", outcome = "paid" } = {}) {
    const s = this.stripe.sessions.get(sessionId);
    if (!s || s.status !== "open") throw new Error("This test payment page is no longer open.");
    if (s.expires_at <= this.seconds()) {
      this.expireStripe(sessionId);
      throw new Error("This test payment page has expired.");
    }
    const pi = { id: `pi_${hex(12)}`, object: "payment_intent", amount: s.amount_total, currency: s.currency, status: "processing",
      latest_charge: null, metadata: s._intent.metadata || {}, description: s._intent.description || null, livemode: false };
    this.stripe.intents.set(pi.id, pi);
    Object.assign(s, { status: "complete", payment_intent: pi.id, customer_details: { email, name },
      payment_status: outcome === "paid" ? "paid" : "unpaid" });
    if (outcome === "paid") this.chargeFor(pi);
    this.emitStripe("checkout.session.completed", this.sessionView(s));
    return s;
  }

  /** Test control: a delayed payment method settles, or fails. */
  settleStripe(sessionId, success = true) {
    const s = this.stripe.sessions.get(sessionId);
    const pi = this.stripe.intents.get(s.payment_intent);
    if (success) {
      this.chargeFor(pi);
      s.payment_status = "paid";
      this.emitStripe("checkout.session.async_payment_succeeded", this.sessionView(s));
    } else {
      pi.status = "requires_payment_method";
      this.emitStripe("checkout.session.async_payment_failed", this.sessionView(s));
    }
  }

  expireStripe(sessionId) {
    const s = this.stripe.sessions.get(sessionId);
    if (s.status !== "open") return;
    s.status = "expired";
    this.emitStripe("checkout.session.expired", this.sessionView(s));
  }

  intentView(id, p) {
    const pi = this.stripe.intents.get(id);
    if (!pi) return stripeError(404, "invalid_request_error", "resource_missing", "No such payment_intent");
    const expand = [].concat(p.expand || []);
    const out = clone(pi);
    if (pi.latest_charge && (expand.includes("latest_charge") || expand.includes("latest_charge.balance_transaction"))) {
      out.latest_charge = this.chargeView(this.stripe.charges.get(pi.latest_charge), expand.includes("latest_charge.balance_transaction"));
    }
    return ok(out);
  }

  refund(p) {
    const pi = this.stripe.intents.get(p.payment_intent);
    const ch = pi && this.stripe.charges.get(pi.latest_charge);
    if (!ch) return stripeError(400, "invalid_request_error", "resource_missing", "No such payment_intent, or it has no charge.");
    const left = ch.amount - ch.amount_refunded;
    const amount = p.amount === undefined ? left : Number(p.amount);
    if (left <= 0) return stripeError(400, "invalid_request_error", "charge_already_refunded", "This charge has already been refunded.");
    if (!Number.isInteger(amount) || amount <= 0 || amount > left) {
      return stripeError(400, "invalid_request_error", "amount_too_large", "The refund is more than what remains on the charge.");
    }
    if (p.reason && !["duplicate", "fraudulent", "requested_by_customer"].includes(p.reason)) {
      return stripeError(400, "invalid_request_error", "parameter_invalid", "Invalid reason.", "reason");
    }
    ch.amount_refunded += amount;
    ch.refunded = ch.amount_refunded >= ch.amount;
    const re = { id: `re_${hex(12)}`, object: "refund", amount, currency: ch.currency, payment_intent: pi.id, charge: ch.id,
      status: "succeeded", reason: p.reason || null, metadata: p.metadata || {} };
    this.stripe.refunds.set(re.id, re);
    this.emitStripe("charge.refunded", this.chargeView(ch));
    return ok(re);
  }

  /** Test control: a card dispute opens (outcome null) or closes (won or lost). */
  disputeStripe(paymentIntent, outcome = null) {
    const pi = this.stripe.intents.get(paymentIntent);
    const dispute = { id: `dp_${hex(12)}`, object: "dispute", charge: pi.latest_charge, payment_intent: pi.id, amount: pi.amount,
      currency: pi.currency, status: outcome || "needs_response", livemode: false };
    this.emitStripe(outcome ? "charge.dispute.closed" : "charge.dispute.created", dispute);
  }

  createInvoice(p) {
    if (!this.stripe.customers.has(p.customer)) return stripeError(400, "invalid_request_error", "resource_missing", "No such customer.", "customer");
    if (p.collection_method !== "send_invoice" || !/^\d+$/.test(String(p.days_until_due || ""))) {
      return stripeError(400, "invalid_request_error", "parameter_missing", "send_invoice needs days_until_due.", "days_until_due");
    }
    const inv = { id: `in_${hex(12)}`, object: "invoice", customer: p.customer, collection_method: p.collection_method,
      days_until_due: Number(p.days_until_due), status: "draft", amount_due: 0, amount_paid: 0, currency: "usd",
      metadata: p.metadata || {}, description: p.description || null, lines: [], livemode: false, hosted_invoice_url: null, number: null };
    this.stripe.invoices.set(inv.id, inv);
    return ok(clone(inv));
  }

  createInvoiceItem(p) {
    const inv = this.stripe.invoices.get(p.invoice);
    if (!inv || inv.status !== "draft") return stripeError(400, "invalid_request_error", "invoice_not_editable", "The invoice is not a draft.", "invoice");
    if (p.customer !== inv.customer) return stripeError(400, "invalid_request_error", "parameter_invalid", "The customer does not match the invoice.", "customer");
    if (!/^\d+$/.test(String(p.amount)) || !/^[a-z]{3}$/.test(String(p.currency))) {
      return stripeError(400, "invalid_request_error", "parameter_invalid", "amount and currency are required.", "amount");
    }
    inv.lines.push({ amount: Number(p.amount), currency: p.currency, description: p.description || "" });
    inv.amount_due += Number(p.amount);
    inv.currency = p.currency;
    return ok({ id: `ii_${hex(12)}`, object: "invoiceitem", amount: Number(p.amount), currency: p.currency, invoice: inv.id });
  }

  finalizeInvoice(id) {
    const inv = this.stripe.invoices.get(id);
    if (!inv || inv.status !== "draft") return stripeError(400, "invalid_request_error", "invoice_not_editable", "Only draft invoices can be finalized.");
    Object.assign(inv, { status: "open", number: `TEST-${upper(3)}`, hosted_invoice_url: `${this.pages}/stripe/invoice/${inv.id}` });
    this.emitStripe("invoice.finalized", inv);
    return ok(clone(inv));
  }

  /**
   * Test control (Round 2 revised review, Dec 15, 2026): the next Stripe request whose path ends with `suffix` goes wrong.
   * "refuse": a 400 and nothing done; "server": a 500 and nothing done; "lose": the work is done but the answer is lost.
   */
  failNextStripe(suffix, mode) {
    this.stripe.failNext = { suffix, mode };
  }

  /** Test control: the institution or sponsor pays the invoice on its page. */
  payInvoice(id) {
    const inv = this.stripe.invoices.get(id);
    if (!inv || inv.status !== "open") throw new Error("This test invoice is not open.");
    Object.assign(inv, { status: "paid", amount_paid: inv.amount_due });
    // The invoice is paid through a PaymentIntent with a charge and its fee, linked by an invoice payment.
    const pi = { id: `pi_${hex(12)}`, object: "payment_intent", amount: inv.amount_due, currency: inv.currency, status: "processing",
      latest_charge: null, metadata: {}, description: null, livemode: false };
    this.stripe.intents.set(pi.id, pi);
    this.chargeFor(pi);
    const inpay = { id: `inpay_${hex(12)}`, object: "invoice_payment", amount_paid: inv.amount_due, amount_requested: inv.amount_due,
      currency: inv.currency, invoice: inv.id, is_default: true, livemode: false, payment: { type: "payment_intent", payment_intent: pi.id },
      status: "paid" };
    this.stripe.invoicePayments.set(inpay.id, inpay);
    this.emitStripe("invoice.paid", inv);
    return inv;
  }

  emitStripe(type, object) {
    const event = { id: `evt_${hex(12)}`, object: "event", api_version: VERSION, created: this.seconds(), livemode: false, type,
      data: { object: clone(object) } };
    return this.enqueue("stripe", event);
  }

  stripeSignature(raw, { t = this.seconds(), secret = this.secrets.webhookSecret } = {}) {
    return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex")}`;
  }

  async sendStripe(event, { raw = JSON.stringify(event, null, 2), signature = null } = {}) {
    const res = await this.academy(new Request(`${this.webhookOrigin}/api/academy/payments/stripe/webhook`, { method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8", "Stripe-Signature": signature || this.stripeSignature(raw) }, body: raw }));
    const out = { provider: "stripe", type: event.type, id: event.id, status: res.status, body: await res.json().catch(() => null) };
    this.delivered.push(out);
    return out;
  }

  // ---------------------------------------------------------------------------------------------- PayPal
  async paypalRequest(method, u, headers, body) {
    this.paypal.requests.push({ method, path: u.pathname, requestId: headers.get("PayPal-Request-Id"), prefer: headers.get("Prefer"), body });
    if (method === "POST" && u.pathname === "/v1/oauth2/token") {
      const basic = `Basic ${Buffer.from(`${this.secrets.paypalId}:${this.secrets.paypalSecret}`).toString("base64")}`;
      if (headers.get("Authorization") !== basic || body !== "grant_type=client_credentials") {
        return json(401, { error: "invalid_client", error_description: "Client Authentication failed" });
      }
      const token = `TEST-${hex(24)}`;
      this.paypal.tokens.add(token);
      return json(200, { access_token: token, token_type: "Bearer", expires_in: 32400 });
    }
    const auth = headers.get("Authorization") || "";
    if (!auth.startsWith("Bearer ") || !this.paypal.tokens.has(auth.slice(7))) {
      return json(401, { name: "AUTHENTICATION_FAILURE", message: "Authentication failed." });
    }
    const requestId = method === "POST" ? headers.get("PayPal-Request-Id") : null;
    const key = requestId ? `${u.pathname}|${requestId}` : null;
    if (key && this.paypal.idempotency.has(key)) {
      const seen = this.paypal.idempotency.get(key);
      return json(seen.status, seen.body);
    }
    const res = this.paypalRoute(method, u.pathname, body, headers);
    if (key && res.status < 500) this.paypal.idempotency.set(key, res);
    return json(res.status, res.body);
  }

  paypalRoute(method, path, body, headers) {
    let m;
    const parse = () => {
      try {
        return body ? JSON.parse(body) : {};
      } catch {
        return null;
      }
    };
    if (method === "POST" && path === "/v2/checkout/orders") return this.createOrder(parse());
    if (method === "GET" && (m = /^\/v2\/checkout\/orders\/([^/]+)$/.exec(path))) {
      const o = this.paypal.orders.get(decodeURIComponent(m[1]));
      return o ? ok(this.orderView(o)) : paypalError(404, "RESOURCE_NOT_FOUND", "INVALID_RESOURCE_ID", "The specified resource does not exist.");
    }
    if (method === "POST" && (m = /^\/v2\/checkout\/orders\/([^/]+)\/capture$/.exec(path))) {
      return this.capture(decodeURIComponent(m[1]), /return=representation/.test(headers.get("Prefer") || ""));
    }
    if (method === "POST" && path === "/v1/notifications/verify-webhook-signature") return this.verify(body);
    if (method === "POST" && (m = /^\/v2\/payments\/captures\/([^/]+)\/refund$/.exec(path))) return this.refundCapture(decodeURIComponent(m[1]), parse() || {});
    return paypalError(404, "RESOURCE_NOT_FOUND", null, `No ${method} ${path} here.`);
  }

  createOrder(p) {
    const unit = p && Array.isArray(p.purchase_units) ? p.purchase_units[0] : null;
    const exp = p && p.payment_source && p.payment_source.paypal && p.payment_source.paypal.experience_context;
    if (!p || p.intent !== "CAPTURE" || !unit || !unit.amount || !/^\d+\.\d{2}$/.test(String(unit.amount.value))
      || !/^[A-Z]{3}$/.test(String(unit.amount.currency_code)) || !exp || !exp.return_url || !exp.cancel_url) {
      return paypalError(400, "INVALID_REQUEST", "MISSING_REQUIRED_PARAMETER", "Request is not well-formed, syntactically incorrect, or violates schema.");
    }
    if ((unit.custom_id && unit.custom_id.length > 255) || (unit.invoice_id && unit.invoice_id.length > 127)) {
      return paypalError(400, "INVALID_REQUEST", "INVALID_STRING_LENGTH", "A field is too long.");
    }
    const o = { id: upper(9), status: "PAYER_ACTION_REQUIRED", intent: "CAPTURE", experience: clone(exp), payer: null, capture: null,
      purchase_units: [{ reference_id: unit.reference_id || "default", amount: clone(unit.amount), custom_id: unit.custom_id,
        invoice_id: unit.invoice_id, description: String(unit.description || "").slice(0, 127) }] };
    this.paypal.orders.set(o.id, o);
    return ok({ id: o.id, status: o.status, links: [{ href: `${PAYPAL}/v2/checkout/orders/${o.id}`, rel: "self", method: "GET" },
      { href: `${this.pages}/paypal/approve/${o.id}`, rel: "payer-action", method: "GET" }] });
  }

  orderView(o) {
    const unit = { ...clone(o.purchase_units[0]) };
    if (o.capture) unit.payments = { captures: [clone(o.capture)] };
    const out = { id: o.id, status: o.status, intent: o.intent, purchase_units: [unit],
      links: [{ href: `${PAYPAL}/v2/checkout/orders/${o.id}`, rel: "self", method: "GET" }] };
    if (o.payer) out.payer = clone(o.payer);
    return out;
  }

  /** Test control: the buyer approves the payment on PayPal's page. */
  approvePayPal(orderId, { email = "payer@example.com", given = "Avery", surname = "Example" } = {}) {
    const o = this.paypal.orders.get(orderId);
    if (!o || o.status !== "PAYER_ACTION_REQUIRED") throw new Error("This test PayPal order is not waiting for approval.");
    o.status = "APPROVED";
    o.payer = { email_address: email, name: { given_name: given, surname }, payer_id: `TEST${upper(5)}` };
    this.emitPayPal("CHECKOUT.ORDER.APPROVED", this.orderView(o));
    return o;
  }

  capture(id, representation) {
    const o = this.paypal.orders.get(id);
    if (!o) return paypalError(404, "RESOURCE_NOT_FOUND", "INVALID_RESOURCE_ID", "The specified resource does not exist.");
    if (o.status === "COMPLETED") return paypalError(422, "UNPROCESSABLE_ENTITY", "ORDER_ALREADY_CAPTURED", "Order already captured.");
    if (o.status !== "APPROVED") return paypalError(422, "UNPROCESSABLE_ENTITY", "ORDER_NOT_APPROVED", "Payer has not yet approved the Order for payment.");
    const unit = o.purchase_units[0];
    const cents = toCents(unit.amount.value);
    const fee = Math.round(cents * 0.035) + 49; // illustrative, not PayPal's pricing
    const cur = unit.amount.currency_code;
    const status = o.nextCapture || "COMPLETED";
    o.capture = { id: upper(9), status, amount: clone(unit.amount), final_capture: true, custom_id: unit.custom_id,
      invoice_id: unit.invoice_id, seller_receivable_breakdown: { gross_amount: clone(unit.amount),
        paypal_fee: { currency_code: cur, value: dec(fee) }, net_amount: { currency_code: cur, value: dec(cents - fee) } },
      supplementary_data: { related_ids: { order_id: o.id } } };
    o.status = "COMPLETED";
    this.paypal.captures.set(o.capture.id, { order: o, refunded: 0 });
    this.emitPayPal(status === "COMPLETED" ? "PAYMENT.CAPTURE.COMPLETED" : status === "PENDING" ? "PAYMENT.CAPTURE.PENDING"
      : "PAYMENT.CAPTURE.DENIED", o.capture);
    return representation ? ok(this.orderView(o)) : ok({ id: o.id, status: o.status, links: this.orderView(o).links });
  }

  refundCapture(captureId, p) {
    const c = this.paypal.captures.get(captureId);
    if (!c || c.order.capture.status !== "COMPLETED") return paypalError(404, "RESOURCE_NOT_FOUND", "INVALID_RESOURCE_ID", "No such capture.");
    const total = toCents(c.order.capture.amount.value);
    const amount = p.amount ? toCents(p.amount.value) : total - c.refunded;
    if (!(amount > 0 && amount <= total - c.refunded)) {
      return paypalError(422, "UNPROCESSABLE_ENTITY", "REFUND_AMOUNT_EXCEEDED", "The refund is more than what remains on the capture.");
    }
    c.refunded += amount;
    const refund = { id: upper(9), status: "COMPLETED", amount: { value: dec(amount), currency_code: c.order.capture.amount.currency_code },
      invoice_id: p.invoice_id, links: [{ href: `${PAYPAL}/v2/payments/refunds/${captureId}`, rel: "self", method: "GET" },
        { href: `${PAYPAL}/v2/payments/captures/${captureId}`, rel: "up", method: "GET" }] };
    this.emitPayPal("PAYMENT.CAPTURE.REFUNDED", refund);
    return ok(refund);
  }

  /** Test control: a PayPal dispute opens (outcome null) or is resolved (won or lost, for the seller). */
  disputePayPal(captureId, outcome = null) {
    const resource = { dispute_id: `PP-D-${upper(4)}`, status: outcome ? "RESOLVED" : "OPEN",
      disputed_transactions: [{ seller_transaction_id: captureId }] };
    if (outcome) resource.dispute_outcome = { outcome_code: outcome === "lost" ? "RESOLVED_BUYER_FAVOUR" : "RESOLVED_SELLER_FAVOUR" };
    this.emitPayPal(outcome ? "CUSTOMER.DISPUTE.RESOLVED" : "CUSTOMER.DISPUTE.CREATED", resource);
  }

  emitPayPal(type, resource) {
    const event = { id: `WH-${upper(8)}`, event_version: "1.0", create_time: this.clock().toISOString(), event_type: type,
      resource_type: type.startsWith("CUSTOMER.DISPUTE") ? "dispute" : type.includes("REFUND") ? "refund" : type.startsWith("CHECKOUT") ? "checkout-order" : "capture",
      resource: clone(resource) };
    return this.enqueue("paypal", event);
  }

  /**
   * The verification PayPal does for the postback (/v1/notifications/verify-webhook-signature): here, the transmission
   * must be one this stand-in sent and webhook_event must be the exact text it sent (PayPal's documentation: the event
   * body as received, never re-serialized).
   */
  verify(body) {
    let parsed;
    try {
      parsed = JSON.parse(body);
    } catch {
      return paypalError(400, "INVALID_REQUEST", "MALFORMED_REQUEST_JSON", "The request JSON is not well formed.");
    }
    const sent = this.paypal.sent.get(parsed.transmission_id);
    const marker = '"webhook_event":';
    const at = body.indexOf(marker);
    const rawEvent = at >= 0 ? body.slice(at + marker.length, body.lastIndexOf("}")) : null;
    const h = sent ? sent.headers : {};
    const good = Boolean(sent) && parsed.webhook_id === this.secrets.webhookId && parsed.auth_algo === h["PAYPAL-AUTH-ALGO"]
      && parsed.cert_url === h["PAYPAL-CERT-URL"] && parsed.transmission_sig === h["PAYPAL-TRANSMISSION-SIG"]
      && parsed.transmission_time === h["PAYPAL-TRANSMISSION-TIME"] && rawEvent === sent.raw;
    return ok({ verification_status: good ? "SUCCESS" : "FAILURE" });
  }

  async sendPayPal(event, { raw = JSON.stringify(event, null, 1), tamper = null } = {}) {
    const headers = { "PAYPAL-AUTH-ALGO": "SHA256withRSA", "PAYPAL-CERT-URL": `${PAYPAL}/v1/notifications/certs/CERT-LOCAL-TEST`,
      "PAYPAL-TRANSMISSION-ID": randomUUID(), "PAYPAL-TRANSMISSION-SIG": randomBytes(48).toString("base64"),
      "PAYPAL-TRANSMISSION-TIME": this.clock().toISOString() };
    this.paypal.sent.set(headers["PAYPAL-TRANSMISSION-ID"], { headers, raw });
    const res = await this.academy(new Request(`${this.webhookOrigin}/api/academy/payments/paypal/webhook`, { method: "POST",
      headers: { "Content-Type": "application/json", ...headers }, body: tamper ? tamper(raw) : raw }));
    const out = { provider: "paypal", type: event.event_type, id: event.id, status: res.status, body: await res.json().catch(() => null) };
    this.delivered.push(out);
    return out;
  }

  // ---------------------------------------------------------------------------------------------- delivery
  enqueue(provider, event) {
    this.queue.push({ provider, event });
    if (this.autoDeliver && this.academy) {
      setTimeout(() => this.flush().catch((e) => console.error("test provider delivery failed:", e)), 40);
    }
    return event;
  }

  /** Sends every queued event to the Academy, in order (a real provider sends them shortly after they happen). */
  async flush() {
    const out = [];
    while (this.queue.length) {
      const { provider, event } = this.queue.shift();
      out.push(await (provider === "stripe" ? this.sendStripe(event) : this.sendPayPal(event)));
    }
    return out;
  }

  // ---------------------------------------------------------------------------------------------- pages (local server)
  /** The stand-in payment pages, served by tools/academy_server.mjs under /_test-provider/. */
  async page(method, path, form = {}) {
    let m;
    if ((m = /^\/stripe\/pay\/([A-Za-z0-9_]+)$/.exec(path))) {
      const s = this.stripe.sessions.get(m[1]);
      if (!s) return html(404, "Not found", "<p>No test payment page has this address.</p>");
      if (method === "POST") {
        if (form.action === "cancel" || s.status !== "open") return redirect(s.status === "complete" ? s.success_url : s.cancel_url || s.success_url);
        this.payStripe(s.id, { email: form.email || "payer@example.com", name: form.name || "Avery Example",
          outcome: form.action === "delayed" ? "delayed" : "paid" });
        if (form.action === "delayed") setTimeout(() => this.settleStripe(s.id, true), 4000);
        return redirect(s.success_url);
      }
      return html(200, "Test payment", `<p class="what">${esc(s._product.name)}</p><p class="amount">${esc(dec(s.amount_total))} ${esc(s.currency.toUpperCase())}</p>
        <p>${esc(s._product.description)}</p>
        ${s.status === "open" ? `<form method="post"><label>Email for the receipt <input name="email" type="email" value="payer@example.com" required></label>
        <label>Name <input name="name" value="Avery Example"></label>
        <p class="small">This stand-in takes no card details. Use only fictional details here.</p>
        <button name="action" value="paid">Pay (test)</button> <button name="action" value="delayed">Pay with a method that settles later (test)</button>
        <button name="action" value="cancel" class="quiet">Cancel and go back</button></form>` : `<p>This page is ${esc(s.status)}.</p>`}`);
    }
    if ((m = /^\/paypal\/approve\/([A-Z0-9]+)$/.exec(path))) {
      const o = this.paypal.orders.get(m[1]);
      if (!o) return html(404, "Not found", "<p>No test PayPal order has this address.</p>");
      const join = (url, q) => `${url}${url.includes("?") ? "&" : "?"}${q}`;
      if (method === "POST") {
        if (form.action === "cancel" || o.status !== "PAYER_ACTION_REQUIRED") return redirect(join(o.experience.cancel_url, `token=${o.id}`));
        this.approvePayPal(o.id, { email: form.email || "payer@example.com" });
        return redirect(join(o.experience.return_url, `token=${o.id}&PayerID=${o.payer.payer_id}`));
      }
      const unit = o.purchase_units[0];
      return html(200, "Test PayPal approval", `<p class="what">${esc(unit.description)}</p><p class="amount">${esc(unit.amount.value)} ${esc(unit.amount.currency_code)}</p>
        ${o.status === "PAYER_ACTION_REQUIRED" ? `<form method="post"><label>PayPal email (fictional) <input name="email" type="email" value="payer@example.com" required></label>
        <p class="small">This stand-in signs in to nothing and takes no details.</p>
        <button name="action" value="approve">Approve the payment (test)</button> <button name="action" value="cancel" class="quiet">Cancel and go back</button></form>`
    : `<p>This order is ${esc(o.status)}.</p>`}`);
    }
    if ((m = /^\/stripe\/invoice\/([A-Za-z0-9_]+)$/.exec(path))) {
      const inv = this.stripe.invoices.get(m[1]);
      if (!inv) return html(404, "Not found", "<p>No test invoice has this address.</p>");
      if (method === "POST" && inv.status === "open") this.payInvoice(inv.id);
      const lines = inv.lines.map((l) => `<li>${esc(l.description)}: ${esc(dec(l.amount))} ${esc(l.currency.toUpperCase())}</li>`).join("");
      return html(200, `Test invoice ${esc(inv.number || "")}`, `<ul>${lines}</ul><p class="amount">${esc(dec(inv.amount_due))} ${esc(inv.currency.toUpperCase())}, due in ${inv.days_until_due} days</p>
        <p>Status: <strong>${esc(inv.status)}</strong></p>${inv.status === "open" ? `<form method="post"><button>Pay this invoice (test)</button></form>` : ""}`);
    }
    return html(404, "Not found", "<p>Not found.</p>");
  }
}

/** Where a stand-in page's forms may send the browser back to: the site's own origin (connect), and the usual preview. */
const FORM_TARGETS = new Set(["http://127.0.0.1:4173", "http://localhost:4173"]);

function redirect(location) {
  return { status: 303, headers: { Location: location }, body: "" };
}

function html(status, title, inner) {
  return { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store",
    "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${[...FORM_TARGETS].join(" ")}; base-uri 'none'; frame-ancestors 'none'` },
  body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${title} (test stand-in)</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:34rem;margin:2rem auto;padding:0 1rem;color:#0b1b33}
.banner{background:#fff4d6;border:1px solid #e0b84c;padding:.6rem .9rem;border-radius:6px}.amount{font-size:1.6rem;font-weight:700}
label{display:block;margin:.6rem 0}input{display:block;width:100%;padding:.45rem;font:inherit}button{font:inherit;padding:.55rem .9rem;margin:.3rem .3rem 0 0}
.quiet{background:none;border:1px solid #889}.small{font-size:.9rem;color:#445}</style></head><body>
<p class="banner"><strong>Test stand-in, not Stripe or PayPal.</strong> AUTONUITY Academy's private prototype on this computer. No real payment can be made here.</p>
<h1>${title}</h1>${inner}</body></html>` };
}
