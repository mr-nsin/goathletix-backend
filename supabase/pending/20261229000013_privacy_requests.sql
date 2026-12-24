-- Account deletion requests (GA-076 item 7). A request is only recorded: nothing is deleted automatically.
-- NOT APPLIED. Run from the Supabase dashboard SQL editor. Additive and idempotent. No DROP, no TRUNCATE.
-- No foreign key to profiles on purpose: the record of the request must outlive the account.
-- RLS on with NO policy: only the backend (service role) reads or writes it.

BEGIN;

CREATE TABLE IF NOT EXISTS public.privacy_requests (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL,
  kind       text NOT NULL DEFAULT 'deletion' CHECK (kind IN ('deletion')),
  status     text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  handled_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS privacy_requests_one_open ON public.privacy_requests (user_id, kind) WHERE status = 'open';

ALTER TABLE public.privacy_requests ENABLE ROW LEVEL SECURITY;

COMMIT;
