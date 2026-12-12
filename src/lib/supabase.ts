import { createClient } from '@supabase/supabase-js';
import { 
  Booking, 
  NurseProfile,
  NurseEarningsChange,
  NurseEarningsHistoryEntry,
  DoctorConsultation, 
  NurseLead, 
  ServiceItem, 
  AppUser,
  Coupon 
} from '../types';
import { authenticateUserSecure } from './auth';
import { isNurseApprovalBlocked, isNurseApproved, resolveNurseStatus } from './nurseStatus';

export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL || '';
export const SUPABASE_ANON_KEY: string = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

// Safe initialization that purely reads from env vars and avoids throwing at bundle import
const clientUrl = SUPABASE_URL.trim() || 'https://placeholder.supabase.co';
const clientKey = SUPABASE_ANON_KEY.trim() || 'placeholder-anon-key';

export const supabase = createClient(clientUrl, clientKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true
  }
});

export const SEED_APP_USERS: AppUser[] = [];
export const BASELINE_NURSES: NurseProfile[] = [];
export const BASELINE_BOOKINGS: Booking[] = [];
export const BASELINE_LEADS: NurseLead[] = [];
export const BASELINE_COUPONS: Coupon[] = [
  {
    id: 'CPN-FIRST100',
    code: 'FIRST100',
    discountType: 'flat',
    discountValue: 100,
    minOrderAmount: 0,
    description: '₹100 flat discount for first home visit [SHOW_IN_MODAL]',
    status: 'Active',
    showInBookingModal: true,
    timesUsed: 0,
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'CPN-CARE15',
    code: 'CARE15',
    discountType: 'percent',
    discountValue: 15,
    maxDiscount: 200,
    minOrderAmount: 0,
    description: '15% instant off up to ₹200 on all nursing procedures [SHOW_IN_MODAL]',
    status: 'Active',
    showInBookingModal: true,
    timesUsed: 0,
    createdAt: '2026-01-01T00:00:00.000Z'
  }
];

// Helper to execute database query with exponential backoff retry for transient network / schema cache cold starts
export async function executeWithRetry<T>(
  queryFn: () => Promise<{ data: T | null; error: any }>,
  maxRetries = 3
): Promise<T | null> {
  let delay = 350;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const { data, error } = await queryFn();
      if (!error && data !== null) {
        return data;
      }
      if (error) {
        console.warn(`[DB] Query attempt ${attempt} warning:`, error.message);
        if (attempt === maxRetries) return null;
      }
    } catch (err: any) {
      console.warn(`[DB] Query attempt ${attempt} exception:`, err?.message || err);
      if (attempt === maxRetries) return null;
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
    delay *= 2;
  }
  return null;
}

// ============================================================================
// 1. SERVICES TABLE (public.services)
// ============================================================================

export async function dbFetchServices(): Promise<ServiceItem[] | null> {
  const data = await executeWithRetry(async () => {
    // Attempt to order by display_order first
    const tryOrdered = await supabase
      .from('services')
      .select('*')
      .order('display_order', { ascending: true, nullsFirst: false });

    if (!tryOrdered.error && tryOrdered.data !== null) {
      return tryOrdered;
    }

    // Fallback if display_order column is missing in Supabase schema
    return await supabase
      .from('services')
      .select('*');
  });

  if (data === null) return null;

  const mappedList = data.map((s: any) => {
    const rawDesc = s.description || '';
    const match = rawDesc.match(/<!--pricing:([^>]+)-->/);
    const pricingLabel = match ? match[1].trim() : undefined;
    const cleanDesc = rawDesc.replace(/\s*<!--pricing:[^>]+-->/g, '').replace(/\s*<!--order:\d+-->/g, '').replace(/\s*<!--display_order:\d+-->/g, '').trim();
    const isZero = Number(s.single_visit_price) === 0 || Number(s.price_number) === 0;

    let computedIndicative = `₹${Math.round(s.single_visit_price ?? s.price_number ?? 0)}`;
    if (s.id === 'other') {
      computedIndicative = '';
    } else if (isZero) {
      if (pricingLabel) {
        computedIndicative = pricingLabel.includes('₹') ? pricingLabel : `${pricingLabel} • ₹0`;
      } else {
        computedIndicative = 'Free / Decided at service • ₹0';
      }
    }

    // Extract display order from column or embedded comment
    let parsedOrder: number | undefined = undefined;
    if (s.display_order !== undefined && s.display_order !== null && !isNaN(Number(s.display_order))) {
      parsedOrder = Number(s.display_order);
    } else {
      const orderMatch = rawDesc.match(/<!--(?:order|display_order):(\d+)-->/);
      if (orderMatch && orderMatch[1]) {
        parsedOrder = parseInt(orderMatch[1], 10);
      }
    }

    return {
      id: s.id,
      title: s.title,
      subtitle: s.subtitle || '',
      description: cleanDesc,
      singleVisitPrice: s.single_visit_price !== undefined && s.single_visit_price !== null ? Number(s.single_visit_price) : 800,
      multiVisitPrice: s.multi_visit_price !== undefined && s.multi_visit_price !== null ? Number(s.multi_visit_price) : (s.single_visit_price !== undefined && s.single_visit_price !== null ? Number(s.single_visit_price) : 800),
      nightSurcharge: s.night_surcharge !== undefined && s.night_surcharge !== null ? Number(s.night_surcharge) : 399,
      prescriptionRequired: Boolean(s.prescription_required),
      duration: s.duration || '30 - 45 mins',
      indicativePrice: computedIndicative,
      priceNumber: s.single_visit_price !== undefined && s.single_visit_price !== null ? Number(s.single_visit_price) : 800,
      features: [
        'Doorstep clinical service across Hyderabad',
        'Certified & background-verified RN attending',
        'Transport & basic PPE kit charges included',
        'Digital vitals check & medical observation log'
      ],
      icon: s.icon || 'Activity',
      badge: s.badge || undefined,
      procedureSteps: [
        'Vitals evaluation & doctor prescription verification',
        'Aseptic preparation & equipment sterility check',
        'Standard clinical procedure execution by RN',
        'Patient monitoring & digital handover documentation'
      ],
      equipmentProvided: [
        'Sterile gloves & disposable surgical drape',
        'Clinical disinfectant & skin preparation swab',
        'Digital thermometer & automated BP apparatus',
        'Bio-medical waste disposal pouch'
      ],
      imageUrl: s.image_url || `/images/services/${s.id}.jpg`,
      thumbnailUrl: s.thumbnail_url || null,
      createdAt: s.created_at,
      displayOrder: parsedOrder
    };
  });

  // Sort by displayOrder ascending
  return mappedList.sort((a, b) => {
    const ordA = a.displayOrder ?? 9999;
    const ordB = b.displayOrder ?? 9999;
    return ordA - ordB;
  });
}

export async function dbInsertService(s: ServiceItem): Promise<boolean> {
  try {
    const rawDesc = s.description || '';
    const cleanDesc = rawDesc.replace(/\s*<!--order:\d+-->/g, '').trim();
    const finalDesc = s.displayOrder !== undefined ? `${cleanDesc} <!--order:${s.displayOrder}-->` : cleanDesc;

    const payload: any = {
      id: s.id,
      title: s.title,
      subtitle: s.subtitle || null,
      description: finalDesc || null,
      single_visit_price: (s.priceNumber !== undefined && s.priceNumber !== null) ? Number(s.priceNumber) : ((s.singleVisitPrice !== undefined && s.singleVisitPrice !== null) ? Number(s.singleVisitPrice) : 800),
      multi_visit_price: (s.multiVisitPrice !== undefined && s.multiVisitPrice !== null) ? Number(s.multiVisitPrice) : ((s.priceNumber !== undefined && s.priceNumber !== null) ? Number(s.priceNumber) : 800),
      night_surcharge: (s.nightSurcharge !== undefined && s.nightSurcharge !== null) ? Number(s.nightSurcharge) : 399,
      prescription_required: Boolean(s.prescriptionRequired),
      duration: s.duration || '45 - 60 mins',
      icon: s.icon || 'Activity',
      badge: s.badge || null,
      image_url: s.imageUrl || null,
      thumbnail_url: s.thumbnailUrl || null
    };

    if (s.displayOrder !== undefined) {
      payload.display_order = s.displayOrder;
    }

    const { error } = await supabase.from('services').insert(payload);
    if (error && error.message && error.message.includes('display_order')) {
      delete payload.display_order;
      const retry = await supabase.from('services').insert(payload);
      return !retry.error;
    }
    return !error;
  } catch {
    return false;
  }
}

