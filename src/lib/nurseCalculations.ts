import { NurseProfile, Booking, NurseLead, ServiceItem } from '../types';
import { generateNurseReferralCode } from './supabase';

export interface NurseFinancialMetrics {
  // Visits
  myVisits: Booking[];
  activeVisits: Booking[];
  completedVisits: Booking[];
  pendingApprovalVisits: Booking[];
  activeVisitsCount: number;
  completedVisitsCount: number;
  pendingApprovalVisitsCount: number;
  completedVisitsEarnings: number; // Strictly 70% service charge for visits verified & completed by this nurse
  pendingApprovalVisitsEarnings: number; // 70% for visits finished by nurse awaiting admin approval

  // Referrals
  myLeads: NurseLead[];
  myConvertedLeads: NurseLead[];
  myPatientLeads: NurseLead[];
  myConvertedPatientLeads: NurseLead[];
  myNurseLeads: NurseLead[];
  myConvertedNurseLeads: NurseLead[];
  completedReferredVisits: Booking[];
  completedReferredVisitsCount: number;
  totalLeadsCount: number;
  convertedLeadsCount: number;
  patientLeadsCount: number;
  patientConvertedCount: number;
  nurseLeadsCount: number;
  nurseConvertedCount: number;
  referralEarnings: number; // Strictly 10% on referred patient service completion

  // Totals
  totalMoney: number; // completedVisitsEarnings (70%) + referralEarnings (10% on completed referred patient visits)
  receivedEarnings: number;
  pendingEarnings: number;
  automaticPendingEarnings: number;
  totalPoints: number; // live points
  referralCode: string;
}

/**
 * Normalizes phone numbers to their last 10 digits for accurate cross-system matching.
 */
export function normalizePhone10(phone?: string | null): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

export function calculateNursePayout(received: number, pending: number, amount: number) {
  if (![received, pending, amount].every(Number.isFinite)) return null;
  const payoutPaise = Math.round(amount * 100);
  const pendingPaise = Math.round(pending * 100);
  if (payoutPaise <= 0 || payoutPaise > pendingPaise) return null;
  return {
    received: (Math.round(received * 100) + payoutPaise) / 100,
    pending: (pendingPaise - payoutPaise) / 100
  };
}

function isPendingNurseApproval(booking: Booking): boolean {
  return booking.status !== 'Completed' &&
    booking.status !== 'Cancelled' &&
    booking.status !== 'Rejected' &&
    (booking.nurseAcceptanceStatus === 'Service Done' || Boolean(booking.notes?.includes('Waiting for Admin Approval')));
}

/**
 * Normalizes service titles or IDs into canonical keys to detect identical procedures.
 */
export function normalizeServiceKey(serviceId?: string, serviceTitle?: string): string {
  const s = ((serviceId || '') + ' ' + (serviceTitle || '')).toLowerCase().replace(/[^a-z0-9]/g, '');
  if (s.includes('ryles') || s.includes('nasogastric')) return 'ryles-tube';
  if (s.includes('wound') || s.includes('dressing')) return 'wound-dressing';
  if (s.includes('catheter') || s.includes('foley')) return 'foleys-catheter';
  if (s.includes('saline') || s.includes('infusion')) return 'saline-infusion';
  if (s.includes('suture') || s.includes('stitch')) return 'suture-removal';
  if (s.includes('injection') || s.includes('iv') || s.includes('im')) return 'injection-administration';
  if (s.includes('vital')) return 'vital-monitoring';
  if (s.includes('elderly')) return 'elderly-care';
  if (s.includes('lab') || s.includes('diagnostic')) return 'lab-diagnostics';
  if (s.includes('doctor') || s.includes('consult')) return 'doctor-consult';
  return (serviceId || serviceTitle || 'service').toLowerCase().trim();
}

/**
 * Determines whether two bookings represent the same patient visit.
 */
