/**
 * AUTONUITY: workshop requests, the owner's tool (workshop.enquiry.v1; docs/28, docs/contracts/). Run it in Terminal on
 * this computer: no web page can read saved requests, and the website has no address that lists them.
 *
 *   node tools/enquiries_admin.mjs <command> [--db PATH]
 *
 * Commands
 *   list                        One line per request: reference, date (Toronto time), page, offer and version,
 *                               organization, and where its hand-over to the Headquarters stands
 *   show <AUT-REF>              One request in full, exactly as the Headquarters would receive it
 *   conflicts                   Keys that arrived again with different details: kept for you to check, never merged
 *   export [--out FILE] [--all] The requests not yet handed over (blocked, pending or failed; --all: every saved one),
 *                               as a JSON file you carry to the Headquarters by hand. Requests kept apart as possible
 *                               spam are left out. The file is readable by this Mac's user only.
 *
 * The database is the local prototype's, data/academy.sqlite3, unless --db names another. This tool only reads it:
 * nothing in it changes, and nothing is sent anywhere. The Headquarters is not connected to this computer.
 */
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DATA } from "./academy_local.mjs";

const argv = process.argv.slice(2);
const option = (name, fallback = null) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : fallback;
};
const flag = (name) => argv.includes(`--${name}`);
const [command, subject] = argv.filter((a, i) => !a.startsWith("--") && !(i > 0 && ["--db", "--out"].includes(argv[i - 1])));
const path = option("db", join(DATA, "academy.sqlite3"));

let db;
try {
  db = new DatabaseSync(path, { readOnly: true });
  db.prepare("SELECT 1 FROM workshop_enquiries LIMIT 1").all();
} catch {
  console.error(`No workshop requests at ${path} yet: the local prototype makes the table the first time it starts with this code.`);
  process.exit(1);
}

const toronto = (iso) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit",
  day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso)).replace(",", "");
const WAITING = ["blocked", "pending", "failed"];

function rows(where = "", params = []) {
  return db.prepare(`SELECT * FROM workshop_enquiries ${where} ORDER BY created_at, id`).all(...params);
}

switch (command) {
  case "list": {
    const all = rows();
    if (!all.length) console.log("No workshop requests yet.");
    for (const r of all) {
      const p = JSON.parse(r.payload);
      const marks = [r.mode === "local" ? "local" : "", r.state === "flagged" ? "possible spam" : ""].filter(Boolean).join(", ");
      console.log(`${r.reference}  ${toronto(r.created_at)}  ${r.route}  ${r.offer_id}@${r.offer_version}  ${p.organization.name}`
        + `  [${r.sync_state}${r.hq_reference ? ` ${r.hq_reference}` : ""}]${marks ? `  (${marks})` : ""}`);
    }
    const counts = {};
    for (const r of all) counts[r.sync_state] = (counts[r.sync_state] || 0) + 1;
    if (all.length) console.log(`\n${all.length} request(s): ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(", ")}.`);
    break;
  }
  case "show": {
    const [r] = rows("WHERE reference = ?", [String(subject || "").toUpperCase()]);
    if (!r) {
      console.error(`No request ${subject || "(give a reference, such as AUT-ABCD-EFGH)"}.`);
      process.exit(1);
    }
    console.log(`${r.reference}: ${r.state}, ${r.mode}; hand-over ${r.sync_state} after ${r.sync_attempts} attempt(s)`
      + `${r.sync_error ? ` (${r.sync_error})` : ""}${r.hq_reference ? `; Headquarters reference ${r.hq_reference}` : ""}`);
    console.log(JSON.stringify(JSON.parse(r.payload), null, 2));
    break;
  }
  case "conflicts": {
    const list = db.prepare(`SELECT c.*, e.reference FROM workshop_enquiry_conflicts c JOIN workshop_enquiries e ON e.id = c.enquiry_id
      ORDER BY c.created_at`).all();
    if (!list.length) console.log("No conflicting requests.");
    for (const c of list) console.log(`${c.reference}  ${toronto(c.created_at)}  a second version with different details`
      + `${c.resolved_at ? " (resolved)" : ""}\n${JSON.stringify(JSON.parse(c.payload), null, 2)}`);
    break;
  }
  case "export": {
    const chosen = flag("all") ? rows("WHERE state = 'saved'")
      : rows(`WHERE state = 'saved' AND sync_state IN (${WAITING.map(() => "?").join(", ")})`, WAITING);
    const stamp = new Date().toISOString();
    const out = option("out", join(DATA, "enquiries-export", `workshop-enquiries-${stamp.replace(/[:.]/g, "-")}.json`));
    const file = {
      contract: "workshop.enquiry.v1",
      exported_at: stamp,
      count: chosen.length,
      note: "Each payload is exactly what the website stored. Import by idempotency key, so a repeat is a duplicate; "
        + "an unsubscribe the receiving system already holds always wins over marketing_consent. Nothing here is "
        + "marked as handed over: confirm in the Headquarters first.",
      enquiries: chosen.map((r) => ({ reference: r.reference, mode: r.mode, sync_state: r.sync_state, payload: JSON.parse(r.payload) })),
    };
    mkdirSync(dirname(out), { recursive: true, mode: 0o700 });
    writeFileSync(out, `${JSON.stringify(file, null, 1)}\n`, { mode: 0o600 });
    chmodSync(out, 0o600);
    console.log(`${chosen.length} request(s) written to ${out} (readable by this Mac's user only). Nothing was sent.`);
    break;
  }
  default:
    console.log("Commands: list | show <AUT-REF> | conflicts | export [--out FILE] [--all]   (options: --db PATH)");
    process.exit(command ? 1 : 0);
}
