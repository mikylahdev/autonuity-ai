-- Undoes worker/migrations/0008_mentor_usage.sql (Subscriptions & usage, Dec 18, 2026). Removes every Mentor usage,
-- entitlement and spending row: run only with the founder's approval, after exporting anything that must be kept.
DROP TABLE IF EXISTS mentor_daily;
DROP INDEX IF EXISTS mentor_entitlements_account;
DROP TABLE IF EXISTS mentor_entitlements;
DROP TABLE IF EXISTS mentor_control;
DROP TABLE IF EXISTS mentor_spend;
DROP INDEX IF EXISTS mentor_usage_period;
DROP TABLE IF EXISTS mentor_usage;
DROP TABLE IF EXISTS mentor_accounts;
