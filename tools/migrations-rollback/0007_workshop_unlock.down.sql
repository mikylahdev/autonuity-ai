-- Undoes worker/migrations/0007_workshop_unlock.sql (new tables only). Learners' enrolments and places stay.
DROP TABLE IF EXISTS academy_workshop_claims;
DROP INDEX IF EXISTS academy_workshop_codes_booking;
DROP INDEX IF EXISTS academy_workshop_codes_pool;
DROP TABLE IF EXISTS academy_workshop_codes;
