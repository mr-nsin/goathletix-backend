-- GA-078 seller dashboard: review replies, product questions, team invitations, help requests.
-- Additive and idempotent. Every new table has row level security on and NO policy: only the API
-- (service role) reads or writes them, after checking who is asking.

BEGIN;

ALTER TABLE public.product_reviews
  ADD COLUMN IF NOT EXISTS seller_reply text CHECK (seller_reply IS NULL OR char_length(seller_reply) <= 2000),
  ADD COLUMN IF NOT EXISTS seller_replied_at timestamptz;

-- product_reviews has public and author policies; an author must never write the store's reply.
CREATE OR REPLACE FUNCTION public.guard_seller_reply()
RETURNS trigger AS $$
BEGIN
  IF NOT is_staff_session() THEN
    IF TG_OP = 'INSERT' THEN
      NEW.seller_reply := NULL;
      NEW.seller_replied_at := NULL;
    ELSE
      NEW.seller_reply := OLD.seller_reply;
      NEW.seller_replied_at := OLD.seller_replied_at;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS guard_seller_reply_trg ON public.product_reviews;
CREATE TRIGGER guard_seller_reply_trg
  BEFORE INSERT OR UPDATE ON public.product_reviews
  FOR EACH ROW EXECUTE FUNCTION public.guard_seller_reply();

CREATE TABLE IF NOT EXISTS public.product_questions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id   uuid NOT NULL REFERENCES public.sellers (id) ON DELETE CASCADE,
  product_id  uuid NOT NULL REFERENCES public.products (id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  question    text NOT NULL CHECK (char_length(question) BETWEEN 5 AND 1000),
  answer      text CHECK (answer IS NULL OR char_length(answer) <= 2000),
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered', 'hidden')),
  answered_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_product_questions_seller ON public.product_questions (seller_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_product_questions_product ON public.product_questions (product_id, created_at DESC);
ALTER TABLE public.product_questions ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.seller_invitations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id   uuid NOT NULL REFERENCES public.sellers (id) ON DELETE CASCADE,
  email       text NOT NULL,
  role        text NOT NULL CHECK (role IN ('admin', 'member')),
  token_hash  text NOT NULL UNIQUE,
  invited_by  uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  expires_at  timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_seller_invitations_seller ON public.seller_invitations (seller_id, created_at DESC);
ALTER TABLE public.seller_invitations ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.seller_help_requests (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id  uuid NOT NULL REFERENCES public.sellers (id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  subject    text NOT NULL CHECK (char_length(subject) BETWEEN 3 AND 120),
  message    text NOT NULL CHECK (char_length(message) BETWEEN 10 AND 2000),
  status     text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered', 'closed')),
  reply      text CHECK (reply IS NULL OR char_length(reply) <= 2000),
  replied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_seller_help_seller ON public.seller_help_requests (seller_id, created_at DESC);
ALTER TABLE public.seller_help_requests ENABLE ROW LEVEL SECURITY;

COMMIT;