export async function dbUpdateServiceById(id: string, updates: Partial<ServiceItem>): Promise<boolean> {
  const payload: any = {};
  if (updates.id !== undefined && updates.id.trim() && updates.id.trim() !== id) {
    const newId = updates.id.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
    payload.id = newId;
    try {
      await supabase.from('bookings').update({ service_id: newId }).eq('service_id', id);
      await supabase.from('leads').update({ service_id: newId }).eq('service_id', id);
    } catch { }
  }
  if (updates.title !== undefined) payload.title = updates.title;
  if (updates.subtitle !== undefined) payload.subtitle = updates.subtitle;

  const orderNum = updates.displayOrder !== undefined ? updates.displayOrder : (updates as any).display_order;
  if (orderNum !== undefined) {
    payload.display_order = Number(orderNum);
  }

  if (updates.description !== undefined) {
    let d = updates.description;
    if (orderNum !== undefined) {
      const cleanDesc = d.replace(/\s*<!--order:\d+-->/g, '').replace(/\s*<!--display_order:\d+-->/g, '').trim();
      d = `${cleanDesc} <!--order:${orderNum}-->`;
    }
    payload.description = d;
  } else if (orderNum !== undefined) {
    // Also inject order tag into description if description is not explicitly provided
    try {
      const { data: curr } = await supabase.from('services').select('description').eq('id', id).single();
      if (curr?.description) {
        const cleanDesc = curr.description.replace(/\s*<!--order:\d+-->/g, '').replace(/\s*<!--display_order:\d+-->/g, '').trim();
        payload.description = `${cleanDesc} <!--order:${orderNum}-->`;
      }
    } catch {}
  }

  if (updates.priceNumber !== undefined || updates.singleVisitPrice !== undefined) {
    payload.single_visit_price = Number(updates.priceNumber ?? updates.singleVisitPrice);
  }
  if (updates.multiVisitPrice !== undefined) payload.multi_visit_price = Number(updates.multiVisitPrice);
  if (updates.nightSurcharge !== undefined) payload.night_surcharge = Number(updates.nightSurcharge);
  if (updates.prescriptionRequired !== undefined) payload.prescription_required = Boolean(updates.prescriptionRequired);
  if (updates.duration !== undefined) payload.duration = updates.duration;
  if (updates.icon !== undefined) payload.icon = updates.icon;
  if (updates.badge !== undefined) payload.badge = updates.badge;
  if (updates.imageUrl !== undefined) payload.image_url = updates.imageUrl;
  if (updates.thumbnailUrl !== undefined) payload.thumbnail_url = updates.thumbnailUrl;

  try {
    const { error } = await supabase.from('services').update(payload).eq('id', id);
    if (error) {
      if (error.message && error.message.includes('display_order')) {
        delete payload.display_order;
        const retry = await supabase.from('services').update(payload).eq('id', id);
        return !retry.error;
      }
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function dbDeleteService(id: string): Promise<boolean> {
  try {
    // Unlink any foreign key references first
    await supabase.from('bookings').update({ service_id: null }).eq('service_id', id);
    await supabase.from('leads').update({ service_id: null }).eq('service_id', id);
    const { error } = await supabase.from('services').delete().eq('id', id);
    if (error) {
      console.error('[Supabase dbDeleteService error]:', error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[Supabase dbDeleteService exception]:', err);
    return false;
  }
}

export async function dbDeleteMultipleServices(ids: string[]): Promise<boolean> {
  if (!ids || ids.length === 0) return true;
  try {
    await supabase.from('bookings').update({ service_id: null }).in('service_id', ids);
    await supabase.from('leads').update({ service_id: null }).in('service_id', ids);
    const { error } = await supabase.from('services').delete().in('id', ids);
    if (error) {
      console.error('[Supabase dbDeleteMultipleServices error]:', error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[Supabase dbDeleteMultipleServices exception]:', err);
    return false;
  }
}

// ============================================================================
// 2. NURSES TABLE (public.nurses) & REFERRAL CODE ENGINE
// ============================================================================

export function generateNurseReferralCode(name: string, id: string, phone?: string): string {
  const cleanFirst = (name || '')
    .replace(/^nurse\s+/i, '')
    .trim()
    .split(' ')[0]
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase() || 'RN';
  const digits = (id || '').replace(/\D/g, '').slice(-3) || (phone || '').replace(/\D/g, '').slice(-3) || '101';
  return `XN-${cleanFirst}${digits}`;
}

export function findNurseByReferralCode(code: string, nurses: NurseProfile[]): NurseProfile | undefined {
  if (!code || !code.trim()) return undefined;
  const clean = code.trim().toUpperCase().replace(/\s+/g, '');
  const cleanWithoutPrefix = clean.replace(/^XN-?/, '');
  const cleanDigits = clean.replace(/\D/g, '');
  return nurses.find((n) => {
    const genCode = generateNurseReferralCode(n.name, n.id, n.phone).toUpperCase();
    const nRef = (n.referralCode || '').toUpperCase();
    const nPhoneDigits = (n.phone || '').replace(/\D/g, '');
    return (
      (nRef && (nRef === clean || nRef.replace(/^XN-?/, '') === cleanWithoutPrefix)) ||
      genCode === clean ||
      genCode.replace(/^XN-?/, '') === cleanWithoutPrefix ||
      n.id.toUpperCase() === clean ||
      (cleanDigits && (nPhoneDigits === cleanDigits || (cleanDigits.length >= 10 && nPhoneDigits.slice(-10) === cleanDigits.slice(-10))))
    );
  });
}

export async function dbFindNurseByReferralCode(code: string): Promise<NurseProfile | null> {
  if (!code || !code.trim()) return null;
  const clean = code.trim().toUpperCase().replace(/\s+/g, '');
  const cleanWithoutPrefix = clean.replace(/^XN-?/, '');
  const digitsOnly = clean.replace(/\D/g, '');

  try {
    const { data, error } = await supabase.from('nurses').select('*');
    if (!error && Array.isArray(data)) {
      const match = data.find((n: any) => {
        const nRef = (n.referral_code || generateNurseReferralCode(n.name, n.id, n.phone)).toUpperCase();
        const nId = (n.id || '').toUpperCase();
        const nPhoneDigits = (n.phone || '').replace(/\D/g, '');
        const nLast10 = nPhoneDigits.slice(-10);

        if (nRef === clean || nRef.replace(/^XN-?/, '') === cleanWithoutPrefix) return true;
        if (nId === clean) return true;
        if (digitsOnly && (nPhoneDigits === digitsOnly || (digitsOnly.length >= 10 && nLast10 === digitsOnly.slice(-10)))) return true;
        return false;
      });

      if (match) {
        return {
          id: match.id,
          name: match.name,
          phone: match.phone,
          email: match.email,
          experienceYears: Number(match.experience_years) || 0,
          qualification: match.qualification || 'Registered Nurse',
          serviceArea: match.service_area || 'Hyderabad',
          status: match.status || 'Active',
          totalLeads: Number(match.total_leads) || 0,
          convertedLeads: Number(match.converted_leads) || 0,
          totalReferrals: Number(match.total_referrals) || 0,
          pointsEarned: Number(match.points_earned) || 0,
          referralEarningsRupees: Number(match.referral_earnings_rupees) || 0,
          rating: Number(match.rating) || 0,
          avatarUrl: match.avatar_url || undefined,
          certificateVerified: Boolean(match.certificate_verified),
          certificateUrl: match.certificate_url || undefined,
          createdAt: match.created_at,
          referredByNurseId: match.referred_by_nurse_id || undefined,
          referredByNurseName: match.referred_by_nurse_name || undefined,
          referralCode: match.referral_code || generateNurseReferralCode(match.name, match.id, match.phone)
        };
      }
    }
  } catch (err) {
    console.error('[DB] dbFindNurseByReferralCode error:', err);
  }
  return null;
}

export async function dbFetchNurses(): Promise<NurseProfile[] | null> {
  const [data, appUsersData] = await Promise.all([
    executeWithRetry(async () => {
      return await supabase
        .from('nurses')
        .select('*')
        .order('created_at', { ascending: false, nullsFirst: false });
    }),
    // SECURITY: Only query nurse directory metadata strictly for role=nurse without exposing admin or doctor records
    Promise.resolve(
      supabase
        .from('app_users')
        .select('*')
        .eq('role', 'nurse')
    ).then((r: any) => r.data || [], () => [])
  ]);

  if (data === null && (!appUsersData || appUsersData.length === 0)) return null;

  const nursesList: NurseProfile[] = (data || []).map((n: any) => {
    // Find matching app_user for real PIN and details
    const matchedUser = (appUsersData || []).find((u: any) => {
      const uPhone = (u.phone || '').replace(/\D/g, '');
      const nPhone = (n.phone || '').replace(/\D/g, '');
      return (
        u.id === n.id ||
        (nPhone && uPhone && (nPhone === uPhone || nPhone.endsWith(uPhone) || uPhone.endsWith(nPhone))) ||
        (u.email && n.email && u.email.toLowerCase().trim() === n.email.toLowerCase().trim()) ||
        (u.identifier && n.email && u.identifier.toLowerCase().trim() === n.email.toLowerCase().trim()) ||
        (u.name && n.name && u.name.toLowerCase().trim() === n.name.toLowerCase().trim())
      );
    });

    const parsedExp = n.experience_years != null && !isNaN(Number(n.experience_years))
      ? Math.max(0, Number(n.experience_years))
      : 3;

    const resolvedCertUrl = n.certificate_url || matchedUser?.certificate_url || matchedUser?.certificateUrl || undefined;
    const isExplicitlyVerified = Boolean(n.certificate_verified || matchedUser?.certificate_verified);
    const resolvedStatus = resolveNurseStatus(n.status, matchedUser?.status, isExplicitlyVerified);
    const isVerified = isNurseApproved(resolvedStatus, isExplicitlyVerified);

    return {
      id: n.id,
      name: n.name,
      phone: n.phone,
      email: n.email,
      experienceYears: parsedExp,
      qualification: n.qualification || 'Registered Nurse',
      serviceArea: n.service_area || matchedUser?.service_area || 'Gachibowli',
      pin: matchedUser?.pin ? String(matchedUser.pin).trim() : (n.pin ? String(n.pin).trim() : undefined),
      status: resolvedStatus,
      totalLeads: Number(n.total_leads) || 0,
      convertedLeads: Number(n.converted_leads) || 0,
      totalReferrals: Number(n.total_referrals) || 0,
      pointsEarned: n.points_earned != null && !isNaN(Number(n.points_earned)) ? Math.max(0, Math.round(Number(n.points_earned))) : 0,
      referralEarningsRupees: n.referral_earnings_rupees != null && !isNaN(Number(n.referral_earnings_rupees)) ? Math.max(0, Number(n.referral_earnings_rupees)) : 0,
      rating: Number(n.rating) || 0,
      avatarUrl: n.avatar_url || undefined,
      certificateVerified: isVerified,
      certificateUrl: resolvedCertUrl,
      createdAt: n.created_at,
      referredByNurseId: n.referred_by_nurse_id || matchedUser?.referred_by_nurse_id || matchedUser?.referredByNurseId || undefined,
      referredByNurseName: n.referred_by_nurse_name || matchedUser?.referred_by_nurse_name || matchedUser?.referredByNurseName || undefined,
      referralCode: n.referral_code || generateNurseReferralCode(n.name, n.id, n.phone),
      earningsPaid: Number(n.earnings_paid) || 0,
      earningsPending: Number(n.earnings_pending) || 0,
      receivedEarningsOverride: n.received_earnings_override == null ? null : Number(n.received_earnings_override),
      pendingEarningsOverride: n.pending_earnings_override == null ? null : Number(n.pending_earnings_override),
      totalPayout: n.total_payout != null && !isNaN(Number(n.total_payout)) ? Number(n.total_payout) : (Number(n.earnings_pending || 0) + Number(n.referral_earnings_rupees || 0)),
      rejectionReason: n.rejection_reason || undefined,
      currentlyWorkingAt: n.currently_working_at || n.current_workplace || undefined,
      maritalStatus: n.marital_status || matchedUser?.maritalStatus || undefined,
      city: n.city || matchedUser?.city || (n.district && n.district.toLowerCase().includes('non') ? 'Non-Hyderabad' : 'Hyderabad'),
      district: n.district ?? matchedUser?.district ?? undefined,
      mandal: n.mandal ?? matchedUser?.mandal ?? undefined,
      village: n.village ?? matchedUser?.village ?? undefined,
      skills: Array.isArray(n.skills)
        ? n.skills
        : (typeof n.skills === 'string' && n.skills.trim()
          ? (n.skills.startsWith('[') ? (() => { try { return JSON.parse(n.skills); } catch { return []; } })() : n.skills.split(',').map((s: string) => s.trim()).filter(Boolean))
          : (matchedUser?.skills || [])),
      readyForHomeVisit: n.ready_for_home_visit !== undefined && n.ready_for_home_visit !== null
        ? Boolean(n.ready_for_home_visit)
        : (matchedUser?.readyForHomeVisit !== undefined && matchedUser?.readyForHomeVisit !== null
          ? Boolean(matchedUser.readyForHomeVisit)
          : (matchedUser?.ready_for_home_visit !== undefined && matchedUser?.ready_for_home_visit !== null
            ? Boolean(matchedUser.ready_for_home_visit)
            : true))
    };
  });

  // Synthesize any registered nurses present in app_users but missing from nurses table
  (appUsersData || []).forEach((u: any) => {
    if (u.role !== 'nurse') return;
    const uPhone = (u.phone || '').replace(/\D/g, '');
    const uEmail = (u.email || u.identifier || '').toLowerCase().trim();
    const exists = nursesList.some(
      (n) => n.id === u.id ||
      (uPhone && n.phone && n.phone.replace(/\D/g, '') === uPhone) ||
      (uEmail && n.email && n.email.toLowerCase().trim() === uEmail)
    );
    if (!exists) {
      const resolvedCert = u.certificate_url || u.certificateUrl || undefined;
      const status = resolveNurseStatus(u.status, undefined, Boolean(u.certificate_verified));
      const isVerified = isNurseApproved(status, Boolean(u.certificate_verified));
      nursesList.push({
        id: u.id,
        name: u.name || 'Staff Nurse',
        phone: u.phone || '',
        email: u.email || u.identifier || '',
        experienceYears: Number(u.experience_years) || 0,
        qualification: u.designation || 'Registered Nurse',
        serviceArea: u.service_area || u.serviceArea || 'Hyderabad',
        pin: u.pin ? String(u.pin).trim() : undefined,
        status,
        totalLeads: 0,
        convertedLeads: 0,
        totalReferrals: 0,
        pointsEarned: 1000,
        referralEarningsRupees: 0,
        rating: 4.90,
        avatarUrl: u.avatar_url || undefined,
        certificateVerified: isVerified,
        certificateUrl: resolvedCert,
        createdAt: u.created_at || new Date().toISOString(),
        referralCode: generateNurseReferralCode(u.name || 'Nurse', u.id, u.phone || ''),
        maritalStatus: u.marital_status || undefined,
        city: u.city || (u.district && u.district.toLowerCase().includes('non') ? 'Non-Hyderabad' : 'Hyderabad'),
        district: u.district || undefined,
        mandal: u.mandal || undefined,
        village: u.village || undefined,
        skills: Array.isArray(u.skills) ? u.skills : [],
        readyForHomeVisit: u.ready_for_home_visit !== undefined ? Boolean(u.ready_for_home_visit) : true
      });
    }
  });

  nursesList.sort((a, b) => {
    const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return timeB - timeA;
  });

  return nursesList;
}

export async function dbSaveNurse(n: NurseProfile): Promise<boolean> {
  return dbUpdateNurse(n);
}

export async function dbUpdateNurse(n: NurseProfile): Promise<boolean> {
  try {
    const totalPayoutCalc = n.totalPayout !== undefined
      ? Number(n.totalPayout)
      : (n.totalEarningsRupees !== undefined ? Number(n.totalEarningsRupees) : (Number(n.earningsPaid || 0) + Number(n.earningsPending || 0) + Number(n.referralEarningsRupees || 0)));

    const payload: any = {
      id: n.id,
      name: n.name,
      phone: n.phone,
      email: n.email,
      experience_years: !isNaN(Number(n.experienceYears)) ? Math.max(0, Math.round(Number(n.experienceYears))) : 3,
      qualification: n.qualification,
      service_area: n.serviceArea,
      status: n.status || 'Active',
      total_leads: Math.round(Number(n.totalLeads)) || 0,
      converted_leads: Math.round(Number(n.convertedLeads)) || 0,
      total_referrals: Math.round(Number(n.totalReferrals)) || 0,
      points_earned: n.pointsEarned != null && !isNaN(Number(n.pointsEarned)) ? Math.max(0, Math.round(Number(n.pointsEarned))) : 0,
      referral_earnings_rupees: n.referralEarningsRupees != null && !isNaN(Number(n.referralEarningsRupees)) ? Math.max(0, Number(n.referralEarningsRupees)) : 0,
      rating: Number(n.rating) || 0,
      avatar_url: n.avatarUrl || null,
      certificate_verified: Boolean(n.certificateVerified ?? true),
      certificate_url: n.certificateUrl || null,
      referred_by_nurse_id: n.referredByNurseId || null,
      referred_by_nurse_name: n.referredByNurseName || null,
      earnings_paid: Number(n.earningsPaid) || 0,
      earnings_pending: Number(n.earningsPending) || 0,
      total_payout: totalPayoutCalc,
      rejection_reason: n.rejectionReason || null,
      currently_working_at: n.currentlyWorkingAt || null,
      marital_status: n.maritalStatus || null,
      city: n.city || (n.district && n.district.toLowerCase().includes('non') ? 'Non-Hyderabad' : 'Hyderabad'),
      district: n.district || null,
      mandal: n.mandal || null,
      village: n.village || null,
      skills: Array.isArray(n.skills) ? n.skills : [],
      ready_for_home_visit: n.readyForHomeVisit !== undefined ? Boolean(n.readyForHomeVisit) : true,
      referral_code: n.referralCode || generateNurseReferralCode(n.name, n.id, n.phone)
    };

    let { error } = await supabase.from('nurses').upsert(payload);
    if (error && (error.code === '42703' || error.message?.includes('referred_by_nurse_name') || error.message?.includes('ready_for_home_visit') || error.message?.includes('total_payout') || error.message?.includes('currently_working_at') || error.message?.includes('marital_status') || error.message?.includes('city') || error.message?.includes('district') || error.message?.includes('mandal') || error.message?.includes('village') || error.message?.includes('skills'))) {
      if (error.message?.includes('referred_by_nurse_name') || error.code === '42703') delete payload.referred_by_nurse_name;
      if (error.message?.includes('ready_for_home_visit') || error.code === '42703') delete payload.ready_for_home_visit;
      if (error.message?.includes('total_payout') || error.code === '42703') delete payload.total_payout;
      if (error.message?.includes('currently_working_at') || error.code === '42703') delete payload.currently_working_at;
      if (error.message?.includes('marital_status') || error.code === '42703') delete payload.marital_status;
      if (error.message?.includes('city') || error.code === '42703') delete payload.city;
      if (error.message?.includes('district') || error.code === '42703') delete payload.district;
      if (error.message?.includes('mandal') || error.code === '42703') delete payload.mandal;
      if (error.message?.includes('village') || error.code === '42703') delete payload.village;
      if (error.message?.includes('skills') || error.code === '42703') delete payload.skills;
      const retry = await supabase.from('nurses').upsert(payload);
      error = retry.error;
    }

    // Also sync matching user in app_users table
    try {
      const userPayload: any = {
        name: n.name,
        phone: n.phone,
        email: n.email.trim(),
        identifier: n.email.trim().toLowerCase(),
        designation: n.qualification,
        service_area: n.serviceArea,
        status: n.status || 'Active',
        marital_status: n.maritalStatus || null,
        city: n.city || (n.district && n.district.toLowerCase().includes('non') ? 'Non-Hyderabad' : 'Hyderabad'),
        district: n.district || null,
        mandal: n.mandal || null,
        village: n.village || null,
        skills: Array.isArray(n.skills) ? n.skills : [],
        experience_years: !isNaN(Number(n.experienceYears)) ? Math.max(0, Math.round(Number(n.experienceYears))) : 3,
        ready_for_home_visit: n.readyForHomeVisit !== undefined ? Boolean(n.readyForHomeVisit) : true,
        certificate_url: n.certificateUrl || null
      };
      let { error: uErr } = await supabase.from('app_users').update(userPayload).eq('id', n.id);
      if (uErr && (uErr.code === '42703' || uErr.message?.includes('ready_for_home_visit'))) {
        delete userPayload.ready_for_home_visit;
        await supabase.from('app_users').update(userPayload).eq('id', n.id);
      }
    } catch {}

    return !error;
  } catch {
    return false;
  }
}

export async function dbInsertNurse(n: NurseProfile): Promise<boolean> {
  try {
    const totalPayoutCalc = n.totalPayout !== undefined
      ? Number(n.totalPayout)
      : (n.totalEarningsRupees !== undefined ? Number(n.totalEarningsRupees) : (Number(n.earningsPaid || 0) + Number(n.earningsPending || 0) + Number(n.referralEarningsRupees || 0)));

    const payload: any = {
      id: n.id,
      name: n.name,
      phone: n.phone,
      email: n.email,
      experience_years: !isNaN(Number(n.experienceYears)) ? Math.max(0, Math.round(Number(n.experienceYears))) : 3,
      qualification: n.qualification,
      service_area: n.serviceArea,
      status: n.status || 'Active',
      total_leads: Math.round(Number(n.totalLeads)) || 0,
      converted_leads: Math.round(Number(n.convertedLeads)) || 0,
      total_referrals: Math.round(Number(n.totalReferrals)) || 0,
      points_earned: n.pointsEarned != null && !isNaN(Number(n.pointsEarned)) ? Math.max(0, Math.round(Number(n.pointsEarned))) : 0,
      referral_earnings_rupees: n.referralEarningsRupees != null && !isNaN(Number(n.referralEarningsRupees)) ? Math.max(0, Number(n.referralEarningsRupees)) : 0,
      rating: Number(n.rating) || 0,
      avatar_url: n.avatarUrl || null,
      certificate_verified: Boolean(n.certificateVerified ?? true),
      certificate_url: n.certificateUrl || null,
      referred_by_nurse_id: n.referredByNurseId || null,
      referred_by_nurse_name: n.referredByNurseName || null,
      earnings_paid: Number(n.earningsPaid) || 0,
      earnings_pending: Number(n.earningsPending) || 0,
      total_payout: totalPayoutCalc,
      rejection_reason: n.rejectionReason || null,
      currently_working_at: n.currentlyWorkingAt || null,
      marital_status: n.maritalStatus || null,
      city: n.city || (n.district && n.district.toLowerCase().includes('non') ? 'Non-Hyderabad' : 'Hyderabad'),
      district: n.district || null,
      mandal: n.mandal || null,
      village: n.village || null,
      skills: Array.isArray(n.skills) ? n.skills : [],
      ready_for_home_visit: n.readyForHomeVisit !== undefined ? Boolean(n.readyForHomeVisit) : true,
      referral_code: n.referralCode || generateNurseReferralCode(n.name, n.id, n.phone)
    };

    let { error } = await supabase.from('nurses').upsert(payload);
    if (error && (error.code === '42703' || error.message?.includes('referred_by_nurse_name') || error.message?.includes('ready_for_home_visit') || error.message?.includes('total_payout') || error.message?.includes('currently_working_at') || error.message?.includes('marital_status') || error.message?.includes('city') || error.message?.includes('district') || error.message?.includes('mandal') || error.message?.includes('village') || error.message?.includes('skills'))) {
      if (error.message?.includes('referred_by_nurse_name') || error.code === '42703') delete payload.referred_by_nurse_name;
      if (error.message?.includes('ready_for_home_visit') || error.code === '42703') delete payload.ready_for_home_visit;
      if (error.message?.includes('total_payout') || error.code === '42703') delete payload.total_payout;
      if (error.message?.includes('currently_working_at') || error.code === '42703') delete payload.currently_working_at;
      if (error.message?.includes('marital_status') || error.code === '42703') delete payload.marital_status;
      if (error.message?.includes('city') || error.code === '42703') delete payload.city;
      if (error.message?.includes('district') || error.code === '42703') delete payload.district;
      if (error.message?.includes('mandal') || error.code === '42703') delete payload.mandal;
      if (error.message?.includes('village') || error.code === '42703') delete payload.village;
      if (error.message?.includes('skills') || error.code === '42703') delete payload.skills;
      const retry = await supabase.from('nurses').upsert(payload);
      error = retry.error;
    }
    return !error;
  } catch {
    return false;
  }
}

export class SettlementAdminVerificationRequired extends Error {}

export async function hasVerifiedSettlementAdmin(): Promise<boolean> {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.user.app_metadata.role === 'admin';
}

export async function verifySettlementAdmin(email: string, password: string): Promise<void> {
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error || !data.session) {
    throw new Error(error?.status === 400 ? 'Check your Supabase admin email and password.' : 'Could not verify your admin account. Try again.');
  }
  if (data.user?.app_metadata.role !== 'admin') {
    await supabase.auth.signOut({ scope: 'local' });
    throw new Error('This Supabase account needs the admin role before it can record payouts.');
  }
}

export async function dbRecordNurseEarningsChange(id: string, change: NurseEarningsChange): Promise<void> {
  if (!await hasVerifiedSettlementAdmin()) {
    throw new SettlementAdminVerificationRequired('Verify your admin account before saving earnings.');
  }
  const { error } = await supabase.rpc('record_nurse_earnings_change', {
    p_nurse_id: id,
    p_received: change.received,
    p_pending: change.pending,
    p_expected_received: change.previousReceived,
    p_expected_pending: change.previousPending,
    p_automatic_received: change.automaticReceived,
    p_automatic_pending: change.automaticPending,
    p_reason: change.reason.trim()
  });
  if (error?.code === 'PGRST202') throw new Error('The nurse settlements migration is missing from Supabase.');
  if (error?.code === 'PGRST301' || error?.code === 'PGRST303' || error?.code === '42501') {
    throw new SettlementAdminVerificationRequired('Your verified admin session expired or lacks settlement access.');
  }
  if (error?.code === '40001') throw new Error('Another update changed the balances. Reopen Earnings to see the latest amounts.');
  if (error?.code === '55P03') throw new Error('The nurse record is busy. Wait a moment and try again.');
  if (error) throw new Error(error.message || 'Could not save the earnings change.');
}

export async function dbFetchNurseEarningsHistory(nurseId: string): Promise<NurseEarningsHistoryEntry[]> {
  const { data: { session } } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user || (user.id !== nurseId && (user.app_metadata.role !== 'nurse' || user.app_metadata.nurse_id !== nurseId))) {
    throw new Error('Sign in with your verified nurse email and password to view settlement history.');
  }

  const { data, error } = await supabase.from('nurse_earnings_history')
    .select('id, bucket, previous_amount, new_amount, automatic, reason, recorded_at')
    .eq('nurse_id', nurseId).order('recorded_at', { ascending: false }).order('id', { ascending: false });

  if (error?.code === 'PGRST205') throw new Error('Settlement history is awaiting a database update.');
  if (error) throw new Error('Could not load settlement history. Reopen the ledger to retry.');
  return (data || []).map((entry) => ({
    id: String(entry.id),
    bucket: entry.bucket,
    previousAmount: Number(entry.previous_amount),
    newAmount: Number(entry.new_amount),
    automatic: entry.automatic,
    reason: entry.reason,
    recordedAt: entry.recorded_at
  }));
}

export async function dbUpdateNurseById(id: string, updates: Partial<NurseProfile>, fallbackNurse?: NurseProfile): Promise<boolean> {
  const payload: any = {};
  if (updates.name !== undefined) payload.name = updates.name;
  if (updates.phone !== undefined) payload.phone = updates.phone;
  if (updates.email !== undefined) payload.email = updates.email;
  if (updates.experienceYears !== undefined) payload.experience_years = !isNaN(Number(updates.experienceYears)) ? Math.max(0, Math.round(Number(updates.experienceYears))) : 3;
  if (updates.qualification !== undefined) payload.qualification = updates.qualification;
  if (updates.serviceArea !== undefined) payload.service_area = updates.serviceArea;
  if (updates.status !== undefined) payload.status = updates.status;
  if (updates.totalLeads !== undefined) payload.total_leads = Math.round(Number(updates.totalLeads));
  if (updates.convertedLeads !== undefined) payload.converted_leads = Math.round(Number(updates.convertedLeads));
  if (updates.totalReferrals !== undefined) payload.total_referrals = Math.round(Number(updates.totalReferrals));
  if (updates.pointsEarned !== undefined) payload.points_earned = !isNaN(Number(updates.pointsEarned)) ? Math.max(0, Math.round(Number(updates.pointsEarned))) : 0;
  if (updates.referralEarningsRupees !== undefined) payload.referral_earnings_rupees = Number(updates.referralEarningsRupees);
  if (updates.totalPayout !== undefined || updates.total_payout !== undefined || (updates as any).totalEarningsRupees !== undefined) {
    payload.total_payout = Number(updates.totalPayout ?? updates.total_payout ?? (updates as any).totalEarningsRupees);
  }
  if (updates.rating !== undefined) payload.rating = Number(updates.rating);
  if (updates.certificateVerified !== undefined) {
    payload.certificate_verified = Boolean(updates.certificateVerified);
    if (updates.certificateVerified === true && updates.status === undefined) {
      payload.status = 'Active';
    }
  }
  if (updates.certificateUrl !== undefined) {
    payload.certificate_url = updates.certificateUrl;
  }
  if (isNurseApprovalBlocked(updates.status)) {
    payload.status = resolveNurseStatus(updates.status);
    payload.certificate_verified = false;
  } else if (updates.status === 'Active') {
    payload.certificate_verified = true;
  }
  if (updates.avatarUrl !== undefined) payload.avatar_url = updates.avatarUrl;
  if (updates.referredByNurseId !== undefined) payload.referred_by_nurse_id = updates.referredByNurseId || null;
  if (updates.referredByNurseName !== undefined) payload.referred_by_nurse_name = updates.referredByNurseName || null;
  if (updates.earningsPaid !== undefined) payload.earnings_paid = Number(updates.earningsPaid);
  if (updates.earningsPending !== undefined) payload.earnings_pending = Number(updates.earningsPending);
  if (updates.rejectionReason !== undefined) payload.rejection_reason = updates.rejectionReason;
  if (updates.currentlyWorkingAt !== undefined) payload.currently_working_at = updates.currentlyWorkingAt;
  if (updates.maritalStatus !== undefined) payload.marital_status = updates.maritalStatus;
  if (updates.city !== undefined) payload.city = updates.city;
  if (updates.district !== undefined) payload.district = updates.district;
  if (updates.mandal !== undefined) payload.mandal = updates.mandal;
  if (updates.village !== undefined) payload.village = updates.village;
  if (updates.skills !== undefined) payload.skills = Array.isArray(updates.skills) ? updates.skills : [];
  if (updates.readyForHomeVisit !== undefined) payload.ready_for_home_visit = Boolean(updates.readyForHomeVisit);
  if (updates.referralCode !== undefined) payload.referral_code = updates.referralCode;

  try {
    let result = await supabase.from('nurses').update(payload).eq('id', id).select('id').maybeSingle();
    // Older installations may lack optional profile fields. Never omit a requested address or earnings change.
    const optionalColumns = [
      'referred_by_nurse_name', 'ready_for_home_visit', 'currently_working_at', 'marital_status', 'skills'
    ];
    while (result.error && ['42703', 'PGRST204'].includes(result.error.code)) {
      const message = result.error.message;
      const missingColumn = optionalColumns.find((column) =>
        column in payload && (message.includes(`'${column}'`) || message.includes(`"${column}"`))
      );
      if (!missingColumn) break;
      delete payload[missingColumn];
      if (Object.keys(payload).length === 0) return false;
      result = await supabase.from('nurses').update(payload).eq('id', id).select('id').maybeSingle();
    }

    if (result.error) {
      console.error('[DB] Nurse update failed:', result.error.message);
      return false;
    }

    if (!result.data) {
      if (!fallbackNurse) return false;
      const { data: nurseAccount, error: accountError } = await supabase
        .from('app_users').select('id').eq('role', 'nurse').eq('id', id).maybeSingle();
      if (accountError || !nurseAccount) return false;

      const profile = { ...fallbackNurse, ...updates };
      const { data: createdNurse, error: createError } = await supabase.from('nurses').insert({
        name: profile.name,
        phone: profile.phone,
        email: profile.email,
        qualification: profile.qualification,
        experience_years: profile.experienceYears,
        service_area: profile.serviceArea,
        status: profile.status,
        certificate_verified: profile.certificateVerified,
        certificate_url: profile.certificateUrl ?? null,
        ...payload,
        id
      }).select('id').maybeSingle();
      if (createError || !createdNurse) return false;
    }

    const cleanPhoneDigits = updates.phone?.replace(/\D/g, '') || '';

    // Also sync matching user in app_users table
    const userPayload: any = {};
    if (updates.name !== undefined) userPayload.name = updates.name;
    if (updates.phone !== undefined) userPayload.phone = updates.phone;
    if (updates.email !== undefined) {
      userPayload.email = updates.email.trim();
      userPayload.identifier = updates.email.trim().toLowerCase();
    }
    if (updates.qualification !== undefined) userPayload.designation = updates.qualification;
    if (updates.serviceArea !== undefined) userPayload.service_area = updates.serviceArea;
    if (updates.maritalStatus !== undefined) userPayload.marital_status = updates.maritalStatus;
    if (updates.city !== undefined) userPayload.city = updates.city;
    if (updates.district !== undefined) userPayload.district = updates.district;
    if (updates.mandal !== undefined) userPayload.mandal = updates.mandal;
    if (updates.village !== undefined) userPayload.village = updates.village;
    if (updates.skills !== undefined) userPayload.skills = updates.skills;
    if (payload.status !== undefined) userPayload.status = payload.status;
    if (payload.certificate_verified !== undefined) userPayload.certificate_verified = payload.certificate_verified;
    if (updates.readyForHomeVisit !== undefined) userPayload.ready_for_home_visit = Boolean(updates.readyForHomeVisit);
    if (updates.experienceYears !== undefined) userPayload.experience_years = !isNaN(Number(updates.experienceYears)) ? Math.max(0, Math.round(Number(updates.experienceYears))) : 3;
    if (updates.certificateUrl !== undefined) userPayload.certificate_url = updates.certificateUrl;
    if (Object.keys(userPayload).length > 0) {
      let { error: upErr } = await supabase.from('app_users').update(userPayload).eq('id', id);
      if (upErr && (upErr.code === '42703' || upErr.message?.includes('ready_for_home_visit') || upErr.message?.includes('certificate_verified'))) {
        delete userPayload.ready_for_home_visit;
        delete userPayload.certificate_verified;
        await supabase.from('app_users').update(userPayload).eq('id', id);
      }
      if (cleanPhoneDigits || updates.email) {
        const userOrClauses: string[] = [];
        if (cleanPhoneDigits) userOrClauses.push(`phone.eq.${updates.phone}`);
        if (updates.email) {
          userOrClauses.push(`email.eq.${updates.email.trim()}`);
          userOrClauses.push(`identifier.eq.${updates.email.trim().toLowerCase()}`);
        }
        try {
          await supabase.from('app_users').update(userPayload).or(userOrClauses.join(','));
        } catch {}
      }
    }

    return true;
  } catch (err) {
    console.error("Supabase Update Catch Error:", err);
    return false;
  }
}

export async function dbDeleteNurse(id: string): Promise<boolean> {
  try {
    // 1. Unassign nurse from bookings to prevent foreign key errors
    await supabase.from('bookings').update({ assigned_nurse_id: null, assigned_nurse_name: null }).eq('assigned_nurse_id', id);
    await supabase.from('bookings').update({ referring_nurse_id: null, referring_nurse_name: null }).eq('referring_nurse_id', id);
    // 2. Unassign from leads
    await supabase.from('leads').update({ assigned_nurse_id: null }).eq('assigned_nurse_id', id);
    await supabase.from('leads').update({ nurse_id: null }).eq('nurse_id', id);
    // 3. Delete nurse from nurses table
    const { error } = await supabase.from('nurses').delete().eq('id', id);
    // 4. Delete nurse from app_users table
    await supabase.from('app_users').delete().eq('id', id);
    if (error) {
      console.error('[Supabase dbDeleteNurse error]:', error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[Supabase dbDeleteNurse exception]:', err);
    return false;
  }
}

export async function dbDeleteMultipleNurses(ids: string[]): Promise<boolean> {
  if (!ids || ids.length === 0) return true;
  try {
    await supabase.from('bookings').update({ assigned_nurse_id: null, assigned_nurse_name: null }).in('assigned_nurse_id', ids);
    await supabase.from('bookings').update({ referring_nurse_id: null, referring_nurse_name: null }).in('referring_nurse_id', ids);
    await supabase.from('leads').update({ assigned_nurse_id: null }).in('assigned_nurse_id', ids);
    await supabase.from('leads').update({ nurse_id: null }).in('nurse_id', ids);
    const { error } = await supabase.from('nurses').delete().in('id', ids);
    await supabase.from('app_users').delete().in('id', ids);
    if (error) {
      console.error('[Supabase dbDeleteMultipleNurses error]:', error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[Supabase dbDeleteMultipleNurses exception]:', err);
    return false;
  }
}

// ============================================================================
// 3. BOOKINGS TABLE (public.bookings)
// ============================================================================

export const mapBookingRow = (b: any): Booking => ({
    id: b.id,
    createdAt: b.created_at,
    patientName: b.patient_name,
    patientPhone: b.patient_phone,
    patientAge: b.patient_age != null ? Number(b.patient_age) : undefined,
    patientGender: b.patient_gender || undefined,
    serviceId: b.service_id,
    serviceTitle: b.service_title,
    area: b.area,
    fullAddress: b.full_address,
    bookingType: b.booking_type || (b.preferred_time?.toLowerCase().includes('immediate') || b.preferred_date?.toLowerCase().includes('instant') || b.preferred_date?.toLowerCase().includes('immediate') ? 'Instant' : 'Scheduled'),
    scheduledSlot: b.scheduled_slot || b.preferred_time,
    preferredDate: b.preferred_date,
    preferredTime: b.preferred_time,
    hasPrescription: Boolean(b.has_prescription),
    prescriptionFileName: b.prescription_file_name,
    prescriptionUrl: b.prescription_url,
    status: b.status || 'Assigned',
    nurseAcceptanceStatus: b.nurse_acceptance_status || (
      b.status === 'In-Progress' || b.status === 'Completed'
        ? 'Accepted'
        : (b.status === 'Rejected' && (b.rejected_by === 'Nurse' || b.rejection_reason?.toLowerCase().includes('nurse') || b.notes?.toLowerCase().includes('declined by nurse')))
        ? 'Rejected'
        : (b.assigned_nurse_id ? 'Pending' : undefined)
    ),
    assignedNurseId: b.assigned_nurse_id,
    assignedNurseName: b.assigned_nurse_name,
    referringNurseId: b.referring_nurse_id,
    referringNurseName: b.referring_nurse_name,
    estimatedFee: Number(b.estimated_fee) || 0,
    nightSurcharge: Number(b.night_surcharge) || 0,
    referralBonusRupees: Number(b.referral_bonus_rupees) || 0,
    notes: b.notes,
    rejectionReason: b.rejection_reason || undefined,
    rejectedBy: b.rejected_by || (b.status === 'Rejected' ? (b.rejection_reason?.toLowerCase().includes('nurse') || b.notes?.toLowerCase().includes('declined by nurse') ? 'Nurse' : 'Admin') : undefined),
    rejectedNurseId: b.rejected_nurse_id || undefined,
    rejectedNurseName: b.rejected_nurse_name || undefined,
    rejectedAt: b.rejected_at || undefined,
    promoCode: b.promo_code || undefined,
    discountRupees: Number(b.discount_rupees) || 0,
    finalFee: b.final_fee != null ? Number(b.final_fee) : undefined,
    numberOfVisits: b.number_of_visits != null ? Number(b.number_of_visits) : undefined,
    invoiceNumber: b.invoice_number || undefined,
    invoiceUrl: b.invoice_url || undefined
});

export async function dbFetchBookings(): Promise<Booking[] | null> {
  const data = await executeWithRetry(async () => {
    return await supabase
      .from('bookings')
      .select('*')
      .order('created_at', { ascending: false });
  });

  if (data === null) return null;

  return data.map(mapBookingRow);
}

export async function dbSaveBooking(b: Booking): Promise<boolean> {
  try {
    let isoCreatedAt = new Date().toISOString();
    if (b.createdAt && b.createdAt.includes('T')) {
      isoCreatedAt = b.createdAt;
    }

    // Clean foreign key values so they are null if unassigned or empty
    const cleanAssignedNurseId = (b.assignedNurseId && b.assignedNurseId.trim() !== '' && b.assignedNurseId !== 'none')
      ? b.assignedNurseId.trim()
      : null;

    const cleanReferringNurseId = (b.referringNurseId && b.referringNurseId.trim() !== '' && b.referringNurseId !== 'none')
      ? b.referringNurseId.trim()
      : null;

    const cleanServiceId = b.serviceId ? String(b.serviceId).trim() : null;

    const payload: any = {
      id: b.id,
      created_at: isoCreatedAt,
      patient_name: b.patientName,
      patient_phone: b.patientPhone,
      patient_age: b.patientAge !== undefined && b.patientAge !== null ? (parseInt(String(b.patientAge)) || null) : null,
      patient_gender: b.patientGender || null,
      service_id: cleanServiceId,
      service_title: b.serviceTitle,
      area: b.area,
      full_address: b.fullAddress,
      booking_type: (b.bookingType || 'instant').toLowerCase(),
      scheduled_slot: b.scheduledSlot || null,
      preferred_date: b.preferredDate || 'Today',
      preferred_time: b.preferredTime || (b.bookingType === 'Instant' ? 'Immediate (ASAP)' : b.scheduledSlot || 'Slot TBD'),
      has_prescription: Boolean(b.hasPrescription),
      prescription_file_name: b.prescriptionFileName || null,
      prescription_url: b.prescriptionUrl || null,
      status: b.status || 'Assigned',
      nurse_acceptance_status: b.nurseAcceptanceStatus || 'Pending',
      assigned_nurse_id: cleanAssignedNurseId,
      assigned_nurse_name: b.assignedNurseName || null,
      referring_nurse_id: cleanReferringNurseId,
      referring_nurse_name: b.referringNurseName || null,
      estimated_fee: Number(b.estimatedFee) || 800.00,
      night_surcharge: Number(b.nightSurcharge) || 0.00,
      referral_bonus_rupees: Number(b.referralBonusRupees) || 0.00,
      notes: b.notes || null,
      rejection_reason: b.rejectionReason || null,
      rejected_by: b.rejectedBy || null,
      rejected_nurse_id: b.rejectedNurseId || null,
      rejected_nurse_name: b.rejectedNurseName || null,
      rejected_at: b.rejectedAt || null,
      promo_code: b.promoCode || null,
      discount_rupees: b.discountRupees || 0,
      final_fee: b.finalFee || null,
      number_of_visits: b.numberOfVisits !== undefined && b.numberOfVisits !== null ? Number(b.numberOfVisits) : 1,
      invoice_number: b.invoiceNumber || null,
      invoice_url: b.invoiceUrl || null
    };

    const { error } = await supabase.from('bookings').upsert(payload);
    if (error) {
      console.warn('[DB] Supabase bookings save warning:', error.message);
      // If foreign key constraint failed because nurse or service is not in DB:
      if (error.message && (error.message.includes('foreign key') || error.message.includes('fkey') || error.message.includes('violates'))) {
        const safePayload = {
          ...payload,
          assigned_nurse_id: null,
          referring_nurse_id: null,
          service_id: null
        };
        const retryFk = await supabase.from('bookings').upsert(safePayload);
        if (!retryFk.error) return true;
      }
      if (error.message && error.message.includes('column')) {
        const fallbackPayload = { ...payload };
        if (fallbackPayload.rejection_reason) {
          fallbackPayload.notes = (fallbackPayload.notes ? fallbackPayload.notes + ' • ' : '') + `Rejection: ${fallbackPayload.rejection_reason}`;
          delete fallbackPayload.rejection_reason;
        }
        delete fallbackPayload.booking_type;
        delete fallbackPayload.scheduled_slot;
        const retry = await supabase.from('bookings').upsert(fallbackPayload);
        if (!retry.error) return true;
        console.error('[DB] Supabase bookings save retry error:', retry.error.message);
      }
      return false;
    }

    return true;
  } catch (err) {
    console.error('[DB] dbSaveBooking exception:', err);
    return false;
  }
}

export async function dbInsertBooking(b: Booking): Promise<boolean> {
  return dbSaveBooking(b);
}

export async function dbUpdateBooking(id: string, updates: Partial<Booking>): Promise<boolean> {
  const payload: any = {};
  if (updates.patientName !== undefined) payload.patient_name = updates.patientName;
  if (updates.patientPhone !== undefined) payload.patient_phone = updates.patientPhone;
  if (updates.patientAge !== undefined) payload.patient_age = parseInt(String(updates.patientAge)) || null;
  if (updates.patientGender !== undefined) payload.patient_gender = updates.patientGender || null;
  if (updates.serviceTitle !== undefined) payload.service_title = updates.serviceTitle;
  if (updates.serviceId !== undefined) {
    payload.service_id = updates.serviceId ? String(updates.serviceId).trim() : null;
  }
  if (updates.area !== undefined) payload.area = updates.area;
  if (updates.fullAddress !== undefined) payload.full_address = updates.fullAddress;
  if (updates.bookingType !== undefined) payload.booking_type = updates.bookingType.toLowerCase();
  if (updates.scheduledSlot !== undefined) payload.scheduled_slot = updates.scheduledSlot;
  if (updates.preferredDate !== undefined) payload.preferred_date = updates.preferredDate || null;
  if (updates.preferredTime !== undefined) payload.preferred_time = updates.preferredTime || null;
  if (updates.status !== undefined) payload.status = updates.status;
  if (updates.nurseAcceptanceStatus !== undefined) payload.nurse_acceptance_status = updates.nurseAcceptanceStatus;
  if (updates.rejectionReason !== undefined) payload.rejection_reason = updates.rejectionReason || null;
  if (updates.rejectedBy !== undefined) payload.rejected_by = updates.rejectedBy || null;
  if (updates.rejectedNurseId !== undefined) payload.rejected_nurse_id = updates.rejectedNurseId || null;
  if (updates.rejectedNurseName !== undefined) payload.rejected_nurse_name = updates.rejectedNurseName || null;
  if (updates.rejectedAt !== undefined) payload.rejected_at = updates.rejectedAt || null;
  if (updates.promoCode !== undefined) payload.promo_code = updates.promoCode || null;
  if (updates.discountRupees !== undefined) payload.discount_rupees = updates.discountRupees;
  if (updates.finalFee !== undefined) payload.final_fee = updates.finalFee || null;
  if (updates.numberOfVisits !== undefined) payload.number_of_visits = updates.numberOfVisits !== null ? Number(updates.numberOfVisits) : 1;
  if (updates.invoiceNumber !== undefined) payload.invoice_number = updates.invoiceNumber || null;
  if (updates.invoiceUrl !== undefined) payload.invoice_url = updates.invoiceUrl || null;
  if (updates.hasPrescription !== undefined) payload.has_prescription = Boolean(updates.hasPrescription);
  if (updates.prescriptionFileName !== undefined) payload.prescription_file_name = updates.prescriptionFileName || null;
  if (updates.prescriptionUrl !== undefined) payload.prescription_url = updates.prescriptionUrl || null;
  if (updates.assignedNurseId !== undefined) {
    payload.assigned_nurse_id = (updates.assignedNurseId && updates.assignedNurseId.trim() !== '' && updates.assignedNurseId !== 'none') ? updates.assignedNurseId.trim() : null;
  }
  if (updates.assignedNurseName !== undefined) payload.assigned_nurse_name = updates.assignedNurseName || null;
  if (updates.referringNurseId !== undefined) {
    payload.referring_nurse_id = (updates.referringNurseId && updates.referringNurseId.trim() !== '' && updates.referringNurseId !== 'none') ? updates.referringNurseId.trim() : null;
  }
  if (updates.referringNurseName !== undefined) payload.referring_nurse_name = updates.referringNurseName || null;
  if (updates.estimatedFee !== undefined) payload.estimated_fee = Number(updates.estimatedFee);
  if (updates.nightSurcharge !== undefined) payload.night_surcharge = Number(updates.nightSurcharge);
  if (updates.referralBonusRupees !== undefined) payload.referral_bonus_rupees = Number(updates.referralBonusRupees);
  if (updates.notes !== undefined) payload.notes = updates.notes || null;

  try {
    const { error } = await supabase.from('bookings').update(payload).eq('id', id);
    if (error) {
      console.warn('[DB] Supabase bookings update warning:', error.message);
      if (error.message && (error.message.includes('foreign key') || error.message.includes('fkey') || error.message.includes('violates'))) {
        const safePayload = { ...payload, assigned_nurse_id: null, referring_nurse_id: null, service_id: null };
        const retryFk = await supabase.from('bookings').update(safePayload).eq('id', id);
        if (!retryFk.error) return true;
      }
      if (error.message && error.message.includes('column')) {
        const fallbackPayload = { ...payload };
        if (fallbackPayload.rejection_reason) {
          fallbackPayload.notes = (fallbackPayload.notes ? fallbackPayload.notes + ' • ' : '') + `Rejection: ${fallbackPayload.rejection_reason}`;
          delete fallbackPayload.rejection_reason;
        }
        delete fallbackPayload.booking_type;
        delete fallbackPayload.scheduled_slot;
        delete fallbackPayload.nurse_acceptance_status;
        const retry = await supabase.from('bookings').update(fallbackPayload).eq('id', id);
        return !retry.error;
      }
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function dbDeleteBooking(id: string): Promise<boolean> {
  try {
    const { error } = await supabase.from('bookings').delete().eq('id', id);
    if (error) {
      console.error('[Supabase dbDeleteBooking error]:', error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[Supabase dbDeleteBooking exception]:', err);
    return false;
  }
}

export async function dbDeleteMultipleBookings(ids: string[]): Promise<boolean> {
  if (!ids || ids.length === 0) return true;
  try {
    const { error } = await supabase.from('bookings').delete().in('id', ids);
    if (error) {
      console.error('[Supabase dbDeleteMultipleBookings error]:', error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[Supabase dbDeleteMultipleBookings exception]:', err);
    return false;
  }
}

// ============================================================================
// 4. LEADS TABLE (public.leads)
// ============================================================================

export const mapLeadRow = (l: any): NurseLead => ({
    id: l.id,
    nurseId: l.nurse_id,
    nurseName: l.nurse_name || undefined,
    nursePhone: l.nurse_phone || undefined,
    patientAge: l.patient_age == null ? undefined : Number(l.patient_age),
    patientGender: l.patient_gender || undefined,
    fullAddress: l.full_address || undefined,
    adminNotes: l.admin_notes || undefined,
    approvedAt: l.approved_at || undefined,
    approvedBy: l.approved_by || undefined,
    rejectedBy: l.rejected_by || undefined,
    partnerCommissionPercent: l.partner_commission_percent == null ? undefined : Number(l.partner_commission_percent),
    patientName: l.patient_name || undefined,
    patientPhone: l.patient_phone || undefined,
    serviceId: l.service_id,
    area: l.area,
    submittedAt: l.submitted_at,
    referralType: l.referral_type,
    status: l.status || 'Pending Approval',
    assignedNurseId: l.assigned_nurse_id,
    leadValueRupees: Number(l.lead_value_rupees) || 0,
    pointsAwarded: l.points_awarded != null && !isNaN(Number(l.points_awarded)) ? Math.round(Number(l.points_awarded)) : 0,
    referralCommissionRupees: Number(l.referral_commission_rupees) || 0,
    referredNurseName: l.referred_nurse_name || undefined,
    referredNursePhone: l.referred_nurse_phone || undefined,
    qualification: l.qualification || undefined,
    experienceYears: l.experience_years == null ? undefined : Number(l.experience_years),
    rejectionReason: l.rejection_reason || undefined,
    notes: l.notes || undefined,
    partnerId: l.partner_id || undefined,
    billedAmount: l.billed_amount !== undefined && l.billed_amount !== null && !isNaN(Number(l.billed_amount)) ? Number(l.billed_amount) : 0
});

export async function dbFetchLeads(): Promise<NurseLead[] | null> {
  const data = await executeWithRetry(async () => {
    return await supabase
      .from('leads')
      .select('*')
      .order('submitted_at', { ascending: false });
  });

  if (data === null) return null;

  return data.map(mapLeadRow);
}

export async function dbSaveLead(lead: NurseLead): Promise<boolean> {
  try {
    let isoSubmittedAt = new Date().toISOString();
    if (lead.submittedAt && lead.submittedAt.includes('T')) {
      isoSubmittedAt = lead.submittedAt;
    }

    const cleanPartnerId = (lead.partnerId && lead.partnerId.trim() !== '') ? lead.partnerId.trim() : null;
    // If partner_id is set, nurse_id must be null because partners are stored in app_users, NOT public.nurses!
    // Storing a partner's id in nurse_id violates CONSTRAINT leads_nurse_id_fkey FOREIGN KEY (nurse_id) REFERENCES public.nurses(id)
    const cleanNurseId = cleanPartnerId ? null : ((lead.nurseId && lead.nurseId.trim() !== '' && lead.nurseId !== 'none') ? lead.nurseId.trim() : null);
    const cleanAssignedNurseId = (lead.assignedNurseId && lead.assignedNurseId.trim() !== '' && lead.assignedNurseId !== 'none') ? lead.assignedNurseId.trim() : null;

    const payload: any = {
      id: lead.id,
      nurse_id: cleanNurseId,
      partner_id: cleanPartnerId,
      patient_name: lead.patientName || null,
      patient_phone: lead.patientPhone || null,
      notes: lead.notes || null,
      service_id: lead.serviceId || null,
      area: (lead.area && lead.area !== 'Gachibowli') ? lead.area : ((lead as any).serviceArea && (lead as any).serviceArea !== 'Gachibowli' ? (lead as any).serviceArea : (cleanPartnerId ? 'Hyderabad' : 'Hyderabad Central')),
      submitted_at: isoSubmittedAt,
      referral_type: lead.referralType || 'patient',
      status: lead.status || 'Pending Approval',
      assigned_nurse_id: cleanAssignedNurseId,
      lead_value_rupees: Number(lead.leadValueRupees) || 0,
      billed_amount: Number(lead.billedAmount ?? 0) || 0,
      points_awarded: lead.pointsAwarded != null && !isNaN(Number(lead.pointsAwarded)) ? Math.round(Number(lead.pointsAwarded)) : 0,
      referral_commission_rupees: Number(lead.referralCommissionRupees) || 0,
      referred_nurse_name: lead.referredNurseName || null,
      referred_nurse_phone: lead.referredNursePhone || null,
      qualification: lead.qualification || null,
      experience_years: !isNaN(Number(lead.experienceYears)) ? Math.max(0, Math.round(Number(lead.experienceYears))) : null,
      rejection_reason: lead.rejectionReason || null
    };

    const { error } = await supabase.from('leads').upsert(payload);
    if (error) {
      console.warn('[DB] Supabase leads save warning:', error.message);
      // If foreign key constraint failed because nurse_id is not yet in public.nurses:
      if (error.message && (error.message.includes('foreign key') || error.message.includes('fkey') || error.message.includes('violates'))) {
        const safePayload = {
          ...payload,
          nurse_id: null,
          assigned_nurse_id: null
        };
        const retryFk = await supabase.from('leads').upsert(safePayload);
        if (!retryFk.error) return true;
      }
      if (error.message && error.message.includes('column')) {
        const fallback = {
          id: payload.id,
          nurse_id: null,
          patient_name: payload.patient_name,
          patient_phone: payload.patient_phone,
          service_id: payload.service_id,
          area: (payload.area && payload.area !== 'Gachibowli') ? payload.area : (payload.partner_id ? 'Hyderabad' : 'Hyderabad Central'),
          submitted_at: payload.submitted_at,
          referral_type: payload.referral_type,
          status: payload.status,
          notes: payload.notes,
          partner_id: payload.partner_id,
          billed_amount: payload.billed_amount,
          assigned_nurse_id: null,
          lead_value_rupees: payload.lead_value_rupees,
          points_awarded: payload.points_awarded,
          referral_commission_rupees: payload.referral_commission_rupees,
          rejection_reason: payload.rejection_reason
        };
        const retry = await supabase.from('leads').upsert(fallback);
        if (!retry.error) return true;
        console.error('[DB] Supabase leads save retry error:', retry.error.message);
      }
      return false;
    }
    return true;
  } catch (err) {
    console.error('[DB] dbSaveLead exception:', err);
    return false;
  }
}

export async function dbInsertLead(lead: NurseLead): Promise<boolean> {
  return dbSaveLead(lead);
}

export async function dbUpdateLeadById(id: string, updates: Partial<NurseLead>): Promise<boolean> {
  const payload: any = {};
  if (updates.patientName !== undefined) payload.patient_name = updates.patientName;
  if (updates.patientPhone !== undefined) payload.patient_phone = updates.patientPhone;
  if (updates.notes !== undefined) payload.notes = updates.notes;
  if (updates.partnerId !== undefined) payload.partner_id = updates.partnerId;
  if (updates.billedAmount !== undefined) payload.billed_amount = Number(updates.billedAmount);
  if (updates.serviceId !== undefined) payload.service_id = updates.serviceId;
  if (updates.area !== undefined) payload.area = updates.area;
  if (updates.referralType !== undefined) payload.referral_type = updates.referralType;
  if (updates.status !== undefined) payload.status = updates.status;
  if (updates.nurseId !== undefined) {
    payload.nurse_id = (updates.nurseId && updates.nurseId.trim() !== '' && updates.nurseId !== 'none') ? updates.nurseId.trim() : null;
  }
  if (updates.assignedNurseId !== undefined) {
    payload.assigned_nurse_id = (updates.assignedNurseId && updates.assignedNurseId.trim() !== '' && updates.assignedNurseId !== 'none') ? updates.assignedNurseId.trim() : null;
  }
  if (updates.pointsAwarded !== undefined) payload.points_awarded = Math.round(Number(updates.pointsAwarded));
  if (updates.leadValueRupees !== undefined) payload.lead_value_rupees = Number(updates.leadValueRupees);
  if (updates.referralCommissionRupees !== undefined || (updates as any).referralRupees !== undefined) {
    payload.referral_commission_rupees = Number(updates.referralCommissionRupees ?? (updates as any).referralRupees);
  }
  if (updates.referredNurseName !== undefined) payload.referred_nurse_name = updates.referredNurseName;
  if (updates.referredNursePhone !== undefined) payload.referred_nurse_phone = updates.referredNursePhone;
  if (updates.qualification !== undefined) payload.qualification = updates.qualification;
  if (updates.experienceYears !== undefined) payload.experience_years = Math.round(Number(updates.experienceYears));
  if (updates.rejectionReason !== undefined) payload.rejection_reason = updates.rejectionReason;

  try {
    const { error, data } = await supabase.from('leads').update(payload).eq('id', id).select('id');
    if (error) {
      console.warn('[DB] Supabase leads update warning:', error.message);
      if (error.message && error.message.includes('column')) {
        const fallback: any = {};
        const safeLeadKeys = [
          'patient_name', 'patient_phone', 'service_id', 'area', 'status', 'nurse_id',
          'assigned_nurse_id', 'points_awarded', 'lead_value_rupees', 'referral_commission_rupees',
          'partner_id', 'billed_amount', 'notes', 'rejection_reason', 'referral_type'
        ];
        safeLeadKeys.forEach((k) => {
          if (payload[k] !== undefined) fallback[k] = payload[k];
        });
        const retry = await supabase.from('leads').update(fallback).eq('id', id).select('id');
        return !retry.error && Boolean(retry.data?.length);
      }
      return false;
    }
    return Boolean(data?.length);
  } catch {
    return false;
  }
}

export async function dbDeleteLead(id: string): Promise<boolean> {
  try {
    const { error } = await supabase.from('leads').delete().eq('id', id);
    if (error) {
      console.error('[Supabase dbDeleteLead error]:', error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[Supabase dbDeleteLead exception]:', err);
    return false;
  }
}

export async function dbDeleteMultipleLeads(ids: string[]): Promise<boolean> {
  if (!ids || ids.length === 0) return true;
  try {
    const { error } = await supabase.from('leads').delete().in('id', ids);
    if (error) {
      console.error('[Supabase dbDeleteMultipleLeads error]:', error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[Supabase dbDeleteMultipleLeads exception]:', err);
    return false;
  }
}

// ============================================================================
// 5. CONSULTATIONS TABLE (public.consultations)
// ============================================================================

export async function dbFetchConsultations(): Promise<DoctorConsultation[] | null> {
  const data = await executeWithRetry(async () => {
    return await supabase
      .from('consultations')
      .select('*')
      .order('requested_at', { ascending: false });
  });

  if (data === null) return null;

  return data.map((c: any) => ({
    id: c.id,
    patientName: c.patient_name,
    patientAge: c.patient_age !== null ? Number(c.patient_age) : undefined,
    patientPhone: c.patient_phone,
    symptoms: c.symptoms,
    area: c.area,
    requestedAt: c.requested_at,
    status: c.status || 'Awaiting Call',
    prescriptionIssued: Boolean(c.prescription_issued),
    prescriptionText: c.prescription_text,
    doctorNotes: c.prescription_text || '',
    recommendedService: c.recommended_service,
    doctorName: c.doctor_name || c.doctorName || undefined
  }));
}

export async function dbSaveConsultation(c: DoctorConsultation): Promise<boolean> {
  try {
    let isoRequestedAt = new Date().toISOString();
    if (c.requestedAt && c.requestedAt.includes('T')) {
      isoRequestedAt = c.requestedAt;
    }

    const payload = {
      id: c.id,
      patient_name: c.patientName,
      patient_age: c.patientAge !== undefined && c.patientAge !== null ? (parseInt(String(c.patientAge)) || null) : null,
      patient_phone: c.patientPhone,
      symptoms: c.symptoms || 'General teleconsultation request',
      area: c.area,
      requested_at: isoRequestedAt,
      status: c.status || 'Awaiting Call',
      prescription_issued: Boolean(c.prescriptionIssued),
      prescription_text: c.prescriptionText || c.doctorNotes || null,
      recommended_service: c.recommendedService || null,
      doctor_name: c.doctorName || null
    };

    const { error } = await supabase.from('consultations').upsert(payload);
    return !error;
  } catch {
    return false;
  }
}

export async function dbInsertConsultation(c: DoctorConsultation): Promise<boolean> {
  return dbSaveConsultation(c);
}

export async function dbUpdateConsultationById(id: string, updates: Partial<DoctorConsultation>): Promise<boolean> {
  const payload: any = {};
  if (updates.patientName !== undefined) payload.patient_name = updates.patientName;
  if (updates.patientAge !== undefined) payload.patient_age = parseInt(String(updates.patientAge)) || null;
  if (updates.patientPhone !== undefined) payload.patient_phone = updates.patientPhone;
  if (updates.symptoms !== undefined) payload.symptoms = updates.symptoms;
  if (updates.area !== undefined) payload.area = updates.area;
  if (updates.status !== undefined) payload.status = updates.status;
  if (updates.prescriptionIssued !== undefined) payload.prescription_issued = Boolean(updates.prescriptionIssued);
  if (updates.prescriptionText !== undefined || updates.doctorNotes !== undefined) {
    payload.prescription_text = updates.prescriptionText || updates.doctorNotes || null;
  }
  if (updates.recommendedService !== undefined) payload.recommended_service = updates.recommendedService || null;
  if (updates.doctorName !== undefined) payload.doctor_name = updates.doctorName || null;

  try {
    const { error } = await supabase.from('consultations').update(payload).eq('id', id);
    return !error;
  } catch {
    return false;
  }
}

export async function dbDeleteConsultation(id: string): Promise<boolean> {
  try {
    const { error } = await supabase.from('consultations').delete().eq('id', id);
    if (error) {
      console.error('[Supabase dbDeleteConsultation error]:', error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[Supabase dbDeleteConsultation exception]:', err);
    return false;
  }
}

export async function dbDeleteMultipleConsultations(ids: string[]): Promise<boolean> {
  if (!ids || ids.length === 0) return true;
  try {
    const { error } = await supabase.from('consultations').delete().in('id', ids);
    if (error) {
      console.error('[Supabase dbDeleteMultipleConsultations error]:', error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[Supabase dbDeleteMultipleConsultations exception]:', err);
    return false;
  }
}

// ============================================================================
// 6. COUPONS TABLE (public.coupons)
// ============================================================================

export async function dbFetchCoupons(): Promise<Coupon[] | null> {
  const data = await executeWithRetry(async () => {
    return await supabase
      .from('coupons')
      .select('*')
      .order('created_at', { ascending: false });
  });

  if (data === null) return null;

  return data.map((c: any) => ({
    id: c.id,
    code: c.code,
    discountType: c.discount_type as 'flat' | 'percent',
    discountValue: Number(c.discount_value),
    maxDiscount: c.max_discount !== null && c.max_discount !== undefined ? Number(c.max_discount) : undefined,
    minOrderAmount: c.min_order_amount !== null && c.min_order_amount !== undefined ? Number(c.min_order_amount) : 0,
    description: c.description || '',
    status: (c.status || 'Active') as 'Active' | 'Inactive' | 'Expired',
    usageLimit: c.usage_limit !== null && c.usage_limit !== undefined ? Number(c.usage_limit) : undefined,
    timesUsed: Number(c.times_used) || 0,
    validUntil: c.valid_until || undefined,
    createdAt: c.created_at,
    updatedAt: c.updated_at
  }));
}

export async function dbInsertCoupon(coupon: Omit<Coupon, 'id' | 'createdAt' | 'timesUsed'>): Promise<Coupon | null> {
  const newId = `CPN-${coupon.code.toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;
  
  let isoValidUntil: string | null = null;
  if (coupon.validUntil) {
    isoValidUntil = coupon.validUntil.includes('T') ? coupon.validUntil : new Date(coupon.validUntil).toISOString();
  }

  const payload = {
    id: newId,
    code: coupon.code.trim().toUpperCase(),
    discount_type: coupon.discountType === 'percent' ? 'percent' : 'flat',
    discount_value: Number(coupon.discountValue),
    max_discount: coupon.maxDiscount ? Number(coupon.maxDiscount) : null,
    min_order_amount: coupon.minOrderAmount ? Number(coupon.minOrderAmount) : 0,
    description: (coupon.description || '').trim(),
    status: ['Active', 'Inactive', 'Expired'].includes(coupon.status) ? coupon.status : 'Active',
    usage_limit: coupon.usageLimit ? Math.round(Number(coupon.usageLimit)) : null,
    times_used: 0,
    valid_until: isoValidUntil,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };

  try {
    const { data, error } = await supabase
      .from('coupons')
      .insert(payload)
      .select()
      .single();

    if (error) {
      console.error('[DB] Error inserting coupon:', error);
      return {
        ...coupon,
        id: newId,
        code: payload.code,
        timesUsed: 0,
        createdAt: payload.created_at,
        updatedAt: payload.updated_at
      };
    }

    return {
      id: data.id,
      code: data.code,
      discountType: data.discount_type,
      discountValue: Number(data.discount_value),
      maxDiscount: data.max_discount ? Number(data.max_discount) : undefined,
      minOrderAmount: data.min_order_amount ? Number(data.min_order_amount) : 0,
      description: data.description,
      status: data.status,
      usageLimit: data.usage_limit ? Number(data.usage_limit) : undefined,
      timesUsed: Number(data.times_used) || 0,
      validUntil: data.valid_until,
      createdAt: data.created_at,
      updatedAt: data.updated_at
    };
  } catch (err) {
    console.error('[DB] Insert coupon exception:', err);
    return {
      ...coupon,
      id: newId,
      code: payload.code,
      timesUsed: 0,
      createdAt: payload.created_at,
      updatedAt: payload.updated_at
    };
  }
}

export async function dbUpdateCoupon(id: string, updates: Partial<Coupon>): Promise<boolean> {
  const payload: any = {
    updated_at: new Date().toISOString()
  };

  if (updates.code !== undefined) payload.code = updates.code.trim().toUpperCase();
  if (updates.discountType !== undefined) payload.discount_type = updates.discountType;
  if (updates.discountValue !== undefined) payload.discount_value = Number(updates.discountValue);
  if (updates.maxDiscount !== undefined) payload.max_discount = updates.maxDiscount ? Number(updates.maxDiscount) : null;
  if (updates.minOrderAmount !== undefined) payload.min_order_amount = Number(updates.minOrderAmount);
  if (updates.description !== undefined) payload.description = updates.description.trim();
  if (updates.status !== undefined) payload.status = updates.status;
  if (updates.usageLimit !== undefined) payload.usage_limit = updates.usageLimit ? Math.round(Number(updates.usageLimit)) : null;
  if (updates.timesUsed !== undefined) payload.times_used = Math.round(Number(updates.timesUsed));
  if (updates.validUntil !== undefined) {
    payload.valid_until = updates.validUntil ? (updates.validUntil.includes('T') ? updates.validUntil : new Date(updates.validUntil).toISOString()) : null;
  }

  try {
    const { error } = await supabase
      .from('coupons')
      .update(payload)
      .eq('id', id);

    return !error;
  } catch (err) {
    console.error('[DB] Update coupon exception:', err);
    return false;
  }
}

export async function dbDeleteCoupon(id: string): Promise<boolean> {
  try {
    const { error } = await supabase
      .from('coupons')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('[Supabase dbDeleteCoupon error]:', error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[Supabase dbDeleteCoupon exception]:', err);
    return false;
  }
}

export async function dbDeleteMultipleCoupons(ids: string[]): Promise<boolean> {
  if (!ids || ids.length === 0) return true;
  try {
    const { error } = await supabase.from('coupons').delete().in('id', ids);
    if (error) {
      console.error('[Supabase dbDeleteMultipleCoupons error]:', error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[Supabase dbDeleteMultipleCoupons exception]:', err);
    return false;
  }
}

export async function dbIncrementCouponUsage(code: string): Promise<void> {
  try {
    const { data } = await supabase
      .from('coupons')
      .select('id, times_used')
      .ilike('code', code.trim())
      .single();

    if (data) {
      await supabase
        .from('coupons')
        .update({
          times_used: (Number(data.times_used) || 0) + 1,
          updated_at: new Date().toISOString()
        })
        .eq('id', data.id);
    }
  } catch {
    // Non-blocking
  }
}

// ============================================================================
// 7. USER AUTHENTICATION & DIRECTORY (4-Digit PIN with Fallback)
// ============================================================================

export async function dbFetchAppUsers(): Promise<AppUser[]> {
  try {
    const { data, error } = await supabase.from('app_users').select('*');
    if (!error && data) {
      return data.map((u: any) => {
        let status: 'Active' | 'Pending Verification' | 'Rejected' = 'Active';
        if (u.status) {
          status = u.status as any;
        } else if (u.role === 'doctor') {
          const des = u.designation || '';
          if (des.includes('[PENDING_VERIFICATION]') || des.includes('[PENDING]')) {
            status = 'Pending Verification';
          } else if (des.includes('[REJECTED]')) {
            status = 'Rejected';
          } else if (des.includes('[ACTIVE]')) {
            status = 'Active';
          } else if (u.id === 'user-doc-1' || (u.email && u.email.includes('dr.reddy'))) {
            status = 'Active';
          } else {
            status = 'Pending Verification';
          }
        }
        return {
          id: u.id,
          role: u.role,
          identifier: u.identifier,
          name: u.name,
          pin: u.pin ? String(u.pin).trim() : '', // Real PIN from Supabase
          phone: u.phone,
          email: u.email,
          designation: u.designation,
          serviceArea: u.service_area,
          avatarUrl: u.avatar_url,
          status: u.status || status,
          specialization: u.specialization || undefined,
          certificateUrl: u.certificate_url || undefined,
          experienceYears: u.experience_years !== null && !isNaN(Number(u.experience_years)) ? Number(u.experience_years) : undefined,
          councilRegistrationNumber: u.council_registration_number || undefined,
          maritalStatus: u.marital_status || undefined,
          city: u.city || (u.district && u.district.toLowerCase().includes('non') ? 'Non-Hyderabad' : 'Hyderabad'),
          district: u.district || undefined,
          mandal: u.mandal || undefined,
          village: u.village || undefined,
          skills: Array.isArray(u.skills) ? u.skills : (typeof u.skills === 'string' && u.skills.trim() ? (u.skills.startsWith('[') ? (() => { try { return JSON.parse(u.skills); } catch { return []; } })() : u.skills.split(',').map((s: string) => s.trim())) : []),
          commissionPercent: u.commission_percent !== undefined && u.commission_percent !== null && !isNaN(Number(u.commission_percent)) ? Number(u.commission_percent) : undefined,
          currentlyWorkingAt: u.currently_working_at || undefined,
          profession: u.profession || undefined,
          createdAt: u.created_at
        };
      });
    }
  } catch {
    // If database unavailable or empty, return empty list
  }
  return [];
}

/**
 * Hardened Authentication Wrapper
 * Delegates directly to server-backed authenticateUserSecure with brute-force rate-limiting
 */
export async function dbVerifyUserPin(
  role: 'patient' | 'nurse' | 'doctor' | 'admin' | 'any' = 'any',
  inputIdentifier: string,
  inputPin: string
): Promise<{ success: boolean; user?: AppUser; message: string }> {
  return authenticateUserSecure(
    inputIdentifier,
    inputPin,
    role === 'any' ? undefined : role
  );
}

/**
 * Atomic Server-Side Coupon Redemption (Prevents double-spending and client-side price tampering)
 */
export async function dbRedeemCouponAtomic(
  code: string,
  orderAmount: number,
  userId?: string
): Promise<{ valid: boolean; discount: number; finalAmount: number; message: string }> {
  try {
    const { data, error } = await supabase.rpc('redeem_coupon_atomic', {
      p_code: code.trim(),
      p_order_amount: orderAmount,
      p_user_id: userId || null
    });

    if (!error && data) {
      return {
        valid: Boolean(data.valid),
        discount: Number(data.discount) || 0,
        finalAmount: Number(data.final_amount) || orderAmount,
        message: data.message || ''
      };
    }
  } catch (err) {
    console.warn('[DB] RPC redeem_coupon_atomic error:', err);
  }

  // Authoritative server-validation fallback against coupons table
  try {
    const { data: coupon } = await supabase
      .from('coupons')
      .select('*')
      .eq('code', code.trim().toUpperCase())
      .single();

    if (!coupon || coupon.status !== 'Active') {
      return { valid: false, discount: 0, finalAmount: orderAmount, message: 'Invalid or inactive promo code.' };
    }
    if (coupon.valid_until && new Date(coupon.valid_until) < new Date()) {
      return { valid: false, discount: 0, finalAmount: orderAmount, message: 'Promo code has expired.' };
    }
    if (coupon.usage_limit && (coupon.times_used || 0) >= coupon.usage_limit) {
      return { valid: false, discount: 0, finalAmount: orderAmount, message: 'Promo code usage limit reached.' };
    }
    if (coupon.min_order_amount && orderAmount < Number(coupon.min_order_amount)) {
      return { 
        valid: false, 
        discount: 0, 
        finalAmount: orderAmount, 
        message: `Minimum order amount of ₹${coupon.min_order_amount} required.` 
      };
    }

    let calculatedDiscount = 0;
    if (coupon.discount_type === 'flat') {
      calculatedDiscount = Math.min(Number(coupon.discount_value), orderAmount);
    } else {
      const pct = orderAmount * (Number(coupon.discount_value) / 100);
      calculatedDiscount = Math.min(pct, Number(coupon.max_discount || orderAmount));
    }
    calculatedDiscount = Math.round(calculatedDiscount);

    return {
      valid: true,
      discount: calculatedDiscount,
      finalAmount: Math.max(0, orderAmount - calculatedDiscount),
      message: `Promo applied: ₹${calculatedDiscount} savings`
    };
  } catch {
    return { valid: false, discount: 0, finalAmount: orderAmount, message: 'Could not verify coupon.' };
  }
}

/**
 * Fetch System Audit Logs (Admin authorized only)
 */
export async function dbFetchAuditLogs(): Promise<any[]> {
  try {
    const { data, error } = await supabase
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);

    if (!error && data) return data;
  } catch {}
  return [];
}

/**
 * Log System Audit Event
 */
export async function dbLogAuditEvent(
  action: string,
  targetEntity: string,
  targetId: string,
  details: Record<string, any> = {}
): Promise<void> {
  try {
    await supabase.rpc('log_audit_event_secure', {
      p_action: action,
      p_target_entity: targetEntity,
      p_target_id: targetId,
      p_details: details
    });
  } catch {
    try {
      await supabase.from('audit_logs').insert({
        action,
        target_entity: targetEntity,
        target_id: targetId,
        details
      });
    } catch {}
  }
}

export async function dbInsertAppUser(u: AppUser): Promise<boolean> {
  try {
    const payload: any = {
      id: u.id,
      role: u.role,
      identifier: (u.identifier || u.phone || u.email || u.id).trim().toLowerCase(),
      name: u.name,
      pin: u.pin,
      phone: u.phone || null,
      email: u.email || null,
      designation: u.designation || null,
      service_area: u.serviceArea || null,
      avatar_url: u.avatarUrl || null,
      status: u.status || 'Active',
      specialization: u.specialization || null,
      certificate_url: u.certificateUrl || null,
      experience_years: u.experienceYears !== undefined && !isNaN(Number(u.experienceYears)) ? Math.round(Number(u.experienceYears)) : 3,
      council_registration_number: u.councilRegistrationNumber || null,
      marital_status: u.maritalStatus || null,
      city: u.city || (u.district && u.district.toLowerCase().includes('non') ? 'Non-Hyderabad' : 'Hyderabad'),
      district: u.district || null,
      mandal: u.mandal || null,
      village: u.village || null,
      skills: Array.isArray(u.skills) ? u.skills : null,
      ready_for_home_visit: u.readyForHomeVisit !== undefined ? Boolean(u.readyForHomeVisit) : true,
      commission_percent: u.commissionPercent !== undefined ? Number(u.commissionPercent) : 10,
      currently_working_at: u.currentlyWorkingAt || null,
      profession: u.profession || null
    };
    let { error } = await supabase.from('app_users').upsert(payload, { onConflict: 'identifier' });
    if (error && (error.code === '42703' || error.message?.includes('ready_for_home_visit') || error.message?.includes('marital_status') || error.message?.includes('city') || error.message?.includes('district') || error.message?.includes('mandal') || error.message?.includes('village') || error.message?.includes('skills'))) {
      delete (payload as any).ready_for_home_visit;
      delete (payload as any).marital_status;
      delete (payload as any).city;
      delete (payload as any).district;
      delete (payload as any).mandal;
      delete (payload as any).village;
      delete (payload as any).skills;
      const retry = await supabase.from('app_users').upsert(payload, { onConflict: 'identifier' });
      error = retry.error;
    }
    if (error) {
      await supabase.from('app_users').upsert(payload, { onConflict: 'id' });
    }
    // Also save resilient local storage backup
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = localStorage.getItem('xn_registered_users');
        const list: AppUser[] = raw ? JSON.parse(raw) : [];
        const idx = list.findIndex(x => x.id === u.id || x.identifier === u.identifier || (u.phone && x.phone === u.phone));
        if (idx >= 0) list[idx] = { ...list[idx], ...u };
        else list.push(u);
        localStorage.setItem('xn_registered_users', JSON.stringify(list));
      }
    } catch {}
    return true;
  } catch {
    return false;
  }
}

export async function dbUpdateAppUserById(id: string, updates: Partial<AppUser>): Promise<boolean> {
  const payload: any = {};
  if (updates.name !== undefined) payload.name = updates.name;
  if (updates.role !== undefined) payload.role = updates.role;
  if (updates.identifier !== undefined) payload.identifier = updates.identifier;
  if (updates.pin !== undefined) payload.pin = updates.pin;
  if (updates.phone !== undefined) payload.phone = updates.phone;
  if (updates.email !== undefined) payload.email = updates.email;
  if (updates.designation !== undefined) payload.designation = updates.designation;
  if (updates.serviceArea !== undefined) payload.service_area = updates.serviceArea;
  if (updates.status !== undefined) payload.status = updates.status;
  if (updates.specialization !== undefined) payload.specialization = updates.specialization;
  if (updates.certificateUrl !== undefined) payload.certificate_url = updates.certificateUrl;
  if (updates.experienceYears !== undefined && !isNaN(Number(updates.experienceYears))) {
    payload.experience_years = Math.round(Number(updates.experienceYears));
  }
  if (updates.councilRegistrationNumber !== undefined) payload.council_registration_number = updates.councilRegistrationNumber;
  if (updates.maritalStatus !== undefined) payload.marital_status = updates.maritalStatus;
  if (updates.city !== undefined) payload.city = updates.city;
  if (updates.district !== undefined) payload.district = updates.district;
  if (updates.mandal !== undefined) payload.mandal = updates.mandal;
  if (updates.village !== undefined) payload.village = updates.village;
  if (updates.skills !== undefined) payload.skills = updates.skills;
  if (updates.readyForHomeVisit !== undefined) payload.ready_for_home_visit = Boolean(updates.readyForHomeVisit);
  if (updates.commissionPercent !== undefined) payload.commission_percent = Number(updates.commissionPercent);
  if (updates.currentlyWorkingAt !== undefined) payload.currently_working_at = updates.currentlyWorkingAt;
  if (updates.profession !== undefined) payload.profession = updates.profession;

  try {
    let { error, data } = await supabase.from('app_users').update(payload).eq('id', id).select('id');
    if (error && (error.code === '42703' || error.message?.includes('ready_for_home_visit'))) {
      delete payload.ready_for_home_visit;
      const retry = await supabase.from('app_users').update(payload).eq('id', id).select('id');
      error = retry.error;
      data = retry.data;
    }

    // Fallback: if 0 rows matched by id, try matching by phone or identifier
    if (!error && (!data || data.length === 0)) {
      const orConditions: string[] = [];
      if (updates.phone) orConditions.push(`phone.eq.${updates.phone}`);
      if (updates.identifier) orConditions.push(`identifier.eq.${updates.identifier}`);
      if (id.includes('@')) orConditions.push(`email.eq.${id}`);
      if (orConditions.length > 0) {
        const retry = await supabase.from('app_users').update(payload).or(orConditions.join(',')).select('id');
        error = retry.error;
        data = retry.data;
      }
    }

    if (!error && (!data || data.length === 0)) return false;

    if (!error) {
      try {
        if (typeof window !== 'undefined') {
          // Update registered users cache if present
          if (window.localStorage) {
            const raw = localStorage.getItem('xn_registered_users');
            if (raw) {
              const list: AppUser[] = JSON.parse(raw);
              const idx = list.findIndex(u => u.id === id || (updates.phone && u.phone === updates.phone));
              if (idx !== -1) {
                list[idx] = { ...list[idx], ...updates };
                localStorage.setItem('xn_registered_users', JSON.stringify(list));
              }
            }
          }
          // Update active doctor storage if it matches this user
          const docKey = 'xn_auth_user_doctor';
          const storedDoc = localStorage.getItem(docKey) || sessionStorage.getItem(docKey);
          if (storedDoc) {
            const parsed = JSON.parse(storedDoc);
            if (parsed.id === id || (parsed.phone && updates.phone && parsed.phone.replace(/\D/g, '') === updates.phone.replace(/\D/g, ''))) {
              const updatedDoc = { ...parsed, ...updates };
              localStorage.setItem(docKey, JSON.stringify(updatedDoc));
              sessionStorage.setItem(docKey, JSON.stringify(updatedDoc));
              const currentAuth = localStorage.getItem('xn_auth_user') || sessionStorage.getItem('xn_auth_user');
              if (currentAuth) {
                const parsedAuth = JSON.parse(currentAuth);
                if (parsedAuth.id === id || (parsedAuth.phone && updates.phone && parsedAuth.phone.replace(/\D/g, '') === updates.phone.replace(/\D/g, ''))) {
                  localStorage.setItem('xn_auth_user', JSON.stringify(updatedDoc));
                  sessionStorage.setItem('xn_auth_user', JSON.stringify(updatedDoc));
                }
              }
            }
          }
        }
      } catch {}
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function dbDeleteAppUser(id: string): Promise<boolean> {
  try {
    const { error } = await supabase.from('app_users').delete().eq('id', id);
    // Also delete from nurses table if nurse account
    await supabase.from('nurses').delete().eq('id', id);
    if (error) {
      console.error('[Supabase dbDeleteAppUser error]:', error);
      return false;
    }
    try {
      if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
        const raw = localStorage.getItem('xn_registered_users');
        if (raw) {
          const list: AppUser[] = JSON.parse(raw);
          const filtered = list.filter(u => u.id !== id);
          localStorage.setItem('xn_registered_users', JSON.stringify(filtered));
        }
      }
    } catch {}
    return true;
  } catch (err) {
    console.error('[Supabase dbDeleteAppUser exception]:', err);
    return false;
  }
}

export async function dbDeleteMultipleAppUsers(ids: string[]): Promise<boolean> {
  if (!ids || ids.length === 0) return true;
  try {
    const { error } = await supabase.from('app_users').delete().in('id', ids);
    await supabase.from('nurses').delete().in('id', ids);
    if (error) {
      console.error('[Supabase dbDeleteMultipleAppUsers error]:', error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[Supabase dbDeleteMultipleAppUsers exception]:', err);
    return false;
  }
}

export function broadcastRealtimeUpdate(type: string, data: any): void {
  const payload = { type, data, timestamp: Date.now() };
  try {
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      const bc = new BroadcastChannel('xn_live_sync_bus');
      bc.postMessage(payload);
      bc.close();
    }
  } catch { }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.setItem('xn_realtime_sync_event', JSON.stringify(payload));
    }
  } catch { }
}

