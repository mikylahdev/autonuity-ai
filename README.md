# AUTONUITY

**An AI-literacy learning platform: a dependency-free static site generator, a Cloudflare Worker back end, a six-programme Academy and an AI learning guide built on Claude.**

`Status: Prototype · not launched` · private development phase · payments in test mode only

| | |
|---|---|
| Live demo (portfolio copy) | https://mikylah.dev/demos/autonuity/ |
| Case study | https://mikylah.dev/projects/autonuity/ |
| Intended domain | autonuity.ai (not launched) |

---

## Vision

AI agents are moving from making suggestions to taking actions, and most people have had no preparation for
supervising them, questioning them, or spotting the scams they make more convincing. AUTONUITY is planned as an
independent learning platform that helps people of every age, from young children with a guiding adult to older
adults, **understand, question and use autonomous technology thoughtfully**.

Who it is for: families, older adults and caregivers, students, and the schools and organizations that teach them.

The project's own working rules shape the code as much as the product does: no tracking, no third-party scripts,
strict Content Security Policy, every page usable without JavaScript, honest labels on anything that is a draft,
a proposal or a test, and human approval gates in front of every irreversible step.

## Screenshots

Captured from this repository's development build (`python3 serve.py`) with the project's own WebKit capture tool,
`tools/snapshot.swift`. The "Local prototype · not public" banner is part of every development build.

| Home (desktop) | Home (mobile) |
|---|---|
| ![Home page, desktop](docs/screenshots/home-desktop.jpg) | ![Home page, mobile](docs/screenshots/home-mobile.jpg) |

| Academy | Free AI scam readiness check | Mentor (closed in the prototype) |
|---|---|---|
| ![Academy](docs/screenshots/academy-desktop.jpg) | ![Scam readiness check](docs/screenshots/check-desktop.jpg) | ![Mentor](docs/screenshots/mentor-desktop.jpg) |

## Features

| Implemented and working (locally) | Simulated / test mode only | Planned (not built or not enabled) |
|---|---|---|
| Static site generator in Python's standard library: 75 pages in the development build, sitemap, RSS, search index, `_headers` and `_redirects` | **Payments**: Stripe Checkout and PayPal flows run against local stand-ins (`tools/test_providers.mjs`) or sandbox keys; `content/pricing.json` is `"commerce": "test"` and the build refuses test payments for production | Public launch and the custom domain (attached by hand; no route in `wrangler.jsonc`) |
| Publication-safety checks at every build (`generator/checks.py`): credentials, private paths, invented affiliations, prices written with currency symbols, unapproved claims, CSP and accessibility rules | **Mentor** (AI learning guide): fully wired to Claude, but answers only when `ANTHROPIC_API_KEY` is set; it is **off in the demo** and the page says so | Live payments, after professional, tax and refund decisions |
| Content workflow `draft → review → ready → published`, with SHA-256-bound approvals that only a person can record (`tools/approve.py`) | **Forms** (contact, newsletter, registry): implemented in the Worker but **closed** while `SITE_PHASE` is `"private"`; nothing is stored or sent | Cloudflare D1 database creation (placeholder ID in `wrangler.jsonc`) |
| AUTONUITY Academy: six programmes (ages 4 to 65+), lessons, practice, placement check, scored assessments with server-side answer keys, certificates that anyone can verify | **Email**: the local server writes emails to an outbox instead of sending them | Mentor's public opening, with its spending limits approved |
| Academy server API (`worker/academy/`): learner keys without names or emails, sessions, enrolment, progress, attempts, institution portal with seats and groups, privacy export and deletion | **Personalized tutorial videos** ("Show me how"): job queue and limits exist; real rendering is disabled until limits and a budget are set | Rendering of personalized tutorial videos outside local tests |
| Free AI scam readiness check and North Star practice scenarios that work without JavaScript | **Prices and plans**: every amount in `content/` is a proposed sample value for testing, not a published price | Independent review of the curriculum, privacy notice and terms |
| Accessibility and motion controls: Full/Calm/Off ambience, `prefers-reduced-motion`, hidden-tab pause, measured text contrast | **Workshop request hand-off** to a separate back office: contract, signing and retries implemented and tested; not connected | Learner profiles and family account management for the Household plan |
| Cloudflare Worker: retired addresses answer 410 Gone with a helpful page; rate-limited forms; header-injection-safe email | | Newsletter and certificate email providers |

