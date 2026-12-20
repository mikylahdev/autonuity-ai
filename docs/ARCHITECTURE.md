# AUTONUITY architecture

This document describes how the pieces fit together. Everything here is a prototype: nothing is deployed, payments
run in test mode, and Mentor is off unless an API key is provided.

## 1. Build pipeline

`build.py` calls `generator.build.build(mode)`. The generator is plain Python (standard library only):

1. **Load** (`generator/content.py`): every JSON and Markdown file in `content/` declares a status
   (`draft · review · ready · published · archived`). A development build shows drafts, labelled; a production build
   includes only `published` items whose SHA-256 matches a recorded approval in `content/approvals.json`.
2. **Render** (`layout.py`, `pages.py`, `academy.py`, `academy_pages.py`, `pricing.py`, `platform_pages.py`, …): pages
   are pre-rendered HTML; scripts only enhance them, so every page works without JavaScript.
3. **Outputs** (`outputs.py`): sitemap, RSS, the client-side search index, `_headers` (security headers including a
   strict Content Security Policy whose one inline script hash is computed at build time) and `_redirects`.
4. **Generated server data**: the Worker never reads `content/` directly. The build writes what it needs:
   `worker/_schema.json` (form schema), `worker/academy/bank.json` (questions and answer keys, which never reach a
   page), `worker/academy/lessons.json`, `catalogue.json`, `plans.json`, `pricing.json`, `tutorials.json`, and the public
   contracts in `docs/contracts/`.
5. **Checks** (`checks.py`, `check.py`): publication-safety rules run on the rendered output, for example credentials
   and private paths, invented affiliations, prices written with a currency symbol, unverified domains, unsupported
   evidence labels, links to unverified social accounts, CSP violations and accessibility rules (labels, headings,
   target sizes). In development they are warnings; for production most are blocking errors.

```mermaid
flowchart TD
  A[content/] --> L[load + status filter]
  L --> R[render pages]
  R --> O[outputs: sitemap, RSS,<br/>search index, _headers, _redirects]
  R --> K{checks.py}
  K -- dev: warnings --> D[dist/]
  K -- production: any error stops the build --> X[nothing written]
  K -- production: clean --> P[dist-production/]
  L --> W[worker/*.json<br/>generated server data]
```

## 2. Runtime on Cloudflare (prepared, not deployed)

One Worker with Static Assets (`wrangler.jsonc`):

- Static pages in `dist-production/` are served directly by Cloudflare; the Worker is not involved.
- `run_worker_first` sends `/api/*` and retired addresses to `worker/index.js`:
  - `/api/forms/*` → `worker/forms.js` (contact and newsletter; closed while `SITE_PHASE` is `"private"`)
  - registry unsubscribe → `worker/registry.js`
  - workshop requests → `worker/enquiries.js` (retired; every request refused)
  - `/api/academy/*` → `worker/academy/api.js` and its modules
  - retired addresses → 410 Gone with a page that says where to go (`worker/retired.json`)
- Bindings: `ASSETS`, `REGISTRY` (D1), `INBOX` (send_email locked to one destination), `FORM_RATE_LIMITER`.

Locally, `serve.py` plays the Worker's role for the static site and forms, and `tools/academy_server.mjs` runs the
Academy's Worker code in Node.js with an in-memory or SQLite stand-in for D1.

## 3. AUTONUITY Academy server

`worker/academy/` holds the Academy API (around 80 routes). Main ideas:

- **Learner keys instead of accounts.** A key saves progress without a name or an email address. Sessions are
  `HttpOnly; SameSite=Strict` cookies scoped to `/api/academy`, stored as SHA-256 hashes. Adult-only actions on a key
  that holds a learner under 18 need the key typed again within 15 minutes.
- **Scoring on the server.** Answer keys live only in `bank.json` on the server; `scoring.js` scores attempts, and
  certificates are issued only when the programme's conditions are met. Anyone can verify a certificate by its ID.
