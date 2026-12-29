-- Event page traffic and sign-up funnel: daily totals only. No cookie, no IP, no visitor id, no person.
-- "visitors" counts browsers that say this is their first visit to the event that day. Additive and idempotent.
CREATE TABLE IF NOT EXISTS public.event_traffic_counts (
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  day date NOT NULL,
  via text NOT NULL CHECK (via IN ('direct', 'widget')),
  source text NOT NULL CHECK (source IN ('direct', 'search', 'social', 'messaging', 'email', 'referral', 'other')),
  ref_code text NOT NULL DEFAULT '',
  views integer NOT NULL DEFAULT 0,
  visitors integer NOT NULL DEFAULT 0,
  checkouts integer NOT NULL DEFAULT 0,
  payment_steps integer NOT NULL DEFAULT 0,
  bookings integer NOT NULL DEFAULT 0,
  PRIMARY KEY (event_id, day, via, source, ref_code)
);
ALTER TABLE public.event_traffic_counts ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.record_event_traffic(
  p_event_id uuid, p_via text, p_source text, p_ref text, p_kind text, p_first boolean
) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_ref text := '';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.events WHERE id = p_event_id AND publication_status = 'published') THEN
    RETURN;
  END IF;
  -- Only codes the organiser really made, so strangers cannot fill the table.
  IF p_ref IS NOT NULL AND to_regclass('public.organiser_tracking_links') IS NOT NULL THEN
    SELECT code INTO v_ref FROM public.organiser_tracking_links WHERE event_id = p_event_id AND code = p_ref;
    v_ref := coalesce(v_ref, '');
  END IF;
  INSERT INTO public.event_traffic_counts AS t (event_id, day, via, source, ref_code, views, visitors, checkouts, payment_steps, bookings)
  VALUES (p_event_id, (now() AT TIME ZONE 'Asia/Kolkata')::date, p_via, p_source, v_ref,
          (p_kind = 'view')::int, (p_kind = 'view' AND p_first)::int, (p_kind = 'checkout')::int,
          (p_kind = 'payment')::int, (p_kind = 'booked')::int)
  ON CONFLICT (event_id, day, via, source, ref_code) DO UPDATE SET
    views = t.views + excluded.views,
    visitors = t.visitors + excluded.visitors,
    checkouts = t.checkouts + excluded.checkouts,
    payment_steps = t.payment_steps + excluded.payment_steps,
    bookings = t.bookings + excluded.bookings;
END;
$$;
REVOKE ALL ON FUNCTION public.record_event_traffic(uuid, text, text, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_event_traffic(uuid, text, text, text, text, boolean) TO service_role;
