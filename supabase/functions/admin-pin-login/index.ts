import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

function response(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  });
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return response({ message: 'Method not allowed.' }, 405);

  try {
    const { email: rawEmail, pin } = await request.json();
    const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
    if (!email.includes('@') || typeof pin !== 'string' || !/^\d{4}$/.test(pin)) {
      return response({ message: 'Enter the registered admin email and 4-digit PIN.' }, 400);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    if (!supabaseUrl || !serviceRoleKey || !anonKey) {
      console.error('[admin-pin-login] Required Supabase environment is missing.');
      return response({ message: 'Admin PIN sign-in is not configured.' }, 500);
    }

    const service = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: limits, error: limitError } = await service.rpc('admin_pin_login_rate_limit', {
      p_email: email,
      p_action: 'check'
    });
    if (limitError) {
      console.error('[admin-pin-login] Rate limit check failed:', limitError.message);
      return response({ message: 'Admin PIN sign-in is not configured. Run the admin PIN auth migration.' }, 503);
    }
    const limit = Array.isArray(limits) ? limits[0] : limits;
    if (limit?.is_locked) {
      return response({ message: `Too many PIN attempts. Try again in ${limit.retry_after_seconds} seconds.` }, 429);
    }

    let { data: admin, error: adminError } = await service.from('app_users')
      .select('id, email, identifier, name, role, pin')
      .eq('role', 'admin')
      .eq('email', email)
      .limit(1)
      .maybeSingle();
    if (!admin && !adminError) {
      const byIdentifier = await service.from('app_users')
        .select('id, email, identifier, name, role, pin')
        .eq('role', 'admin')
        .eq('identifier', email)
        .limit(1)
        .maybeSingle();
      admin = byIdentifier.data;
      adminError = byIdentifier.error;
    }
    if (adminError) {
      console.error('[admin-pin-login] Admin lookup failed:', adminError.message);
      return response({ message: 'Could not verify the admin account.' }, 503);
    }

    if (!admin || String(admin.pin ?? '').trim() !== pin) {
      const { data: failedLimit } = await service.rpc('admin_pin_login_rate_limit', {
        p_email: email,
        p_action: 'failure'
      });
      const failed = Array.isArray(failedLimit) ? failedLimit[0] : failedLimit;
      return response({
        message: failed?.is_locked
          ? `Too many PIN attempts. Try again in ${failed.retry_after_seconds} seconds.`
          : 'Invalid admin email or PIN.'
      }, failed?.is_locked ? 429 : 401);
    }

    const { error: resetError } = await service.rpc('admin_pin_login_rate_limit', {
      p_email: email,
      p_action: 'success'
    });
    if (resetError) {
      console.error('[admin-pin-login] Rate limit reset failed:', resetError.message);
      return response({ message: 'Admin PIN sign-in is temporarily unavailable.' }, 503);
    }

    const { data: listedUsers, error: listError } = await service.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (listError) {
      console.error('[admin-pin-login] Auth user lookup failed:', listError.message);
      return response({ message: 'Admin PIN sign-in is temporarily unavailable.' }, 503);
    }

    let authUser = listedUsers.users.find((user) => user.email?.toLowerCase() === email);
    if (!authUser) {
      const { data: created, error: createError } = await service.auth.admin.createUser({
        email,
        email_confirm: true,
        app_metadata: { role: 'admin' },
        user_metadata: { name: admin.name || 'Administrator' }
      });
      if (createError || !created.user) {
        console.error('[admin-pin-login] Auth user creation failed:', createError?.message);
        return response({ message: 'Admin PIN sign-in could not create the verified session.' }, 503);
      }
      authUser = created.user;
    } else {
      const { data: updated, error: updateError } = await service.auth.admin.updateUserById(authUser.id, {
        app_metadata: { ...authUser.app_metadata, role: 'admin' },
        user_metadata: { ...authUser.user_metadata, name: admin.name || 'Administrator' }
      });
      if (updateError || !updated.user) {
        console.error('[admin-pin-login] Auth role update failed:', updateError?.message);
        return response({ message: 'Admin PIN sign-in could not create the verified session.' }, 503);
      }
      authUser = updated.user;
    }

    const { data: link, error: linkError } = await service.auth.admin.generateLink({ type: 'magiclink', email });
    const hashedToken = link?.properties?.hashed_token;
    if (linkError || !hashedToken) {
      console.error('[admin-pin-login] Session token creation failed:', linkError?.message);
      return response({ message: 'Admin PIN sign-in could not create the verified session.' }, 503);
    }

    const publicClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: verified, error: verifyError } = await publicClient.auth.verifyOtp({
      token_hash: hashedToken,
      type: 'magiclink'
    });
    if (verifyError || !verified.session || verified.session.user.app_metadata?.role !== 'admin') {
      console.error('[admin-pin-login] Generated session was not verified as admin:', verifyError?.message);
      return response({ message: 'Admin PIN sign-in could not verify the session.' }, 503);
    }

    return response({
      access_token: verified.session.access_token,
      refresh_token: verified.session.refresh_token
    });
  } catch (error) {
    console.error('[admin-pin-login] Unexpected sign-in failure:', error instanceof Error ? error.message : 'unknown');
    return response({ message: 'Admin PIN sign-in is temporarily unavailable.' }, 500);
  }
});
