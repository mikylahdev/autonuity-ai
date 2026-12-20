/**
 * AUTONUITY Academy: the platform owner's tool. Run it in Terminal on this computer; no web page can do any of this.
 *
 *   node tools/academy_admin.mjs <command> [options]
 *
 * Commands
 *   institutions                         List institutions, their status and their size
 *   approve <INS-REF> [--label TEXT]      Mark an institution verified (after checking it is real) and print a one-time
 *                                        invitation for its first administrator
 *   invite <INS-REF> [--role admin|facilitator] [--label TEXT]
 *                                        Print a further invitation, for example when the first expired unused
 *   suspend <INS-REF> | close <INS-REF> | reinstate <INS-REF>
 *   revoke <NSA-ID> --reason TEXT        Revoke a credential; the reason is shown publicly on the verification page
 *   correct <NSA-ID> --name TEXT [--reason TEXT]
 *                                        Correct the name on a credential: a new credential replaces it. The reason
 *                                        is public too: never put personal details in a reason
 *   report                               Aggregate counts only (no names, no targets)
 *   audit [--institution INS-REF] [--limit N]
 *   privacy                              Privacy requests received (no personal information is shown)
 *   purge                                Apply the retention periods in content/academy/academy.json
 *   seed-demo                            Add fictional institutions for exploring the portal on this computer
 *   export-hq                            Write the export a person carries to the HQ, to data/hq-export/
 *
 * Fees, payments and places (docs/20-autonuity-academy-payments.md). On this computer they work with the test
 * stand-ins for Stripe and PayPal inside the local prototype, which must be running (python3 serve.py)
 *   orders [--kind enrolment|institution|sponsorship] [--status S] [--attention]
 *   order <ORD-REF>                      One order, its payment events and the places it paid for
 *   eligibility <ORD-REF> --type school|postsecondary|company|retirement|library|public|community|other [--not-eligible]
 *                                        Record that a person checked what kind of institution asked (docs/27): the
 *                                        school rates apply only to a verified school
 *   quote <ORD-REF> --per-student 8.00 | --school-rate
 *                                        A written quotation, once eligibility is checked: a price per learner, or a
 *                                        verified school's published rate; the customer gets it as a summary
 *   link <ORD-REF> --institution <INS-REF>
 *                                        Connect an institution's order, and its places, to its workspace
 *   invoice <ORD-REF> [--send]           A Stripe invoice for a quoted institution or a sponsorship: draft, then
 *                                        finalized; --send (after you confirm) sends it once, and retries reuse it
 *   record-payment <ORD-REF> --via bank|wise --amount 5000.00 --reference TEXT [--fee 0.00]
 *                                        A transfer that has arrived (check the bank or Wise account first)
 *   refund <ORD-REF> [--amount 10.00] [--reason requested_by_customer|duplicate|fraudulent] [--manual]
 *   reconcile                            Fetch Stripe's fees for paid card payments and invoices
 *   payments-report                      Money by mode and currency: gross, fees, refunds, chargebacks, net
 *   applications [--status pending|approved|declined|used|expired|withdrawn|all]
 *   approve-application <APP-REF> [--pool <PLC-REF>] | decline-application <APP-REF>
 *   pools | sponsorships
 *   grant --places N [--institution <INS-REF>] [--programme ID] [--note TEXT]
 *                                        Places the organization funds itself
 *   allocate <PLC-REF> --institution <INS-REF> --places N
 *   codes <PLC-REF> --count N [--programme ID] [--days N]
 *                                        Sponsored place codes for individuals, shown once
 *   workshop-code --booking NAME --programme ID --seats N --date YYYY-MM-DD [--offer ID]
 *                                        A workshop booking's private code for /unlock, shown once
 *   workshop-report [--booking NAME]     Seats activated and completed, in aggregate (a record: workshops were retired
 *                                        on Dec 18, 2026, so workshop-code and workshop-renew now refuse; docs/41)
 *   mentor-report                        Mentor's usage, tokens, estimated AI cost and spending limits (docs/39)
 *   mentor-pause [--reason TEXT] | mentor-resume
 *                                        The emergency stop: no Claude call while paused (nothing is counted)
 *   mentor-export-hq [--out DIR]         Mentor's usage and cost for the HQ, counts only (carry it by hand)
 *   workshop-renew --booking NAME        Renews the booking's group services for 12 months
 *   revoke-pool <PLC-REF>
 *
 * Options
 *   --db PATH   The database (default data/academy.sqlite3, the local prototype's)
 *   --academy-port N
 *               The local prototype's Academy port, where the test stand-ins for Stripe and PayPal answer (default:
 *               the ACADEMY_PORT environment variable, else 4175, as serve.py uses)
 *   --yes       Skip the confirmation question for revoke, correct, close, purge, record-payment, refund and revoke-pool
 *
 * The production database is Cloudflare D1. Running these commands against it needs a way to reach D1 that the
 * founder has not chosen yet (docs/19-autonuity-academy.md, founder decisions).
 */
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createInterface } from "node:readline/promises";
import { DATA, LocalD1, localEnv, localSecret, ownerModule, paymentsOwnerModule, ROOT } from "./academy_local.mjs";
import { relayProviders } from "./test_providers.mjs";

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const option = (name, fallback = null) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : fallback;
};
const VALUED = new Set(["--db", "--label", "--role", "--reason", "--name", "--institution", "--limit", "--kind", "--status", "--decision",
  "--per-student", "--via", "--amount", "--reference", "--fee", "--pool", "--places", "--programme", "--note", "--count", "--days",
  "--booking", "--seats", "--date", "--offer"]);