## Architecture

```mermaid
flowchart LR
  subgraph Authoring
    C[content/*.json, *.md<br/>pages, programmes, pricing sample]
    S[static/<br/>CSS, JS, fonts, images, video]
  end
  subgraph Build["Build (Python stdlib)"]
    G[generator/<br/>render + checks.py]
  end
  C --> G
  S --> G
  G -->|python3 build.py| D[dist/ (preview)<br/>dist-production/ (approved only)]
  G -->|generated| WJ[worker/_schema.json<br/>worker/academy/bank.json<br/>docs/contracts/*.public.json]

  subgraph Cloudflare["Cloudflare (prepared, not deployed)"]
    A[Static Assets<br/>pages served directly]
    W[Worker<br/>worker/index.js]
    DB[(D1: registry,<br/>Academy records)]
    E[[send_email binding]]
    RL[[rate limiter]]
  end
  D --> A
  WJ --> W
  Browser((Visitor)) --> A
  Browser -->|/api/*| W
  W --> DB
  W --> E
  W --> RL
  W -->|/api/academy/mentor/ask| AN[Anthropic API<br/>official SDK]
  W -->|/api/academy/payments/*| PAY[Stripe / PayPal<br/>test mode only]
```

More detail, including the Mentor request flow and the payment flow: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Tech stack

| Layer | Technology |
|---|---|
| Site generator | Python 3.9+ standard library only (no pip packages) |
| Front end | Hand-written HTML output, CSS (one design system file), vanilla JavaScript as progressive enhancement; self-hosted variable fonts |
| Back end | Cloudflare Workers (ES modules), Static Assets, D1 (SQLite), Email Sending, Rate Limiting; configured in `wrangler.jsonc` |
| AI | Anthropic Claude through `@anthropic-ai/sdk` 1.23.0 (the only npm dependency) |
| Payments | Stripe Checkout and PayPal (REST, signed webhooks), test mode only |
| Local server | `serve.py` (Python) plus a Node.js Academy server (`tools/academy_server.mjs`) that runs the Worker's code in memory |
| Testing | Python `unittest`; Node test scripts; Worker tests in WebKit (JavaScriptCore) with a simulated Cloudflare; Swift/WebKit page audits on macOS |

## Repository layout

| Path | Contents |
|---|---|
| `build.py`, `serve.py` | Build entry point; local preview server with live rebuild |
| `generator/` | Content loading, page rendering, outputs and `checks.py` (publication-safety rules) |
| `content/` | All copy: site settings, pages, the six Academy programmes (`academy/`; answer keys in `academy/secure/`, never sent to the browser), resources, insights, sample pricing and plans |
| `static/` | `css/site.css` (design system), `js/` (enhancement scripts, Academy and Mentor clients), fonts with their licences, icons, images, background video |
| `worker/` | The Cloudflare Worker: forms, registry, Academy API (`academy/`), Mentor (`academy/mentor.js`, `academy/mentor_claude.js`), payments, D1 migrations |
| `tools/` | Tests, the approval and import tools, deploy checks, Academy local and owner tools, Swift/WebKit audit, contrast and capture tools |
| `docs/contracts/` | JSON Schemas and fixtures for the data the site shares with a separate back office |
| `docs/ARCHITECTURE.md` | Architecture notes and diagrams |
| `wrangler.jsonc` | Cloudflare configuration template (placeholder IDs) |
| `CLAUDE.md` | The standing instructions used when building this project with Claude |

## Getting started

