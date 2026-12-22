-- 20261223000003: a lucky draw remembers whether it skipped earlier winners, so a redraw can keep that promise.
-- Additive and idempotent. Nothing is dropped, truncated or deleted. The API tolerates the column being missing
-- (the draw is saved without it and a redraw then behaves as before).
--
-- Bib numbers need no SQL change: assign_bibs (20261222000002) already honours a p_scheme argument, and the API now
-- sends the saved prefix, padding and reserved blocks inside p_scheme together with the custom first number.

ALTER TABLE IF EXISTS organiser_draws
  ADD COLUMN IF NOT EXISTS exclude_previous_winners boolean NOT NULL DEFAULT false;