export function areBookingsDuplicate(a: Booking, b: Booking): boolean {
  if (!a || !b) return false;
  if (a.id === b.id) return true;

  const phoneA = normalizePhone10(a.patientPhone);
  const phoneB = normalizePhone10(b.patientPhone);
  const nameA = (a.patientName || '').toLowerCase().trim();
  const nameB = (b.patientName || '').toLowerCase().trim();
  const srvA = normalizeServiceKey(a.serviceId, a.serviceTitle);
  const srvB = normalizeServiceKey(b.serviceId, b.serviceTitle);

  const samePhone = phoneA.length >= 10 && phoneB.length >= 10 && phoneA === phoneB;
  const sameName = Boolean(nameA && nameB && nameA === nameB);
  const sameService = srvA === srvB;

  if (!sameService) return false;
  if (!samePhone && !sameName) return false;

  // Active / open visits for the same patient and procedure
  const activeStatuses = new Set(['Pending', 'Assigned', 'In-Progress']);
  if (activeStatuses.has(a.status) && activeStatuses.has(b.status)) {
    return true;
  }

  // Same referring nurse referral
  if (a.referringNurseId && b.referringNurseId && a.referringNurseId === b.referringNurseId) {
    return true;
  }

  // Referral notes match
  if (a.notes && b.notes && a.notes.includes('Patient Referral') && b.notes.includes('Patient Referral')) {
    return true;
  }

  // Created on the same day (within 24 hours)
  if (a.createdAt && b.createdAt) {
    const diffHours = Math.abs(new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) / (1000 * 60 * 60);
    if (diffHours < 24) return true;
  }

  return false;
}

function getBookingScore(b: Booking): number {
  let score = 0;
  if (b.status === 'Completed') score += 50;
  else if (b.status === 'In-Progress') score += 40;
  else if (b.status === 'Assigned') score += 30;
  else if (b.status === 'Pending') score += 20;

  if (b.assignedNurseId) score += 10;
  if (b.nurseAcceptanceStatus === 'Accepted') score += 5;
  if (b.hasPrescription) score += 2;
  if (b.fullAddress && b.fullAddress.length > 5) score += 2;
  if (b.notes && b.notes.length > 5) score += 1;
  return score;
}

function mergeDuplicateBookings(preferred: Booking, secondary: Booking): Booking {
  return {
    ...secondary,
    ...preferred,
    patientPhone: preferred.patientPhone || secondary.patientPhone,
    patientName: preferred.patientName || secondary.patientName,
    fullAddress: preferred.fullAddress || secondary.fullAddress,
    area: preferred.area || secondary.area,
    serviceId: preferred.serviceId || secondary.serviceId,
    serviceTitle: preferred.serviceTitle || secondary.serviceTitle,
    assignedNurseId: preferred.assignedNurseId || secondary.assignedNurseId,
    assignedNurseName: preferred.assignedNurseName || secondary.assignedNurseName,
    referringNurseId: preferred.referringNurseId || secondary.referringNurseId,
    referringNurseName: preferred.referringNurseName || secondary.referringNurseName,
    referralBonusRupees: preferred.referralBonusRupees || secondary.referralBonusRupees,
    hasPrescription: preferred.hasPrescription || secondary.hasPrescription,
    prescriptionUrl: preferred.prescriptionUrl || secondary.prescriptionUrl,
    prescriptionFileName: preferred.prescriptionFileName || secondary.prescriptionFileName,
    notes: preferred.notes || secondary.notes
  };
}

/**
 * Universal deduplication engine for Bookings.
 * Merges duplicate entries into single high-fidelity bookings.
 */
export function deduplicateBookings(bookingList: Booking[] = []): Booking[] {
  if (!Array.isArray(bookingList) || bookingList.length === 0) return [];

  const result: Booking[] = [];
  const seenIds = new Set<string>();

  for (const b of bookingList) {
    if (!b || !b.id) continue;

    const existingIndex = result.findIndex((existing) => areBookingsDuplicate(existing, b));

    if (existingIndex === -1) {
      if (!seenIds.has(b.id)) {
        seenIds.add(b.id);
        result.push(b);
      }
    } else {
      const existing = result[existingIndex];
      const existingScore = getBookingScore(existing);
      const newScore = getBookingScore(b);

      if (newScore > existingScore) {
        seenIds.delete(existing.id);
        seenIds.add(b.id);
        result[existingIndex] = mergeDuplicateBookings(b, existing);
      } else {
        result[existingIndex] = mergeDuplicateBookings(existing, b);
      }
    }
  }

  return result;
}

/**
 * Universal deduplication engine for Nurse Leads.
 */
