import { reconcilePatientReferral } from './lib/referralLifecycle';
import { mapLeadRow, mapBookingRow } from './lib/supabase';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Header } from './components/Header';
import { Hero } from './components/Hero';
import { PrescriptionBanner } from './components/PrescriptionBanner';
import { ServicesSection } from './components/ServicesSection';
import { AboutSection } from './components/AboutSection';
import { WhyChooseUs } from './components/WhyChooseUs';
import { HowItWorks } from './components/HowItWorks';
import { DoctorConsultSection } from './components/DoctorConsultSection';
import { Testimonials } from './components/Testimonials';
import { BookingModal } from './components/BookingModal';
import { QrCodeModal } from './components/QrCodeModal';
import { NurseDashboard } from './components/NurseDashboard';
import { AdminDashboard } from './components/AdminDashboard';
import { DoctorDashboard } from './components/DoctorDashboard';
import { AiAssistant } from './components/AiAssistant';
import { Footer } from './components/Footer';
import { MobileBottomBar } from './components/MobileBottomBar';
import { EmptyStatePage } from './components/EmptyStatePage';
import { NotFoundPage } from './components/NotFoundPage';
import { LoginPage } from './components/LoginPage';
import { PolicyModal, PolicyType } from './components/PolicyModal';
import { AuthGuard } from './components/AuthGuard';
import { PullToRefresh } from './components/PullToRefresh';
import { LocalSeoPage } from './components/LocalSeoPage';
import { findSeoPageBySlug } from './data/hyderabadSeoPages';
import {
  supabase,
  dbFetchBookings,
  dbSaveBooking,
  dbFetchNurses,
  dbUpdateNurse,
  dbSaveLead,
  dbFetchLeads,
  dbFetchConsultations,
  dbSaveConsultation,
  dbFetchServices,
  dbFetchCoupons,
  dbInsertCoupon,
  dbUpdateCoupon,
  dbDeleteCoupon,
  dbDeleteMultipleCoupons,
  dbFetchAppUsers,
  dbInsertBooking,
  dbUpdateBooking,
  dbDeleteBooking,
  dbDeleteMultipleBookings,
  dbInsertNurse,
  dbRecordNurseEarningsChange,
  dbUpdateNurseById,
  dbDeleteNurse,
  dbDeleteMultipleNurses,
  dbInsertLead,
  dbUpdateLeadById,
  dbDeleteLead,
  dbDeleteMultipleLeads,
  dbInsertService,
  dbUpdateServiceById,
  dbDeleteService,
  dbDeleteMultipleServices,
  dbInsertConsultation,
  dbUpdateConsultationById,
  dbDeleteConsultation,
  dbDeleteMultipleConsultations,
  dbInsertAppUser,
  dbUpdateAppUserById,
  dbDeleteAppUser,
  dbDeleteMultipleAppUsers
} from './lib/supabase';

import {
  Booking,
  NurseProfile,
  NurseEarningsChange,
  NurseLead,
  DoctorConsultation,
  ServiceId,
  ServiceItem,
  AppUser,
  Coupon
} from './types';
import { uploadToCloudflareStorage } from './lib/cloudflareStorage';
import { formatDateDDMMYY } from './lib/dateUtils';
import { isNurseApprovalBlocked, isNurseApproved, resolveNurseStatus } from './lib/nurseStatus';
import {
  deduplicateBookings,
  deduplicateLeads,
  normalizePhone10,
  areBookingsDuplicate,
  findMatchingNurseForLead,
  findMatchingLeadForNurse,
  findMatchingBookingForPatientLead,
  findMatchingLeadForPatientBooking
} from './lib/nurseCalculations';

function sortServicesWithCustomOrder(rawList: ServiceItem[]): ServiceItem[] {
  if (!Array.isArray(rawList) || rawList.length === 0) return rawList;
  try {
    const savedOrderRaw = localStorage.getItem('xn_services_order');
    if (savedOrderRaw) {
      const orderList: { id: string; order: number }[] = JSON.parse(savedOrderRaw);
      const orderMap = new Map(orderList.map((item) => [item.id, Number(item.order)]));
      return [...rawList].sort((a, b) => {
        const orderA = orderMap.has(a.id) ? orderMap.get(a.id)! : (a.displayOrder ?? 9999);
        const orderB = orderMap.has(b.id) ? orderMap.get(b.id)! : (b.displayOrder ?? 9999);
        if (orderA !== orderB) return orderA - orderB;
        return (a.displayOrder ?? 9999) - (b.displayOrder ?? 9999);
      });
    }
  } catch { }
  return [...rawList].sort((a, b) => (a.displayOrder ?? 9999) - (b.displayOrder ?? 9999));
}

