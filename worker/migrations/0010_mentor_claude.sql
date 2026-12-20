-- AUTONUITY Mentor on Anthropic's Claude API (founder directive "Activate AUTONUITY Mentor", Fri Dec 18, 2026;
-- worker/academy/mentor_claude.js; docs/39). New columns only. PREPARED, NOT APPLIED to any Cloudflare database.
-- Still no question or answer text: only the model's name and the estimated cost of each provider call.

-- The model that answered (the last one, when a refusal fallback ran) and the estimated cost in millionths of a US dollar.
ALTER TABLE mentor_usage ADD COLUMN model TEXT;
ALTER TABLE mentor_usage ADD COLUMN cost_micro INTEGER NOT NULL DEFAULT 0;

-- The spending guard's running cost for each day and month, in millionths of a US dollar.
ALTER TABLE mentor_spend ADD COLUMN cost_micro INTEGER NOT NULL DEFAULT 0;
