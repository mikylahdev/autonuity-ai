-- Undoes 0006_2027_implementation.sql. Run only after exporting what the new tables hold (tools/enquiries_admin.mjs
-- export) and only when the code from before Dec 15, 2026 is back in place. SQLite 3.35+ (D1 included) drops columns.
DROP INDEX IF EXISTS academy_orders_household_open;
DROP INDEX IF EXISTS academy_place_codes_pool_used;
ALTER TABLE academy_place_codes DROP COLUMN revoked_at;
ALTER TABLE academy_place_codes DROP COLUMN seat;
ALTER TABLE academy_place_codes DROP COLUMN batch;
ALTER TABLE academy_orders DROP COLUMN invites_issued_at;
ALTER TABLE academy_orders DROP COLUMN invite_batch;
ALTER TABLE academy_orders DROP COLUMN offer_version;
ALTER TABLE academy_orders DROP COLUMN offer_id;
DROP INDEX IF EXISTS workshop_enquiry_conflicts_once;
DROP TABLE IF EXISTS workshop_enquiry_conflicts;
DROP INDEX IF EXISTS workshop_enquiries_sync;
DROP TABLE IF EXISTS workshop_enquiries;