export function deduplicateLeads(leadsList: NurseLead[] = []): NurseLead[] {
  if (!Array.isArray(leadsList) || leadsList.length === 0) return [];

  const result: NurseLead[] = [];
  const seenIds = new Set<string>();

  for (const l of leadsList) {
    if (!l || !l.id) continue;

    const phone10 = normalizePhone10(l.patientPhone || l.referredNursePhone);
    const name = (l.patientName || l.referredNurseName || '').toLowerCase().trim();
    const srv = normalizeServiceKey(l.serviceId);

    const existingIndex = result.findIndex((ex) => {
      if (ex.id === l.id) return true;
      const exPhone = normalizePhone10(ex.patientPhone || ex.referredNursePhone);
      const exName = (ex.patientName || ex.referredNurseName || '').toLowerCase().trim();
      const exSrv = normalizeServiceKey(ex.serviceId);

      if (phone10 && exPhone && phone10 === exPhone && (srv === exSrv || !srv || !exSrv)) return true;
      if (name && exName && name === exName && l.nurseId === ex.nurseId) return true;
      return false;
    });

    if (existingIndex === -1) {
      if (!seenIds.has(l.id)) {
        seenIds.add(l.id);
        result.push(l);
      }
    } else {
      const existing = result[existingIndex];
      // If either record is Rejected or has rejectionReason, preserve the rejection
      if (l.status === 'Rejected' || Boolean(l.rejectionReason)) {
        result[existingIndex] = {
          ...existing,
          ...l,
          status: 'Rejected',
          rejectionReason: l.rejectionReason || existing.rejectionReason || 'Rejected by Admin review',
          adminNotes: l.adminNotes || existing.adminNotes
        };
      } else if (existing.status === 'Rejected' && l.status !== 'Converted') {
        result[existingIndex] = {
          ...l,
          ...existing,
          status: 'Rejected',
          rejectionReason: existing.rejectionReason || l.rejectionReason || 'Rejected by Admin review'
        };
      } else {
        const statusRank: Record<string, number> = { 'Converted': 4, 'Approved': 3, 'Pending Approval': 2, 'Pending': 2, 'Submitted': 2, 'Contacted': 2 };
        const exRank = statusRank[existing.status] || 0;
        const newRank = statusRank[l.status] || 0;

        if (newRank >= exRank) {
          result[existingIndex] = { ...existing, ...l };
        }
      }
    }
  }

  return result;
}

/**
 * Universal calculation engine that guarantees 100% synchronization of nurse amounts,
 * visits, leads, and points between NurseDashboard, AdminDashboard, and anywhere in the app.
 */
export function calculateNurseMetrics(
  nurse: NurseProfile,
  bookings: Booking[] = [],
  leads: NurseLead[] = [],
  services: ServiceItem[] = [],
  allNurses: NurseProfile[] = []
): NurseFinancialMetrics {
  return calculateMetricsFromUniqueRecords(nurse, deduplicateBookings(bookings), deduplicateLeads(leads), services, allNurses);
}

export function createNurseMetricsCalculator(
  bookings: Booking[], leads: NurseLead[], services: ServiceItem[], allNurses: NurseProfile[]
): (nurse: NurseProfile) => NurseFinancialMetrics {
  let uniqueBookings: Booking[] | undefined;
  let uniqueLeads: NurseLead[] | undefined;
  const cache = new WeakMap<NurseProfile, NurseFinancialMetrics>();

  return (nurse) => {
    const cached = cache.get(nurse);
    if (cached) return cached;

    uniqueBookings ??= deduplicateBookings(bookings);
    uniqueLeads ??= deduplicateLeads(leads);
    const metrics = calculateMetricsFromUniqueRecords(nurse, uniqueBookings, uniqueLeads, services, allNurses);
    cache.set(nurse, metrics);
    return metrics;
  };
}

