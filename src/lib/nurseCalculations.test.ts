import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '@supabase/supabase-js';
import type { Booking, NurseEarningsChange, NurseProfile } from '../types';
import { calculateNurseMetrics, calculateNursePayout, createNurseMetricsCalculator } from './nurseCalculations';
import { dbFetchNurseEarningsHistory, dbFetchNurses, dbRecordNurseEarningsChange, dbUpdateNurseById, SettlementAdminVerificationRequired, supabase, verifySettlementAdmin } from './supabase';

const nurse: NurseProfile = {
  id: 'nurse-1', name: 'Test Nurse', phone: '', email: '', qualification: 'Registered Nurse',
  experienceYears: 3, serviceArea: 'Madhapur', status: 'Active', totalLeads: 0, convertedLeads: 0,
  totalReferrals: 0, pointsEarned: 0, referralEarningsRupees: 0, rating: 0, certificateVerified: true
};

const completed: Booking = {
  id: 'booking-1', createdAt: '2026-12-10', patientName: 'First Patient', patientPhone: '',
  serviceId: 'saline-infusion', serviceTitle: 'Infusion', area: 'Madhapur', fullAddress: '',
  hasPrescription: false, status: 'Completed', estimatedFee: 1000,
  assignedNurseId: nurse.id, referringNurseId: nurse.id
};

const awaitingApproval: Booking = {
  ...completed, id: 'booking-2', patientName: 'Second Patient', status: 'In-Progress',
  nurseAcceptanceStatus: 'Service Done', estimatedFee: 500
};

function testSession(id: string, appMetadata: Session['user']['app_metadata']): Session {
  return {
    access_token: 'test-access-token', refresh_token: 'test-refresh-token', expires_in: 3600, token_type: 'bearer',
    user: { id, app_metadata: appMetadata, user_metadata: {}, aud: 'authenticated', created_at: '' }
  };
}

afterEach(() => vi.restoreAllMocks());

describe('nurse earnings', () => {
  it('reuses roster totals while keeping booking deduplication and nurse-specific overrides', () => {
    const bookings = [completed, completed, awaitingApproval];
    const calculateForRoster = createNurseMetricsCalculator(bookings, [], [], []);
    const calculated = calculateForRoster(nurse);

    expect(calculated).toEqual(calculateNurseMetrics(nurse, bookings));
    expect(calculateForRoster(nurse)).toBe(calculated);
    expect(calculateForRoster({ ...nurse, receivedEarningsOverride: 0 })).toMatchObject({ receivedEarnings: 0 });
  });
  it('moves duty and referral earnings from pending to received on approval', () => {
    const bookings = [completed, awaitingApproval];
    expect(calculateNurseMetrics(nurse, bookings)).toMatchObject({ receivedEarnings: 800, pendingEarnings: 400 });
    expect(calculateNurseMetrics(nurse, [completed, { ...awaitingApproval, status: 'Completed' }]))
      .toMatchObject({ receivedEarnings: 1200, pendingEarnings: 0 });
  });

  it('uses automatic and manual amounts independently, including manual zero', () => {
    const bookings = [completed, awaitingApproval];
    expect(calculateNurseMetrics({ ...nurse, receivedEarningsOverride: 0 }, bookings))
      .toMatchObject({ receivedEarnings: 0, pendingEarnings: 400 });
    expect(calculateNurseMetrics({ ...nurse, receivedEarningsOverride: null, pendingEarningsOverride: 123.45 }, bookings))
      .toMatchObject({ receivedEarnings: 800, pendingEarnings: 123.45 });
  });

  it('honors booking ownership IDs when display names overlap', () => {
    const anotherNurseBooking = {
      ...completed, assignedNurseId: 'nurse-2', referringNurseId: 'nurse-2',
      assignedNurseName: nurse.name, referringNurseName: nurse.name
    };
    expect(calculateNurseMetrics(nurse, [anotherNurseBooking])).toMatchObject({ receivedEarnings: 0, pendingEarnings: 0 });
  });
});

