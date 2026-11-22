import { describe, expect, it } from 'vitest';
import { AppUser, Booking, NurseLead } from '../types';
import { getReferralVisitState, reconcilePatientReferral } from './referralLifecycle';
import { findMatchingBookingForPatientLead, findMatchingLeadForPatientBooking } from './nurseCalculations';

const partner = { id: 'partner-1', role: 'doctor', commissionPercent: 20 } as AppUser;
const lead: NurseLead = { id: 'PT-123456', submittedAt: '', status: 'Approved', partnerId: partner.id,
  patientName: 'Test Patient', patientPhone: '9000000001', billedAmount: 0 };
const booking: Booking = { id: 'BK-123456', createdAt: '', patientName: 'Test Patient', patientPhone: '9000000001',
  status: 'Assigned', assignedNurseId: 'rn-1', serviceId: 'saline-infusion', serviceTitle: 'Infusion',
  area: '', fullAddress: '', hasPrescription: false, estimatedFee: 1200 };

describe('referral assignment and service lifecycle', () => {
  it('removes Assign Nurse after assignment, even when the referral row is stale', () => {
    const synced = reconcilePatientReferral(lead, [booking], [partner]);
    expect(synced.assignedNurseId).toBe('rn-1');
    expect(getReferralVisitState(synced, [booking])).toMatchObject({ canAssign: false, label: 'Nurse assigned' });
  });
  it('removes Assign Nurse after completion and recovers the real final bill and commission', () => {
    const completed = { ...booking, status: 'Completed' as const, finalFee: 1500 };
    const synced = reconcilePatientReferral(lead, [completed], [partner]);
    expect(synced).toMatchObject({ status: 'Converted', billedAmount: 1500, referralCommissionRupees: 300, pointsAwarded: 0 });
    expect(getReferralVisitState(synced, [completed])).toMatchObject({ canAssign: false, completed: true, label: 'Completed' });
  });
  it('uses the saved service fee when an old completed referral has no bill', () => {
    expect(reconcilePatientReferral(lead, [{ ...booking, status: 'Completed' }], [partner]).referralCommissionRupees).toBe(240);
  });
  it('keeps genuine zero bills and zero commission rates', () => {
    expect(reconcilePatientReferral(lead, [{ ...booking, status: 'Completed', finalFee: 0 }], [partner]).referralCommissionRupees).toBe(0);
    expect(reconcilePatientReferral(lead, [{ ...booking, status: 'Completed' }], [{ ...partner, commissionPercent: 0 }]).referralCommissionRupees).toBe(0);
  });
  it('clears commission on cancellation and does not offer assignment', () => {
    const cancelled = { ...booking, status: 'Cancelled' as const };
    const synced = reconcilePatientReferral({ ...lead, referralCommissionRupees: 240 }, [cancelled], [partner]);
    expect(synced.status).toBe('Rejected');
    expect(synced.referralCommissionRupees).toBe(0);
    expect(getReferralVisitState(synced, [cancelled]).canAssign).toBe(false);
  });
  it('does not offer assignment while awaiting completion approval', () => {
    expect(getReferralVisitState(lead, [{ ...booking, assignedNurseId: undefined, nurseAcceptanceStatus: 'Service Done' }]).canAssign).toBe(false);
  });
  it('allows dispatch of an approved unassigned patient', () => {
    expect(getReferralVisitState(lead, [{ ...booking, status: 'Pending', assignedNurseId: undefined }]).canAssign).toBe(true);
  });
  it('keeps completed referrals closed even when the booking is not available', () => {
    expect(getReferralVisitState({ ...lead, status: 'Converted' }, []).canAssign).toBe(false);
  });
  it('does not convert a nurse recruitment referral into a patient visit', () => {
    const nurseLead = { ...lead, referralType: 'nurse' as const };
    expect(reconcilePatientReferral(nurseLead, [{ ...booking, status: 'Completed' }], [partner])).toEqual(nurseLead);
  });
  it('is repeatable without accumulating commission', () => {
    const completed = { ...booking, status: 'Completed' as const };
    const first = reconcilePatientReferral(lead, [completed], [partner]);
    expect(reconcilePatientReferral(first, [completed], [partner])).toEqual(first);
  });
});

describe('patient referral matching', () => {
  it('prefers the linked booking over an earlier visit with the same phone', () => {
    const other = { ...booking, id: 'BK-999999', status: 'Completed' as const };
    expect(findMatchingBookingForPatientLead(lead, [other, booking])?.id).toBe(booking.id);
    expect(findMatchingLeadForPatientBooking(booking, [{ ...lead, id: 'PT-999999' }, lead])?.id).toBe(lead.id);
  });
  it('prefers a complete booking ID over a legacy shortened ID', () => {
    expect(findMatchingBookingForPatientLead(lead, [{ ...booking, id: 'BK-3456' }, booking])?.id).toBe(booking.id);
  });
  it('does not pick an arbitrary visit when patient details are ambiguous', () => {
    expect(findMatchingBookingForPatientLead({ ...lead, id: 'PT-000000' }, [booking, { ...booking, id: 'BK-999999' }])).toBeUndefined();
  });
  it('does not match a different patient solely by name', () => {
    expect(findMatchingBookingForPatientLead({ ...lead, id: 'PT-000000', patientPhone: '9000000002' }, [booking])).toBeUndefined();
  });
});