const positional = argv.filter((a, i) => !a.startsWith("--") && !(i > 0 && VALUED.has(argv[i - 1])));
const [command, target] = positional;

function usage(code = 0) {
  const text = `AUTONUITY Academy owner's tool

  node tools/academy_admin.mjs institutions
  node tools/academy_admin.mjs approve INS-XXXXXX [--label "Principal"]
  node tools/academy_admin.mjs invite INS-XXXXXX [--role admin|facilitator] [--label TEXT]
  node tools/academy_admin.mjs suspend|close|reinstate INS-XXXXXX
  node tools/academy_admin.mjs revoke NSA-XXXX-XXXX-XXXX --reason "Issued in error"
  node tools/academy_admin.mjs correct NSA-XXXX-XXXX-XXXX --name "Full Name" [--reason TEXT]
  (Reasons appear publicly on the verification page: never include personal details.)
  node tools/academy_admin.mjs report | audit [--institution INS-XXXXXX] [--limit 50] | privacy
  node tools/academy_admin.mjs purge | seed-demo | export-hq

Fees, payments and places (test mode; the local prototype must be running for invoice, refund and reconcile):
  node tools/academy_admin.mjs orders [--kind enrolment|institution|sponsorship] [--status paid] [--attention]
  node tools/academy_admin.mjs order ORD-XXXX-XXXX
  node tools/academy_admin.mjs eligibility ORD-XXXX-XXXX --type school|postsecondary|company|retirement|library|public|community|other [--not-eligible]
  node tools/academy_admin.mjs quote ORD-XXXX-XXXX --per-student 8.00 | --school-rate
  node tools/academy_admin.mjs link ORD-XXXX-XXXX --institution INS-XXXXXX
  node tools/academy_admin.mjs invoice ORD-XXXX-XXXX [--send]
  node tools/academy_admin.mjs record-payment ORD-XXXX-XXXX --via bank|wise --amount 5000.00 --reference TEXT [--fee 0.00]
  (Only the payment's own reference: never a bank account or routing number.)
  node tools/academy_admin.mjs refund ORD-XXXX-XXXX [--amount 10.00] [--reason requested_by_customer|duplicate|fraudulent] [--manual]
  node tools/academy_admin.mjs reconcile | payments-report | pools | sponsorships
  node tools/academy_admin.mjs applications [--status pending|all]
  node tools/academy_admin.mjs approve-application APP-XXXX-XXXX [--pool PLC-XXXX-XXXX] | decline-application APP-XXXX-XXXX
  node tools/academy_admin.mjs review-attempts [--record] | attempt-reviews [--all]
                                       Rescore past final assessments and tasks with today's key; --record holds each
                                       changed one for a decision (nothing stored is changed; docs/25)
  node tools/academy_admin.mjs resolve-attempt ATT-ID --decision kept|not-counted
  node tools/academy_admin.mjs recoveries [--status pending|all]
  node tools/academy_admin.mjs approve-recovery REC-XXXX-XXXX | decline-recovery REC-XXXX-XXXX
                                       A paid learner who lost the key. Check the receipt and the payment first: an
                                       approval emails a one-time code to the receipt's address (docs/25)
  node tools/academy_admin.mjs grant --places 100 [--institution INS-XXXXXX] [--programme ID] [--note TEXT]
  node tools/academy_admin.mjs allocate PLC-XXXX-XXXX --institution INS-XXXXXX --places 30
  node tools/academy_admin.mjs codes PLC-XXXX-XXXX --count 10 [--programme ID] [--days 180]
  node tools/academy_admin.mjs workshop-code --booking "Residence A January" --programme senior --seats 30 --date 2027-01-20 [--offer residence-90]
  node tools/academy_admin.mjs workshop-report [--booking NAME]
  node tools/academy_admin.mjs mentor-report | mentor-pause [--reason TEXT] | mentor-resume | mentor-export-hq [--out DIR]
  node tools/academy_admin.mjs workshop-renew --booking NAME
  node tools/academy_admin.mjs revoke-pool PLC-XXXX-XXXX

Options: --db PATH (default data/academy.sqlite3), --yes (no confirmation question)`;
  (code ? console.error : console.log)(text);
  process.exit(code);
}