### Requirements

- **Python 3.9 or later.** Nothing to install for the site, the generator or the Python tests.
- **Node.js** (any current LTS) for the Academy's local server and its tests. Run `npm ci` once to install the
  Anthropic SDK (needed only for Mentor and its test).
- **macOS with Swift** (Xcode Command Line Tools) only for the WebKit-based tools: the Worker test runner, page audit,
  contrast and capture tools.

### Build and preview

```bash
python3 build.py              # development build → dist/ (drafts shown and labelled, never indexed)
python3 serve.py              # build, serve http://127.0.0.1:4173 and rebuild on change
python3 serve.py --port 8000  # another port
python3 build.py --check      # list what blocks a public launch; writes nothing
```

`serve.py` starts the Academy's local server when it finds Node.js in `$HOME/.autonuity-website-tools/node/bin`
(see `serve.py`, `NODE_CANDIDATES`). Without it the site still runs and every page can be read; nothing is saved.

A production build (`python3 build.py --production`) is **expected to stop**: content is unapproved, the domain is
not verified, payments are in test mode, and it needs a publication guard list at `private/publication-guard.txt`
(one term per line that must never appear on the site; git-ignored). Those gates are intentional.

### Tests

```bash
# Python (no install)
for t in tools/test_*.py; do python3 "$t"; done

# Worker, in WebKit with a simulated Cloudflare (macOS + Swift)
python3 tools/worker-tests/run.py
python3 tools/worker-tests/run.py --serve   # or open the harness in any browser

# Academy server, Mentor and payments (Node.js; mentor_claude needs `npm ci`)
for t in tools/academy-tests/*.test.mjs; do node "$t"; done
```

Optional macOS checks: `swift tools/audit.swift` (every page at 1440/768/375/320 px), `swift tools/contrast.swift`,
`swift tools/a11y_flows.swift`.

## Configuration

Secrets are never in the repository. Their names are listed in [`.env.example`](.env.example); set each in production
with `npx wrangler secret put <NAME>`.