function calculateMetricsFromUniqueRecords(
  nurse: NurseProfile, cleanBookings: Booking[], cleanLeads: NurseLead[], services: ServiceItem[], allNurses: NurseProfile[]
): NurseFinancialMetrics {
  const nurseId = nurse.id;
  const nurseNameClean = (nurse.name || '').toLowerCase().trim();
  const nursePhoneClean = (nurse.phone || '').replace(/\D/g, '');
  const nurseLast10 = nursePhoneClean.length >= 10 ? nursePhoneClean.slice(-10) : nursePhoneClean;

  // 1. Filter Bookings assigned to THIS nurse
  const myVisits = cleanBookings.filter((b) => {
    if (b.assignedNurseId) return b.assignedNurseId === nurseId;
    if (nursePhoneClean && (b as any).assignedNursePhone && (b as any).assignedNursePhone.replace(/\D/g, '').endsWith(nurseLast10)) return true;
    if (nurseNameClean && b.assignedNurseName && b.assignedNurseName.toLowerCase().includes(nurseNameClean)) return true;
    return false;
  });

  // Visits finished by nurse but awaiting admin verification
  const pendingApprovalVisits = myVisits.filter(isPendingNurseApproval);

  const activeVisits = myVisits.filter((b) =>
    (b.status === 'Assigned' || b.status === 'In-Progress') &&
    b.nurseAcceptanceStatus !== 'Service Done' &&
    !(b.notes && b.notes.includes('Waiting for Admin Approval'))
  );

  const completedVisits = myVisits.filter((b) => b.status === 'Completed');

  // 1. Completed visit earnings: strictly 70% of service charge for completed visits assigned to this nurse
  let completedVisitsEarnings = 0;
  completedVisits.forEach((visit) => {
    const procedure = services.find((s) => s.id === visit.serviceId);
    const fee = Number(visit.finalFee !== undefined && visit.finalFee !== null ? visit.finalFee : (visit.estimatedFee || (procedure ? procedure.priceNumber : 800)));
    completedVisitsEarnings += Math.round(fee * 0.70);
  });

  // Pending approval earnings (70% service charge awaiting admin verification)
  let pendingApprovalVisitsEarnings = 0;
  pendingApprovalVisits.forEach((visit) => {
    const procedure = services.find((s) => s.id === visit.serviceId);
    const fee = Number(visit.finalFee !== undefined && visit.finalFee !== null ? visit.finalFee : (visit.estimatedFee || (procedure ? procedure.priceNumber : 800)));
    pendingApprovalVisitsEarnings += Math.round(fee * 0.70);
  });

  // 2. Filter Leads submitted by THIS nurse
  // Strictly attribute leads submitted by this nurse; NEVER match referred nurse phone or patient phone to referring nurse
  const nurseRefCode = (nurse.referralCode || generateNurseReferralCode(nurse.name, nurse.id, nurse.phone || '')).toUpperCase();
  const nurseCleanRefCode = nurseRefCode.replace(/^XN-?/, '');

  const directLeads = cleanLeads.filter((l) => {
    if (l.nurseId && l.nurseId === nurseId) return true;
    if (l.nurseId) {
      const lCode = l.nurseId.toUpperCase();
      if (lCode === nurseRefCode || lCode.replace(/^XN-?/, '') === nurseCleanRefCode) return true;
    }
    const refNurseClean = (l.nurseId || '').replace(/\D/g, '');
    if (nurseLast10 && refNurseClean && refNurseClean.endsWith(nurseLast10)) return true;
    const lNursePhone = ((l as any).nursePhone || (l as any).referringNursePhone || '').replace(/\D/g, '');
    if (nurseLast10 && lNursePhone && lNursePhone.endsWith(nurseLast10)) return true;
    if (nurseNameClean && l.nurseName && l.nurseName.toLowerCase().trim() === nurseNameClean) return true;
    return false;
  });

  // 3. Find any direct bookings referred by this nurse without a twin lead record
  const unlinkedReferredBookings = cleanBookings.filter((b) => {
    const isDirectRef = Boolean(
      (b.referringNurseId && b.referringNurseId === nurseId) ||
      (nursePhoneClean && (b as any).referringNursePhone && (b as any).referringNursePhone.replace(/\D/g, '').endsWith(nurseLast10)) ||
      (nurseNameClean && b.referringNurseName && b.referringNurseName.toLowerCase().includes(nurseNameClean))
    );
    if (!isDirectRef) return false;

    const hasLead = directLeads.some((l) => {
      const lPhone = normalizePhone10(l.patientPhone);
      const bPhone = normalizePhone10(b.patientPhone);
      const lName = (l.patientName || '').toLowerCase().trim();
      const bName = (b.patientName || '').toLowerCase().trim();
      const cleanDigits = l.id.replace(/\D/g, '') || l.id.slice(-6);
      if (b.id === `BK-${cleanDigits.slice(-6)}` || b.id === `BK-${cleanDigits.slice(-4)}` || b.id === `BK-${cleanDigits}`) return true;
      if (lPhone && bPhone && lPhone === bPhone && lPhone.length >= 10) return true;
      if (lName && bName && lName === bName) return true;
      return false;
    });

    return !hasLead;
  });

  const virtualLeads: NurseLead[] = unlinkedReferredBookings.map((b) => ({
    id: `REF-${b.id}`,
    nurseId: nurseId,
    patientName: b.patientName,
    patientPhone: b.patientPhone,
    serviceId: b.serviceId || 'saline-infusion',
    area: b.area,
    submittedAt: b.createdAt || new Date().toISOString(),
    status: b.status === 'Completed' ? 'Converted' : (b.status === 'Rejected' ? 'Rejected' : 'Approved'),
    referralType: 'patient',
    leadValueRupees: Number(b.finalFee ?? b.estimatedFee) || 800,
    pointsAwarded: 50,
    referralCommissionRupees: Number(b.referralBonusRupees) || Math.round((Number(b.finalFee ?? b.estimatedFee) || 800) * 0.10)
  }));

  const myLeads = deduplicateLeads([...directLeads, ...virtualLeads]);
  const myPatientLeads = myLeads.filter((l) => l.referralType !== 'nurse' && !l.referredNursePhone);

  // Colleague nurse referrals from leads plus registered nurses where referredByNurseId === nurseId
  const directNurseLeads = myLeads.filter((l) => l.referralType === 'nurse' || Boolean(l.referredNursePhone));
  const extraNurseLeads: NurseLead[] = [];
  if (allNurses && allNurses.length > 0) {
    const colleagues = allNurses.filter((n) => {
      if (!n || n.id === nurse.id) return false;
      const refId = (n.referredByNurseId || '').trim();
      const refName = (n.referredByNurseName || '').toLowerCase().trim();
      if (refId) {
        if (refId === nurseId) return true;
        const cleanRef = refId.toUpperCase();
        if (cleanRef === nurseRefCode || cleanRef.replace(/^XN-?/, '') === nurseCleanRefCode) return true;
        const refPhoneDigits = refId.replace(/\D/g, '');
        if (nurseLast10 && refPhoneDigits && (refPhoneDigits === nurseLast10 || refPhoneDigits.endsWith(nurseLast10))) return true;
      }
      if (refName && nurseNameClean && (refName === nurseNameClean || refName.includes(nurseNameClean) || nurseNameClean.includes(refName))) return true;
      return false;
    });
    colleagues.forEach((colleague) => {
      const cPhone = normalizePhone10(colleague.phone);
      const cName = (colleague.name || '').toLowerCase().trim();
      const alreadyPresent = directNurseLeads.some((l) => {
        const lPhone = normalizePhone10(l.referredNursePhone || l.patientPhone);
        const lName = (l.referredNurseName || l.patientName || '').toLowerCase().trim();
        return (cPhone && lPhone && cPhone === lPhone) || (cName && lName && cName === lName);
      });
      if (!alreadyPresent) {
        const isConverted = colleague.certificateVerified || colleague.status === 'Active';
        extraNurseLeads.push({
          id: `REF-NR-${colleague.id}`,
          nurseId: nurseId,
          referredNurseName: colleague.name,
          referredNursePhone: colleague.phone,
          patientName: colleague.name,
          patientPhone: colleague.phone,
          serviceId: 'saline-infusion',
          area: colleague.serviceArea || 'Gachibowli',
          submittedAt: colleague.createdAt || new Date().toISOString(),
          status: isConverted ? 'Approved' : 'Pending Approval',
          referralType: 'nurse',
          leadValueRupees: 50,
          pointsAwarded: 50,
          referralCommissionRupees: 50
        });
      }
    });
  }

  const myNurseLeads = deduplicateLeads([...directNurseLeads, ...extraNurseLeads]);
  const myAllLeadsCombined = deduplicateLeads([...myLeads, ...extraNurseLeads]);

  // 4. Strictly find all COMPLETED bookings for patients referred by THIS nurse
  // Referral earnings are strictly 10% and ONLY awarded on referred patient service completion
  const referredVisits = cleanBookings.filter((b) => {
    if (b.referringNurseId) return b.referringNurseId === nurseId;
    // Check direct nurse referral on the booking
    const isDirectRef = Boolean(
      (nursePhoneClean && (b as any).referringNursePhone && (b as any).referringNursePhone.replace(/\D/g, '').endsWith(nurseLast10)) ||
      (nurseNameClean && b.referringNurseName && b.referringNurseName.toLowerCase().includes(nurseNameClean))
    );

    // Check matching patient lead submitted by this nurse
    const isMatchedLeadRef = !isDirectRef && myPatientLeads.some((l) => {
      const lPhone = normalizePhone10(l.patientPhone);
      const bPhone = normalizePhone10(b.patientPhone);
      const lName = (l.patientName || '').toLowerCase().trim();
      const bName = (b.patientName || '').toLowerCase().trim();
      const cleanLeadDigits = l.id.replace(/\D/g, '') || l.id.slice(-6);

      if (b.id === `BK-${cleanLeadDigits.slice(-6)}` || b.id === `BK-${cleanLeadDigits.slice(-4)}` || b.id === `BK-${cleanLeadDigits}`) return true;
      if (lPhone && bPhone && lPhone === bPhone && lPhone.length >= 10) return true;
      if (lName && bName && lName === bName) return true;
      return false;
    });

    return isDirectRef || isMatchedLeadRef;
  });
  const completedReferredVisits = referredVisits.filter((b) => b.status === 'Completed');

  // Strictly 10% on referred patient service completion
  const referralShare = (visit: Booking) => {
    const procedure = services.find((s) => s.id === visit.serviceId);
    const fee = Number(visit.finalFee ?? visit.estimatedFee ?? procedure?.priceNumber ?? 800);
    return Math.round(fee * 0.10);
  };
  const calculatedReferralEarnings = completedReferredVisits.reduce((sum, visit) => sum + referralShare(visit), 0);
  // Converted Patient Leads (Completed service booking or marked Converted)
  const myConvertedPatientLeads = myPatientLeads.filter((l) => {
    if (l.status === 'Rejected' || Boolean(l.rejectionReason)) return false;
    const lPhone = normalizePhone10(l.patientPhone);
    const lName = (l.patientName || '').toLowerCase().trim();
    const cleanLeadDigits = l.id.replace(/\D/g, '') || l.id.slice(-6);

    const hasCompletedVisit = completedReferredVisits.some((b) => {
      if (b.id === `BK-${cleanLeadDigits.slice(-6)}` || b.id === `BK-${cleanLeadDigits.slice(-4)}` || b.id === `BK-${cleanLeadDigits}`) return true;
      const bPhone = normalizePhone10(b.patientPhone);
      if (lPhone && bPhone && lPhone === bPhone && lPhone.length >= 10) return true;
      const bName = (b.patientName || '').toLowerCase().trim();
      if (lName && bName && lName === bName) return true;
      return false;
    });

    return hasCompletedVisit || l.status === 'Converted';
  });

  // Converted Colleague Nurse Leads (Approved or Converted)
  const myConvertedNurseLeads = myNurseLeads.filter((l) => {
    if (l.status === 'Rejected' || Boolean(l.rejectionReason)) return false;
    return l.status === 'Converted' || l.status === 'Approved';
  });

  const myConvertedLeads = deduplicateLeads([
    ...myConvertedPatientLeads,
    ...myConvertedNurseLeads
  ]);

  // Total points: live points earned from completed patient referrals and approved colleague nurses (+50 pts each)
  const basePointsFromLeads = myConvertedLeads.reduce((acc, l) => acc + (Number(l.pointsAwarded) || 50), 0);
  const totalPoints = (nurse.pointsEarned !== undefined && nurse.pointsEarned !== null && !isNaN(Number(nurse.pointsEarned)))
    ? Math.max(Number(nurse.pointsEarned), basePointsFromLeads)
    : basePointsFromLeads;

  // Granular Patient vs Nurse Lead & Conversion Counts
  const patientLeadsCount = myPatientLeads.length > 0
    ? myPatientLeads.length
    : (nurse.patientLeads != null && !isNaN(Number(nurse.patientLeads))
        ? Number(nurse.patientLeads)
        : (myNurseLeads.length === 0 && nurse.totalLeads != null && !isNaN(Number(nurse.totalLeads)) ? Number(nurse.totalLeads) : 0));

  const patientConvertedCount = myConvertedPatientLeads.length > 0
    ? myConvertedPatientLeads.length
    : (nurse.patientConverted != null && !isNaN(Number(nurse.patientConverted))
        ? Number(nurse.patientConverted)
        : (myConvertedNurseLeads.length === 0 && nurse.convertedLeads != null && !isNaN(Number(nurse.convertedLeads)) ? Number(nurse.convertedLeads) : 0));

  const nurseLeadsCount = myNurseLeads.length > 0
    ? myNurseLeads.length
    : (nurse.nurseLeads != null && !isNaN(Number(nurse.nurseLeads)) ? Number(nurse.nurseLeads) : 0);

  const nurseConvertedCount = myConvertedNurseLeads.length > 0
    ? myConvertedNurseLeads.length
    : (nurse.nurseConverted != null && !isNaN(Number(nurse.nurseConverted)) ? Number(nurse.nurseConverted) : 0);

  // Accurate Leads & Referrals Overall Totals
  const totalLeadsCount = (myPatientLeads.length > 0 || myNurseLeads.length > 0)
    ? (myPatientLeads.length + myNurseLeads.length)
    : (nurse.totalLeads != null && !isNaN(Number(nurse.totalLeads)) ? Number(nurse.totalLeads) : (patientLeadsCount + nurseLeadsCount));

  const convertedLeadsCount = (myConvertedPatientLeads.length > 0 || myConvertedNurseLeads.length > 0)
    ? (myConvertedPatientLeads.length + myConvertedNurseLeads.length)
    : (nurse.convertedLeads != null && !isNaN(Number(nurse.convertedLeads)) ? Number(nurse.convertedLeads) : (patientConvertedCount + nurseConvertedCount));

  const referralCode = nurse.referralCode || generateNurseReferralCode(nurse.name, nurse.id, nurse.phone || '');

  const finalReferralEarnings = completedReferredVisits.length > 0
    ? calculatedReferralEarnings
    : (nurse.referralEarningsRupees || 0);
  const finalTotalMoney = completedVisitsEarnings + finalReferralEarnings;
  // Completed booking/referral earnings are owed until an admin records an actual payment.
  const automaticReceivedEarnings = Math.max(0, Number(nurse.earningsPaid) || 0);
  const receivedEarnings = nurse.receivedEarningsOverride ?? automaticReceivedEarnings;
  const automaticPendingEarnings = Math.max(0, finalTotalMoney - receivedEarnings);

  return {
    myVisits,
    activeVisits,
    completedVisits,
    pendingApprovalVisits,
    activeVisitsCount: activeVisits.length,
    completedVisitsCount: completedVisits.length,
    pendingApprovalVisitsCount: pendingApprovalVisits.length,
    completedVisitsEarnings,
    pendingApprovalVisitsEarnings,
    myLeads: myAllLeadsCombined,
    myConvertedLeads,
    myPatientLeads,
    myConvertedPatientLeads,
    myNurseLeads,
    myConvertedNurseLeads,
    completedReferredVisits,
    completedReferredVisitsCount: completedReferredVisits.length,
    totalLeadsCount,
    convertedLeadsCount,
    patientLeadsCount,
    patientConvertedCount,
    nurseLeadsCount,
    nurseConvertedCount,
    referralEarnings: finalReferralEarnings,
    totalMoney: finalTotalMoney,
    receivedEarnings,
    pendingEarnings: nurse.pendingEarningsOverride ?? automaticPendingEarnings,
    automaticPendingEarnings,
    totalPoints,
    referralCode
  };
}