async function confirm(question) {
  if (flag("yes")) return true;
  if (!process.stdin.isTTY) {
    console.error("Nothing changed. Add --yes to confirm when not running in a terminal.");
    process.exitCode = 1;
    return false;
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`${question} Type yes to continue: `);
  rl.close();
  if (answer.trim().toLowerCase() === "yes") return true;
  console.log("Nothing changed.");
  process.exitCode = 1;
  return false;
}

function table(rows) {
  if (!rows.length) {
    console.log("(none)");
    return;
  }
  console.table(rows);
}

if (!command || flag("help") || command === "help") usage(command ? 0 : 1);

const owner = await ownerModule();
const fees = await paymentsOwnerModule();
const db = new LocalD1(option("db", join(DATA, "academy.sqlite3")));
const now = new Date();
// The owner's payment functions take the Academy's environment: this database, the outbox for receipts, and the way to
// the test stand-ins for Stripe and PayPal inside the running local prototype.
// The stand-ins answer inside the running prototype: on the Academy port it uses (ACADEMY_PORT, as serve.py; review
// copies run on other ports), never a fixed one (Round 2 revised review, Dec 15, 2026).
const academyPort = String(option("academy-port") || process.env.ACADEMY_PORT || "4175");
if (!/^\d{2,5}$/.test(academyPort)) {
  console.error("--academy-port must be a port number, like 4175.");
  process.exit(1);
}
const { env } = localEnv({ db, providers: relayProviders({ secret: localSecret(), server: `http://127.0.0.1:${academyPort}` }) });
const need = (value, text) => {
  if (value === null || value === undefined || value === "") {
    console.error(text);
    process.exit(1);
  }
  return value;
};
const show = (x) => console.log(JSON.stringify(x, null, 2));

