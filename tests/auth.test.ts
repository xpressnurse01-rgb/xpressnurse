import { AuthError } from '@supabase/supabase-js';
import type { Session } from '@supabase/supabase-js';
import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import { authenticateUserSecure, checkRateLimit, recordFailedAttempt, clearFailedAttempts } from '../src/lib/auth';
import { dbRecordNurseEarningsChange, supabase } from '../src/lib/supabase';

afterEach(() => vi.restoreAllMocks());

describe('Hardened Authentication & Brute-Force Rate Limiting', () => {
  const testUser = 'nurse.test@xpressnurse.in';

  beforeEach(() => {
    clearFailedAttempts(testUser);
  });

  it('allows initial authentication attempts', () => {
    const status = checkRateLimit(testUser);
    expect(status.isLocked).toBe(false);
    expect(status.remainingSeconds).toBe(0);
  });

  it('tracks consecutive failed attempts', () => {
    const res1 = recordFailedAttempt(testUser);
    expect(res1.isLocked).toBe(false);
    expect(res1.remainingAttempts).toBe(4);

    const res2 = recordFailedAttempt(testUser);
    expect(res2.isLocked).toBe(false);
    expect(res2.remainingAttempts).toBe(3);
  });

  it('locks account after 5 consecutive failed attempts for 5 minutes', () => {
    recordFailedAttempt(testUser);
    recordFailedAttempt(testUser);
    recordFailedAttempt(testUser);
    recordFailedAttempt(testUser);
    const finalAttempt = recordFailedAttempt(testUser);

    expect(finalAttempt.isLocked).toBe(true);
    expect(finalAttempt.remainingAttempts).toBe(0);
    expect(finalAttempt.remainingSeconds).toBeGreaterThan(290);

    const rateStatus = checkRateLimit(testUser);
    expect(rateStatus.isLocked).toBe(true);
    expect(rateStatus.remainingSeconds).toBeGreaterThan(0);
  });

  it('resets lockout count upon successful authentication', () => {
    recordFailedAttempt(testUser);
    recordFailedAttempt(testUser);
    clearFailedAttempts(testUser);

    const status = checkRateLimit(testUser);
    expect(status.isLocked).toBe(false);
  });

});

describe('Admin login and payout access', () => {
  const email = 'office@example.test';
  const sessionWithRole = (role: string): Session => ({
    access_token: 'test-token', refresh_token: 'test-refresh', expires_in: 3600, token_type: 'bearer',
    user: { id: 'admin-id', email, app_metadata: { role }, user_metadata: { role: 'admin' }, aud: 'authenticated', created_at: '' }
  });

  beforeEach(() => clearFailedAttempts(email));

  it('uses the Admin PIN session to save payouts without signing in again', async () => {
    const session = sessionWithRole('admin');
    const invoke = vi.spyOn(supabase.functions, 'invoke').mockResolvedValue({
      data: { access_token: session.access_token, refresh_token: session.refresh_token }, error: null
    } as Awaited<ReturnType<typeof supabase.functions.invoke>>);
    vi.spyOn(supabase.auth, 'setSession').mockResolvedValue({ data: { session, user: session.user }, error: null });
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({ data: { session }, error: null });
    const rpc = vi.spyOn(supabase, 'rpc').mockResolvedValue({ data: null, error: null } as Awaited<ReturnType<typeof supabase.rpc>>);

    const loginResult = await authenticateUserSecure(email, '1234', 'admin');
    console.log('PIN login result:', loginResult);
    console.log('PIN invoke mock:', invoke.mock.results);
    console.log('PIN session mock:', vi.mocked(supabase.auth.setSession).mock.results);
    expect(loginResult).toMatchObject({
      success: true, user: { id: 'admin-id', role: 'admin' }
    });
    await dbRecordNurseEarningsChange('nurse-id', {
      received: 700, pending: 0, previousReceived: null, previousPending: null,
      automaticReceived: 0, automaticPending: 700, reason: 'Test payout'
    });

    expect(invoke).toHaveBeenCalledExactlyOnceWith('admin-pin-login', { body: { email, pin: '1234' } });
    expect(rpc).toHaveBeenCalledExactlyOnceWith('record_nurse_earnings_change', expect.objectContaining({ p_nurse_id: 'nurse-id' }));
  });

  it('rejects an invalid admin PIN without querying app_users from the browser', async () => {
    vi.spyOn(supabase.functions, 'invoke').mockResolvedValue({
      data: { message: 'Invalid admin email or PIN.' }, error: null
    } as Awaited<ReturnType<typeof supabase.functions.invoke>>);
    const from = vi.spyOn(supabase, 'from');

    await expect(authenticateUserSecure(email, '1234', 'admin')).resolves.toMatchObject({ success: false });
    expect(from).not.toHaveBeenCalled();
  });

  it('rejects a role stored only in editable user metadata', async () => {
    const session = sessionWithRole('nurse');
    vi.spyOn(supabase.functions, 'invoke').mockResolvedValue({
      data: { access_token: session.access_token, refresh_token: session.refresh_token }, error: null
    } as Awaited<ReturnType<typeof supabase.functions.invoke>>);
    vi.spyOn(supabase.auth, 'setSession').mockResolvedValue({ data: { session, user: session.user }, error: null });
    const signOut = vi.spyOn(supabase.auth, 'signOut').mockResolvedValue({ error: null });

    await expect(authenticateUserSecure(email, '1234', 'admin')).resolves.toMatchObject({ success: false });
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
  });
});

describe('Legacy staff PIN login', () => {
  const email = 'staff@example.test';

  function useMockStaff(role: 'nurse' | 'doctor') {
    const staff = { id: 'staff-1', role, name: 'Test staff', email, identifier: email, pin: '1234', status: 'Active' };
    const query = {
      select: vi.fn().mockReturnThis(), neq: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), or: vi.fn().mockReturnThis(),
      limit: vi.fn((limit: number) => limit === 1
        ? { maybeSingle: async () => ({ data: staff, error: null }) }
        : Promise.resolve({ data: [staff], error: null }))
    };
    vi.spyOn(supabase.auth, 'signInWithPassword').mockResolvedValue({
      data: { user: null, session: null }, error: new AuthError('Invalid login credentials', 400)
    });
    vi.spyOn(supabase, 'from').mockReturnValue(query as unknown as ReturnType<typeof supabase.from>);
  }

  beforeEach(() => clearFailedAttempts(email));

  it.each(['nurse', 'doctor'] as const)('accepts a valid %s PIN', async (role) => {
    useMockStaff(role);
    await expect(authenticateUserSecure(email, '1234', role)).resolves.toMatchObject({ success: true, user: { role } });
  });

  it('rejects an incorrect staff PIN and reports the remaining attempts', async () => {
    useMockStaff('nurse');
    await expect(authenticateUserSecure(email, '9999', 'nurse')).resolves.toMatchObject({
      success: false, message: expect.stringContaining('4 attempts remaining')
    });
  });
});
