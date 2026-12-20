-- Rollback of 0010_mentor_claude.sql: removes the cost columns (SQLite 3.35 or later). No other data is touched.
ALTER TABLE mentor_usage DROP COLUMN model;
ALTER TABLE mentor_usage DROP COLUMN cost_micro;
ALTER TABLE mentor_spend DROP COLUMN cost_micro;