| Name | Purpose |
|---|---|
| `UNSUBSCRIBE_KEY` | Signs the registry's unsubscribe links |
| `ANTHROPIC_API_KEY` | Enables Mentor. Without it Mentor stays off |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe Checkout and webhook verification (test mode) |
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID` | PayPal orders and webhook verification (sandbox) |
| `TURNSTILE_SECRET` | Optional bot protection on forms |
| `NEWSLETTER_PROVIDER`, `NEWSLETTER_API_KEY` | Optional; no provider is connected |
| `HQ_ENQUIRY_URL`, `HQ_ENQUIRY_SECRET` | Optional signed hand-off of requests; not connected |
| `MENTOR_PAUSED` | Set to `1` to stop every AI call without touching the database |

Plain variables in `wrangler.jsonc`: `FORM_FROM`, `FORM_TO`, `SITE_PHASE` (`"private"` keeps every form closed and
must match `"phase"` in `content/site.json`). `account_id` and `database_id` are placeholders that `tools/deploy.py`
refuses to upload with.

## AI integration: Mentor

Mentor is an AI learning guide for adult learners. The integration is in `worker/academy/mentor_claude.js` (provider)
and `worker/academy/mentor.js` (allowance, limits, budget, pause); its settings are in `content/plans.json`
(`mentor`).

- **SDK and model.** Anthropic's official JavaScript SDK, loaded lazily so the rest of the Academy works without it.
  The configured model is `claude-opus-5-5` with `effort: "low"` and adaptive thinking.
- **Structured output.** Replies use a JSON schema (`answer`, `follow_ups`); incomplete answers (`max_tokens`) are
  shown marked incomplete and not counted.
- **Prompt design.** A fixed system prompt (plain language, no fear or urgency, honesty about limits, never ask for
  passwords or codes, scam first-aid steps, no personal legal/medical/financial advice, says it is built on Claude)
  is sent with `cache_control` so it can be cached; a learner level adds a short second block.
- **Safeguards in code.** Adults only (18+ confirmed); 1,000-character question limit; 2,000-token output limit;
  60 requests per account per day; conversation history capped at 8 turns and 12,000 characters; daily and monthly
  caps on requests, tokens and estimated cost, with a pause when any is reached; an owner pause switch and the
  `MENTOR_PAUSED` emergency stop; a 25-second timeout and one retry.
- **Privacy.** No question or answer text is stored or logged; errors are logged by type only. Usage reports hold
  counts, tokens and estimated cost.
- **Testing without the API.** Tests inject a stand-in provider or point the real SDK at a local HTTP server with a
  fictional key, so no test ever calls Anthropic.

## Testing

Results from running the suites in this repository copy on **2026-12-20** (macOS, Python 3, Node.js v26.14.0), with
no network access used:

| Suite | Result |
|---|---|
| `tools/test_check.py` | 35 / 35 passed |
| `tools/test_design_checks.py` | 18 / 18 passed |
| `tools/test_programmes.py` | 27 / 27 passed |
| `tools/test_registry.py` | 44 / 44 passed |
| `tools/test_retired.py` | 11 / 11 passed |
| `tools/test_serve.py` | 4 / 4 passed |
| `tools/test_workshops.py` | 28 / 28 passed |
| `tools/worker-tests/run.py` (WebKit) | 86 / 86 passed |
| `tools/academy-tests/ages.test.mjs` | 7 / 7 passed |
| `tools/academy-tests/api.test.mjs` | 67 / 67 passed |
| `tools/academy-tests/check.test.mjs` | 12 / 12 passed |
| `tools/academy-tests/enquiries.test.mjs` | 32 / 32 passed |
| `tools/academy-tests/household.test.mjs` | 19 / 19 passed |
| `tools/academy-tests/mentor.test.mjs` | 38 / 38 passed |
| `tools/academy-tests/mentor_claude.test.mjs` | 19 / 19 passed (with the SDK installed) |
| `tools/academy-tests/payments.test.mjs` | 79 / 79 passed |
| `tools/academy-tests/tutorials.test.mjs` | 37 / 37 passed |
| **Total** | **563 / 563 passed** |
| `python3 build.py` | 75 pages, 0 content errors, 31 warnings (open launch decisions, by design) |

Not run here: the Swift/WebKit page audit, contrast and accessibility-flow tools (`tools/audit.swift`,
`tools/contrast.swift`, `tools/a11y_flows.swift`) and the PDF check.

## Security and privacy notes

- No secrets in the repository; all keys are Cloudflare secrets (see Configuration). Test fixtures use obviously fake
  values such as `sk-ant-test-fictional-key-0000` and `whsec_notthesecretatall`.
- Strict Content Security Policy: no inline styles or scripts except one hashed head script; no third-party scripts,
  fonts or trackers.
- Forms are closed in the private phase; when open they are rate-limited, header-injection-safe and log no personal
  data. Email can go to one verified address only.
- Learner keys need no name or email; children never create accounts; answer keys stay on the server.
- Payments use hosted checkout pages and signed webhooks; card details never reach the site. Webhook events
  count only when correctly signed and recent, and a replayed event changes nothing (tested).
- `tools/deploy.py` refuses to upload unless every check passes, a person types the confirmation, and the site phase
  allows it.

## Known limitations

- Not deployed: the D1 database, Cloudflare account, email sending domain and Access protection are not set up.
- Comments in the code refer to internal design documents (`docs/NN-…`) that are **not** included in this repository.
- All curriculum content is a draft awaiting independent expert review; all prices and plans are proposed sample values.
- Mentor and payments have been tested only against local stand-ins, not against the live services.
- Several tools are macOS-only (Swift/WebKit, Keychain). Logo-rendition tools (`tools/brand_assets.sh`,
  `tools/app_icon_assets.sh`, `tools/sky_video.sh`, `tools/scenery_assets.sh`) need original artwork that is not in
  this repository; their outputs are already in `static/`.
- A production build stops by design until content is approved and the domain is verified.

## Future improvements

From the project's own launch-readiness list:

- Create the Cloudflare D1 database and protect preview URLs with Cloudflare Access before the first upload.
- Independent reviews of the curriculum (technology, ethics, accessibility, child safeguarding) and professional
  review of the privacy notice and terms.
- Decide refund, tax and support terms, then move payments from test to live with sandbox-verified accounts.
- Approve Mentor's spending limits and open it to adult learners.
- Connect certificate email and newsletter providers.
- End-to-end test of the signed request hand-off with the separate back office.
- Learner profiles and family management for the Household plan; real rendering for personalized tutorial videos.

## My role and AI-assisted development

<!-- Draft written by Claude from this project's records. Mikylah: edit it into your own words before publishing. -->

I'm the founder and the only person behind AUTONUITY. I built it with **Claude** (Anthropic's AI, through Claude Code)
working under my direction:

- **What I did:** I set the vision (AI literacy for every age, with a person kept in charge), decided what each
  programme and page should teach, wrote and approved the founder and story content, chose the design direction and
  brand, and approved or rejected each piece of work at its approval gate. I tested the site and its flows myself.
- **What Claude did:** most of the code (the Python generator, the Worker, the Academy server, Mentor's integration,
  the tests and tools), written to my instructions and changed until I approved it.
- **How it's controlled:** [`CLAUDE.md`](CLAUDE.md) records the standing rules I gave Claude. Publishing, deploying,
  DNS, purchases, accounts, outgoing messages, live payments, deleting data and permission changes all need my
  explicit approval, and the code enforces the same model: `tools/approve.py` only runs interactively, and
  `tools/deploy.py` needs a person typing in a terminal.

## License

Copyright © 2026 Mikylah. All rights reserved.

This repository is public so its code can be read and reviewed as part of my portfolio. No licence is granted to copy,
modify, distribute or use it, in whole or in part, without my written permission.

The AUTONUITY name, logo, North Star emblem, icons, scenery images and videos are brand assets: all rights reserved.
Third-party components keep their own licences (see Credits).
See [LICENSE](LICENSE).

## Credits

Third-party components found in this repository and their licences:

| Component | Version | Licence |
|---|---|---|
| `@anthropic-ai/sdk` | 1.23.0 | Apache-2.0 |
| `@babel/runtime` (dependency of the SDK) | 7.29.20 | MIT |
| `@opentelemetry/api` (dependency of the SDK) | 1.10.0 | Apache-2.0 |
| `@stablelib/base64` (dependency of the SDK) | 1.0.1 | MIT |
| `fast-sha256` (dependency of the SDK) | 1.3.0 | Unlicense |
| `json-schema-to-ts` (dependency of the SDK) | 3.1.1 | MIT |
| `standardwebhooks` (dependency of the SDK) | 1.3.0 | MIT |
| `ts-algebra` (dependency of the SDK) | 2.0.0 | MIT |
| Archivo (font) | variable | SIL Open Font License 1.1 (`static/fonts/OFL-archivo.txt`) |
| Newsreader (font) | variable | SIL Open Font License 1.1 (`static/fonts/OFL-newsreader.txt`) |
| DM Sans (font) | variable | SIL Open Font License 1.1 (`static/fonts/OFL-dm-sans.txt`) |
| Cormorant Garamond (font) | variable | SIL Open Font License 1.1 (`static/fonts/OFL-cormorant-garamond.txt`) |

The AUTONUITY name, logos, North Star symbol, app icon, scenery images and background videos are the project's own brand assets, all rights reserved and not covered by any licence. The logo and icons were made with ChatGPT's image tool.

The background landscape video (`static/video/midnight-calm-*.mp4`) and the scenery images (`static/img/scenery/`) were made from the founder's own files; their original source is not recorded here. They are not covered by any licence.