export const App: React.FC = () => {
  // URL Routing State
  const [currentPath, setCurrentPath] = useState<string>(() => {
    return window.location.pathname || '/';
  });

  // Policy Modal state (Privacy, Terms, Refund)
  const [activePolicy, setActivePolicy] = useState<PolicyType>(null);

  // Dynamic Document Titles & Meta Descriptions
  useEffect(() => {
    let title = 'Xpress Nurse | Home Nursing & Medical Care at Your Doorstep';
    let metaDesc = 'Xpress Nurse connects patients and families with trained nursing professionals for safe, compassionate care at home in Hyderabad. IV saline infusion, wound dressing, catheter care, Ryles tube, and online doctor consultation. Call 75696 57371.';

    const seoPage = findSeoPageBySlug(currentPath);

    if (seoPage) {
      title = seoPage.title;
      metaDesc = seoPage.metaDescription;
    } else if (currentPath === '/nurse') {
      title = 'Nurse Staff Portal & Rewards | Xpress Nurse';
      metaDesc = 'Xpress Nurse Staff Portal - Manage assigned home visits, patient referrals, points ledger, and service dispatch in Hyderabad.';
    } else if (currentPath === '/doctor') {
      title = 'Doctor Teleconsultation Panel | Xpress Nurse';
      metaDesc = 'Xpress Nurse Tele-Consultation Panel - Clinical assessment and instant digital prescription issuance for home nursing patients.';
    } else if (currentPath === '/admin') {
      title = 'Admin Operations & Dispatch | Xpress Nurse';
      metaDesc = 'Xpress Nurse Dispatch & Operations Dashboard - Real-time booking triage, nurse routing, and fleet allocation across Hyderabad.';
    } else if (currentPath === '/empty') {
      title = 'Patient Appointment Records | Xpress Nurse';
      metaDesc = 'Review and manage your home nurse visits and clinical appointments with Xpress Nurse.';
    } else if (currentPath === '/login') {
      title = 'Staff & Patient Portal Login | Xpress Nurse';
      metaDesc = 'Secure portal login for patients, registered nurses, doctors, and operational staff of Xpress Nurse.';
    } else if (currentPath === '/about') {
      title = 'About Us | Xpress Nurse — Hyderabad Home Care';
      metaDesc = 'Learn about Xpress Nurse, Hyderabad’s premier home nursing and clinical procedure service provider with certified nurses.';
      setTimeout(() => {
        const el = document.getElementById('about');
        if (el) el.scrollIntoView({ behavior: 'smooth' });
      }, 150);
    } else if (currentPath === '/services') {
      title = 'Home Nursing Services in Hyderabad | Xpress Nurse';
      metaDesc = 'Complete catalog of doorstep nursing services in Hyderabad: IV saline infusion, wound dressing, catheter insertion, Ryles tube, and lab testing.';
      setTimeout(() => {
        const el = document.getElementById('services');
        if (el) el.scrollIntoView({ behavior: 'smooth' });
      }, 150);
    } else if (currentPath === '/contact') {
      title = 'Contact & 24/7 Helpline | Xpress Nurse Hyderabad';
      metaDesc = 'Get in touch with Xpress Nurse Hyderabad. Call or WhatsApp 75696 57371 for instant doorstep nurse booking.';
    } else if (currentPath === '/blog') {
      title = 'Home Healthcare & Clinical Guide | Xpress Nurse';
      metaDesc = 'Clinical insights, patient guides, and expert home nursing advice from Xpress Nurse Hyderabad.';
    } else if (currentPath === '/privacy-policy') {
      setActivePolicy('privacy');
    } else if (currentPath === '/terms-and-conditions') {
      setActivePolicy('terms');
    } else if (currentPath === '/refund-policy') {
      setActivePolicy('refund');
    } else if (currentPath !== '/' && currentPath !== '') {
      title = '404 - Page Not Found | Xpress Nurse';
      metaDesc = 'The requested healthcare page could not be found on Xpress Nurse.';
    }

    document.title = title;

    let metaTag = document.querySelector('meta[name="description"]');
    if (!metaTag) {
      metaTag = document.createElement('meta');
      metaTag.setAttribute('name', 'description');
      document.head.appendChild(metaTag);
    }
    metaTag.setAttribute('content', metaDesc);
  }, [currentPath]);

  // Listen to browser Back/Forward navigation
  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(window.location.pathname || '/');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Programmatic navigation updating URL bar
  const navigate = (path: string) => {
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    setCurrentPath(path.split('?')[0]);
    window.scrollTo(0, 0);
  };

  // Automatically direct users with referral links (?ref= or ?referral=) to the registration portal
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const refCode = params.get('ref') || params.get('referral');
    if (refCode && currentPath !== '/login') {
      navigate('/login' + window.location.search);
    }
  }, [currentPath]);

  // =========================================================================
  // ALL DATA FETCHED FROM SUPABASE DATABASE WITH LOCALSTORAGE PERSISTENCE
  // =========================================================================
  const [services, setServices] = useState<ServiceItem[]>(() => {
    try {
      const cached = localStorage.getItem('xn_cached_services');
      if (cached !== null) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) return sortServicesWithCustomOrder(parsed);
      }
    } catch { }
    return [];
  });

  // SECURITY & PRIVACY: Patient bookings contain protected health information (PHI)
  // They are strictly stored in memory and temporary tab sessionStorage, NEVER in permanent localStorage
  const [bookings, setBookings] = useState<Booking[]>(() => {
    try {
      localStorage.removeItem('xn_cached_bookings'); // Purge legacy permanent cache
      const cached = sessionStorage.getItem('xn_session_bookings');
      if (cached !== null) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          return deduplicateBookings(parsed.filter(b => b.id !== 'BK-8901' && b.id !== 'BK-8902' && b.id !== 'BK-8903'));
        }
      }
    } catch { }
    return [];
  });

  const [nurses, setNurses] = useState<NurseProfile[]>(() => {
    try {
      const cached = sessionStorage.getItem('xn_session_nurses') || localStorage.getItem('xn_cached_nurses');
      if (cached !== null) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          return parsed
            .filter(n => n.id !== 'nurse-101' && n.id !== 'nurse-102' && n.id !== 'nurse-103' && n.id !== 'nurse-104')
            .map(n => {
              const updated = { ...n };
              if (Number(n.convertedLeads || 0) === 0 && Number(n.referralEarningsRupees || 0) > 0) {
                updated.referralEarningsRupees = 0;
              }
              if (Number(n.completedVisits || 0) === 0 && Number(n.earningsPending || 0) > 0) {
                updated.earningsPending = 0;
              }
              if (Number(updated.referralEarningsRupees || 0) === 0 && Number(updated.earningsPending || 0) === 0) {
                updated.totalPayout = 0;
                updated.totalEarningsRupees = 0;
              }
              return updated;
            });
        }
      }
    } catch { }
    return [];
  });

  // SECURITY: Patient leads contain phone numbers & personal addresses - never store in permanent localStorage
  const [leads, setLeads] = useState<NurseLead[]>(() => {
    try {
      localStorage.removeItem('xn_cached_leads');
      const cached = sessionStorage.getItem('xn_session_leads');
      if (cached !== null) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          return deduplicateLeads(parsed.filter(l => l.id !== 'LD-4001' && l.id !== 'LD-4002'));
        }
      }
    } catch { }
    return [];
  });

  // SECURITY: Doctor consultations contain private patient symptoms & prescriptions
  const [consultations, setConsultations] = useState<DoctorConsultation[]>(() => {
    try {
      localStorage.removeItem('xn_cached_consultations');
      const cached = sessionStorage.getItem('xn_session_consultations');
      if (cached !== null) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch { }
    return [];
  });

  const [coupons, setCoupons] = useState<Coupon[]>(() => {
    try {
      const cached = localStorage.getItem('xn_cached_coupons');
      if (cached !== null) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const cleaned = parsed.filter(c => c.id !== 'coup-1' && c.id !== 'coup-2' && c.id !== 'coup-3');
          if (cleaned.length > 0) return cleaned;
        }
      }
    } catch { }
    return [];
  });

  // SECURITY: System users contain internal staff data - never store in permanent localStorage
  const [appUsers, setAppUsers] = useState<AppUser[]>(() => {
    try {
      localStorage.removeItem('xn_cached_app_users');
      const cached = sessionStorage.getItem('xn_session_app_users');
      if (cached !== null) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          return parsed.filter(u => u.id !== 'user-nurse-101' && u.id !== 'user-nurse-102' && u.id !== 'user-nurse-103' && u.id !== 'user-nurse-104');
        }
      }
    } catch { }
    return [];
  });

  const [dbLoading, setDbLoading] = useState(false);

  // Synchronize collections: public catalog in localStorage, sensitive PHI in sessionStorage
  useEffect(() => {
    try { localStorage.setItem('xn_cached_services', JSON.stringify(services)); } catch { }
  }, [services]);

  useEffect(() => {
    try {
      localStorage.removeItem('xn_cached_bookings');
      sessionStorage.setItem('xn_session_bookings', JSON.stringify(deduplicateBookings(bookings)));
    } catch { }
  }, [bookings]);

  useEffect(() => {
    try {
      sessionStorage.setItem('xn_session_nurses', JSON.stringify(nurses));
      localStorage.setItem('xn_cached_nurses', JSON.stringify(nurses));
    } catch { }
  }, [nurses]);

  useEffect(() => {
    try {
      localStorage.removeItem('xn_cached_leads');
      sessionStorage.setItem('xn_session_leads', JSON.stringify(deduplicateLeads(leads)));
    } catch { }
  }, [leads]);

  useEffect(() => {
    try {
      localStorage.removeItem('xn_cached_consultations');
      sessionStorage.setItem('xn_session_consultations', JSON.stringify(consultations));
    } catch { }
  }, [consultations]);

  useEffect(() => {
    try { localStorage.setItem('xn_cached_coupons', JSON.stringify(coupons)); } catch { }
  }, [coupons]);

  useEffect(() => {
    try {
      localStorage.removeItem('xn_cached_app_users');
      sessionStorage.setItem('xn_session_app_users', JSON.stringify(appUsers));
    } catch { }
  }, [appUsers]);

  // Master Scroll-Driven Slide-Down & Reveal Animation Engine
  useEffect(() => {
    const observerCallback: IntersectionObserverCallback = (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
        }
      });
    };

    const observer = new IntersectionObserver(observerCallback, {
      threshold: 0.05,
      rootMargin: '0px 0px -40px 0px'
    });

    const attachTargets = () => {
      const selectors = [
        'section.section-spacing',
        '.reveal-on-scroll',
        '.section-header',
        '.service-card-editorial',
        '.why-card-editorial',
        '.step-card-editorial',
        '.testimonial-card-editorial',
        '.doctor-hero-box',
        '.about-narrative-card',
        '.about-standards-card',
        '.rx-strip-card',
        '.services-filter-container',
        '.footer-simple'
      ];

      const targets = document.querySelectorAll<HTMLElement>(selectors.join(', '));
      const windowHeight = window.innerHeight;

      targets.forEach((el, index) => {
        if (!el.classList.contains('reveal-on-scroll')) {
          el.classList.add('reveal-on-scroll');
          if (!el.className.includes('reveal-delay')) {
            el.classList.add(`reveal-delay-${(index % 6) + 1}`);
          }
        }

        // If already above the fold or in viewport on initial render, reveal immediately
        const rect = el.getBoundingClientRect();
        if (rect.top < windowHeight * 0.92 && rect.bottom > 0) {
          el.classList.add('is-visible');
        } else {
          observer.observe(el);
        }
      });
    };

    // Passive scroll check so slide-down animation is instant and buttery smooth
    const handleScroll = () => {
      const unrevealed = document.querySelectorAll<HTMLElement>('.reveal-on-scroll:not(.is-visible)');
      const triggerLine = window.innerHeight - 35;
      unrevealed.forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.top <= triggerLine && rect.bottom >= 0) {
          el.classList.add('is-visible');
        }
      });
    };

    // Attach after DOM paint
    const timer = setTimeout(attachTargets, 80);
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll, { passive: true });

    return () => {
      clearTimeout(timer);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
      observer.disconnect();
    };
  }, [currentPath, services]);

  // Session resolver prioritizing tab isolation and role-scoped persistence
  const resolveSessionUser = (targetPath?: string): AppUser | null => {
    if (typeof window === 'undefined') return null;
    const path = targetPath || window.location.pathname || '/';

    const parseUser = (raw: string | null): AppUser | null => {
      if (!raw) return null;
      try {
        const u = JSON.parse(raw);
        return u && u.id && u.role ? u : null;
      } catch {
        return null;
      }
    };

    const isAdminRoute = path.startsWith('/admin');
    const isNurseRoute = path.startsWith('/nurse');
    const isDoctorRoute = path.startsWith('/doctor');
    const isLoginRoute = path.startsWith('/login');

    if (isAdminRoute) {
      const tabUser = parseUser(sessionStorage.getItem('xn_auth_user'));
      if (tabUser && tabUser.role === 'admin') return tabUser;

      const tabAdmin = parseUser(sessionStorage.getItem('xn_auth_user_admin'));
      if (tabAdmin && tabAdmin.role === 'admin') {
        try { sessionStorage.setItem('xn_auth_user', JSON.stringify(tabAdmin)); } catch {}
        return tabAdmin;
      }

      const localAdmin = parseUser(localStorage.getItem('xn_auth_user_admin'));
      if (localAdmin && localAdmin.role === 'admin') {
        try {
          sessionStorage.setItem('xn_auth_user', JSON.stringify(localAdmin));
          sessionStorage.setItem('xn_auth_user_admin', JSON.stringify(localAdmin));
        } catch {}
        return localAdmin;
      }

      const legacyUser = parseUser(localStorage.getItem('xn_auth_user'));
      if (legacyUser && legacyUser.role === 'admin') {
        try {
          sessionStorage.setItem('xn_auth_user', JSON.stringify(legacyUser));
          sessionStorage.setItem('xn_auth_user_admin', JSON.stringify(legacyUser));
          localStorage.setItem('xn_auth_user_admin', JSON.stringify(legacyUser));
        } catch {}
        return legacyUser;
      }

      return null;
    }

    if (isNurseRoute) {
      const tabUser = parseUser(sessionStorage.getItem('xn_auth_user'));
      if (tabUser && (tabUser.role === 'nurse' || tabUser.role === 'admin')) return tabUser;

      const tabNurse = parseUser(sessionStorage.getItem('xn_auth_user_nurse'));
      if (tabNurse && tabNurse.role === 'nurse') {
        try { sessionStorage.setItem('xn_auth_user', JSON.stringify(tabNurse)); } catch {}
        return tabNurse;
      }

      const localNurse = parseUser(localStorage.getItem('xn_auth_user_nurse'));
      if (localNurse && localNurse.role === 'nurse') {
        try {
          sessionStorage.setItem('xn_auth_user', JSON.stringify(localNurse));
          sessionStorage.setItem('xn_auth_user_nurse', JSON.stringify(localNurse));
        } catch {}
        return localNurse;
      }

      const localAdmin = parseUser(localStorage.getItem('xn_auth_user_admin'));
      if (localAdmin && localAdmin.role === 'admin') {
        return localAdmin;
      }

      const legacyUser = parseUser(localStorage.getItem('xn_auth_user'));
      if (legacyUser && (legacyUser.role === 'nurse' || legacyUser.role === 'admin')) {
        return legacyUser;
      }

      return null;
    }

    if (isDoctorRoute) {
      const tabUser = parseUser(sessionStorage.getItem('xn_auth_user'));
      if (tabUser && (tabUser.role === 'doctor' || tabUser.role === 'admin')) return tabUser;

      const tabDoctor = parseUser(sessionStorage.getItem('xn_auth_user_doctor'));
      if (tabDoctor && tabDoctor.role === 'doctor') {
        try { sessionStorage.setItem('xn_auth_user', JSON.stringify(tabDoctor)); } catch {}
        return tabDoctor;
      }

      const localDoctor = parseUser(localStorage.getItem('xn_auth_user_doctor'));
      if (localDoctor && localDoctor.role === 'doctor') {
        try {
          sessionStorage.setItem('xn_auth_user', JSON.stringify(localDoctor));
          sessionStorage.setItem('xn_auth_user_doctor', JSON.stringify(localDoctor));
        } catch {}
        return localDoctor;
      }

      const localAdmin = parseUser(localStorage.getItem('xn_auth_user_admin'));
      if (localAdmin && localAdmin.role === 'admin') {
        return localAdmin;
      }

      const legacyUser = parseUser(localStorage.getItem('xn_auth_user'));
      if (legacyUser && (legacyUser.role === 'doctor' || legacyUser.role === 'admin')) {
        return legacyUser;
      }

      return null;
    }

    if (isLoginRoute) {
      try {
        const portal = new URLSearchParams(window.location.search).get('portal');
        if (portal === 'admin') {
          return parseUser(sessionStorage.getItem('xn_auth_user_admin')) || parseUser(localStorage.getItem('xn_auth_user_admin'));
        }
        if (portal === 'nurse') {
          return parseUser(sessionStorage.getItem('xn_auth_user_nurse')) || parseUser(localStorage.getItem('xn_auth_user_nurse'));
        }
        if (portal === 'doctor') {
          return parseUser(sessionStorage.getItem('xn_auth_user_doctor')) || parseUser(localStorage.getItem('xn_auth_user_doctor'));
        }
      } catch {}
    }

    const tabUser = parseUser(sessionStorage.getItem('xn_auth_user'));
    if (tabUser) return tabUser;

    return (
      parseUser(localStorage.getItem('xn_auth_user_admin')) ||
      parseUser(localStorage.getItem('xn_auth_user_nurse')) ||
      parseUser(localStorage.getItem('xn_auth_user_doctor')) ||
      parseUser(localStorage.getItem('xn_auth_user'))
    );
  };

  const [authUser, setAuthUser] = useState<AppUser | null>(() => {
    return resolveSessionUser();
  });

  // Keep authUser in sync with current route and tab session
  useEffect(() => {
    const resolved = resolveSessionUser(currentPath);
    setAuthUser(resolved);
  }, [currentPath]);

  const [activeNurseId, setActiveNurseId] = useState<string>(() => {
    try {
      const nurseSession =
        sessionStorage.getItem('xn_auth_user_nurse') ||
        sessionStorage.getItem('xn_auth_user') ||
        localStorage.getItem('xn_auth_user_nurse') ||
        localStorage.getItem('xn_auth_user');
      if (nurseSession) {
        const u = JSON.parse(nurseSession);
        if (u.role === 'nurse' && u.id) return u.id;
      }
      const savedNurseId = localStorage.getItem('xn_active_nurse_id');
      if (savedNurseId) return savedNurseId;
    } catch { }
    return '';
  });

  const fallbackNurse: NurseProfile = {
    id: '',
    name: '',
    phone: '',
    email: '',
    experienceYears: 0,
    qualification: '',
    serviceArea: '',
    status: 'Pending Verification',
    totalLeads: 0,
    convertedLeads: 0,
    totalReferrals: 0,
    pointsEarned: 0,
    referralEarningsRupees: 0,
    rating: 0,
    certificateVerified: false
  };

  // Strictly resolve logged-in nurse first to prevent role/account hijacking
  const rawActiveNurse = (authUser?.role === 'nurse'
    ? nurses.find((n) => n.id === authUser.id) || nurses.find((n) =>
      (n.phone && authUser.phone && n.phone.replace(/\D/g, '') === authUser.phone.replace(/\D/g, '')) ||
      (n.email && (authUser.email || authUser.identifier) && n.email.toLowerCase() === (authUser.email || authUser.identifier).toLowerCase())
    )
    : nurses.find((n) => n.id === activeNurseId)) ||
    (authUser?.role === 'nurse' ? {
      id: authUser.id,
      name: authUser.name,
      phone: authUser.phone || '',
      email: authUser.email || authUser.identifier,
      experienceYears: authUser.experienceYears !== undefined && !isNaN(Number(authUser.experienceYears)) ? Math.max(0, Number(authUser.experienceYears)) : 0,
      qualification: authUser.designation || 'Registered Nurse',
      serviceArea: authUser.serviceArea || 'Hyderabad Central',
      status: (authUser.status as any) || 'Active',
      totalLeads: 0,
      convertedLeads: 0,
      totalReferrals: 0,
      pointsEarned: 0,
      referralEarningsRupees: 0,
      rating: 0,
      certificateVerified: Boolean((authUser as any).certificateVerified || authUser.status === 'Active'),
      certificateUrl: authUser.certificateUrl
    } : fallbackNurse);

  const resolvedCertUrl = rawActiveNurse?.certificateUrl || authUser?.certificateUrl;
  const activeNurseStatus = resolveNurseStatus(rawActiveNurse?.status, authUser?.status, rawActiveNurse?.certificateVerified);

  const activeNurse: NurseProfile = rawActiveNurse ? {
    ...rawActiveNurse,
    certificateUrl: resolvedCertUrl,
    certificateVerified: isNurseApproved(activeNurseStatus, rawActiveNurse.certificateVerified),
    status: activeNurseStatus
  } : fallbackNurse;

  // SECURITY & DATA PRIVACY: A nurse strictly receives patient bookings assigned to or referred by them
  const nurseVisibleBookings = useMemo(() => {
    if (!activeNurse) return [];
    const nursePhone10 = activeNurse.phone ? normalizePhone10(activeNurse.phone) : '';
    const nurseNameLower = (activeNurse.name || '').toLowerCase().trim();
    return deduplicateBookings(bookings).filter((b) => {
      if (b.assignedNurseId === activeNurse.id) return true;
      if (b.assignedNurseName && b.assignedNurseName.toLowerCase().trim() === nurseNameLower) return true;
      if (b.referringNurseId === activeNurse.id) return true;
      if (b.referringNurseName && b.referringNurseName.toLowerCase().trim() === nurseNameLower) return true;
      return false;
    });
  }, [bookings, activeNurse]);

  // SECURITY: A nurse strictly receives leads submitted through their Refer & Earn code
  const nurseVisibleLeads = useMemo(() => {
    if (!activeNurse) return [];
    const nursePhone10 = activeNurse.phone ? normalizePhone10(activeNurse.phone) : '';
    return deduplicateLeads(leads).filter((l) => {
      if (l.nurseId === activeNurse.id) return true;
      if (l.referredNursePhone && nursePhone10 && normalizePhone10(l.referredNursePhone) === nursePhone10) return true;
      return false;
    });
  }, [leads, activeNurse]);

  // Modal States
  const [isBookingOpen, setIsBookingOpen] = useState(false);
  const [preSelectedServiceId, setPreSelectedServiceId] = useState<ServiceId>('saline-infusion');
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);

  // Login success handler — set active nurse based on logged-in user
  const handleLoginSuccess = (user: AppUser) => {
    setAuthUser(user);
    const roleKey = `xn_auth_user_${user.role}`;
    try {
      sessionStorage.setItem('xn_auth_user', JSON.stringify(user));
      sessionStorage.setItem(roleKey, JSON.stringify(user));
      localStorage.setItem(roleKey, JSON.stringify(user));
      localStorage.setItem('xn_auth_user', JSON.stringify(user));
    } catch {}
    // If nurse, switch active nurse directly to their own account
    if (user.role === 'nurse') {
      setActiveNurseId(user.id);
      try {
        localStorage.setItem('xn_active_nurse_id', user.id);
      } catch {}
    }
  };

  const handleLogout = () => {
    setAuthUser(null);
    try {
      sessionStorage.removeItem('xn_auth_user');
      sessionStorage.removeItem('xn_auth_user_nurse');
      sessionStorage.removeItem('xn_auth_user_doctor');
      sessionStorage.removeItem('xn_auth_user_admin');
      localStorage.removeItem('xn_auth_user');
      localStorage.removeItem('xn_auth_user_doctor');
      localStorage.removeItem('xn_auth_user_nurse');
      localStorage.removeItem('xn_active_nurse_id');
    } catch {}
    navigate('/login');
  };

  // =========================================================================
  // SECURE ROLE-AWARE DATA INITIALIZATION
  // Public visitors: only public services & coupons (ZERO patient data transmitted)
  // Authenticated staff: only data required for their specific authorized role
  // =========================================================================
  useEffect(() => {
    async function loadAllDataFromDb() {
      setDbLoading(true);
      try {
        // 1. Purge legacy sensitive storage from localStorage
        try {
          localStorage.removeItem('xn_cached_bookings');
          localStorage.removeItem('xn_cached_leads');
          localStorage.removeItem('xn_cached_consultations');
          localStorage.removeItem('xn_cached_app_users');
        } catch {}

        // 2. Always fetch public catalog services, active coupons, and certified nurse directory (safe for public registration & referral lookup)
        const [remoteServices, remoteCoupons, remoteNursesPublic] = await Promise.all([
          dbFetchServices(),
          dbFetchCoupons(),
          dbFetchNurses()
        ]);

        if (remoteServices !== null) {
          setServices(sortServicesWithCustomOrder(remoteServices));
        }
        if (remoteCoupons !== null) {
          setCoupons(remoteCoupons);
        }
        if (remoteNursesPublic !== null && remoteNursesPublic.length > 0) {
          setNurses(remoteNursesPublic);
        }

        // 3. Inspect if an authenticated session is active (Admin, Nurse, or Doctor)
        const sessionUser = resolveSessionUser(window.location.pathname);
        const role = sessionUser?.role;

        // ONLY load sensitive operational/patient collections if an authenticated session exists:
        if (role === 'admin') {
          const [remoteBookings, remoteNurses, remoteLeads, remoteConsults, remoteAppUsers] = await Promise.all([
            dbFetchBookings(),
            dbFetchNurses(),
            dbFetchLeads(),
            dbFetchConsultations(),
            dbFetchAppUsers()
          ]);
          if (remoteBookings !== null) setBookings(remoteBookings);
          if (remoteNurses !== null) setNurses(remoteNurses);
          if (remoteLeads !== null) setLeads(remoteLeads);
          if (remoteConsults !== null) setConsultations(remoteConsults);
          if (remoteAppUsers !== null) setAppUsers(remoteAppUsers);
        } else if (role === 'nurse') {
          const [remoteBookings, remoteNurses, remoteLeads] = await Promise.all([
            dbFetchBookings(),
            dbFetchNurses(),
            dbFetchLeads()
          ]);
          if (remoteBookings !== null) setBookings(remoteBookings);
          if (remoteNurses !== null) {
            setNurses(remoteNurses);
            // Verify logged-in nurse is active in live database
            const found = sessionUser ? remoteNurses.find(
              (n) => n.id === sessionUser.id || 
                     (n.email && n.email.toLowerCase() === (sessionUser.email || sessionUser.identifier || '').toLowerCase()) || 
                     (n.phone && n.phone.replace(/\D/g, '') === (sessionUser.phone || '').replace(/\D/g, ''))
            ) : undefined;
            if (found && isNurseApproved(found.status, found.certificateVerified)) {
              setActiveNurseId(found.id);
              try { localStorage.setItem('xn_active_nurse_id', found.id); } catch {}
              setAuthUser((prev) => {
                if (prev) {
                  return {
                    ...prev,
                    status: found.status,
                    certificateUrl: found.certificateUrl || prev.certificateUrl
                  };
                }
                return prev;
              });
            } else if (found && found.status !== 'Active') {
              try {
                localStorage.removeItem('xn_auth_user_nurse');
                localStorage.removeItem('xn_active_nurse_id');
                sessionStorage.removeItem('xn_auth_user_nurse');
              } catch {}
              if (window.location.pathname === '/nurse') {
                setAuthUser(null);
                try { sessionStorage.removeItem('xn_auth_user'); } catch {}
                navigate('/login?portal=nurse');
              }
            }
          }
          if (remoteLeads !== null) setLeads(remoteLeads);
        } else if (role === 'doctor') {
          const [remoteConsults, remoteLeads, remoteAppUsers] = await Promise.all([
            dbFetchConsultations(),
            dbFetchLeads(),
            dbFetchAppUsers()
          ]);
          if (remoteConsults !== null) setConsultations(remoteConsults);
          if (remoteLeads !== null) setLeads(remoteLeads);
          if (remoteAppUsers !== null) {
            setAppUsers(remoteAppUsers);
            const currentId = sessionUser?.id;
            const currentPhone = sessionUser?.phone ? sessionUser.phone.replace(/\D/g, '') : '';
            const currentEmail = (sessionUser?.email || sessionUser?.identifier || '').toLowerCase();
            const freshPartner = remoteAppUsers.find(
              (u) => (currentId && u.id === currentId) ||
                     (currentPhone && u.phone && u.phone.replace(/\D/g, '') === currentPhone) ||
                     (currentEmail && ((u.email && u.email.toLowerCase() === currentEmail) || (u.identifier && u.identifier.toLowerCase() === currentEmail)))
            );
            if (freshPartner) {
              setAuthUser(freshPartner);
              try {
                sessionStorage.setItem('xn_auth_user', JSON.stringify(freshPartner));
                sessionStorage.setItem('xn_auth_user_doctor', JSON.stringify(freshPartner));
                localStorage.setItem('xn_auth_user_doctor', JSON.stringify(freshPartner));
              } catch {}
            }
          }
        }
      } catch (err) {
        console.error('[DB] Secure data loading error:', err);
      }
      setDbLoading(false);
      setDbLoading(false);
    }
    loadAllDataFromDb();
  }, []);

  // =========================================================================
  // =========================================================================
  // HELPER: Broadcast realtime updates across browser tabs & windows instantly
  // Uses dual mechanism: BroadcastChannel (0ms in modern browsers) + localStorage storage event fallback
  // =========================================================================
  const broadcastRealtimeUpdate = (type: string, data: any) => {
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
  };

  const lastRefreshTimestampRef = useRef<number>(0);

  // Safe background data refresh with 60s throttle and equality checking to prevent high egress and disk IO exhaustion
  const refreshAllDataFromDb = async (force = false) => {
    const now = Date.now();
    if (!force && now - lastRefreshTimestampRef.current < 30000) {
      return; // Throttled to prevent disk IO burn
    }
    lastRefreshTimestampRef.current = now;

    const sessionUser = authUser || resolveSessionUser(window.location.pathname);
    const role = sessionUser?.role;

    // SECURITY: Unauthenticated visitors never fetch patient bookings, consults, or leads
    if (!role) {
      try {
        const [remoteServices, remoteCoupons] = await Promise.all([
          dbFetchServices(),
          dbFetchCoupons()
        ]);
        if (remoteServices !== null) setServices(sortServicesWithCustomOrder(remoteServices));
        if (remoteCoupons !== null) setCoupons(remoteCoupons);
      } catch {}
      return;
    }

    try {
      const [remoteBookings, remoteNurses, remoteLeads, remoteConsults, remoteAppUsers] = await Promise.all([
        dbFetchBookings(),
        dbFetchNurses(),
        dbFetchLeads(),
        role === 'admin' || role === 'doctor' ? dbFetchConsultations() : Promise.resolve(null),
        role === 'admin' || role === 'doctor' ? dbFetchAppUsers() : Promise.resolve(null)
      ]);

      if (remoteBookings !== null) {
        const deduplicatedMerged = deduplicateBookings(remoteBookings);
        setBookings((prev) => {
          if (prev.length === deduplicatedMerged.length && JSON.stringify(prev) === JSON.stringify(deduplicatedMerged)) {
            return prev;
          }
          return deduplicatedMerged;
        });
      }
      if (remoteNurses !== null) {
        setNurses((prev) => {
          const merged = remoteNurses.map((rn) => {
            const localMatch = prev.find((x) => x.id === rn.id);
            return {
              ...rn,
              currentlyWorkingAt: rn.currentlyWorkingAt || localMatch?.currentlyWorkingAt || undefined
            };
          });
          merged.sort((a, b) => {
            const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
            const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
            return timeB - timeA;
          });
          if (prev.length === merged.length && JSON.stringify(prev) === JSON.stringify(merged)) {
            return prev;
          }
          try { localStorage.setItem('xn_cached_nurses', JSON.stringify(merged)); } catch {}
          return merged;
        });

        // Strictly verify active nurse session against fresh database records
        setAuthUser((prev) => {
          if (prev && prev.role === 'nurse') {
            const found = remoteNurses.find(
              (n) => n.id === prev.id || (n.phone && prev.phone && n.phone.replace(/\D/g, '') === prev.phone.replace(/\D/g, ''))
            );
            if (found && isNurseApproved(found.status, found.certificateVerified)) {
              const updatedUser: AppUser = {
                ...prev,
                status: found.status,
                certificateUrl: found.certificateUrl || prev.certificateUrl
              };
              try {
                const roleKey = `xn_auth_user_${updatedUser.role}`;
                sessionStorage.setItem('xn_auth_user', JSON.stringify(updatedUser));
                sessionStorage.setItem(roleKey, JSON.stringify(updatedUser));
                localStorage.setItem(roleKey, JSON.stringify(updatedUser));
                localStorage.setItem('xn_auth_user', JSON.stringify(updatedUser));
              } catch {}
              return updatedUser;
            } else {
              try {
                sessionStorage.removeItem('xn_auth_user');
                sessionStorage.removeItem('xn_auth_user_nurse');
                localStorage.removeItem('xn_auth_user_nurse');
                localStorage.removeItem('xn_active_nurse_id');
              } catch {}
              if (window.location.pathname === '/nurse') {
                navigate('/login?portal=nurse');
                return null;
              }
            }
          }
          return prev;
        });
      }
      if (remoteLeads !== null) {
        setLeads((prev) => {
          if (prev.length === remoteLeads.length && JSON.stringify(prev) === JSON.stringify(remoteLeads)) {
            return prev;
          }
          return remoteLeads;
        });
      }
      if (remoteConsults !== null) {
        setConsultations((prev) => {
          if (prev.length === remoteConsults.length && JSON.stringify(prev) === JSON.stringify(remoteConsults)) {
            return prev;
          }
          return remoteConsults;
        });
      }
      if (remoteAppUsers !== null) {
        setAppUsers(remoteAppUsers);
        if (role === 'doctor') {
          const currentId = sessionUser?.id;
          const currentPhone = sessionUser?.phone ? sessionUser.phone.replace(/\D/g, '') : '';
          const currentEmail = (sessionUser?.email || sessionUser?.identifier || '').toLowerCase();
          const freshPartner = remoteAppUsers.find(
            (u) => (currentId && u.id === currentId) ||
                   (currentPhone && u.phone && u.phone.replace(/\D/g, '') === currentPhone) ||
                   (currentEmail && ((u.email && u.email.toLowerCase() === currentEmail) || (u.identifier && u.identifier.toLowerCase() === currentEmail)))
          );
          if (freshPartner) {
            setAuthUser(freshPartner);
            try {
              sessionStorage.setItem('xn_auth_user', JSON.stringify(freshPartner));
              sessionStorage.setItem('xn_auth_user_doctor', JSON.stringify(freshPartner));
              localStorage.setItem('xn_auth_user_doctor', JSON.stringify(freshPartner));
            } catch {}
          }
        }
      }
    } catch (e) {
      console.warn('[Realtime Sync] Background sync warning:', e);
    }
  };

  const refreshDataRef = useRef(refreshAllDataFromDb);
  refreshDataRef.current = refreshAllDataFromDb;
  useEffect(() => {
    if (authUser?.id) void refreshDataRef.current(true);
  }, [authUser?.id]);

  // =========================================================================
  // ZERO-DELAY REALTIME SYNC ENGINE
  // Layer 1: BroadcastChannel (Instant Cross-Tab)
  // Layer 2: localStorage StorageEvent (Instant Cross-Window)
  // Layer 3: Focus & Tab Visibility Change (Instant when user switches tabs)
  // Layer 4: Supabase Realtime WebSocket Subscriptions
  // Layer 5: Visible-tab reconciliation every minute
  // =========================================================================
  useEffect(() => {
    const handleSyncEvent = (type: string, data: any) => {
      if (!type) return;

      if (type === 'BOOKING_UPDATE' && data?.id) {
        setBookings((prev) => prev.map((b) => (b.id === data.id ? { ...b, ...data } : b)));
      } else if (type === 'BOOKING_CREATE' && data?.id) {
        setBookings((prev) => {
          const exists = prev.some((b) => b.id === data.id);
          return exists ? prev.map((b) => (b.id === data.id ? { ...b, ...data } : b)) : [data, ...prev];
        });
      } else if (type === 'BOOKING_DELETE' && data?.id) {
        setBookings((prev) => prev.filter((b) => b.id !== data.id));
      } else if (type === 'NURSE_UPDATE' && data?.id) {
        setNurses((prev) => {
          const exists = prev.some((n) => n.id === data.id);
          if (!exists && (typeof data.qualification !== 'string' || typeof data.phone !== 'string')) return prev;
          const next = exists ? prev.map((n) => (n.id === data.id ? { ...n, ...data } : n)) : [data, ...prev];
          try { localStorage.setItem('xn_cached_nurses', JSON.stringify(next)); } catch { }
          return next;
        });
        setAuthUser((prev) => {
          if (prev && (prev.id === data.id || (prev.phone && data.phone && prev.phone.replace(/\D/g, '') === data.phone.replace(/\D/g, '')) || (prev.email && data.email && prev.email.toLowerCase() === data.email.toLowerCase()))) {
            const next = {
              ...prev,
              ...data,
              status: data.status || prev.status,
              certificateVerified: data.certificateVerified !== undefined ? data.certificateVerified : (prev as any).certificateVerified
            };
            try {
              const roleKey = `xn_auth_user_${next.role}`;
              sessionStorage.setItem('xn_auth_user', JSON.stringify(next));
              sessionStorage.setItem(roleKey, JSON.stringify(next));
              localStorage.setItem(roleKey, JSON.stringify(next));
              localStorage.setItem('xn_auth_user', JSON.stringify(next));
            } catch { }
            return next;
          }
          return prev;
        });
      } else if (type === 'NURSE_CREATE' && data?.id) {
        setNurses((prev) => {
          const exists = prev.some((n) => n.id === data.id);
          const next = exists ? prev.map((n) => (n.id === data.id ? { ...n, ...data } : n)) : [data, ...prev];
          return next.sort((a, b) => {
            const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
            const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
            return timeB - timeA;
          });
        });
      } else if (type === 'NURSE_DELETE' && data?.id) {
        setNurses((prev) => prev.filter((n) => n.id !== data.id));
        setAppUsers((prev) => prev.filter((u) => u.id !== data.id));
        setAuthUser((prev) => {
          if (prev && prev.id === data.id) {
            try {
              sessionStorage.removeItem('xn_auth_user');
              sessionStorage.removeItem('xn_auth_user_nurse');
              localStorage.removeItem('xn_auth_user_nurse');
              localStorage.removeItem('xn_active_nurse_id');
            } catch {}
            if (window.location.pathname === '/nurse') {
              navigate('/login?portal=nurse');
              return null;
            }
          }
          return prev;
        });
      } else if (type === 'LEAD_UPDATE' && data?.id) {
        setLeads((prev) => prev.map((l) => (l.id === data.id ? { ...l, ...data } : l)));
      } else if (type === 'LEAD_CREATE' && data?.id) {
        setLeads((prev) => {
          const exists = prev.some((l) => l.id === data.id);
          return exists ? prev.map((l) => (l.id === data.id ? { ...l, ...data } : l)) : [data, ...prev];
        });
      } else if (type === 'LEAD_DELETE' && data?.id) {
        setLeads((prev) => prev.filter((l) => l.id !== data.id));
      } else if (type === 'CONSULTATION_UPDATE' && data?.id) {
        setConsultations((prev) => prev.map((c) => (c.id === data.id ? { ...c, ...data } : c)));
      } else if (type === 'CONSULTATION_CREATE' && data?.id) {
        setConsultations((prev) => {
          const exists = prev.some((c) => c.id === data.id);
          return exists ? prev.map((c) => (c.id === data.id ? { ...c, ...data } : c)) : [data, ...prev];
        });
      } else if (type === 'CONSULTATION_DELETE' && data?.id) {
        setConsultations((prev) => prev.filter((c) => c.id !== data.id));
      } else if (type === 'SERVICE_REORDER' && Array.isArray(data)) {
        const sorted = sortServicesWithCustomOrder(data);
        setServices(sorted);
        try {
          localStorage.setItem('xn_cached_services', JSON.stringify(sorted));
          const idOrder = sorted.map((s: any, idx: number) => ({ id: s.id, order: idx + 1 }));
          localStorage.setItem('xn_services_order', JSON.stringify(idOrder));
        } catch { }
      } else if (type === 'SERVICE_UPDATE' && data?.id) {
        setServices((prev) => {
          const next = prev.map((s) => (s.id === data.id ? { ...s, ...data } : s));
          return sortServicesWithCustomOrder(next);
        });
      } else if (type === 'SERVICE_CREATE' && data?.id) {
        setServices((prev) => {
          const exists = prev.some((s) => s.id === data.id);
          return exists ? prev.map((s) => (s.id === data.id ? { ...s, ...data } : s)) : [...prev, data];
        });
      } else if (type === 'SERVICE_DELETE' && data?.id) {
        setServices((prev) => prev.filter((s) => s.id !== data.id));
      } else if (type === 'COUPON_UPDATE' && data?.id) {
        setCoupons((prev) => prev.map((c) => (c.id === data.id ? { ...c, ...data } : c)));
      } else if (type === 'COUPON_CREATE' && (data?.id || data?.code)) {
        setCoupons((prev) => {
          const exists = prev.some((c) => c.id === data.id || c.code === data.code);
          return exists ? prev.map((c) => (c.id === data.id || c.code === data.code ? { ...c, ...data } : c)) : [data, ...prev];
        });
      } else if (type === 'COUPON_DELETE' && data?.id) {
        setCoupons((prev) => prev.filter((c) => c.id !== data.id));
      } else if (type === 'APP_USER_UPDATE' && data?.id) {
        setAppUsers((prev) => prev.map((u) => (u.id === data.id ? { ...u, ...data } : u)));
        setAuthUser((prev) => {
          if (prev && (prev.id === data.id || (prev.phone && data.phone && prev.phone.replace(/\D/g, '') === data.phone.replace(/\D/g, '')) || (prev.email && data.email && prev.email.toLowerCase() === data.email.toLowerCase()))) {
            const next = { ...prev, ...data };
            try {
              const roleKey = `xn_auth_user_${next.role}`;
              sessionStorage.setItem('xn_auth_user', JSON.stringify(next));
              sessionStorage.setItem(roleKey, JSON.stringify(next));
              localStorage.setItem(roleKey, JSON.stringify(next));
              localStorage.setItem('xn_auth_user', JSON.stringify(next));
            } catch { }
            return next;
          }
          return prev;
        });
        try {
          const docKey = 'xn_auth_user_doctor';
          const storedDoc = localStorage.getItem(docKey) || sessionStorage.getItem(docKey);
          if (storedDoc) {
            const parsedDoc = JSON.parse(storedDoc);
            if (parsedDoc.id === data.id || (parsedDoc.phone && data.phone && parsedDoc.phone.replace(/\D/g, '') === data.phone.replace(/\D/g, ''))) {
              const updatedDoc = { ...parsedDoc, ...data };
              localStorage.setItem(docKey, JSON.stringify(updatedDoc));
              sessionStorage.setItem(docKey, JSON.stringify(updatedDoc));
            }
          }
        } catch { }
      } else if (type === 'APP_USER_CREATE' && data?.id) {
        setAppUsers((prev) => {
          const exists = prev.some((u) => u.id === data.id);
          return exists ? prev.map((u) => (u.id === data.id ? { ...u, ...data } : u)) : [...prev, data];
        });
      } else if (type === 'APP_USER_DELETE' && data?.id) {
        setAppUsers((prev) => prev.filter((u) => u.id !== data.id));
        setAuthUser((prev) => {
          if (!prev || prev.id !== data.id) return prev;
          try {
            sessionStorage.removeItem('xn_auth_user');
            sessionStorage.removeItem(`xn_auth_user_${prev.role}`);
            localStorage.removeItem('xn_auth_user');
            localStorage.removeItem(`xn_auth_user_${prev.role}`);
          } catch {}
          return null;
        });
      } else if (type === 'RESYNC_ALL') {
        refreshDataRef.current(true);
      }
    };

    // 1. Cross-Tab Broadcast Channel
    let bc: BroadcastChannel | null = null;
    try {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        bc = new BroadcastChannel('xn_live_sync_bus');
        bc.onmessage = (event) => {
          const { type, data } = event.data || {};
          handleSyncEvent(type, data);
        };
      }
    } catch { }

    // 2. Storage event listener (fires across all tabs/windows in the browser)
    const handleStorageEvent = (e: StorageEvent) => {
      if (e.key === 'xn_realtime_sync_event' && e.newValue) {
        try {
          const { type, data } = JSON.parse(e.newValue);
          handleSyncEvent(type, data);
        } catch { }
      }
    };
    window.addEventListener('storage', handleStorageEvent);

    // 3. Tab Focus & Visibility Resync (instantly sync when switching between tabs without reload)
    const handleFocusOrVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        refreshDataRef.current(true);
      }
    };
    window.addEventListener('focus', handleFocusOrVisibility);
    document.addEventListener('visibilitychange', handleFocusOrVisibility);

    // 4. Supabase Realtime WebSocket Subscriptions for all tables
    const channel = supabase
      .channel('realtime-xpressnurse-live-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bookings' },
        async (payload) => {
          if (payload.new && (payload.eventType === 'UPDATE' || payload.eventType === 'INSERT')) {
            const raw: any = payload.new;
            setBookings((prev) => {
              const mapped = mapBookingRow(raw);
              const exists = prev.some((b) => b.id === mapped.id);
              return exists ? prev.map((b) => (b.id === mapped.id ? mapped : b)) : [mapped, ...prev];
            });
          } else if (payload.eventType === 'DELETE') {
            const delId = (payload.old as any)?.id;
            if (delId) {
              setBookings((prev) => prev.filter((b) => b.id !== delId));
            }
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'nurses' },
        async (payload) => {
          console.log('[Realtime DB] Live Nurse update:', payload);
          if (payload.new && (payload.eventType === 'UPDATE' || payload.eventType === 'INSERT')) {
            const raw: any = payload.new;
            const mapped: NurseProfile = {
              id: raw.id,
              name: raw.name || '',
              phone: raw.phone || '',
              email: raw.email || '',
              experienceYears: raw.experience_years !== undefined && raw.experience_years !== null && !isNaN(Number(raw.experience_years)) ? Math.max(0, Number(raw.experience_years)) : 0,
              qualification: raw.qualification || 'B.Sc Nursing',
              serviceArea: raw.service_area || 'Hyderabad',
              status: raw.status || 'Active',
              totalLeads: Number(raw.total_leads) || 0,
              convertedLeads: Number(raw.converted_leads) || 0,
              totalReferrals: Number(raw.total_referrals) || 0,
              pointsEarned: Number(raw.points_earned) || 0,
              referralEarningsRupees: Number(raw.referral_earnings_rupees) || 0,
              totalPayout: Number(raw.total_payout) || (Number(raw.earnings_pending || 0) + Number(raw.referral_earnings_rupees || 0)),
              rating: Number(raw.rating) || 0,
              avatarUrl: raw.avatar_url,
              certificateVerified: Boolean(raw.certificate_verified),
              certificateUrl: raw.certificate_url,
              referredByNurseId: raw.referred_by_nurse_id,
              earningsPaid: Number(raw.earnings_paid) || 0,
              earningsPending: Number(raw.earnings_pending) || 0,
              receivedEarningsOverride: raw.received_earnings_override == null ? null : Number(raw.received_earnings_override),
              pendingEarningsOverride: raw.pending_earnings_override == null ? null : Number(raw.pending_earnings_override),
              city: raw.city ?? undefined,
              district: raw.district ?? undefined,
              mandal: raw.mandal ?? undefined,
              village: raw.village ?? undefined,
              rejectionReason: raw.rejection_reason,
              currentlyWorkingAt: raw.currently_working_at || raw.current_workplace || undefined,
              readyForHomeVisit: raw.ready_for_home_visit !== undefined && raw.ready_for_home_visit !== null ? Boolean(raw.ready_for_home_visit) : true
            };
            setNurses((prev) => {
              const prevNurse = prev.find((n) => n.id === mapped.id);
              const mergedNurse: NurseProfile = {
                ...mapped,
                currentlyWorkingAt: mapped.currentlyWorkingAt || prevNurse?.currentlyWorkingAt || undefined
              };
              const exists = prev.some((n) => n.id === mergedNurse.id);
              return exists ? prev.map((n) => (n.id === mergedNurse.id ? mergedNurse : n)) : [...prev, mergedNurse];
            });
          } else if (payload.eventType === 'DELETE') {
            const delId = (payload.old as any)?.id;
            if (delId) {
              setNurses((prev) => prev.filter((n) => n.id !== delId));
            }
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'leads' },
        async (payload) => {
          if (payload.new && (payload.eventType === 'UPDATE' || payload.eventType === 'INSERT')) {
            const raw: any = payload.new;
            const mapped = mapLeadRow(raw);
            setLeads((prev) => {
              const exists = prev.some((l) => l.id === mapped.id);
              return exists ? prev.map((l) => (l.id === mapped.id ? mapped : l)) : [mapped, ...prev];
            });
          } else if (payload.eventType === 'DELETE') {
            const delId = (payload.old as any)?.id;
            if (delId) {
              setLeads((prev) => prev.filter((l) => l.id !== delId));
            }
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'consultations' },
        async (payload) => {
          if (payload.new && (payload.eventType === 'UPDATE' || payload.eventType === 'INSERT')) {
            const raw: any = payload.new;
            const mapped: DoctorConsultation = {
              id: raw.id,
              patientName: raw.patient_name,
              patientPhone: raw.patient_phone,
              patientAge: raw.patient_age == null ? undefined : Number(raw.patient_age),
              area: raw.area,
              symptoms: raw.symptoms,
              status: raw.status || 'Pending Review',
              requestedAt: raw.requested_at,
              doctorName: raw.doctor_name,
              prescriptionIssued: Boolean(raw.prescription_issued),
              prescriptionText: raw.prescription_text,
              recommendedService: raw.recommended_service
            };
            setConsultations((prev) => {
              const exists = prev.some((c) => c.id === mapped.id);
              return exists ? prev.map((c) => (c.id === mapped.id ? mapped : c)) : [mapped, ...prev];
            });
          } else if (payload.eventType === 'DELETE') {
            const delId = (payload.old as any)?.id;
            if (delId) {
              setConsultations((prev) => prev.filter((c) => c.id !== delId));
            }
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'services' },
        async (payload) => {
          console.log('[Realtime DB] Live Service update:', payload);
          if (payload.eventType === 'DELETE') {
            const delId = (payload.old as any)?.id;
            if (delId) {
              setServices((prev) => prev.filter((s) => s.id !== delId));
            }
          } else if (payload.new && (payload.eventType === 'UPDATE' || payload.eventType === 'INSERT')) {
            const raw: any = payload.new;
            const rawDesc = raw.description || '';
            const match = rawDesc.match(/<!--pricing:([^>]+)-->/);
            const pricingLabel = match ? match[1].trim() : undefined;
            const cleanDesc = rawDesc.replace(/\s*<!--pricing:[^>]+-->/g, '').trim();
            const isZero = Number(raw.single_visit_price) === 0 || Number(raw.price_number) === 0;

            let computedIndicative = raw.indicative_price || `₹${Math.round(raw.single_visit_price ?? raw.price_number ?? 0)}`;
            if (raw.id === 'other') {
              computedIndicative = '';
            } else if (isZero) {
              if (pricingLabel) {
                computedIndicative = pricingLabel.includes('₹') ? pricingLabel : `${pricingLabel} • ₹0`;
              } else {
                computedIndicative = 'Free / Decided at service • ₹0';
              }
            }

            const mapped: ServiceItem = {
              id: raw.id,
              title: raw.title,
              subtitle: raw.subtitle,
              description: cleanDesc,
              singleVisitPrice: raw.single_visit_price ? Number(raw.single_visit_price) : undefined,
              multiVisitPrice: raw.multi_visit_price ? Number(raw.multi_visit_price) : undefined,
              nightSurcharge: raw.night_surcharge ? Number(raw.night_surcharge) : undefined,
              prescriptionRequired: Boolean(raw.prescription_required),
              duration: raw.duration,
              indicativePrice: computedIndicative,
              priceNumber: raw.price_number ? Number(raw.price_number) : (raw.single_visit_price ? Number(raw.single_visit_price) : 0),
              features: raw.features,
              icon: raw.icon,
              badge: raw.badge,
              procedureSteps: raw.procedure_steps,
              equipmentProvided: raw.equipment_provided,
              imageUrl: raw.image_url,
              createdAt: raw.created_at
            };
            setServices((prev) => {
              const exists = prev.some((s) => s.id === mapped.id);
              return exists ? prev.map((s) => (s.id === mapped.id ? mapped : s)) : [...prev, mapped];
            });
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'coupons' },
        async (payload) => {
          console.log('[Realtime DB] Live Coupon update:', payload);
          if (payload.eventType === 'DELETE') {
            const delId = (payload.old as any)?.id;
            if (delId) {
              setCoupons((prev) => prev.filter((c) => c.id !== delId));
            }
          } else if (payload.new && (payload.eventType === 'UPDATE' || payload.eventType === 'INSERT')) {
            const raw: any = payload.new;
            const mapped: Coupon = {
              id: raw.id,
              code: raw.code,
              discountType: raw.discount_type,
              discountValue: Number(raw.discount_value),
              maxDiscount: raw.max_discount ? Number(raw.max_discount) : undefined,
              minOrderAmount: raw.min_order_amount ? Number(raw.min_order_amount) : undefined,
              description: raw.description,
              status: raw.status,
              usageLimit: raw.usage_limit ? Number(raw.usage_limit) : undefined,
              timesUsed: Number(raw.times_used) || 0,
              validUntil: raw.valid_until,
              createdAt: raw.created_at,
              updatedAt: raw.updated_at
            };
            setCoupons((prev) => {
              const exists = prev.some((c) => c.id === mapped.id);
              return exists ? prev.map((c) => (c.id === mapped.id ? mapped : c)) : [...prev, mapped];
            });
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_users' },
        async (payload) => {
          if (payload.new && (payload.eventType === 'UPDATE' || payload.eventType === 'INSERT')) {
            const raw: any = payload.new;
            const mappedUser: AppUser = {
              id: raw.id,
              name: raw.name || '',
              role: raw.role || 'doctor',
              identifier: raw.identifier || raw.email || raw.phone || '',
              pin: raw.pin || '',
              phone: raw.phone || '',
              email: raw.email || '',
              designation: raw.designation || '',
              serviceArea: raw.service_area || 'Hyderabad',
              avatarUrl: raw.avatar_url,
              status: raw.status || 'Active',
              specialization: raw.specialization || undefined,
              certificateUrl: raw.certificate_url || undefined,
              experienceYears: raw.experience_years !== null && !isNaN(Number(raw.experience_years)) ? Number(raw.experience_years) : undefined,
              councilRegistrationNumber: raw.council_registration_number || undefined,
              maritalStatus: raw.marital_status || undefined,
              city: raw.city || 'Hyderabad',
              district: raw.district || undefined,
              mandal: raw.mandal || undefined,
              village: raw.village || undefined,
              skills: Array.isArray(raw.skills) ? raw.skills : [],
              commissionPercent: raw.commission_percent !== undefined && raw.commission_percent !== null && !isNaN(Number(raw.commission_percent)) ? Number(raw.commission_percent) : undefined,
              currentlyWorkingAt: raw.currently_working_at || undefined,
              profession: raw.profession || undefined,
              createdAt: raw.created_at
            };
            setAppUsers((prev) => {
              const exists = prev.some((u) => u.id === mappedUser.id);
              return exists ? prev.map((u) => (u.id === mappedUser.id ? { ...u, ...mappedUser } : u)) : [...prev, mappedUser];
            });
            setAuthUser((prev) => {
              if (prev && (prev.id === mappedUser.id || (prev.phone && mappedUser.phone && prev.phone.replace(/\D/g, '') === mappedUser.phone.replace(/\D/g, '')) || (prev.email && mappedUser.email && prev.email.toLowerCase() === mappedUser.email.toLowerCase()))) {
                const next = { ...prev, ...mappedUser };
                try {
                  const roleKey = `xn_auth_user_${next.role}`;
                  sessionStorage.setItem('xn_auth_user', JSON.stringify(next));
                  sessionStorage.setItem(roleKey, JSON.stringify(next));
                  localStorage.setItem(roleKey, JSON.stringify(next));
                  localStorage.setItem('xn_auth_user', JSON.stringify(next));
                } catch { }
                return next;
              }
              return prev;
            });
            try {
              const docKey = 'xn_auth_user_doctor';
              const storedDoc = localStorage.getItem(docKey) || sessionStorage.getItem(docKey);
              if (storedDoc) {
                const parsedDoc = JSON.parse(storedDoc);
                if (parsedDoc.id === mappedUser.id || (parsedDoc.phone && mappedUser.phone && parsedDoc.phone.replace(/\D/g, '') === mappedUser.phone.replace(/\D/g, ''))) {
                  const updatedDoc = { ...parsedDoc, ...mappedUser };
                  localStorage.setItem(docKey, JSON.stringify(updatedDoc));
                  sessionStorage.setItem(docKey, JSON.stringify(updatedDoc));
                }
              }
            } catch { }
          } else if (payload.eventType === 'DELETE') {
            const delId = (payload.old as any)?.id;
            if (delId) {
              handleSyncEvent('APP_USER_DELETE', { id: delId });
            }
          }
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') refreshDataRef.current(true);
      });

    // Reconcile visible dashboards once a minute if a realtime event was missed.
    // Live updates are already pushed instantaneously via Supabase WebSockets (above) and BroadcastChannel cross-tab.
    const heartbeatTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        refreshDataRef.current(false);
      }
    }, 60000);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(heartbeatTimer);
      window.removeEventListener('storage', handleStorageEvent);
      window.removeEventListener('focus', handleFocusOrVisibility);
      document.removeEventListener('visibilitychange', handleFocusOrVisibility);
      if (bc) bc.close();
    };
  }, []);

  // Handler: When user books a service from public site
  const handleBookingCreated = (newBooking: Booking) => {
    // If booked via direct nurse referral link, auto-lock to referring nurse (Rule 1)
    // If booked via nurse referral or direct booking, keep status as 'Pending' so Admin explicitly approves and dispatches
    const isDirectNurseReferral = !!newBooking.referringNurseId;
    let assignedNurseId: string | undefined = undefined;
    let assignedNurseName: string | undefined = undefined;

    if (isDirectNurseReferral) {
      const referringNurse = nurses.find((n) => n.id === newBooking.referringNurseId);
      if (referringNurse) {
        assignedNurseId = referringNurse.id;
        assignedNurseName = `${referringNurse.name} (Direct Referral - Rule 1)`;
      }
    }

    const bookingFee = Number(newBooking.estimatedFee || newBooking.finalFee || 0);
    const finalizedBooking: Booking = {
      ...newBooking,
      status: 'Pending', // Strictly Pending until Admin reviews, approves, and dispatches
      nursePayoutRupees: newBooking.nursePayoutRupees || Math.round(bookingFee * 0.70), // 70% of booking charge by default
      assignedNurseId,
      assignedNurseName
    };

    setBookings((prev) => [finalizedBooking, ...prev]);
    broadcastRealtimeUpdate('BOOKING_CREATE', finalizedBooking);
    dbSaveBooking(finalizedBooking);

    // If booked via nurse referral link, record as Patient Referral lead in 'Pending Approval' state
    // Patient referral gives 50 points + 10% of service charge if approved by Admin
    if (newBooking.referringNurseId) {
      const refNurse = nurses.find((n) => n.id === newBooking.referringNurseId);
      const commissionRupees = Math.round(bookingFee * 0.10); // 10% of service charge
      const bookingLead: NurseLead = {
        id: `RP-${newBooking.id.replace(/^BK-/, '')}`,
        nurseId: newBooking.referringNurseId,
        nurseName: refNurse?.name || newBooking.referringNurseName,
        patientName: newBooking.patientName,
        patientPhone: newBooking.patientPhone,
        serviceId: newBooking.serviceId,
        area: newBooking.area,
        status: 'Pending Approval',
        leadValueRupees: bookingFee,
        pointsAwarded: 50,
        referralCommissionRupees: commissionRupees,
        referralType: 'patient',
        submittedAt: new Date().toISOString()
      };
      setLeads((prev) => [bookingLead, ...prev]);
      broadcastRealtimeUpdate('LEAD_CREATE', bookingLead);
      dbSaveLead(bookingLead);
    }
  };

  // Handler: Nurse submits a patient referral lead (Direct to Admin - NOT auto-assigned to any nurse)
  const handleAddNewLead = (newLead: NurseLead) => {
    const procedure = services.find((s) => s.id === newLead.serviceId);
    const fee = Number(newLead.leadValueRupees) || (procedure?.priceNumber || 0);
    const commissionRupees = Math.round(fee * 0.10); // 10% of service charge

    // Lead enters "Pending Approval" state directly for Admin review; 50 pts + 10% fee credited ONLY after Admin approval
    const pendingLead: NurseLead = {
      ...newLead,
      id: newLead.id.startsWith('RP-') || newLead.id.startsWith('RN-') ? newLead.id : `RP-${Date.now().toString().slice(-6)}`,
      assignedNurseId: undefined, // Explicitly not assigned to any nurse; Admin will decide
      status: 'Pending Approval',
      pointsAwarded: 50,
      leadValueRupees: fee,
      referralCommissionRupees: commissionRupees, // 10% of service charge
      referralType: newLead.referralType || 'patient'
    };

    setLeads((prev) => {
      const next = deduplicateLeads([pendingLead, ...prev]);
      try { sessionStorage.setItem('xn_session_leads', JSON.stringify(next)); } catch { }
      return next;
    });
    broadcastRealtimeUpdate('LEAD_CREATE', pendingLead);
    dbSaveLead(pendingLead);

    // Directly after refer: DO NOT show in booking or assign nurse.
    // The referral enters "Pending Approval" in Leads for Admin review.
    // ONLY after Admin approves the lead (handleAdminApproveLead), the booking is created and queued in Bookings and Assign Nurse.
    const referringNurse = nurses.find((n) => n.id === newLead.nurseId);

    // Track total submitted referrals counter ONLY. 50 points and 10% commission are strictly credited AFTER Admin approval!
    if (referringNurse) {
      const updatedReferringNurse: NurseProfile = {
        ...referringNurse,
        totalLeads: (referringNurse.totalLeads || 0) + 1,
        totalReferrals: (referringNurse.totalReferrals || 0) + 1
      };
      setNurses((prev) => prev.map((n) => (n.id === updatedReferringNurse.id ? updatedReferringNurse : n)));
      broadcastRealtimeUpdate('NURSE_UPDATE', updatedReferringNurse);
      dbUpdateNurse(updatedReferringNurse);
    }
  };

  // Handler: Admin Approves Lead & awards strictly 50 Reward Points + 10% commission
  const handleAdminApproveLead = async (
    leadId: string,
    pointsAwarded: number = 50,
    referralRupees: number = 0,
    adminNotes?: string,
    assignToNurseId?: string
  ): Promise<string | undefined> => {
    const lead = leads.find((l) => l.id === leadId);
    if (!lead) return undefined;

    const closedBooking = findMatchingBookingForPatientLead(lead, bookings);
    if (closedBooking?.status === 'Completed') {
      const synced = reconcilePatientReferral(lead, [closedBooking], appUsers);
      if (!await dbUpdateLeadById(lead.id, synced)) throw new Error('Could not synchronize the completed referral.');
      setLeads(prev => prev.map(l => l.id === lead.id ? synced : l));
      broadcastRealtimeUpdate('LEAD_UPDATE', synced);
      return closedBooking.id;
    }

    const isAlreadyApproved = lead.status === 'Approved' || lead.status === 'Converted';
    const pointsToCredit = pointsAwarded > 0 ? pointsAwarded : 50;
    const procedure = services.find((s) => s.id === lead.serviceId);
    const fee = Number(lead.billedAmount) || Number(lead.leadValueRupees) || (procedure?.priceNumber || 0);

    const isNurseReferral = lead.referralType === 'nurse' || Boolean(lead.referredNursePhone);
    const partnerIdSet = new Set(appUsers.filter(u => u.role === 'doctor').map(u => u.id));
    const partnerPhoneSet = new Set(appUsers.filter(u => u.role === 'doctor').map(u => (u.phone || '').replace(/\D/g, '')).filter(Boolean));
    const isPartner = Boolean(
      lead.partnerId ||
      (lead.nurseId && partnerIdSet.has(lead.nurseId)) ||
      (lead.nursePhone && partnerPhoneSet.has(lead.nursePhone.replace(/\D/g, '')))
    );
    const partnerUser = isPartner
      ? appUsers.find(u => u.id === lead.partnerId || (lead.nurseId && u.id === lead.nurseId) || (u.phone && lead.nursePhone && u.phone.replace(/\D/g, '') === lead.nursePhone.replace(/\D/g, '')))
      : null;
    const partnerCommPct = (partnerUser && partnerUser.commissionPercent !== undefined)
      ? Number(partnerUser.commissionPercent)
      : 10;

    const commissionRupees: number = referralRupees > 0
      ? referralRupees
      : (lead.referralCommissionRupees && lead.referralCommissionRupees > 0
        ? lead.referralCommissionRupees
        : (isNurseReferral ? 0 : Math.round(fee * (isPartner ? (partnerCommPct / 100) : 0.10))));

    const assignedNurse = assignToNurseId ? nurses.find((n) => n.id === assignToNurseId) : undefined;
    const partnerAreaClean = (lead.area && lead.area !== 'Gachibowli' && lead.area !== 'Hyderabad Central')
      ? lead.area
      : (partnerUser?.serviceArea && partnerUser.serviceArea !== 'Gachibowli' ? partnerUser.serviceArea : 'Hyderabad');

    const approvedLead: NurseLead = {
      ...lead,
      status: 'Approved',
      area: isPartner ? partnerAreaClean : (lead.area || 'Hyderabad Central'),
      nurseName: isPartner ? (partnerUser?.name || lead.nurseName || 'Referral Partner') : lead.nurseName,
      assignedNurseId: assignToNurseId || lead.assignedNurseId,
      pointsAwarded: isPartner ? 0 : pointsToCredit,
      referralCommissionRupees: commissionRupees,
      approvedAt: lead.approvedAt || new Date().toISOString(),
      approvedBy: 'Admin',
      adminNotes: adminNotes || (isNurseReferral
        ? `Referred nurse approved (+${pointsToCredit} points credited)`
        : isPartner
          ? `Patient approved for Partner ${partnerUser?.name || 'Partner'}. ₹${commissionRupees} (${partnerCommPct}%) credited upon visit completion.`
          : assignToNurseId && assignedNurse
            ? `Patient approved & assigned to ${assignedNurse.name}. 50 points + ₹${commissionRupees} (10%) credited upon visit completion.`
            : `Patient approved & booking queued in Assign Nurses. 50 points + 10% commission credited after assigned nurse completes visit.`
      )
    };

    if (!await dbUpdateLeadById(leadId, approvedLead)) throw new Error('Could not approve referral. Please try again.');
    setLeads((prev) => prev.map((l) => (l.id === leadId ? approvedLead : l)));
    broadcastRealtimeUpdate('LEAD_UPDATE', approvedLead);

    // If this lead corresponds to a referred nurse, activate and approve that nurse now!
    const referredNurse = findMatchingNurseForLead(lead, nurses);

    if (referredNurse) {
      const activatedNurse: NurseProfile = {
        ...referredNurse,
        status: 'Active',
        certificateVerified: true,
        referredByNurseId: lead.nurseId || referredNurse.referredByNurseId
      };
      setNurses((prev) => {
        const next = prev.map((n) => (n.id === activatedNurse.id ? activatedNurse : n));
        try { localStorage.setItem('xn_cached_nurses', JSON.stringify(next)); } catch { }
        return next;
      });
      broadcastRealtimeUpdate('NURSE_UPDATE', activatedNurse);
      await dbUpdateNurseById(activatedNurse.id, {
        status: 'Active',
        certificateVerified: true,
        referredByNurseId: lead.nurseId || referredNurse.referredByNurseId
      });
    }

    // For Nurse Referral: credit referring nurse 50 points upon nurse verification (strictly once upon approval).
    const leadNurseId = (lead.nurseId || '').trim();
    const leadCodeHint = leadNurseId.toUpperCase();
    const leadCodeNoPrefix = leadCodeHint.replace(/^XN-?/, '');
    const leadPhoneDigits = leadNurseId.replace(/\D/g, '');
    const leadNurseName = (lead.nurseName || '').toLowerCase().trim();

    const referringNurse = nurses.find((n) => {
      if (leadNurseId && n.id === leadNurseId) return true;
      const nCode = (n.referralCode || '').toUpperCase();
      if (leadCodeHint && (nCode === leadCodeHint || nCode.replace(/^XN-?/, '') === leadCodeNoPrefix)) return true;
      const nPhone = (n.phone || '').replace(/\D/g, '');
      if (leadPhoneDigits && (nPhone === leadPhoneDigits || (leadPhoneDigits.length >= 10 && nPhone.slice(-10) === leadPhoneDigits.slice(-10)))) return true;
      if (leadNurseName && n.name.toLowerCase().trim() === leadNurseName) return true;
      return false;
    });

    const nurseWasAlreadyVerified = Boolean(referredNurse?.certificateVerified && referredNurse?.status === 'Active');
    if (referringNurse && isNurseReferral && !isAlreadyApproved && !nurseWasAlreadyVerified) {
      const updatedNurse: NurseProfile = {
        ...referringNurse,
        pointsEarned: (referringNurse.pointsEarned || 0) + pointsToCredit,
        convertedLeads: (referringNurse.convertedLeads || 0) + 1,
        totalReferrals: Math.max(referringNurse.totalReferrals || 0, (referringNurse.convertedLeads || 0) + 1)
      };
      setNurses((prev) => {
        const next = prev.map((n) => (n.id === updatedNurse.id ? updatedNurse : n));
        try { localStorage.setItem('xn_cached_nurses', JSON.stringify(next)); } catch { }
        return next;
      });
      broadcastRealtimeUpdate('NURSE_UPDATE', updatedNurse);
      await dbUpdateNurse(updatedNurse);
      await dbUpdateNurseById(updatedNurse.id, {
        pointsEarned: updatedNurse.pointsEarned,
        convertedLeads: updatedNurse.convertedLeads,
        totalReferrals: updatedNurse.totalReferrals
      });
    }

    // For patient referrals: Guarantee a fresh booking is queued in "Assign Nurses" (or assigned to chosen nurse)
    let bookingResultId: string | undefined = undefined;
    if (!isNurseReferral && lead.patientName) {
      const cleanLeadPhone10 = normalizePhone10(lead.patientPhone);
      const cleanLeadDigits = lead.id.replace(/\D/g, '') || lead.id.slice(-6);
      const deterministicId = `BK-${cleanLeadDigits.slice(-6)}`;

      const existingBooking = findMatchingBookingForPatientLead(lead, bookings);

      const targetStatus = existingBooking?.status === 'Completed' ? 'Completed' : assignToNurseId ? 'Assigned' : existingBooking?.status || 'Pending';
      const assignedName = assignToNurseId && assignedNurse ? `${assignedNurse.name} (${assignedNurse.serviceArea})` : (existingBooking?.assignedNurseName);

      if (existingBooking) {
        bookingResultId = existingBooking.id;
        const updatedB: Booking = {
          ...existingBooking,
          status: targetStatus,
          assignedNurseId: assignToNurseId || existingBooking.assignedNurseId,
          assignedNurseName: assignedName,
          nurseAcceptanceStatus: assignToNurseId ? 'Pending' : existingBooking.nurseAcceptanceStatus,
          nursePayoutRupees: assignToNurseId ? Math.round(fee * 0.70) : existingBooking.nursePayoutRupees,
          referringNurseId: isPartner ? undefined : lead.nurseId,
          referringNurseName: isPartner ? (partnerUser?.name ? `${partnerUser.name} (Partner)` : 'Referral Partner') : (referringNurse?.name || 'Referred Nurse'),
          referralBonusRupees: commissionRupees,
          area: isPartner ? partnerAreaClean : (existingBooking.area || lead.area || 'Hyderabad Central'),
          serviceId: existingBooking.serviceId || lead.serviceId || 'saline-infusion',
          notes: isPartner
            ? `${existingBooking.notes || ''} [Approved: ₹${commissionRupees} (${partnerCommPct}%) credited upon visit completion]`.trim()
            : `${existingBooking.notes || ''} [Approved: 50 points + ₹${commissionRupees} (10%) credited upon visit completion]`.trim()
        };
        setBookings((prev) => {
          const next = deduplicateBookings(prev.map((b) => (b.id === existingBooking.id ? updatedB : b)));
          try { sessionStorage.setItem('xn_session_bookings', JSON.stringify(next)); } catch { }
          return next;
        });
        broadcastRealtimeUpdate('BOOKING_UPDATE', updatedB);
        await dbSaveBooking(updatedB);
      } else {
        const newBookingId = deterministicId;
        bookingResultId = newBookingId;
        const newBooking: Booking = {
          id: newBookingId,
          patientName: lead.patientName,
          patientPhone: lead.patientPhone || '',
          area: isPartner ? partnerAreaClean : (lead.area || 'Hyderabad Central'),
          fullAddress: lead.fullAddress || '',
          serviceId: lead.serviceId || 'saline-infusion',
          serviceTitle: services.find((s) => s.id === lead.serviceId)?.title || lead.serviceId || 'Clinical Service',
          estimatedFee: fee,
          status: targetStatus,
          assignedNurseId: assignToNurseId || undefined,
          assignedNurseName: assignedName,
          nurseAcceptanceStatus: assignToNurseId ? 'Pending' : undefined,
          nursePayoutRupees: assignToNurseId ? Math.round(fee * 0.70) : undefined,
          createdAt: new Date().toISOString(),
          hasPrescription: false,
          referringNurseId: isPartner ? undefined : lead.nurseId,
          referringNurseName: isPartner ? (partnerUser?.name ? `${partnerUser.name} (Partner)` : 'Referral Partner') : (referringNurse?.name || 'Referred Nurse'),
          referralBonusRupees: commissionRupees,
          notes: isPartner
            ? `${lead.notes ? 'Description: ' + lead.notes + ' | ' : ''}Patient Referral by Partner ${partnerUser?.name || 'Partner'}. [₹${commissionRupees} (${partnerCommPct}%) credited upon visit completion]`
            : `${lead.notes ? 'Description: ' + lead.notes + ' | ' : ''}Patient Referral by ${referringNurse?.name || 'Nurse'}. [50 points + ₹${commissionRupees} (10%) credited upon visit completion]`
        };
        setBookings((prev) => {
          const next = deduplicateBookings([newBooking, ...prev]);
          try { sessionStorage.setItem('xn_session_bookings', JSON.stringify(next)); } catch { }
          return next;
        });
        broadcastRealtimeUpdate('BOOKING_UPDATE', newBooking);
        await dbSaveBooking(newBooking);
      }
    }

    return bookingResultId;
  };

  // Handler: Admin Rejects Lead — strictly removes points and commission if previously approved
  const handleAdminRejectLead = async (leadId: string, adminNotes?: string) => {
    const lead = leads.find((l) => l.id === leadId);
    if (!lead) return;

    const wasApproved = lead.status === 'Approved' || lead.status === 'Converted';
    const pointsToDeduct = lead.pointsAwarded || 50;
    const rupeesToDeduct = lead.referralCommissionRupees || 0;

    const rejectedLead: NurseLead = {
      ...lead,
      status: 'Rejected',
      pointsAwarded: 0,
      referralCommissionRupees: 0,
      approvedAt: undefined,
      rejectedBy: 'Admin',
      rejectionReason: adminNotes || 'Rejected by Admin review',
      adminNotes: adminNotes || 'Rejected by Admin review'
    };

    setLeads((prev) => prev.map((l) => (l.id === leadId ? rejectedLead : l)));
    broadcastRealtimeUpdate('LEAD_UPDATE', rejectedLead);
    await dbUpdateLeadById(leadId, rejectedLead);

    // If this lead was for a referred nurse, mark that nurse as unapproved / pending verification
    const leadNursePhone = (lead.referredNursePhone || lead.patientPhone || '').replace(/\D/g, '');
    const referredNurse = nurses.find((n) =>
      (leadNursePhone && n.phone && n.phone.replace(/\D/g, '') === leadNursePhone) ||
      (lead.referredNurseName && n.name.toLowerCase() === lead.referredNurseName.toLowerCase())
    );
    if (referredNurse && (referredNurse.certificateVerified || referredNurse.status === 'Active')) {
      const unverifiedNurse: NurseProfile = {
        ...referredNurse,
        status: 'Pending Verification',
        certificateVerified: false
      };
      setNurses((prev) => prev.map((n) => (n.id === unverifiedNurse.id ? unverifiedNurse : n)));
      broadcastRealtimeUpdate('NURSE_UPDATE', unverifiedNurse);
      await dbUpdateNurse(unverifiedNurse);
    }

    // If this lead was for a booking, clear referral bonus on that booking
    setBookings((prev) =>
      prev.map((b) => {
        if (b.patientPhone === lead.patientPhone || (b.referringNurseId === lead.nurseId && b.patientName === lead.patientName)) {
          const updatedB = {
            ...b,
            referralBonusRupees: 0,
            notes: `${b.notes ? b.notes + ' • ' : ''}[Referral rejected by Admin]`.trim()
          };
          broadcastRealtimeUpdate('BOOKING_UPDATE', updatedB);
          return updatedB;
        }
        return b;
      })
    );

    // If previously approved, reverse points & referral commission from the referring nurse
    if (wasApproved) {
      const referringNurse = nurses.find((n) => n.id === lead.nurseId);
      if (referringNurse) {
        const updatedNurse: NurseProfile = {
          ...referringNurse,
          pointsEarned: Math.max(0, (referringNurse.pointsEarned || 0) - pointsToDeduct),
          referralEarningsRupees: Math.max(0, (referringNurse.referralEarningsRupees || 0) - rupeesToDeduct),
          convertedLeads: Math.max(0, (referringNurse.convertedLeads || 0) - 1),
          totalReferrals: Math.max(0, (referringNurse.totalReferrals || 0) - 1)
        };
        setNurses((prev) => {
          const next = prev.map((n) => (n.id === updatedNurse.id ? updatedNurse : n));
          try { localStorage.setItem('xn_cached_nurses', JSON.stringify(next)); } catch { }
          return next;
        });
        broadcastRealtimeUpdate('NURSE_UPDATE', updatedNurse);
        await dbUpdateNurse(updatedNurse);
      }
    }
  };

  // Handler: Reassign / Transfer Booking between Nurses
  const handleReassignBooking = (bookingId: string, targetNurseId: string) => {
    const targetNurse = nurses.find((n) => n.id === targetNurseId);
    if (!targetNurse) return;

    setBookings((prev) =>
      prev.map((b) => {
        if (b.id === bookingId) {
          const updated: Booking = {
            ...b,
            assignedNurseId: targetNurse.id,
            assignedNurseName: `${targetNurse.name} (${targetNurse.serviceArea})`,
            notes: (b.notes ? b.notes + ' • ' : '') + `Transferred to ${targetNurse.name} (${targetNurse.serviceArea})`
          };
          broadcastRealtimeUpdate('BOOKING_UPDATE', updated);
          dbSaveBooking(updated);
          return updated;
        }
        return b;
      })
    );
  };

  // Handler: Update Nurse Profile
  const handleUpdateNurseLocation = async (serviceArea: string) => {
    if (authUser?.role !== 'nurse' || !activeNurse.id) {
      throw new Error('Sign in to update your service location.');
    }
    const id = activeNurse.id;
    if (!await dbUpdateNurseById(id, { serviceArea }, activeNurse)) {
      throw new Error('Could not save your service location. Please try again.');
    }
    setNurses((prev) => {
      const next = prev.some((n) => n.id === id)
        ? prev.map((n) => n.id === id ? { ...n, serviceArea } : n)
        : [...prev, { ...activeNurse, serviceArea }];
      try { localStorage.setItem('xn_cached_nurses', JSON.stringify(next)); } catch { }
      return next;
    });
    broadcastRealtimeUpdate('NURSE_UPDATE', { id, serviceArea });
  };

  const handleUpdateNurse = (updated: NurseProfile) => {
    setNurses((prev) => {
      const next = prev.map((n) => (n.id === updated.id ? updated : n));
      try { localStorage.setItem('xn_cached_nurses', JSON.stringify(next)); } catch { }
      return next;
    });
    setAppUsers((prev) => {
      const next = prev.map((u) => {
        if (u.id === updated.id) {
          return {
            ...u,
            name: updated.name,
            phone: updated.phone,
            email: updated.email,
            designation: updated.qualification,
            serviceArea: updated.serviceArea,
            status: updated.status ?? u.status,
            experienceYears: updated.experienceYears ?? u.experienceYears,
            certificateUrl: updated.certificateUrl ?? u.certificateUrl,
            maritalStatus: updated.maritalStatus ?? u.maritalStatus,
            city: updated.city ?? u.city,
            district: updated.district ?? u.district,
            mandal: updated.mandal ?? u.mandal,
            village: updated.village ?? u.village,
            skills: updated.skills ?? u.skills
          };
        }
        return u;
      });
      try { sessionStorage.setItem('xn_session_app_users', JSON.stringify(next)); } catch { }
      return next;
    });
    setAuthUser((prev) => {
      if (prev && prev.id === updated.id) {
        const next = {
          ...prev,
          name: updated.name,
          phone: updated.phone,
          email: updated.email,
          designation: updated.qualification,
          serviceArea: updated.serviceArea,
        };
        try {
          const roleKey = `xn_auth_user_${next.role}`;
          sessionStorage.setItem('xn_auth_user', JSON.stringify(next));
          sessionStorage.setItem(roleKey, JSON.stringify(next));
          localStorage.setItem(roleKey, JSON.stringify(next));
          localStorage.setItem('xn_auth_user', JSON.stringify(next));
        } catch { }
        return next;
      }
      return prev;
    });
    broadcastRealtimeUpdate('NURSE_UPDATE', updated);
    dbUpdateNurse(updated);
  };

  // Handler: Admin assigns or reassigns order
  const handleAdminAssignOrder = async (bookingId: string, nurseId: string, ruleExplanation: string, customPayout?: number) => {
    const booking = bookings.find(b => b.id === bookingId);
    const nurse = nurses.find(n => n.id === nurseId);
    if (!booking || !nurse?.certificateVerified) throw new Error('Choose a verified nurse for this booking.');
    if (booking.status === 'Completed' || booking.status === 'Cancelled') throw new Error('Closed visits cannot be assigned again.');
    const fee = Number(booking.finalFee ?? booking.estimatedFee) || 0;
    await handleUpdateBooking(bookingId, {
      status: 'Assigned', nurseAcceptanceStatus: 'Pending', assignedNurseId: nurseId,
      assignedNurseName: nurse.name,
      nursePayoutRupees: customPayout ?? booking.nursePayoutRupees ?? Math.round(fee * 0.70),
      notes: `${booking.notes || ''} [Assigned by Admin: ${ruleExplanation}]`.trim(),
      rejectionReason: '', rejectedBy: '', rejectedNurseId: '', rejectedNurseName: ''
    });
    const lead = findMatchingLeadForPatientBooking(booking, leads);
    if (lead && !lead.partnerId) {
      const assigned = { ...lead, assignedNurseId: nurseId, status: 'Approved' as const };
      if (!await dbUpdateLeadById(lead.id, assigned)) throw new Error('Booking assigned, but referral update failed. Refresh and retry.');
      setLeads(prev => prev.map(l => l.id === lead.id ? assigned : l));
      broadcastRealtimeUpdate('LEAD_UPDATE', assigned);
    }
  };

  const handleAutoRouteAll = async () => {
    try {
      for (const booking of bookings.filter(b => b.status === 'Pending' && !b.assignedNurseId)) {
        const nurse = nurses.find(n => n.serviceArea === booking.area && n.certificateVerified) || nurses.find(n => n.certificateVerified);
        if (nurse) await handleAdminAssignOrder(booking.id, nurse.id, 'Automatic area assignment');
      }
    } catch (error) { alert(error instanceof Error ? error.message : 'Could not finish automatic assignment.'); }
  };

  // Handler: Doctor issues prescription — persist to Supabase & Cloudflare R2
  const handleDoctorIssueRx = async (consultId: string, rxText: string, recommendedService: ServiceId, issuingDoctorName?: string) => {
    const targetConsult = consultations.find((c) => c.id === consultId);
    const patName = targetConsult?.patientName || 'Patient';
    const fallbackDoc = targetConsult?.doctorName || 'Authorized Physician';
    const rawDocName = issuingDoctorName || authUser?.name || fallbackDoc;
    const activeDocName = rawDocName.startsWith('Dr.') ? rawDocName : `Dr. ${rawDocName}`;
    const rxFileName = `Doctor_Rx_${consultId}_${patName.replace(/[^a-zA-Z0-9]/g, '_')}.pdf`;

    // 1. Update React state for consultations
    const updatedConsultationRecord = {
      id: consultId,
      status: 'Prescription Issued' as const,
      prescriptionIssued: true,
      prescriptionText: rxText,
      recommendedService,
      doctorName: activeDocName
    };
    setConsultations((prev) =>
      prev.map((c) => {
        if (c.id === consultId) {
          return {
            ...c,
            ...updatedConsultationRecord
          };
        }
        return c;
      })
    );
    broadcastRealtimeUpdate('CONSULTATION_UPDATE', updatedConsultationRecord);

    // 2. Persist to Supabase DB consultations table
    try {
      await dbUpdateConsultationById(consultId, {
        status: 'Prescription Issued',
        prescriptionIssued: true,
        prescriptionText: rxText,
        recommendedService,
        doctorName: activeDocName
      });
      console.log(`[Supabase] Consultation ${consultId} prescription saved.`);
    } catch (err) {
      console.error('[Supabase] Failed to update consult prescription:', err);
    }

    // 3. Register prescription in Cloudflare R2 storage under prescriptions category for instant in-app viewing
    try {
      await uploadToCloudflareStorage({
        fileName: rxFileName,
        category: 'prescriptions',
        contentType: 'application/pdf',
        sizeBytes: 128400,
        metadata: {
          consultationId: consultId,
          patientName: patName,
          patientPhone: targetConsult?.patientPhone,
          recommendedService,
          prescriptionText: rxText,
          doctorName: activeDocName,
          issuedAt: new Date().toISOString()
        }
      });
      console.log(`[Cloudflare R2] Prescription record created for ${patName}.`);
    } catch (err) {
      console.warn('[Cloudflare R2] Rx record error:', err);
    }

    // 4. Synchronize or create patient booking so Admin and Nurse dashboards immediately receive the authorized visit
    const matchedService = services.find((s) => s.id === recommendedService);
    const serviceTitle = matchedService?.title || 'Saline Infusion Therapy';
    const fee = matchedService?.priceNumber || 629;

    let hasMatchedBooking = false;
    setBookings((prev) =>
      prev.map((b) => {
        const phoneMatch = targetConsult?.patientPhone && b.patientPhone.replace(/\D/g, '').endsWith(targetConsult.patientPhone.replace(/\D/g, '').slice(-10));
        const nameMatch = b.patientName.toLowerCase().trim() === patName.toLowerCase().trim();
        if (phoneMatch || nameMatch) {
          hasMatchedBooking = true;
          const updated: Booking = {
            ...b,
            hasPrescription: true,
            prescriptionIssued: true,
            prescriptionFileName: rxFileName,
            serviceId: recommendedService,
            serviceTitle,
            notes: `${b.notes ? b.notes + ' • ' : ''}Authorized by ${activeDocName}: "${rxText.slice(0, 70)}..."`,
            referredByDoctorName: activeDocName
          };
          broadcastRealtimeUpdate('BOOKING_UPDATE', updated);
          dbSaveBooking(updated);
          return updated;
        }
        return b;
      })
    );

    if (!hasMatchedBooking && targetConsult) {
      const newBooking: Booking = {
        id: `BK-DOC-${Date.now().toString().slice(-4)}`,
        serviceId: recommendedService,
        serviceTitle,
        patientName: patName,
        patientPhone: targetConsult.patientPhone,
        patientAge: targetConsult.patientAge,
        patientGender: undefined,
        area: targetConsult.area,
        fullAddress: `${targetConsult.area}, Hyderabad (Doctor Tele-Consult Order)`,
        preferredDate: formatDateDDMMYY(new Date()),
        preferredTime: 'Immediate (Doctor Prescribed)',
        bookingType: 'Instant',
        status: 'Pending',
        hasPrescription: true,
        prescriptionFileName: rxFileName,
        estimatedFee: fee,
        finalFee: fee,
        createdAt: new Date().toISOString(),
        notes: `Doctor Authorized Rx by ${activeDocName}: "${rxText.slice(0, 80)}"`,
        referredByDoctorName: activeDocName
      };
      await handleCreateBooking(newBooking);
    }
  };

  // Coupon CRUD Handlers for Admin Operations
  const handleCreateCoupon = async (newCouponData: Omit<Coupon, 'id' | 'createdAt' | 'timesUsed'>) => {
    let created = await dbInsertCoupon(newCouponData);
    if (!created) {
      created = {
        id: `cpn-${newCouponData.code.toLowerCase()}-${Date.now().toString().slice(-4)}`,
        ...newCouponData,
        createdAt: new Date().toISOString(),
        timesUsed: 0
      };
    }
    setCoupons((prev) => {
      const next = [created!, ...prev.filter((c) => c.code !== created!.code)];
      try { localStorage.setItem('xn_cached_coupons', JSON.stringify(next)); } catch { }
      return next;
    });
    broadcastRealtimeUpdate('COUPON_CREATE', created);
  };

  const handleUpdateCoupon = async (id: string, updates: Partial<Coupon>) => {
    setCoupons((prev) => {
      const next = prev.map((c) => (c.id === id ? { ...c, ...updates } : c));
      try { localStorage.setItem('xn_cached_coupons', JSON.stringify(next)); } catch { }
      return next;
    });
    broadcastRealtimeUpdate('COUPON_UPDATE', { id, ...updates });
    await dbUpdateCoupon(id, updates);
  };

  const handleDeleteCoupon = async (id: string) => {
    setCoupons((prev) => {
      const next = prev.filter((c) => c.id !== id);
      try { localStorage.setItem('xn_cached_coupons', JSON.stringify(next)); } catch { }
      return next;
    });
    broadcastRealtimeUpdate('COUPON_DELETE', { id });
    await dbDeleteCoupon(id);
  };

  // 1. Bookings CRUD Handlers
  const handleCreateBooking = async (b: Booking) => {
    setBookings((prev) => [b, ...prev]);
    broadcastRealtimeUpdate('BOOKING_CREATE', b);
    await dbInsertBooking(b);
  };
  const bookingMutationIdsRef = useRef(new Set<string>());
  const handleUpdateBooking = async (id: string, updates: Partial<Booking>) => {
    if (bookingMutationIdsRef.current.has(id)) throw new Error('This visit is already being updated. Please wait.');
    bookingMutationIdsRef.current.add(id);
    try {
    // If booking is rejected or cancelled, reverse any awarded referral rewards and reject matching lead
    if (updates.status === 'Cancelled' || updates.status === 'Rejected') {
      const targetBooking = bookings.find((b) => b.id === id);
      if (targetBooking) {
        const matchLead = leads.find((l) =>
          l.id === `LEAD-BK-${id}` ||
          (targetBooking.referringNurseId && l.nurseId === targetBooking.referringNurseId &&
            (l.patientPhone === targetBooking.patientPhone || l.patientName === targetBooking.patientName))
        );
        const referringNurseId = targetBooking.referringNurseId || matchLead?.nurseId;
        if (referringNurseId) {
          const wasApproved = matchLead ? (matchLead.status === 'Approved' || matchLead.status === 'Converted') : false;
          const pointsToDeduct = (matchLead && matchLead.pointsAwarded) ? matchLead.pointsAwarded : (wasApproved ? 50 : 0);
          const rupeesToDeduct = (matchLead && matchLead.referralCommissionRupees) ? matchLead.referralCommissionRupees : (wasApproved ? (targetBooking.referralBonusRupees || 0) : 0);

          const reason = updates.rejectionReason || targetBooking.rejectionReason || `Patient booking was ${updates.status.toLowerCase()}`;
          if (matchLead) {
            const rejectedLead: NurseLead = {
              ...matchLead,
              status: 'Rejected',
              pointsAwarded: 0,
              referralCommissionRupees: 0,
              rejectionReason: reason,
              adminNotes: reason
            };
            setLeads((prev) => prev.map((l) => (l.id === matchLead.id ? rejectedLead : l)));
            broadcastRealtimeUpdate('LEAD_UPDATE', rejectedLead);
            await dbUpdateLeadById(matchLead.id, rejectedLead);
          } else {
            const rejectedLead: NurseLead = {
              id: `LEAD-BK-${id}`,
              nurseId: referringNurseId,
              patientName: targetBooking.patientName,
              patientPhone: targetBooking.patientPhone,
              serviceId: targetBooking.serviceId,
              area: targetBooking.area,
              submittedAt: targetBooking.createdAt || new Date().toISOString(),
              status: 'Rejected',
              pointsAwarded: 0,
              referralCommissionRupees: 0,
              rejectionReason: reason,
              adminNotes: reason
            };
            setLeads((prev) => [rejectedLead, ...prev]);
            broadcastRealtimeUpdate('LEAD_UPDATE', rejectedLead);
            await dbSaveLead(rejectedLead);
          }

          if (wasApproved || pointsToDeduct > 0 || rupeesToDeduct > 0) {
            const referringNurse = nurses.find((n) => n.id === referringNurseId);
            if (referringNurse) {
              const updatedNurse: NurseProfile = {
                ...referringNurse,
                pointsEarned: Math.max(0, (referringNurse.pointsEarned || 0) - pointsToDeduct),
                referralEarningsRupees: Math.max(0, (referringNurse.referralEarningsRupees || 0) - rupeesToDeduct),
                convertedLeads: Math.max(0, (referringNurse.convertedLeads || 0) - 1),
                totalReferrals: Math.max(0, (referringNurse.totalReferrals || 0) - 1)
              };
              setNurses((prev) => prev.map((n) => (n.id === updatedNurse.id ? updatedNurse : n)));
              broadcastRealtimeUpdate('NURSE_UPDATE', updatedNurse);
              await dbUpdateNurse(updatedNurse);
            }
          }
        }
      }
    }

    const targetBooking = bookings.find((b) => b.id === id);
    if (!targetBooking) return;
    if (targetBooking.status === 'Completed' && updates.status === 'Assigned') throw new Error('Completed visits cannot be assigned again.');

    const updatedBooking = { ...targetBooking, ...updates };
    if (!await dbUpdateBooking(id, updates)) throw new Error('Could not save booking changes. Please try again.');
    setBookings((prev) => {
      const next = prev.map((b) => (b.id === id ? { ...b, ...updates } : b));
      try { sessionStorage.setItem('xn_session_bookings', JSON.stringify(next)); } catch { }
      return next;
    });
    broadcastRealtimeUpdate('BOOKING_UPDATE', { id, ...updates });


    if (updates.status === 'Completed' && targetBooking.status !== 'Completed') {
      const assignedNurseId = updatedBooking.assignedNurseId;
      const procedure = services.find((s) => s.id === targetBooking.serviceId);
      const fee = Number(updatedBooking.finalFee ?? updatedBooking.estimatedFee ?? procedure?.priceNumber ?? 0);

      // 1. Credit 70% service charge to the assigned nurse who performed and completed the visit
      if (assignedNurseId) {
        const assignedNurse = nurses.find((n) => n.id === assignedNurseId);
        const earningsToAdd = Math.round(fee * 0.70);
        if (assignedNurse) {
          const updatedNurse: NurseProfile = {
            ...assignedNurse,
            earningsPending: (assignedNurse.earningsPending || 0) + earningsToAdd,
            totalEarningsRupees: ((assignedNurse.earningsPaid || 0) + (assignedNurse.earningsPending || 0) + earningsToAdd),
            completedVisits: (assignedNurse.completedVisits || 0) + 1
          };
          setNurses((prev) => {
            const next = prev.map((n) => (n.id === updatedNurse.id ? updatedNurse : n));
            try { localStorage.setItem('xn_cached_nurses', JSON.stringify(next)); } catch { }
            return next;
          });
          broadcastRealtimeUpdate('NURSE_UPDATE', updatedNurse);
          await dbUpdateNurse(updatedNurse);
        }
      }

      // 2. Credit 50 points + 10% service commission to the Referring Nurse who referred this patient lead!
      const matchLead = findMatchingLeadForPatientBooking(targetBooking, leads);
      const refNurseId = targetBooking.referringNurseId || matchLead?.nurseId;

      if (refNurseId && (!matchLead || matchLead.referralType !== 'nurse')) {
        const referringNurse = nurses.find((n) => n.id === refNurseId);
        if (referringNurse) {
          const refCommission = Math.round(fee * 0.10);
          const refPoints = 50;

          // Prevent double awarding if booking was already completed
          if (!matchLead || matchLead.status !== 'Converted') {
            const updatedRefNurse: NurseProfile = {
              ...referringNurse,
              pointsEarned: (referringNurse.pointsEarned || 0) + refPoints,
              referralEarningsRupees: (referringNurse.referralEarningsRupees || 0) + refCommission,
              totalEarningsRupees: ((referringNurse.earningsPaid || 0) + (referringNurse.earningsPending || 0) + refCommission),
              convertedLeads: (referringNurse.convertedLeads || 0) + 1
            };

            setNurses((prev) => {
              const next = prev.map((n) => (n.id === updatedRefNurse.id ? updatedRefNurse : n));
              try { localStorage.setItem('xn_cached_nurses', JSON.stringify(next)); } catch { }
              return next;
            });
            broadcastRealtimeUpdate('NURSE_UPDATE', updatedRefNurse);
            await dbUpdateNurse(updatedRefNurse);

            if (matchLead) {
              const convertedLead: NurseLead = {
                ...matchLead,
                status: 'Converted',
                pointsAwarded: refPoints,
                referralCommissionRupees: refCommission,
                adminNotes: `Patient visit completed by assigned nurse. +${refPoints} points and ₹${refCommission} (10% fee) credited to referring nurse ${referringNurse.name}.`
              };
              setLeads((prev) => prev.map((l) => (l.id === matchLead.id ? convertedLead : l)));
              broadcastRealtimeUpdate('LEAD_UPDATE', convertedLead);
              await dbUpdateLeadById(matchLead.id, convertedLead);
            }
          }
        }
      }
    }

    const linkedReferral = findMatchingLeadForPatientBooking(updatedBooking, leads);
    if (linkedReferral) {
      const partner = appUsers.find(u => u.id === linkedReferral.partnerId || u.id === linkedReferral.nurseId);
      if (linkedReferral.partnerId || partner?.role === 'doctor') {
        const synced = reconcilePatientReferral(linkedReferral, [updatedBooking], appUsers);
        if (!await dbUpdateLeadById(synced.id, {
          status: synced.status, assignedNurseId: synced.assignedNurseId || '',
          billedAmount: synced.billedAmount, pointsAwarded: 0,
          referralCommissionRupees: synced.referralCommissionRupees,
          rejectionReason: synced.rejectionReason || ''
        })) throw new Error('Booking saved, but referral synchronization failed. Refresh and retry the referral update.');
        setLeads(prev => prev.map(l => l.id === synced.id ? synced : l));
        broadcastRealtimeUpdate('LEAD_UPDATE', synced);
      }
    }

    } finally { bookingMutationIdsRef.current.delete(id); }
  };
  const handleDeleteBooking = async (id: string) => {
    const bookingToDelete = bookings.find((b) => b.id === id);
    const twinBookings = bookingToDelete
      ? bookings.filter((b) => b.id !== id && areBookingsDuplicate(b, bookingToDelete))
      : [];

    const idsToDelete = new Set<string>([id, ...twinBookings.map((b) => b.id)]);

    if (bookingToDelete) {
      const bPhone10 = normalizePhone10(bookingToDelete.patientPhone);
      const bName = (bookingToDelete.patientName || '').toLowerCase().trim();

      const matchLead = leads.find((l) =>
        l.id === `LEAD-BK-${id}` ||
        idsToDelete.has(`BK-${(l.id.replace(/\D/g, '') || l.id).slice(-6)}`) ||
        idsToDelete.has(`BK-${(l.id.replace(/\D/g, '') || l.id).slice(-4)}`) ||
        (bPhone10 && normalizePhone10(l.patientPhone) === bPhone10) ||
        (bookingToDelete.referringNurseId && l.nurseId === bookingToDelete.referringNurseId &&
          bName && l.patientName && l.patientName.toLowerCase().trim() === bName)
      );
      const referringNurseId = bookingToDelete.referringNurseId || matchLead?.nurseId;
      if (referringNurseId) {
        const referringNurse = nurses.find((n) => n.id === referringNurseId);
        const wasApproved = matchLead ? (matchLead.status === 'Approved' || matchLead.status === 'Converted') : false;
        const pointsToDeduct = (matchLead && matchLead.pointsAwarded) ? matchLead.pointsAwarded : (wasApproved ? 50 : 0);
        const rupeesToDeduct = (matchLead && matchLead.referralCommissionRupees) ? matchLead.referralCommissionRupees : (wasApproved ? (bookingToDelete.referralBonusRupees || 0) : 0);

        if (referringNurse && (pointsToDeduct > 0 || rupeesToDeduct > 0 || wasApproved)) {
          const updatedNurse: NurseProfile = {
            ...referringNurse,
            pointsEarned: Math.max(0, (referringNurse.pointsEarned || 0) - pointsToDeduct),
            referralEarningsRupees: Math.max(0, (referringNurse.referralEarningsRupees || 0) - rupeesToDeduct),
            convertedLeads: Math.max(0, (referringNurse.convertedLeads || 0) - 1),
            totalReferrals: Math.max(0, (referringNurse.totalReferrals || 0) - 1)
          };
          setNurses((prev) => {
            const next = prev.map((n) => (n.id === updatedNurse.id ? updatedNurse : n));
            try { localStorage.setItem('xn_cached_nurses', JSON.stringify(next)); } catch { }
            return next;
          });
          broadcastRealtimeUpdate('NURSE_UPDATE', updatedNurse);
          await dbUpdateNurse(updatedNurse);
        }

        if (matchLead) {
          setLeads((prev) => prev.filter((l) => l.id !== matchLead.id));
          broadcastRealtimeUpdate('LEAD_DELETE', { id: matchLead.id });
          await dbDeleteLead(matchLead.id);
        }
      }
    }

    setBookings((prev) => {
      const next = prev.filter((b) => !idsToDelete.has(b.id));
      try { sessionStorage.setItem('xn_session_bookings', JSON.stringify(next)); } catch { }
      return next;
    });

    for (const bId of idsToDelete) {
      broadcastRealtimeUpdate('BOOKING_DELETE', { id: bId });
      await dbDeleteBooking(bId);
    }
  };

  // 2. Nurses CRUD Handlers
  const handleCreateNurse = async (n: NurseProfile) => {
    if (!await dbInsertNurse(n)) throw new Error('Could not register the nurse. Please try again.');
    setNurses((prev) => [n, ...prev.filter((item) => item.id !== n.id)]);
    broadcastRealtimeUpdate('NURSE_CREATE', n);
  };
  const handleSaveNurseEarnings = async (id: string, change: NurseEarningsChange) => {
    await dbRecordNurseEarningsChange(id, change);
    const updates = { receivedEarningsOverride: change.received, pendingEarningsOverride: change.pending };
    setNurses((prev) => prev.map((nurse) => nurse.id === id ? { ...nurse, ...updates } : nurse));
    broadcastRealtimeUpdate('NURSE_UPDATE', { id, ...updates });
  };
  const handleUpdateNurseRecord = async (id: string, updates: Partial<NurseProfile>) => {
    const targetNurse = nurses.find((n) => n.id === id);
    const mergedNurse = targetNurse ? { ...targetNurse, ...updates } : (updates as NurseProfile);
    const approved = isNurseApproved(mergedNurse.status, mergedNurse.certificateVerified);
    if (!await dbUpdateNurseById(id, updates, targetNurse)) {
      throw new Error('Could not save the nurse record. Please try again.');
    }

    // If nurse is being verified/approved, sync matching colleague nurse referral lead and credit points once
    if (approved && (updates.certificateVerified === true || updates.status === 'Active')) {
      const matchLead = findMatchingLeadForNurse(mergedNurse as NurseProfile, leads);
      const referrerId = updates.referredByNurseId || targetNurse?.referredByNurseId || matchLead?.nurseId;

      if (matchLead && matchLead.status !== 'Approved' && matchLead.status !== 'Converted') {
        const approvedLead: NurseLead = {
          ...matchLead,
          status: 'Approved',
          pointsAwarded: 50,
          approvedAt: matchLead.approvedAt || new Date().toISOString(),
          approvedBy: 'Admin',
          adminNotes: `Referred nurse ${mergedNurse.name || 'Nurse'} approved & verified by Admin`
        };
        setLeads((prev) => prev.map((l) => (l.id === matchLead.id ? approvedLead : l)));
        broadcastRealtimeUpdate('LEAD_UPDATE', approvedLead);
        await dbUpdateLeadById(matchLead.id, approvedLead);
      }

      // Strictly credit 50 points to referrer ONCE upon verification
      const refNameHint = updates.referredByNurseName || targetNurse?.referredByNurseName || matchLead?.nurseName;
      const refCodeHint = referrerId ? referrerId.toUpperCase() : '';
      const refCodeNoPrefix = refCodeHint.replace(/^XN-?/, '');
      const refPhoneDigits = referrerId ? referrerId.replace(/\D/g, '') : '';

      if (matchLead && !matchLead.approvedAt && matchLead.status !== 'Approved' && matchLead.status !== 'Converted' && (referrerId || refNameHint)) {
        const referrer = nurses.find((rn) => {
          if (referrerId && rn.id === referrerId) return true;
          const rnCode = (rn.referralCode || '').toUpperCase();
          if (refCodeHint && (rnCode === refCodeHint || rnCode.replace(/^XN-?/, '') === refCodeNoPrefix)) return true;
          const rnPhone = (rn.phone || '').replace(/\D/g, '');
          if (refPhoneDigits && (rnPhone === refPhoneDigits || (refPhoneDigits.length >= 10 && rnPhone.slice(-10) === refPhoneDigits.slice(-10)))) return true;
          if (refNameHint && rn.name.toLowerCase().trim() === refNameHint.toLowerCase().trim()) return true;
          return false;
        });

        if (referrer) {
          const updatedReferrer: NurseProfile = {
            ...referrer,
            pointsEarned: (referrer.pointsEarned || 0) + 50,
            convertedLeads: (referrer.convertedLeads || 0) + 1,
            totalReferrals: Math.max(referrer.totalReferrals || 0, (referrer.convertedLeads || 0) + 1)
          };
          setNurses((prev) => {
            const next = prev.map((n) => (n.id === updatedReferrer.id ? updatedReferrer : n));
            try { localStorage.setItem('xn_cached_nurses', JSON.stringify(next)); } catch { }
            return next;
          });
          broadcastRealtimeUpdate('NURSE_UPDATE', updatedReferrer);
          await dbUpdateNurse(updatedReferrer);
          await dbUpdateNurseById(updatedReferrer.id, {
            pointsEarned: updatedReferrer.pointsEarned,
            convertedLeads: updatedReferrer.convertedLeads,
            totalReferrals: updatedReferrer.totalReferrals
          });
        }
      }
    }

    setNurses((prev) => {
      const exists = prev.some((n) => n.id === id);
      const next = exists ? prev.map((n) => (n.id === id ? { ...n, ...updates } : n)) : [{ ...mergedNurse, ...updates }, ...prev];
      try { localStorage.setItem('xn_cached_nurses', JSON.stringify(next)); } catch { }
      return next;
    });
    setAppUsers((prev) => {
      const next = prev.map((u) => {
        if (u.id === id) {
          return {
            ...u,
            name: updates.name ?? u.name,
            phone: updates.phone ?? u.phone,
            email: updates.email ?? u.email,
            designation: updates.qualification ?? u.designation,
            serviceArea: updates.serviceArea ?? u.serviceArea,
            status: updates.status ?? u.status,
            experienceYears: updates.experienceYears ?? u.experienceYears,
            certificateUrl: updates.certificateUrl ?? u.certificateUrl,
            maritalStatus: updates.maritalStatus ?? u.maritalStatus,
            city: updates.city ?? u.city,
            district: updates.district ?? u.district,
            mandal: updates.mandal ?? u.mandal,
            village: updates.village ?? u.village,
            skills: updates.skills ?? u.skills,
            readyForHomeVisit: updates.readyForHomeVisit !== undefined ? updates.readyForHomeVisit : u.readyForHomeVisit
          };
        }
        return u;
      });
      try { sessionStorage.setItem('xn_session_app_users', JSON.stringify(next)); } catch { }
      return next;
    });
    setAuthUser((prev) => {
      if (prev && (prev.id === id || (prev.phone && mergedNurse.phone && prev.phone.replace(/\D/g, '') === mergedNurse.phone.replace(/\D/g, '')) || (prev.email && mergedNurse.email && prev.email.toLowerCase() === mergedNurse.email.toLowerCase()))) {
        const next = {
          ...prev,
          name: updates.name ?? prev.name,
          phone: updates.phone ?? prev.phone,
          email: updates.email ?? prev.email,
          designation: updates.qualification ?? prev.designation,
          serviceArea: updates.serviceArea ?? prev.serviceArea,
          status: updates.status ?? prev.status,
          certificateUrl: updates.certificateUrl ?? (prev as any).certificateUrl,
          certificateVerified: approved
        };
        try {
          const roleKey = `xn_auth_user_${next.role}`;
          sessionStorage.setItem('xn_auth_user', JSON.stringify(next));
          sessionStorage.setItem(roleKey, JSON.stringify(next));
          localStorage.setItem(roleKey, JSON.stringify(next));
          localStorage.setItem('xn_auth_user', JSON.stringify(next));
        } catch { }
        return next;
      }
      return prev;
    });
    broadcastRealtimeUpdate('NURSE_UPDATE', { id, ...updates });
  };
  const handleDeleteNurse = async (id: string) => {
    const nurseToDelete = nurses.find((n) => n.id === id);
    if (nurseToDelete) {
      // Find matching lead for referred nurse
      const matchLead = leads.find((l) =>
        (nurseToDelete.referredByNurseId && l.nurseId === nurseToDelete.referredByNurseId) ||
        (l.referredNursePhone === nurseToDelete.phone || l.patientPhone === nurseToDelete.phone || l.referredNurseName === nurseToDelete.name)
      );
      const referrerId = nurseToDelete.referredByNurseId || matchLead?.nurseId;

      if (referrerId) {
        const referrer = nurses.find((rn) => rn.id === referrerId);
        const wasApproved = nurseToDelete.certificateVerified || (matchLead && (matchLead.status === 'Approved' || matchLead.status === 'Converted'));
        const pointsToDeduct = matchLead?.pointsAwarded || (wasApproved ? 50 : 0);

        if (referrer && (pointsToDeduct > 0 || wasApproved)) {
          const updatedReferrer: NurseProfile = {
            ...referrer,
            pointsEarned: Math.max(0, (referrer.pointsEarned || 0) - pointsToDeduct),
            convertedLeads: Math.max(0, (referrer.convertedLeads || 0) - 1),
            totalReferrals: Math.max(0, (referrer.totalReferrals || 0) - 1)
          };
          setNurses((prev) => prev.map((n) => (n.id === updatedReferrer.id ? updatedReferrer : n)));
          broadcastRealtimeUpdate('NURSE_UPDATE', updatedReferrer);
          await dbUpdateNurse(updatedReferrer);
        }

        if (matchLead) {
          setLeads((prev) => prev.filter((l) => l.id !== matchLead.id));
          broadcastRealtimeUpdate('LEAD_DELETE', { id: matchLead.id });
          await dbDeleteLead(matchLead.id);
        }
      }
    }

    setNurses((prev) => {
      const next = prev.filter((n) => n.id !== id);
      try { localStorage.setItem('xn_cached_nurses', JSON.stringify(next)); } catch { }
      return next;
    });
    setAppUsers((prev) => {
      const next = prev.filter((u) => u.id !== id);
      try { sessionStorage.setItem('xn_session_app_users', JSON.stringify(next)); } catch { }
      return next;
    });

    // If currently logged-in user is this deleted nurse, immediately evict session!
    setAuthUser((prev) => {
      if (prev && (prev.id === id || (nurseToDelete && (prev.phone === nurseToDelete.phone || prev.email === nurseToDelete.email)))) {
        try {
          sessionStorage.removeItem('xn_auth_user');
          sessionStorage.removeItem('xn_auth_user_nurse');
          localStorage.removeItem('xn_auth_user_nurse');
          localStorage.removeItem('xn_active_nurse_id');
        } catch {}
        if (currentPath === '/nurse') {
          setTimeout(() => navigate('/login?portal=nurse'), 50);
          return null;
        }
      }
      return prev;
    });

    broadcastRealtimeUpdate('NURSE_DELETE', { id });
    await dbDeleteNurse(id);
  };

  // 3. Leads CRUD Handlers
  const handleCreateLead = async (l: NurseLead) => {
    if (!await dbInsertLead(l)) throw new Error('Could not save referral. Please try again.');
    setLeads((prev) => [l, ...prev.filter(existing => existing.id !== l.id)]);
    broadcastRealtimeUpdate('LEAD_CREATE', l);
  };
  const handleUpdateLead = async (id: string, updates: Partial<NurseLead>) => {
    if (!await dbUpdateLeadById(id, updates)) throw new Error('Could not save referral changes. Please try again.');
    setLeads((prev) => prev.map((l) => (l.id === id ? { ...l, ...updates } : l)));
    broadcastRealtimeUpdate('LEAD_UPDATE', { id, ...updates });
  };
  const handleDeleteLead = async (id: string) => {
    const lead = leads.find((l) => l.id === id);
    if (lead) {
      const referringNurse = nurses.find((n) => n.id === lead.nurseId);
      if (referringNurse) {
        const wasApproved = lead.status === 'Approved' || lead.status === 'Converted' || (lead.pointsAwarded && lead.pointsAwarded > 0);
        const pointsToDeduct = wasApproved ? (lead.pointsAwarded || 50) : 0;
        const rupeesToDeduct = wasApproved ? (lead.referralCommissionRupees || 0) : 0;

        const updatedNurse: NurseProfile = {
          ...referringNurse,
          pointsEarned: Math.max(0, (referringNurse.pointsEarned || 0) - pointsToDeduct),
          referralEarningsRupees: Math.max(0, (referringNurse.referralEarningsRupees || 0) - rupeesToDeduct),
          convertedLeads: Math.max(0, (referringNurse.convertedLeads || 0) - (wasApproved ? 1 : 0)),
          totalReferrals: Math.max(0, (referringNurse.totalReferrals || 0) - 1)
        };
        setNurses((prev) => {
          const next = prev.map((n) => (n.id === updatedNurse.id ? updatedNurse : n));
          try { localStorage.setItem('xn_cached_nurses', JSON.stringify(next)); } catch { }
          return next;
        });
        broadcastRealtimeUpdate('NURSE_UPDATE', updatedNurse);
        await dbUpdateNurse(updatedNurse);
      }
    }

    setLeads((prev) => {
      const next = prev.filter((l) => l.id !== id);
      try { sessionStorage.setItem('xn_session_leads', JSON.stringify(next)); } catch { }
      return next;
    });
    broadcastRealtimeUpdate('LEAD_DELETE', { id });
    await dbDeleteLead(id);
  };

  // 4. Services CRUD Handlers
  const handleCreateService = async (s: ServiceItem) => {
    setServices((prev) => {
      const next = [...prev, s];
      try { localStorage.setItem('xn_cached_services', JSON.stringify(next)); } catch { }
      return next;
    });
    broadcastRealtimeUpdate('SERVICE_CREATE', s);
    await dbInsertService(s);
  };
  const handleUpdateService = async (id: string, updates: Partial<ServiceItem>) => {
    setServices((prev) => {
      const existing = prev.find((s) => s.id === id);
      const preservedOrder = updates.displayOrder !== undefined ? updates.displayOrder : existing?.displayOrder;
      const next = prev.map((s) => (s.id === id ? { ...s, ...updates, displayOrder: preservedOrder } : s));
      const sorted = sortServicesWithCustomOrder(next);
      try { localStorage.setItem('xn_cached_services', JSON.stringify(sorted)); } catch { }
      return sorted;
    });
    broadcastRealtimeUpdate('SERVICE_UPDATE', { id, ...updates });
    await dbUpdateServiceById(id, updates);
  };
  const handleDeleteService = async (id: string) => {
    setServices((prev) => {
      const next = prev.filter((s) => s.id !== id);
      try { localStorage.setItem('xn_cached_services', JSON.stringify(next)); } catch { }
      return next;
    });
    broadcastRealtimeUpdate('SERVICE_DELETE', { id });
    await dbDeleteService(id);
  };
  const handleReorderServices = async (newOrderedServices: ServiceItem[]) => {
    const updated = newOrderedServices.map((s, idx) => ({ ...s, displayOrder: idx + 1 }));
    setServices(updated);
    try {
      localStorage.setItem('xn_cached_services', JSON.stringify(updated));
      const idOrder = updated.map((s, idx) => ({ id: s.id, order: idx + 1 }));
      localStorage.setItem('xn_services_order', JSON.stringify(idOrder));
    } catch { }
    broadcastRealtimeUpdate('SERVICE_REORDER', updated);
    await Promise.all(
      updated.map(async (srv, i) => {
        try {
          await dbUpdateServiceById(srv.id, {
            displayOrder: i + 1,
            display_order: i + 1
          } as any);
        } catch { }
      })
    );
  };

  // 5. Consultations CRUD Handlers
  const handleCreateConsultation = async (c: DoctorConsultation) => {
    setConsultations((prev) => [c, ...prev]);
    broadcastRealtimeUpdate('CONSULTATION_CREATE', c);
    await dbInsertConsultation(c);
  };
  const handleUpdateConsultation = async (id: string, updates: Partial<DoctorConsultation>) => {
    setConsultations((prev) => prev.map((c) => (c.id === id ? { ...c, ...updates } : c)));
    broadcastRealtimeUpdate('CONSULTATION_UPDATE', { id, ...updates });
    await dbUpdateConsultationById(id, updates);
  };
  const handleDeleteConsultation = async (id: string) => {
    setConsultations((prev) => prev.filter((c) => c.id !== id));
    broadcastRealtimeUpdate('CONSULTATION_DELETE', { id });
    await dbDeleteConsultation(id);
  };

  // 6. App Users CRUD Handlers
  const handleCreateAppUser = async (u: AppUser) => {
    if (!await dbInsertAppUser(u)) throw new Error('Could not create partner profile. Please try again.');
    setAppUsers((prev) => [...prev, u]);
    broadcastRealtimeUpdate('APP_USER_CREATE', u);
  };
  const handleUpdateAppUser = async (id: string, updates: Partial<AppUser>) => {
    if (!await dbUpdateAppUserById(id, updates)) throw new Error('Could not save partner profile. Please try again.');
    setAppUsers((prev) => prev.map((u) => (u.id === id ? { ...u, ...updates } : u)));
    setAuthUser((prev) => {
      if (prev && (prev.id === id || (prev.phone && updates.phone && prev.phone.replace(/\D/g, '') === updates.phone.replace(/\D/g, '')))) {
        const next = { ...prev, ...updates };
        try {
          sessionStorage.setItem('xn_auth_user', JSON.stringify(next));
          sessionStorage.setItem('xn_auth_user_doctor', JSON.stringify(next));
          localStorage.setItem('xn_auth_user_doctor', JSON.stringify(next));
        } catch {}
        return next;
      }
      return prev;
    });
    try {
      const docKey = 'xn_auth_user_doctor';
      const stored = localStorage.getItem(docKey) || sessionStorage.getItem(docKey);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed.id === id || (parsed.phone && updates.phone && parsed.phone.replace(/\D/g, '') === updates.phone.replace(/\D/g, ''))) {
          const updatedDoc = { ...parsed, ...updates };
          localStorage.setItem(docKey, JSON.stringify(updatedDoc));
          sessionStorage.setItem(docKey, JSON.stringify(updatedDoc));
        }
      }
    } catch {}
    broadcastRealtimeUpdate('APP_USER_UPDATE', { id, ...updates });
  };
  const handleDeleteAppUser = async (id: string) => {
    setAppUsers((prev) => {
      const next = prev.filter((u) => u.id !== id);
      try { sessionStorage.setItem('xn_session_app_users', JSON.stringify(next)); } catch { }
      return next;
    });
    setNurses((prev) => {
      const next = prev.filter((n) => n.id !== id);
      try { localStorage.setItem('xn_cached_nurses', JSON.stringify(next)); } catch { }
      return next;
    });
    broadcastRealtimeUpdate('APP_USER_DELETE', { id });
    await dbDeleteAppUser(id);
  };

  // Batch Delete Handlers for Admin Dashboard Selected & Delete All
  const handleDeleteMultipleBookings = async (ids: string[]) => {
    const idSet = new Set(ids);
    const bookingsToDelete = bookings.filter((b) => idSet.has(b.id));

    // Also include any duplicate twins of the selected bookings
    bookingsToDelete.forEach((b) => {
      bookings.filter((cand) => areBookingsDuplicate(b, cand)).forEach((cand) => idSet.add(cand.id));
    });

    const leadsToDeleteIds: string[] = [];
    bookingsToDelete.forEach((b) => {
      const bPhone10 = normalizePhone10(b.patientPhone);
      const bName = (b.patientName || '').toLowerCase().trim();

      const matchLead = leads.find((l) =>
        l.id === `LEAD-BK-${b.id}` ||
        idSet.has(`BK-${(l.id.replace(/\D/g, '') || l.id).slice(-6)}`) ||
        idSet.has(`BK-${(l.id.replace(/\D/g, '') || l.id).slice(-4)}`) ||
        (bPhone10 && normalizePhone10(l.patientPhone) === bPhone10) ||
        (b.referringNurseId && l.nurseId === b.referringNurseId &&
          bName && l.patientName && l.patientName.toLowerCase().trim() === bName)
      );
      const referringNurseId = b.referringNurseId || matchLead?.nurseId;
      if (referringNurseId) {
        const referringNurse = nurses.find((n) => n.id === referringNurseId);
        const wasApproved = matchLead ? (matchLead.status === 'Approved' || matchLead.status === 'Converted') : false;
        const pointsToDeduct = (matchLead && matchLead.pointsAwarded) ? matchLead.pointsAwarded : (wasApproved ? 50 : 0);
        const rupeesToDeduct = (matchLead && matchLead.referralCommissionRupees) ? matchLead.referralCommissionRupees : (wasApproved ? (b.referralBonusRupees || 0) : 0);

        if (referringNurse && (pointsToDeduct > 0 || rupeesToDeduct > 0 || wasApproved)) {
          const updatedNurse: NurseProfile = {
            ...referringNurse,
            pointsEarned: Math.max(0, (referringNurse.pointsEarned || 0) - pointsToDeduct),
            referralEarningsRupees: Math.max(0, (referringNurse.referralEarningsRupees || 0) - rupeesToDeduct),
            convertedLeads: Math.max(0, (referringNurse.convertedLeads || 0) - 1),
            totalReferrals: Math.max(0, (referringNurse.totalReferrals || 0) - 1)
          };
          setNurses((prev) => prev.map((n) => (n.id === updatedNurse.id ? updatedNurse : n)));
          broadcastRealtimeUpdate('NURSE_UPDATE', updatedNurse);
          dbUpdateNurse(updatedNurse);
        }

        if (matchLead) {
          leadsToDeleteIds.push(matchLead.id);
        }
      }
    });

    if (leadsToDeleteIds.length > 0) {
      const leadIdSet = new Set(leadsToDeleteIds);
      setLeads((prev) => {
        const next = prev.filter((l) => !leadIdSet.has(l.id));
        try { sessionStorage.setItem('xn_session_leads', JSON.stringify(next)); } catch { }
        return next;
      });
      leadsToDeleteIds.forEach((lid) => broadcastRealtimeUpdate('LEAD_DELETE', { id: lid }));
      await dbDeleteMultipleLeads(leadsToDeleteIds);
    }

    const allIdsToDelete = Array.from(idSet);
    setBookings((prev) => {
      const next = prev.filter((b) => !idSet.has(b.id));
      try { sessionStorage.setItem('xn_session_bookings', JSON.stringify(next)); } catch { }
      return next;
    });
    allIdsToDelete.forEach((id) => broadcastRealtimeUpdate('BOOKING_DELETE', { id }));
    await dbDeleteMultipleBookings(allIdsToDelete);
  };

  const handleDeleteMultipleNurses = async (ids: string[]) => {
    const idSet = new Set(ids);
    const nursesToDelete = nurses.filter((n) => idSet.has(n.id));

    const leadsToDeleteIds: string[] = [];
    nursesToDelete.forEach((nurseToDelete) => {
      const matchLead = leads.find((l) =>
        (nurseToDelete.referredByNurseId && l.nurseId === nurseToDelete.referredByNurseId) ||
        (l.referredNursePhone === nurseToDelete.phone || l.patientPhone === nurseToDelete.phone || l.referredNurseName === nurseToDelete.name)
      );
      const referrerId = nurseToDelete.referredByNurseId || matchLead?.nurseId;

      if (referrerId) {
        const referrer = nurses.find((rn) => rn.id === referrerId);
        const wasApproved = nurseToDelete.certificateVerified || (matchLead && (matchLead.status === 'Approved' || matchLead.status === 'Converted'));
        const pointsToDeduct = matchLead?.pointsAwarded || (wasApproved ? 50 : 0);

        if (referrer && (pointsToDeduct > 0 || wasApproved)) {
          const updatedReferrer: NurseProfile = {
            ...referrer,
            pointsEarned: Math.max(0, (referrer.pointsEarned || 0) - pointsToDeduct),
            convertedLeads: Math.max(0, (referrer.convertedLeads || 0) - 1),
            totalReferrals: Math.max(0, (referrer.totalReferrals || 0) - 1)
          };
          setNurses((prev) => prev.map((n) => (n.id === updatedReferrer.id ? updatedReferrer : n)));
          broadcastRealtimeUpdate('NURSE_UPDATE', updatedReferrer);
          dbUpdateNurse(updatedReferrer);
        }

        if (matchLead) {
          leadsToDeleteIds.push(matchLead.id);
        }
      }
    });

    if (leadsToDeleteIds.length > 0) {
      const leadIdSet = new Set(leadsToDeleteIds);
      setLeads((prev) => {
        const next = prev.filter((l) => !leadIdSet.has(l.id));
        try { sessionStorage.setItem('xn_session_leads', JSON.stringify(next)); } catch { }
        return next;
      });
      leadsToDeleteIds.forEach((lid) => broadcastRealtimeUpdate('LEAD_DELETE', { id: lid }));
      await dbDeleteMultipleLeads(leadsToDeleteIds);
    }

    setNurses((prev) => {
      const next = prev.filter((n) => !idSet.has(n.id));
      try { localStorage.setItem('xn_cached_nurses', JSON.stringify(next)); } catch { }
      return next;
    });
    setAppUsers((prev) => {
      const next = prev.filter((u) => !idSet.has(u.id));
      try { sessionStorage.setItem('xn_session_app_users', JSON.stringify(next)); } catch { }
      return next;
    });

    // If currently logged-in user is among the deleted nurses, immediately evict session!
    setAuthUser((prev) => {
      if (prev && idSet.has(prev.id)) {
        try {
          sessionStorage.removeItem('xn_auth_user');
          sessionStorage.removeItem('xn_auth_user_nurse');
          localStorage.removeItem('xn_auth_user_nurse');
          localStorage.removeItem('xn_active_nurse_id');
        } catch {}
        if (currentPath === '/nurse') {
          setTimeout(() => navigate('/login?portal=nurse'), 50);
          return null;
        }
      }
      return prev;
    });

    ids.forEach((id) => broadcastRealtimeUpdate('NURSE_DELETE', { id }));
    await dbDeleteMultipleNurses(ids);
  };

  const handleDeleteMultipleLeads = async (ids: string[]) => {
    const idSet = new Set(ids);
    const leadsToDelete = leads.filter((l) => idSet.has(l.id));

    leadsToDelete.forEach((lead) => {
      const referringNurse = nurses.find((n) => n.id === lead.nurseId);
      if (referringNurse) {
        const wasApproved = lead.status === 'Approved' || lead.status === 'Converted' || (lead.pointsAwarded && lead.pointsAwarded > 0);
        const pointsToDeduct = wasApproved ? (lead.pointsAwarded || 50) : 0;
        const rupeesToDeduct = wasApproved ? (lead.referralCommissionRupees || 0) : 0;

        const updatedNurse: NurseProfile = {
          ...referringNurse,
          pointsEarned: Math.max(0, (referringNurse.pointsEarned || 0) - pointsToDeduct),
          referralEarningsRupees: Math.max(0, (referringNurse.referralEarningsRupees || 0) - rupeesToDeduct),
          convertedLeads: Math.max(0, (referringNurse.convertedLeads || 0) - (wasApproved ? 1 : 0)),
          totalReferrals: Math.max(0, (referringNurse.totalReferrals || 0) - 1)
        };
        setNurses((prev) => prev.map((n) => (n.id === updatedNurse.id ? updatedNurse : n)));
        broadcastRealtimeUpdate('NURSE_UPDATE', updatedNurse);
        dbUpdateNurse(updatedNurse);
      }
    });

    setLeads((prev) => {
      const next = prev.filter((l) => !idSet.has(l.id));
      try { sessionStorage.setItem('xn_session_leads', JSON.stringify(next)); } catch { }
      return next;
    });
    ids.forEach((id) => broadcastRealtimeUpdate('LEAD_DELETE', { id }));
    await dbDeleteMultipleLeads(ids);
  };

  const handleDeleteMultipleServices = async (ids: string[]) => {
    const idSet = new Set(ids);
    setServices((prev) => {
      const next = prev.filter((s) => !idSet.has(s.id));
      try { localStorage.setItem('xn_cached_services', JSON.stringify(next)); } catch { }
      return next;
    });
    ids.forEach((id) => broadcastRealtimeUpdate('SERVICE_DELETE', { id }));
    await dbDeleteMultipleServices(ids);
  };

  const handleDeleteMultipleConsultations = async (ids: string[]) => {
    const idSet = new Set(ids);
    setConsultations((prev) => {
      const next = prev.filter((c) => !idSet.has(c.id));
      try { sessionStorage.setItem('xn_session_consultations', JSON.stringify(next)); } catch { }
      return next;
    });
    ids.forEach((id) => broadcastRealtimeUpdate('CONSULTATION_DELETE', { id }));
    await dbDeleteMultipleConsultations(ids);
  };

  const handleDeleteMultipleCoupons = async (ids: string[]) => {
    const idSet = new Set(ids);
    setCoupons((prev) => {
      const next = prev.filter((c) => !idSet.has(c.id));
      try { localStorage.setItem('xn_cached_coupons', JSON.stringify(next)); } catch { }
      return next;
    });
    ids.forEach((id) => broadcastRealtimeUpdate('COUPON_DELETE', { id }));
    await dbDeleteMultipleCoupons(ids);
  };

  const handleDeleteMultipleAppUsers = async (ids: string[]) => {
    const idSet = new Set(ids);
    setAppUsers((prev) => {
      const next = prev.filter((u) => !idSet.has(u.id));
      try { sessionStorage.setItem('xn_session_app_users', JSON.stringify(next)); } catch { }
      return next;
    });
    setNurses((prev) => {
      const next = prev.filter((n) => !idSet.has(n.id));
      try { localStorage.setItem('xn_cached_nurses', JSON.stringify(next)); } catch { }
      return next;
    });
    ids.forEach((id) => broadcastRealtimeUpdate('APP_USER_DELETE', { id }));
    await dbDeleteMultipleAppUsers(ids);
  };

  const handleOpenBookingForService = (sId: ServiceId) => {
    setPreSelectedServiceId(sId);
    setIsBookingOpen(true);
  };

  const currentSeoPage = findSeoPageBySlug(currentPath);

  const isKnownRoute =
    currentPath === '/' ||
    currentPath === '' ||
    currentPath === '/nurse' ||
    currentPath === '/admin' ||
    currentPath === '/doctor' ||
    currentPath === '/empty' ||
    currentPath === '/login' ||
    currentPath === '/about' ||
    currentPath === '/services' ||
    currentPath === '/contact' ||
    currentPath === '/blog' ||
    currentPath === '/privacy-policy' ||
    currentPath === '/terms-and-conditions' ||
    currentPath === '/refund-policy' ||
    Boolean(currentSeoPage);

  return (
    <div className="app-root">
      {/* Header with Navigation and Mobile Drawer */}
      <Header
        currentPath={currentPath}
        onNavigate={navigate}
        onOpenBooking={() => setIsBookingOpen(true)}
      />

      {/* Main Routed Views with Mobile Drag-Scroll Pull to Refresh (Disabled on Staff/Admin portals to prevent reload loops) */}
      <PullToRefresh 
        onRefresh={async () => { await refreshAllDataFromDb(true); }}
        disabled={currentPath === '/admin' || currentPath === '/nurse' || currentPath === '/doctor' || currentPath === '/login' || Boolean(currentSeoPage)}
      >
        <main>
          {/* Route: / -> Public Marketing Website */}
          {(currentPath === '/' || currentPath === '' || currentPath === '/about' || currentPath === '/services' || currentPath === '/contact' || currentPath === '/blog' || currentPath === '/privacy-policy' || currentPath === '/terms-and-conditions' || currentPath === '/refund-policy') && !currentSeoPage && (
            <>
              <Hero
                onOpenBooking={() => setIsBookingOpen(true)}
                onOpenQrModal={() => setIsQrModalOpen(true)}
              />
              <PrescriptionBanner
                onDoctorConsultClick={() => {
                  setPreSelectedServiceId('doctor-consult');
                  setIsBookingOpen(true);
                }}
              />
              <ServicesSection services={services} onSelectServiceToBook={handleOpenBookingForService} />
              <WhyChooseUs />
              <HowItWorks />
              <DoctorConsultSection
                onOpenBookingDoctor={() => {
                  setPreSelectedServiceId('doctor-consult');
                  setIsBookingOpen(true);
                }}
              />
              <Testimonials />
              <AboutSection onOpenBooking={() => setIsBookingOpen(true)} />
            </>
          )}

          {/* Route: /nurse -> Nurse Portal & Multi-Nurse Fleet */}
          {currentPath === '/nurse' && (
            <AuthGuard user={authUser} requiredRole="nurse" onNavigate={navigate}>
              {authUser?.role === 'nurse' && isNurseApprovalBlocked(activeNurse.status) ? (
                <section className="container section-spacing" role="status">
                  <h2>Nurse profile status</h2>
                  <p>{activeNurse.status === 'Pending Verification' ? 'Your profile is pending admin approval.' : `Your profile status is ${activeNurse.status.toLowerCase()}.`}</p>
                </section>
              ) : (
              <NurseDashboard
                currentNurse={activeNurse}
                allNurses={nurses}
                onSelectNurse={(n) => setActiveNurseId(n.id)}
                bookings={nurseVisibleBookings}
                leads={nurseVisibleLeads}
                services={services}
                onAddNewLead={handleAddNewLead}
                onUpdateNurse={handleUpdateNurse}
                onUpdateNurseLocation={handleUpdateNurseLocation}
                onReassignBooking={handleReassignBooking}
                onUpdateBooking={handleUpdateBooking}
                onRefreshData={() => refreshAllDataFromDb(true)}
              />
              )}
            </AuthGuard>
          )}

          {/* Route: /admin -> Admin Operations & Dispatch */}
          {currentPath === '/admin' && (
            <AuthGuard user={authUser} requiredRole="admin" onNavigate={navigate}>
              <AdminDashboard
                bookings={deduplicateBookings(bookings)}
                nurses={nurses}
                leads={deduplicateLeads(leads)}
                services={services}
                consultations={consultations}
                coupons={coupons}
                appUsers={appUsers}
                onAssignOrder={handleAdminAssignOrder}
                onAutoRouteAll={handleAutoRouteAll}
                onCreateCoupon={handleCreateCoupon}
                onUpdateCoupon={handleUpdateCoupon}
                onDeleteCoupon={handleDeleteCoupon}
                onCreateBooking={handleCreateBooking}
                onUpdateBooking={handleUpdateBooking}
                onDeleteBooking={handleDeleteBooking}
                onCreateNurse={handleCreateNurse}
                onUpdateNurseRecord={handleUpdateNurseRecord}
                onSaveNurseEarnings={handleSaveNurseEarnings}
                onDeleteNurse={handleDeleteNurse}
                onCreateLead={handleCreateLead}
                onUpdateLead={handleUpdateLead}
                onDeleteLead={handleDeleteLead}
                onApproveLead={handleAdminApproveLead}
                onRejectLead={handleAdminRejectLead}
                onCreateService={handleCreateService}
                onUpdateService={handleUpdateService}
                onDeleteService={handleDeleteService}
                onReorderServices={handleReorderServices}
                onCreateConsultation={handleCreateConsultation}
                onUpdateConsultation={handleUpdateConsultation}
                onDeleteConsultation={handleDeleteConsultation}
                onCreateAppUser={handleCreateAppUser}
                onUpdateAppUser={handleUpdateAppUser}
                onDeleteAppUser={handleDeleteAppUser}
                onDeleteMultipleBookings={handleDeleteMultipleBookings}
                onDeleteMultipleNurses={handleDeleteMultipleNurses}
                onDeleteMultipleLeads={handleDeleteMultipleLeads}
                onDeleteMultipleServices={handleDeleteMultipleServices}
                onDeleteMultipleConsultations={handleDeleteMultipleConsultations}
                onDeleteMultipleCoupons={handleDeleteMultipleCoupons}
                onDeleteMultipleAppUsers={handleDeleteMultipleAppUsers}
                onRefreshData={() => refreshAllDataFromDb(true)}
              />
            </AuthGuard>
          )}

          {/* Route: /doctor -> Referral Partner / Others Portal */}
          {currentPath === '/doctor' && (
            <AuthGuard user={authUser} requiredRole="doctor" onNavigate={navigate}>
              <DoctorDashboard
                bookings={bookings}
                user={authUser}
                appUsers={appUsers}
                leads={leads}
                onCreateLead={handleCreateLead}
                consultations={consultations}
                services={services}
                onIssuePrescription={handleDoctorIssueRx}
                onAddNewConsultation={handleCreateConsultation}
                onLogout={handleLogout}
              />
            </AuthGuard>
          )}

          {/* Route: /empty -> Dedicated Empty State Page */}
          {currentPath === '/empty' && (
            <EmptyStatePage
              onNavigate={navigate}
              onOpenBooking={() => setIsBookingOpen(true)}
            />
          )}

          {/* Route: /login -> Staff & Patient Portal Login */}
          {currentPath === '/login' && (
            <LoginPage
              onNavigate={navigate}
              onLoginSuccess={handleLoginSuccess}
              nurses={nurses}
              onRefreshNurses={async () => {
                const [remoteNurses, remoteLeads] = await Promise.all([
                  dbFetchNurses(),
                  dbFetchLeads()
                ]);
                if (remoteNurses) {
                  remoteNurses.sort((a, b) => {
                    const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                    const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                    return timeB - timeA;
                  });
                  setNurses(remoteNurses);
                }
                if (remoteLeads) setLeads(remoteLeads);
              }}
            />
          )}

          {/* Route: 280 Programmatic Hyderabad Service & Area Landing Pages */}
          {currentSeoPage && (
            <LocalSeoPage
              page={currentSeoPage}
              onNavigate={navigate}
              onOpenBookingForService={(serviceId) => {
                setPreSelectedServiceId(serviceId);
                setIsBookingOpen(true);
              }}
            />
          )}

          {/* Unmatched / 404 Route */}
          {!isKnownRoute && (
            <NotFoundPage
              onNavigate={navigate}
              onOpenBooking={() => setIsBookingOpen(true)}
            />
          )}
        </main>
      </PullToRefresh>

      {/* Interactive Booking Modal */}
      <BookingModal
        isOpen={isBookingOpen}
        onClose={() => setIsBookingOpen(false)}
        preSelectedServiceId={preSelectedServiceId}
        services={services}
        coupons={coupons}
        onBookingCreated={handleBookingCreated}
        onNeedDoctorConsult={() => {
          setPreSelectedServiceId('doctor-consult');
          setIsBookingOpen(true);
        }}
      />

      {/* WhatsApp QR Code Modal */}
      <QrCodeModal
        isOpen={isQrModalOpen}
        onClose={() => setIsQrModalOpen(false)}
      />

      {/* Legal / Clinical Policy Modal (Privacy, Terms, Refund) */}
      <PolicyModal
        policy={activePolicy}
        onClose={() => setActivePolicy(null)}
      />

      {/* Floating 24/7 AI Clinical Assistant - Only on Patient Facing Routes */}
      {(currentPath === '/' || currentPath === '' || currentPath === '/empty') && !isBookingOpen && !isQrModalOpen && !activePolicy && (
        <AiAssistant
          onOpenBooking={() => setIsBookingOpen(true)}
          onOpenDoctorConsult={() => {
            setPreSelectedServiceId('doctor-consult');
            setIsBookingOpen(true);
          }}
        />
      )}

      {/* Corporate Footer with Working Modals & Routes */}
      <Footer
        currentPath={currentPath}
        onOpenBooking={() => setIsBookingOpen(true)}
        onOpenQrModal={() => setIsQrModalOpen(true)}
        onNavigate={navigate}
        onOpenPolicy={setActivePolicy}
      />

      {/* Mobile Sticky Booking Bar - Only on Patient Facing Routes */}
      {(currentPath === '/' || currentPath === '' || currentPath === '/empty') && !isBookingOpen && !isQrModalOpen && !activePolicy && (
        <MobileBottomBar
          onOpenBooking={() => setIsBookingOpen(true)}
        />
      )}
    </div>
  );
};
export default App;
