-- AUTONUITY Academy: repairs after the Round 2 revised review of Dec 15, 2026 (docs/27-round-2-revised.md).
-- Additive only: new columns. No table is rebuilt and no existing row is changed or deleted here.
-- In production (Cloudflare D1) each statement runs once, as a migration. The local prototype (tools/academy_local.mjs)
-- runs this file at every start: it adds a column only when it is missing.
-- Rollback: these columns can stay unused by the previous code; nothing here needs to be undone to go back.

-- Institutions: what kind of institution asked (school, postsecondary, company, retirement, library, public, community
-- or other), and whether a person has checked that it is what it says (unverified, verified, not-eligible). The school
-- rates apply only to a verified school; every other request is priced in a written quotation. NULL on requests made
-- before Dec 15, 2026: they are treated as unverified, so none of them can be invoiced at a school rate unchecked.
ALTER TABLE academy_orders ADD COLUMN institution_type TEXT;
ALTER TABLE academy_orders ADD COLUMN eligibility TEXT;
ALTER TABLE academy_orders ADD COLUMN eligibility_at TEXT;

-- The total the customer was last shown in writing (a quotation, or a sponsorship's own summary), under which pricing
-- version, and when. An invoice is made only for that total under the current pricing: after a pricing change, the
-- request is reviewed and the customer gets a fresh summary first. Invoices already made and paid places stay as they are.
ALTER TABLE academy_orders ADD COLUMN summary_amount INTEGER;
ALTER TABLE academy_orders ADD COLUMN summary_version TEXT;
ALTER TABLE academy_orders ADD COLUMN summary_at TEXT;

-- An invoice's own steps, kept apart from the order's status: draft, finalized, attempted (sending was asked for and the
-- provider's answer is unknown), sent or failed. Every retry reuses the same invoice; a send is never repeated once sent.
ALTER TABLE academy_orders ADD COLUMN invoice_state TEXT;
ALTER TABLE academy_orders ADD COLUMN invoice_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE academy_orders ADD COLUMN invoice_sent_at TEXT;
ALTER TABLE academy_orders ADD COLUMN invoice_error TEXT;
