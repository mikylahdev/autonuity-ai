-- Rollback of 0009_mentor_tutorials.sql (Mentor: Show Me How, docs/36). Removes every tutorial session, job and
-- feedback row. Delete the stored videos and captions first (tutorials.js purgeAccount, or the whole store).
DROP TABLE IF EXISTS tutorial_control;
DROP TABLE IF EXISTS tutorial_spend;
DROP TABLE IF EXISTS tutorial_daily;
DROP TABLE IF EXISTS tutorial_feedback;
DROP TABLE IF EXISTS tutorial_jobs;
DROP TABLE IF EXISTS tutorial_sessions;
