import { AppUser, Booking, NurseLead } from '../types';
import { findMatchingBookingForPatientLead } from './nurseCalculations';
import { getPartnerCommission } from './partnerCalculations';

export function getReferralVisitState(lead: NurseLead, bookings: Booking[]) {
  const isPatient = lead.referralType !== 'nurse' && !lead.referredNursePhone;
  const booking = isPatient ? findMatchingBookingForPatientLead(lead, bookings) : undefined;
  const completed = booking?.status === 'Completed' || (!booking && lead.status === 'Converted');
  const rejected = !completed && (booking
    ? booking.status === 'Rejected' || booking.status === 'Cancelled'
    : lead.status === 'Rejected');
  const assigned = !completed && !rejected && Boolean(booking
    ? booking.assignedNurseId || booking.status === 'In-Progress' || booking.nurseAcceptanceStatus === 'Service Done'
    : lead.assignedNurseId);
  const label = completed ? 'Completed' : rejected ? 'Rejected'
    : booking?.nurseAcceptanceStatus === 'Service Done' ? 'Awaiting completion approval'
    : booking?.status === 'In-Progress' ? 'In progress'
    : assigned ? 'Nurse assigned'
    : lead.status === 'Approved' ? 'Awaiting nurse assignment' : 'Pending review';
  return { booking, completed, rejected, assigned, label,
    canAssign: isPatient && !completed && !rejected && !assigned };
}

// Reading a saved booking also repairs the display of legacy referral rows.
export function reconcilePatientReferral(lead: NurseLead, bookings: Booking[], users: AppUser[]): NurseLead {
  const state = getReferralVisitState(lead, bookings);
  const booking = state.booking;
  if (!booking) return lead;
  const next: NurseLead = {
    ...lead,
    assignedNurseId: state.rejected ? undefined : booking.assignedNurseId,
    status: state.completed ? 'Converted' : state.rejected ? 'Rejected'
      : state.assigned ? 'Approved' : lead.status,
    rejectionReason: state.rejected ? booking.rejectionReason || lead.rejectionReason : undefined
  };
  if (state.completed || booking.invoiceNumber || booking.invoiceUrl || !Number(lead.billedAmount)) {
    next.billedAmount = Math.max(0, Number(booking.finalFee ?? booking.estimatedFee) || 0);
  }
  const partner = users.find(u => u.id === lead.partnerId || (lead.nurseId && u.id === lead.nurseId));
  if (lead.partnerId || partner?.role === 'doctor') {
    next.pointsAwarded = 0;
    next.referralCommissionRupees = state.rejected ? 0 : getPartnerCommission(next, partner).amount;
  }
  return next;
}