try {
  switch (command) {
    case "institutions":
      table(await owner.institutions(db));
      break;
    case "approve": {
      if (!target) usage(1);
      const r = await owner.approveInstitution(db, target, now, option("label", "Administrator"));
      console.log(`${r.name} (${r.reference}) is verified.`);
      console.log(`One-time administrator invitation: ${r.invite}`);
      console.log(`It expires in ${r.expires_in_days} days and is shown only now. Give it to the institution's contact in person`);
      console.log("or by a channel you have confirmed belongs to the institution, never to an address you have not checked.");
      break;
    }
    case "invite": {
      if (!target) usage(1);
      const r = await owner.inviteFor(db, target, option("role", "admin"), option("label"), now);
      console.log(`${r.role === "admin" ? "Administrator" : "Facilitator"} invitation for ${r.name} (${r.reference}): ${r.invite}`);
      console.log(`It expires in ${r.expires_in_days} days and is shown only now.`);
      break;
    }
    case "suspend":
    case "close":
    case "reinstate": {
      if (!target) usage(1);
      const status = command === "suspend" ? "suspended" : command === "close" ? "closed" : "verified";
      if (command === "close" && !(await confirm(`Close ${target}? Its staff and learners will be signed out and cannot sign in again.`))) break;
      const r = await owner.setInstitutionStatus(db, target, status, now);
      console.log(`${r.reference} is now ${r.status}.`);
      break;
    }
    case "revoke": {
      if (!target) usage(1);
      const reason = option("reason");
      if (!reason) {
        console.error("Give the reason with --reason. Anyone can read it on the verification page, so never include personal details.");
        process.exitCode = 1;
        break;
      }
      if (!(await confirm(`Revoke ${target}? Verification will show it as revoked, with your reason, to anyone. This cannot be undone.`))) break;
      const r = await owner.revokeCredential(db, target.toUpperCase(), reason, now);
      console.log(`${r.id} is revoked.`);
      break;
    }
    case "correct": {
      if (!target) usage(1);
      const name = option("name");
      if (!name) {
        console.error("Give the corrected name with --name.");
        process.exitCode = 1;
        break;
      }
      if (!(await confirm(`Replace ${target} with a new credential in the name "${name}"? The old one will show as superseded${option("reason") ? ", with your reason, to anyone" : ""}.`))) break;
      const r = await owner.correctCredential(db, target.toUpperCase(), name, option("reason"), now);
      console.log(`${r.old} is superseded by ${r.id}. Send the holder the new certificate from the verification page.`);
      break;
    }
    case "report":
      console.log(JSON.stringify(await owner.impactReport(db, now), null, 2));
      break;
    // ---------------------------------------------------------------------------------- Mentor on the Claude API (docs/39)
    case "mentor-report":
    case "mentor-pause":
    case "mentor-resume":
    case "mentor-export-hq": {
      const mentor = await import(pathToFileURL(join(ROOT, "worker", "academy", "mentor.js")).href);
      if (command === "mentor-pause") {
        await mentor.setPaused(db, true, String(option("reason") || "paused by the owner"), now);
        console.log("Mentor is paused: no Claude call is made and nothing is counted. Resume with: mentor-resume");
        console.log("For a server that can't reach this database, set MENTOR_PAUSED=1 in its environment and restart it.");
        break;
      }
      if (command === "mentor-resume") {
        if (!(await confirm("Resume Mentor? It will call Claude again, within its spending limits."))) break;
        await mentor.setPaused(db, false, null, now);
        console.log("Mentor resumed.");
        break;
      }
      const rep = await mentor.report(db, now);
      if (command === "mentor-report") {
        show(rep);
        break;
      }
      const dir = option("out") || join(DATA, "hq-export");
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const path = join(dir, `mentor-usage-${now.toISOString().replace(/[:.]/g, "-")}.json`);
      writeFileSync(path, `${JSON.stringify({ format: "autonuity-mentor-usage/1", ...rep }, null, 2)}\n`, { mode: 0o600 });
      console.log(`Written to ${path} (readable only by this Mac's user): counts, tokens and estimated cost; no question or answer text.`);
      console.log("Carry it to the HQ by hand. Anthropic's own invoice is the record of what was charged.");
      break;
    }
    case "audit":
      table((await owner.auditTrail(db, { institution: option("institution"), limit: Number(option("limit", 50)) }))
        .map((a) => ({ at: a.at, actor: a.actor_type, action: a.action, target: a.target })));
      break;
    case "privacy":
      table(await owner.privacyRequests(db, Number(option("limit", 100))));
      break;
    case "purge": {
      if (!(await confirm("Apply the retention periods now? Expired records are removed or erased and cannot be restored."))) break;
      console.log(JSON.stringify(await owner.purge(db, now), null, 2));
      break;
    }
    case "seed-demo": {
      const made = await owner.seedDemo(db, now);
      if (!made.length) console.log("The fictional institutions already exist. Their keys were shown when they were made.");
      for (const m of made) {
        console.log(`\n${m.name} (${m.reference})`);
        console.log(`  Administrator key: ${m.admin_key}`);
        console.log(`  Facilitator key:   ${m.facilitator_key}`);
        for (const g of m.groups) console.log(`  ${g.name} (${g.programme}): seat codes ${g.seats.join(", ")}`);
      }
      if (made.length) console.log("\nThese keys are shown only now. They work only on this computer's prototype.");
      break;
    }
    case "export-hq": {
      const dir = join(DATA, "hq-export");
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      chmodSync(dir, 0o700);
      const path = join(dir, `academy-export-${now.toISOString().replace(/[:.]/g, "-")}.json`);
      const data = await owner.hqExport(db, now);
      writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
      console.log(`Written to ${path} (readable only by this Mac's user).`);
      console.log(`It holds ${data.credentials.length} credential records without names and ${data.update_subscribers.length} update subscriber address(es).`);
      if (data.commerce) {
        console.log(`Fees and payments (${data.commerce.mode} mode, pricing ${data.commerce.pricing.version}): ${data.commerce.orders.length} order(es) without payers' names or email addresses,`);
        console.log(`${data.commerce.institutional_requests.length} institutional request(s) and ${data.commerce.sponsorships.length} sponsorship(s) with their contacts' details.`);
      }
      console.log("Carry it to the HQ by hand, then delete this copy.");
      console.log("At the HQ, replace the list of update subscribers with this one, never add to it: that is how people who");
      console.log("stopped updates or asked to be deleted come off it. While updates are being sent, carry exports across often enough");
      console.log("that such a request reaches the HQ within 10 business days (docs/19-autonuity-academy.md, 19.12).");
      break;
    }
    // ---------------------------------------------------------------------------------- fees, payments and places
    case "orders":
      table((await fees.ordersList(env, { kind: option("kind"), status: option("status"), attention: flag("attention") }))
        .map((o) => ({ ...o, amount: (o.amount / 100).toFixed(2), refunded_amount: (o.refunded_amount / 100).toFixed(2) })));
      break;
    case "order":
      show(await fees.orderDetail(env, need(target, "Which order? Give its ORD- reference.")));
      break;
    case "eligibility": {
      const r = await fees.checkEligibility(env, now, need(target, "Which order?"), { type: option("type"), eligible: !flag("not-eligible") });
      show(r);
      break;
    }
    case "quote": {
      need(target, "Which order?");
      const r = flag("school-rate") ? await fees.setQuote(env, now, target, null, { schoolRate: true })
        : await fees.setQuote(env, now, target, need(option("per-student"), "Give the price per learner with --per-student, like 8.00, or --school-rate."));
      show(r);
      console.log(r.summary === "outbox" ? "The quotation is in the local outbox (data/outbox/): nothing was emailed."
        : r.summary === "sent" ? "The quotation was emailed to the contact."
          : "No quotation email could be sent: send the quotation to the contact yourself before any invoice.");
      break;
    }
    case "link":
      show(await fees.linkInstitution(env, now, need(target, "Which order?"), need(option("institution"), "Give the institution with --institution INS-XXXXXX.")));
      break;
    case "invoice": {
      need(target, "Which order?");
      const authorized = flag("send") && await confirm(`Ask Stripe to email the invoice for ${target} to its contact? (Stripe sends no email for a test-mode invoice.)`);
      if (flag("send") && !authorized) break;
      const r = await fees.createInvoice(env, now, target, { send: authorized, authorized });
      show(r);
      // Say exactly where the invoice stands (Round 2 revised review): finalized, sent, failed or unclear.
      if (r.state === "sent") console.log(r.existing ? "This invoice was already sent: nothing was sent again." : "The invoice was sent once.");
      else if (r.state === "finalized") console.log("The invoice is finalized and has not been sent. To send it, run this again with --send.");
      else if (r.state === "failed") console.log(`Sending failed: ${r.error}. The same invoice is kept; run this again with --send to retry.`);
      else if (r.state === "attempted") console.log("Stripe's answer didn't arrive, so it isn't known whether the invoice went out. Run this again with --send: the same invoice is used, and it can't be sent twice.");
      break;
    }
    case "record-payment": {
      need(target, "Which order?");
      const via = need(option("via"), "Say how it arrived: --via bank or --via wise.");
      const amount = need(option("amount"), "Give the amount that arrived with --amount, like 5000.00.");
      const ref = need(option("reference"), "Give the transfer's reference with --reference, as the bank or Wise shows it.");
      if (!(await confirm(`Record ${amount} received by ${via} for ${target}? Do this only after checking that it has arrived. The places it pays for are given at once.`))) break;
      show(await fees.recordTransfer(env, now, target, { via, amount, transferReference: ref, fee: option("fee") }));
      break;
    }
    case "refund": {
      need(target, "Which order?");
      const o = await fees.orderDetail(env, target);
      const left = o.amount - o.refunded_amount;
      const amount = option("amount");
      const what = amount ? `${amount} ${o.currency.toUpperCase()}` : `the remaining ${(left / 100).toFixed(2)} ${o.currency.toUpperCase()}`;
      const how = flag("manual") ? "record a refund already made at the bank, Wise or Stripe" : `refund ${what} through ${o.provider}`;
      if (!(await confirm(`${o.mode === "test" ? "[Test] " : ""}${how[0].toUpperCase()}${how.slice(1)} for ${o.reference}? A full refund of an enrolment ends its access. This cannot be undone.`))) break;
      show(await fees.refundOrder(env, now, target, { amount, reason: option("reason", "requested_by_customer"), manual: flag("manual") }));
      break;
    }
    case "reconcile":
      show(await fees.reconcileFees(env, now));
      break;
    case "payments-report":
      show(await fees.paymentsReport(db));
      break;
    case "applications":
      table(await fees.applicationsList(env, { status: option("status", "pending") }));
      break;
    case "approve-application":
      show(await fees.approveApplication(env, now, need(target, "Which application? Give its APP- reference."), { pool: option("pool") }));
      break;
    case "decline-application":
      show(await fees.declineApplication(env, now, need(target, "Which application?")));
      break;
    case "review-attempts": {
      const list = await owner.reviewAttempts(db, now, { record: flag("record") });
      if (!list.length) console.log("No past attempt changes with today's key and scorer.");
      else table(list);
      if (list.length && !flag("record")) console.log("Nothing was recorded. Add --record to hold these for a decision.");
      break;
    }
    case "attempt-reviews":
      table(await owner.attemptReviews(db, { open: !flag("all") }));
      break;
    case "resolve-attempt":
      show(await owner.resolveAttemptReview(db, now, need(target, "Which attempt? Give its ID."), need(option("decision"), "--decision kept|not-counted")));
      break;
    case "recoveries":
      table(await fees.recoveriesList(env, { status: option("status", "pending") }));
      break;
    case "approve-recovery":
      need(target, "Which request? Give its REC- reference.");
      if (!(await confirm(`Send a one-time code for ${target} to the email address on its receipt? Check the receipt and the payment first.`))) break;
      show(await fees.approveRecovery(env, now, target));
      break;
    case "decline-recovery":
      show(await fees.declineRecovery(env, now, need(target, "Which request? Give its REC- reference.")));
      break;
    case "pools":
      table(await fees.poolsList(env, now));
      break;
    case "sponsorships":
      table(await fees.sponsorshipsList(env));
      break;
    case "grant":
      show(await fees.grantPlaces(env, now, { places: need(option("places"), "How many places? --places N"), institution: option("institution"),
        programme: option("programme"), note: option("note") }));
      break;
    case "allocate":
      show(await fees.allocatePlaces(env, now, need(target, "From which pool? Give its PLC- reference."),
        need(option("institution"), "To which institution? --institution INS-XXXXXX"), need(option("places"), "How many places? --places N")));
      break;
    case "codes": {
      const r = await fees.makePlaceCodes(env, now, need(target, "From which pool? Give its PLC- reference."),
        need(option("count"), "How many codes? --count N"), { programme: option("programme"), days: option("days", undefined) });
      console.log(`${r.codes.length} sponsored place code(s) from ${r.pool}${r.programme ? ` for ${r.programme}` : ""}, valid for ${r.expires_in_days} days:`);
      for (const c of r.codes) console.log(`  ${c}`);
      console.log("They are shown only now: each gives one learner a sponsored place. Give them only to the people they are meant for.");
      break;
    }
    case "workshop-code": {
      const r = await fees.issueWorkshopCode(env, now, { booking: need(option("booking"), "Which booking? --booking NAME"),
        programme: need(option("programme"), "Which programme? --programme ID"), seats: need(option("seats"), "How many seats? --seats N"),
        date: need(option("date"), "When is the workshop? --date YYYY-MM-DD"), offer: option("offer") });
      console.log(`Workshop booking ${r.booking}: ${r.seats} ${r.programme} seat(s) from ${r.pool}. Activate by ${r.activate_by}; `
        + `group services until ${r.admin_until}.`);
      console.log(`  ${r.code}`);
      console.log("Shown only now. Print it on this booking's workbooks: each attendee activates one seat at /unlock, at no charge.");
      break;
    }
    case "workshop-report":
      table(await fees.workshopReport(env, now, { booking: option("booking") }));
      break;
    case "workshop-renew":
      show(await fees.renewWorkshop(env, now, need(option("booking"), "Which booking? --booking NAME")));
      break;
    case "revoke-pool":
      need(target, "Which pool?");
      if (!(await confirm(`Stop ${target} from giving further places? Its unused codes stop working; learners already enrolled keep their places.`))) break;
      show(await fees.revokePool(env, now, target));
      break;
    default:
      usage(1);
  }
} catch (e) {
  console.error(e.message || String(e));
  process.exitCode = 1;
} finally {
  db.close();
}
