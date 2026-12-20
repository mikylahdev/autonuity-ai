/**
 * AUTONUITY Mentor: Show Me How, the local render worker and private file store (founder directive "Mentor: Show Me
 * How", Dec 18, 2026; docs/36). Runs beside the local Academy server only (tools/academy_server.mjs --tutorial-test)
 * and in the tests. Nothing here is deployed, and nothing leaves this computer: Cloudflare Workers can't run a video
 * renderer, so production needs a separate render service, which is the founder's decision (docs/36, 36.6).
 *
 * The loop: take a queued job (worker/academy/tutorials.js claimJob, which builds the render manifest), draw it with
 * the native renderer (tools/tutorial_render.swift, compiled once into tools/.cache/), renew the lease with each
 * progress report, stop at once if the learner cancels, then hand the file and its probe to completeJob, which checks
 * it, stores it privately and settles the video allowance once. A crash or a timeout is retried up to max_attempts.
 */
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT } from "./academy_local.mjs";

const SOURCE = join(ROOT, "tools", "tutorial_render.swift");
const BIN = join(ROOT, "tools", ".cache", "tutorial_render");
const FONTS = join(ROOT, "static", "fonts");
const KEY = /^tutorials\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/(video\.mp4|captions\.vtt)$/;

/** A private folder standing in for Cloudflare R2: files readable by this Mac's user only, keys checked. */
export function localStore(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = (key) => {
    if (!KEY.test(key)) throw new Error(`bad store key: ${key}`);
    return join(dir, key);
  };
  return {
    dir,
    async put(key, bytes) {
      const p = path(key);
      mkdirSync(dirname(p), { recursive: true, mode: 0o700 });
      writeFileSync(p, bytes, { mode: 0o600 });
    },
    async get(key) {
      const p = path(key);
      return existsSync(p) ? { bytes: new Uint8Array(readFileSync(p)) } : null;
    },
    async delete(key) {
      rmSync(path(key), { force: true });
    },
  };
}

/** The renderer binary, compiled from its source when missing or older than the source. */
export function ensureRenderer() {
  if (existsSync(BIN) && statSync(BIN).mtimeMs >= statSync(SOURCE).mtimeMs) return BIN;
  mkdirSync(dirname(BIN), { recursive: true });
  const r = spawnSync("swiftc", ["-O", SOURCE, "-o", BIN], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`could not compile the renderer: ${(r.stderr || "").slice(0, 400)}`);
  return BIN;
}

export function probe(file) {
  const r = spawnSync(ensureRenderer(), ["probe", file], { encoding: "utf8" });
  return JSON.parse(r.stdout || "{}");
}

function render(manifestPath, out, { timeoutMs, onProgress, stills }) {
  return new Promise((resolve) => {
    const args = ["render", manifestPath, out, FONTS, ...(stills ? ["--stills", stills] : [])];
    const child = spawn(ensureRenderer(), args, { stdio: ["ignore", "pipe", "pipe"] });
    let result = null;
    let err = "";
    let buffered = "";
    let stopped = null;
    const timer = setTimeout(() => { stopped = "timeout"; child.kill("SIGKILL"); }, timeoutMs);
    child.stdout.on("data", async (d) => {
      buffered += d.toString();
      const lines = buffered.split("\n");
      buffered = lines.pop();
      for (const line of lines) {
        if (line.startsWith("progress ")) {
          const keep = await onProgress(Number(line.slice(9)));
          if (keep === false && !stopped) { stopped = "canceled"; child.kill("SIGKILL"); }
        } else if (line.startsWith("result ")) result = JSON.parse(line.slice(7));
      }
    });
    child.stderr.on("data", (d) => { err += d.toString(); });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, result, stopped, error: err.slice(0, 400) });
    });
  });
}

/** One pass: takes one job, if any, and runs it to its end. Returns what happened, for the tests and the log. */
export async function runOnce(env, workerId, { stillsDir = null } = {}) {
  const T = await import(pathToFileURL(join(ROOT, "worker", "academy", "tutorials.js")).href);
  const job = await T.claimJob(env, workerId);
  if (!job) return { outcome: "idle" };
  const limits = T.videoLimits(env);
  const tmp = mkdtempSync(join(tmpdir(), "autonuity-render-"));
  chmodSync(tmp, 0o700);
  const started = Date.now();
  try {
    const manifestPath = join(tmp, "manifest.json");
    const out = join(tmp, "video.mp4");
    writeFileSync(manifestPath, JSON.stringify(job.manifest), { mode: 0o600 });
    if (!(await T.heartbeat(env, job.id, workerId, { state: "rendering", progress: 10 }))) return { outcome: "canceled", id: job.id };
    let last = 0;
    const r = await render(manifestPath, out, {
      timeoutMs: limits.render_timeout_seconds * 1000,
      stills: stillsDir,
      onProgress: async (pct) => {
        if (Date.now() - last < 500 && pct < 99) return true;
        last = Date.now();
        return T.heartbeat(env, job.id, workerId, { state: "rendering", progress: 10 + pct * 0.88 });
      },
    });
    const renderMs = Date.now() - started;
    if (r.stopped === "canceled") return { outcome: "canceled", id: job.id };
    if (r.code !== 0 || !r.result || !existsSync(out)) {
      const code = r.stopped === "timeout" ? "render-timeout" : "render-crash";
      return { outcome: await T.failJob(env, job.id, workerId, code, { retry: true, renderMs }), id: job.id, error: r.error };
    }
    const done = await T.completeJob(env, job.id, workerId, { video: new Uint8Array(readFileSync(out)), probe: probe(out),
      report: r.result, renderMs });
    return { ...done, id: job.id, renderMs };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** The background loop for the local server: a job at a time, and the retention sweep every ten minutes. */
export function startWorker(env, { workerId = "local-1", intervalMs = 1500, log = console.log } = {}) {
  let running = true;
  let lastSweep = 0;
  (async () => {
    const T = await import(pathToFileURL(join(ROOT, "worker", "academy", "tutorials.js")).href);
    while (running) {
      try {
        if (Date.now() - lastSweep > 600000) {
          lastSweep = Date.now();
          const n = await T.sweepExpired(env, new Date());
          if (n) log(`Tutorial retention: ${n} expired tutorial(s) erased.`);
        }
        const r = await runOnce(env, workerId);
        if (r.outcome !== "idle") log(`Tutorial job ${r.id}: ${r.outcome}${r.renderMs ? ` in ${r.renderMs} ms` : ""}`);
        else await new Promise((res) => setTimeout(res, intervalMs));
      } catch (e) {
        log(`Tutorial worker error: ${String(e && e.message ? e.message : e).slice(0, 200)}`);
        await new Promise((res) => setTimeout(res, intervalMs * 4));
      }
    }
  })();
  return { stop() { running = false; } };
}
