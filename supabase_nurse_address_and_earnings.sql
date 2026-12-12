BEGIN;

ALTER TABLE public.nurses
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS district text,
  ADD COLUMN IF NOT EXISTS mandal text,
  ADD COLUMN IF NOT EXISTS village text,
  ADD COLUMN IF NOT EXISTS earnings_paid numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS earnings_pending numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_payout numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS received_earnings_override numeric CHECK (received_earnings_override >= 0),
  ADD COLUMN IF NOT EXISTS pending_earnings_override numeric CHECK (pending_earnings_override >= 0);

ALTER TABLE public.app_users
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS district text,
  ADD COLUMN IF NOT EXISTS mandal text,
  ADD COLUMN IF NOT EXISTS village text;

COMMIT;
