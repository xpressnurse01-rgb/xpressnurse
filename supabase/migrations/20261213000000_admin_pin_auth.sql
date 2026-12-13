BEGIN;

CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE IF NOT EXISTS private.admin_pin_login_attempts (
  email text PRIMARY KEY,
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  window_started_at timestamptz NOT NULL DEFAULT now(),
  blocked_until timestamptz
);

REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO service_role;
REVOKE ALL ON TABLE private.admin_pin_login_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE private.admin_pin_login_attempts TO service_role;

-- Keep the admin PIN out of anonymous table reads. Staff PIN lookup remains available
-- for the existing nurse and doctor login path; admin verification happens in the Edge Function.
ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public read on app_users" ON public.app_users;
DROP POLICY IF EXISTS "Allow public insert on app_users" ON public.app_users;
DROP POLICY IF EXISTS "Allow public update on app_users" ON public.app_users;
DROP POLICY IF EXISTS "Allow public delete on app_users" ON public.app_users;
DROP POLICY IF EXISTS "Allow all on app_users" ON public.app_users;
DROP POLICY IF EXISTS "Staff auth query" ON public.app_users;
DROP POLICY IF EXISTS "app_users_staff_or_admin_read" ON public.app_users;
DROP POLICY IF EXISTS "app_users_public_staff_registration" ON public.app_users;
DROP POLICY IF EXISTS "app_users_admin_manage" ON public.app_users;

GRANT SELECT, INSERT ON TABLE public.app_users TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.app_users TO authenticated;

CREATE POLICY "app_users_staff_or_admin_read" ON public.app_users
  FOR SELECT TO anon, authenticated
  USING (role <> 'admin' OR auth.jwt() -> 'app_metadata' ->> 'role' = 'admin');

CREATE POLICY "app_users_public_staff_registration" ON public.app_users
  FOR INSERT TO anon, authenticated
  WITH CHECK (role IN ('nurse', 'doctor', 'patient'));

CREATE POLICY "app_users_admin_manage" ON public.app_users
  FOR ALL TO authenticated
  USING (auth.jwt() -> 'app_metadata' ->> 'role' = 'admin')
  WITH CHECK (auth.jwt() -> 'app_metadata' ->> 'role' = 'admin');

CREATE OR REPLACE FUNCTION public.admin_pin_login_rate_limit(p_email text, p_action text)
RETURNS TABLE(is_locked boolean, retry_after_seconds integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_count integer;
  v_window timestamptz;
  v_blocked_until timestamptz;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required.' USING ERRCODE = '42501';
  END IF;
  IF v_email = '' OR p_action NOT IN ('check', 'failure', 'success') THEN
    RAISE EXCEPTION 'Invalid rate limit request.' USING ERRCODE = '22023';
  END IF;

  IF p_action = 'success' THEN
    DELETE FROM private.admin_pin_login_attempts WHERE email = v_email;
    RETURN QUERY SELECT false, 0;
    RETURN;
  END IF;

  IF p_action = 'failure' THEN
    INSERT INTO private.admin_pin_login_attempts (email, attempt_count, window_started_at, blocked_until)
    VALUES (v_email, 1, now(), NULL)
    ON CONFLICT (email) DO UPDATE SET
      attempt_count = CASE
        WHEN private.admin_pin_login_attempts.window_started_at < now() - interval '15 minutes' THEN 1
        ELSE private.admin_pin_login_attempts.attempt_count + 1
      END,
      window_started_at = CASE
        WHEN private.admin_pin_login_attempts.window_started_at < now() - interval '15 minutes' THEN now()
        ELSE private.admin_pin_login_attempts.window_started_at
      END,
      blocked_until = CASE
        WHEN private.admin_pin_login_attempts.window_started_at < now() - interval '15 minutes' THEN NULL
        WHEN private.admin_pin_login_attempts.attempt_count + 1 >= 5
          THEN coalesce(private.admin_pin_login_attempts.blocked_until, now() + interval '5 minutes')
        ELSE private.admin_pin_login_attempts.blocked_until
      END;
  END IF;

  SELECT attempt_count, window_started_at, blocked_until
  INTO v_count, v_window, v_blocked_until
  FROM private.admin_pin_login_attempts
  WHERE email = v_email;

  IF NOT FOUND OR v_window < now() - interval '15 minutes' THEN
    RETURN QUERY SELECT false, 0;
    RETURN;
  END IF;

  IF v_blocked_until IS NOT NULL AND v_blocked_until > now() THEN
    RETURN QUERY SELECT true, greatest(1, ceil(extract(epoch FROM (v_blocked_until - now())))::integer);
    RETURN;
  END IF;

  RETURN QUERY SELECT false, 0;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_pin_login_rate_limit(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_pin_login_rate_limit(text, text) TO service_role;

COMMIT;
