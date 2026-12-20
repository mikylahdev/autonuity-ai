/**
 * AUTONUITY Academy, local prototype: runs the production Academy code (worker/academy/) on this computer with
 * stand-ins for Cloudflare's D1 database (Node's built-in SQLite) and rate limiter. Used by the local server
 * (tools/academy_server.mjs), the owner's tool (tools/academy_admin.mjs) and the tests (tools/academy-tests/).
 * Nothing here is deployed. Nothing is sent anywhere: certificate emails are written to data/outbox/.
 */
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const DATA = join(ROOT, "data");

// Cloudflare's bundler imports JSON files without an import attribute; Node needs one. This hook lets the Worker's
// own code (import BANK from "./bank.json") run unchanged.
registerHooks({
  load(url, context, nextLoad) {
    if (url.startsWith("file:") && url.endsWith(".json") && !(context.importAttributes && context.importAttributes.type)) {
      return { format: "module", source: `export default ${readFileSync(fileURLToPath(url), "utf8")};`, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const clean = (v) => (v === undefined ? null : typeof v === "boolean" ? (v ? 1 : 0) : v);

class Statement {
  constructor(db, sql, params = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }

  bind(...params) {
    return new Statement(this.db, this.sql, params.map(clean));
  }

  prepared() {
    return this.db.sqlite.prepare(this.sql);
  }

  async first(column) {
    const row = this.prepared().get(...this.params);
    if (!row) return null;
    return column ? row[column] : { ...row };
  }

  async all() {
    return { success: true, results: this.prepared().all(...this.params).map((r) => ({ ...r })), meta: {} };
  }

  async run() {
    return this.runSync();
  }

  runSync() {
    const info = this.prepared().run(...this.params);
    return { success: true, results: [], meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
  }
}

/** The parts of Cloudflare D1's API the Academy uses: prepare/bind/first/all/run, and batch as one transaction. */
export class LocalD1 {
  constructor(path) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.sqlite = new DatabaseSync(path);
    if (path !== ":memory:") chmodSync(path, 0o600);
    this.sqlite.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;");
    const schema = readFileSync(join(ROOT, "worker", "migrations", "0002_academy.sql"), "utf8");
    this.sqlite.exec(schema);
    // A local database made before certificates kept their own issue date: add it, then renew the immutability trigger.
    const cols = this.sqlite.prepare("PRAGMA table_info(academy_credentials)").all().map((c) => c.name);
    if (!cols.includes("issued_on")) {
      this.sqlite.exec(`ALTER TABLE academy_credentials ADD COLUMN issued_on TEXT;
        UPDATE academy_credentials SET issued_on = substr(issued_at, 1, 10) WHERE issued_on IS NULL;
        DROP TRIGGER IF EXISTS academy_credentials_immutable;`);
      this.sqlite.exec(schema);
    }
    // Enrolment fees, payments, places and sponsorship (founder directive of Dec 10, 2026).
    this.sqlite.exec(readFileSync(join(ROOT, "worker", "migrations", "0003_academy_payments.sql"), "utf8"));
    // Repairs after the private review of Dec 14, 2026: new columns and tables only (docs/25).
    this.migrate(readFileSync(join(ROOT, "worker", "migrations", "0004_academy_audit_repairs.sql"), "utf8"));
    this.migrate(readFileSync(join(ROOT, "worker", "migrations", "0005_round_2_revised.sql"), "utf8"));
    // The 2027 implementation (docs/28): workshop requests, and household passes in test mode. New tables and columns only.
    this.migrate(readFileSync(join(ROOT, "worker", "migrations", "0006_2027_implementation.sql"), "utf8"));
    // Workshop seats at /unlock (Launch Playbook, Dec 16, 2026): new tables only.
    this.migrate(readFileSync(join(ROOT, "worker", "migrations", "0007_workshop_unlock.sql"), "utf8"));
    this.sqlite.exec(readFileSync(join(ROOT, "worker", "migrations", "0008_mentor_usage.sql"), "utf8"));
    // Mentor: Show Me How (docs/36): tutorial sessions, render jobs, video allocations and feedback. New tables only.
    this.sqlite.exec(readFileSync(join(ROOT, "worker", "migrations", "0009_mentor_tutorials.sql"), "utf8"));
    // Mentor on the Claude API (docs/39): the model and estimated cost of each provider call. New columns only.
    this.migrate(readFileSync(join(ROOT, "worker", "migrations", "0010_mentor_claude.sql"), "utf8"));
  }

  /** Runs a migration that may add columns: SQLite has no "ADD COLUMN IF NOT EXISTS", so each one is checked first. */
  migrate(sql) {
    const statements = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").split(";").map((x) => x.trim()).filter(Boolean);
    for (const st of statements) {
      const m = /^ALTER TABLE (\w+) ADD COLUMN (\w+)/i.exec(st);
      if (m && this.sqlite.prepare(`PRAGMA table_info(${m[1]})`).all().some((c) => c.name === m[2])) continue;
      this.sqlite.exec(`${st};`);
    }
  }

  prepare(sql) {
    return new Statement(this, sql);
  }

  async batch(statements) {
    this.sqlite.exec("BEGIN IMMEDIATE");
    try {
      const results = statements.map((s) => s.runSync());
      this.sqlite.exec("COMMIT");
      return results;
    } catch (e) {
      this.sqlite.exec("ROLLBACK");
      throw e;
    }
  }

  close() {
    this.sqlite.close();
  }
}

/** Cloudflare's rate limiter, approximately: `limit` calls per key per `period` seconds. */
export function memoryLimiter(limit = 5, period = 60, now = () => Date.now()) {
  const hits = new Map();
  return {
    async limit({ key }) {
      const t = now();
      const recent = (hits.get(key) || []).filter((x) => t - x < period * 1000);
      recent.push(t);
      hits.set(key, recent);
      return { success: recent.length <= limit };
    },
  };
}

/** This computer's own secret for the local prototype (data/academy-secret, readable only by this Mac's user). */
export function localSecret() {
  const path = join(DATA, "academy-secret");
  if (!existsSync(path)) {
    mkdirSync(DATA, { recursive: true, mode: 0o700 });
    writeFileSync(path, randomBytes(32).toString("hex"), { mode: 0o600 });
  }
  return readFileSync(path, "utf8").trim();
}

/**
 * The Worker's environment for the local prototype.
 * options: dbPath (default data/academy.sqlite3, or ":memory:"), origin, outbox (folder, or false to keep messages in
 * memory), clock (a function returning a Date), limiter, secret, commerce ("off" or "test": enrolment fees, which
 * otherwise follow content/pricing.json, never "live" here), providers (stand-ins for Stripe and PayPal:
 * tools/test_providers.mjs, which also supplies the test credentials).
 */
export function localEnv(options = {}) {
  const db = options.db || new LocalD1(options.dbPath || join(DATA, "academy.sqlite3"));
  const outbox = options.outbox === undefined ? join(DATA, "outbox") : options.outbox;
  const sent = [];
  const env = {
    ACADEMY_LOCAL: "1",
    SITE_PHASE: "private",
    ACADEMY_DB: db,
    ACADEMY_LIMITER: options.limiter || memoryLimiter(),
    ACADEMY_KEY: options.secret || localSecret(),
    ACADEMY_ORIGIN: options.origin || "http://127.0.0.1:4173",
    ACADEMY_FROM: "AUTONUITY Academy <hello@autonuity.ai>",
    ACADEMY_ASSET: async (path) => new Uint8Array(await readFile(join(ROOT, "static", path.replace(/^\/static\//, "")))),
    ACADEMY_OUTBOX: async (id, message, pdf) => {
      sent.push({ id, message, pdf });
      if (!outbox) return;
      mkdirSync(outbox, { recursive: true, mode: 0o700 });
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      writeFileSync(join(outbox, `${stamp}-${id}.eml`), message, { mode: 0o600 });
      if (pdf) writeFileSync(join(outbox, `${stamp}-${id}.pdf`), pdf, { mode: 0o600 });
    },
  };
  if (options.clock) env.ACADEMY_CLOCK = options.clock;
  if (options.commerce) env.ACADEMY_COMMERCE = options.commerce;
  // Household offers enabled for test payments on this computer only (docs/28, 28.7): an id list, never in production.
  const testOffers = options.testOffers ?? process.env.ACADEMY_TEST_OFFERS;
  if (testOffers) env.ACADEMY_TEST_OFFERS = String(testOffers);
  // A later month of the founder's 2027 roadmap, previewed by the tests only: never read from the shell, so the local
  // preview always presents the month the site was built for (content/catalogue.json, schedule).
  if (options.month) env.ACADEMY_TEST_MONTH = String(options.month);
  if (options.providers) options.providers.attach(env);
  return { env, db, sent };
}

/** The Academy's request handler (worker/academy/api.js), loaded after the JSON hook above. */
export async function academyModule() {
  return import(pathToFileURL(join(ROOT, "worker", "academy", "api.js")).href);
}

export async function ownerModule() {
  return import(pathToFileURL(join(ROOT, "worker", "academy", "owner.js")).href);
}

/** The owner's payment functions (worker/academy/payments_owner.js). */
export async function paymentsOwnerModule() {
  return import(pathToFileURL(join(ROOT, "worker", "academy", "payments_owner.js")).href);
}