- **Institutions.** Staff invites, groups, seats, class codes, attestations and reports.
- **Privacy.** Export and deletion of a key's data; proposed retention rules.
- **Payments** (`payments.js`): quote → hosted checkout (Stripe Checkout or PayPal) → signed webhook → enrolment.
  The browser never decides a price.

### Payment flow (test mode)

```mermaid
sequenceDiagram
  participant B as Browser
  participant W as Worker (Academy)
  participant DB as D1
  participant P as Stripe / PayPal (test mode)
  B->>W: POST /payments/quote (programme, route)
  W->>DB: price from server-side pricing.json
  W-->>B: quote
  B->>W: POST /payments/checkout (idempotency key)
  W->>DB: order "pending" (same key resumes the same checkout)
  W->>P: create hosted checkout session
  W-->>B: redirect URL
  B->>P: pays on the provider's own page (no card data on the site)
  P->>W: signed webhook (paid / failed / refunded / disputed)
  W->>W: verify signature, timestamp, test mode
  W->>DB: settle order once; enrol; replay changes nothing
  B->>W: GET /payments/orders/:reference
  W-->>B: state (pending, enrolled, failed)
```

A cancelled checkout leaves the paid lessons locked; a refund closes them while keeping the records. These cases are
covered in `tools/academy-tests/payments.test.mjs`, which runs against local stand-ins for both providers
(`tools/test_providers.mjs`) that verify API keys, idempotency keys and signatures the way the real services document.

## 4. Mentor (AI learning guide)

```mermaid
sequenceDiagram
  participant B as Browser
  participant M as Worker: mentor.js
  participant DB as D1
  participant C as mentor_claude.js
  participant A as Anthropic API
  B->>M: POST /api/academy/mentor/ask {question, request_id, history, level}
  M->>M: signed-in account? question ≤ 1,000 chars? confirmed 18+? rate limit?
  M->>DB: same request_id seen? → return earlier outcome, never ask again
  M->>M: paused, no key, or provider disabled? → 503, nothing counted
  M->>DB: daily request cap (60)
  M->>DB: reserve one unit of the monthly allowance (single atomic INSERT)
  M->>DB: take from the daily/monthly budget (requests, tokens, cost) → pause if reached
  M->>C: question, history (≤ 8 turns, ≤ 12,000 chars), max_tokens 2,000
  C->>A: messages.create (official SDK): cached system prompt,<br/>JSON-schema output, effort low, 25 s timeout, 1 retry
  A-->>C: answer + usage
  C-->>M: status, text, follow-ups, tokens, estimated cost
  M->>DB: count only a complete, substantive answer; otherwise release the reservation
  M-->>B: answer, follow-ups, usage (no text stored anywhere)
```

Design choices visible in the code:

- The SDK is imported lazily, so a copy without `node_modules` still runs everything except Mentor.
- Failures, refusals, partial answers and duplicates never use the learner's allowance.
- Errors are logged by kind and status only, never with the learner's text.
- Tests inject a stand-in provider (`MENTOR_PROVIDER`, local only) or point the real SDK at a local HTTP server with a
  fictional key (`tools/academy-tests/mentor_claude.test.mjs`).

## 5. Approval and deployment gates

- `tools/approve.py` records approvals (content SHA-256 and date) only when a person types the confirmation
  interactively.
- `tools/deploy.py` runs every check, refuses any `wrangler.jsonc` key or binding outside its allowlist, refuses
  routes and custom domains, refuses placeholder account or database IDs, refuses production while the phase is
  `"private"`, and needs a person typing in a terminal.
- `SITE_PHASE` in `wrangler.jsonc` and `"phase"` in `content/site.json` must agree.

## 6. Data contracts

`docs/contracts/` holds the JSON Schemas and fixtures for data shared with a separate back office: the public product
catalogue projection, the plan policy, and `workshop.enquiry.v1` (signed, idempotent, retried server-to-server
hand-off). The fixtures use `example.org` data only, and `tools/academy-tests/enquiries.test.mjs` replays every
scenario.
