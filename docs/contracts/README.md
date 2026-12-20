# Shared contracts between the website and the Headquarters

These files are the website's side of what the two projects share. The Headquarters is a separate
project. Nothing here has been tested end to end with it, so **the two are not connected**. Until both sides pass an
end-to-end test that the founder approves, every saved request waits on the website as "blocked", and the owner
carries requests over by hand (`node tools/enquiries_admin.mjs export`).

| File | What it is |
|---|---|
| `catalogue.public.json` | The product catalogue's public-safe projection, made by `build.py` from `content/catalogue.json` and `content/pricing.json`. It holds every offer's stable ID, version, currency and amount in minor units, term, limits, payment and refund rules, tax review and status, and, under `retired`, the kinds and offers no page shows and no route accepts since Fri Dec 18, 2026, whatever their status says. It leaves out the website's approvals and page routing. Never edit it by hand. |
| `workshop.enquiry.v1.schema.json` | One workshop or organization request, as the website hands it over (JSON Schema 2020-12). |
| `workshop.enquiry.v1.response.schema.json` | The receiver's minimal answer: a reference and a state. |
| `fixtures/workshop.enquiry.v1/` | A redacted example request (example.org only) and eight scenarios: success, duplicate, conflict, rejection, timeout, retry, suppression and unauthorized. Each shows what the receiver sees and the state the website must end in. `tools/academy-tests/enquiries.test.mjs` replays every one against the website's code. |

## Current state: no workshop requests

Workshops are retired (`catalogue.public.json`, `retired`). The contract's routes stay as they are because the
Headquarters shares them, but no page has a request form, `worker/enquiry_rules.json` opens no offer on any route, and
the server refuses every request. The request code and its tests are kept.

## workshop.enquiry.v1 in short

- **What a request may hold.** An opaque ID, the idempotency key, the time it was saved (UTC), the page, the offer's ID
  and version, the organization, an adult contact (name, work email, optional phone), up to two preferred dates in
  Toronto time, an estimated headcount, optional room needs as fixed codes, and the marketing choice where the page
  offered one. It never holds resident, learner or child details, assessments, incident accounts, card data,
  internal notes or passwords. Every field outside the schema is refused.
- **Prices and approvals** stay on the server. The browser names a page and, where the page offers several, an offer.
  The server adds the version from its own rules (`worker/enquiry_rules.json`).
- **Saving comes first.** A request is saved in the website's own database before the reply says "saved". The same
  key with the same content returns the same reference. The same key with different content is set aside for a person.
  It is never merged.
- **Transport (website to Headquarters, server to server only).** One `POST` of the stored bytes to `HQ_ENQUIRY_URL`
  with these headers:
  - `Idempotency-Key`
  - `X-Autonuity-Contract: workshop.enquiry.v1`
  - `X-Autonuity-Timestamp` (seconds, UTC)
  - `X-Autonuity-Signature: v1=<hex HMAC-SHA256 of "<timestamp>.<body>">`, signed with `HQ_ENQUIRY_SECRET` (at least 32 characters)

  Each attempt has an 8-second timeout, follows no redirects, and reads at most 4 KB of the reply.
- **Answers.**

  | Answer | What the website does |
  |---|---|
  | 200 or 201, `accepted` or `duplicate` | Done. |
  | 409 `review` | Set aside for a person. |
  | 400 or 422 `rejected` | Not retried. |
  | 401 or 403 | Stops sending ("blocked") until the connection is fixed. |
  | Timeout, network failure, 408, 429 or 5xx | Tried again with the same key and bytes: after 2 minutes, then doubling, at most 6 hours apart, 8 attempts in all, then kept as "failed" for the owner. |
- **The receiver's duties** (for the Headquarters to implement and test):
  - Verify the signature and reject stale timestamps.
  - Deduplicate by `Idempotency-Key`, so a retry never creates a second invoice, enrolment, calendar hold or marketing task.
  - Never re-subscribe an address it holds as unsubscribed: the suppression always wins over `marketing_consent`.
  - Answer with the minimal reply only.
- **Browsers** never see `HQ_ENQUIRY_URL` or `HQ_ENQUIRY_SECRET`, and the website has no address that reads saved
  requests. The owner reads them on their own computer.

## Not done yet (blocked live steps)

- Setting `HQ_ENQUIRY_URL` and `HQ_ENQUIRY_SECRET` as Worker secrets needs the founder's approval and the
  Headquarters' receiving end.
- A cron trigger for later attempts is a live job. It needs the founder's approval. The Worker's `scheduled` handler
  is ready but unused.
- No end-to-end test with the Headquarters has run.