describe('nurse address and earnings persistence', () => {
  it('reads back saved addresses and statuses with stale linked account details', async () => {
    const row = {
      id: nurse.id, name: nurse.name, service_area: nurse.serviceArea, village: 'Old Village', status: 'Active',
      certificate_verified: true, certificate_url: '/certificate.pdf', received_earnings_override: 0, pending_earnings_override: null
    };
    const account = { id: nurse.id, role: 'nurse', village: 'Old Village', status: 'Active', certificate_verified: true };
    const nurseUpdate = vi.fn((payload: Record<string, unknown>) => ({
      eq: (_field: string, id: string) => ({
        select: () => ({
          maybeSingle: async () => {
            if (id !== row.id) return { data: null, error: null };
            Object.assign(row, payload);
            return { data: { id }, error: null };
          }
        })
      })
    }));
    vi.spyOn(supabase, 'from').mockImplementation((table) => (table === 'nurses' ? {
      update: nurseUpdate,
      select: () => ({ order: async () => ({ data: [row], error: null }) })
    } : {
      update: () => ({ eq: async () => ({ error: null }) }),
      select: () => ({ eq: async () => ({ data: [account], error: null }) })
    }) as unknown as ReturnType<typeof supabase.from>);

    expect(await dbUpdateNurseById(nurse.id, {
      serviceArea: 'Kondapur', city: 'Non-Hyderabad', district: 'Medchal', mandal: 'Shamirpet', village: ''
    })).toBe(true);
    expect(await dbFetchNurses()).toMatchObject([{
      serviceArea: 'Kondapur', city: 'Non-Hyderabad', district: 'Medchal', mandal: 'Shamirpet', village: '',
      receivedEarningsOverride: 0, pendingEarningsOverride: null
    }]);
    for (const status of ['Pending Verification', 'Rejected', 'Active']) {
      expect(await dbUpdateNurseById(nurse.id, { status, certificateUrl: '/certificate.pdf' })).toBe(true);
      expect(await dbFetchNurses()).toMatchObject([{
        status, certificateVerified: status === 'Active', certificateUrl: '/certificate.pdf'
      }]);
    }
    expect(await dbUpdateNurseById('missing-nurse', { serviceArea: 'Kondapur' })).toBe(false);
  });
});

describe('settlement history', () => {
  const change: NurseEarningsChange = {
    received: 950.5, pending: 249.5, previousReceived: null, previousPending: null,
    automaticReceived: 800, automaticPending: 400, reason: '  Partial payout for December visits  '
  };

  it('moves exactly the payout amount from pending to received', () => {
    expect(calculateNursePayout(800, 400, 150.51)).toEqual({ received: 950.51, pending: 249.49 });
    expect(calculateNursePayout(800, 400, 400)).toEqual({ received: 1200, pending: 0 });
    expect(calculateNursePayout(800, 400, 400.01)).toBeNull();
    expect(calculateNursePayout(800, 400, 0)).toBeNull();
  });

  it('requires a trusted admin role when verifying in the payout form', async () => {
    const session = testSession('admin-auth-user', { role: 'nurse' });
    session.user.user_metadata.role = 'admin';
    const signIn = vi.spyOn(supabase.auth, 'signInWithPassword').mockResolvedValue({ data: { session, user: session.user }, error: null });
    const signOut = vi.spyOn(supabase.auth, 'signOut').mockResolvedValue({ error: null });
    await expect(verifySettlementAdmin(' admin@example.test ', 'example-password')).rejects.toThrow('needs the admin role');
    expect(signIn).toHaveBeenCalledWith({ email: 'admin@example.test', password: 'example-password' });
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('sends the paired balance changes and reason in one authenticated RPC', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: testSession('admin-auth-user', { role: 'admin' }) }, error: null
    });
    const rpc = vi.spyOn(supabase, 'rpc').mockResolvedValue({ data: null, error: null } as Awaited<ReturnType<typeof supabase.rpc>>);
    await dbRecordNurseEarningsChange(nurse.id, change);
    expect(rpc).toHaveBeenCalledExactlyOnceWith('record_nurse_earnings_change', {
      p_nurse_id: nurse.id, p_received: 950.5, p_pending: 249.5,
      p_expected_received: null, p_expected_pending: null,
      p_automatic_received: 800, p_automatic_pending: 400, p_reason: 'Partial payout for December visits'
    });
  });

  it('blocks a legacy PIN session from writing or reading a protected settlement', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({ data: { session: null }, error: null });
    const rpc = vi.spyOn(supabase, 'rpc');
    const from = vi.spyOn(supabase, 'from');
    await expect(dbRecordNurseEarningsChange(nurse.id, change)).rejects.toBeInstanceOf(SettlementAdminVerificationRequired);
    await expect(dbFetchNurseEarningsHistory(nurse.id)).rejects.toThrow('verified nurse');
    expect(rpc).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
  });

  it('reads the signed balance change and reason for a securely linked nurse', async () => {
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: testSession('auth-user-id', { role: 'nurse', nurse_id: nurse.id }) },
      error: null
    });
    const eq = vi.fn(() => ({ order: () => ({ order: async () => ({ data: [{
      id: 1, bucket: 'pending', previous_amount: '400', new_amount: '249.50', automatic: false,
      reason: 'Partial payout for December visits', recorded_at: '2026-12-12T10:00:00Z'
    }], error: null }) }) }));
    vi.spyOn(supabase, 'from').mockReturnValue({ select: () => ({ eq }) } as unknown as ReturnType<typeof supabase.from>);
    await expect(dbFetchNurseEarningsHistory(nurse.id)).resolves.toMatchObject([{
      id: '1', bucket: 'pending', previousAmount: 400, newAmount: 249.5, reason: 'Partial payout for December visits'
    }]);
    expect(eq).toHaveBeenCalledWith('nurse_id', nurse.id);
  });
});
