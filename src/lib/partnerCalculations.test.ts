import { describe, expect, it } from 'vitest';
import { AppUser, NurseLead } from '../types';
import { getPartnerCommission } from './partnerCalculations';
import { mapLeadRow, mapBookingRow } from './supabase';

const lead: NurseLead = { id: 'test', submittedAt: '', status: 'Approved', billedAmount: 2000 };
const partner = (commissionPercent: number) => ({ commissionPercent } as AppUser);

describe('shared partner billing', () => {
  it('updates earnings when the configured rate changes', () => {
    expect(getPartnerCommission(lead, partner(10)).amount).toBe(200);
    expect(getPartnerCommission(lead, partner(15)).amount).toBe(300);
  });
  it('respects a configured zero rate and a zero bill', () => {
    expect(getPartnerCommission({ ...lead, referralCommissionRupees: 100 }, partner(0)).amount).toBe(0);
    expect(getPartnerCommission({ ...lead, billedAmount: 0 }, partner(10)).amount).toBe(0);
  });
  it('does not invent commission when data is missing', () => {
    expect(getPartnerCommission({ ...lead, billedAmount: undefined }).amount).toBe(0);
  });
});

describe('referral rows used by fetch and realtime', () => {
  it('preserves partner ownership, billing, notes and referral type', () => {
    const row = mapLeadRow({ id: 'test', partner_id: 'partner-test', billed_amount: 2400,
      notes: 'Saved note', referral_type: 'patient', status: 'Approved', submitted_at: '2026-11-22' });
    expect(row).toMatchObject({ partnerId: 'partner-test', billedAmount: 2400, notes: 'Saved note',
      referralType: 'patient', status: 'Approved' });
  });
  it('preserves zeros without injecting reward points, fees or demographics', () => {
    const row = mapLeadRow({ id: 'test', points_awarded: 0, referral_commission_rupees: 0, lead_value_rupees: 0 });
    expect(row.pointsAwarded).toBe(0);
    expect(row.referralCommissionRupees).toBe(0);
    expect(row.leadValueRupees).toBe(0);
    expect(row.patientAge).toBeUndefined();
    expect(row.patientGender).toBeUndefined();
    expect(row.experienceYears).toBeUndefined();
  });
});

it('keeps invoice and nurse acceptance fields in live booking updates', () => {
  const booking = mapBookingRow({ id: 'test', invoice_number: 'INV-test', invoice_url: '/invoice-test',
    nurse_acceptance_status: 'Accepted', number_of_visits: 3, estimated_fee: 0 });
  expect(booking).toMatchObject({ invoiceNumber: 'INV-test', invoiceUrl: '/invoice-test',
    nurseAcceptanceStatus: 'Accepted', numberOfVisits: 3, estimatedFee: 0 });
  expect(booking.patientAge).toBeUndefined();
});
