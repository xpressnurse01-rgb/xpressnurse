BEGIN;

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

-- Create the settlement columns before installing the trigger and RPC.
ALTER TABLE public.nurses
  ADD COLUMN IF NOT EXISTS received_earnings_override numeric CHECK (received_earnings_override >= 0),
  ADD COLUMN IF NOT EXISTS pending_earnings_override numeric CHECK (pending_earnings_override >= 0);

ALTER TABLE public.app_users ADD COLUMN IF NOT EXISTS status text;

DROP POLICY IF EXISTS "Linked nurse reads own profile" ON public.nurses;
CREATE POLICY "Linked nurse reads own profile" ON public.nurses FOR SELECT TO authenticated
USING (auth.jwt() -> 'app_metadata' ->> 'role' = 'nurse' AND auth.jwt() -> 'app_metadata' ->> 'nurse_id' = id);

CREATE TABLE IF NOT EXISTS public.nurse_earnings_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nurse_id text NOT NULL,
  bucket text NOT NULL CHECK (bucket IN ('received', 'pending')),
  previous_amount numeric NOT NULL CHECK (previous_amount >= 0),
  new_amount numeric NOT NULL CHECK (new_amount >= 0),
  automatic boolean NOT NULL,
  reason text NOT NULL CHECK (char_length(reason) <= 500 AND reason ~ '[^[:space:]]'),
  recorded_by uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS nurse_earnings_history_nurse_date_idx
  ON public.nurse_earnings_history (nurse_id, recorded_at DESC, id DESC);

ALTER TABLE public.nurse_earnings_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.nurse_earnings_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.nurse_earnings_history TO authenticated;

DROP POLICY IF EXISTS "Read own nurse earnings history" ON public.nurse_earnings_history;
CREATE POLICY "Read own nurse earnings history" ON public.nurse_earnings_history FOR SELECT TO authenticated
USING (
  auth.uid()::text = nurse_id
  OR (auth.jwt() -> 'app_metadata' ->> 'role' = 'nurse' AND auth.jwt() -> 'app_metadata' ->> 'nurse_id' = nurse_id)
  OR auth.jwt() -> 'app_metadata' ->> 'role' = 'admin'
);

CREATE OR REPLACE FUNCTION public.guard_nurse_earnings_overrides()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.received_earnings_override IS NULL AND NEW.pending_earnings_override IS NULL THEN RETURN NEW; END IF;
  ELSIF NEW.received_earnings_override IS NOT DISTINCT FROM OLD.received_earnings_override
    AND NEW.pending_earnings_override IS NOT DISTINCT FROM OLD.pending_earnings_override THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Earnings changes must be recorded with a reason.' USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS guard_nurse_earnings_overrides ON public.nurses;
CREATE TRIGGER guard_nurse_earnings_overrides
  BEFORE INSERT OR UPDATE OF received_earnings_override, pending_earnings_override ON public.nurses
  FOR EACH ROW EXECUTE FUNCTION public.guard_nurse_earnings_overrides();

CREATE OR REPLACE FUNCTION public.record_nurse_earnings_change(
  p_nurse_id text,
  p_received numeric,
  p_pending numeric,
  p_expected_received numeric,
  p_expected_pending numeric,
  p_automatic_received numeric,
  p_automatic_pending numeric,
  p_reason text
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s' AS $$
DECLARE
  v_nurse public.nurses%ROWTYPE;
  v_reason text := regexp_replace(coalesce(p_reason, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
BEGIN
  IF auth.uid() IS NULL OR (auth.jwt() -> 'app_metadata' ->> 'role') IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Sign in with a verified admin account to change earnings.' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_reason) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Enter a reason between 1 and 500 characters.' USING ERRCODE = '22023';
  END IF;
  IF p_automatic_received IS NULL OR p_automatic_pending IS NULL OR EXISTS (
    SELECT 1 FROM unnest(ARRAY[p_received, p_pending, p_automatic_received, p_automatic_pending]) AS amounts(amount)
    WHERE amount IS NOT NULL AND (amount < 0 OR amount > 999999999.99 OR amount <> round(amount, 2))
  ) THEN
    RAISE EXCEPTION 'Enter a valid earnings amount in rupees and paise.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_nurse FROM public.nurses WHERE id = p_nurse_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nurse record was not found.' USING ERRCODE = 'P0002'; END IF;

  IF v_nurse.received_earnings_override IS NOT DISTINCT FROM p_received
    AND v_nurse.pending_earnings_override IS NOT DISTINCT FROM p_pending THEN RETURN; END IF;
  IF v_nurse.received_earnings_override IS DISTINCT FROM p_expected_received
    OR v_nurse.pending_earnings_override IS DISTINCT FROM p_expected_pending THEN
    RAISE EXCEPTION 'Earnings changed since this form opened. Reopen the nurse record and try again.' USING ERRCODE = '40001';
  END IF;

  INSERT INTO public.nurse_earnings_history (nurse_id, bucket, previous_amount, new_amount, automatic, reason, recorded_by)
  SELECT p_nurse_id, change.bucket, coalesce(change.old_override, change.automatic_amount),
    coalesce(change.new_override, change.automatic_amount), change.new_override IS NULL, v_reason, auth.uid()
  FROM (VALUES
    ('received', v_nurse.received_earnings_override, p_received, p_automatic_received),
    ('pending', v_nurse.pending_earnings_override, p_pending, p_automatic_pending)
  ) AS change(bucket, old_override, new_override, automatic_amount)
  WHERE change.old_override IS DISTINCT FROM change.new_override;

  UPDATE public.nurses SET received_earnings_override = p_received, pending_earnings_override = p_pending
  WHERE id = p_nurse_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_nurse_earnings_change(text, numeric, numeric, numeric, numeric, numeric, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_nurse_earnings_change(text, numeric, numeric, numeric, numeric, numeric, numeric, text) TO authenticated;

COMMIT;