/**
 * Accurately finds the registered nurse profile corresponding to a colleague nurse referral lead.
 */
export function findMatchingNurseForLead(lead: NurseLead, nursesList: NurseProfile[] = []): NurseProfile | undefined {
  if (!lead || !nursesList.length) return undefined;
  const lPhone10 = normalizePhone10(lead.referredNursePhone || lead.patientPhone);
  const lName = (lead.referredNurseName || lead.patientName || '').toLowerCase().trim();
  const cleanLName = lName.replace(/^nurse\s+/, '').trim();

  return nursesList.find((n) => {
    if (!n) return false;
    const nPhone10 = normalizePhone10(n.phone);
    const nName = (n.name || '').toLowerCase().trim();
    const cleanNName = nName.replace(/^nurse\s+/, '').trim();

    if (lPhone10 && nPhone10 && lPhone10 === nPhone10) return true;
    if (cleanLName && cleanNName && (cleanLName === cleanNName || cleanLName.includes(cleanNName) || cleanNName.includes(cleanLName))) return true;
    return false;
  });
}

/**
 * Accurately finds the colleague nurse referral lead corresponding to a nurse profile.
 */
export function findMatchingLeadForNurse(nurse: NurseProfile, leadsList: NurseLead[] = []): NurseLead | undefined {
  if (!nurse || !leadsList.length) return undefined;
  const nPhone10 = normalizePhone10(nurse.phone);
  const nName = (nurse.name || '').toLowerCase().trim();
  const cleanNName = nName.replace(/^nurse\s+/, '').trim();

  return leadsList.find((l) => {
    if (!l) return false;
    const isNurseRef = l.referralType === 'nurse' || Boolean(l.referredNursePhone);
    if (!isNurseRef) return false;

    const lPhone10 = normalizePhone10(l.referredNursePhone || l.patientPhone);
    const lName = (l.referredNurseName || l.patientName || '').toLowerCase().trim();
    const cleanLName = lName.replace(/^nurse\s+/, '').trim();

    if (nPhone10 && lPhone10 && nPhone10 === lPhone10) return true;
    if (cleanNName && cleanLName && (cleanNName === cleanLName || cleanNName.includes(cleanLName) || cleanLName.includes(cleanNName))) return true;
    if (nurse.referredByNurseId && l.nurseId === nurse.referredByNurseId) {
      if (nPhone10 && lPhone10 && nPhone10 === lPhone10) return true;
      if (cleanNName && cleanLName && cleanNName === cleanLName) return true;
    }
    return false;
  });
}

