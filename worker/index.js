/**
 * AUTONUITY public website: the Worker in front of the static site.
 *
 * Cloudflare serves every page, image, stylesheet and script directly from the uploaded static files; those
 * requests never reach this code and cost nothing. Only paths under /api/ and the retired addresses run here
 * (wrangler.jsonc: assets.run_worker_first): the form endpoint, workshop requests (worker/enquiries.js, docs/28), the
 * early interest registry's unsubscribe page, AUTONUITY Academy's records (worker/academy/, docs/19), and the retired
 * addresses (worker/retired.json, docs/28), which answer with their status and a page saying what changed and where to
 * go. The Academy and workshop requests answer 503 until the founder authorizes the public launch (SITE_PHASE
 * "public"): no learner data or request is collected and no email is sent before then.
 *
 * This Worker cannot read the private Headquarters: wrangler.jsonc gives it only an email binding locked to the
 * company inbox, a rate limiter, the registry's own database and the static files, and tools/deploy.py refuses any
 * other binding. It can reach the Headquarters in one way only, once the founder connects it (the secrets
 * HQ_ENQUIRY_URL and HQ_ENQUIRY_SECRET, unset today): worker/enquiries_hq.js posts each saved workshop request to that
 * one address, signed, and keeps nothing from the answer but a reference and a state.
 */
import { ENQUIRY_PATH, handleEnquiry } from "./enquiries.js";
import { hqConfigured, syncPending } from "./enquiries_hq.js";
import { handleForm } from "./forms.js";
import { handleUnsubscribe, UNSUBSCRIBE_PATH } from "./registry.js";
import { json, respond } from "./shared.js";
import RETIRED from "./retired.json";

const FORM_PATH = /^\/api\/forms\/([a-z0-9][a-z0-9-]{0,39})\/?$/;

/** The retired route for a path: the prefix itself or anything below it (/summit, /summit/, /summit/interest/). */
export function retiredRoute(pathname) {
  for (const route of RETIRED.routes || []) {
    if (pathname === route.prefix || pathname.startsWith(`${route.prefix}/`)) return route;
  }
  return null;
}

/**
 * The environment workshop requests get: the website's own database and rate limiter. The local prototype's flag is
 * removed here, so no setting or secret can switch production into local mode.
 */
export function enquiryEnv(env) {
  const { ENQUIRY_LOCAL, ENQUIRY_CLOCK, ...rest } = env; // eslint-disable-line no-unused-vars
  return { ...rest, ENQUIRY_DB: env.REGISTRY, ENQUIRY_LIMITER: env.FORM_RATE_LIMITER };
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    const match = FORM_PATH.exec(pathname);
    if (match) {
      if (request.method === "POST") return handleForm(request, env, match[1]);
      return respond("Method not allowed", 405, { Allow: "POST", "Content-Type": "text/plain; charset=utf-8" });
    }
    if (pathname === UNSUBSCRIBE_PATH || pathname === `${UNSUBSCRIBE_PATH}/`) return handleUnsubscribe(request, env);
    if (pathname === ENQUIRY_PATH || pathname === `${ENQUIRY_PATH}/`) return handleEnquiry(request, enquiryEnv(env), ctx);
    if (pathname === "/api/academy" || pathname.startsWith("/api/academy/")) {
      // Loaded only for Academy requests. Its tables live in the website's own database (academy_*), its keys and
      // links are signed with the registry's secret (separate purposes, separate prefixes), and it shares the rate
      // limiter under its own counter names. It has no other binding and cannot reach the Headquarters.
      const { handleAcademy } = await import("./academy/api.js");
      // Mentor's AI provider and the local flags never come from Cloudflare's settings (mentor.js, docs/32).
      // MENTOR_CLAUDE_CLIENT and WORKSHOP_LEGACY_TEST are test-only too (docs/39, docs/41).
      const { MENTOR_PROVIDER, ACADEMY_LOCAL, MENTOR_CLAUDE_CLIENT, WORKSHOP_LEGACY_TEST, ...cloud } = env; // eslint-disable-line no-unused-vars
      return handleAcademy(request, { ...cloud, ACADEMY_DB: env.REGISTRY, ACADEMY_LIMITER: env.FORM_RATE_LIMITER,
        ACADEMY_KEY: env.UNSUBSCRIBE_KEY });
    }
    if (pathname === "/api" || pathname.startsWith("/api/")) return json(404, { ok: false, message: "Not found." });
    const retired = retiredRoute(pathname);
    if (retired) {
      // 410 Gone (docs/28): the Global Summit's pages were retired and nothing replaces them honestly, so they are
      // neither redirected nor shown. Every method gets the same answer; HEAD gets it without the page.
      const body = request.method === "HEAD" ? null : RETIRED.pages[retired.page].html;
      return new Response(body, { status: retired.status, headers: RETIRED.headers });
    }
    // Not expected (only /api/* is routed here), but if it happens the request is for a static file.
    return env.ASSETS.fetch(request);
  },

  /**
   * Later attempts to hand saved workshop requests to the Headquarters (docs/28). Nothing calls this today: it runs
   * only if a cron trigger is added to wrangler.jsonc (a live job, which needs the founder's approval) and the
   * connection is configured. A request's own save never waits for it.
   */
  async scheduled(event, env, ctx) {
    const e = enquiryEnv(env);
    if (e.SITE_PHASE !== "public" || !hqConfigured(e)) return;
    ctx.waitUntil(syncPending(e, e.ENQUIRY_DB, new Date()).catch((error) => console.error(`enquiry sync failed: ${error && error.name}`)));
  },
};
