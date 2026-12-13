BEGIN;

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

-- A payout records money actually transferred and releases the unpaid balance
-- back to the automatic booking total so future completed bookings keep accruing.
DROP FUNCTION IF EXISTS public.record_nurse_earnings_change(text, numeric, numeric, numeric, numeric, numeric, numeric, text);

CREATE OR REPLACE FUNCTION public.record_nurse_earnings_change(
  p_nurse_id text,
  p_received numeric,
  p_pending numeric,
  p_expected_received numeric,
  p_expected_pending numeric,
  p_automatic_received numeric,
  p_automatic_pending numeric,
  p_reason text,
  p_is_payout boolean
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s' AS $$
DECLARE
  v_nurse public.nurses%ROWTYPE;
  v_reason text := regexp_replace(coalesce(p_reason, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
  v_old_received numeric;
  v_old_pending numeric;
  v_new_received numeric;
  v_new_pending numeric;
  v_total_earned numeric;
  v_paid_now numeric;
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
  IF v_nurse.received_earnings_override IS DISTINCT FROM p_expected_received
    OR v_nurse.pending_earnings_override IS DISTINCT FROM p_expected_pending THEN
    RAISE EXCEPTION 'Earnings changed since this form opened. Reopen the nurse record and try again.' USING ERRCODE = '40001';
  END IF;

  v_old_received := coalesce(v_nurse.received_earnings_override, p_automatic_received);
  v_old_pending := coalesce(v_nurse.pending_earnings_override, p_automatic_pending);
  v_total_earned := v_old_received + p_automatic_pending;

  IF p_is_payout THEN
    IF p_received IS NULL OR p_pending IS NOT NULL THEN
      RAISE EXCEPTION 'A payment must increase received and recalculate pending automatically.' USING ERRCODE = '22023';
    END IF;
    v_paid_now := p_received - v_old_received;
    IF v_paid_now <= 0 OR v_paid_now > v_old_pending OR v_paid_now > p_automatic_pending THEN
      RAISE EXCEPTION 'Payment must be greater than zero and no more than the unpaid booking balance.' USING ERRCODE = '22023';
    END IF;
    v_new_received := p_received;
    v_new_pending := greatest(0, v_total_earned - p_received);
  ELSE
    v_new_received := coalesce(p_received, p_automatic_received);
    v_new_pending := coalesce(p_pending, greatest(0, v_total_earned - v_new_received));
  END IF;

  IF v_nurse.received_earnings_override IS NOT DISTINCT FROM p_received
    AND v_nurse.pending_earnings_override IS NOT DISTINCT FROM (CASE WHEN p_is_payout THEN NULL ELSE p_pending END) THEN
    RETURN;
  END IF;

  INSERT INTO public.nurse_earnings_history (nurse_id, bucket, previous_amount, new_amount, automatic, reason, recorded_by)
  SELECT p_nurse_id, changes.bucket, changes.previous_amount, changes.new_amount, changes.automatic, v_reason, auth.uid()
  FROM (VALUES
    ('received', v_old_received, v_new_received, CASE WHEN p_is_payout THEN false ELSE p_received IS NULL END),
    ('pending', v_old_pending, v_new_pending, p_is_payout OR p_pending IS NULL)
  ) AS changes(bucket, previous_amount, new_amount, automatic)
  WHERE changes.previous_amount IS DISTINCT FROM changes.new_amount;

  UPDATE public.nurses
  SET received_earnings_override = p_received,
      pending_earnings_override = CASE WHEN p_is_payout THEN NULL ELSE p_pending END
  WHERE id = p_nurse_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_nurse_earnings_change(text, numeric, numeric, numeric, numeric, numeric, numeric, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_nurse_earnings_change(text, numeric, numeric, numeric, numeric, numeric, numeric, text, boolean) TO authenticated;

COMMIT;