/**
 * Accurately finds the booking corresponding to a patient referral lead.
 */
function patientReferralMatchScore(lead: NurseLead, booking: Booking): number {
  if (lead.referralType === 'nurse' || lead.referredNursePhone) return 0;
  const digits = lead.id.replace(/\D/g, '') || lead.id.slice(-6);
  if (booking.id === `BK-${digits}` || lead.id === `LEAD-BK-${booking.id.replace(/^BK-/, '')}`
      || lead.id === `RP-${booking.id.replace(/^BK-/, '')}`) return 100;
  if (booking.id === `BK-${digits.slice(-6)}`) return 95;
  if (booking.id === `BK-${digits.slice(-4)}`) return 80;
  const lp = normalizePhone10(lead.patientPhone), bp = normalizePhone10(booking.patientPhone);
  if (lp && bp && lp !== bp) return 0;
  if (lead.serviceId && booking.serviceId && lead.serviceId !== booking.serviceId) return 0;
  const ln = (lead.patientName || '').toLowerCase().trim(), bn = (booking.patientName || '').toLowerCase().trim();
  if (lp && bp && lp === bp) return ln && bn && ln === bn ? 60 : 50;
  return ln && bn && ln === bn ? 20 : 0;
}

function uniqueBestMatch<T>(items: T[], score: (item: T) => number): T | undefined {
  const ranked = items.map(item => ({ item, score: score(item) })).filter(x => x.score > 0).sort((a, b) => b.score - a.score);
  return ranked[0] && ranked[0].score !== ranked[1]?.score ? ranked[0].item : undefined;
}

export function findMatchingBookingForPatientLead(lead: NurseLead, bookingsList: Booking[] = []): Booking | undefined {
  return uniqueBestMatch(bookingsList, booking => patientReferralMatchScore(lead, booking));
}

export function findMatchingLeadForPatientBooking(booking: Booking, leadsList: NurseLead[] = []): NurseLead | undefined {
  return uniqueBestMatch(leadsList, lead => patientReferralMatchScore(lead, booking));
}
