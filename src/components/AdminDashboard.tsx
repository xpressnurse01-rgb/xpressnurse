import { getReferralVisitState, reconcilePatientReferral } from '../lib/referralLifecycle';
import { getPartnerCommission } from '../lib/partnerCalculations';
import React, { startTransition, useState, useEffect, useMemo } from 'react';
import {
  Booking,
  NurseProfile,
  NurseEarningsChange,
  HyderabadArea,
  NurseLead,
  Coupon,
  AppUser,
  ServiceItem,
  DoctorConsultation,
  ServiceId,
  CloudflareStorageObject,
  InvoiceDetails,
  InvoiceItem,
  CloudflareR2Config,
  StorageCategory
} from '../types';
import {
  Users,
  MapPin,
  Clock,
  ShieldCheck,
  Shuffle,
  AlertCircle,
  XCircle,
  FileText,
  CheckCircle,
  Award,
  Calendar,
  Search,
  Activity,
  ArrowRight,
  Tag,
  Plus,
  Edit2,
  Trash2,
  Copy,
  Check,
  Percent,
  X,
  Sparkles,
  ToggleLeft,
  ToggleRight,
  KeyRound,
  Eye,
  EyeOff,
  Lock,
  Phone,
  Mail,
  Shield,
  ExternalLink,
  Stethoscope,
  Layers,
  DollarSign,
  Cloud,
  Download,
  Printer,
  UploadCloud,
  FileCheck,
  HardDrive,
  Settings,
  Receipt,
  Share2,
  RefreshCw,
  UserCheck,
  AlertTriangle,
  LogOut,
  User,
  MessageCircle
} from 'lucide-react';
import { EmptyState } from './EmptyState';
import { generateNurseReferralCode, dbLogAuditEvent, broadcastRealtimeUpdate } from '../lib/supabase';
import { getSafeBlobUrl, HYDERABAD_AREAS } from './NurseDashboard';
import { formatDateDDMMYY, formatDateTimeDDMMYY, formatTimeOnly } from '../lib/dateUtils';
import {
  calculateNurseMetrics,
  createNurseMetricsCalculator,
  normalizePhone10,
  deduplicateBookings,
  deduplicateLeads,
  findMatchingNurseForLead,
  findMatchingLeadForNurse,
  findMatchingBookingForPatientLead,
  findMatchingLeadForPatientBooking
} from '../lib/nurseCalculations';
import { isNurseApproved as isNurseApprovedStatus, resolveNurseStatus } from '../lib/nurseStatus';
import { NurseEarningsModal } from './NurseEarningsModal';
import { AdminTablePagination, useAdminTablePage } from './AdminTablePagination';
import {
  getCloudflareConfig,
  saveCloudflareConfig,
  getCloudflareObjects,
  persistCloudflareObjects,
  uploadToCloudflareStorage,
  deleteFromCloudflareStorage,
  deleteMultipleFromCloudflareStorage,
  generateInvoiceDetails,
  generatePrintableInvoiceHtml,
  saveInvoiceToCloudflareBucket,
  saveInvoiceDetailsToCloudflareBucket,
  cleanPatientFacingNotes,
  cleanPatientNameOnly,
  openPrintableInvoiceWindow,
  generateInvoicePdfBlob,
  getPrescriptionStorageObject,
  syncDatabaseRecordsToStorage,
  formatSlotForBill
} from '../lib/cloudflareStorage';
import { dbUpdateBooking, dbUpdateNurseById, supabase } from '../lib/supabase';

interface AdminDashboardProps {
  bookings: Booking[];
  nurses: NurseProfile[];
  leads: NurseLead[];
  services?: ServiceItem[];
  consultations?: DoctorConsultation[];
  coupons?: Coupon[];
  appUsers?: AppUser[];
  onAssignOrder: (bookingId: string, nurseId: string, ruleExplanation: string) => void | Promise<void>;
  onAutoRouteAll: () => void;
  // Coupons CRUD
  onCreateCoupon?: (coupon: Omit<Coupon, 'id' | 'createdAt' | 'timesUsed'>) => Promise<void>;
  onUpdateCoupon?: (id: string, updates: Partial<Coupon>) => Promise<void>;
  onDeleteCoupon?: (id: string) => Promise<void>;
  // Bookings CRUD
  onCreateBooking?: (booking: Booking) => Promise<void>;
  onUpdateBooking?: (id: string, updates: Partial<Booking>) => Promise<void>;
  onDeleteBooking?: (id: string) => Promise<void>;
  // Nurses CRUD
  onCreateNurse?: (nurse: NurseProfile) => Promise<void>;
  onUpdateNurseRecord?: (id: string, updates: Partial<NurseProfile>) => Promise<void>;
  onSaveNurseEarnings?: (id: string, change: NurseEarningsChange) => Promise<void>;
  onDeleteNurse?: (id: string) => Promise<void>;
  // Leads CRUD
  onCreateLead?: (lead: NurseLead) => Promise<void>;
  onUpdateLead?: (id: string, updates: Partial<NurseLead>) => Promise<void>;
  onDeleteLead?: (id: string) => Promise<void>;
  onApproveLead?: (leadId: string, pointsAwarded: number, referralRupees: number, adminNotes?: string, assignToNurseId?: string) => Promise<string | undefined | void>;
  onRejectLead?: (leadId: string, adminNotes?: string) => Promise<void>;
  // Services CRUD
  onCreateService?: (service: ServiceItem) => Promise<void>;
  onUpdateService?: (id: string, updates: Partial<ServiceItem>) => Promise<void>;
  onDeleteService?: (id: string) => Promise<void>;
  onReorderServices?: (services: ServiceItem[]) => Promise<void> | void;
  // Consultations CRUD
  onCreateConsultation?: (consult: DoctorConsultation) => Promise<void>;
  onUpdateConsultation?: (id: string, updates: Partial<DoctorConsultation>) => Promise<void>;
  onDeleteConsultation?: (id: string) => Promise<void>;
  // App Users CRUD
  onCreateAppUser?: (user: AppUser) => Promise<void>;
  onUpdateAppUser?: (id: string, updates: Partial<AppUser>) => Promise<void>;
  onDeleteAppUser?: (id: string) => Promise<void>;
  // Batch Deletion CRUD
  onDeleteMultipleBookings?: (ids: string[]) => Promise<void>;
  onDeleteMultipleNurses?: (ids: string[]) => Promise<void>;
  onDeleteMultipleLeads?: (ids: string[]) => Promise<void>;
  onDeleteMultipleServices?: (ids: string[]) => Promise<void>;
  onDeleteMultipleConsultations?: (ids: string[]) => Promise<void>;
  onDeleteMultipleCoupons?: (ids: string[]) => Promise<void>;
  onDeleteMultipleAppUsers?: (ids: string[]) => Promise<void>;
  onRefreshData?: () => Promise<void> | void;
}

export const getRequiredSkillForService = (serviceTitle: string = '', serviceId: string = ''): string | null => {
  const sTitle = (serviceTitle || '').toLowerCase();
  const sId = (serviceId || '').toLowerCase();

  if (sTitle.includes('saline') || sTitle.includes('iv') || sTitle.includes('cannula') || sTitle.includes('drip') || sId.includes('saline') || sId.includes('iv')) {
    return 'IV Cannulation';
  }
  if (sTitle.includes('inject') || sId.includes('inject')) {
    return 'Injections';
  }
  if (sTitle.includes('catheter') || sTitle.includes('foley') || sId.includes('catheter') || sId.includes('foley')) {
    return 'Foley Replacement';
  }
  if (sTitle.includes('ryle') || sTitle.includes('ng tube') || sTitle.includes('tube') || sId.includes('ryle') || sId.includes('tube')) {
    return 'Ryles Tube Replacement';
  }
  if (sTitle.includes('suture') || sTitle.includes('staple') || sTitle.includes('stitch') || sId.includes('suture')) {
    return 'Suture Removal';
  }
  if (sTitle.includes('enema') || sId.includes('enema')) {
    return 'Enema';
  }
  if (sTitle.includes('dress') || sTitle.includes('wound') || sTitle.includes('sore') || sId.includes('dressing')) {
    return 'Dressings';
  }
  if (sTitle.includes('technician') || sTitle.includes('lab') || sTitle.includes('dialysis') || sTitle.includes('phlebotom') || sTitle.includes('sample') || sId.includes('technician') || sId.includes('lab')) {
    return 'Technician';
  }
  return null;
};

export const matchNurseSkillToService = (
  skillsOrServiceTitle: string[] | string = [],
  serviceTitle: string = '',
  serviceId: string = ''
): string | null => {
  if (typeof skillsOrServiceTitle === 'string') {
    return getRequiredSkillForService(skillsOrServiceTitle, serviceTitle || serviceId);
  }
  const reqSkill = getRequiredSkillForService(serviceTitle, serviceId);
  if (!reqSkill) return null;
  if (Array.isArray(skillsOrServiceTitle) && skillsOrServiceTitle.some(s => s.toLowerCase().includes(reqSkill.toLowerCase()))) {
    return reqSkill;
  }
  return null;
};

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  bookings: rawBookings = [],
  nurses,
  leads: rawLeads = [],
  services = [],
  consultations = [],
  coupons = [],
  appUsers = [],
  onAssignOrder,
  onAutoRouteAll,
  onCreateCoupon,
  onUpdateCoupon,
  onDeleteCoupon,
  onCreateBooking,
  onUpdateBooking,
  onDeleteBooking,
  onCreateNurse,
  onUpdateNurseRecord,
  onSaveNurseEarnings,
  onDeleteNurse,
  onCreateLead,
  onUpdateLead,
  onDeleteLead,
  onApproveLead,
  onRejectLead,
  onCreateService,
  onUpdateService,
  onDeleteService,
  onReorderServices,
  onCreateConsultation,
  onUpdateConsultation,
  onDeleteConsultation,
  onCreateAppUser,
  onUpdateAppUser,
  onDeleteAppUser,
  onDeleteMultipleBookings,
  onDeleteMultipleNurses,
  onDeleteMultipleLeads,
  onDeleteMultipleServices,
  onDeleteMultipleConsultations,
  onDeleteMultipleCoupons,
  onDeleteMultipleAppUsers,
  onRefreshData
}) => {
  const bookings = useMemo(() => deduplicateBookings(rawBookings), [rawBookings]);
  const leads = useMemo(() => deduplicateLeads(rawLeads).map(l => reconcilePatientReferral(l, bookings, appUsers)), [rawLeads, bookings, appUsers]);
  const getNurseMetrics = useMemo(() => createNurseMetricsCalculator(bookings, leads, services, nurses), [bookings, leads, services, nurses]);

  const [activeTab, setActiveTab] = useState<'routing' | 'bookings' | 'nurses' | 'services' | 'leads' | 'consultations' | 'coupons' | 'credentials' | 'storage'>('routing');
  const openTab = (tab: typeof activeTab) => startTransition(() => setActiveTab(tab));


  // --------------------------------------------------------------------------
  // CLOUDFLARE R2 STORAGE & INVOICE MANAGEMENT STATE
  // --------------------------------------------------------------------------
  const [storageObjects, setStorageObjects] = useState<CloudflareStorageObject[]>(() =>
    getCloudflareObjects()
  );

  // Sync storage objects cleanly with booking bills, prescriptions, and nurse certificates
  useEffect(() => {
    const synced = syncDatabaseRecordsToStorage(bookings, nurses, getCloudflareObjects());
    setStorageObjects(synced);
  }, [bookings, nurses]);

  const [r2Config, setR2Config] = useState<CloudflareR2Config>(() => getCloudflareConfig());
  const [storageCategoryFilter, setStorageCategoryFilter] = useState<'all' | StorageCategory>('all');
  const [storageSearch, setStorageSearch] = useState('');
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [isRefreshingDb, setIsRefreshingDb] = useState(false);

  // Modals
  const [isInvoicePreviewModalOpen, setIsInvoicePreviewModalOpen] = useState<boolean>(() => {
    try {
      const saved = sessionStorage.getItem('xn_custom_invoice_draft');
      if (saved) {
        const parsed = JSON.parse(saved);
        return Boolean(parsed?.open && parsed?.invoice);
      }
    } catch { }
    return false;
  });
  const [previewInvoice, setPreviewInvoice] = useState<InvoiceDetails | null>(() => {
    try {
      const saved = sessionStorage.getItem('xn_custom_invoice_draft');
      if (saved) {
        const parsed = JSON.parse(saved);
        return parsed?.invoice || null;
      }
    } catch { }
    return null;
  });
  const [invoiceModalTab, setInvoiceModalTab] = useState<'edit' | 'preview'>(() => {
    try {
      const saved = sessionStorage.getItem('xn_custom_invoice_draft');
      if (saved) {
        const parsed = JSON.parse(saved);
        return parsed?.tab === 'preview' ? 'preview' : 'edit';
      }
    } catch { }
    return 'edit';
  });
  const [isSendingInvoiceWhatsApp, setIsSendingInvoiceWhatsApp] = useState(false);
  const [whatsAppNurseMenuTarget, setWhatsAppNurseMenuTarget] = useState<{
    nurse: NurseProfile;
    phone10: string;
    pin: string;
    loginId: string;
    customChatText?: string;
  } | null>(null);

  const openNurseWhatsAppMenu = (n: NurseProfile, customChatText?: string) => {
    const digits = (n.phone || '').replace(/\D/g, '');
    const phone10 = digits.length >= 10 ? digits.slice(-10) : digits;
    if (!phone10 || phone10.length < 10) {
      showToast(`No valid 10-digit phone number found for ${n.name}.`, 'error');
      return;
    }
    const matchedUser = appUsers.find((u) => {
      const uPhoneDigits = (u.phone || '').replace(/\D/g, '');
      const uLast10 = uPhoneDigits.length >= 10 ? uPhoneDigits.slice(-10) : uPhoneDigits;
      const uNameDigits = (u.name || '').replace(/\D/g, '');
      return (
        u.id === n.id ||
        (phone10 && uLast10 && phone10 === uLast10) ||
        (digits && uPhoneDigits && (digits === uPhoneDigits || digits.endsWith(uPhoneDigits) || uPhoneDigits.endsWith(digits))) ||
        (phone10 && uNameDigits && uNameDigits === phone10) ||
        (u.email && n.email && u.email.toLowerCase().trim() === n.email.toLowerCase().trim()) ||
        (u.identifier && n.email && u.identifier.toLowerCase().trim() === n.email.toLowerCase().trim()) ||
        (u.identifier && phone10 && u.identifier.includes(phone10)) ||
        (u.name && n.name && u.name.toLowerCase().trim() === n.name.toLowerCase().trim())
      );
    });
    const resolvedPin = (n.pin && n.pin !== '••••' && n.pin.trim() !== '')
      ? n.pin.trim()
      : ((matchedUser?.pin && matchedUser.pin !== '••••' && matchedUser.pin.trim() !== '')
        ? matchedUser.pin.trim()
        : '');
    const loginId = matchedUser?.phone || n.phone || matchedUser?.identifier || n.email || n.id;

    setWhatsAppNurseMenuTarget({
      nurse: n,
      phone10,
      pin: resolvedPin,
      loginId,
      customChatText
    });
  };

  // Persist custom invoice draft across accidental back/navigation so entered fields are never lost
  useEffect(() => {
    try {
      if (isInvoicePreviewModalOpen && previewInvoice) {
        sessionStorage.setItem('xn_custom_invoice_draft', JSON.stringify({
          open: true,
          tab: invoiceModalTab,
          invoice: previewInvoice
        }));
      } else if (!isInvoicePreviewModalOpen) {
        sessionStorage.removeItem('xn_custom_invoice_draft');
      }
    } catch { }
  }, [isInvoicePreviewModalOpen, previewInvoice, invoiceModalTab]);

  // Intercept browser/device Back button while Custom Invoice Modal is open so data is never erased
  useEffect(() => {
    if (!isInvoicePreviewModalOpen) return;
    if (!window.history.state?.xnInvoiceModal) {
      window.history.pushState({ xnInvoiceModal: true }, '', window.location.href);
    }
    const onPopState = () => {
      if (invoiceModalTab === 'preview') {
        setInvoiceModalTab('edit');
        window.history.pushState({ xnInvoiceModal: true }, '', window.location.href);
      } else {
        setIsInvoicePreviewModalOpen(false);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [isInvoicePreviewModalOpen, invoiceModalTab]);
  const [customInvoicePatientSearch, setCustomInvoicePatientSearch] = useState('');
  const [isPatientSearchDropdownOpen, setIsPatientSearchDropdownOpen] = useState(false);
  const [adminCertModalOpen, setAdminCertModalOpen] = useState(false);
  const [adminCertModalNurse, setAdminCertModalNurse] = useState<NurseProfile | null>(null);
  const [isEditingNurseCert, setIsEditingNurseCert] = useState(false);
  const [certUrlInput, setCertUrlInput] = useState('');
  const [isUploadingNurseCert, setIsUploadingNurseCert] = useState(false);
  const [isR2ConfigModalOpen, setIsR2ConfigModalOpen] = useState(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isPrescriptionModalOpen, setIsPrescriptionModalOpen] = useState(false);
  const [previewPrescriptionBooking, setPreviewPrescriptionBooking] = useState<Booking | null>(null);
  const [previewPrescriptionObject, setPreviewPrescriptionObject] = useState<CloudflareStorageObject | null>(null);
  const [previewPrescriptionConsultation, setPreviewPrescriptionConsultation] = useState<DoctorConsultation | null>(null);

  // R2 Config Form
  const [r2ConfigForm, setR2ConfigForm] = useState<CloudflareR2Config>(r2Config);

  // Upload Form
  const [uploadForm, setUploadForm] = useState<{
    fileName: string;
    category: StorageCategory;
    bookingId: string;
    patientName: string;
    description: string;
    fileDataUrl?: string;
    fileSize?: number;
    fileType?: string;
  }>({
    fileName: '',
    category: 'invoices' as StorageCategory,
    bookingId: '',
    patientName: '',
    description: ''
  });

  const handleViewPrescription = (booking: Booking) => {
    setPreviewPrescriptionConsultation(null);
    setPreviewPrescriptionBooking(booking);
    const obj = getPrescriptionStorageObject(booking.prescriptionUrl || booking.prescriptionFileName);
    setPreviewPrescriptionObject(obj || null);
    setIsPrescriptionModalOpen(true);
  };

  const handleViewConsultPrescription = (consult: DoctorConsultation) => {
    setPreviewPrescriptionBooking(null);
    setPreviewPrescriptionObject(null);
    setPreviewPrescriptionConsultation(consult);
    setIsPrescriptionModalOpen(true);
  };

  const handleViewStorageObjectPrescription = (obj: CloudflareStorageObject) => {
    setPreviewPrescriptionConsultation(null);
    setPreviewPrescriptionObject(obj);
    const matchedBooking = bookings.find(
      (b) => b.id === obj.metadata?.bookingId || (obj.key && b.prescriptionUrl && b.prescriptionUrl.includes(obj.fileName))
    );
    setPreviewPrescriptionBooking(matchedBooking || null);
    setIsPrescriptionModalOpen(true);
  };

  const handleOpenCustomInvoiceModal = (booking?: Booking) => {
    if (booking) {
      const inv = generateInvoiceDetails(booking);
      if (!inv.items || inv.items.length === 0) {
        const fee = Number(booking.finalFee !== undefined ? booking.finalFee : (booking.estimatedFee || 0));
        inv.items = [
          {
            id: 'item-1',
            description: booking.serviceTitle || 'Clinical Nursing Care',
            date: formatDateDDMMYY(booking.preferredDate || booking.createdAt || new Date()),
            slot: formatSlotForBill(booking.scheduledSlot || booking.preferredTime || 'M'),
            rate: fee,
            quantity: booking.numberOfVisits || 1,
            amount: fee * (booking.numberOfVisits || 1)
          }
        ];
      }
      setPreviewInvoice(inv);
    } else {
      const initialRate = services[0]?.priceNumber || services[0]?.singleVisitPrice || 0;
      const initialTitle = services[0]?.title || 'Clinical Nursing Care';
      const newInv: InvoiceDetails = {
        invoiceNumber: `XN-INV-2026-MANUAL-${Math.floor(1000 + Math.random() * 9000)}`,
        invoiceDate: formatDateDDMMYY(new Date()),
        bookingId: 'CUSTOM-' + Date.now().toString().slice(-4),
        patientName: '',
        patientPhone: '',
        patientAge: undefined,
        patientGender: undefined,
        fullAddress: '',
        area: '',
        serviceTitle: initialTitle,
        serviceDate: new Date().toISOString().split('T')[0],
        timeSlot: 'Morning (09:00 AM - 01:00 PM)',
        numberOfVisits: 1,
        serviceId: services[0]?.id || 'saline-infusion',
        assignedNurseName: '',
        baseAmount: initialRate,
        items: [
          {
            id: 'item-1',
            description: initialTitle,
            date: new Date().toISOString().split('T')[0],
            slot: 'Morning (09:00 AM - 01:00 PM)',
            rate: initialRate,
            quantity: 1,
            amount: initialRate
          }
        ],
        nightSurcharge: 0,
        discountRupees: 0,
        totalAmount: initialRate,
        paymentStatus: 'Paid',
        paymentMode: 'UPI / Online',
        r2StorageKey: `invoices/custom_${Date.now()}.html`,
        r2PublicUrl: `${(r2Config.publicDomain && r2Config.publicDomain.startsWith('http')) ? r2Config.publicDomain.replace(/\/+$/, '') : 'https://pub-830eaa9d07034c8d985d7d00577f77e9.r2.dev'}/invoices/custom_${Date.now()}.html`
      };
      setPreviewInvoice(newInv);
    }
    setInvoiceModalTab('edit');
    setIsInvoicePreviewModalOpen(true);
  };

  const handleViewBookingInvoice = (booking: Booking) => {
    handleOpenCustomInvoiceModal(booking);
  };

  const searchedExistingPatients = useMemo(() => {
    const q = customInvoicePatientSearch.trim().toLowerCase();
    if (!q) return bookings.slice(0, 10);
    const cleanQPhone = q.replace(/\D/g, '');
    return bookings.filter((b) => {
      const name = (b.patientName || '').toLowerCase();
      const phone = (b.patientPhone || '').replace(/\D/g, '');
      const id = (b.id || '').toLowerCase();
      const area = (b.area || '').toLowerCase();
      const service = (b.serviceTitle || '').toLowerCase();
      return name.includes(q) || (cleanQPhone.length >= 3 && phone.includes(cleanQPhone)) || id.includes(q) || area.includes(q) || service.includes(q);
    });
  }, [bookings, customInvoicePatientSearch]);

  const handleSelectExistingPatientBooking = (found: Booking) => {
    const inv = generateInvoiceDetails(found);
    const fee = Number(found.finalFee !== undefined ? found.finalFee : (found.estimatedFee || 0));
    if (!inv.items || inv.items.length === 0) {
      inv.items = [
        {
          id: 'item-' + Date.now(),
          description: found.serviceTitle || 'Clinical Nursing Care',
          date: formatDateDDMMYY(found.preferredDate || found.createdAt || new Date()),
          slot: found.scheduledSlot || found.preferredTime || 'Morning (09:00 AM - 01:00 PM)',
          rate: fee,
          quantity: found.numberOfVisits || 1,
          amount: fee * (found.numberOfVisits || 1)
        }
      ];
    }
    setPreviewInvoice(inv);
    setCustomInvoicePatientSearch('');
    setIsPatientSearchDropdownOpen(false);
    showToast(`Loaded details for ${cleanPatientNameOnly(found.patientName)} (#${found.id})`);
  };

  const handleResetToBlankInvoice = () => {
    const initialRate = services[0]?.priceNumber || services[0]?.singleVisitPrice || 0;
    const initialTitle = services[0]?.title || 'Clinical Home Care';
    setPreviewInvoice({
      invoiceNumber: `XN-INV-2026-MANUAL-${Math.floor(1000 + Math.random() * 9000)}`,
      invoiceDate: formatDateDDMMYY(new Date()),
      bookingId: 'CUSTOM-' + Date.now().toString().slice(-4),
      patientName: '',
      patientPhone: '',
      patientAge: undefined,
      patientGender: undefined,
      fullAddress: '',
      area: '',
      serviceTitle: initialTitle,
      serviceDate: formatDateDDMMYY(new Date()),
      timeSlot: 'Morning (09:00 AM - 01:00 PM)',
      numberOfVisits: 1,
      serviceId: services[0]?.id || 'saline-infusion',
      assignedNurseName: '',
      baseAmount: initialRate,
      items: [
        {
          id: 'item-1',
          description: initialTitle,
          date: formatDateDDMMYY(new Date()),
          slot: 'Morning (09:00 AM - 01:00 PM)',
          rate: initialRate,
          quantity: 1,
          amount: initialRate
        }
      ],
      nightSurcharge: 0,
      discountRupees: 0,
      totalAmount: initialRate,
      paymentStatus: 'Paid',
      paymentMode: 'UPI / Online',
      r2StorageKey: `invoices/custom_${Date.now()}.html`,
      r2PublicUrl: `${(r2Config.publicDomain && r2Config.publicDomain.startsWith('http')) ? r2Config.publicDomain.replace(/\/+$/, '') : 'https://pub-830eaa9d07034c8d985d7d00577f77e9.r2.dev'}/invoices/custom_${Date.now()}.html`
    });
    setCustomInvoicePatientSearch('');
    setIsPatientSearchDropdownOpen(false);
  };

  const updateInvoiceCalculation = (fields: Partial<InvoiceDetails>) => {
    setPreviewInvoice((prev) => {
      if (!prev) return null;
      const merged = { ...prev, ...fields };
      let itemsTotal = 0;
      let totalVisits = 0;
      if (merged.items && merged.items.length > 0) {
        itemsTotal = merged.items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
        totalVisits = merged.items.reduce((sum, item) => sum + (Number(item.quantity) || 1), 0);
        merged.numberOfVisits = totalVisits;
      } else {
        const base = Number(merged.baseAmount) || 0;
        const visits = Number(merged.numberOfVisits) || 1;
        itemsTotal = base * visits;
      }
      const surcharge = Number(merged.nightSurcharge) || 0;
      const discount = Number(merged.discountRupees) || 0;
      merged.totalAmount = Math.max(0, itemsTotal + surcharge - discount);
      return merged;
    });
  };

  const handleAddItemRow = (customDate?: string, customSlot?: string, serviceTitle?: string, customRate?: number) => {
    setPreviewInvoice((prev) => {
      if (!prev) return null;
      const currentItems = prev.items && prev.items.length > 0 ? [...prev.items] : [
        {
          id: 'item-1',
          description: prev.serviceTitle || services[0]?.title || 'Clinical Nursing Care',
          date: prev.serviceDate || new Date().toISOString().split('T')[0],
          slot: prev.timeSlot || 'Morning (09:00 AM - 01:00 PM)',
          rate: Number(prev.baseAmount) || 0,
          quantity: 1,
          amount: Number(prev.baseAmount) || 0
        }
      ];

      const lastItem = currentItems[currentItems.length - 1];
      const nextDate = customDate || lastItem?.date || new Date().toISOString().split('T')[0];
      const nextSlot = customSlot || 'M';
      const title = serviceTitle || lastItem?.description || prev.serviceTitle || services[0]?.title || 'Clinical Care';
      const matchedSrv = services.find(s => s.title.toLowerCase().trim() === title.toLowerCase().trim());
      const rate = customRate !== undefined ? customRate : (matchedSrv ? (Number(matchedSrv.priceNumber || matchedSrv.singleVisitPrice) || 0) : (lastItem?.rate || Number(prev.baseAmount) || 0));

      const newItem: InvoiceItem = {
        id: 'item-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
        description: title,
        date: nextDate,
        slot: nextSlot,
        rate: rate,
        quantity: 1,
        amount: rate
      };

      const updatedItems = [...currentItems, newItem];
      const itemsTotal = updatedItems.reduce((acc, it) => acc + (Number(it.amount) || 0), 0);
      const totalVisits = updatedItems.reduce((acc, it) => acc + (Number(it.quantity) || 1), 0);
      const surcharge = Number(prev.nightSurcharge) || 0;
      const discount = Number(prev.discountRupees) || 0;

      return {
        ...prev,
        items: updatedItems,
        numberOfVisits: totalVisits,
        totalAmount: Math.max(0, itemsTotal + surcharge - discount)
      };
    });
  };

  const parseActiveItemSlots = (slotStr: string = ''): ('M' | 'A' | 'E')[] => {
    const s = slotStr.toUpperCase();
    const hasM = s.includes('MORNING') || s.includes('8:00 AM') || s.includes('8 AM') || /\bM\b/.test(s);
    const hasA = s.includes('AFTERNOON') || s.includes('2:00 PM') || s.includes('2 PM') || /\bA\b/.test(s);
    const hasE = s.includes('EVENING') || s.includes('8:00 PM') || s.includes('8 PM') || s.includes('NIGHT') || /\bE\b/.test(s);

    const res: ('M' | 'A' | 'E')[] = [];
    if (hasM) res.push('M');
    if (hasA) res.push('A');
    if (hasE) res.push('E');
    return res.length > 0 ? res : ['M'];
  };

  const formatItemSlotsString = (activeSlots: ('M' | 'A' | 'E')[]): string => {
    return activeSlots.join(' ');
  };

  const handleToggleItemSlot = (index: number, slotCode: 'M' | 'A' | 'E') => {
    setPreviewInvoice((prev) => {
      if (!prev || !prev.items || !prev.items[index]) return prev;
      const current = prev.items[index];
      let active = parseActiveItemSlots(current.slot);

      if (active.includes(slotCode)) {
        if (active.length > 1) {
          active = active.filter((code) => code !== slotCode);
        }
      } else {
        active = [...active, slotCode];
      }

      const order: ('M' | 'A' | 'E')[] = ['M', 'A', 'E'];
      active.sort((a, b) => order.indexOf(a) - order.indexOf(b));

      const newSlotStr = formatItemSlotsString(active);
      const newQuantity = active.length;
      const rate = Number(current.rate) || 0;

      const updated = {
        ...current,
        slot: newSlotStr,
        quantity: newQuantity,
        amount: rate * newQuantity
      };

      const updatedItems = [...prev.items];
      updatedItems[index] = updated;

      const itemsTotal = updatedItems.reduce((acc, it) => acc + (Number(it.amount) || 0), 0);
      const totalVisits = updatedItems.reduce((acc, it) => acc + (Number(it.quantity) || 1), 0);
      const surcharge = Number(prev.nightSurcharge) || 0;
      const discount = Number(prev.discountRupees) || 0;

      return {
        ...prev,
        items: updatedItems,
        numberOfVisits: totalVisits,
        totalAmount: Math.max(0, itemsTotal + surcharge - discount)
      };
    });
  };

  const handleDuplicateItemWithNextSlot = (index: number) => {
    setPreviewInvoice((prev) => {
      if (!prev || !prev.items || !prev.items[index]) return prev;
      const baseItem = prev.items[index];

      const slotsOrder = ['8:00 AM', '2:00 PM', '8:00 PM'];
      const curLower = (baseItem.slot || '').toLowerCase();
      let nextSlot = '2:00 PM';
      if (curLower.includes('8:00 am') || curLower.includes('8 am') || curLower.includes('morning')) {
        nextSlot = '2:00 PM';
      } else if (curLower.includes('2:00 pm') || curLower.includes('2 pm') || curLower.includes('afternoon')) {
        nextSlot = '8:00 PM';
      } else if (curLower.includes('8:00 pm') || curLower.includes('8 pm') || curLower.includes('night') || curLower.includes('evening')) {
        nextSlot = '8:00 AM';
      } else {
        const foundIdx = slotsOrder.indexOf(baseItem.slot);
        nextSlot = foundIdx !== -1 && foundIdx < slotsOrder.length - 1 ? slotsOrder[foundIdx + 1] : slotsOrder[0];
      }

      const newItem: InvoiceItem = {
        id: 'item-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
        description: baseItem.description,
        date: baseItem.date,
        slot: nextSlot,
        rate: baseItem.rate,
        quantity: 1,
        amount: baseItem.rate
      };

      const updatedItems = [...prev.items];
      updatedItems.splice(index + 1, 0, newItem);
      const itemsTotal = updatedItems.reduce((acc, it) => acc + (Number(it.amount) || 0), 0);
      const totalVisits = updatedItems.reduce((acc, it) => acc + (Number(it.quantity) || 1), 0);
      const surcharge = Number(prev.nightSurcharge) || 0;
      const discount = Number(prev.discountRupees) || 0;

      return {
        ...prev,
        items: updatedItems,
        numberOfVisits: totalVisits,
        totalAmount: Math.max(0, itemsTotal + surcharge - discount)
      };
    });
  };

  const handleDuplicateItemWithNextDay = (index: number) => {
    setPreviewInvoice((prev) => {
      if (!prev || !prev.items || !prev.items[index]) return prev;
      const baseItem = prev.items[index];

      let nextDate = '';
      try {
        const d = new Date(baseItem.date || Date.now());
        d.setDate(d.getDate() + 1);
        nextDate = d.toISOString().split('T')[0];
      } catch {
        nextDate = new Date().toISOString().split('T')[0];
      }

      const newItem: InvoiceItem = {
        id: 'item-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
        description: baseItem.description,
        date: nextDate,
        slot: baseItem.slot,
        rate: baseItem.rate,
        quantity: 1,
        amount: baseItem.rate
      };

      const updatedItems = [...prev.items];
      updatedItems.splice(index + 1, 0, newItem);
      const itemsTotal = updatedItems.reduce((acc, it) => acc + (Number(it.amount) || 0), 0);
      const totalVisits = updatedItems.reduce((acc, it) => acc + (Number(it.quantity) || 1), 0);
      const surcharge = Number(prev.nightSurcharge) || 0;
      const discount = Number(prev.discountRupees) || 0;

      return {
        ...prev,
        items: updatedItems,
        numberOfVisits: totalVisits,
        totalAmount: Math.max(0, itemsTotal + surcharge - discount)
      };
    });
  };

  const handleUpdateItemRow = (index: number, changes: Partial<InvoiceItem>) => {
    setPreviewInvoice((prev) => {
      if (!prev || !prev.items || !prev.items[index]) return prev;
      const updatedItems = [...prev.items];
      const current = updatedItems[index];
      const updated = { ...current, ...changes };
      const rate = Number(updated.rate) || 0;
      const quantity = Math.max(1, Number(updated.quantity) || 1);
      updated.rate = rate;
      updated.quantity = quantity;
      updated.amount = rate * quantity;
      updatedItems[index] = updated;

      const itemsTotal = updatedItems.reduce((acc, it) => acc + (Number(it.amount) || 0), 0);
      const totalVisits = updatedItems.reduce((acc, it) => acc + (Number(it.quantity) || 1), 0);
      const surcharge = Number(prev.nightSurcharge) || 0;
      const discount = Number(prev.discountRupees) || 0;

      return {
        ...prev,
        items: updatedItems,
        serviceTitle: updatedItems[0]?.description || prev.serviceTitle,
        baseAmount: updatedItems[0]?.rate || prev.baseAmount,
        numberOfVisits: totalVisits,
        totalAmount: Math.max(0, itemsTotal + surcharge - discount)
      };
    });
  };

  const handleRemoveItemRow = (index: number) => {
    setPreviewInvoice((prev) => {
      if (!prev || !prev.items || prev.items.length <= 1) {
        showToast('At least one service row is required on an invoice', 'error');
        return prev;
      }
      const updatedItems = prev.items.filter((_, i) => i !== index);
      const itemsTotal = updatedItems.reduce((acc, it) => acc + (Number(it.amount) || 0), 0);
      const totalVisits = updatedItems.reduce((acc, it) => acc + (Number(it.quantity) || 1), 0);
      const surcharge = Number(prev.nightSurcharge) || 0;
      const discount = Number(prev.discountRupees) || 0;

      return {
        ...prev,
        items: updatedItems,
        serviceTitle: updatedItems[0]?.description || prev.serviceTitle,
        baseAmount: updatedItems[0]?.rate || prev.baseAmount,
        numberOfVisits: totalVisits,
        totalAmount: Math.max(0, itemsTotal + surcharge - discount)
      };
    });
  };

  const handleSaveAndSyncInvoice = async () => {
    if (!previewInvoice) return;
    if (!previewInvoice.patientName.trim() || !previewInvoice.patientPhone.trim()) {
      showToast('Enter the patient name and phone before saving the invoice.', 'error');
      return;
    }
    try {
      const sanitizedInvoice: InvoiceDetails = {
        ...previewInvoice,
        notes: cleanPatientFacingNotes(previewInvoice.notes)
      };

      // 1. Upload the invoice HTML directly to Cloudflare R2 bucket so it is publicly accessible
      let uploadedObj: CloudflareStorageObject | null = null;
      let finalInvoiceUrl = previewInvoice.r2PublicUrl;
      try {
        uploadedObj = await saveInvoiceDetailsToCloudflareBucket(sanitizedInvoice);
        if (uploadedObj?.publicUrl) {
          finalInvoiceUrl = uploadedObj.publicUrl;
        }
      } catch (uploadErr) {
        console.warn('Cloudflare R2 direct upload notice:', uploadErr);
        const baseDomain = (r2Config.publicDomain && r2Config.publicDomain.startsWith('http'))
          ? r2Config.publicDomain.replace(/\/+$/, '')
          : 'https://pub-830eaa9d07034c8d985d7d00577f77e9.r2.dev';
        finalInvoiceUrl = `${baseDomain}/invoices/${previewInvoice.invoiceNumber}.html`;
      }

      const matchingBooking = bookings.find((b) => b.id === previewInvoice.bookingId);
      const allDates = previewInvoice.items && previewInvoice.items.length > 0
        ? Array.from(new Set(previewInvoice.items.map((i) => i.date).filter(Boolean))).join(', ')
        : (previewInvoice.serviceDate || new Date().toISOString().split('T')[0]);
      const allSlots = previewInvoice.items && previewInvoice.items.length > 0
        ? previewInvoice.items.map((i) => `${i.date ? i.date + ': ' : ''}${i.slot}`).join(' | ')
        : (previewInvoice.timeSlot || 'Morning (09:00 AM - 01:00 PM)');
      const primaryProcedure = previewInvoice.items?.[0]?.description || previewInvoice.serviceTitle || 'Clinical Nursing Care';
      const matchedService = services.find(s => s.title.toLowerCase().trim() === primaryProcedure.toLowerCase().trim() || s.id === previewInvoice.serviceId);
      const assignedNurseObj = nurses.find(n => n.name === previewInvoice.assignedNurseName || n.id === previewInvoice.assignedNurseName);

      if (matchingBooking && onUpdateBooking) {
        const updatePayload = {
          preferredDate: allDates,
          scheduledSlot: allSlots,
          preferredTime: allSlots,
          numberOfVisits: previewInvoice.numberOfVisits,
          serviceTitle: primaryProcedure,
          serviceId: (matchedService?.id || matchingBooking.serviceId) as any,
          estimatedFee: previewInvoice.totalAmount,
          finalFee: previewInvoice.totalAmount,
          assignedNurseName: assignedNurseObj?.name || previewInvoice.assignedNurseName,
          assignedNurseId: assignedNurseObj?.id || matchingBooking.assignedNurseId,
          patientName: previewInvoice.patientName || matchingBooking.patientName,
          patientPhone: previewInvoice.patientPhone || matchingBooking.patientPhone,
          patientAge: previewInvoice.patientAge || matchingBooking.patientAge,
          patientGender: previewInvoice.patientGender || matchingBooking.patientGender,
          fullAddress: previewInvoice.fullAddress || matchingBooking.fullAddress,
          area: (previewInvoice.area || matchingBooking.area) as any,
          invoiceNumber: previewInvoice.invoiceNumber,
          invoiceUrl: finalInvoiceUrl,
          discountRupees: Number(previewInvoice.discountRupees) || 0,
          status: (matchingBooking.status === 'Pending' && (assignedNurseObj || previewInvoice.assignedNurseName)) ? 'Assigned' : matchingBooking.status
        };

        await onUpdateBooking(matchingBooking.id, updatePayload);
        try {
          await dbUpdateBooking(matchingBooking.id, {
            invoiceNumber: previewInvoice.invoiceNumber,
            invoiceUrl: finalInvoiceUrl
          });
        } catch { }

        showToast(`Invoice #${previewInvoice.invoiceNumber} saved & synced to Supabase for ${previewInvoice.patientName}!`);
      } else if (onCreateBooking) {
        const newBookingId = (previewInvoice.bookingId && !previewInvoice.bookingId.startsWith('CUSTOM-'))
          ? previewInvoice.bookingId
          : `BK-${Date.now().toString().slice(-6)}`;

        const newBookingPayload: Booking = {
          id: newBookingId,
          createdAt: new Date().toISOString(),
          patientName: previewInvoice.patientName.trim(),
          patientPhone: previewInvoice.patientPhone.trim(),
          patientAge: previewInvoice.patientAge ? Number(previewInvoice.patientAge) : undefined,
          patientGender: previewInvoice.patientGender || undefined,
          serviceTitle: primaryProcedure,
          serviceId: (matchedService?.id || 'saline-infusion') as any,
          area: previewInvoice.area || '',
          fullAddress: previewInvoice.fullAddress.trim(),
          preferredDate: allDates,
          preferredTime: allSlots,
          scheduledSlot: allSlots,
          status: previewInvoice.paymentStatus === 'Paid' ? 'Completed' : (assignedNurseObj ? 'Assigned' : 'Pending'),
          assignedNurseName: assignedNurseObj?.name || previewInvoice.assignedNurseName,
          assignedNurseId: assignedNurseObj?.id,
          estimatedFee: previewInvoice.totalAmount,
          finalFee: previewInvoice.totalAmount,
          nursePayoutRupees: Math.round(previewInvoice.totalAmount * 0.70),
          numberOfVisits: previewInvoice.numberOfVisits || 1,
          hasPrescription: false,
          notes: sanitizedInvoice.notes || 'Created via Manual Billing / Custom Invoice',
          invoiceNumber: previewInvoice.invoiceNumber,
          invoiceUrl: finalInvoiceUrl,
          bookingType: 'scheduled'
        };
        await onCreateBooking(newBookingPayload);
        showToast(`Manual Bill #${previewInvoice.invoiceNumber} (₹${previewInvoice.totalAmount}) created as patient booking & updated in Admin Panel!`);
      }

      const invoiceObjToSave: CloudflareStorageObject = uploadedObj || {
        id: 'r2-inv-' + (matchingBooking?.id || previewInvoice.bookingId || Date.now()),
        bucketName: r2Config.bucketName || 'xpressnurse-storage',
        key: `invoices/${previewInvoice.invoiceNumber}.html`,
        category: 'invoices',
        fileName: `${previewInvoice.invoiceNumber}.html`,
        contentType: 'text/html; charset=utf-8',
        sizeBytes: 5200,
        uploadedAt: new Date().toISOString(),
        publicUrl: finalInvoiceUrl,
        metadata: {
          bookingId: matchingBooking?.id || previewInvoice.bookingId,
          patientName: previewInvoice.patientName,
          nurseName: previewInvoice.assignedNurseName,
          amount: previewInvoice.totalAmount,
          description: `Service Invoice #${previewInvoice.invoiceNumber} for ${previewInvoice.serviceTitle} (${previewInvoice.patientName})`
        }
      };

      const existing = getCloudflareObjects();
      const updated = [invoiceObjToSave, ...existing.filter((o) => o.key !== invoiceObjToSave.key && o.id !== invoiceObjToSave.id)];
      persistCloudflareObjects(updated);
      setStorageObjects(updated);

      if (onRefreshData) {
        try {
          await onRefreshData();
        } catch { }
      }

      setIsInvoicePreviewModalOpen(false);
    } catch (err: any) {
      showToast(err.message || 'Error saving invoice', 'error');
    }
  };

  const handlePrintCurrentInvoice = () => {
    if (previewInvoice) {
      openPrintableInvoiceWindow(previewInvoice);
    }
  };

  const handleSendInvoiceToWhatsApp = async () => {
    if (!previewInvoice) return;
    const rawDigits = (previewInvoice.patientPhone || '').replace(/\D/g, '');
    if (!rawDigits || rawDigits.length < 10) {
      showToast('Enter a valid 10-digit patient phone number on the invoice before sending to WhatsApp.', 'error');
      return;
    }

    const waPhone = rawDigits.length === 10
      ? `91${rawDigits}`
      : (rawDigits.length === 11 && rawDigits.startsWith('0'))
        ? `91${rawDigits.slice(1)}`
        : rawDigits;

    // Open target tab synchronously on click so popup blockers never block WhatsApp after PDF generation
    const waWin = window.open('about:blank', '_blank');

    setIsSendingInvoiceWhatsApp(true);
    try {
      const sanitizedInvoice: InvoiceDetails = {
        ...previewInvoice,
        notes: cleanPatientFacingNotes(previewInvoice.notes)
      };

      const { blob, fileName } = await generateInvoicePdfBlob(sanitizedInvoice);

      // Download the generated PDF file on the device
      const pdfUrl = URL.createObjectURL(blob);
      const downloadLink = document.createElement('a');
      downloadLink.href = pdfUrl;
      downloadLink.download = fileName;
      document.body.appendChild(downloadLink);
      downloadLink.click();
      document.body.removeChild(downloadLink);
      setTimeout(() => URL.revokeObjectURL(pdfUrl), 60000);

      // Open WhatsApp directly to the patient's number (no text info dump)
      const waUrl = `https://wa.me/${waPhone}`;
      if (waWin && !waWin.closed) {
        waWin.location.href = waUrl;
      } else {
        window.open(waUrl, '_blank', 'noopener,noreferrer');
      }

      // On mobile/supported browsers that allow native file sharing, also trigger native PDF share sheet
      const pdfFile = new File([blob], fileName, { type: 'application/pdf' });
      if (typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
        try {
          await navigator.share({
            files: [pdfFile],
            title: fileName
          });
        } catch {
          // User cancelled share sheet or desktop fallback already opened wa.me
        }
      }

      showToast(`PDF downloaded (${fileName}) & WhatsApp opened for +${waPhone}. Attach the PDF in chat and send!`);
    } catch (err: any) {
      if (waWin && !waWin.closed) waWin.close();
      showToast(err?.message || 'Could not generate PDF for WhatsApp.', 'error');
    } finally {
      setIsSendingInvoiceWhatsApp(false);
    }
  };

  const handleSyncStorage = async () => {
    const synced = syncDatabaseRecordsToStorage(bookings, nurses, getCloudflareObjects());
    setStorageObjects(synced);
    showToast(`Invoices generated successfully!`);
  };
  const handleSaveR2ConfigSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const updated = saveCloudflareConfig(r2ConfigForm);
    setR2Config(updated);
    setIsR2ConfigModalOpen(false);
    showToast('Cloudflare R2 Bucket settings saved!');
  };

  const handleUploadDocumentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadForm.fileName.trim()) {
      showToast('File name is required.', 'error');
      return;
    }
    const cleanFileName = uploadForm.fileName.endsWith('.pdf') ? uploadForm.fileName : `${uploadForm.fileName}.pdf`;
    const relatedBooking = bookings.find(b => b.id === uploadForm.bookingId);

    try {
      await uploadToCloudflareStorage({
        fileName: cleanFileName,
        category: uploadForm.category,
        contentType: uploadForm.fileType || 'application/pdf',
        sizeBytes: uploadForm.fileSize || Math.floor(110000 + Math.random() * 200000),
        dataUrl: uploadForm.fileDataUrl,
        metadata: {
          bookingId: uploadForm.bookingId || undefined,
          patientName: relatedBooking ? relatedBooking.patientName : (uploadForm.patientName || undefined),
          patientPhone: relatedBooking ? relatedBooking.patientPhone : undefined,
          assignedNurseId: relatedBooking ? relatedBooking.assignedNurseId : undefined,
          serviceId: relatedBooking ? relatedBooking.serviceId : undefined,
          estimatedFee: relatedBooking ? relatedBooking.estimatedFee : undefined,
          description: uploadForm.description || `Uploaded document to ${uploadForm.category}`
        }
      });
      setStorageObjects(getCloudflareObjects());
      setIsUploadModalOpen(false);
      setUploadForm({ fileName: '', category: 'invoices', bookingId: '', patientName: '', description: '', fileDataUrl: undefined, fileSize: undefined, fileType: undefined });
      showToast(`Uploaded "${cleanFileName}" to Cloudflare R2 bucket!`);
    } catch (err: any) {
      alert(`Upload Failed: ${err.message}`);
    }
  };

  const handleDeleteObjectClick = (obj: CloudflareStorageObject) => {
    setDeleteConfirmTarget({
      itemType: 'Storage File',
      itemId: obj.id,
      itemTitle: obj.fileName,
      itemDetails: `Storage Key: ${obj.key} • Category: ${obj.category} • Size: ${(obj.sizeBytes / 1024).toFixed(1)} KB`,
      onConfirm: async () => {
        await deleteFromCloudflareStorage(obj.id);
        setStorageObjects(getCloudflareObjects());
        showToast(`Deleted ${obj.fileName} from Storage bucket.`);
      }
    });
  };

  const handleCopyPublicUrl = (url: string) => {
    navigator.clipboard.writeText(url);
    showToast('Cloudflare public link copied to clipboard!');
  };

  const resolveRealArea = (area: string, fullAddress?: string): string => {
    if (fullAddress) {
      const knownAreas = [
        'Saroor Nagar', 'Kukatpally', 'Banjara Hills', 'Jubilee Hills',
        'Hitec City', 'Gachibowli', 'Madhapur', 'Kondapur', 'Miyapur',
        'Secunderabad', 'Begumpet', 'LB Nagar', 'Uppal', 'Dilsukhnagar',
        'Mehdipatnam', 'Tolichowki', 'Ameerpet', 'Somajiguda', 'Manikonda',
        'Kothapet', 'Attapur', 'Nanakramguda', 'Tellapur', 'Alwal', 'Malakpet'
      ];
      for (const a of knownAreas) {
        if (fullAddress.toLowerCase().includes(a.toLowerCase())) {
          return a;
        }
      }
    }
    return area || 'Hyderabad';
  };

  const filteredStorageObjects = useMemo(() => storageObjects.filter((o) => {
    const matchesSearch =
      o.fileName.toLowerCase().includes(storageSearch.toLowerCase()) ||
      o.key.toLowerCase().includes(storageSearch.toLowerCase()) ||
      (o.metadata?.patientName && o.metadata.patientName.toLowerCase().includes(storageSearch.toLowerCase())) ||
      (o.metadata?.bookingId && o.metadata.bookingId.toLowerCase().includes(storageSearch.toLowerCase())) ||
      (o.metadata?.description && o.metadata.description.toLowerCase().includes(storageSearch.toLowerCase()));
    const matchesCategory = storageCategoryFilter === 'all' ? true : o.category === storageCategoryFilter;
    return matchesSearch && matchesCategory;
  }), [storageObjects, storageSearch, storageCategoryFilter]);
  const storagePage = useAdminTablePage(filteredStorageObjects, JSON.stringify([storageSearch, storageCategoryFilter]));

  const filteredInvoicesList = bookings.filter((b) => {
    return (
      b.patientName.toLowerCase().includes(invoiceSearch.toLowerCase()) ||
      b.id.toLowerCase().includes(invoiceSearch.toLowerCase()) ||
      b.serviceTitle.toLowerCase().includes(invoiceSearch.toLowerCase()) ||
      b.area.toLowerCase().includes(invoiceSearch.toLowerCase())
    );
  });

  // Global Toast Feedback for any DB mutation
  const [dbToast, setDbToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setDbToast({ message, type });
    setTimeout(() => setDbToast(null), 3500);
  };

  // In-App Permanent Deletion Confirmation Modal State (Reliable across all browsers; never blocked by popups)
  interface DeleteConfirmModalData {
    itemType: string;
    itemId: string;
    itemTitle: string;
    itemDetails?: string;
    onConfirm: () => Promise<void>;
  }
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<DeleteConfirmModalData | null>(null);
  const [isDeletingTarget, setIsDeletingTarget] = useState<boolean>(false);

  // Multi-Selection State for Bulk Deletion across all Dashboard Tables
  const [selectedBookingIds, setSelectedBookingIds] = useState<Set<string>>(new Set());
  const [selectedNurseIds, setSelectedNurseIds] = useState<Set<string>>(new Set());
  const [selectedLeadIds, setSelectedLeadIds] = useState<Set<string>>(new Set());
  const [selectedServiceIds, setSelectedServiceIds] = useState<Set<string>>(new Set());
  const [selectedConsultIds, setSelectedConsultIds] = useState<Set<string>>(new Set());
  const [selectedCouponIds, setSelectedCouponIds] = useState<Set<string>>(new Set());
  const [selectedUserIds, setSelectedUserIds] = useState<Set<string>>(new Set());
  const [selectedRoutingBookingIds, setSelectedRoutingBookingIds] = useState<Set<string>>(new Set());
  const [selectedStorageIds, setSelectedStorageIds] = useState<Set<string>>(new Set());

  const toggleItemSelection = (id: string, setSelected: React.Dispatch<React.SetStateAction<Set<string>>>) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleSelectAll = (
    allIds: string[],
    selectedSet: Set<string>,
    setSelected: React.Dispatch<React.SetStateAction<Set<string>>>
  ) => {
    const allSelected = allIds.length > 0 && allIds.every((id) => selectedSet.has(id));
    if (allSelected) {
      setSelected((prev) => {
        const next = new Set(prev);
        allIds.forEach((id) => next.delete(id));
        return next;
      });
    } else {
      setSelected((prev) => {
        const next = new Set(prev);
        allIds.forEach((id) => next.add(id));
        return next;
      });
    }
  };

  const handleBulkDelete = ({
    entityName,
    idsToDelete,
    onDeleteFn,
    clearSelection
  }: {
    entityName: string;
    idsToDelete: string[];
    onDeleteFn?: (ids: string[]) => Promise<void>;
    clearSelection: () => void;
  }) => {
    if (!idsToDelete.length) {
      showToast(`No ${entityName} selected to delete.`, 'error');
      return;
    }

    setDeleteConfirmTarget({
      itemType: `${idsToDelete.length} Selected ${entityName}`,
      itemId: `bulk-${entityName}-${Date.now()}`,
      itemTitle: `Delete ${idsToDelete.length} Selected ${entityName}`,
      itemDetails: `IDs: ${idsToDelete.slice(0, 5).join(', ')}${idsToDelete.length > 5 ? ` and ${idsToDelete.length - 5} more...` : ''}. This will permanently remove these records from Supabase.`,
      onConfirm: async () => {
        if (onDeleteFn) {
          await onDeleteFn(idsToDelete);
          clearSelection();
          showToast(`Successfully deleted ${idsToDelete.length} ${entityName.toLowerCase()} from Supabase.`);
        }
      }
    });
  };

  const handleDeleteAll = ({
    entityName,
    allIds,
    onDeleteFn,
    clearSelection
  }: {
    entityName: string;
    allIds: string[];
    onDeleteFn?: (ids: string[]) => Promise<void>;
    clearSelection: () => void;
  }) => {
    if (!allIds.length) {
      showToast(`No ${entityName} available to delete.`, 'error');
      return;
    }

    setDeleteConfirmTarget({
      itemType: `ALL ${allIds.length} ${entityName}`,
      itemId: `all-${entityName}-${Date.now()}`,
      itemTitle: `DANGER: Delete ALL ${allIds.length} ${entityName} in View`,
      itemDetails: `WARNING: This will permanently delete ALL ${allIds.length} ${entityName.toLowerCase()} currently shown from Supabase. This action cannot be undone!`,
      onConfirm: async () => {
        if (onDeleteFn) {
          await onDeleteFn(allIds);
          clearSelection();
          showToast(`Successfully deleted all ${allIds.length} ${entityName.toLowerCase()} from Supabase.`);
        }
      }
    });
  };

  const handleDeleteMultipleStorage = async (ids: string[]) => {
    await deleteMultipleFromCloudflareStorage(ids);
    setStorageObjects(getCloudflareObjects());
    showToast(`Successfully deleted ${ids.length} storage files.`);
  };

  const renderBulkActionBar = ({
    entityName,
    filteredIds,
    selectedSet,
    setSelectedSet,
    onDeleteMultiple
  }: {
    entityName: string;
    filteredIds: string[];
    selectedSet: Set<string>;
    setSelectedSet: React.Dispatch<React.SetStateAction<Set<string>>>;
    onDeleteMultiple?: (ids: string[]) => Promise<void>;
  }) => {
    if (filteredIds.length === 0) return null;
    const isAllSelected = filteredIds.length > 0 && filteredIds.every((id) => selectedSet.has(id));
    const selectedCount = filteredIds.filter((id) => selectedSet.has(id)).length;

    return (
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
          padding: '0.65rem 1rem',
          background: selectedCount > 0 ? '#FFF1F2' : '#F8FAFC',
          border: selectedCount > 0 ? '1px solid #FECDD3' : '1px solid #E2E8F0',
          borderRadius: '10px',
          marginBottom: '0.85rem',
          transition: 'all 0.2s ease'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600, color: '#334155' }}>
            <input
              type="checkbox"
              checked={isAllSelected}
              onChange={() => toggleSelectAll(filteredIds, selectedSet, setSelectedSet)}
              style={{ width: '16px', height: '16px', cursor: 'pointer', accentColor: '#E11D48' }}
            />
            <span>Select All ({filteredIds.length})</span>
          </label>
          <span style={{ fontSize: '0.82rem', color: '#64748B' }}>
            | Selected: <strong style={{ color: selectedCount > 0 ? '#E11D48' : '#0F172A' }}>{selectedCount}</strong>
          </span>
          {selectedCount > 0 && (
            <button
              type="button"
              onClick={() => setSelectedSet(new Set())}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#64748B',
                fontSize: '0.78rem',
                textDecoration: 'underline',
                cursor: 'pointer',
                padding: 0
              }}
            >
              Clear selection
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <button
            type="button"
            disabled={selectedCount === 0}
            onClick={() =>
              handleBulkDelete({
                entityName,
                idsToDelete: filteredIds.filter((id) => selectedSet.has(id)),
                onDeleteFn: onDeleteMultiple,
                clearSelection: () => setSelectedSet(new Set())
              })
            }
            style={{
              padding: '0.38rem 0.9rem',
              fontSize: '0.82rem',
              fontWeight: 700,
              borderRadius: '6px',
              border: '1px solid',
              borderColor: selectedCount > 0 ? '#E11D48' : '#CBD5E1',
              background: selectedCount > 0 ? '#E11D48' : '#F1F5F9',
              color: selectedCount > 0 ? '#FFFFFF' : '#94A3B8',
              cursor: selectedCount > 0 ? 'pointer' : 'not-allowed',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              boxShadow: selectedCount > 0 ? '0 2px 6px rgba(225, 29, 72, 0.25)' : 'none',
              transition: 'all 0.15s ease'
            }}
          >
            <Trash2 size={13} />
            <span>Delete Selected ({selectedCount})</span>
          </button>

          <button
            type="button"
            onClick={() =>
              handleDeleteAll({
                entityName,
                allIds: filteredIds,
                onDeleteFn: onDeleteMultiple,
                clearSelection: () => setSelectedSet(new Set())
              })
            }
            style={{
              padding: '0.38rem 0.9rem',
              fontSize: '0.82rem',
              fontWeight: 700,
              borderRadius: '6px',
              border: '1px solid #FDA4AF',
              background: '#FFFFFF',
              color: '#BE123C',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              transition: 'all 0.15s ease'
            }}
            title={`Permanently delete all ${filteredIds.length} ${entityName.toLowerCase()} from Supabase`}
          >
            <AlertTriangle size={13} />
            <span>Delete All ({filteredIds.length})</span>
          </button>
        </div>
      </div>
    );
  };

  // Credentials State
  const [credentialSearch, setCredentialSearch] = useState('');
  const [credentialRoleFilter, setCredentialRoleFilter] = useState<'all' | 'nurse' | 'doctor' | 'pending_doctors' | 'admin' | 'patient'>('all');
  const [showAllPins, setShowAllPins] = useState(false);
  const [revealedPinIds, setRevealedPinIds] = useState<Record<string, boolean>>({});
  const [copiedPinUserId, setCopiedPinUserId] = useState<string | null>(null);

  const parseUserStatus = (u: AppUser): 'Active' | 'Pending Verification' | 'Rejected' => {
    if (u.role === 'doctor') {
      const des = u.designation || '';
      if (des.includes('[PENDING_VERIFICATION]') || des.includes('[PENDING]')) return 'Pending Verification';
      if (des.includes('[REJECTED]')) return 'Rejected';
      if (des.includes('[ACTIVE]')) return 'Active';
      if (u.id === 'user-doc-1' || (u.email && u.email.includes('dr.reddy'))) return 'Active';
      if (u.status === 'Active') return 'Active';
      if (u.status === 'Rejected') return 'Rejected';
      return 'Pending Verification';
    }
    if (u.status === 'Rejected') return 'Rejected';
    if (u.status === 'Pending' || u.status === 'Pending Verification') return 'Pending Verification';
    return 'Active';
  };

  const cleanUserDesignation = (designation?: string | null): string => {
    if (!designation) return '';
    return designation.replace(/\[(PENDING_VERIFICATION|PENDING|REJECTED|ACTIVE)\]\s*/gi, '').trim();
  };

  const doctorsList = useMemo(() => appUsers.filter((u) => u.role === 'doctor'), [appUsers]);
  const pendingDoctorsList = useMemo(() => doctorsList.filter((u) => parseUserStatus(u) === 'Pending Verification'), [doctorsList]);
  const pendingDoctorsCount = pendingDoctorsList.length;

  // Partner Management & Referrals Sub-System
  const [partnerSubTab, setPartnerSubTab] = useState<'referrals' | 'partners' | 'consultations'>('partners');
  const [partnerSearch, setPartnerSearch] = useState('');
  const [partnerStatusFilter, setPartnerStatusFilter] = useState<'all' | 'Active' | 'Pending Verification' | 'Rejected'>('all');
  const [partnerReferralFilter, setPartnerReferralFilter] = useState<'all' | 'pending' | 'accepted' | 'rejected'>('all');
  const [editingBilledLeadId, setEditingBilledLeadId] = useState<string | null>(null);
  const [inlineBilledInput, setInlineBilledInput] = useState<number>(0);

  const filteredDoctorsList = useMemo(() => {
    return doctorsList.filter((doc) => {
      const q = partnerSearch.toLowerCase().trim();
      const docStatus = parseUserStatus(doc);
      const matchesStatus = partnerStatusFilter === 'all' ? true : docStatus === partnerStatusFilter;
      const matchesSearch = !q ||
        doc.name.toLowerCase().includes(q) ||
        (doc.phone || '').includes(q) ||
        (doc.email || '').toLowerCase().includes(q) ||
        (doc.profession || '').toLowerCase().includes(q) ||
        (doc.currentlyWorkingAt || '').toLowerCase().includes(q) ||
        (doc.designation || '').toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [doctorsList, partnerSearch, partnerStatusFilter]);
  const partnersPage = useAdminTablePage(filteredDoctorsList, JSON.stringify([partnerSearch, partnerStatusFilter]));

  const partnerLeads = useMemo(() => {
    const partnerIdSet = new Set(doctorsList.map((d) => d.id));
    const partnerPhoneSet = new Set(doctorsList.map((d) => (d.phone || '').replace(/\D/g, '')).filter(Boolean));

    return leads.filter((l) => {
      if (l.referralType === 'nurse') return false;
      if (l.partnerId) return true;
      if (l.nurseId && partnerIdSet.has(l.nurseId)) return true;
      const cleanNursePhone = (l.referredNursePhone || l.nursePhone || '').replace(/\D/g, '');
      if (cleanNursePhone && partnerPhoneSet.has(cleanNursePhone)) return true;
      return false;
    });
  }, [leads, doctorsList]);
  const partnerLeadIds = useMemo(() => new Set(partnerLeads.map((lead) => lead.id)), [partnerLeads]);

  const pendingPartnerLeadsCount = useMemo(() => {
    return partnerLeads.filter((l) => l.status === 'Pending Approval' || l.status === 'Submitted').length;
  }, [partnerLeads]);

  const totalPartnerBilled = useMemo(() => {
    return partnerLeads
      .filter((l) => l.status === 'Approved' || l.status === 'Converted')
      .reduce((sum, l) => sum + (Number(l.billedAmount) || 0), 0);
  }, [partnerLeads]);

  const totalPartnerCommissions = useMemo(() => {
    return partnerLeads
      .filter((l) => l.status === 'Converted')
      .reduce((sum, l) => {
        const billed = Number(l.billedAmount) || 0;
        const partnerUser = doctorsList.find(d => d.id === l.partnerId || (d.phone && l.nursePhone && d.phone.replace(/\D/g, '') === l.nursePhone.replace(/\D/g, '')));
        const { amount: commRupees } = getPartnerCommission(l, partnerUser);
        return sum + commRupees;
      }, 0);
  }, [partnerLeads, doctorsList]);

  const filteredPartnerLeads = useMemo(() => {
    return partnerLeads.filter((l) => {
      if (partnerReferralFilter === 'pending') {
        return l.status === 'Pending Approval' || l.status === 'Submitted';
      }
      if (partnerReferralFilter === 'accepted') {
        return l.status === 'Approved' || l.status === 'Converted';
      }
      if (partnerReferralFilter === 'rejected') {
        return l.status === 'Rejected';
      }
      return true;
    });
  }, [partnerLeads, partnerReferralFilter]);
  const partnerReferralsPage = useAdminTablePage(filteredPartnerLeads, partnerReferralFilter);

  const togglePinVisibility = (userId: string) => {
    setRevealedPinIds((prev) => ({ ...prev, [userId]: !prev[userId] }));
  };

  // Coupons Management State
  const [couponSearch, setCouponSearch] = useState('');
  const [couponStatusFilter, setCouponStatusFilter] = useState<'all' | 'Active' | 'Inactive' | 'Expired'>('all');
  const [isCouponModalOpen, setIsCouponModalOpen] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<Coupon | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [couponFeedback, setCouponFeedback] = useState<string | null>(null);
  const [isSubmittingCoupon, setIsSubmittingCoupon] = useState(false);

  // Form State for Coupon Create / Edit
  const [couponForm, setCouponForm] = useState({
    code: '',
    discountType: 'flat' as 'flat' | 'percent',
    discountValue: 100,
    maxDiscount: '',
    minOrderAmount: 500,
    description: '',
    status: 'Active' as 'Active' | 'Inactive',
    usageLimit: '',
    validUntil: '',
    showInBookingModal: true
  });
  const [couponFormError, setCouponFormError] = useState('');

  const pendingBookings = useMemo(() => bookings.filter((b) => b.status === 'Pending' && !b.assignedNurseId), [bookings]);
  const routingPage = useAdminTablePage(pendingBookings);

  // Open Create Modal
  const handleOpenCreateModal = () => {
    setEditingCoupon(null);
    setCouponForm({
      code: '',
      discountType: 'flat',
      discountValue: 100,
      maxDiscount: '',
      minOrderAmount: 500,
      description: '',
      status: 'Active',
      usageLimit: '1000',
      validUntil: '2026-12-31',
      showInBookingModal: true
    });
    setCouponFormError('');
    setIsCouponModalOpen(true);
  };

  // Open Edit Modal
  const handleOpenEditModal = (coupon: Coupon) => {
    setEditingCoupon(coupon);
    setCouponForm({
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      maxDiscount: coupon.maxDiscount ? String(coupon.maxDiscount) : '',
      minOrderAmount: coupon.minOrderAmount || 0,
      description: coupon.description.replace('[SHOW_IN_MODAL]', '').trim(),
      status: coupon.status === 'Expired' ? 'Inactive' : coupon.status,
      usageLimit: coupon.usageLimit ? String(coupon.usageLimit) : '',
      validUntil: coupon.validUntil ? coupon.validUntil.split('T')[0] : '',
      showInBookingModal: coupon.showInBookingModal !== undefined ? coupon.showInBookingModal : coupon.description.includes('[SHOW_IN_MODAL]')
    });
    setCouponFormError('');
    setIsCouponModalOpen(true);
  };

  // Submit Coupon (Create or Update to Supabase)
  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponForm.code.trim()) {
      setCouponFormError('Coupon code is required.');
      return;
    }
    if (couponForm.discountValue <= 0) {
      setCouponFormError('Discount value must be greater than 0.');
      return;
    }
    if (!couponForm.description.trim()) {
      setCouponFormError('Description is required.');
      return;
    }

    setIsSubmittingCoupon(true);
    setCouponFormError('');

    try {
      const payload = {
        code: couponForm.code.trim().toUpperCase(),
        discountType: couponForm.discountType,
        discountValue: Number(couponForm.discountValue),
        maxDiscount: couponForm.maxDiscount ? Number(couponForm.maxDiscount) : undefined,
        minOrderAmount: Number(couponForm.minOrderAmount) || 0,
        description: couponForm.showInBookingModal
          ? `${couponForm.description.trim()} [SHOW_IN_MODAL]`
          : couponForm.description.trim().replace('[SHOW_IN_MODAL]', '').trim(),
        showInBookingModal: Boolean(couponForm.showInBookingModal),
        status: couponForm.status,
        usageLimit: couponForm.usageLimit ? Number(couponForm.usageLimit) : undefined,
        validUntil: couponForm.validUntil ? new Date(couponForm.validUntil).toISOString() : undefined
      };

      if (editingCoupon) {
        if (onUpdateCoupon) {
          await onUpdateCoupon(editingCoupon.id, payload);
        }
        setCouponFeedback(`Coupon "${payload.code}" updated successfully in Supabase!`);
        showToast(`Coupon "${payload.code}" updated successfully in Supabase!`);
      } else {
        if (onCreateCoupon) {
          await onCreateCoupon(payload);
        }
        setCouponFeedback(`Coupon "${payload.code}" created and live in Supabase!`);
        showToast(`Coupon "${payload.code}" created and live in Supabase!`);
      }

      setIsCouponModalOpen(false);
      setTimeout(() => setCouponFeedback(null), 4000);
    } catch (err: any) {
      setCouponFormError(err.message || 'Failed to save coupon to Supabase.');
      showToast(err.message || 'Failed to save coupon to Supabase.', 'error');
    } finally {
      setIsSubmittingCoupon(false);
    }
  };

  // Toggle Coupon Active / Inactive
  const handleToggleCouponStatus = async (coupon: Coupon) => {
    const newStatus = coupon.status === 'Active' ? 'Inactive' : 'Active';
    if (onUpdateCoupon) {
      await onUpdateCoupon(coupon.id, { status: newStatus });
      setCouponFeedback(`Coupon ${coupon.code} marked ${newStatus}.`);
      showToast(`Coupon "${coupon.code}" marked ${newStatus}.`);
      setTimeout(() => setCouponFeedback(null), 3000);
    }
  };

  // Delete Coupon
  const handleDeleteCouponClick = (coupon: Coupon) => {
    setDeleteConfirmTarget({
      itemType: 'Discount Coupon',
      itemId: coupon.id,
      itemTitle: coupon.code,
      itemDetails: `${coupon.discountType === 'percent' ? `${coupon.discountValue}% OFF` : `₹${coupon.discountValue} FLAT OFF`} • ${coupon.description}`,
      onConfirm: async () => {
        if (onDeleteCoupon) {
          await onDeleteCoupon(coupon.id);
          setCouponFeedback(`Coupon ${coupon.code} deleted.`);
          showToast(`Coupon "${coupon.code}" deleted successfully.`);
          setTimeout(() => setCouponFeedback(null), 3000);
        }
      }
    });
  };

  // Copy Code to Clipboard
  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  // Filtered Coupons
  const filteredCoupons = coupons.filter((c) => {
    const matchesSearch =
      c.code.toLowerCase().includes(couponSearch.toLowerCase()) ||
      c.description.toLowerCase().includes(couponSearch.toLowerCase());
    const matchesStatus =
      couponStatusFilter === 'all' ? true : c.status === couponStatusFilter;
    return matchesSearch && matchesStatus;
  });

  // Filtered Users & Credentials
  const filteredUsers = useMemo(() => appUsers.filter((u) => {
    const matchesSearch =
      u.name.toLowerCase().includes(credentialSearch.toLowerCase()) ||
      (u.email && u.email.toLowerCase().includes(credentialSearch.toLowerCase())) ||
      (u.phone && u.phone.includes(credentialSearch)) ||
      (u.serviceArea && u.serviceArea.toLowerCase().includes(credentialSearch.toLowerCase())) ||
      (u.designation && u.designation.toLowerCase().includes(credentialSearch.toLowerCase()));
    let matchesRole = true;
    if (credentialRoleFilter === 'pending_doctors') {
      matchesRole = u.role === 'doctor' && parseUserStatus(u) === 'Pending Verification';
    } else if (credentialRoleFilter !== 'all') {
      matchesRole = u.role === credentialRoleFilter;
    }
    return matchesSearch && matchesRole;
  }), [appUsers, credentialSearch, credentialRoleFilter]);
  const credentialsPage = useAdminTablePage(filteredUsers, JSON.stringify([credentialSearch, credentialRoleFilter]));

  // --------------------------------------------------------------------------
  // 1. BOOKINGS CRUD STATE & HANDLERS
  // --------------------------------------------------------------------------
  const [bookingSearch, setBookingSearch] = useState('');
  const [bookingStatusFilter, setBookingStatusFilter] = useState<string>('all');
  const [bookingSourceFilter, setBookingSourceFilter] = useState<'all' | 'direct' | 'referred'>('all');
  const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);

  // Quick Referral & Reassignment modal state for Nurse-Declined bookings
  const [adminReassignBooking, setAdminReassignBooking] = useState<Booking | null>(null);
  const [selectedReferralNurseId, setSelectedReferralNurseId] = useState<string>('');
  const [referralRuleNote, setReferralRuleNote] = useState<string>('Referred following nurse decline');

  // Search Nurse & Assign Modal state in Smart Routing
  const [searchAssignBooking, setSearchAssignBooking] = useState<Booking | null>(null);
  const [nurseSearchQuery, setNurseSearchQuery] = useState<string>('');
  const [nurseSearchFilterVerifiedOnly, setNurseSearchFilterVerifiedOnly] = useState<boolean>(true);
  const [nurseSearchFilterArea, setNurseSearchFilterArea] = useState<string>('all');

  const nurseDeclinedBookings = bookings.filter((b) =>
    b.rejectedBy === 'Nurse' ||
    b.nurseAcceptanceStatus === 'Rejected' ||
    (b.status === 'Rejected' && b.rejectionReason?.toLowerCase().includes('nurse'))
  );

  const serviceDoneBookings = bookings.filter((b) =>
    b.status !== 'Completed' &&
    b.status !== 'Cancelled' &&
    b.status !== 'Rejected' &&
    (b.nurseAcceptanceStatus === 'Service Done' || Boolean(b.notes && b.notes.includes('Waiting for Admin Approval')))
  );
  const [bookingForm, setBookingForm] = useState({
    id: '',
    patientName: '',
    patientPhone: '',
    patientAge: '',
    patientGender: '',
    serviceTitle: 'IV Saline Infusion',
    serviceId: 'saline-infusion' as ServiceId,
    area: 'LB Nagar' as HyderabadArea,
    fullAddress: '',
    status: 'Assigned' as 'Pending' | 'Assigned' | 'In-Progress' | 'Completed' | 'Cancelled' | 'Rejected',
    assignedNurseId: '',
    estimatedFee: 800,
    hasPrescription: true,
    notes: '',
    bookingType: 'instant' as 'instant' | 'scheduled' | 'Instant' | 'Scheduled',
    scheduledSlot: '',
    rejectionReason: ''
  });

  const handleOpenCreateBookingModal = () => {
    setEditingBooking(null);
    setBookingForm({
      id: 'BK-' + Math.floor(1000 + Math.random() * 9000),
      patientName: '',
      patientPhone: '',
      patientAge: '',
      patientGender: '',
      serviceTitle: services[0]?.title || 'IV Saline Infusion',
      serviceId: (services[0]?.id as ServiceId) || 'saline-infusion',
      area: 'Gachibowli',
      fullAddress: '',
      status: 'Pending',
      assignedNurseId: '',
      estimatedFee: services[0]?.priceNumber || 0,
      hasPrescription: false,
      notes: '',
      bookingType: 'instant',
      scheduledSlot: '',
      rejectionReason: ''
    });
    setIsBookingModalOpen(true);
  };

  const handleOpenEditBookingModal = (b: Booking) => {
    setEditingBooking(b);
    setBookingForm({
      id: b.id,
      patientName: b.patientName,
      patientPhone: b.patientPhone,
      patientAge: b.patientAge == null ? '' : String(b.patientAge),
      patientGender: b.patientGender || '',
      serviceTitle: b.serviceTitle,
      serviceId: b.serviceId,
      area: b.area,
      fullAddress: b.fullAddress,
      status: b.status,
      assignedNurseId: b.assignedNurseId || '',
      estimatedFee: b.estimatedFee,
      hasPrescription: b.hasPrescription,
      notes: b.notes || '',
      bookingType: (b.bookingType || 'instant') as any,
      scheduledSlot: b.scheduledSlot || '',
      rejectionReason: b.rejectionReason || ''
    });
    setIsBookingModalOpen(true);
  };

  const handleSaveBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookingForm.patientName.trim() || !bookingForm.patientPhone.trim()) {
      showToast('Patient name and phone are required.', 'error');
      return;
    }
    const assignedNurseObj = nurses.find((n) => n.id === bookingForm.assignedNurseId);
    const existingPayout = editingBooking?.nursePayoutRupees;
    const bookingFee = Number(editingBooking?.finalFee !== undefined ? editingBooking.finalFee : (bookingForm.estimatedFee || 0));
    const calculatedNurseCut = Math.round(bookingFee * 0.70);
    const finalPayout = (bookingForm.status === 'Completed')
      ? (existingPayout || calculatedNurseCut)
      : existingPayout;

    const bookingPayload: Booking = {
      ...(editingBooking || {}),
      id: editingBooking ? editingBooking.id : bookingForm.id,
      createdAt: editingBooking ? editingBooking.createdAt : new Date().toISOString(),
      patientName: bookingForm.patientName.trim(),
      patientPhone: bookingForm.patientPhone.trim(),
      patientAge: bookingForm.patientAge ? Number(bookingForm.patientAge) : undefined,
      patientGender: bookingForm.patientGender || undefined,
      serviceTitle: bookingForm.serviceTitle,
      serviceId: bookingForm.serviceId,
      area: bookingForm.area,
      fullAddress: bookingForm.fullAddress.trim() || `${bookingForm.area}, Hyderabad`,
      preferredDate: editingBooking?.preferredDate || (bookingForm.bookingType === 'scheduled' ? (bookingForm.scheduledSlot || 'Scheduled') : 'Today (ASAP)'),
      preferredTime: editingBooking?.preferredTime || (bookingForm.bookingType === 'scheduled' ? (bookingForm.scheduledSlot || 'Scheduled Slot') : 'Instant Request'),
      status: bookingForm.status,
      assignedNurseId: assignedNurseObj?.id || editingBooking?.assignedNurseId,
      assignedNurseName: assignedNurseObj?.name || editingBooking?.assignedNurseName,
      estimatedFee: Number(bookingForm.estimatedFee),
      finalFee: editingBooking?.finalFee,
      nurseAcceptanceStatus: bookingForm.status === 'Completed' ? 'Accepted' : editingBooking?.nurseAcceptanceStatus,
      nursePayoutRupees: finalPayout,
      hasPrescription: bookingForm.hasPrescription,
      notes: bookingForm.notes.trim(),
      bookingType: bookingForm.bookingType,
      rejectionReason: (bookingForm.status === 'Cancelled' || bookingForm.status === 'Rejected') ? bookingForm.rejectionReason : undefined,
      rejectedBy: (bookingForm.status === 'Cancelled' || bookingForm.status === 'Rejected') ? 'Admin' : undefined
    };

    if (editingBooking && onUpdateBooking) {
      await onUpdateBooking(editingBooking.id, bookingPayload);
      showToast(`Booking ${bookingPayload.id} updated in Supabase!`);
    } else if (onCreateBooking) {
      await onCreateBooking(bookingPayload);
      showToast(`Booking ${bookingPayload.id} created in Supabase!`);
    }
    setIsBookingModalOpen(false);
  };

  const handleDeleteBookingClick = (b: Booking) => {
    setDeleteConfirmTarget({
      itemType: 'Patient Booking',
      itemId: b.id,
      itemTitle: `#${b.id} - ${b.patientName}`,
      itemDetails: `Procedure: ${b.serviceTitle} • Area: ${b.area} • Phone: ${b.patientPhone} • Fee: ₹${b.finalFee || b.estimatedFee}`,
      onConfirm: async () => {
        if (onDeleteBooking) {
          await onDeleteBooking(b.id);
          showToast(`Booking #${b.id} deleted successfully from Supabase.`);
        }
      }
    });
  };

  const handleRejectBookingFromRouting = async (b: Booking) => {
    const reason = window.prompt(
      `Reject and cancel Booking #${b.id} for ${b.patientName}?\n\nThis will remove it from pending dispatch and move it to the Bookings tab as "Rejected".\n\nEnter reason for rejection:`,
      'Rejected by Office Admin during Dispatch'
    );
    if (reason === null) return; // user cancelled prompt

    const finalReason = reason.trim() || 'Rejected by Office Admin during Dispatch';
    try {
      if (onUpdateBooking) {
        await onUpdateBooking(b.id, {
          status: 'Rejected',
          nurseAcceptanceStatus: 'Rejected',
          rejectedBy: 'Admin',
          rejectionReason: finalReason,
          rejectedAt: new Date().toISOString()
        });
      }
      showToast(`✕ Booking #${b.id} rejected and moved to Bookings as "Rejected".`);
    } catch (err) {
      console.error('Failed to reject booking from routing:', err);
      showToast(`Failed to reject booking: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
    }
  };

  const handleBulkRejectRoutingBookings = async () => {
    const idsToReject = pendingBookings.map((b) => b.id).filter((id) => selectedRoutingBookingIds.has(id));
    if (idsToReject.length === 0) return;

    const reason = window.prompt(
      `Reject ${idsToReject.length} selected pending booking(s)?\n\nThey will be removed from dispatch and moved to the Bookings tab as "Rejected".\n\nEnter reason for rejection:`,
      'Rejected in bulk by Office Admin during Dispatch'
    );
    if (reason === null) return;

    const finalReason = reason.trim() || 'Rejected in bulk by Office Admin during Dispatch';
    try {
      for (const id of idsToReject) {
        await onUpdateBooking?.(id, {
          status: 'Rejected',
          nurseAcceptanceStatus: 'Rejected',
          rejectedBy: 'Admin',
          rejectionReason: finalReason,
          rejectedAt: new Date().toISOString()
        });
      }
      setSelectedRoutingBookingIds(new Set());
      showToast(`✕ ${idsToReject.length} booking(s) rejected and moved to Bookings as "Rejected".`);
    } catch (err) {
      console.error('Failed to bulk reject bookings:', err);
      showToast(`Failed to reject bookings: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
    }
  };

  const handleVerifyAndAcceptService = async (b: Booking) => {
    const fee = Number(b.finalFee !== undefined ? b.finalFee : (b.estimatedFee || 0));
    const nursePayout = Math.round(fee * 0.70);
    const confirmed = window.confirm(
      `Verify and accept service completion for booking #${b.id}?\n\nPatient: ${b.patientName}\nNurse: ${b.assignedNurseName || 'Assigned Nurse'}\nDuty Earnings to Credit (70%): ₹${nursePayout}\n\nClick OK to finalize booking and release earnings to nurse.`
    );
    if (!confirmed) return;

    try {
      const cleanNotes = b.notes
        ? b.notes.replace('[Service Done by Nurse - Waiting for Admin Approval]', '').trim()
        : '';
      const updatedNotes = cleanNotes
        ? `${cleanNotes} [Admin Verified & Approved - Service Completed]`
        : '[Admin Verified & Approved - Service Completed]';

      if (onUpdateBooking) {
        await onUpdateBooking(b.id, {
          status: 'Completed',
          nurseAcceptanceStatus: 'Accepted',
          nursePayoutRupees: nursePayout,
          notes: updatedNotes
        });
      }
      showToast(`✓ Service for ${b.patientName} verified! ₹${nursePayout} added to nurse earnings.`);
    } catch (err) {
      console.error('Failed to verify and accept service:', err);
      showToast(`Failed to verify service: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
    }
  };

  const filteredBookings = useMemo(() => bookings.filter((b) => {
    const matchesSearch =
      b.patientName.toLowerCase().includes(bookingSearch.toLowerCase()) ||
      b.id.toLowerCase().includes(bookingSearch.toLowerCase()) ||
      b.area.toLowerCase().includes(bookingSearch.toLowerCase()) ||
      (b.assignedNurseName && b.assignedNurseName.toLowerCase().includes(bookingSearch.toLowerCase()));

    const isReferred = Boolean(b.referringNurseId || b.referredByDoctorId || b.notes?.toLowerCase().includes('referred') || b.notes?.toLowerCase().includes('referral'));
    const isDirect = !isReferred;

    const matchesSource =
      bookingSourceFilter === 'all'
        ? true
        : bookingSourceFilter === 'direct'
          ? isDirect
          : isReferred;

    const isServiceDone = b.status !== 'Completed' && b.status !== 'Cancelled' && b.status !== 'Rejected' && (b.nurseAcceptanceStatus === 'Service Done' || Boolean(b.notes && b.notes.includes('Waiting for Admin Approval')));
    const isNurseDeclined = b.rejectedBy === 'Nurse' || b.nurseAcceptanceStatus === 'Rejected' || (b.status === 'Rejected' && b.rejectionReason?.toLowerCase().includes('nurse'));
    const isNurseAccepted = (b.nurseAcceptanceStatus === 'Accepted' || b.status === 'In-Progress') && b.status !== 'Completed' && !isNurseDeclined && !isServiceDone;

    const matchesStatus =
      bookingStatusFilter === 'all'
        ? true
        : bookingStatusFilter === 'Direct'
          ? isDirect
          : bookingStatusFilter === 'Referrals'
            ? isReferred
            : bookingStatusFilter === 'Service-Done'
              ? isServiceDone
              : bookingStatusFilter === 'Nurse-Declined'
                ? isNurseDeclined
                : bookingStatusFilter === 'Accepted'
                  ? isNurseAccepted
                  : b.status === bookingStatusFilter;

    return matchesSearch && matchesSource && matchesStatus;
  }), [bookings, bookingSearch, bookingSourceFilter, bookingStatusFilter]);
  const bookingsPage = useAdminTablePage(filteredBookings, JSON.stringify([bookingSearch, bookingSourceFilter, bookingStatusFilter]));

  // Export Bookings to CSV / Excel
  const exportBookingsToCSV = () => {
    const headers = [
      'Booking ID',
      'Created Date',
      'Booking Type',
      'Scheduled Slot',
      'Patient Name',
      'Patient Phone',
      'Area',
      'Full Address',
      'Procedure',
      'Status',
      'Estimated Fee (INR)',
      'Assigned Nurse',
      'Prescription Mandatory',
      'Prescription Attached',
      'Rejection Reason',
      'Notes'
    ];
    // Helper to sanitize cell and neutralize CSV formula injection (=, +, -, @, \t, \r)
    const sanitizeCsvCell = (val: any): string => {
      if (val === null || val === undefined) return '""';
      let str = String(val);
      if (/^[=+\-@\t\r]/.test(str)) {
        str = "'" + str;
      }
      return `"${str.replace(/"/g, '""')}"`;
    };

    const rows = bookings.map((b) => [
      sanitizeCsvCell(b.id),
      sanitizeCsvCell(b.createdAt ? formatDateDDMMYY(b.createdAt) : 'N/A'),
      sanitizeCsvCell(b.bookingType?.toLowerCase() === 'scheduled' ? 'Scheduled Slot' : 'Instant (ASAP)'),
      sanitizeCsvCell(b.scheduledSlot || 'Immediate'),
      sanitizeCsvCell(b.patientName),
      sanitizeCsvCell(b.patientPhone),
      sanitizeCsvCell(b.area),
      sanitizeCsvCell(b.fullAddress),
      sanitizeCsvCell(b.serviceTitle),
      sanitizeCsvCell(b.status),
      Number(b.estimatedFee) || 0,
      sanitizeCsvCell(b.assignedNurseName || 'Unassigned'),
      b.hasPrescription ? 'Yes' : 'No',
      sanitizeCsvCell(b.prescriptionFileName || (b.hasPrescription ? 'Prescription Uploaded' : 'None')),
      sanitizeCsvCell(b.rejectionReason),
      sanitizeCsvCell(b.notes)
    ]);
    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `XpressNurse_Bookings_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('Exported all bookings to CSV/Excel report!');
    dbLogAuditEvent('DATA_EXPORT', 'bookings', 'all', { count: bookings.length });
  };

  // Export Nurse Fleet to CSV / Excel
  const exportNursesToCSV = () => {
    const sanitizeCsvCell = (val: any): string => {
      if (val === null || val === undefined) return '""';
      let str = String(val);
      if (/^[=+\-@\t\r]/.test(str)) {
        str = "'" + str;
      }
      return `"${str.replace(/"/g, '""')}"`;
    };

    const headers = [
      'Nurse ID',
      'Full Name',
      'Referral Code',
      'Signup Origin',
      'Referred By Nurse ID',
      'Phone',
      'Email',
      'Service Zone / Area',
      'Qualification',
      'Experience (Years)',
      'Experience Tier',
      'Certificate Verified',
      'Status',
      'Completed Visits (Attended)',
      'Active Visits',
      'Patient Referrals (Patient Ref)',
      'Patient Converted (Patient Conv)',
      'Nurse Leads (Nurse Lead)',
      'Nurse Converted (Nurse Conv)',
      'Total Ref Done',
      'Referral Points',
      'Earnings Received (INR)',
      'Earnings Pending (INR)',
      'Total Earnings (INR)'
    ];
    const rows = nurses.map((n) => {
      const exp = n.experienceYears || (parseInt(n.experience || '0', 10) || 0);
      const tier = exp >= 10 ? 'Senior (> 10 Years)' : exp >= 5 ? 'Mid-Level (5-10 Years)' : 'Junior (< 5 Years)';
      const nurseCode = n.referralCode || generateNurseReferralCode(n.name, n.id, n.phone);
      const origin = n.referredByNurseId ? `Referred (${n.referredByNurseName || n.referredByNurseId})` : 'Individual / Direct';
      const m = getNurseMetrics(n);
      return [
        sanitizeCsvCell(n.id),
        sanitizeCsvCell(n.name),
        sanitizeCsvCell(nurseCode),
        sanitizeCsvCell(origin),
        sanitizeCsvCell(n.referredByNurseId),
        sanitizeCsvCell(n.phone),
        sanitizeCsvCell(n.email),
        sanitizeCsvCell(n.serviceArea),
        sanitizeCsvCell(n.qualification),
        exp,
        sanitizeCsvCell(tier),
        n.certificateVerified ? 'Verified' : 'Pending Review',
        sanitizeCsvCell(n.status || 'Active'),
        m.completedVisitsCount,
        m.activeVisitsCount,
        m.patientLeadsCount,
        m.patientConvertedCount,
        m.nurseLeadsCount,
        m.nurseConvertedCount,
        m.convertedLeadsCount,
        m.totalPoints,
        m.receivedEarnings,
        m.pendingEarnings,
        m.receivedEarnings + m.pendingEarnings
      ];
    });
    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `XpressNurse_Roster_Fleet_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('Exported nurse fleet roster to CSV/Excel report!');
    dbLogAuditEvent('DATA_EXPORT', 'nurses', 'all', { count: nurses.length });
  };

  // Export Leads to CSV / Excel
  const exportLeadsToCSV = () => {
    const sanitizeCsvCell = (val: any): string => {
      if (val === null || val === undefined) return '""';
      const strVal = String(val).replace(/"/g, '""');
      return `"${strVal}"`;
    };

    const headers = [
      'Lead ID', 'Submitted At', 'Patient Name', 'Patient Phone', 'Patient Age', 'Patient Gender',
      'Service ID', 'Area', 'Full Address', 'Status', 'Referral Type', 'Referring Nurse ID',
      'Referring Nurse Name', 'Referred Nurse Phone', 'Points Awarded', 'Commission (Rupees)', 'Rejection Reason', 'Admin Notes'
    ];

    const csvContent = leads.map(l => {
      return [
        l.id, l.submittedAt || '', l.patientName, l.patientPhone, l.patientAge || '', l.patientGender || '',
        l.serviceId || '', l.area || '', l.fullAddress || '', l.status, l.referralType || 'patient', l.nurseId,
        l.referredNurseName || '', l.referredNursePhone || '', l.pointsAwarded || 0, l.referralCommissionRupees || 0,
        l.rejectionReason || '', l.adminNotes || ''
      ].map(sanitizeCsvCell).join(',');
    });

    const finalCsv = [headers.join(','), ...csvContent].join('\n');
    const blob = new Blob([finalCsv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `XpressNurse_Leads_Report_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported leads and referrals to CSV/Excel report!');
  };

  // Export Consultations to CSV / Excel
  const exportConsultationsToCSV = () => {
    const sanitizeCsvCell = (val: any): string => {
      if (val === null || val === undefined) return '""';
      const strVal = String(val).replace(/"/g, '""');
      return `"${strVal}"`;
    };

    const headers = [
      'Consult ID', 'Requested At', 'Booking ID', 'Patient Name', 'Patient Phone',
      'Status', 'Urgency', 'Prescription File', 'Nurse Comments', 'Admin/Doctor Notes'
    ];

    const csvContent = consultations.map(c => {
      return [
        c.id, c.requestedAt, c.bookingId, c.patientName, c.patientPhone,
        c.status, c.urgency, c.prescriptionFileUrl || '', c.nurseComments || '', c.adminNotes || ''
      ].map(sanitizeCsvCell).join(',');
    });

    const finalCsv = [headers.join(','), ...csvContent].join('\n');
    const blob = new Blob([finalCsv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `XpressNurse_Consultations_Report_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported teleconsultations to CSV/Excel report!');
  };

  // --------------------------------------------------------------------------
  // 2. NURSES CRUD STATE & HANDLERS
  // --------------------------------------------------------------------------
  const [nurseSearch, setNurseSearch] = useState('');
  const [nurseExpFilter, setNurseExpFilter] = useState<'all' | '>10' | '5-10' | '<5'>('all');
  const [nurseOriginFilter, setNurseOriginFilter] = useState<'all' | 'referred' | 'direct'>('all');
  const [nurseSkillFilter, setNurseSkillFilter] = useState<string>('all');
  const [copiedRefCodeId, setCopiedRefCodeId] = useState<string | null>(null);
  const [isNurseModalOpen, setIsNurseModalOpen] = useState(false);
  const [isSavingNurse, setIsSavingNurse] = useState(false);
  const [editingNurse, setEditingNurse] = useState<NurseProfile | null>(null);
  const [earningsNurse, setEarningsNurse] = useState<NurseProfile | null>(null);
  const earningsMetrics = earningsNurse ? getNurseMetrics(earningsNurse) : null;
  const [nurseForm, setNurseForm] = useState({
    id: '',
    name: '',
    phone: '',
    email: '',
    qualification: 'B.Sc Nursing',
    experienceYears: 5,
    serviceArea: '' as HyderabadArea,
    maritalStatus: 'Single',
    city: 'Hyderabad',
    district: 'Hyderabad',
    mandal: '',
    village: '',
    skills: [] as string[],
    status: 'Active',
    certificateVerified: true,
    rating: 4.9,
    avatarUrl: '',
    pin: '1001',
    totalLeads: 0,
    convertedLeads: 0,
    patientLeads: 0,
    patientConverted: 0,
    nurseLeads: 0,
    nurseConverted: 0,
    totalReferrals: 0,
    pointsEarned: 1000,
    currentlyWorkingAt: '',
    readyForHomeVisit: true,
    certificateUrl: '',
    referredByNurseId: '',
    referredByNurseName: ''
  });

  const handleOpenCreateNurseModal = () => {
    setEditingNurse(null);
    setNurseForm({
      id: 'nurse-' + Math.floor(100 + Math.random() * 900),
      name: '',
      phone: '',
      email: '',
      qualification: 'Registered Nurse (B.Sc Nursing)',
      experienceYears: 3,
      serviceArea: '',
      maritalStatus: 'Single',
      city: 'Hyderabad',
      district: 'Hyderabad',
      mandal: '',
      village: '',
      skills: [] as string[],
      status: 'Active',
      certificateVerified: true,
      rating: 4.9,
      pin: '',
      totalLeads: 0,
      convertedLeads: 0,
      patientLeads: 0,
      patientConverted: 0,
      nurseLeads: 0,
      nurseConverted: 0,
      totalReferrals: 0,
      pointsEarned: 1000,
      avatarUrl: '',
      currentlyWorkingAt: '',
      readyForHomeVisit: true,
      certificateUrl: '',
      referredByNurseId: '',
      referredByNurseName: ''
    });
    setIsNurseModalOpen(true);
  };

  const handleOpenEditNurseModal = (n: NurseProfile) => {
    setEditingNurse(n);
    const nursePhoneDigits = (n.phone || '').replace(/\D/g, '');
    const nurseLast10 = nursePhoneDigits.length >= 10 ? nursePhoneDigits.slice(-10) : nursePhoneDigits;
    const existingUser = appUsers.find((u) => {
      const uPhoneDigits = (u.phone || '').replace(/\D/g, '');
      const uLast10 = uPhoneDigits.length >= 10 ? uPhoneDigits.slice(-10) : uPhoneDigits;
      return (
        u.id === n.id ||
        (nurseLast10 && uLast10 && nurseLast10 === uLast10) ||
        (u.email && n.email && u.email.toLowerCase().trim() === n.email.toLowerCase().trim()) ||
        (u.identifier && n.email && u.identifier.toLowerCase().trim() === n.email.toLowerCase().trim())
      );
    });
    const m = getNurseMetrics(n);

    setNurseForm({
      id: n.id,
      name: n.name,
      phone: n.phone,
      email: n.email,
      qualification: n.qualification,
      experienceYears: typeof n.experienceYears === 'number' ? n.experienceYears : 3,
      serviceArea: n.serviceArea || '',
      maritalStatus: (n.maritalStatus === 'Married' ? 'Married' : 'Single'),
      city: n.city || (n.district && n.district.toLowerCase().includes('non') ? 'Non-Hyderabad' : 'Hyderabad'),
      district: n.district || (n.city === 'Hyderabad' || !n.city ? 'Hyderabad' : ''),
      mandal: n.mandal || '',
      village: n.village || '',
      skills: Array.isArray(n.skills) ? n.skills : [],
      status: resolveNurseStatus(n.status, undefined, n.certificateVerified),
      certificateVerified: !!n.certificateVerified,
      rating: n.rating || 0,
      pin: (n.pin && n.pin.trim() !== '') ? n.pin.trim() : (existingUser?.pin ? String(existingUser.pin).trim() : ''),
      totalLeads: m.totalLeadsCount,
      convertedLeads: m.convertedLeadsCount,
      patientLeads: m.patientLeadsCount,
      patientConverted: m.patientConvertedCount,
      nurseLeads: m.nurseLeadsCount,
      nurseConverted: m.nurseConvertedCount,
      totalReferrals: m.totalLeadsCount,
      pointsEarned: m.totalPoints,
      avatarUrl: n.avatarUrl || '',
      currentlyWorkingAt: n.currentlyWorkingAt || '',
      readyForHomeVisit: n.readyForHomeVisit !== false,
      certificateUrl: n.certificateUrl || '',
      referredByNurseId: n.referredByNurseId || '',
      referredByNurseName: n.referredByNurseName || ''
    });
    setIsNurseModalOpen(true);
  };


  const handleSaveNurseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingNurse) return;
    if (!nurseForm.name.trim() || !nurseForm.phone.trim() || !nurseForm.email.trim()) {
      showToast('Name, phone, and email are required.', 'error');
      return;
    }
    const cleanPhone = nurseForm.phone.replace(/\D/g, '') || nurseForm.phone.trim();
    const nonHydLoc = [nurseForm.village.trim(), nurseForm.mandal.trim(), nurseForm.district.trim(), nurseForm.city].filter(Boolean).join(', ');
    const isVerifiedNow = isNurseApprovedStatus(nurseForm.status, nurseForm.certificateVerified);
    const nursePayload: Omit<NurseProfile, 'referralEarningsRupees'> = {
      id: editingNurse ? editingNurse.id : nurseForm.id,
      name: nurseForm.name.trim(),
      phone: cleanPhone,
      email: nurseForm.email.trim(),
      qualification: nurseForm.qualification.trim(),
      experienceYears: !isNaN(Number(nurseForm.experienceYears)) ? Math.max(0, Number(nurseForm.experienceYears)) : 0,
      serviceArea: nurseForm.serviceArea.trim() || (nurseForm.city !== 'Hyderabad' && nurseForm.district.trim() ? nonHydLoc : nurseForm.city),
      maritalStatus: nurseForm.maritalStatus,
      city: nurseForm.city,
      district: nurseForm.city !== 'Hyderabad' ? nurseForm.district.trim() : 'Hyderabad',
      mandal: nurseForm.city !== 'Hyderabad' ? nurseForm.mandal.trim() : '',
      village: nurseForm.city !== 'Hyderabad' ? nurseForm.village.trim() : '',
      skills: nurseForm.skills || [],
      pin: nurseForm.pin.trim() || undefined,
      status: nurseForm.status,
      totalLeads: Number(nurseForm.totalLeads) || 0,
      convertedLeads: Number(nurseForm.convertedLeads) || 0,
      patientLeads: Number(nurseForm.patientLeads) || 0,
      patientConverted: Number(nurseForm.patientConverted) || 0,
      nurseLeads: Number(nurseForm.nurseLeads) || 0,
      nurseConverted: Number(nurseForm.nurseConverted) || 0,
      totalReferrals: Number(nurseForm.totalReferrals) || Number(nurseForm.totalLeads) || 0,
      pointsEarned: Number(nurseForm.pointsEarned) || 0,
      rating: Number(nurseForm.rating) || 0,
      avatarUrl: nurseForm.avatarUrl || (editingNurse ? editingNurse.avatarUrl : undefined),
      currentlyWorkingAt: nurseForm.currentlyWorkingAt?.trim() || undefined,
      certificateVerified: isVerifiedNow,
      certificateUrl: nurseForm.certificateUrl?.trim() || (editingNurse ? editingNurse.certificateUrl : undefined),
      referredByNurseId: nurseForm.referredByNurseId.trim() || editingNurse?.referredByNurseId || undefined,
      referredByNurseName: nurseForm.referredByNurseName.trim() || editingNurse?.referredByNurseName || undefined,
      referralCode: editingNurse?.referralCode || generateNurseReferralCode(nurseForm.name, editingNurse ? editingNurse.id : nurseForm.id, cleanPhone),
      readyForHomeVisit: nurseForm.readyForHomeVisit !== false
    };

    setIsSavingNurse(true);
    try {
      if (editingNurse && onUpdateNurseRecord) {
        const changedFields = (Object.keys(nursePayload) as (keyof typeof nursePayload)[]).filter((field) =>
          field !== 'id' && JSON.stringify(nursePayload[field]) !== JSON.stringify(editingNurse[field])
        );
        const updates: Partial<NurseProfile> = Object.fromEntries(changedFields.map((field) => [field, nursePayload[field]]));
        if (changedFields.length > 0) await onUpdateNurseRecord(editingNurse.id, updates);

        const account = appUsers.find((user) => user.id === editingNurse.id) || appUsers.find((user) =>
          user.role === 'nurse' && (
            (user.phone && cleanPhone && normalizePhone10(user.phone) === normalizePhone10(editingNurse.phone)) ||
            (user.email && editingNurse.email && user.email.toLowerCase() === editingNurse.email.toLowerCase())
          )
        );
        if (account && onUpdateAppUser) {
          const pin = nurseForm.pin.trim();
          const pinUpdate = pin && pin !== account.pin ? { pin } : {};
          if (account.id !== editingNurse.id && Object.keys(updates).length > 0) {
            const accountUpdates = {
              ...pinUpdate,
              name: updates.name,
              phone: updates.phone,
              email: updates.email,
              identifier: updates.email?.toLowerCase(),
              designation: updates.qualification,
              serviceArea: updates.serviceArea,
              status: updates.status,
              experienceYears: updates.experienceYears,
              certificateUrl: updates.certificateUrl,
              maritalStatus: updates.maritalStatus,
              city: updates.city,
              district: updates.district,
              mandal: updates.mandal,
              village: updates.village,
              skills: updates.skills
            };
            const changedAccountFields = Object.entries(accountUpdates).filter(([, value]) => value !== undefined);
            if (changedAccountFields.length > 0) await onUpdateAppUser(account.id, Object.fromEntries(changedAccountFields));
          } else if (pinUpdate.pin) {
            await onUpdateAppUser(account.id, pinUpdate);
          }
        }
        showToast(`Nurse ${nursePayload.name} updated in Supabase!`);
      } else if (onCreateNurse) {
        await onCreateNurse({ ...nursePayload, referralEarningsRupees: 0 });
        if (onCreateAppUser) {
          await onCreateAppUser({
            id: nursePayload.id,
            name: nursePayload.name,
            role: 'nurse',
            identifier: nursePayload.email,
            pin: nurseForm.pin.trim() || '',
            phone: cleanPhone,
            email: nursePayload.email,
            designation: nursePayload.qualification,
            serviceArea: nursePayload.serviceArea,
            status: nursePayload.status,
            experienceYears: nursePayload.experienceYears,
            certificateUrl: nursePayload.certificateUrl,
            maritalStatus: nursePayload.maritalStatus,
            city: nursePayload.city,
            district: nursePayload.district,
            mandal: nursePayload.mandal,
            village: nursePayload.village,
            skills: nursePayload.skills
          });
        }
        showToast(`Nurse ${nursePayload.name} registered and live in Supabase!`);
      }
      setIsNurseModalOpen(false);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not save the nurse record. Please try again.', 'error');
    } finally {
      setIsSavingNurse(false);
    }
  };

  const handleDeleteNurseClick = (n: NurseProfile) => {
    setDeleteConfirmTarget({
      itemType: 'Nurse Fleet Record',
      itemId: n.id,
      itemTitle: n.name,
      itemDetails: `Role: ${n.qualification} • Area: ${n.serviceArea} • Phone: ${n.phone}`,
      onConfirm: async () => {
        if (onDeleteNurse) {
          await onDeleteNurse(n.id);
          if (onDeleteAppUser) {
            const u = appUsers.find((x) => x.id === n.id || x.phone === n.phone);
            if (u) await onDeleteAppUser(u.id);
          }
          showToast(`Nurse "${n.name}" removed successfully from Supabase fleet.`);
        }
      }
    });
  };

  const getNurseRoster = useMemo(() => {
    const colleagueLeads = leads.filter((lead) => lead.referralType === 'nurse' || lead.referredNursePhone);
    const buildRoster = () => nurses.map((nurse) => {
      const matchLead = findMatchingLeadForNurse(nurse, colleagueLeads);
      const referrerId = nurse.referredByNurseId || matchLead?.nurseId;
      const refCode = (referrerId || '').toUpperCase();
      const refCodeNoPrefix = refCode.replace(/^XN-?/, '');
      const refPhoneDigits = (referrerId || '').replace(/\D/g, '');

      const refNurse = referrerId ? nurses.find((candidate) => {
        if (candidate.id === referrerId) return true;
        const code = (candidate.referralCode || '').toUpperCase();
        if (refCode && (code === refCode || code.replace(/^XN-?/, '') === refCodeNoPrefix)) return true;
        const phone = (candidate.phone || '').replace(/\D/g, '');
        return Boolean(refPhoneDigits && (phone === refPhoneDigits || (refPhoneDigits.length >= 10 && phone.slice(-10) === refPhoneDigits.slice(-10))));
      }) : undefined;
      const refName = refNurse?.name || nurse.referredByNurseName || matchLead?.nurseName || (referrerId ? `Nurse (${referrerId})` : null);
      const isLeadApproved = matchLead && (matchLead.status === 'Approved' || matchLead.status === 'Converted');

      return {
        nurse,
        refName,
        isReferred: Boolean(referrerId || refName),
        isApproved: isNurseApprovedStatus(nurse.status, nurse.certificateVerified),
        sortApproved: Boolean(nurse.certificateVerified || (nurse.status === 'Active' && isLeadApproved !== false)),
        createdAt: Date.parse(nurse.createdAt || '') || 0
      };
    }).sort((a, b) => Number(a.sortApproved) - Number(b.sortApproved) || b.createdAt - a.createdAt);
    let roster: ReturnType<typeof buildRoster> | undefined;
    return () => roster ??= buildRoster();
  }, [leads, nurses]);

  const nurseRoster = activeTab === 'nurses' ? getNurseRoster() : null;
  const filteredNurses = useMemo(() => {
    if (!nurseRoster) return [];
    const query = nurseSearch.toLowerCase();
    const skill = nurseSkillFilter.toLowerCase();
    return nurseRoster.filter(({ nurse, isReferred }) => {
      const skills = Array.isArray(nurse.skills) ? nurse.skills : [];
      const matchesSearch = !query || [
        nurse.name, nurse.phone, nurse.email, nurse.qualification, nurse.serviceArea, nurse.city,
        nurse.district, nurse.mandal, nurse.village, nurse.maritalStatus, nurse.referredByNurseName,
        nurse.referralCode, ...skills
      ].some((value) => value?.toLowerCase().includes(query));
      if (!matchesSearch) return false;
      const exp = nurse.experienceYears || (parseInt(nurse.experience || '0', 10) || 0);
      const matchesExp = nurseExpFilter === 'all' ||
        (nurseExpFilter === '>10' ? exp >= 10 : nurseExpFilter === '5-10' ? exp >= 5 && exp < 10 : exp < 5);
      const matchesOrigin = nurseOriginFilter === 'all' || (nurseOriginFilter === 'referred' ? isReferred : !isReferred);
      const matchesSkill = nurseSkillFilter === 'all' || skills.some((value) => value.toLowerCase().includes(skill));
      return matchesExp && matchesOrigin && matchesSkill;
    });
  }, [nurseRoster, nurseSearch, nurseExpFilter, nurseOriginFilter, nurseSkillFilter]);
  const nursePage = useAdminTablePage(filteredNurses, JSON.stringify([nurseSearch, nurseExpFilter, nurseOriginFilter, nurseSkillFilter]));

  // --------------------------------------------------------------------------
  // 3. SERVICES CRUD STATE & HANDLERS
  // --------------------------------------------------------------------------
  const [serviceSearch, setServiceSearch] = useState('');
  const [isServiceModalOpen, setIsServiceModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<ServiceItem | null>(null);
  const [serviceForm, setServiceForm] = useState({
    id: '',
    title: '',
    subtitle: '',
    description: '',
    priceNumber: 800,
    multiVisitPrice: 800,
    nightSurcharge: 399,
    prescriptionRequired: true,
    duration: '45 - 60 mins',
    badge: '',
    imageUrl: '',
    thumbnailUrl: '',
    zeroPriceMode: 'both' as 'free' | 'decided' | 'both' | 'custom',
    customZeroPriceLabel: ''
  });
  const [isUploadingServiceImage, setIsUploadingServiceImage] = useState(false);
  const [isUploadingServiceThumbnail, setIsUploadingServiceThumbnail] = useState(false);

  const sortedServices = useMemo(() => {
    if (!Array.isArray(services) || services.length === 0) return services;
    try {
      const savedOrderRaw = localStorage.getItem('xn_services_order');
      if (savedOrderRaw) {
        const orderList: { id: string; order: number }[] = JSON.parse(savedOrderRaw);
        const orderMap = new Map(orderList.map((item) => [item.id, Number(item.order)]));
        return [...services].sort((a, b) => {
          const orderA = orderMap.has(a.id) ? orderMap.get(a.id)! : (a.displayOrder ?? 9999);
          const orderB = orderMap.has(b.id) ? orderMap.get(b.id)! : (b.displayOrder ?? 9999);
          if (orderA !== orderB) return orderA - orderB;
          return (a.displayOrder ?? 9999) - (b.displayOrder ?? 9999);
        });
      }
    } catch { }
    return [...services].sort((a, b) => (a.displayOrder ?? 9999) - (b.displayOrder ?? 9999));
  }, [services]);

  const handleMoveServiceOrder = async (serviceId: string, direction: 'up' | 'down') => {
    const currentIndex = sortedServices.findIndex((s) => s.id === serviceId);
    if (currentIndex === -1) return;
    const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (targetIndex < 0 || targetIndex >= sortedServices.length) return;

    const reordered = [...sortedServices];
    const [moved] = reordered.splice(currentIndex, 1);
    reordered.splice(targetIndex, 0, moved);

    const withOrder = reordered.map((s, idx) => ({ ...s, displayOrder: idx + 1 }));

    try {
      localStorage.setItem('xn_cached_services', JSON.stringify(withOrder));
      const idOrder = withOrder.map((s, idx) => ({ id: s.id, order: idx + 1 }));
      localStorage.setItem('xn_services_order', JSON.stringify(idOrder));
    } catch { }

    if (onReorderServices) {
      await onReorderServices(withOrder);
    }
    showToast(`Updated Procedure Order: "${moved.title}" is now #${targetIndex + 1}`);
  };

  const handleOpenCreateServiceModal = () => {
    setEditingService(null);
    setServiceForm({
      id: 'procedure-' + Math.floor(100 + Math.random() * 900),
      title: '',
      subtitle: '',
      description: '',
      priceNumber: 800,
      multiVisitPrice: 800,
      nightSurcharge: 399,
      prescriptionRequired: true,
      duration: '45 - 60 mins',
      badge: 'Popular',
      imageUrl: '',
      thumbnailUrl: '',
      zeroPriceMode: 'free',
      customZeroPriceLabel: ''
    });
    setIsServiceModalOpen(true);
  };

  const handleOpenEditServiceModal = (s: ServiceItem) => {
    setEditingService(s);
    let mode: 'free' | 'decided' | 'both' | 'custom' = 'both';
    let customLabel = '';
    const label = s.indicativePrice || '';
    if (label.toLowerCase().includes('free / decided') || label.toLowerCase().includes('free or decided')) {
      mode = 'both';
    } else if (label.toLowerCase().startsWith('free')) {
      mode = 'free';
    } else if (label.toLowerCase().includes('decided')) {
      mode = 'decided';
    } else if (label && !label.startsWith('₹')) {
      mode = 'custom';
      customLabel = label.replace(/•\s*₹0/g, '').trim();
    }

    setServiceForm({
      id: s.id,
      title: s.title,
      subtitle: s.subtitle || '',
      description: s.description || '',
      priceNumber: s.priceNumber !== undefined ? s.priceNumber : (s.singleVisitPrice !== undefined ? s.singleVisitPrice : 800),
      multiVisitPrice: s.multiVisitPrice !== undefined ? s.multiVisitPrice : (s.priceNumber !== undefined ? s.priceNumber : 800),
      nightSurcharge: s.nightSurcharge !== undefined ? s.nightSurcharge : 399,
      prescriptionRequired: !!s.prescriptionRequired,
      duration: s.duration || '45 - 60 mins',
      badge: s.badge || '',
      imageUrl: s.imageUrl || '',
      thumbnailUrl: s.thumbnailUrl || '',
      zeroPriceMode: mode,
      customZeroPriceLabel: customLabel
    });
    setIsServiceModalOpen(true);
  };

  const [isUploadingNurseAvatar, setIsUploadingNurseAvatar] = useState(false);

  const handleNurseAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      showToast('Image size exceeds 5MB limit.', 'error');
      return;
    }

    try {
      setIsUploadingNurseAvatar(true);
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => resolve('');
        reader.readAsDataURL(file);
      });

      const cleanFileName = (file.name || 'avatar.jpg').replace(/[^a-zA-Z0-9._-]/g, '_');
      const obj = await uploadToCloudflareStorage({
        fileName: `avatar_${Date.now()}_${cleanFileName}`,
        category: 'images',
        contentType: file.type || 'image/jpeg',
        sizeBytes: file.size,
        dataUrl: dataUrl || undefined,
        metadata: {
          description: `Avatar for Nurse: ${nurseForm.name || 'Unknown'}`
        }
      });

      setNurseForm((prev) => ({ ...prev, avatarUrl: obj.publicUrl }));
      showToast('Nurse avatar uploaded successfully!', 'success');
    } catch (err: any) {
      console.error('Error uploading nurse avatar:', err);
      showToast(err.message || 'Failed to upload nurse avatar', 'error');
    } finally {
      setIsUploadingNurseAvatar(false);
    }
  };

  const handleServiceImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      showToast('Image size exceeds 5MB limit.', 'error');
      return;
    }

    try {
      setIsUploadingServiceImage(true);
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => resolve('');
        reader.readAsDataURL(file);
      });

      const cleanFileName = (file.name || 'service_image.jpg').replace(/[^a-zA-Z0-9._-]/g, '_');
      const obj = await uploadToCloudflareStorage({
        fileName: `service_${Date.now()}_${cleanFileName}`,
        category: 'images',
        contentType: file.type || 'image/jpeg',
        sizeBytes: file.size,
        dataUrl: dataUrl || undefined,
        metadata: {
          description: `Thumbnail for Service: ${serviceForm.title || 'Unknown Service'}`,
        }
      });

      setServiceForm((prev) => ({ ...prev, imageUrl: obj.publicUrl }));
      showToast('Service image uploaded successfully!', 'success');
    } catch (err: any) {
      console.error('Error uploading service image:', err);
      showToast(err.message || 'Failed to upload service image', 'error');
    } finally {
      setIsUploadingServiceImage(false);
    }
  };

  const handleServiceThumbnailUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      showToast('Image size exceeds 5MB limit.', 'error');
      return;
    }

    try {
      setIsUploadingServiceThumbnail(true);
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => resolve('');
        reader.readAsDataURL(file);
      });

      const cleanFileName = (file.name || 'service_thumbnail.jpg').replace(/[^a-zA-Z0-9._-]/g, '_');
      const obj = await uploadToCloudflareStorage({
        fileName: `service_thumb_${Date.now()}_${cleanFileName}`,
        category: 'images',
        contentType: file.type || 'image/jpeg',
        sizeBytes: file.size,
        dataUrl: dataUrl || undefined,
        metadata: {
          description: `Thumbnail for Service: ${serviceForm.title || 'Unknown Service'}`,
        }
      });

      setServiceForm((prev) => ({ ...prev, thumbnailUrl: obj.publicUrl }));
      showToast('Service thumbnail uploaded successfully!', 'success');
    } catch (err: any) {
      console.error('Error uploading service thumbnail:', err);
      showToast(err.message || 'Failed to upload service thumbnail', 'error');
    } finally {
      setIsUploadingServiceThumbnail(false);
    }
  };

  const handleSaveServiceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serviceForm.title.trim()) {
      showToast('Procedure title is required.', 'error');
      return;
    }

    let indicativeStr = `₹${serviceForm.priceNumber} per visit`;
    let pricingTag = '';
    const currentServiceId = (serviceForm.id.trim()
      ? serviceForm.id.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-')
      : (editingService ? editingService.id : serviceForm.title.toLowerCase().replace(/[^a-z0-9-]/g, '-')));
    if (currentServiceId === 'other') {
      indicativeStr = '';
      pricingTag = '';
    } else if (Number(serviceForm.priceNumber) === 0) {
      if (serviceForm.zeroPriceMode === 'free') {
        indicativeStr = 'Free • ₹0';
        pricingTag = 'Free';
      } else if (serviceForm.zeroPriceMode === 'decided') {
        indicativeStr = 'To Be Decided at Service • ₹0';
        pricingTag = 'To Be Decided at Service';
      } else if (serviceForm.zeroPriceMode === 'custom') {
        const customTxt = serviceForm.customZeroPriceLabel.trim() || 'Custom Pricing';
        indicativeStr = `${customTxt} • ₹0`;
        pricingTag = customTxt;
      } else {
        indicativeStr = 'Free / Decided at service • ₹0';
        pricingTag = 'Free / Decided at service';
      }
    }

    const baseDesc = serviceForm.description.replace(/\s*<!--pricing:[^>]+-->/g, '').trim();
    const finalDesc = pricingTag ? `${baseDesc} <!--pricing:${pricingTag}-->` : baseDesc;

    const servicePayload: ServiceItem = {
      id: currentServiceId as ServiceId,
      title: serviceForm.title.trim(),
      subtitle: serviceForm.subtitle.trim(),
      description: finalDesc,
      indicativePrice: indicativeStr,
      priceNumber: Number(serviceForm.priceNumber),
      singleVisitPrice: Number(serviceForm.priceNumber),
      multiVisitPrice: Number(serviceForm.priceNumber),
      nightSurcharge: Number(serviceForm.nightSurcharge),
      prescriptionRequired: serviceForm.prescriptionRequired,
      duration: serviceForm.duration.trim(),
      features: ['Doorstep clinical service across Hyderabad', 'Certified & background-verified RN attending'],
      icon: 'Activity',
      badge: serviceForm.badge.trim() || undefined,
      imageUrl: serviceForm.imageUrl.trim() || undefined,
      thumbnailUrl: serviceForm.thumbnailUrl?.trim() || undefined,
      procedureSteps: ['Aseptic preparation & equipment check', 'Clinical execution by RN'],
      equipmentProvided: ['Sterile gloves', 'Clinical disinfectant swab']
    };

    if (editingService && onUpdateService) {
      await onUpdateService(editingService.id, servicePayload);
      showToast(`Procedure "${servicePayload.title}" updated in Supabase!`);
    } else if (onCreateService) {
      await onCreateService(servicePayload);
      showToast(`Procedure "${servicePayload.title}" created in Supabase!`);
    }
    setIsServiceModalOpen(false);
  };

  const handleDeleteServiceClick = (s: ServiceItem) => {
    setDeleteConfirmTarget({
      itemType: 'Clinical Procedure',
      itemId: s.id,
      itemTitle: s.title,
      itemDetails: `Single Visit: ₹${s.priceNumber} • Duration: ${s.duration || 'N/A'} • ID: ${s.id}`,
      onConfirm: async () => {
        if (onDeleteService) {
          await onDeleteService(s.id);
          showToast(`Procedure "${s.title}" deleted from Supabase catalog.`);
        }
      }
    });
  };

  const filteredServices = sortedServices.filter((s) => {
    return (
      s.title.toLowerCase().includes(serviceSearch.toLowerCase()) ||
      s.id.toLowerCase().includes(serviceSearch.toLowerCase()) ||
      (s.description && s.description.toLowerCase().includes(serviceSearch.toLowerCase()))
    );
  });

  // --------------------------------------------------------------------------
  // 4. LEADS CRUD STATE & HANDLERS
  // --------------------------------------------------------------------------
  const [leadSearch, setLeadSearch] = useState('');
  const [leadStatusFilter, setLeadStatusFilter] = useState<string>('all');
  const [leadTypeFilter, setLeadTypeFilter] = useState<string>('all');
  const [isLeadModalOpen, setIsLeadModalOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<NurseLead | null>(null);
  const [leadForm, setLeadForm] = useState({
    id: '',
    patientName: '',
    patientPhone: '',
    serviceId: 'saline-infusion' as ServiceId,
    customProcedure: '',
    area: 'LB Nagar' as HyderabadArea,
    nurseId: nurses[0]?.id || '',
    status: 'Pending Approval' as NurseLead['status'],
    leadValueRupees: 800,
    pointsAwarded: 50,
    billedAmount: 0,
    notes: '',
    rejectionReason: ''
  });

  const handleOpenCreateLeadModal = () => {
    setEditingLead(null);
    setLeadForm({
      id: 'LD-' + Math.floor(1000 + Math.random() * 9000),
      patientName: '',
      patientPhone: '',
      serviceId: (services[0]?.id as ServiceId) || 'saline-infusion',
      customProcedure: '',
      area: 'LB Nagar',
      nurseId: nurses[0]?.id || '',
      status: 'Pending Approval',
      leadValueRupees: 800,
      pointsAwarded: 50,
      billedAmount: 0,
      notes: '',
      rejectionReason: ''
    });
    setIsLeadModalOpen(true);
  };

  const handleOpenEditLeadModal = (l: NurseLead) => {
    setEditingLead(l);
    setLeadForm({
      id: l.id,
      patientName: l.patientName || l.referredNurseName || '',
      patientPhone: l.patientPhone || l.referredNursePhone || '',
      serviceId: l.serviceId || 'saline-infusion',
      customProcedure: l.notes?.replace(/^Procedure:\s*/i, '') || '',
      area: (l.area as HyderabadArea) || 'LB Nagar',
      nurseId: l.nurseId || 'nurse-101',
      status: l.status,
      leadValueRupees: l.leadValueRupees || 0,
      pointsAwarded: l.pointsAwarded || 50,
      billedAmount: l.billedAmount || 0,
      notes: l.notes || '',
      rejectionReason: l.rejectionReason || ''
    });
    setIsLeadModalOpen(true);
  };

  const handleSaveLeadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadForm.patientName.trim() || !leadForm.patientPhone.trim()) {
      showToast('Patient name and phone are required.', 'error');
      return;
    }
    const partnerUser = appUsers.find(u => u.id === editingLead?.partnerId || u.id === leadForm.nurseId || (editingLead?.nursePhone && u.phone === editingLead.nursePhone));
    const effectiveCommissionPct = partnerUser?.commissionPercent ?? editingLead?.partnerCommissionPercent ?? 0;
    const computedCommission = Math.round((Number(leadForm.billedAmount) || 0) * (effectiveCommissionPct / 100));

    const leadPayload: NurseLead = {
      id: editingLead ? editingLead.id : leadForm.id,
      nurseId: leadForm.nurseId,
      partnerId: editingLead?.partnerId || (partnerUser?.role === 'doctor' ? partnerUser.id : undefined),
      partnerCommissionPercent: effectiveCommissionPct,
      billedAmount: Number(leadForm.billedAmount) || 0,
      referralCommissionRupees: computedCommission || editingLead?.referralCommissionRupees,
      patientName: leadForm.patientName.trim(),
      patientPhone: leadForm.patientPhone.trim(),
      serviceId: leadForm.serviceId,
      area: leadForm.area,
      submittedAt: editingLead ? editingLead.submittedAt : new Date().toISOString(),
      status: leadForm.status,
      leadValueRupees: Number(leadForm.leadValueRupees),
      pointsAwarded: Number(leadForm.pointsAwarded),
      notes: leadForm.notes.trim() || undefined,
      rejectionReason: leadForm.rejectionReason.trim() || undefined
    };

    if (editingLead && onUpdateLead) {
      await onUpdateLead(editingLead.id, leadPayload);
      showToast(`Lead ${leadPayload.id} updated in Supabase!`);
    } else if (onCreateLead) {
      await onCreateLead(leadPayload);
      showToast(`Lead ${leadPayload.id} created in Supabase!`);
    }
    setIsLeadModalOpen(false);
  };

  const handleDeleteLeadClick = (l: NurseLead) => {
    setDeleteConfirmTarget({
      itemType: 'Nurse Lead',
      itemId: l.id,
      itemTitle: `${l.patientName} (${l.id})`,
      itemDetails: `Service: ${l.serviceId} • Phone: ${l.patientPhone} • Area: ${l.area}`,
      onConfirm: async () => {
        if (onDeleteLead) {
          await onDeleteLead(l.id);
          showToast(`Lead #${l.id} deleted successfully from Supabase.`);
        }
      }
    });
  };

  // Admin Lead Rewards & Approval Decision Modal State
  const [approvalModalLead, setApprovalModalLead] = useState<NurseLead | null>(null);
  const [approvalPoints, setApprovalPoints] = useState<number>(50);
  const [approvalReferralRupees, setApprovalReferralRupees] = useState<number>(80);
  const [approvalNotes, setApprovalNotes] = useState<string>('');
  const [approvalAssignNurseId, setApprovalAssignNurseId] = useState<string>('');
  const [isRejectConfirmOpen, setIsRejectConfirmOpen] = useState<boolean>(false);
  const [rejectReason, setRejectReason] = useState<string>('');
  const [isProcessingApproval, setIsProcessingApproval] = useState<boolean>(false);

  const handleOpenApproveModal = (lead: NurseLead) => {
    setApprovalModalLead(lead);
    setApprovalAssignNurseId(lead.assignedNurseId || '');

    const partnerIdSet = new Set(doctorsList.map((d) => d.id));
    const partnerPhoneSet = new Set(doctorsList.map((d) => (d.phone || '').replace(/\D/g, '')).filter(Boolean));
    const isPartner = Boolean(
      lead.partnerId ||
      (lead.nurseId && partnerIdSet.has(lead.nurseId)) ||
      (lead.nursePhone && partnerPhoneSet.has(lead.nursePhone.replace(/\D/g, ''))) ||
      (lead.nurseName && (lead.nurseName.toLowerCase().includes('partner') || lead.nurseName.toLowerCase().includes('doctor')))
    );
    const partnerUser = isPartner
      ? doctorsList.find(d => d.id === lead.partnerId || (lead.nurseId && d.id === lead.nurseId) || (d.phone && lead.nursePhone && d.phone.replace(/\D/g, '') === lead.nursePhone.replace(/\D/g, '')))
      : null;
    const commPct = isPartner
      ? ((partnerUser && partnerUser.commissionPercent !== undefined) ? Number(partnerUser.commissionPercent) : (Number(lead.partnerCommissionPercent) || 0))
      : 10;

    // Calculate commission: use partner commission rate (e.g. 30%) if partner lead, or 10% for nurses
    let defaultRupees = 50; // Default 50 for nurse referrals
    if (lead.referralType !== 'nurse' && !lead.referredNursePhone) {
      const procedure = services.find(s => s.id === lead.serviceId);
      const fee = Number(lead.billedAmount) || Number(lead.leadValueRupees) || (procedure?.priceNumber || 0);
      defaultRupees = Number(lead.referralCommissionRupees) > 0 ? Number(lead.referralCommissionRupees) : Math.round((fee * commPct) / 100);
    }

    setApprovalPoints(isPartner ? 0 : 50);
    setApprovalReferralRupees(defaultRupees);
    setApprovalNotes(lead.adminNotes || (isPartner
      ? `Approved Partner Referral for ${partnerUser?.name || 'Partner'} (${commPct}% Commission: ₹${defaultRupees}).`
      : `Approved by Office (+50 points credited, ₹${defaultRupees} 10% commission).`
    ));
    setRejectReason('');
    setIsRejectConfirmOpen(false);
  };

  const handleConfirmApproval = async () => {
    if (!approvalModalLead || !onApproveLead) return;
    setIsProcessingApproval(true);
    try {
      const isPatient = approvalModalLead.referralType !== 'nurse' && !approvalModalLead.referredNursePhone;
      if (!isPatient) {
        const matchingNurse = findMatchingNurseForLead(approvalModalLead, nurses);
        if (matchingNurse && !matchingNurse.certificateVerified && onUpdateNurseRecord) {
          await onUpdateNurseRecord(matchingNurse.id, { certificateVerified: true, status: 'Active' });
        }
      }

      const createdBookingId = await onApproveLead(
        approvalModalLead.id,
        approvalPoints,
        approvalReferralRupees,
        approvalNotes,
        isPatient ? (approvalAssignNurseId || undefined) : undefined
      );

      const referringNurse = nurses.find((n) => n.id === approvalModalLead.nurseId);
      const assignedNurse = approvalAssignNurseId ? nurses.find(n => n.id === approvalAssignNurseId) : null;

      if (isPatient) {
        if (assignedNurse) {
          showToast(`✓ Patient Referral approved & assigned to ${assignedNurse.name}! 50 points + ₹${approvalReferralRupees} will credit to ${referringNurse?.name || 'Nurse'} once visit is done.`);
        } else {
          showToast(`✓ Patient Referral approved & booking queued in Assign Nurses! 50 points + ₹${approvalReferralRupees} credited upon visit completion.`);
        }
        setApprovalModalLead(null);
        setActiveTab('routing');

        // If unassigned, automatically open the nurse search assign dialog for this booking
        setTimeout(() => {
          const targetB = bookings.find(b =>
            (createdBookingId && b.id === createdBookingId) ||
            (approvalModalLead.patientPhone && b.patientPhone === approvalModalLead.patientPhone) ||
            (approvalModalLead.patientName && b.patientName && b.patientName.toLowerCase() === approvalModalLead.patientName.toLowerCase())
          );
          if (targetB && targetB.status === 'Pending') {
            setSearchAssignBooking(targetB);
            setNurseSearchQuery('');
            setNurseSearchFilterArea(targetB.area || 'all');
          }
        }, 120);
      } else {
        showToast(`Nurse Referral ${approvalModalLead.id} approved! Credited +${approvalPoints} points and ₹${approvalReferralRupees} to ${referringNurse?.name || 'Nurse'}.`);
        setApprovalModalLead(null);
      }
    } catch {
      showToast('Error approving referral in Supabase', 'error');
    } finally {
      setIsProcessingApproval(false);
    }
  };

  const assignOrder = async (bookingId: string, nurseId: string, reason: string) => {
    try { await onAssignOrder(bookingId, nurseId, reason); return true; }
    catch (error) { showToast(error instanceof Error ? error.message : 'Assignment failed.', 'error'); return false; }
  };

  const handleQuickAssignLead = async (lead: NurseLead) => {
    if (!getReferralVisitState(lead, bookings).canAssign) {
      showToast('This visit is already assigned or closed. Review its booking for details.');
      return;
    }
    setIsProcessingApproval(true);
    try {
      let bId: string | undefined = undefined;
      if (onApproveLead && (lead.status === 'Pending Approval' || lead.status === 'Submitted')) {
        const procedure = services.find(s => s.id === lead.serviceId);
        const fee = Number(lead.leadValueRupees) || (procedure?.priceNumber || 0);
        const comm = Math.round(fee * 0.10);
        bId = (await onApproveLead(lead.id, 50, comm, 'Approved for direct dispatch')) as any;
      }
      setActiveTab('routing');
      setTimeout(() => {
        const cleanLeadPhone = (lead.patientPhone || '').replace(/\D/g, '');
        const targetB = bookings.find(b =>
          (bId && b.id === bId) ||
          (cleanLeadPhone && b.patientPhone && b.patientPhone.replace(/\D/g, '') === cleanLeadPhone) ||
          (lead.patientName && b.patientName && b.patientName.toLowerCase() === lead.patientName.toLowerCase())
        );
        if (targetB) {
          setSearchAssignBooking(targetB);
          setNurseSearchQuery('');
          setNurseSearchFilterArea(targetB.area || 'all');
        }
      }, 120);
    } catch {
      showToast('Error routing lead to Assign Nurses', 'error');
    } finally {
      setIsProcessingApproval(false);
    }
  };

  const handleConfirmReject = async () => {
    if (!approvalModalLead || !onRejectLead) return;
    setIsProcessingApproval(true);
    try {
      await onRejectLead(approvalModalLead.id, rejectReason || 'Rejected by Admin review');
      showToast(`Lead ${approvalModalLead.id} marked as Rejected.`);
      setApprovalModalLead(null);
      setIsRejectConfirmOpen(false);
    } catch {
      showToast('Error rejecting lead', 'error');
    } finally {
      setIsProcessingApproval(false);
    }
  };

  const isPartnerReferral = useMemo(() => {
    const partnerIds = new Set(doctorsList.map((doctor) => doctor.id));
    const partnerPhones = new Set(doctorsList.map((doctor) => (doctor.phone || '').replace(/\D/g, '')).filter(Boolean));
    return (lead: NurseLead) => Boolean(
      lead.partnerId ||
      (lead.nurseId && partnerIds.has(lead.nurseId)) ||
      (lead.referredNursePhone && partnerPhones.has(lead.referredNursePhone.replace(/\D/g, ''))) ||
      (lead.nursePhone && partnerPhones.has(lead.nursePhone.replace(/\D/g, ''))) ||
      (lead.nurseName && (lead.nurseName.toLowerCase().includes('partner') || lead.nurseName.toLowerCase().includes('doctor')))
    );
  }, [doctorsList]);
  const nursesById = useMemo(() => new Map(nurses.map((nurse) => [nurse.id, nurse])), [nurses]);
  const showReferrals = activeTab === 'leads';
  const filteredLeads = useMemo(() => {
    if (!showReferrals) return [];
    const query = leadSearch.toLowerCase().trim();
    return leads.filter((lead) => {
      if (leadStatusFilter !== 'all' && lead.status !== leadStatusFilter) return false;
      if (query) {
        const referrer = nursesById.get(lead.nurseId ?? '');
        const values = [lead.patientName || lead.referredNurseName, lead.patientPhone || lead.referredNursePhone,
          lead.id, referrer?.name || lead.nurseId, lead.area];
        if (!values.some((value) => value?.toLowerCase().includes(query))) return false;
      }
      if (leadTypeFilter === 'all') return true;

      const nurseReferral = lead.referralType === 'nurse' || Boolean(lead.referredNursePhone);
      if (leadTypeFilter === 'nurse') return nurseReferral;
      if (leadTypeFilter === 'nurse-converted') return nurseReferral && (lead.status === 'Approved' || lead.status === 'Converted');
      const partnerReferral = isPartnerReferral(lead);
      if (leadTypeFilter === 'partner') return partnerReferral;
      const patientReferral = !nurseReferral && !partnerReferral;
      if (leadTypeFilter === 'patient') return patientReferral;
      if (leadTypeFilter === 'patient-converted' && !patientReferral) return false;
      if (lead.status === 'Converted') return true;
      if (nurseReferral) return lead.status === 'Approved';
      return bookings.some((booking) => booking.status === 'Completed' && (
        (booking.referringNurseId && booking.referringNurseId === lead.nurseId &&
          (booking.patientPhone === lead.patientPhone || booking.patientName === lead.patientName)) ||
        (lead.patientPhone && booking.patientPhone === lead.patientPhone)
      ));
    });
  }, [showReferrals, leadSearch, leadStatusFilter, leadTypeFilter, leads, bookings, nursesById, isPartnerReferral]);
  const referralsPage = useAdminTablePage(filteredLeads, JSON.stringify([leadSearch, leadStatusFilter, leadTypeFilter]));

  // --------------------------------------------------------------------------
  // 5. DOCTOR CONSULTATIONS CRUD STATE & HANDLERS
  // --------------------------------------------------------------------------
  const [consultSearch, setConsultSearch] = useState('');
  const [consultStatusFilter, setConsultStatusFilter] = useState<string>('all');
  const [isConsultModalOpen, setIsConsultModalOpen] = useState(false);
  const [editingConsult, setEditingConsult] = useState<DoctorConsultation | null>(null);
  const [consultForm, setConsultForm] = useState({
    id: '',
    patientName: '',
    patientAge: '',
    patientPhone: '',
    symptoms: '',
    area: 'Gachibowli' as HyderabadArea,
    status: 'Awaiting Call' as 'Awaiting Call' | 'In Call' | 'Prescription Issued' | 'Completed' | 'Rejected',
    prescriptionIssued: false,
    prescriptionText: '',
    recommendedService: 'saline-infusion' as ServiceId,
    doctorName: ''
  });

  const handleOpenCreateConsultModal = () => {
    setEditingConsult(null);
    setConsultForm({
      id: 'DOC-REQ-' + Math.floor(100 + Math.random() * 900),
      patientName: '',
      patientAge: '',
      patientPhone: '',
      symptoms: '',
      area: 'Gachibowli',
      status: 'Awaiting Call',
      prescriptionIssued: false,
      prescriptionText: '',
      recommendedService: 'saline-infusion',
      doctorName: ''
    });
    setIsConsultModalOpen(true);
  };

  const handleOpenEditConsultModal = (c: DoctorConsultation) => {
    setEditingConsult(c);
    setConsultForm({
      id: c.id,
      patientName: c.patientName,
      patientAge: c.patientAge == null ? '' : String(c.patientAge),
      patientPhone: c.patientPhone,
      symptoms: c.symptoms,
      area: c.area,
      status: c.status,
      prescriptionIssued: !!c.prescriptionIssued,
      prescriptionText: c.prescriptionText || '',
      recommendedService: c.recommendedService || 'saline-infusion',
      doctorName: c.doctorName || ''
    });
    setIsConsultModalOpen(true);
  };

  const handleSaveConsultSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consultForm.patientName.trim() || !consultForm.patientPhone.trim() || !consultForm.symptoms.trim()) {
      showToast('Patient name, phone, and symptoms are required.', 'error');
      return;
    }
    const consultPayload: DoctorConsultation = {
      id: editingConsult ? editingConsult.id : consultForm.id,
      patientName: consultForm.patientName.trim(),
      patientAge: consultForm.patientAge ? Number(consultForm.patientAge) : undefined,
      patientPhone: consultForm.patientPhone.trim(),
      symptoms: consultForm.symptoms.trim(),
      area: consultForm.area as HyderabadArea,
      requestedAt: editingConsult ? editingConsult.requestedAt : new Date().toISOString(),
      status: consultForm.status as 'Awaiting Call' | 'In Call' | 'Prescription Issued' | 'Completed',
      prescriptionIssued: consultForm.prescriptionIssued,
      prescriptionText: consultForm.prescriptionText.trim(),
      recommendedService: consultForm.recommendedService as ServiceId,
      doctorName: consultForm.doctorName ? consultForm.doctorName.trim() : undefined
    };

    if (editingConsult && onUpdateConsultation) {
      await onUpdateConsultation(editingConsult.id, consultPayload);
      showToast(`Consultation ${consultPayload.id} updated in Supabase!`);
    } else if (onCreateConsultation) {
      await onCreateConsultation(consultPayload);
      showToast(`Consultation ${consultPayload.id} created in Supabase!`);
    }
    setIsConsultModalOpen(false);
  };

  const handleDeleteConsultClick = (c: DoctorConsultation) => {
    setDeleteConfirmTarget({
      itemType: 'Doctor Consultation Request',
      itemId: c.id,
      itemTitle: `${c.patientName} (${c.id})`,
      itemDetails: `Patient Age: ${c.patientAge || 'N/A'} • Symptoms: ${c.symptoms || 'General'} • Phone: ${c.patientPhone}`,
      onConfirm: async () => {
        if (onDeleteConsultation) {
          await onDeleteConsultation(c.id);
          showToast(`Doctor request #${c.id} deleted successfully from Supabase.`);
        }
      }
    });
  };

  const filteredConsults = useMemo(() => consultations.filter((c) => {
    const matchesSearch =
      c.patientName.toLowerCase().includes(consultSearch.toLowerCase()) ||
      c.patientPhone.includes(consultSearch) ||
      c.symptoms.toLowerCase().includes(consultSearch.toLowerCase()) ||
      c.area.toLowerCase().includes(consultSearch.toLowerCase());
    const matchesStatus = consultStatusFilter === 'all' ? true : c.status === consultStatusFilter;
    return matchesSearch && matchesStatus;
  }), [consultations, consultSearch, consultStatusFilter]);
  const consultationsPage = useAdminTablePage(filteredConsults, JSON.stringify([consultSearch, consultStatusFilter]));

  // --------------------------------------------------------------------------
  // 6. APP USERS & CREDENTIALS CRUD STATE & HANDLERS
  // --------------------------------------------------------------------------
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AppUser | null>(null);
  const [userForm, setUserForm] = useState({
    id: '',
    name: '',
    role: 'nurse' as 'admin' | 'doctor' | 'nurse' | 'patient',
    identifier: '',
    pin: '',
    phone: '',
    email: '',
    designation: '',
    serviceArea: 'Hyderabad',
    status: 'Active' as 'Active' | 'Pending Verification' | 'Rejected',
    commissionPercent: 10
  });

  const handleOpenCreateUserModal = () => {
    setEditingUser(null);
    setUserForm({
      id: 'user-' + Math.floor(100 + Math.random() * 900),
      name: '',
      role: 'nurse',
      identifier: '',
      pin: '',
      phone: '',
      email: '',
      designation: 'Registered Nurse',
      serviceArea: 'Hyderabad',
      status: 'Active',
      commissionPercent: 10
    });
    setIsUserModalOpen(true);
  };

  const handleOpenEditUserModal = (u: AppUser) => {
    setEditingUser(u);
    setUserForm({
      id: u.id,
      name: u.name,
      role: u.role,
      identifier: u.identifier || u.email || u.phone || '',
      pin: u.pin,
      phone: u.phone || '',
      email: u.email || '',
      designation: cleanUserDesignation(u.designation) || '',
      serviceArea: u.serviceArea || 'Hyderabad Multi-Zone',
      status: parseUserStatus(u),
      commissionPercent: u.commissionPercent !== undefined ? u.commissionPercent : 10
    });
    setIsUserModalOpen(true);
  };

  const handleSaveUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userForm.name.trim() || !userForm.pin.trim()) {
      showToast('Name and 4-digit PIN are required.', 'error');
      return;
    }
    if (!/^\d{4}$/.test(userForm.pin.trim())) {
      showToast('PIN must be exactly 4 digits (0-9).', 'error');
      return;
    }
    const cleanDes = cleanUserDesignation(userForm.designation.trim());
    const finalDesignation = userForm.role === 'doctor'
      ? (userForm.status === 'Active' ? `[ACTIVE] ${cleanDes}` : userForm.status === 'Rejected' ? `[REJECTED] ${cleanDes}` : `[PENDING_VERIFICATION] ${cleanDes}`).trim()
      : cleanDes;

    const userPayload: AppUser = {
      id: editingUser ? editingUser.id : userForm.id,
      name: userForm.name.trim(),
      role: userForm.role,
      identifier: userForm.identifier.trim() || userForm.email.trim() || userForm.phone.trim(),
      pin: userForm.pin.trim(),
      phone: userForm.phone.trim(),
      email: userForm.email.trim(),
      designation: finalDesignation,
      serviceArea: userForm.serviceArea.trim() as any,
      status: userForm.status,
      commissionPercent: userForm.role === 'doctor' ? (Number(userForm.commissionPercent) || 0) : undefined
    };

    if (editingUser && onUpdateAppUser) {
      await onUpdateAppUser(editingUser.id, userPayload);
      showToast(`User ${userPayload.name} credentials updated in Supabase!`);
    } else if (onCreateAppUser) {
      await onCreateAppUser(userPayload);
      showToast(`User ${userPayload.name} created in Supabase!`);
    }
    setIsUserModalOpen(false);
  };

  const handleDeleteUserClick = (u: AppUser) => {
    setDeleteConfirmTarget({
      itemType: 'Staff User Account',
      itemId: u.id,
      itemTitle: `${u.name} (${u.role.toUpperCase()})`,
      itemDetails: `Login ID: ${u.identifier} • Phone: ${u.phone || 'N/A'} • Area: ${u.serviceArea || 'N/A'}`,
      onConfirm: async () => {
        if (onDeleteAppUser) {
          await onDeleteAppUser(u.id);
          showToast(`Staff credentials for "${u.name}" deleted from Supabase.`);
        }
      }
    });
  };

  return (
    <div className="panel-container container xn-portal admin-workspace">
      {/* Admin Panel Header */}
      <div className="panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
          <img
            src="/images/Xpressnurse Healthcare Logo.png"
            alt="Xpress Nurse"
            className="panel-header-logo"
          />
          <div>
            <h2 style={{ fontSize: '1.4rem', color: 'var(--primary-navy-900)', fontWeight: 800, margin: 0 }}>
              Care desk
            </h2>
            <p style={{ fontSize: '0.82rem', color: 'var(--neutral-600)', margin: '0.15rem 0 0' }}>
              Manage bookings, nurses, referrals and partners.
            </p>
          </div>
        </div>

        <div className="panel-header-buttons" role="group" aria-label="Admin tools">
          <button
            className={`btn btn-sm ${activeTab === 'routing' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => openTab('routing')}
          >
            <Shuffle size={14} />
            <span>Assign Nurses {pendingBookings.length > 0 ? `(${pendingBookings.length})` : ''}</span>
          </button>
          <button
            className={`btn btn-sm ${activeTab === 'bookings' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => openTab('bookings')}
          >
            <Calendar size={14} />
            <span>Bookings ({bookings.length})</span>
          </button>
          <button
            className={`btn btn-sm ${activeTab === 'nurses' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => openTab('nurses')}
          >
            <Users size={14} />
            <span>Nurses ({nurses.length})</span>
          </button>
          <button
            className={`btn btn-sm ${activeTab === 'leads' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => openTab('leads')}
          >
            <Award size={14} />
            <span>Referrals (50 pts) {leads.filter(l => l.status === 'Pending Approval').length > 0 ? `(${leads.filter(l => l.status === 'Pending Approval').length})` : ''}</span>
          </button>
          <button
            className={`btn btn-sm ${activeTab === 'consultations' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => openTab('consultations')}
          >
            <Users size={14} />
            <span>Others / Partners ({doctorsList.length})</span>
            {pendingDoctorsCount > 0 && (
              <span style={{
                background: '#D97706',
                color: '#FFF',
                fontSize: '0.68rem',
                fontWeight: 700,
                padding: '1px 6px',
                borderRadius: 9999,
                marginLeft: '0.25rem'
              }}>
                ⏳ {pendingDoctorsCount} Partner
              </span>
            )}
            {pendingPartnerLeadsCount > 0 && (
              <span style={{
                background: '#2563EB',
                color: '#FFF',
                fontSize: '0.68rem',
                fontWeight: 700,
                padding: '1px 6px',
                borderRadius: 9999,
                marginLeft: '0.25rem'
              }}>
                ⭐ {pendingPartnerLeadsCount} Leads
              </span>
            )}
          </button>
          <button
            className={`btn btn-sm ${activeTab === 'services' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => openTab('services')}
          >
            <Layers size={14} />
            <span>Price List ({services.length})</span>
          </button>
          <button
            className={`btn btn-sm ${activeTab === 'coupons' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => openTab('coupons')}
          >
            <Tag size={14} />
            <span>Coupons ({coupons.length})</span>
          </button>
          <button
            className={`btn btn-sm ${activeTab === 'credentials' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => openTab('credentials')}
          >
            <KeyRound size={14} />
            <span>Staff Credentials ({appUsers.length})</span>
            {pendingDoctorsCount > 0 && (
              <span style={{
                background: '#D97706',
                color: '#FFF',
                fontSize: '0.68rem',
                fontWeight: 700,
                padding: '1px 6px',
                borderRadius: 9999,
                marginLeft: '0.25rem'
              }}>
                ⏳ {pendingDoctorsCount} Pending Doc
              </span>
            )}
          </button>
          <button
            className={`btn btn-sm ${activeTab === 'storage' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => {
              const synced = syncDatabaseRecordsToStorage(bookings, nurses, getCloudflareObjects());
              setStorageObjects(synced);
              openTab('storage');
            }}
          >
            <Cloud size={14} />
            <span>Bills & Files ({storageObjects.length})</span>
          </button>

          {onRefreshData && (
            <button
              type="button"
              className="btn btn-sm btn-outline"
              disabled={isRefreshingDb}
              onClick={async () => {
                setIsRefreshingDb(true);
                try {
                  await onRefreshData();
                  showToast('All fleet, bookings, referrals and consults synchronized with Supabase!');
                } catch {
                  showToast('Failed to refresh data', 'error');
                } finally {
                  setIsRefreshingDb(false);
                }
              }}
              style={{
                borderColor: '#BAE6FD',
                color: '#0284C7',
                background: '#F0F9FF',
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                marginLeft: 'auto'
              }}
              title="Force resync and refresh all data live from Supabase"
            >
              <RefreshCw size={14} className={isRefreshingDb ? 'spin' : ''} />
              <span>{isRefreshingDb ? 'Syncing...' : 'Sync DB'}</span>
            </button>
          )}

          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={async () => {
              try {
                sessionStorage.removeItem('xn_auth_user');
                sessionStorage.removeItem('xn_auth_user_admin');
                localStorage.removeItem('xn_auth_user_admin');
                const legacy = localStorage.getItem('xn_auth_user');
                if (legacy && legacy.includes('"role":"admin"')) {
                  localStorage.removeItem('xn_auth_user');
                }
                await supabase.auth.signOut({ scope: 'local' });
                window.location.href = '/login?portal=admin';
              } catch { }
            }}
            style={{
              color: '#EF4444',
              borderColor: '#FECDD3',
              background: '#FFF1F2',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              marginLeft: onRefreshData ? undefined : 'auto'
            }}
            title="Sign out of Admin Operations"
          >
            <LogOut size={14} />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {/* Real-time DB Operation Toast Banner */}
      {dbToast && (
        <div
          role="alert"
          aria-live="assertive"
          style={{
            position: 'fixed',
            top: 28,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 9999999,
            background: dbToast.type === 'success' ? '#047857' : '#B91C1C',
            border: `2px solid ${dbToast.type === 'success' ? '#6EE7B7' : '#FCA5A5'}`,
            borderRadius: 14,
            padding: '1rem 1.6rem',
            color: '#FFFFFF',
            fontWeight: 700,
            fontSize: '1rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem',
            boxShadow: '0 20px 35px -5px rgba(0,0,0,0.35), 0 10px 10px -5px rgba(0,0,0,0.2)',
            maxWidth: '90vw'
          }}
        >
          {dbToast.type === 'success' ? <CheckCircle size={22} style={{ color: '#A7F3D0', flexShrink: 0 }} /> : <AlertCircle size={22} style={{ color: '#FECACA', flexShrink: 0 }} />}
          <span style={{ lineHeight: 1.4 }}>{dbToast.message}</span>
          <button
            onClick={() => setDbToast(null)}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#FFFFFF',
              cursor: 'pointer',
              marginLeft: '0.75rem',
              display: 'flex',
              alignItems: 'center',
              padding: '0.2rem',
              borderRadius: '4px'
            }}
            title="Dismiss"
          >
            <X size={18} />
          </button>
        </div>
      )}

      {/* SMART ROUTING ENGINE (SECTION 6 BLUEPRINT) */}
      {activeTab === 'routing' && (
        <div>
          {/* Pending Dispatches Table with One-Click Routing & Bulk Deletion */}
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Pending Unassigned Bookings ({pendingBookings.length})</h3>
                <p style={{ fontSize: '0.8rem', color: 'var(--neutral-500)', margin: 0 }}>
                  New doorstep clinical orders awaiting dispatch
                </p>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                {pendingBookings.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchAssignBooking(pendingBookings[0]);
                      setNurseSearchQuery('');
                      setNurseSearchFilterArea(pendingBookings[0].area || 'all');
                    }}
                    className="btn btn-outline btn-sm"
                    style={{ borderColor: '#0284C7', color: '#0284C7', background: '#F0F9FF', fontWeight: 700, gap: '0.35rem' }}
                  >
                    <Search size={14} />
                    <span>Search Nurse & Assign</span>
                  </button>
                )}
                <button onClick={onAutoRouteAll} className="btn btn-danger btn-sm">
                  <Shuffle size={14} />
                  <span>⚡ Auto-Assign All Waiting Bookings</span>
                </button>
              </div>
            </div>

            {pendingBookings.length > 0 && (
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.75rem',
                  padding: '0.65rem 1rem',
                  background: selectedRoutingBookingIds.size > 0 ? '#FEF2F2' : '#F8FAFC',
                  border: selectedRoutingBookingIds.size > 0 ? '1px solid #FECDD3' : '1px solid #E2E8F0',
                  borderRadius: '10px',
                  marginBottom: '0.85rem',
                  transition: 'all 0.2s ease'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600, color: '#334155' }}>
                    <input
                      type="checkbox"
                      checked={pendingBookings.length > 0 && pendingBookings.every((b) => selectedRoutingBookingIds.has(b.id))}
                      onChange={() => toggleSelectAll(pendingBookings.map((b) => b.id), selectedRoutingBookingIds, setSelectedRoutingBookingIds)}
                      style={{ width: '16px', height: '16px', cursor: 'pointer', accentColor: '#DC2626' }}
                    />
                    <span>Select All ({pendingBookings.length})</span>
                  </label>
                  <span style={{ fontSize: '0.82rem', color: '#64748B' }}>
                    | Selected: <strong style={{ color: selectedRoutingBookingIds.size > 0 ? '#DC2626' : '#0F172A' }}>{selectedRoutingBookingIds.size}</strong>
                  </span>
                  {selectedRoutingBookingIds.size > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedRoutingBookingIds(new Set())}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: '#64748B',
                        fontSize: '0.78rem',
                        textDecoration: 'underline',
                        cursor: 'pointer',
                        padding: 0
                      }}
                    >
                      Clear selection
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <button
                    type="button"
                    disabled={selectedRoutingBookingIds.size === 0}
                    onClick={handleBulkRejectRoutingBookings}
                    style={{
                      padding: '0.38rem 0.9rem',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      borderRadius: '6px',
                      border: '1px solid',
                      borderColor: selectedRoutingBookingIds.size > 0 ? '#DC2626' : '#CBD5E1',
                      background: selectedRoutingBookingIds.size > 0 ? '#DC2626' : '#F1F5F9',
                      color: selectedRoutingBookingIds.size > 0 ? '#FFFFFF' : '#94A3B8',
                      cursor: selectedRoutingBookingIds.size > 0 ? 'pointer' : 'not-allowed',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      boxShadow: selectedRoutingBookingIds.size > 0 ? '0 2px 6px rgba(220, 38, 38, 0.25)' : 'none',
                      transition: 'all 0.15s ease'
                    }}
                    title="Reject selected bookings and move to Bookings tab as Rejected"
                  >
                    <XCircle size={14} />
                    <span>Reject Selected ({selectedRoutingBookingIds.size})</span>
                  </button>
                </div>
              </div>
            )}

            <div className="table-responsive">
              <AdminTablePagination label="Unassigned bookings" {...routingPage} />
              <table className="data-table data-table-wide">
                <thead>
                  <tr>
                    <th style={{ width: 40, textAlign: 'center' }}>
                      <input
                        type="checkbox"
                        checked={pendingBookings.length > 0 && pendingBookings.every((b) => selectedRoutingBookingIds.has(b.id))}
                        onChange={() => toggleSelectAll(pendingBookings.map((b) => b.id), selectedRoutingBookingIds, setSelectedRoutingBookingIds)}
                        style={{ cursor: 'pointer', accentColor: '#E11D48', width: 16, height: 16 }}
                        aria-label="Select all matching Unassigned Orders across pages"
                      />
                    </th>
                    <th>Booking ID</th>
                    <th>Patient</th>
                    <th>Procedure</th>
                    <th>Location</th>
                    <th>Prescription</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {pendingBookings.length === 0 ? (
                    <tr>
                      <td className="assignment-empty" colSpan={7} style={{ textAlign: 'center', padding: '2rem', color: 'var(--neutral-500)' }}>
                        ✓ All active bookings have been routed and assigned to local nurses!
                      </td>
                    </tr>
                  ) : (
                    routingPage.rows.map((b) => {
                      const isSelected = selectedRoutingBookingIds.has(b.id);
                      return (
                        <tr key={b.id} style={{ background: isSelected ? '#FFF1F2' : undefined }}>
                          <td style={{ textAlign: 'center', width: 40 }}>
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleItemSelection(b.id, setSelectedRoutingBookingIds)}
                              style={{ cursor: 'pointer', accentColor: '#E11D48', width: 16, height: 16 }}
                            />
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}><strong style={{ fontFamily: 'monospace' }}>{b.id}</strong></td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            <div style={{ fontWeight: 750, color: 'var(--primary-navy-950)' }}>{b.patientName}</div>
                            <div style={{ fontSize: '0.76rem', color: '#64748B', fontFamily: 'monospace' }}>{b.patientPhone}</div>
                            <div style={{ marginTop: '0.2rem' }}>
                              {(() => {
                                const isScheduled = b.bookingType?.toLowerCase() === 'scheduled' ||
                                  (b.preferredTime && !b.preferredTime.toLowerCase().includes('immediate') && !b.preferredTime.toLowerCase().includes('asap') && !b.preferredTime.toLowerCase().includes('instant'));

                                const rawDateStr = b.preferredDate && !b.preferredDate.toLowerCase().startsWith('today')
                                  ? b.preferredDate
                                  : (b.createdAt || new Date());
                                const cleanBookingDate = formatDateDDMMYY(rawDateStr, 'Today');

                                const rawSlot = (b.scheduledSlot || b.preferredTime || '').trim();
                                const isTbdOrEmpty = !rawSlot || rawSlot.toLowerCase().includes('tbd');
                                const cleanBookingTime = !isTbdOrEmpty
                                  ? rawSlot
                                  : (b.createdAt ? new Date(b.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }) : 'Standard Slot');

                                return isScheduled ? (
                                  <span style={{ fontSize: '0.72rem', background: '#F0FDF4', color: '#166534', padding: '2px 8px', borderRadius: 9999, fontWeight: 700, border: '1px solid #BBF7D0', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                    <span>📅 {cleanBookingDate}</span>
                                    <span>•</span>
                                    <span>⏰ {cleanBookingTime}</span>
                                  </span>
                                ) : (
                                  <span style={{ fontSize: '0.72rem', background: '#EFF6FF', color: '#1D4ED8', padding: '2px 8px', borderRadius: 9999, fontWeight: 700, border: '1px solid #BFDBFE', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                    <span>⚡ Instant</span>
                                    <span>•</span>
                                    <span>📅 {cleanBookingDate}</span>
                                    <span>•</span>
                                    <span>⏰ {cleanBookingTime}</span>
                                  </span>
                                );
                              })()}
                            </div>
                            {b.referringNurseId && (
                              <div style={{ marginTop: '0.2rem' }}>
                                <span style={{ fontSize: '0.7rem', background: '#FEF3C7', color: '#92400E', padding: '2px 7px', borderRadius: 9999, fontWeight: 700, border: '1px solid #FDE68A', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                  ⭐ Nurse Referral ({b.referringNurseName || 'Nurse'})
                                </span>
                              </div>
                            )}
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            <span style={{ fontWeight: 650, color: '#1E293B' }}>{b.serviceTitle}</span>
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', whiteSpace: 'nowrap' }}>
                              <MapPin size={13} style={{ color: '#0284C7', flexShrink: 0 }} />
                              <strong style={{ fontSize: '0.82rem', color: '#0F172A' }}>{resolveRealArea(b.area, b.fullAddress)}</strong>
                            </div>
                            {b.fullAddress && (
                              <div style={{ fontSize: '0.72rem', color: '#64748B', maxWidth: 200, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={b.fullAddress}>
                                {b.fullAddress}
                              </div>
                            )}
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            {b.hasPrescription || b.prescriptionFileName || b.prescriptionUrl ? (
                              <button
                                type="button"
                                onClick={() => handleViewPrescription(b)}
                                className="btn btn-sm"
                                style={{
                                  background: '#F0FDF4',
                                  border: '1px solid #BBF7D0',
                                  color: '#15803D',
                                  fontSize: '0.75rem',
                                  padding: '0.25rem 0.65rem',
                                  borderRadius: 6,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.35rem',
                                  fontWeight: 750,
                                  cursor: 'pointer',
                                  whiteSpace: 'nowrap'
                                }}
                                title="Inspect Doctor Prescription"
                              >
                                <FileText size={13} style={{ color: '#059669' }} />
                                <span>View Rx</span>
                              </button>
                            ) : (
                              <span style={{ color: '#DC2626', fontSize: '0.75rem', fontWeight: 600, whiteSpace: 'nowrap' }}>⚠️ Needs Consult</span>
                            )}
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
                              {nurses
                                .filter((n) => n.serviceArea === b.area && n.certificateVerified)
                                .map((matchingNurse) => {
                                  const reqSkill = matchNurseSkillToService(matchingNurse.skills, b.serviceTitle, b.serviceId);
                                  return (
                                    <button
                                      key={matchingNurse.id}
                                      onClick={() =>
                                        assignOrder(
                                          b.id,
                                          matchingNurse.id,
                                          `Rule 2 Matched: Verified ${b.area} Area Nurse (${matchingNurse.name})`
                                        )
                                      }
                                      className="btn btn-primary btn-sm"
                                      title={`Route to verified ${matchingNurse.name} (${b.area})${reqSkill ? ` • Trained in ${reqSkill}` : ''}`}
                                      style={{ padding: '0.35rem 0.65rem', fontSize: '0.8rem', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                                    >
                                      <span>Assign to {matchingNurse.name.split(' ')[0]} RN</span>
                                      {reqSkill && (
                                        <span style={{ fontSize: '0.67rem', background: '#059669', color: '#FFF', padding: '1px 5px', borderRadius: 4, fontWeight: 800 }}>
                                          ✓ {reqSkill}
                                        </span>
                                      )}
                                      <ArrowRight size={13} />
                                    </button>
                                  );
                                })}

                              <button
                                type="button"
                                onClick={() => {
                                  setSearchAssignBooking(b);
                                  setNurseSearchQuery('');
                                  setNurseSearchFilterArea(b.area || 'all');
                                }}
                                className="btn btn-outline btn-sm"
                                style={{
                                  padding: '0.35rem 0.65rem',
                                  fontSize: '0.8rem',
                                  whiteSpace: 'nowrap',
                                  borderColor: '#0284C7',
                                  color: '#0284C7',
                                  background: '#F0F9FF',
                                  fontWeight: 750,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.35rem'
                                }}
                                title={`Search nurse roster and assign Order #${b.id}`}
                              >
                                <Search size={13} />
                                <span>Search Nurse & Assign</span>
                              </button>

                              <select
                                className="form-control"
                                style={{ padding: '0.35rem 0.5rem', fontSize: '0.8rem', width: 'auto', minWidth: '150px' }}
                                value=""
                                onChange={(e) => {
                                  if (e.target.value) {
                                    const selectedNurse = nurses.find((n) => n.id === e.target.value);
                                    if (!selectedNurse?.certificateVerified) {
                                      alert('Cannot assign booking: Nurse certificate is not verified. Unverified nurses can only refer fellow nurses.');
                                      return;
                                    }
                                    assignOrder(
                                      b.id,
                                      e.target.value,
                                      `Manual Dispatch by Admin to ${selectedNurse?.name || e.target.value}`
                                    );
                                  }
                                }}
                              >
                                <option value="" disabled>Or Assign Verified Nurse...</option>
                                {nurses.map((n) => (
                                  <option key={n.id} value={n.id} disabled={!n.certificateVerified}>
                                    {n.name} ({n.serviceArea}) {n.certificateVerified ? '✓ Verified' : '⚠️ No Certificate (Refer Only)'}
                                  </option>
                                ))}
                              </select>

                              <button
                                type="button"
                                onClick={() => handleViewBookingInvoice(b)}
                                className="btn btn-outline btn-sm"
                                style={{
                                  fontSize: '0.75rem',
                                  padding: '0.35rem 0.55rem',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.25rem',
                                  color: '#0284C7',
                                  borderColor: '#BAE6FD',
                                  background: '#F0F9FF',
                                  fontWeight: 700
                                }}
                                title="Issue and preview official invoice"
                              >
                                <Receipt size={13} />
                                <span>Invoice</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleRejectBookingFromRouting(b)}
                                className="btn btn-sm"
                                style={{
                                  fontSize: '0.75rem',
                                  padding: '0.35rem 0.65rem',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.3rem',
                                  color: '#DC2626',
                                  borderColor: '#FECDD3',
                                  background: '#FEF2F2',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                  borderRadius: 6
                                }}
                                title={`Reject pending booking #${b.id} — Moves to Bookings tab as "Rejected"`}
                              >
                                <XCircle size={13} />
                                <span>Reject</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ALL BOOKINGS TAB (FULL SUPABASE CRUD) */}
      {activeTab === 'bookings' && (
        <div className="card">
          <div className="card-header" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
            <div>
              <h3 className="card-title">Master Patient Bookings & Dispatch Records</h3>
              <p style={{ fontSize: '0.82rem', color: 'var(--neutral-500)', margin: 0 }}>
                Total: {bookings.length} appointments | Synced with Supabase <code>bookings</code> table
              </p>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                onClick={exportBookingsToCSV}
                className="btn btn-outline btn-sm"
                style={{ borderRadius: 9999, fontWeight: 700, gap: '0.4rem', borderColor: '#10B981', color: '#059669', background: '#ECFDF5' }}
                title="Download all booking records as Excel/CSV spreadsheet"
              >
                <Download size={15} />
                <span>Export Bookings (Excel/CSV)</span>
              </button>
              <button
                onClick={() => handleOpenCustomInvoiceModal()}
                className="btn btn-outline btn-sm"
                style={{ borderRadius: 9999, fontWeight: 700, gap: '0.4rem', borderColor: '#BAE6FD', color: '#0284C7', background: '#F0F9FF' }}
                title="Open Custom Invoice Generator"
              >
                <Receipt size={15} />
                <span>Custom Invoice Generator ({bookings.length})</span>
              </button>
              <button
                onClick={handleOpenCreateBookingModal}
                className="btn btn-danger btn-sm"
                style={{ borderRadius: 9999, fontWeight: 700, gap: '0.4rem' }}
              >
                <Plus size={16} />
                <span>Create New Booking</span>
              </button>
            </div>
          </div>

          {/* Clinical Service Done Alert Banner */}
          {serviceDoneBookings.length > 0 && (
            <div style={{
              background: 'linear-gradient(135deg, #ECFDF5 0%, #D1FAE5 100%)',
              border: '2px solid #10B981',
              borderRadius: 12,
              padding: '1rem 1.25rem',
              margin: '1.25rem 1.25rem 0 1.25rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '0.75rem',
              boxShadow: '0 4px 12px rgba(16, 185, 129, 0.15)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <div style={{ width: 38, height: 38, borderRadius: '50%', background: '#10B981', color: '#FFF', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <CheckCircle size={22} />
                </div>
                <div>
                  <div style={{ fontWeight: 800, color: '#065F46', fontSize: '0.96rem', display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <span>Clinical Completion: {serviceDoneBookings.length} Visit(s) Finished by Nurse!</span>
                    <span className="status-pill warning" style={{ fontSize: '0.72rem', padding: '2px 8px', background: '#FEF3C7', color: '#92400E', border: '1px solid #FDE68A' }}>Action Needed: Verify & Accept</span>
                  </div>
                  <div style={{ fontSize: '0.82rem', color: '#047857', marginTop: '2px' }}>
                    Nurses have completed the doorstep care and submitted the duty. Review notes and click <strong>"Verify & Accept"</strong> to finalize and release their 70% earnings.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBookingStatusFilter('Service-Done')}
                className="btn btn-sm"
                style={{
                  background: '#059669',
                  color: '#FFFFFF',
                  border: 'none',
                  fontWeight: 800,
                  fontSize: '0.8rem',
                  padding: '0.45rem 1rem',
                  borderRadius: 8,
                  cursor: 'pointer',
                  boxShadow: '0 2px 4px rgba(5, 150, 105, 0.25)'
                }}
              >
                View Finished Orders ({serviceDoneBookings.length})
              </button>
            </div>
          )}

          {/* Urgent Dispatch Alert: Nurse Declined Visits */}
          {nurseDeclinedBookings.length > 0 && (
            <div style={{
              background: 'linear-gradient(135deg, #FFFBEB 0%, #FEF3C7 100%)',
              border: '2px solid #F59E0B',
              borderRadius: 12,
              padding: '1rem 1.25rem',
              margin: '1.25rem 1.25rem 0 1.25rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '0.75rem',
              boxShadow: '0 4px 12px rgba(245, 158, 11, 0.15)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <div style={{ width: 38, height: 38, borderRadius: '50%', background: '#F59E0B', color: '#FFF', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <AlertCircle size={22} />
                </div>
                <div>
                  <div style={{ fontWeight: 800, color: '#92400E', fontSize: '0.96rem', display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <span>Dispatch Alert: {nurseDeclinedBookings.length} Assigned Visit(s) Declined by Nurse!</span>
                    <span className="status-pill danger" style={{ fontSize: '0.72rem', padding: '2px 8px' }}>Action Needed: Refer to Other Nurse</span>
                  </div>
                  <div style={{ fontSize: '0.82rem', color: '#B45309', marginTop: '2px' }}>
                    Assigned nurses declined due to schedule conflicts or emergency calls. Review reasons below and click <strong>"Refer to Other Nurse"</strong> to reassign.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBookingStatusFilter('Nurse-Declined')}
                className="btn btn-sm"
                style={{
                  background: '#D97706',
                  color: '#FFFFFF',
                  border: 'none',
                  fontWeight: 800,
                  fontSize: '0.8rem',
                  padding: '0.45rem 1rem',
                  borderRadius: 8,
                  cursor: 'pointer',
                  boxShadow: '0 2px 4px rgba(217, 119, 6, 0.25)'
                }}
              >
                View Declined Orders ({nurseDeclinedBookings.length})
              </button>
            </div>
          )}

          {/* Filter & Search Toolbar */}
          <div style={{ padding: '0.85rem 1.25rem', borderBottom: '1px solid var(--neutral-200)', background: '#FAFAFA', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ position: 'relative', minWidth: 240, flex: 1 }}>
              <input
                type="text"
                placeholder="Search patient, booking ID, area, or assigned nurse..."
                value={bookingSearch}
                onChange={(e) => setBookingSearch(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.45rem 0.75rem 0.45rem 2rem',
                  fontSize: '0.85rem',
                  borderRadius: 8,
                  border: '1px solid #CBD5E1'
                }}
              />
              <Search size={14} style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', color: 'var(--neutral-400)' }} />
            </div>

            {/* Direct vs Referred Source Filter Pills */}
            <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setBookingSourceFilter('all')}
                className={`btn btn-sm ${bookingSourceFilter === 'all' ? 'btn-primary' : 'btn-outline'}`}
                style={{ fontSize: '0.76rem', borderRadius: 9999, padding: '0.25rem 0.65rem', fontWeight: 700 }}
              >
                All ({bookings.length})
              </button>
              <button
                type="button"
                onClick={() => setBookingSourceFilter('direct')}
                className={`btn btn-sm ${bookingSourceFilter === 'direct' ? 'btn-primary' : 'btn-outline'}`}
                style={{
                  fontSize: '0.76rem',
                  borderRadius: 9999,
                  padding: '0.25rem 0.65rem',
                  fontWeight: 700,
                  borderColor: bookingSourceFilter === 'direct' ? undefined : '#BAE6FD',
                  color: bookingSourceFilter === 'direct' ? '#FFFFFF' : '#0284C7',
                  background: bookingSourceFilter === 'direct' ? undefined : '#F0F9FF'
                }}
              >
                🌐 Direct ({bookings.filter(b => !b.referringNurseId && !b.referredByDoctorId && !b.notes?.toLowerCase().includes('referred') && !b.notes?.toLowerCase().includes('referral')).length})
              </button>
              <button
                type="button"
                onClick={() => setBookingSourceFilter('referred')}
                className={`btn btn-sm ${bookingSourceFilter === 'referred' ? 'btn-primary' : 'btn-outline'}`}
                style={{
                  fontSize: '0.76rem',
                  borderRadius: 9999,
                  padding: '0.25rem 0.65rem',
                  fontWeight: 700,
                  borderColor: bookingSourceFilter === 'referred' ? undefined : '#FDE68A',
                  color: bookingSourceFilter === 'referred' ? '#FFFFFF' : '#92400E',
                  background: bookingSourceFilter === 'referred' ? undefined : '#FEF3C7'
                }}
              >
                ⭐ Referred ({bookings.filter(b => Boolean(b.referringNurseId || b.referredByDoctorId || b.notes?.toLowerCase().includes('referred') || b.notes?.toLowerCase().includes('referral'))).length})
              </button>
              {serviceDoneBookings.length > 0 && (
                <button
                  type="button"
                  onClick={() => setBookingStatusFilter('Service-Done')}
                  className={`btn btn-sm ${bookingStatusFilter === 'Service-Done' ? 'btn-primary' : 'btn-outline'}`}
                  style={{
                    fontSize: '0.76rem',
                    borderRadius: 9999,
                    padding: '0.25rem 0.65rem',
                    fontWeight: 700,
                    borderColor: bookingStatusFilter === 'Service-Done' ? undefined : '#A7F3D0',
                    color: bookingStatusFilter === 'Service-Done' ? '#FFFFFF' : '#047857',
                    background: bookingStatusFilter === 'Service-Done' ? '#059669' : '#ECFDF5'
                  }}
                >
                  🩺 Service Done ({serviceDoneBookings.length})
                </button>
              )}
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <span style={{ fontSize: '0.8rem', color: 'var(--neutral-600)', fontWeight: 600 }}>Status:</span>
              <select
                value={bookingStatusFilter}
                onChange={(e) => setBookingStatusFilter(e.target.value)}
                style={{
                  padding: '0.4rem 0.75rem',
                  fontSize: '0.82rem',
                  borderRadius: 8,
                  border: bookingStatusFilter === 'Nurse-Declined' ? '2px solid #DC2626' : (bookingStatusFilter === 'Service-Done' ? '2px solid #059669' : '1px solid #CBD5E1'),
                  background: bookingStatusFilter === 'Nurse-Declined' ? '#FFF1F2' : (bookingStatusFilter === 'Service-Done' ? '#ECFDF5' : '#FFFFFF'),
                  color: bookingStatusFilter === 'Nurse-Declined' ? '#991B1B' : (bookingStatusFilter === 'Service-Done' ? '#065F46' : '#0F172A'),
                  fontWeight: 700
                }}
              >
                <option value="all">All Statuses ({bookings.length})</option>
                <option value="Direct" style={{ color: '#0284C7', fontWeight: 700 }}>
                  🌐 Direct Bookings ({bookings.filter(b => !b.referringNurseId && !b.referredByDoctorId && !b.notes?.toLowerCase().includes('referred') && !b.notes?.toLowerCase().includes('referral')).length})
                </option>
                <option value="Referrals" style={{ color: '#D97706', fontWeight: 700 }}>
                  ⭐ All Referred Bookings ({bookings.filter(b => Boolean(b.referringNurseId || b.referredByDoctorId || b.notes?.toLowerCase().includes('referred') || b.notes?.toLowerCase().includes('referral'))).length})
                </option>
                {serviceDoneBookings.length > 0 && (
                  <option value="Service-Done" style={{ color: '#059669', fontWeight: 800 }}>
                    🩺 Service Done (Pending Approval) ({serviceDoneBookings.length})
                  </option>
                )}
                {nurseDeclinedBookings.length > 0 && (
                  <option value="Nurse-Declined" style={{ color: '#DC2626', fontWeight: 800 }}>
                    ⚠️ Nurse Declined (Referral Needed) ({nurseDeclinedBookings.length})
                  </option>
                )}
                <option value="Pending">Pending ({bookings.filter(b => b.status === 'Pending').length})</option>
                <option value="Assigned">Assigned ({bookings.filter(b => b.status === 'Assigned').length})</option>
                <option value="Accepted">Accepted & In-Progress ({bookings.filter(b => (b.status === 'In-Progress' || b.nurseAcceptanceStatus === 'Accepted') && b.status !== 'Completed' && b.status !== 'Cancelled' && b.status !== 'Rejected').length})</option>
                <option value="Completed">Completed ({bookings.filter(b => b.status === 'Completed').length})</option>
                <option value="Rejected">Rejected by Admin ({bookings.filter(b => b.status === 'Rejected' && b.rejectedBy !== 'Nurse' && !b.rejectionReason?.toLowerCase().includes('nurse')).length})</option>
                <option value="Cancelled">Cancelled ({bookings.filter(b => b.status === 'Cancelled').length})</option>
              </select>
            </div>
          </div>

          {filteredBookings.length === 0 ? (
            <EmptyState
              title="No Master Bookings Found"
              description={bookingSearch ? 'No bookings matched your filter criteria.' : 'No home nurse or diagnostic appointments have been created yet.'}
            />
          ) : (
            <>
              {renderBulkActionBar({
                entityName: 'Bookings',
                filteredIds: filteredBookings.map((b) => b.id),
                selectedSet: selectedBookingIds,
                setSelectedSet: setSelectedBookingIds,
                onDeleteMultiple: onDeleteMultipleBookings
              })}
              <div className="table-responsive">
                <AdminTablePagination label="Bookings" {...bookingsPage} />
                <table className="data-table data-table-wide">
                  <thead>
                    <tr>
                      <th style={{ width: 40, textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={filteredBookings.length > 0 && filteredBookings.every((b) => selectedBookingIds.has(b.id))}
                          onChange={() => toggleSelectAll(filteredBookings.map((b) => b.id), selectedBookingIds, setSelectedBookingIds)}
                          style={{ cursor: 'pointer', accentColor: '#E11D48', width: 16, height: 16 }}
                          aria-label="Select all matching Bookings across pages"
                        />
                      </th>
                      <th>Booking ID</th>
                      <th>Type & Timing</th>
                      <th>Patient & Phone</th>
                      <th>Procedure</th>
                      <th>Area & Address</th>
                      <th>Assigned Nurse</th>
                      <th>Prescription</th>
                      <th>Fee</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bookingsPage.rows.map((b) => {
                      const isSelected = selectedBookingIds.has(b.id);
                      return (
                        <tr key={b.id} style={{ background: isSelected ? '#FFF1F2' : undefined }}>
                          <td style={{ textAlign: 'center', width: 40 }}>
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleItemSelection(b.id, setSelectedBookingIds)}
                              style={{ cursor: 'pointer', accentColor: '#E11D48', width: 16, height: 16 }}
                            />
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                              <strong style={{ fontFamily: 'monospace', fontSize: '0.86rem' }}>{b.id}</strong>
                              <span style={{ fontSize: '0.7rem', color: '#64748B' }}>
                                Received: {b.createdAt ? formatDateTimeDDMMYY(b.createdAt) : 'Unknown'}
                              </span>
                            </div>
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            {(b.bookingType?.toLowerCase() === 'scheduled' || (b.preferredTime && !b.preferredTime.toLowerCase().includes('immediate') && !b.preferredTime.toLowerCase().includes('asap') && !b.preferredTime.toLowerCase().includes('instant'))) ? (
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
                                <span style={{ fontSize: '0.74rem', background: '#F0FDF4', color: '#166534', padding: '2px 8px', borderRadius: 9999, fontWeight: 750, border: '1px solid #BBF7D0', whiteSpace: 'nowrap' }}>
                                  📅 Scheduled
                                </span>
                                <span style={{ fontSize: '0.74rem', color: '#475569', fontWeight: 600, whiteSpace: 'nowrap' }}>
                                  {b.preferredDate
                                    ? `📅 ${formatDateDDMMYY(b.preferredDate)} • ⏰ ${b.preferredTime || b.scheduledSlot || 'Standard Slot'}`
                                    : `📅 ${formatDateDDMMYY(b.createdAt, 'Today')} • ⏰ ${b.scheduledSlot || b.preferredTime || 'Standard Slot'}`}
                                </span>
                              </div>
                            ) : (
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
                                <span style={{ fontSize: '0.74rem', background: '#EFF6FF', color: '#1D4ED8', padding: '2px 8px', borderRadius: 9999, fontWeight: 750, border: '1px solid #BFDBFE', whiteSpace: 'nowrap' }}>
                                  ⚡ Instant
                                </span>
                                <span style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 600, whiteSpace: 'nowrap' }}>
                                  📅 {formatDateDDMMYY(b.preferredDate || b.createdAt, 'Today')} (ASAP)
                                </span>
                              </div>
                            )}
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            <div style={{ fontWeight: 750, color: 'var(--primary-navy-950)', whiteSpace: 'nowrap' }}>{b.patientName}</div>
                            <div style={{ fontSize: '0.76rem', color: b.status === 'Cancelled' || b.status === 'Rejected' ? '#DC2626' : '#64748B', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                              {b.patientPhone || 'No Phone'} {b.status === 'Cancelled' || b.status === 'Rejected' ? '(Rejected)' : ''}
                            </div>
                            {b.referringNurseId && (
                              <div style={{ marginTop: '0.2rem' }}>
                                <span style={{ fontSize: '0.7rem', background: '#FEF3C7', color: '#92400E', padding: '2px 7px', borderRadius: 9999, fontWeight: 700, border: '1px solid #FDE68A', display: 'inline-flex', alignItems: 'center', gap: '3px', whiteSpace: 'nowrap' }}>
                                  ⭐ Nurse Referral ({b.referringNurseName || 'Nurse'})
                                </span>
                              </div>
                            )}
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            <span style={{ fontWeight: 650, color: '#1E293B', whiteSpace: 'nowrap' }}>{b.serviceTitle}</span>
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', whiteSpace: 'nowrap' }}>
                              <MapPin size={13} style={{ color: '#0284C7', flexShrink: 0 }} />
                              <strong style={{ fontSize: '0.82rem', color: '#0F172A', whiteSpace: 'nowrap' }}>{resolveRealArea(b.area, b.fullAddress)}</strong>
                            </div>
                            {b.fullAddress && (
                              <div style={{ fontSize: '0.72rem', color: '#64748B', maxWidth: 220, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={b.fullAddress}>
                                {b.fullAddress}
                              </div>
                            )}
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            {b.assignedNurseName ? (() => {
                              const assignedNurse = nurses.find((n) => n.id === b.assignedNurseId || n.name === b.assignedNurseName);
                              const phoneNum = assignedNurse?.phone;
                              return (
                                <div style={{ whiteSpace: 'nowrap' }}>
                                  <div style={{ fontWeight: 750, color: '#0F172A', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                    <span>{b.assignedNurseName}</span>
                                    {phoneNum && b.status !== 'Cancelled' && b.status !== 'Rejected' && (
                                      <>
                                        <a
                                          href={`tel:${phoneNum.replace(/\s+/g, '')}`}
                                          style={{ color: '#059669', display: 'inline-flex', alignItems: 'center' }}
                                          title={`Call ${b.assignedNurseName} (${phoneNum})`}
                                        >
                                          <Phone size={12} />
                                        </a>
                                        <button
                                          type="button"
                                          onClick={() => assignedNurse && openNurseWhatsAppMenu(
                                            assignedNurse,
                                            `Hello ${b.assignedNurseName}, regarding booking #${b.id} for patient ${b.patientName} (${b.serviceTitle} at ${b.area}):`
                                          )}
                                          style={{ color: '#16A34A', display: 'inline-flex', alignItems: 'center', background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
                                          title={`WhatsApp options for ${b.assignedNurseName} (${phoneNum})`}
                                        >
                                          <MessageCircle size={13} fill="#16A34A" />
                                        </button>
                                      </>
                                    )}
                                  </div>
                                  <div style={{ fontSize: '0.72rem', color: '#64748B', whiteSpace: 'nowrap', marginTop: '1px' }}>
                                    {b.referringNurseName
                                      ? `⚡ Referred by: ${b.referringNurseName}`
                                      : (b.referringNurseId ? 'Rule 1 (Referral Match)' : 'Rule 2 (Area Matched)')}
                                  </div>
                                </div>
                              );
                            })() : (
                              <span style={{ color: '#E11D48', fontWeight: 700, fontSize: '0.78rem', whiteSpace: 'nowrap' }}>Unassigned</span>
                            )}
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            {b.prescriptionFileName || b.prescriptionUrl || b.hasPrescription ? (
                              <button
                                type="button"
                                onClick={() => handleViewPrescription(b)}
                                className="btn btn-sm"
                                style={{
                                  background: '#F0FDF4',
                                  border: '1px solid #BBF7D0',
                                  color: '#15803D',
                                  fontSize: '0.75rem',
                                  padding: '0.25rem 0.65rem',
                                  borderRadius: 6,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.35rem',
                                  fontWeight: 750,
                                  cursor: 'pointer',
                                  whiteSpace: 'nowrap'
                                }}
                                title="Inspect Doctor Prescription"
                              >
                                <FileText size={13} style={{ color: '#059669' }} />
                                <span>View Rx</span>
                              </button>
                            ) : (
                              <span style={{ color: '#94A3B8', fontSize: '0.75rem', fontWeight: 600, whiteSpace: 'nowrap' }}>No Rx Needed</span>
                            )}
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            {b.status === 'Cancelled' || b.status === 'Rejected' ? (
                              <span style={{ color: '#94A3B8', fontSize: '0.84rem', fontWeight: 600 }}>
                                ₹0 <small style={{ color: '#DC2626' }}>(Rejected)</small>
                              </span>
                            ) : (
                              <div style={{ display: 'flex', flexDirection: 'column' }}>
                                <strong style={{ color: 'var(--primary-navy-900)', fontSize: '0.88rem' }}>
                                  ₹{b.finalFee !== undefined ? b.finalFee : b.estimatedFee}
                                </strong>
                                {b.promoCode && (
                                  <div style={{ fontSize: '0.72rem', color: '#10B981', fontWeight: 700, marginTop: '2px', background: '#ECFDF5', padding: '2px 6px', borderRadius: 4, display: 'inline-block', border: '1px solid #A7F3D0' }}>
                                    🎉 {b.promoCode} (-₹{b.discountRupees})
                                  </div>
                                )}
                              </div>
                            )}
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            {(() => {
                              const isCompleted = b.status === 'Completed';
                              const isServiceDone = !isCompleted && b.status !== 'Cancelled' && b.status !== 'Rejected' && (b.nurseAcceptanceStatus === 'Service Done' || Boolean(b.notes && b.notes.includes('Waiting for Admin Approval')));
                              const isDeclinedByNurse = b.rejectedBy === 'Nurse' || b.nurseAcceptanceStatus === 'Rejected' || (b.status === 'Rejected' && b.rejectionReason?.toLowerCase().includes('nurse'));
                              const isAcceptedByNurse = !isCompleted && !isDeclinedByNurse && !isServiceDone && (b.nurseAcceptanceStatus === 'Accepted' || b.status === 'In-Progress');
                              const isAwaitingNurse = !isCompleted && !isAcceptedByNurse && !isDeclinedByNurse && !isServiceDone && b.status === 'Assigned';

                              if (isCompleted) {
                                const fee = Number(b.finalFee !== undefined ? b.finalFee : (b.estimatedFee || 0));
                                const nurseCut = b.nursePayoutRupees || Math.round(fee * 0.70);
                                return (
                                  <div>
                                    <span className="status-pill success" style={{ background: '#ECFDF5', color: '#047857', border: '1px solid #A7F3D0', display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontWeight: 800 }}>
                                      <CheckCircle size={13} style={{ color: '#059669' }} />
                                      <span>✓ Service Completed</span>
                                    </span>
                                    <div style={{ fontSize: '0.72rem', color: '#059669', marginTop: '2px', fontWeight: 700 }}>
                                      Work done & settled (₹{nurseCut} nurse payout)
                                    </div>
                                  </div>
                                );
                              }

                              if (isServiceDone) {
                                const fee = Number(b.finalFee !== undefined ? b.finalFee : (b.estimatedFee || 0));
                                const pendingPayout = Math.round(fee * 0.70);
                                return (
                                  <div>
                                    <span className="status-pill warning" style={{ background: '#FEF3C7', color: '#92400E', border: '1px solid #FDE68A', display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontWeight: 800 }}>
                                      <span>🩺 Service Done (Pending Approval)</span>
                                    </span>
                                    <div style={{ fontSize: '0.72rem', color: '#B45309', marginTop: '2px', fontWeight: 700 }}>
                                      Care completed by nurse • ₹{pendingPayout} payout pending verification
                                    </div>
                                  </div>
                                );
                              }

                              if (isDeclinedByNurse) {
                                return (
                                  <div>
                                    <span className="status-pill danger" style={{ background: '#FFF1F2', color: '#BE123C', border: '1px solid #FECDD3', display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontWeight: 800 }}>
                                      ⚠️ Nurse Declined (Referral Needed)
                                    </span>
                                    {b.rejectionReason && (
                                      <div style={{ fontSize: '0.72rem', color: '#9F1239', marginTop: '3px', background: '#FFE4E6', padding: '3px 6px', borderRadius: 4, whiteSpace: 'normal', maxWidth: 220, border: '1px solid #FECDD3', fontWeight: 600 }}>
                                        {b.rejectionReason}
                                      </div>
                                    )}
                                  </div>
                                );
                              }

                              if (isAcceptedByNurse) {
                                return (
                                  <div>
                                    <span className="status-pill success" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontWeight: 750 }}>
                                      ✓ Nurse Accepted (In-Progress)
                                    </span>
                                    <div style={{ fontSize: '0.71rem', color: '#0369A1', marginTop: '2px', fontWeight: 600 }}>
                                      Underway by {b.assignedNurseName || 'Nurse'}
                                    </div>
                                  </div>
                                );
                              }

                              if (isAwaitingNurse) {
                                return (
                                  <span className="status-pill warning" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontWeight: 750 }}>
                                    ⏳ Awaiting Nurse Approval
                                  </span>
                                );
                              }

                              return (
                                <div>
                                  <span className={`status-pill ${b.status === 'Pending' ? 'warning' :
                                    b.status === 'Rejected' || b.status === 'Cancelled' ? 'danger' : 'neutral'
                                    }`} style={{ whiteSpace: 'nowrap' }}>
                                    {b.status === 'Rejected' ? '✕ Rejected by Admin' : b.status === 'Cancelled' ? '✕ Cancelled' : b.status}
                                  </span>
                                  {b.rejectionReason && (
                                    <div style={{ fontSize: '0.72rem', color: '#DC2626', marginTop: '3px', background: '#FEF2F2', padding: '3px 6px', borderRadius: 4, whiteSpace: 'normal', maxWidth: 220, border: '1px solid #FECDD3' }}>
                                      <strong>Reason:</strong> {b.rejectionReason}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            {(() => {
                              const isServiceDone = b.status !== 'Completed' && b.status !== 'Cancelled' && b.status !== 'Rejected' && (b.nurseAcceptanceStatus === 'Service Done' || Boolean(b.notes && b.notes.includes('Waiting for Admin Approval')));
                              const isDeclinedByNurse = b.rejectedBy === 'Nurse' || b.nurseAcceptanceStatus === 'Rejected' || (b.status === 'Rejected' && b.rejectionReason?.toLowerCase().includes('nurse'));

                              return (
                                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', gap: '0.35rem' }}>
                                  {isServiceDone && (
                                    <button
                                      type="button"
                                      onClick={() => handleVerifyAndAcceptService(b)}
                                      className="btn btn-sm"
                                      style={{
                                        background: '#059669',
                                        border: '1px solid #059669',
                                        color: '#FFFFFF',
                                        fontWeight: 800,
                                        padding: '0.3rem 0.65rem',
                                        borderRadius: 6,
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '0.3rem',
                                        fontSize: '0.75rem',
                                        cursor: 'pointer',
                                        boxShadow: '0 1px 3px rgba(5, 150, 105, 0.3)'
                                      }}
                                      title="Verify duty completion & release nurse earnings"
                                    >
                                      <CheckCircle size={13} />
                                      <span>Verify & Accept</span>
                                    </button>
                                  )}
                                  {isDeclinedByNurse && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSearchAssignBooking(b);
                                          setNurseSearchQuery('');
                                          setNurseSearchFilterArea(b.area || 'all');
                                        }}
                                        className="btn btn-sm"
                                        style={{
                                          background: '#0284C7',
                                          border: '1px solid #0284C7',
                                          color: '#FFFFFF',
                                          fontWeight: 800,
                                          padding: '0.3rem 0.65rem',
                                          borderRadius: 6,
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '0.35rem',
                                          fontSize: '0.75rem',
                                          cursor: 'pointer',
                                          boxShadow: '0 1px 3px rgba(2, 132, 199, 0.3)'
                                        }}
                                        title="Search verified nurse roster and refer order"
                                      >
                                        <Search size={13} />
                                        <span>Search Nurse to Refer</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setAdminReassignBooking(b);
                                          const recommended = nurses.find((n) => n.id !== b.assignedNurseId && n.serviceArea === b.area && n.certificateVerified) || nurses.find((n) => n.id !== b.assignedNurseId && n.certificateVerified);
                                          setSelectedReferralNurseId(recommended?.id || '');
                                          setReferralRuleNote(`Referred following decline by ${b.assignedNurseName || 'previous nurse'}`);
                                        }}
                                        className="btn btn-sm"
                                        style={{
                                          background: '#FEF3C7',
                                          border: '1px solid #F59E0B',
                                          color: '#92400E',
                                          fontWeight: 800,
                                          padding: '0.3rem 0.65rem',
                                          borderRadius: 6,
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '0.3rem',
                                          fontSize: '0.75rem',
                                          cursor: 'pointer',
                                          boxShadow: '0 1px 3px rgba(245, 158, 11, 0.25)'
                                        }}
                                        title="Refer and reassign this order to another certified nurse"
                                      >
                                        <RefreshCw size={13} />
                                        <span>Refer to Other Nurse</span>
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleViewBookingInvoice(b)}
                                    title="Issue Official Invoice (Save to Cloudflare R2)"
                                    style={{
                                      background: '#F0FDF4',
                                      border: '1px solid #BBF7D0',
                                      color: '#15803D',
                                      padding: '0.3rem 0.55rem',
                                      borderRadius: 6,
                                      cursor: 'pointer',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '0.25rem',
                                      fontSize: '0.75rem',
                                      fontWeight: 700
                                    }}
                                  >
                                    <Receipt size={13} />
                                    <span>Invoice</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditBookingModal(b)}
                                    title="Edit Booking in Supabase"
                                    style={{
                                      background: '#EFF6FF',
                                      border: '1px solid #BFDBFE',
                                      color: '#1D4ED8',
                                      padding: '0.3rem 0.45rem',
                                      borderRadius: 6,
                                      cursor: 'pointer',
                                      display: 'flex',
                                      alignItems: 'center'
                                    }}
                                  >
                                    <Edit2 size={13} />
                                  </button>
                                  {b.status !== 'Cancelled' && b.status !== 'Rejected' && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        const reason = window.prompt(`Reject order/payment for ${b.patientName}?\n\nEnter reason for rejection (e.g. Ineligible Clinical Case, Invalid Prescription, Area Out of Jurisdiction):`, 'Ineligible Clinical Case');
                                        if (reason !== null && reason.trim()) {
                                          await onUpdateBooking?.(b.id, {
                                            status: 'Rejected',
                                            rejectionReason: reason.trim(),
                                            rejectedBy: 'Admin'
                                          });
                                          showToast(`Order ${b.id} marked as Rejected by Admin. Nurse payout set to ₹0.`);
                                        }
                                      }}
                                      title="Reject Order (Sets nurse payout to ₹0 immediately)"
                                      style={{
                                        background: '#FEF2F2',
                                        border: '1px solid #FECDD3',
                                        color: '#DC2626',
                                        padding: '0.3rem 0.45rem',
                                        borderRadius: 6,
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '0.2rem',
                                        fontSize: '0.72rem',
                                        fontWeight: 700
                                      }}
                                    >
                                      <X size={13} />
                                      <span>Reject</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteBookingClick(b)}
                                    title="Delete Booking from Supabase"
                                    style={{
                                      background: '#FEF2F2',
                                      border: '1px solid #FECDD3',
                                      color: '#E11D48',
                                      padding: '0.3rem 0.45rem',
                                      borderRadius: 6,
                                      cursor: 'pointer',
                                      display: 'flex',
                                      alignItems: 'center'
                                    }}
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              );
                            })()}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* NURSE ROSTER TAB (FULL SUPABASE CRUD) */}
      {activeTab === 'nurses' && (() => {
        const totalNursesCount = nurses.length;
        const activeNursesCount = nurses.filter((n) => n.status === 'Active' || (n.activeVisits && n.activeVisits > 0)).length;
        const verifiedNursesCount = nurses.filter((n) => n.certificateVerified).length;
        const pendingNursesCount = nurses.filter((n) => !n.certificateVerified).length;
        const referredNursesCount = nurseRoster?.filter(({ isReferred }) => isReferred).length ?? 0;
        const directNursesCount = totalNursesCount - referredNursesCount;
        const expOver10Count = nurses.filter((n) => (n.experienceYears || (parseInt(n.experience || '0', 10) || 0)) >= 10).length;
        const exp5to10Count = nurses.filter((n) => {
          const exp = n.experienceYears || (parseInt(n.experience || '0', 10) || 0);
          return exp >= 5 && exp < 10;
        }).length;
        const expUnder5Count = nurses.filter((n) => (n.experienceYears || (parseInt(n.experience || '0', 10) || 0)) < 5).length;

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div className="card">
              <div className="card-header" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
                <div>
                  <h3 className="card-title">Registered Nursing Fleet & Service Zones</h3>
                  <p style={{ fontSize: '0.82rem', color: 'var(--neutral-500)', margin: 0 }}>
                    Total: {totalNursesCount} nurses | {referredNursesCount} via referrals | {directNursesCount} direct registrations | {verifiedNursesCount} verified
                  </p>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  <button
                    onClick={exportNursesToCSV}
                    className="btn btn-outline btn-sm"
                    style={{ borderRadius: 9999, fontWeight: 700, gap: '0.4rem', borderColor: '#10B981', color: '#059669', background: '#ECFDF5' }}
                    title="Download complete nurse roster spreadsheet (CSV/Excel)"
                  >
                    <Download size={15} />
                    <span>Export Fleet (Excel/CSV)</span>
                  </button>
                  <button
                    onClick={handleOpenCreateNurseModal}
                    className="btn btn-danger btn-sm"
                    style={{ borderRadius: 9999, fontWeight: 700, gap: '0.4rem' }}
                  >
                    <Plus size={16} />
                    <span>Add New Nurse</span>
                  </button>
                </div>
              </div>

              {/* Filter & Search Toolbar */}
              <div style={{ padding: '0.85rem 1.25rem', borderBottom: '1px solid var(--neutral-200)', background: '#FAFAFA', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ position: 'relative', minWidth: 260, flex: 1 }}>
                  <input
                    type="text"
                    placeholder="Search nurse by name, phone, email, qualification, referral code..."
                    value={nurseSearch}
                    onChange={(e) => setNurseSearch(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '0.45rem 0.75rem 0.45rem 2rem',
                      fontSize: '0.85rem',
                      borderRadius: 8,
                      border: '1px solid #CBD5E1'
                    }}
                  />
                  <Search size={14} style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', color: 'var(--neutral-400)' }} />
                </div>

                {/* Origin Filter (Referred vs Direct) */}
                <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.78rem', color: 'var(--neutral-600)', fontWeight: 700 }}>Origin:</span>
                  <button
                    type="button"
                    onClick={() => setNurseOriginFilter('all')}
                    className={`btn btn-sm ${nurseOriginFilter === 'all' ? 'btn-primary' : 'btn-outline'}`}
                    style={{ padding: '0.25rem 0.55rem', fontSize: '0.74rem', borderRadius: 9999 }}
                  >
                    All ({totalNursesCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setNurseOriginFilter('referred')}
                    className={`btn btn-sm ${nurseOriginFilter === 'referred' ? 'btn-primary' : 'btn-outline'}`}
                    style={{ padding: '0.25rem 0.55rem', fontSize: '0.74rem', borderRadius: 9999 }}
                  >
                    ⚡ Referred ({referredNursesCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setNurseOriginFilter('direct')}
                    className={`btn btn-sm ${nurseOriginFilter === 'direct' ? 'btn-primary' : 'btn-outline'}`}
                    style={{ padding: '0.25rem 0.55rem', fontSize: '0.74rem', borderRadius: 9999 }}
                  >
                    Direct ({directNursesCount})
                  </button>
                </div>

                {/* Experience Categories */}
                <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.78rem', color: 'var(--neutral-600)', fontWeight: 700 }}>Exp:</span>
                  <button
                    type="button"
                    onClick={() => setNurseExpFilter('all')}
                    className={`btn btn-sm ${nurseExpFilter === 'all' ? 'btn-primary' : 'btn-outline'}`}
                    style={{ padding: '0.25rem 0.55rem', fontSize: '0.74rem', borderRadius: 9999 }}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => setNurseExpFilter('>10')}
                    className={`btn btn-sm ${nurseExpFilter === '>10' ? 'btn-primary' : 'btn-outline'}`}
                    style={{ padding: '0.25rem 0.55rem', fontSize: '0.74rem', borderRadius: 9999 }}
                  >
                    &gt;10 Yrs ({expOver10Count})
                  </button>
                  <button
                    type="button"
                    onClick={() => setNurseExpFilter('5-10')}
                    className={`btn btn-sm ${nurseExpFilter === '5-10' ? 'btn-primary' : 'btn-outline'}`}
                    style={{ padding: '0.25rem 0.55rem', fontSize: '0.74rem', borderRadius: 9999 }}
                  >
                    5-10 Yrs ({exp5to10Count})
                  </button>
                  <button
                    type="button"
                    onClick={() => setNurseExpFilter('<5')}
                    className={`btn btn-sm ${nurseExpFilter === '<5' ? 'btn-primary' : 'btn-outline'}`}
                    style={{ padding: '0.25rem 0.55rem', fontSize: '0.74rem', borderRadius: 9999 }}
                  >
                    &lt;5 Yrs ({expUnder5Count})
                  </button>
                </div>

                {/* Clinical Procedure Skill Filter */}
                <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap', width: '100%', paddingTop: '0.55rem', borderTop: '1px dashed #E2E8F0', marginTop: '0.25rem' }}>
                  <span style={{ fontSize: '0.78rem', color: '#0F766E', fontWeight: 800 }}>🩺 Procedure Skill:</span>
                  {[
                    { id: 'all', label: 'All Services' },
                    { id: 'IV Cannulation', label: 'IV Cannulation' },
                    { id: 'Injections', label: 'Injections' },
                    { id: 'Foley Replacement', label: 'Foley Replacement' },
                    { id: 'Ryles Tube Replacement', label: "Ryle's Tube" },
                    { id: 'Suture Removal', label: 'Suture Removal' },
                    { id: 'Enema', label: 'Enema' },
                    { id: 'Dressings', label: 'Dressings' },
                    { id: 'Technician', label: 'Technician' }
                  ].map((sk) => {
                    const isSelected = nurseSkillFilter === sk.id;
                    const count = sk.id === 'all'
                      ? nurses.length
                      : nurses.filter((n) => Array.isArray(n.skills) && n.skills.some((s) => s.toLowerCase().includes(sk.id.toLowerCase()))).length;
                    return (
                      <button
                        key={sk.id}
                        type="button"
                        onClick={() => setNurseSkillFilter(sk.id)}
                        className={`btn btn-sm ${isSelected ? 'btn-primary' : 'btn-outline'}`}
                        style={{
                          padding: '0.2rem 0.55rem',
                          fontSize: '0.72rem',
                          borderRadius: 9999,
                          borderColor: isSelected ? undefined : '#CCFBF1',
                          color: isSelected ? '#FFF' : '#0F766E',
                          background: isSelected ? '#0D9488' : '#F0FDFA'
                        }}
                      >
                        {sk.label} ({count})
                      </button>
                    );
                  })}
                </div>
              </div>

              {filteredNurses.length === 0 ? (
                <EmptyState
                  title="No Nurses Found"
                  description={nurseSearch || nurseOriginFilter !== 'all' ? 'No nurses matched your search criteria or origin filter.' : 'No registered nurses are currently stationed in the fleet directory.'}
                />
              ) : (
                <>
                  {renderBulkActionBar({
                    entityName: 'Nurses',
                    filteredIds: filteredNurses.map(({ nurse }) => nurse.id),
                    selectedSet: selectedNurseIds,
                    setSelectedSet: setSelectedNurseIds,
                    onDeleteMultiple: onDeleteMultipleNurses
                  })}
                  <AdminTablePagination label="Nurses" {...nursePage} />
                  <div className="table-responsive">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th style={{ width: 40, textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              checked={filteredNurses.every(({ nurse }) => selectedNurseIds.has(nurse.id))}
                              onChange={() => toggleSelectAll(filteredNurses.map(({ nurse }) => nurse.id), selectedNurseIds, setSelectedNurseIds)}
                              style={{ cursor: 'pointer', accentColor: '#E11D48', width: 16, height: 16 }}
                              aria-label="Select all matching nurses across pages"
                            />
                          </th>
                          <th>Nurse</th>
                          <th>Signup Origin</th>
                          <th>Referral Code</th>
                          <th>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                              <span>Login PIN & Access</span>
                              <button
                                type="button"
                                onClick={() => setShowAllPins(!showAllPins)}
                                title={showAllPins ? 'Hide All PINs' : 'Reveal All PINs'}
                                style={{
                                  background: 'transparent',
                                  border: 'none',
                                  cursor: 'pointer',
                                  padding: 2,
                                  color: showAllPins ? '#0284C7' : 'var(--neutral-400)',
                                  display: 'inline-flex',
                                  alignItems: 'center'
                                }}
                              >
                                {showAllPins ? <EyeOff size={13} /> : <Eye size={13} />}
                              </button>
                            </div>
                          </th>
                          <th>Location & District (Rule 2)</th>
                          <th>Qualification</th>
                          <th>Currently Working At</th>
                          <th>Procedures Known</th>
                          <th>Experience</th>
                          <th>Visits & Referrals (Ref Done)</th>
                          <th>Points</th>
                          <th>Received Amount (₹)</th>
                          <th>Pending Earnings (₹)</th>
                          <th>Verification</th>
                          <th style={{ textAlign: 'right' }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {nursePage.rows.map(({ nurse: n, isReferred, refName, isApproved }) => {
                          const m = getNurseMetrics(n);
                          const nursePhoneDigits = (n.phone || '').replace(/\D/g, '');
                          const nurseLast10 = nursePhoneDigits.length >= 10 ? nursePhoneDigits.slice(-10) : nursePhoneDigits;
                          const userObj = appUsers.find((u) => {
                            const uPhoneDigits = (u.phone || '').replace(/\D/g, '');
                            const uLast10 = uPhoneDigits.length >= 10 ? uPhoneDigits.slice(-10) : uPhoneDigits;
                            const uNameDigits = (u.name || '').replace(/\D/g, '');
                            return (
                              u.id === n.id ||
                              (nurseLast10 && uLast10 && nurseLast10 === uLast10) ||
                              (nursePhoneDigits && uPhoneDigits && (nursePhoneDigits === uPhoneDigits || nursePhoneDigits.endsWith(uPhoneDigits) || uPhoneDigits.endsWith(nursePhoneDigits))) ||
                              (nurseLast10 && uNameDigits && uNameDigits === nurseLast10) ||
                              (u.email && n.email && u.email.toLowerCase().trim() === n.email.toLowerCase().trim()) ||
                              (u.identifier && n.email && u.identifier.toLowerCase().trim() === n.email.toLowerCase().trim()) ||
                              (u.identifier && nurseLast10 && u.identifier.includes(nurseLast10)) ||
                              (u.name && n.name && u.name.toLowerCase().trim() === n.name.toLowerCase().trim())
                            );
                          });
                          const userPin = (n.pin && n.pin !== '••••' && n.pin.trim() !== '')
                            ? n.pin.trim()
                            : ((userObj?.pin && userObj.pin !== '••••' && userObj.pin.trim() !== '')
                              ? userObj.pin.trim()
                              : '••••');
                          const isRevealed = showAllPins || revealedPinIds[n.id] || (userObj && revealedPinIds[userObj.id]);
                          const nurseCode = n.referralCode || generateNurseReferralCode(n.name, n.id, n.phone);
                          const isCopiedCode = copiedRefCodeId === n.id;
                          const isSelected = selectedNurseIds.has(n.id);

                          return (
                            <tr key={n.id} style={{ background: isSelected ? '#FFF1F2' : undefined }}>
                              <td style={{ textAlign: 'center', width: 40 }}>
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => toggleItemSelection(n.id, setSelectedNurseIds)}
                                  style={{ cursor: 'pointer', accentColor: '#E11D48', width: 16, height: 16 }}
                                />
                              </td>
                              <td>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                  <div style={{ width: 38, height: 38, borderRadius: '50%', background: '#F1F5F9', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748B' }}>
                                    <User size={20} />
                                  </div>
                                  <div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                                      <strong>{n.name}</strong>
                                      {(() => {
                                        const isNew = n.createdAt && (Date.now() - new Date(n.createdAt).getTime()) < 3 * 24 * 60 * 60 * 1000;
                                        return isNew ? (
                                          <span style={{ fontSize: '0.66rem', padding: '1px 6px', borderRadius: 9999, background: '#EFF6FF', color: '#1D4ED8', border: '1px solid #BFDBFE', fontWeight: 800 }}>
                                            ✨ NEW
                                          </span>
                                        ) : null;
                                      })()}
                                      {n.maritalStatus && (
                                        <span style={{ fontSize: '0.68rem', padding: '1px 6px', borderRadius: 9999, background: '#F1F5F9', color: '#475569', border: '1px solid #E2E8F0', fontWeight: 600 }}>
                                          {n.maritalStatus}
                                        </span>
                                      )}
                                      {n.readyForHomeVisit !== false ? (
                                        <span style={{ fontSize: '0.68rem', padding: '1px 7px', borderRadius: 9999, background: '#ECFDF5', color: '#047857', border: '1px solid #A7F3D0', fontWeight: 750, display: 'inline-flex', alignItems: 'center', gap: '3px' }} title="Ready for patient doorstep home visits">
                                          🏠 Home Visits: Ready
                                        </span>
                                      ) : (
                                        <span style={{ fontSize: '0.68rem', padding: '1px 7px', borderRadius: 9999, background: '#FFF1F2', color: '#BE123C', border: '1px solid #FECDD3', fontWeight: 750, display: 'inline-flex', alignItems: 'center', gap: '3px' }} title="Clinic / teleconsultation duties only (not ready for home visits)">
                                          🏢 Home Visits: No
                                        </span>
                                      )}
                                    </div>
                                    <div style={{ fontSize: '0.78rem', color: 'var(--neutral-500)', display: 'flex', alignItems: 'center', gap: '0.45rem', marginTop: '3px' }}>
                                      <span style={{ fontWeight: 600 }}>{n.phone}</span>
                                      {nursePhoneDigits && (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() => openNurseWhatsAppMenu(n)}
                                            style={{
                                              display: 'inline-flex',
                                              alignItems: 'center',
                                              justifyContent: 'center',
                                              width: 22,
                                              height: 22,
                                              borderRadius: '50%',
                                              background: '#25D366',
                                              color: '#FFFFFF',
                                              border: 'none',
                                              cursor: 'pointer',
                                              padding: 0,
                                              boxShadow: '0 1px 3px rgba(37, 211, 102, 0.4)',
                                              flexShrink: 0
                                            }}
                                            title={`WhatsApp options for ${n.name} (+91 ${nursePhoneDigits.slice(-10)})`}
                                            aria-label={`WhatsApp options for ${n.name}`}
                                          >
                                            <MessageCircle size={12} fill="#FFFFFF" />
                                          </button>
                                          <a
                                            href={`tel:${n.phone}`}
                                            style={{
                                              display: 'inline-flex',
                                              alignItems: 'center',
                                              justifyContent: 'center',
                                              width: 22,
                                              height: 22,
                                              borderRadius: '50%',
                                              background: '#0284C7',
                                              color: '#FFFFFF',
                                              textDecoration: 'none',
                                              boxShadow: '0 1px 3px rgba(2, 132, 199, 0.4)',
                                              flexShrink: 0
                                            }}
                                            title={`Call ${n.name} (${n.phone})`}
                                            aria-label={`Call ${n.name}`}
                                          >
                                            <Phone size={11} fill="#FFFFFF" />
                                          </a>
                                        </>
                                      )}
                                    </div>
                                    {n.createdAt && (
                                      <div style={{ fontSize: '0.70rem', color: '#64748B', marginTop: '2px' }}>
                                        Reg: {formatDateTimeDDMMYY(n.createdAt)}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </td>

                              {/* Origin (Referred vs Direct) */}
                              <td>
                                {(() => {

                                  if (isReferred && refName) {
                                    return (
                                      <div>
                                        <span style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '0.3rem',
                                          background: '#EFF6FF',
                                          color: '#1D4ED8',
                                          border: '1px solid #BFDBFE',
                                          borderRadius: 9999,
                                          padding: '2px 8px',
                                          fontSize: '0.72rem',
                                          fontWeight: 800,
                                          whiteSpace: 'nowrap'
                                        }}>
                                          ⚡ Referred by {refName}
                                        </span>
                                        <div style={{ fontSize: '0.7rem', color: isApproved ? '#059669' : '#D97706', fontWeight: 700, marginTop: '2px' }}>
                                          Bonus: 50 points {isApproved ? '✓ Credited' : '⏳ Pending'}
                                        </div>
                                      </div>
                                    );
                                  }

                                  return (
                                    <span style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      background: '#F1F5F9',
                                      color: '#475569',
                                      border: '1px solid #E2E8F0',
                                      borderRadius: 9999,
                                      padding: '2px 8px',
                                      fontSize: '0.72rem',
                                      fontWeight: 700,
                                      whiteSpace: 'nowrap'
                                    }}>
                                      Individual / Direct
                                    </span>
                                  );
                                })()}
                              </td>

                              {/* Referral Code */}
                              <td>
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                                  <span style={{
                                    fontFamily: 'monospace',
                                    fontWeight: 800,
                                    fontSize: '0.76rem',
                                    background: '#F0F9FF',
                                    color: '#0369A1',
                                    border: '1px solid #BAE6FD',
                                    borderRadius: 5,
                                    padding: '2px 6px'
                                  }}>
                                    {nurseCode}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(nurseCode);
                                      setCopiedRefCodeId(n.id);
                                      setTimeout(() => setCopiedRefCodeId(null), 2000);
                                    }}
                                    title="Copy Referral Code"
                                    style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 2, color: isCopiedCode ? '#059669' : '#64748B' }}
                                  >
                                    {isCopiedCode ? <Check size={12} /> : <Copy size={12} />}
                                  </button>
                                </div>
                              </td>

                              <td>
                                <div>
                                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                                    <span className="pin-badge" style={{ fontSize: '0.84rem', padding: '0.18rem 0.45rem' }}>
                                      <Lock size={11} style={{ color: '#0284C7' }} />
                                      <span>{isRevealed ? userPin : '••••'}</span>
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => togglePinVisibility(n.id)}
                                      title={isRevealed ? 'Hide PIN' : 'Reveal PIN'}
                                      style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 2, color: 'var(--neutral-400)' }}
                                    >
                                      {isRevealed ? <EyeOff size={13} /> : <Eye size={13} />}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        navigator.clipboard.writeText(userPin);
                                        setCopiedPinUserId(n.id);
                                        setTimeout(() => setCopiedPinUserId(null), 2000);
                                      }}
                                      title="Copy 4-digit PIN"
                                      style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 2, color: copiedPinUserId === n.id ? '#059669' : 'var(--neutral-400)' }}
                                    >
                                      {copiedPinUserId === n.id ? <Check size={13} /> : <Copy size={13} />}
                                    </button>
                                  </div>
                                  <div style={{ fontSize: '0.72rem', color: 'var(--neutral-500)', marginTop: '0.2rem' }}>
                                    {userObj?.email || n.phone}
                                  </div>
                                </div>
                              </td>
                              <td>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                                  <span className="status-pill info" style={{ alignSelf: 'flex-start' }}>
                                    <MapPin size={12} />
                                    <span>{n.serviceArea || 'Not specified'}</span>
                                  </span>
                                  {(n.city || n.district || n.mandal || n.village) && (
                                    <span style={{ fontSize: '0.72rem', color: '#64748B', display: 'flex', alignItems: 'center', gap: '3px' }}>
                                      📍 {[n.village, n.mandal, n.district !== 'Hyderabad' ? n.district : undefined, n.city || n.district].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', ')}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td>{n.qualification}</td>
                              <td>
                                {n.currentlyWorkingAt ? (
                                  <span style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.25rem',
                                    background: '#F0F9FF',
                                    color: '#0369A1',
                                    border: '1px solid #BAE6FD',
                                    borderRadius: 6,
                                    padding: '2px 8px',
                                    fontSize: '0.78rem',
                                    fontWeight: 700,
                                    whiteSpace: 'nowrap'
                                  }}>
                                    🏥 {n.currentlyWorkingAt}
                                  </span>
                                ) : (
                                  <span style={{ color: '#94A3B8', fontSize: '0.78rem' }}>—</span>
                                )}
                              </td>
                              <td style={{ minWidth: 170, maxWidth: 220 }}>
                                {Array.isArray(n.skills) && n.skills.length > 0 ? (
                                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '3px' }}>
                                    {n.skills.map((skill, sIdx) => (
                                      <span
                                        key={sIdx}
                                        style={{
                                          fontSize: '0.68rem',
                                          padding: '1px 6px',
                                          borderRadius: 4,
                                          background: '#F0FDF4',
                                          color: '#15803D',
                                          border: '1px solid #BBF7D0',
                                          fontWeight: 600,
                                          whiteSpace: 'nowrap'
                                        }}
                                      >
                                        ✓ {skill}
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <span style={{ color: '#94A3B8', fontSize: '0.74rem', fontStyle: 'italic' }}>None listed</span>
                                )}
                              </td>
                              <td>{n.experienceYears} Years</td>
                              <td style={{ minWidth: 205, verticalAlign: 'top' }}>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                                  {/* Visits Attended */}
                                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem' }}>
                                    <span style={{
                                      background: '#0F172A',
                                      color: '#F8FAFC',
                                      fontWeight: 800,
                                      fontSize: '0.75rem',
                                      padding: '2px 8px',
                                      borderRadius: 4,
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '4px'
                                    }}>
                                      🩺 <strong>{m.completedVisitsCount} Attended</strong>
                                    </span>
                                    <span style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 600 }}>
                                      ({m.activeVisitsCount} active)
                                    </span>
                                  </div>

                                  {/* Patient Ref & Patient Conv */}
                                  <div style={{
                                    background: '#F0F9FF',
                                    border: '1px solid #BAE6FD',
                                    borderRadius: 5,
                                    padding: '3px 7px',
                                    fontSize: '0.73rem',
                                    color: '#0369A1',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: '0.4rem'
                                  }} title="Patient Referrals: Total patient leads submitted vs converted completed visits">
                                    <span>Patient Ref: <strong style={{ color: '#0369A1', fontSize: '0.8rem' }}>{m.patientLeadsCount}</strong></span>
                                    <span style={{ color: '#0284C7', fontWeight: 800, background: '#E0F2FE', padding: '1px 5px', borderRadius: 4 }}>
                                      Patient Conv: {m.patientConvertedCount}
                                    </span>
                                  </div>

                                  {/* Nurse Lead & Nurse Converted */}
                                  <div style={{
                                    background: '#FAF5FF',
                                    border: '1px solid #E9D5FF',
                                    borderRadius: 5,
                                    padding: '3px 7px',
                                    fontSize: '0.73rem',
                                    color: '#6B21A8',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: '0.4rem'
                                  }} title="Colleague Nurse Referrals: Total colleague nurse leads vs approved/converted nurses">
                                    <span>Nurse Lead: <strong style={{ color: '#6B21A8', fontSize: '0.8rem' }}>{m.nurseLeadsCount}</strong></span>
                                    <span style={{ color: '#7E22CE', fontWeight: 800, background: '#F3E8FF', padding: '1px 5px', borderRadius: 4 }}>
                                      Nurse Converted: {m.nurseConvertedCount}
                                    </span>
                                  </div>
                                </div>
                              </td>
                              <td>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                  <strong style={{ color: '#D97706' }}>{m.totalPoints} pts</strong>
                                  <button
                                    type="button"
                                    onClick={async (e) => {
                                      e.stopPropagation();
                                      const added = prompt(`Adjust points for ${n.name} (enter number, e.g. 50, 100, or -50):`, '50');
                                      if (added !== null) {
                                        const num = parseInt(added, 10);
                                        if (!isNaN(num) && num !== 0) {
                                          const nextPoints = Math.max(0, (n.pointsEarned || 0) + num);
                                          await onUpdateNurseRecord?.(n.id, { pointsEarned: nextPoints });
                                          showToast(`Updated ${n.name}'s points to ${nextPoints} pts!`);
                                        }
                                      }
                                    }}
                                    title="Quick Adjust Points"
                                    style={{
                                      background: '#FEF3C7',
                                      border: '1px solid #FDE68A',
                                      color: '#D97706',
                                      borderRadius: 4,
                                      padding: '2px 6px',
                                      fontSize: '0.68rem',
                                      fontWeight: 800,
                                      cursor: 'pointer'
                                    }}
                                  >
                                    +pts
                                  </button>
                                </div>
                              </td>
                              <td style={{ color: '#047857', fontWeight: 800 }}>
                                ₹{m.receivedEarnings.toLocaleString('en-IN')}
                              </td>
                              <td style={{ color: '#92400E', fontWeight: 800 }}>
                                ₹{m.pendingEarnings.toLocaleString('en-IN')}
                                {onSaveNurseEarnings && (
                                  <button type="button" className="btn btn-outline btn-sm" style={{ display: 'block', marginTop: '0.25rem' }}
                                    onClick={() => setEarningsNurse(n)}>
                                    Earnings
                                  </button>
                                )}
                              </td>
                              <td>
                                {(() => {
                                  const isNurseApproved = isNurseApprovedStatus(n.status, n.certificateVerified);

                                  return (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', alignItems: 'flex-start' }}>
                                      {isNurseApproved ? (
                                        <span className="status-pill success" style={{ fontSize: '0.72rem', padding: '2px 8px' }}>
                                          Approved
                                        </span>
                                      ) : (
                                        <span className={`status-pill ${n.status === 'Rejected' ? 'danger' : 'warning'}`} style={{ fontSize: '0.72rem', padding: '2px 8px' }}>
                                          {n.status}
                                        </span>
                                      )}

                                      {/* Certificate Actions: View & Edit Certificate */}
                                      <div style={{ display: 'flex', gap: '0.3rem', alignItems: 'center', flexWrap: 'wrap' }}>
                                        {n.certificateUrl ? (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setAdminCertModalNurse(n);
                                              setCertUrlInput(n.certificateUrl || '');
                                              setIsEditingNurseCert(false);
                                              setAdminCertModalOpen(true);
                                            }}
                                            className="btn btn-sm"
                                            style={{
                                              fontSize: '0.72rem',
                                              padding: '0.22rem 0.55rem',
                                              background: '#EFF6FF',
                                              border: '1px solid #BFDBFE',
                                              color: '#1D4ED8',
                                              borderRadius: 5,
                                              display: 'inline-flex',
                                              alignItems: 'center',
                                              gap: '0.3rem',
                                              fontWeight: 700,
                                              cursor: 'pointer'
                                            }}
                                            title="View Nurse Certificate"
                                          >
                                            <Eye size={12} />
                                            <span>View</span>
                                          </button>
                                        ) : null}

                                        <button
                                          type="button"
                                          onClick={() => {
                                            setAdminCertModalNurse(n);
                                            setCertUrlInput(n.certificateUrl || '');
                                            setIsEditingNurseCert(true);
                                            setAdminCertModalOpen(true);
                                          }}
                                          className="btn btn-sm"
                                          style={{
                                            fontSize: '0.72rem',
                                            padding: '0.22rem 0.55rem',
                                            background: n.certificateUrl ? '#F8FAFC' : '#FEF3C7',
                                            border: n.certificateUrl ? '1px solid #CBD5E1' : '1px solid #FDE68A',
                                            color: n.certificateUrl ? '#334155' : '#B45309',
                                            borderRadius: 5,
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '0.3rem',
                                            fontWeight: 700,
                                            cursor: 'pointer'
                                          }}
                                          title="Edit or Replace Nurse Certificate"
                                        >
                                          <Edit2 size={12} />
                                          <span>{n.certificateUrl ? 'Edit Cert' : '+ Add Cert'}</span>
                                        </button>
                                      </div>

                                      {!isNurseApproved && (
                                        <button
                                          type="button"
                                          onClick={async () => {
                                            await onUpdateNurseRecord?.(n.id, { certificateVerified: true, status: 'Active' });
                                            try {
                                              await dbUpdateNurseById(n.id, { certificateVerified: true, status: 'Active' });
                                            } catch { }
                                            showToast(`Nurse "${n.name}" verified and approved!`);
                                          }}
                                          className="btn btn-sm btn-primary"
                                          style={{ fontSize: '0.7rem', padding: '0.2rem 0.55rem', background: '#0284C7', color: 'white', border: 'none', borderRadius: 4, cursor: 'pointer', fontWeight: 700 }}
                                        >
                                          Approve Nurse
                                        </button>
                                      )}
                                    </div>
                                  );
                                })()}
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditNurseModal(n)}
                                    title="Edit Nurse details in Supabase"
                                    style={{
                                      background: '#EFF6FF',
                                      border: '1px solid #BFDBFE',
                                      color: '#1D4ED8',
                                      padding: '0.3rem 0.45rem',
                                      borderRadius: 6,
                                      cursor: 'pointer',
                                      display: 'flex',
                                      alignItems: 'center'
                                    }}
                                  >
                                    <Edit2 size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteNurseClick(n)}
                                    title="Delete Nurse from Supabase"
                                    style={{
                                      background: '#FEF2F2',
                                      border: '1px solid #FECDD3',
                                      color: '#E11D48',
                                      padding: '0.3rem 0.45rem',
                                      borderRadius: 6,
                                      cursor: 'pointer',
                                      display: 'flex',
                                      alignItems: 'center'
                                    }}
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>
        );
      })()}

      {/* SERVICES & PRICING CATALOG TAB (FULL SUPABASE CRUD) */}
      {activeTab === 'services' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
              <div>
                <h3 className="card-title">Clinical Procedures Catalog & Tariff Rates</h3>
                <p style={{ fontSize: '0.82rem', color: 'var(--neutral-500)', margin: 0 }}>
                  Manage procedure prices, night surcharges, and Rx mandates synced with Supabase <code>services</code> table
                </p>
              </div>

              <button
                onClick={handleOpenCreateServiceModal}
                className="btn btn-danger btn-sm"
                style={{ borderRadius: 9999, fontWeight: 700, gap: '0.4rem' }}
              >
                <Plus size={16} />
                <span>Add New Procedure</span>
              </button>
            </div>

            {/* Filter & Search Toolbar */}
            <div style={{ padding: '0.85rem 1.25rem', borderBottom: '1px solid var(--neutral-200)', background: '#FAFAFA', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ position: 'relative', minWidth: 260, flex: 1 }}>
                <input
                  type="text"
                  placeholder="Search procedures by title, slug ID, or description..."
                  value={serviceSearch}
                  onChange={(e) => setServiceSearch(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.45rem 0.75rem 0.45rem 2rem',
                    fontSize: '0.85rem',
                    borderRadius: 8,
                    border: '1px solid #CBD5E1'
                  }}
                />
                <Search size={14} style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', color: 'var(--neutral-400)' }} />
              </div>
            </div>

            {/* Reorder Information Banner */}
            <div style={{
              margin: '0.75rem 1.25rem 0',
              padding: '0.65rem 1rem',
              background: '#EFF6FF',
              border: '1px solid #BFDBFE',
              borderRadius: 10,
              fontSize: '0.82rem',
              color: '#1E40AF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '0.5rem'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <span style={{ fontSize: '1rem' }}>↕️</span>
                <span>
                  <strong>Homepage Display Sequence:</strong> Use the <strong>▲ Up</strong> and <strong>▼ Down</strong> buttons in the <strong>Home Order</strong> column to change the order services appear on the main website.
                </span>
              </div>
              <span style={{ fontSize: '0.75rem', background: '#DBEAFE', color: '#1E40AF', padding: '2px 8px', borderRadius: 9999, fontWeight: 700 }}>
                Live Synced with Homepage
              </span>
            </div>

            {filteredServices.length === 0 ? (
              <EmptyState
                title="No Services Found"
                description={serviceSearch ? 'No services matched your search.' : 'No clinical procedures in Supabase catalog.'}
              />
            ) : (
              <>
                {renderBulkActionBar({
                  entityName: 'Services',
                  filteredIds: filteredServices.map((s) => s.id),
                  selectedSet: selectedServiceIds,
                  setSelectedSet: setSelectedServiceIds,
                  onDeleteMultiple: onDeleteMultipleServices
                })}
                <div className="table-responsive">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th style={{ width: 40, textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            checked={filteredServices.length > 0 && filteredServices.every((s) => selectedServiceIds.has(s.id))}
                            onChange={() => toggleSelectAll(filteredServices.map((s) => s.id), selectedServiceIds, setSelectedServiceIds)}
                            style={{ cursor: 'pointer', accentColor: '#E11D48', width: 16, height: 16 }}
                            title="Select / Deselect All Services"
                          />
                        </th>
                        <th style={{ width: 110, textAlign: 'center' }}>Home Order</th>
                        <th>Procedure ID & Title</th>
                        <th>Price / Visit</th>
                        <th>Night Surcharge</th>
                        <th>Prescription</th>
                        <th>Typical Duration</th>
                        <th>Badge</th>
                        <th style={{ textAlign: 'right' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredServices.map((s) => {
                        const isSelected = selectedServiceIds.has(s.id);
                        const orderIndex = sortedServices.findIndex((srv) => srv.id === s.id);
                        return (
                          <tr key={s.id} style={{ background: isSelected ? '#FFF1F2' : undefined }}>
                            <td style={{ textAlign: 'center', width: 40 }}>
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleItemSelection(s.id, setSelectedServiceIds)}
                                style={{ cursor: 'pointer', accentColor: '#E11D48', width: 16, height: 16 }}
                              />
                            </td>
                            <td style={{ textAlign: 'center', width: 110 }}>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                                <span style={{
                                  fontSize: '0.78rem',
                                  fontWeight: 800,
                                  background: '#F1F5F9',
                                  border: '1px solid #CBD5E1',
                                  padding: '2px 6px',
                                  borderRadius: 6,
                                  color: '#0F172A',
                                  minWidth: 26,
                                  textAlign: 'center'
                                }}>
                                  #{orderIndex >= 0 ? orderIndex + 1 : '—'}
                                </span>
                                <button
                                  type="button"
                                  disabled={orderIndex <= 0}
                                  onClick={() => handleMoveServiceOrder(s.id, 'up')}
                                  style={{
                                    border: '1px solid #CBD5E1',
                                    background: '#FFFFFF',
                                    borderRadius: 4,
                                    padding: '2px 6px',
                                    cursor: orderIndex <= 0 ? 'not-allowed' : 'pointer',
                                    fontSize: '0.72rem',
                                    fontWeight: 800,
                                    color: orderIndex <= 0 ? '#CBD5E1' : '#0284C7'
                                  }}
                                  title="Move Up on Home Screen & Booking List"
                                >
                                  ▲
                                </button>
                                <button
                                  type="button"
                                  disabled={orderIndex < 0 || orderIndex >= sortedServices.length - 1}
                                  onClick={() => handleMoveServiceOrder(s.id, 'down')}
                                  style={{
                                    border: '1px solid #CBD5E1',
                                    background: '#FFFFFF',
                                    borderRadius: 4,
                                    padding: '2px 6px',
                                    cursor: (orderIndex < 0 || orderIndex >= sortedServices.length - 1) ? 'not-allowed' : 'pointer',
                                    fontSize: '0.72rem',
                                    fontWeight: 800,
                                    color: (orderIndex < 0 || orderIndex >= sortedServices.length - 1) ? '#CBD5E1' : '#0284C7'
                                  }}
                                  title="Move Down on Home Screen & Booking List"
                                >
                                  ▼
                                </button>
                              </div>
                            </td>
                            <td>
                              <div><strong>{s.title}</strong></div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginTop: '2px' }}>
                                <code style={{ fontSize: '0.75rem', color: '#0369A1', background: '#F0F9FF', padding: '1px 6px', borderRadius: 4, border: '1px solid #BAE6FD', fontWeight: 600 }}>
                                  {s.id}
                                </code>
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditServiceModal(s)}
                                  style={{
                                    border: 'none',
                                    background: 'transparent',
                                    color: '#64748B',
                                    padding: '0 2px',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    fontSize: '0.68rem',
                                    fontWeight: 600
                                  }}
                                  title={`Edit SLUG / CODE ID (${s.id})`}
                                >
                                  <Edit2 size={11} style={{ marginRight: 2 }} />
                                  <span>Edit Slug</span>
                                </button>
                              </div>
                              {s.subtitle && <div style={{ fontSize: '0.74rem', color: 'var(--neutral-600)', marginTop: '2px' }}>{s.subtitle}</div>}
                            </td>
                            <td>
                              <div style={{ fontWeight: 800, color: 'var(--primary-navy-950)', fontSize: '0.95rem' }}>
                                {s.id === 'other' ? (
                                  <span style={{ color: '#64748B', fontSize: '0.85rem', fontWeight: 500 }}>—</span>
                                ) : (s.priceNumber === 0 || s.singleVisitPrice === 0) ? (
                                  <span style={{ color: '#059669', fontSize: '0.85rem' }}>{s.indicativePrice || '₹0'}</span>
                                ) : (
                                  `₹${s.priceNumber !== undefined ? s.priceNumber : (s.singleVisitPrice !== undefined ? s.singleVisitPrice : 0)}`
                                )}
                              </div>
                              <div style={{ fontSize: '0.72rem', color: 'var(--neutral-500)' }}>
                                {s.id === 'other' ? (
                                  ''
                                ) : (s.priceNumber === 0 || s.singleVisitPrice === 0) ? (
                                  (s.indicativePrice ? s.indicativePrice.replace(/•\s*₹0/g, '').trim() : 'Decided at visit')
                                ) : (
                                  'per home visit'
                                )}
                              </div>
                            </td>
                            <td>
                              <div style={{ fontSize: '0.84rem', fontWeight: 600, color: '#D97706' }}>
                                +₹{s.nightSurcharge || 399}
                              </div>
                              <div style={{ fontSize: '0.72rem', color: 'var(--neutral-500)' }}>after 8:00 PM</div>
                            </td>
                            <td>
                              <button
                                type="button"
                                onClick={async () => {
                                  if (onUpdateService) {
                                    await onUpdateService(s.id, { prescriptionRequired: !s.prescriptionRequired });
                                    showToast(`Updated ${s.title}: Rx is now ${!s.prescriptionRequired ? 'Mandatory' : 'Optional'}`);
                                  }
                                }}
                                style={{
                                  border: 'none',
                                  background: 'transparent',
                                  padding: 0,
                                  cursor: 'pointer',
                                  display: 'inline-flex'
                                }}
                                title="Click to toggle Mandatory Prescription on/off"
                              >
                                {s.prescriptionRequired ? (
                                  <span className="status-pill danger" style={{ fontSize: '0.74rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                                    <span>⚠️ Mandatory Rx</span>
                                    <span style={{ fontSize: '0.66rem', opacity: 0.85 }}>(Toggle)</span>
                                  </span>
                                ) : (
                                  <span className="status-pill success" style={{ fontSize: '0.74rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                                    <span>✓ No Rx Needed</span>
                                    <span style={{ fontSize: '0.66rem', opacity: 0.85 }}>(Toggle)</span>
                                  </span>
                                )}
                              </button>
                            </td>
                            <td>
                              <span style={{ fontSize: '0.82rem', color: 'var(--neutral-600)' }}>{s.duration || '45 - 60 mins'}</span>
                            </td>
                            <td>
                              {s.badge ? (
                                <span className="status-pill info" style={{ fontSize: '0.75rem' }}>{s.badge}</span>
                              ) : (
                                <span style={{ fontSize: '0.75rem', color: 'var(--neutral-400)' }}>—</span>
                              )}
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditServiceModal(s)}
                                  title="Edit Procedure in Supabase"
                                  style={{
                                    background: '#EFF6FF',
                                    border: '1px solid #BFDBFE',
                                    color: '#1D4ED8',
                                    padding: '0.3rem 0.45rem',
                                    borderRadius: 6,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center'
                                  }}
                                >
                                  <Edit2 size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteServiceClick(s)}
                                  title="Delete Procedure from Supabase"
                                  style={{
                                    background: '#FEF2F2',
                                    border: '1px solid #FECDD3',
                                    color: '#E11D48',
                                    padding: '0.3rem 0.45rem',
                                    borderRadius: 6,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center'
                                  }}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* LEADS CRM TAB (FULL SUPABASE CRUD + ADMIN REWARD DECISION) */}
      {activeTab === 'leads' && (
        <div className="card">
          <div className="card-header" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
            <div>
              <h3 className="card-title">All Referrals</h3>
              <p style={{ fontSize: '0.84rem', color: 'var(--neutral-500)', margin: 0 }}>
                Total: {leads.length} referrals ({leads.filter((l) => l.referralType !== 'nurse' && !l.referredNursePhone && !partnerLeadIds.has(l.id)).length} Patient, {leads.filter((l) => l.referralType === 'nurse' || Boolean(l.referredNursePhone)).length} Nurse, {partnerLeads.length} Partner) | Nurse rewards and partner commissions are shown separately
              </p>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                onClick={exportLeadsToCSV}
                className="btn btn-outline btn-sm"
                style={{ borderRadius: 9999, fontWeight: 700, gap: '0.4rem', borderColor: '#10B981', color: '#059669', background: '#ECFDF5' }}
              >
                <Download size={16} />
                <span>Export Referrals</span>
              </button>
              <button
                onClick={handleOpenCreateLeadModal}
                className="btn btn-danger btn-sm"
                style={{ borderRadius: 9999, fontWeight: 700, gap: '0.4rem' }}
              >
                <Plus size={16} />
                <span>Add Referral</span>
              </button>
            </div>
          </div>

          {/* Pending Approvals Notice Banner */}
          {(() => {
            const pendingAll = leads.filter((l) => l.status === 'Pending Approval');
            const pendingPatients = pendingAll.filter((l) => l.referralType !== 'nurse' && !l.referredNursePhone);
            const pendingNurses = pendingAll.filter((l) => l.referralType === 'nurse' || Boolean(l.referredNursePhone));

            if (pendingAll.length === 0) return null;

            let bannerTitle = '';
            if (pendingPatients.length > 0 && pendingNurses.length > 0) {
              bannerTitle = `${pendingPatients.length} Patient Referral(s) & ${pendingNurses.length} Nurse Referral(s) Waiting for Office Approval`;
            } else if (pendingNurses.length > 0) {
              bannerTitle = `${pendingNurses.length} Nurse Referral(s) Waiting for Office Approval`;
            } else {
              bannerTitle = `${pendingPatients.length} Patient Referral(s) Waiting for Office Approval`;
            }

            return (
              <div style={{
                margin: '0.85rem 1.25rem 0',
                padding: '0.85rem 1.15rem',
                background: 'linear-gradient(135deg, #ECFDF5 0%, #D1FAE5 100%)',
                border: '1px solid #10B981',
                borderRadius: 12,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '1rem',
                flexWrap: 'wrap'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                  <div style={{
                    width: 36,
                    height: 36,
                    borderRadius: '50%',
                    background: '#059669',
                    color: '#FFFFFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 900
                  }}>
                    <Award size={20} />
                  </div>
                  <div>
                    <div style={{ fontWeight: 800, color: '#065F46', fontSize: '0.94rem' }}>
                      {bannerTitle}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: '#047857' }}>
                      Click Approve below to automatically add +50 Reward Points to the referring nurse.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setLeadStatusFilter('Pending Approval')}
                  style={{
                    background: '#059669',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: 9999,
                    fontWeight: 700,
                    fontSize: '0.8rem',
                    padding: '0.45rem 1.1rem',
                    cursor: 'pointer'
                  }}
                >
                  Review Waiting ({pendingAll.length})
                </button>
              </div>
            );
          })()}

          {/* Filter & Search Toolbar */}
          <div style={{ padding: '0.85rem 1.25rem', borderBottom: '1px solid var(--neutral-200)', background: '#FAFAFA', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ position: 'relative', minWidth: 240, flex: 1 }}>
              <input
                type="text"
                placeholder="Search by patient name, nurse name, phone, or area..."
                value={leadSearch}
                onChange={(e) => setLeadSearch(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.45rem 0.75rem 0.45rem 2rem',
                  fontSize: '0.85rem',
                  borderRadius: 8,
                  border: '1px solid #CBD5E1'
                }}
              />
              <Search size={14} style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', color: 'var(--neutral-400)' }} />
            </div>

            {/* Quick Segmented Toggle for Referral Categories */}
            <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setLeadTypeFilter('all')}
                style={{
                  padding: '0.35rem 0.75rem',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  borderRadius: 20,
                  border: leadTypeFilter === 'all' ? '1px solid #0284C7' : '1px solid #CBD5E1',
                  background: leadTypeFilter === 'all' ? '#E0F2FE' : '#FFFFFF',
                  color: leadTypeFilter === 'all' ? '#0369A1' : '#475569',
                  cursor: 'pointer'
                }}
              >
                All ({leads.length})
              </button>
              <button
                type="button"
                onClick={() => setLeadTypeFilter('patient')}
                style={{
                  padding: '0.35rem 0.75rem',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  borderRadius: 20,
                  border: (leadTypeFilter === 'patient' || leadTypeFilter === 'patient-converted') ? '1px solid #0284C7' : '1px solid #CBD5E1',
                  background: (leadTypeFilter === 'patient' || leadTypeFilter === 'patient-converted') ? '#E0F2FE' : '#FFFFFF',
                  color: (leadTypeFilter === 'patient' || leadTypeFilter === 'patient-converted') ? '#0369A1' : '#475569',
                  cursor: 'pointer'
                }}
              >
                🩺 Patients ({leads.filter((l) => l.referralType !== 'nurse' && !l.referredNursePhone && !partnerLeadIds.has(l.id)).length})
              </button>
              <button
                type="button"
                onClick={() => setLeadTypeFilter('nurse')}
                style={{
                  padding: '0.35rem 0.75rem',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  borderRadius: 20,
                  border: (leadTypeFilter === 'nurse' || leadTypeFilter === 'nurse-converted') ? '1px solid #7C3AED' : '1px solid #CBD5E1',
                  background: (leadTypeFilter === 'nurse' || leadTypeFilter === 'nurse-converted') ? '#EDE9FE' : '#FFFFFF',
                  color: (leadTypeFilter === 'nurse' || leadTypeFilter === 'nurse-converted') ? '#6D28D9' : '#475569',
                  cursor: 'pointer'
                }}
              >
                👩‍⚕️ Nurses ({leads.filter((l) => l.referralType === 'nurse' || Boolean(l.referredNursePhone)).length})
              </button>
              <button
                type="button"
                onClick={() => setLeadTypeFilter('partner')}
                style={{
                  padding: '0.35rem 0.75rem',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  borderRadius: 20,
                  border: leadTypeFilter === 'partner' ? '1px solid #7C3AED' : '1px solid #CBD5E1',
                  background: leadTypeFilter === 'partner' ? '#EDE9FE' : '#FFFFFF',
                  color: leadTypeFilter === 'partner' ? '#6D28D9' : '#475569',
                  cursor: 'pointer'
                }}
              >
                🤝 Others / Partners ({partnerLeads.length})
              </button>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <span style={{ fontSize: '0.8rem', color: 'var(--neutral-600)', fontWeight: 600 }}>Filter:</span>
              <select
                value={leadTypeFilter}
                onChange={(e) => setLeadTypeFilter(e.target.value)}
                style={{
                  padding: '0.4rem 0.75rem',
                  fontSize: '0.82rem',
                  borderRadius: 8,
                  border: '1px solid #CBD5E1',
                  background: '#FFFFFF',
                  fontWeight: 600
                }}
              >
                <option value="all">All Referrals</option>
                <option value="patient">🩺 Patient Ref (All)</option>
                <option value="patient-converted">✓ Patient Conv (Completed)</option>
                <option value="nurse">👩‍⚕️ Nurse Lead (All)</option>
                <option value="nurse-converted">✓ Nurse Converted (Approved)</option>
                <option value="partner">🤝 Others / Partner Referrals ({partnerLeads.length})</option>
              </select>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <span style={{ fontSize: '0.8rem', color: 'var(--neutral-600)', fontWeight: 600 }}>Status:</span>
              <select
                value={leadStatusFilter}
                onChange={(e) => setLeadStatusFilter(e.target.value)}
                style={{
                  padding: '0.4rem 0.75rem',
                  fontSize: '0.82rem',
                  borderRadius: 8,
                  border: '1px solid #CBD5E1',
                  background: '#FFFFFF',
                  fontWeight: 600
                }}
              >
                <option value="all">All Lead Statuses ({leads.length})</option>
                <option value="Pending Approval">⏳ Pending Approval ({leads.filter((l) => l.status === 'Pending Approval').length})</option>
                <option value="Approved">✓ Approved</option>
                <option value="Converted">Converted</option>
                <option value="Submitted">Submitted</option>
                <option value="Assigned">Assigned</option>
                <option value="Rejected">Rejected</option>
                <option value="Lost">Lost</option>
              </select>
            </div>
          </div>

          {filteredLeads.length === 0 ? (
            <EmptyState
              title="No Nurse Leads Recorded"
              description={leadSearch ? 'No leads matched your search query.' : 'No nurse leads have been registered yet.'}
            />
          ) : (
            <>
              {renderBulkActionBar({
                entityName: 'Leads',
                filteredIds: filteredLeads.map((l) => l.id),
                selectedSet: selectedLeadIds,
                setSelectedSet: setSelectedLeadIds,
                onDeleteMultiple: onDeleteMultipleLeads
              })}
              <div className="table-responsive">
                <AdminTablePagination label="Referrals" {...referralsPage} />
                <table className="data-table">
                  <thead>
                    <tr>
                      <th style={{ width: 40, textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={filteredLeads.length > 0 && filteredLeads.every((l) => selectedLeadIds.has(l.id))}
                          onChange={() => toggleSelectAll(filteredLeads.map((l) => l.id), selectedLeadIds, setSelectedLeadIds)}
                          style={{ cursor: 'pointer', accentColor: '#E11D48', width: 16, height: 16 }}
                          aria-label="Select all matching Leads across pages"
                        />
                      </th>
                      <th>Lead ID</th>
                      <th style={{ minWidth: 90 }}>Category</th>
                      <th style={{ minWidth: 160 }}>
                        {leadTypeFilter === 'patient' || leadTypeFilter === 'patient-converted'
                          ? 'Patient Name'
                          : leadTypeFilter === 'nurse' || leadTypeFilter === 'nurse-converted'
                            ? 'Referred Nurse'
                            : 'Referred Name (Patient / Nurse)'}
                      </th>
                      <th>Phone</th>
                      <th>Service / Details</th>
                      <th>Area</th>
                      <th>Referred by</th>
                      <th>Reward</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {referralsPage.rows.map((l) => {
                      const isNurseRef = l.referralType === 'nurse' || Boolean(l.referredNursePhone);
                      const isPartnerRef = isPartnerReferral(l);
                      const partnerUser = isPartnerRef
                        ? doctorsList.find(d => d.id === l.partnerId || (l.nurseId && d.id === l.nurseId) || (d.phone && (l.nursePhone || l.referredNursePhone) && d.phone.replace(/\D/g, '') === (l.nursePhone || l.referredNursePhone || '').replace(/\D/g, '')))
                        : null;
                      const partnerCommissionRate = (partnerUser && partnerUser.commissionPercent !== undefined)
                        ? Number(partnerUser.commissionPercent)
                        : (Number(l.partnerCommissionPercent) || 0);
                      const partnerDisplayName = partnerUser?.name || l.nurseName || 'Referral Partner';
                      const matchingNurse = isNurseRef ? findMatchingNurseForLead(l, nurses) : undefined;
                      const visitState = getReferralVisitState(l, bookings);
                      const matchingBooking = visitState.booking;

                      const referringNurse = nurses.find((n) => {
                        if (n.id === l.nurseId) return true;
                        const lCode = (l.nurseId || '').toUpperCase();
                        const nCode = (n.referralCode || '').toUpperCase();
                        if (lCode && (nCode === lCode || nCode.replace(/^XN-?/, '') === lCode.replace(/^XN-?/, ''))) return true;
                        const nPhone = (n.phone || '').replace(/\D/g, '');
                        const lNursePhone = (l.nurseId || '').replace(/\D/g, '');
                        if (nPhone && lNursePhone && (nPhone === lNursePhone || nPhone.endsWith(lNursePhone) || lNursePhone.endsWith(nPhone))) return true;
                        if (l.nurseName && n.name.toLowerCase().trim() === l.nurseName.toLowerCase().trim()) return true;
                        return false;
                      });

                      const isNurseAlreadyApproved = Boolean(
                        l.status === 'Approved' ||
                        l.status === 'Converted' ||
                        (matchingNurse && matchingNurse.certificateVerified && matchingNurse.status === 'Active')
                      );

                      const isPatientAlreadyApproved = Boolean(
                        l.status === 'Approved' ||
                        l.status === 'Converted' ||
                        (matchingBooking && matchingBooking.status !== 'Pending' && matchingBooking.status !== 'Rejected' && matchingBooking.status !== 'Cancelled')
                      );

                      const isPatientCompleted = Boolean(
                        l.status === 'Converted' ||
                        (matchingBooking && matchingBooking.status === 'Completed')
                      );

                      const isApproved = isNurseRef ? isNurseAlreadyApproved : (l.status === 'Approved' || isPatientAlreadyApproved);
                      const isRejected = l.status === 'Rejected' || (matchingBooking && (matchingBooking.status === 'Rejected' || matchingBooking.status === 'Cancelled'));
                      const isPending = !isApproved && !isRejected;
                      const isSelected = selectedLeadIds.has(l.id);

                      return (
                        <tr
                          key={l.id}
                          style={{
                            background: isSelected ? '#FFF1F2' : (isPending ? '#FFFDF5' : undefined),
                            borderLeft: isSelected ? '4px solid #E11D48' : (isPending ? '4px solid #F59E0B' : undefined)
                          }}
                        >
                          <td style={{ textAlign: 'center', width: 40 }}>
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleItemSelection(l.id, setSelectedLeadIds)}
                              style={{ cursor: 'pointer', accentColor: '#E11D48', width: 16, height: 16 }}
                            />
                          </td>
                          <td>
                            <strong style={{ fontFamily: 'monospace' }}>{l.id}</strong>
                            <div style={{ fontSize: '0.75rem', color: 'var(--neutral-500)', marginTop: '0.2rem' }}>
                              {l.submittedAt ? (
                                <>
                                  <div>{formatDateDDMMYY(l.submittedAt)}</div>
                                  <div style={{ fontSize: '0.68rem', color: 'var(--neutral-400)' }}>
                                    {formatTimeOnly(l.submittedAt)}
                                  </div>
                                </>
                              ) : (
                                'Recent'
                              )}
                            </div>
                          </td>
                          <td style={{ verticalAlign: 'middle' }}>
                            {isPartnerRef ? (
                              <span style={{
                                fontSize: '0.72rem',
                                fontWeight: 800,
                                textTransform: 'uppercase',
                                padding: '3px 8px',
                                borderRadius: 6,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.25rem',
                                background: '#EDE9FE',
                                color: '#6D28D9',
                                border: '1px solid #DDD6FE'
                              }}>
                                🤝 Partner patient
                              </span>
                            ) : isNurseRef ? (
                              <span style={{
                                fontSize: '0.72rem',
                                fontWeight: 800,
                                textTransform: 'uppercase',
                                padding: '3px 8px',
                                borderRadius: 6,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.25rem',
                                background: '#EDE9FE',
                                color: '#6D28D9',
                                border: '1px solid #DDD6FE'
                              }}>
                                👩‍⚕️ Nurse
                              </span>
                            ) : (
                              <span style={{
                                fontSize: '0.72rem',
                                fontWeight: 800,
                                textTransform: 'uppercase',
                                padding: '3px 8px',
                                borderRadius: 6,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.25rem',
                                background: '#E0F2FE',
                                color: '#0369A1',
                                border: '1px solid #BAE6FD'
                              }}>
                                🩺 Nurse-referred patient
                              </span>
                            )}
                          </td>
                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                              <div style={{ fontWeight: 700, fontSize: '0.92rem', color: '#0F172A' }}>
                                {isNurseRef ? (l.referredNurseName || l.patientName || 'Nurse Colleague') : (l.patientName || 'Patient')}
                              </div>
                              <div style={{ fontSize: '0.74rem', color: '#64748B' }}>
                                {isNurseRef ? (
                                  <span>Colleague Nurse Referral {l.experienceYears ? `• ${l.experienceYears} yrs exp` : ''}</span>
                                ) : (
                                  <span>
                                    {l.patientGender ? `${l.patientGender}` : (isPartnerRef ? 'Patient referred by a partner' : 'Patient referred by a nurse')}
                                    {l.patientAge ? ` • Age ${l.patientAge}` : ''}
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td>
                            {isRejected ? (
                              <span style={{ color: '#94A3B8', fontSize: '0.74rem' }}>✕ Contact Hidden (Rejected)</span>
                            ) : (
                              <div style={{ fontWeight: 600, color: '#334155' }}>
                                {isNurseRef ? (l.referredNursePhone || l.patientPhone) : l.patientPhone}
                              </div>
                            )}
                          </td>
                          <td>
                            {isNurseRef ? (
                              <div>
                                <div style={{ fontWeight: 600, color: '#5B21B6' }}>
                                  {l.qualification || 'Qualification not provided'}
                                </div>
                                <div style={{ fontSize: '0.72rem', color: '#7C3AED' }}>
                                  {l.experienceYears != null ? `${l.experienceYears} Yrs Experience` : 'Experience not provided'}
                                </div>
                              </div>
                            ) : (
                              <div>
                                <div style={{ fontWeight: 600, color: '#0369A1' }}>
                                  {l.serviceTitle || (services.find((s) => s.id === l.serviceId)?.title) || 'Service not selected'}
                                </div>
                                <div style={{ fontSize: '0.72rem', color: 'var(--neutral-500)' }}>
                                  {l.leadValueRupees != null ? `Value: ₹${l.leadValueRupees}` : 'Value not provided'}
                                </div>
                              </div>
                            )}
                          </td>
                          <td>
                            {(() => {
                              const refCandidate = (l.referralType === 'nurse' || l.referredNursePhone)
                                ? nurses.find((n) =>
                                  (l.referredNursePhone && n.phone && n.phone.replace(/\D/g, '') === l.referredNursePhone.replace(/\D/g, '')) ||
                                  (l.referredNurseName && n.name.toLowerCase() === l.referredNurseName.toLowerCase()) ||
                                  (l.patientName && n.name.toLowerCase() === l.patientName.toLowerCase())
                                )
                                : null;
                              const displayArea = isPartnerRef
                                ? (l.area && l.area !== 'Gachibowli' && l.area !== 'Hyderabad Central' ? l.area : (partnerUser?.serviceArea && partnerUser.serviceArea !== 'Gachibowli' ? partnerUser.serviceArea : (partnerUser?.city || 'Hyderabad')))
                                : ((refCandidate?.serviceArea && refCandidate.serviceArea !== 'Hyderabad Central')
                                  ? refCandidate.serviceArea
                                  : (l.area && l.area !== 'Hyderabad Central' && l.area !== 'Gachibowli' ? l.area : (refCandidate?.serviceArea || l.area || 'Hyderabad Central')));

                              return (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                                  <MapPin size={13} style={{ color: 'var(--neutral-500)' }} />
                                  <span>{displayArea}</span>
                                </div>
                              );
                            })()}
                            {l.fullAddress && (
                              <div style={{ fontSize: '0.72rem', color: 'var(--neutral-500)', marginTop: '0.15rem' }}>
                                {l.fullAddress}
                              </div>
                            )}
                            {l.notes && (
                              <div style={{ fontSize: '0.7rem', color: '#0369A1', background: '#F0F9FF', padding: '3px 6px', borderRadius: 4, marginTop: '0.3rem', fontStyle: 'italic', maxWidth: 180 }}>
                                "{l.notes.length > 50 ? l.notes.substring(0, 50) + '...' : l.notes}"
                              </div>
                            )}
                          </td>
                          <td>
                            {isPartnerRef ? (
                              <div>
                                <div style={{ fontWeight: 700, color: '#0F172A', fontSize: '0.9rem' }}>{partnerDisplayName}</div>
                                <div style={{ fontSize: '0.72rem', color: '#7C3AED', fontWeight: 700 }}>
                                  Partner ({partnerCommissionRate}%)
                                </div>
                              </div>
                            ) : (
                              <>
                                <div style={{ fontWeight: 600 }}>{referringNurse ? `${referringNurse.name} (${referringNurse.referralCode || referringNurse.id})` : (l.nurseName || l.nurseId || 'Unknown')}</div>
                                {referringNurse && (
                                  <div style={{ fontSize: '0.72rem', color: 'var(--neutral-500)' }}>
                                    Station: {referringNurse.serviceArea}
                                  </div>
                                )}
                              </>
                            )}
                          </td>
                          <td>
                            {isRejected ? (
                              <span style={{ color: 'var(--neutral-400)', fontSize: '0.8rem' }}>0 pts (Rejected)</span>
                            ) : isPartnerRef ? (
                              <div>
                                <strong style={{ color: '#059669', fontSize: '0.9rem' }}>
                                  ₹{getPartnerCommission(l, partnerUser).amount.toLocaleString('en-IN')}
                                </strong>
                                <div style={{ fontSize: '0.72rem', color: '#7C3AED', fontWeight: 600, marginTop: '2px' }}>
                                  {partnerCommissionRate}% Commission
                                </div>
                                <div style={{ fontSize: '0.7rem', color: 'var(--neutral-500)' }}>
                                  {Number(l.billedAmount) > 0 ? `Billed: ₹${Number(l.billedAmount).toLocaleString('en-IN')}` : 'Pending billing'}
                                </div>
                              </div>
                            ) : (
                              <div>
                                <strong style={{ color: '#059669', fontSize: '0.9rem' }}>
                                  +{l.pointsAwarded ?? 0} pts
                                </strong>
                                {l.referralType !== 'nurse' && !l.referredNursePhone ? (
                                  <div style={{ fontSize: '0.74rem', color: '#0284C7', fontWeight: 700, marginTop: '2px' }}>
                                    + ₹{l.referralCommissionRupees ?? 0} (10%)
                                  </div>
                                ) : (
                                  <div style={{ fontSize: '0.72rem', color: '#7C3AED', fontWeight: 600, marginTop: '2px' }}>
                                    + ₹{l.referralCommissionRupees ?? 0} Bonus
                                  </div>
                                )}
                              </div>
                            )}
                          </td>
                          <td>
                            <span className={`status-pill ${isApproved ? 'success' :
                              isPending ? 'warning' :
                                isRejected ? 'danger' :
                                  l.status === 'Submitted' ? 'info' : 'neutral'
                              }`}>
                              {!isNurseRef ? visitState.label : isPending ? '⏳ Waiting Approval' :
                                l.status === 'Converted' ? '✓ Completed' :
                                  (isApproved && (l.referralType !== 'nurse' && !l.referredNursePhone)) ? '✓ Approved (Booking Queued)' :
                                    isApproved ? '✓ Approved' :
                                      isRejected ? '✕ Rejected' : l.status}
                            </span>
                            {isRejected && (l.rejectionReason || l.adminNotes) && (
                              <div style={{ fontSize: '0.72rem', color: '#B91C1C', background: '#FEF2F2', border: '1px solid #FECACA', padding: '3px 6px', borderRadius: 4, marginTop: '0.35rem', maxWidth: 220 }}>
                                <strong>Reason:</strong> {l.rejectionReason || l.adminNotes}
                              </div>
                            )}
                            {!isRejected && l.adminNotes && (
                              <div style={{ fontSize: '0.7rem', color: 'var(--neutral-500)', marginTop: '0.2rem', maxWidth: 160 }} title={l.adminNotes}>
                                Note: {l.adminNotes.length > 28 ? l.adminNotes.slice(0, 25) + '...' : l.adminNotes}
                              </div>
                            )}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                              {isPending && isPartnerRef && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (onUpdateLead) {
                                      const billed = Number(l.billedAmount) || 0;
                                      const commPct = partnerCommissionRate;
                                      const commRupees = Number(l.referralCommissionRupees) > 0
                                        ? Number(l.referralCommissionRupees)
                                        : Math.round((billed * commPct) / 100);
                                      await onUpdateLead(l.id, {
                                        status: 'Approved',
                                        referralCommissionRupees: commRupees
                                      });
                                      showToast(`✓ Partner referral for ${l.patientName} approved!`);
                                    }
                                  }}
                                  style={{
                                    background: 'linear-gradient(135deg, #059669 0%, #047857 100%)',
                                    color: '#FFFFFF',
                                    border: 'none',
                                    borderRadius: 8,
                                    padding: '0.35rem 0.75rem',
                                    fontWeight: 700,
                                    fontSize: '0.78rem',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.3rem',
                                    boxShadow: '0 2px 5px rgba(5,150,105,0.25)'
                                  }}
                                  title="Approve Partner Referral"
                                >
                                  <CheckCircle size={13} />
                                  <span>Accept Lead</span>
                                </button>
                              )}
                              {isPending && !isPartnerRef && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenApproveModal(l)}
                                  style={{
                                    background: 'linear-gradient(135deg, #059669 0%, #047857 100%)',
                                    color: '#FFFFFF',
                                    border: 'none',
                                    borderRadius: 8,
                                    padding: '0.35rem 0.75rem',
                                    fontWeight: 700,
                                    fontSize: '0.78rem',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.3rem',
                                    boxShadow: '0 2px 5px rgba(5,150,105,0.25)'
                                  }}
                                  title="Approve Referral (+50 Points)"
                                >
                                  <CheckCircle size={13} />
                                  <span>Approve (+50 Pts)</span>
                                </button>
                              )}

                              {isApproved && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenApproveModal(l)}
                                  style={{
                                    background: '#F0FDF4',
                                    border: '1px solid #BBF7D0',
                                    color: '#166534',
                                    borderRadius: 6,
                                    padding: '0.28rem 0.55rem',
                                    fontWeight: 700,
                                    fontSize: '0.72rem',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.25rem'
                                  }}
                                  title="Edit Referral"
                                >
                                  <Award size={12} />
                                  <span>Edit</span>
                                </button>
                              )}

                              {visitState.canAssign && (
                                <button
                                  type="button"
                                  onClick={() => handleQuickAssignLead(l)}
                                  style={{
                                    background: '#0284C7',
                                    color: '#FFFFFF',
                                    border: 'none',
                                    borderRadius: 6,
                                    padding: '0.3rem 0.65rem',
                                    fontWeight: 700,
                                    fontSize: '0.74rem',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.3rem',
                                    boxShadow: '0 2px 5px rgba(2,132,199,0.25)'
                                  }}
                                  title="Dispatch / Assign Local Nurse to this Patient"
                                >
                                  <Shuffle size={12} />
                                  <span>🚗 Assign Nurse</span>
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => handleOpenEditLeadModal(l)}
                                title="Edit Lead in Supabase"
                                style={{
                                  background: '#EFF6FF',
                                  border: '1px solid #BFDBFE',
                                  color: '#1D4ED8',
                                  padding: '0.3rem 0.45rem',
                                  borderRadius: 6,
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center'
                                }}
                              >
                                <Edit2 size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteLeadClick(l)}
                                title="Delete Lead from Supabase"
                                style={{
                                  background: '#FEF2F2',
                                  border: '1px solid #FECDD3',
                                  color: '#E11D48',
                                  padding: '0.3rem 0.45rem',
                                  borderRadius: 6,
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center'
                                }}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* OTHERS / PARTNERS & CONSULTATIONS TAB */}
      {activeTab === 'consultations' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>

          {/* Sub-Tabs Navigation */}
          <div style={{
            display: 'flex',
            gap: '0.5rem',
            borderBottom: '2px solid #E2E8F0',
            paddingBottom: '0.65rem',
            flexWrap: 'wrap',
            alignItems: 'center'
          }}>
            <button
              type="button"
              onClick={() => setPartnerSubTab('partners')}
              style={{
                padding: '0.55rem 1.15rem',
                borderRadius: 10,
                fontWeight: 700,
                fontSize: '0.88rem',
                border: partnerSubTab === 'partners' ? '1px solid #0F172A' : '1px solid #E2E8F0',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                background: partnerSubTab === 'partners' ? '#0F172A' : '#FFFFFF',
                color: partnerSubTab === 'partners' ? '#FFFFFF' : '#475569',
                boxShadow: partnerSubTab === 'partners' ? '0 2px 6px rgba(15,23,42,0.15)' : 'none',
                transition: 'all 0.15s ease'
              }}
            >
              <Users size={16} />
              <span>👥 Partner Accounts ({doctorsList.length})</span>
              {pendingDoctorsCount > 0 && (
                <span style={{
                  background: '#EF4444',
                  color: '#FFFFFF',
                  padding: '2px 7px',
                  borderRadius: 9999,
                  fontSize: '0.72rem',
                  fontWeight: 800
                }}>
                  {pendingDoctorsCount} Pending
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setPartnerSubTab('referrals')}
              style={{
                padding: '0.55rem 1.15rem',
                borderRadius: 10,
                fontWeight: 700,
                fontSize: '0.88rem',
                border: partnerSubTab === 'referrals' ? '1px solid #0F172A' : '1px solid #E2E8F0',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                background: partnerSubTab === 'referrals' ? '#0F172A' : '#FFFFFF',
                color: partnerSubTab === 'referrals' ? '#FFFFFF' : '#475569',
                boxShadow: partnerSubTab === 'referrals' ? '0 2px 6px rgba(15,23,42,0.15)' : 'none',
                transition: 'all 0.15s ease'
              }}
            >
              <Award size={16} />
              <span>⭐ Partner Patient Referrals ({partnerLeads.length})</span>
              {pendingPartnerLeadsCount > 0 && (
                <span style={{
                  background: '#F59E0B',
                  color: '#FFFFFF',
                  padding: '2px 7px',
                  borderRadius: 9999,
                  fontSize: '0.72rem',
                  fontWeight: 800
                }}>
                  {pendingPartnerLeadsCount} Pending
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setPartnerSubTab('consultations')}
              style={{
                padding: '0.55rem 1.15rem',
                borderRadius: 10,
                fontWeight: 700,
                fontSize: '0.88rem',
                border: partnerSubTab === 'consultations' ? '1px solid #0F172A' : '1px solid #E2E8F0',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                background: partnerSubTab === 'consultations' ? '#0F172A' : '#FFFFFF',
                color: partnerSubTab === 'consultations' ? '#FFFFFF' : '#475569',
                boxShadow: partnerSubTab === 'consultations' ? '0 2px 6px rgba(15,23,42,0.15)' : 'none',
                transition: 'all 0.15s ease'
              }}
            >
              <Stethoscope size={16} />
              <span>🩺 Doctor Consultations ({consultations.length})</span>
            </button>
          </div>

          {/* SUB-TAB 1: REGISTERED PARTNERS (DOCTORS, CLINICS, PHARMACIES, REFERRAL AGENTS) */}
          {partnerSubTab === 'partners' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {pendingDoctorsCount > 0 && (
                <div style={{
                  background: '#FFFBEB',
                  border: '1px solid #FDE68A',
                  borderRadius: 12,
                  padding: '1rem 1.25rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '1rem',
                  flexWrap: 'wrap'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <Clock size={20} style={{ color: '#D97706', flexShrink: 0 }} />
                    <div>
                      <div style={{ fontWeight: 800, color: '#92400E', fontSize: '0.92rem' }}>
                        {pendingDoctorsCount} Partner Registration{pendingDoctorsCount > 1 ? 's' : ''} Awaiting Admin Approval
                      </div>
                      <div style={{ fontSize: '0.8rem', color: '#B45309', marginTop: '2px' }}>
                        Newly registered partners cannot log in until you verify and approve their profile.
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPartnerStatusFilter('Pending Verification')}
                    className="btn btn-sm"
                    style={{
                      background: '#D97706',
                      color: '#FFFFFF',
                      border: 'none',
                      fontWeight: 700,
                      fontSize: '0.8rem',
                      borderRadius: 6,
                      padding: '0.4rem 0.95rem'
                    }}
                  >
                    View Pending ({pendingDoctorsCount})
                  </button>
                </div>
              )}

              {/* Metric Summary Cards */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: '1rem'
              }}>
                <div className="card" style={{ padding: '1rem 1.25rem', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 12 }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>
                    Total Partners
                  </div>
                  <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#0F172A', marginTop: '0.25rem' }}>
                    {doctorsList.length}
                  </div>
                  <div style={{ fontSize: '0.74rem', color: '#64748B', marginTop: '0.2rem' }}>
                    Doctors, clinics & agents
                  </div>
                </div>

                <div className="card" style={{ padding: '1rem 1.25rem', background: pendingDoctorsCount > 0 ? '#FEF3C7' : '#F8FAFC', border: pendingDoctorsCount > 0 ? '1px solid #FCD34D' : '1px solid #E2E8F0', borderRadius: 12 }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 700, color: pendingDoctorsCount > 0 ? '#92400E' : '#64748B', textTransform: 'uppercase' }}>
                    Pending Verification
                  </div>
                  <div style={{ fontSize: '1.65rem', fontWeight: 800, color: pendingDoctorsCount > 0 ? '#B45309' : '#0F172A', marginTop: '0.25rem' }}>
                    {pendingDoctorsCount}
                  </div>
                  <div style={{ fontSize: '0.74rem', color: pendingDoctorsCount > 0 ? '#92400E' : '#64748B', marginTop: '0.2rem' }}>
                    Waiting for approval
                  </div>
                </div>

                <div className="card" style={{ padding: '1rem 1.25rem', background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: 12 }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#166534', textTransform: 'uppercase' }}>
                    Active / Verified
                  </div>
                  <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#15803D', marginTop: '0.25rem' }}>
                    {doctorsList.filter((d) => parseUserStatus(d) === 'Active').length}
                  </div>
                  <div style={{ fontSize: '0.74rem', color: '#166534', marginTop: '0.2rem' }}>
                    Can log in & refer patients
                  </div>
                </div>

                <div className="card" style={{ padding: '1rem 1.25rem', background: '#FAF5FF', border: '1px solid #E9D5FF', borderRadius: 12 }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#6B21A8', textTransform: 'uppercase' }}>
                    Patient Referrals
                  </div>
                  <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#7E22CE', marginTop: '0.25rem' }}>
                    {partnerLeads.length}
                  </div>
                  <div style={{ fontSize: '0.74rem', color: '#6B21A8', marginTop: '0.2rem' }}>
                    Total leads generated
                  </div>
                </div>
              </div>

              {/* Partners Roster Card */}
              <div className="card">
                <div className="card-header" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
                  <div>
                    <h3 className="card-title">Registered Referral Partners & Affiliates</h3>
                    <p style={{ fontSize: '0.82rem', color: 'var(--neutral-500)', margin: 0 }}>
                      Manage login credentials, set commission percentages (e.g. 10%, 20%), and approve pending partner accounts.
                    </p>
                  </div>

                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingUser(null);
                        setUserForm({
                          id: 'user_doc_' + Date.now().toString().slice(-6),
                          name: '',
                          phone: '',
                          email: '',
                          role: 'doctor',
                          identifier: '',
                          pin: '1234',
                          designation: '',
                          serviceArea: 'Hyderabad Multi-Zone',
                          status: 'Active',
                          commissionPercent: 10
                        });
                        setIsUserModalOpen(true);
                      }}
                      className="btn btn-danger btn-sm"
                      style={{ borderRadius: 9999, fontWeight: 700, gap: '0.4rem' }}
                    >
                      <Plus size={16} />
                      <span>Add Partner</span>
                    </button>
                  </div>
                </div>

                {/* Filter & Search Toolbar */}
                <div style={{
                  padding: '0.85rem 1.25rem',
                  borderBottom: '1px solid var(--neutral-200)',
                  background: '#FAFAFA',
                  display: 'flex',
                  gap: '0.75rem',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between'
                }}>
                  <div style={{ position: 'relative', minWidth: 260, flex: 1 }}>
                    <input
                      type="text"
                      value={partnerSearch}
                      onChange={(e) => setPartnerSearch(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '0.45rem 0.75rem 0.45rem 2rem',
                        fontSize: '0.85rem',
                        borderRadius: 8,
                        border: '1px solid #CBD5E1'
                      }}
                    />
                    <Search size={14} style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', color: 'var(--neutral-400)' }} />
                  </div>

                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.8rem', color: 'var(--neutral-600)', fontWeight: 600 }}>Status:</span>
                    <select
                      value={partnerStatusFilter}
                      onChange={(e) => setPartnerStatusFilter(e.target.value as any)}
                      style={{
                        padding: '0.4rem 0.75rem',
                        fontSize: '0.82rem',
                        borderRadius: 8,
                        border: '1px solid #CBD5E1',
                        background: '#FFFFFF',
                        fontWeight: 600
                      }}
                    >
                      <option value="all">All Partners ({doctorsList.length})</option>
                      <option value="Pending Verification">⏳ Pending Verification ({pendingDoctorsCount})</option>
                      <option value="Active">✓ Active ({doctorsList.filter(d => parseUserStatus(d) === 'Active').length})</option>
                      <option value="Rejected">✕ Rejected ({doctorsList.filter(d => parseUserStatus(d) === 'Rejected').length})</option>
                    </select>
                  </div>
                </div>

                {/* Partners Table */}
                {filteredDoctorsList.length === 0 ? (
                  <EmptyState
                    title="No Partners Found"
                    description={partnerSearch ? 'No partners matched your search query.' : 'No referral partners registered yet.'}
                  />
                ) : (
                  <div className="table-responsive">
                    <AdminTablePagination label="Partners" {...partnersPage} />
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Partner Name</th>
                          <th>Profession / Designation</th>
                          <th>Currently Working At</th>
                          <th>Phone / Login</th>
                          <th>Security PIN</th>
                          <th>Commission %</th>
                          <th>Status</th>
                          <th style={{ textAlign: 'right' }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {partnersPage.rows.map((doc) => {
                          const docStatus = parseUserStatus(doc);
                          const isPending = docStatus === 'Pending Verification';
                          const isRevealed = revealedPinIds[doc.id];
                          const rawDesignation = cleanUserDesignation(doc.designation);
                          const professionText = doc.profession || (rawDesignation.includes('•') ? rawDesignation.split('•')[0]?.trim() : rawDesignation) || 'Healthcare Professional';
                          const workplaceText = doc.currentlyWorkingAt || (rawDesignation.includes('•') ? rawDesignation.split('•')[1]?.trim() : '') || '—';

                          return (
                            <tr key={doc.id} style={{ background: isPending ? '#FFFDF5' : undefined, borderLeft: isPending ? '4px solid #F59E0B' : undefined }}>
                              <td>
                                <div style={{ fontWeight: 700, color: '#0F172A', fontSize: '0.92rem' }}>
                                  {doc.name}
                                </div>
                                <div style={{ fontSize: '0.74rem', color: '#64748B' }}>
                                  ID: {doc.id}
                                </div>
                              </td>
                              <td>
                                <div style={{ fontWeight: 600, color: '#1E293B', fontSize: '0.86rem' }}>
                                  {professionText}
                                </div>
                              </td>
                              <td>
                                <div style={{ fontSize: '0.84rem', color: '#475569' }}>
                                  {workplaceText}
                                </div>
                              </td>
                              <td>
                                <div style={{ fontWeight: 600, color: '#0F172A' }}>
                                  {doc.phone || doc.email || '—'}
                                </div>
                                {doc.email && doc.phone && (
                                  <div style={{ fontSize: '0.74rem', color: '#64748B' }}>
                                    {doc.email}
                                  </div>
                                )}
                              </td>
                              <td>
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                                  <span style={{
                                    fontFamily: 'monospace',
                                    fontWeight: 700,
                                    fontSize: '0.95rem',
                                    letterSpacing: '0.15em',
                                    background: '#F1F5F9',
                                    padding: '2px 8px',
                                    borderRadius: 6,
                                    color: '#0F172A'
                                  }}>
                                    {isRevealed ? (doc.pin || '1234') : '••••'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => togglePinVisibility(doc.id)}
                                    title={isRevealed ? 'Hide PIN' : 'Reveal PIN'}
                                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B', padding: 2 }}
                                  >
                                    {isRevealed ? <EyeOff size={14} /> : <Eye size={14} />}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(doc.pin || '1234');
                                      showToast('PIN copied to clipboard!');
                                    }}
                                    title="Copy PIN"
                                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B', padding: 2 }}
                                  >
                                    <Copy size={13} />
                                  </button>
                                </div>
                              </td>
                              <td>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                  <select
                                    value={doc.commissionPercent !== undefined ? doc.commissionPercent : 10}
                                    onChange={async (e) => {
                                      const newPct = Number(e.target.value) || 10;
                                      if (onUpdateAppUser) {
                                        await onUpdateAppUser(doc.id, { commissionPercent: newPct });
                                        showToast(`Updated ${doc.name}'s commission to ${newPct}%!`);
                                      }
                                    }}
                                    style={{
                                      fontSize: '0.8rem',
                                      fontWeight: 700,
                                      padding: '0.25rem 0.5rem',
                                      borderRadius: 6,
                                      border: '1px solid #CBD5E1',
                                      background: '#FFFFFF',
                                      color: '#0284C7'
                                    }}
                                  >
                                    <option value={5}>5%</option>
                                    <option value={10}>10%</option>
                                    <option value={15}>15%</option>
                                    <option value={20}>20%</option>
                                    <option value={25}>25%</option>
                                    <option value={30}>30%</option>
                                  </select>
                                </div>
                              </td>
                              <td>
                                {docStatus === 'Active' ? (
                                  <span className="status-pill success" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                                    <CheckCircle size={12} />
                                    <span>Active</span>
                                  </span>
                                ) : docStatus === 'Pending Verification' ? (
                                  <span className="status-pill warning" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                                    <Clock size={12} />
                                    <span>Pending Approval</span>
                                  </span>
                                ) : (
                                  <span className="status-pill error" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                                    <XCircle size={12} />
                                    <span>Rejected</span>
                                  </span>
                                )}
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                                  {docStatus !== 'Active' && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        if (onUpdateAppUser) {
                                          const cleanDes = cleanUserDesignation(doc.designation);
                                          await onUpdateAppUser(doc.id, {
                                            status: 'Active',
                                            designation: `[ACTIVE] ${cleanDes}`.trim()
                                          });
                                          showToast(`✓ Partner ${doc.name} approved! They can now log in with PIN.`);
                                        }
                                      }}
                                      className="btn btn-sm"
                                      style={{
                                        background: '#059669',
                                        color: '#ffffff',
                                        border: 'none',
                                        fontSize: '0.75rem',
                                        fontWeight: 700,
                                        padding: '0.3rem 0.65rem',
                                        borderRadius: 6,
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '0.25rem'
                                      }}
                                      title="Approve partner account"
                                    >
                                      <CheckCircle size={13} />
                                      <span>Approve</span>
                                    </button>
                                  )}

                                  {docStatus !== 'Rejected' && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        if (onUpdateAppUser) {
                                          const cleanDes = cleanUserDesignation(doc.designation);
                                          await onUpdateAppUser(doc.id, {
                                            status: 'Rejected',
                                            designation: `[REJECTED] ${cleanDes}`.trim()
                                          });
                                          showToast(`✕ Partner ${doc.name} rejected.`);
                                        }
                                      }}
                                      className="btn btn-sm"
                                      style={{
                                        background: '#FEE2E2',
                                        color: '#DC2626',
                                        border: '1px solid #FECACA',
                                        fontSize: '0.75rem',
                                        fontWeight: 700,
                                        padding: '0.3rem 0.55rem',
                                        borderRadius: 6,
                                        cursor: 'pointer'
                                      }}
                                      title="Reject partner"
                                    >
                                      Reject
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditUserModal(doc)}
                                    title="Edit Partner Profile"
                                    style={{
                                      background: '#EFF6FF',
                                      border: '1px solid #BFDBFE',
                                      color: '#1D4ED8',
                                      padding: '0.3rem 0.45rem',
                                      borderRadius: 6,
                                      cursor: 'pointer',
                                      display: 'flex',
                                      alignItems: 'center'
                                    }}
                                  >
                                    <Edit2 size={13} />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleDeleteUserClick(doc)}
                                    title="Delete Partner"
                                    style={{
                                      background: '#FEF2F2',
                                      border: '1px solid #FECDD3',
                                      color: '#E11D48',
                                      padding: '0.3rem 0.45rem',
                                      borderRadius: 6,
                                      cursor: 'pointer',
                                      display: 'flex',
                                      alignItems: 'center'
                                    }}
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SUB-TAB 2: PARTNER PATIENT REFERRALS (WHERE OTHERS' REFERRALS ARE SEEN) */}
          {partnerSubTab === 'referrals' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {/* Financial Metric Cards */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: '1rem'
              }}>
                <div className="card" style={{ padding: '1rem 1.25rem', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 12 }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>
                    Total Referred Patients
                  </div>
                  <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#0F172A', marginTop: '0.25rem' }}>
                    {partnerLeads.length}
                  </div>
                  <div style={{ fontSize: '0.74rem', color: '#64748B', marginTop: '0.2rem' }}>
                    Leads submitted by partners
                  </div>
                </div>

                <div className="card" style={{ padding: '1rem 1.25rem', background: pendingPartnerLeadsCount > 0 ? '#FEF3C7' : '#F8FAFC', border: pendingPartnerLeadsCount > 0 ? '1px solid #FCD34D' : '1px solid #E2E8F0', borderRadius: 12 }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 700, color: pendingPartnerLeadsCount > 0 ? '#92400E' : '#64748B', textTransform: 'uppercase' }}>
                    Pending Review
                  </div>
                  <div style={{ fontSize: '1.65rem', fontWeight: 800, color: pendingPartnerLeadsCount > 0 ? '#B45309' : '#0F172A', marginTop: '0.25rem' }}>
                    {pendingPartnerLeadsCount}
                  </div>
                  <div style={{ fontSize: '0.74rem', color: pendingPartnerLeadsCount > 0 ? '#92400E' : '#64748B', marginTop: '0.2rem' }}>
                    Awaiting office decision
                  </div>
                </div>

                <div className="card" style={{ padding: '1rem 1.25rem', background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: 12 }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#1E40AF', textTransform: 'uppercase' }}>
                    Total Billed Amount
                  </div>
                  <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#1D4ED8', marginTop: '0.25rem' }}>
                    ₹{totalPartnerBilled.toLocaleString('en-IN')}
                  </div>
                  <div style={{ fontSize: '0.74rem', color: '#1E40AF', marginTop: '0.2rem' }}>
                    Revenue charged to patients
                  </div>
                </div>

                <div className="card" style={{ padding: '1rem 1.25rem', background: '#ECFDF5', border: '1px solid #A7F3D0', borderRadius: 12 }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#065F46', textTransform: 'uppercase' }}>
                    Total Partner Payouts
                  </div>
                  <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#059669', marginTop: '0.25rem' }}>
                    ₹{totalPartnerCommissions.toLocaleString('en-IN')}
                  </div>
                  <div style={{ fontSize: '0.74rem', color: '#065F46', marginTop: '0.2rem' }}>
                    Calculated partner commissions
                  </div>
                </div>
              </div>

              {/* Referrals List Card */}
              <div className="card">
                <div className="card-header" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
                  <div>
                    <h3 className="card-title">Partner Patient Referrals</h3>
                    <p style={{ fontSize: '0.82rem', color: 'var(--neutral-500)', margin: 0 }}>
                      View patient leads referred by external partners. Set the billed amount charged to the patient to auto-compute partner earnings.
                    </p>
                  </div>

                  <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => setPartnerReferralFilter('all')}
                      style={{
                        padding: '0.35rem 0.75rem',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        borderRadius: 20,
                        border: partnerReferralFilter === 'all' ? '1px solid #0284C7' : '1px solid #CBD5E1',
                        background: partnerReferralFilter === 'all' ? '#E0F2FE' : '#FFFFFF',
                        color: partnerReferralFilter === 'all' ? '#0369A1' : '#475569',
                        cursor: 'pointer'
                      }}
                    >
                      All ({partnerLeads.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPartnerReferralFilter('pending')}
                      style={{
                        padding: '0.35rem 0.75rem',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        borderRadius: 20,
                        border: partnerReferralFilter === 'pending' ? '1px solid #D97706' : '1px solid #CBD5E1',
                        background: partnerReferralFilter === 'pending' ? '#FEF3C7' : '#FFFFFF',
                        color: partnerReferralFilter === 'pending' ? '#B45309' : '#475569',
                        cursor: 'pointer'
                      }}
                    >
                      ⏳ Pending ({pendingPartnerLeadsCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPartnerReferralFilter('accepted')}
                      style={{
                        padding: '0.35rem 0.75rem',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        borderRadius: 20,
                        border: partnerReferralFilter === 'accepted' ? '1px solid #059669' : '1px solid #CBD5E1',
                        background: partnerReferralFilter === 'accepted' ? '#ECFDF5' : '#FFFFFF',
                        color: partnerReferralFilter === 'accepted' ? '#065F46' : '#475569',
                        cursor: 'pointer'
                      }}
                    >
                      ✓ Accepted ({partnerLeads.filter(l => l.status === 'Approved' || l.status === 'Converted').length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPartnerReferralFilter('rejected')}
                      style={{
                        padding: '0.35rem 0.75rem',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        borderRadius: 20,
                        border: partnerReferralFilter === 'rejected' ? '1px solid #DC2626' : '1px solid #CBD5E1',
                        background: partnerReferralFilter === 'rejected' ? '#FEF2F2' : '#FFFFFF',
                        color: partnerReferralFilter === 'rejected' ? '#DC2626' : '#475569',
                        cursor: 'pointer'
                      }}
                    >
                      ✕ Rejected ({partnerLeads.filter(l => l.status === 'Rejected').length})
                    </button>
                  </div>
                </div>

                {filteredPartnerLeads.length === 0 ? (
                  <EmptyState
                    title="No Partner Referrals Found"
                    description="No patient referrals match the selected filter."
                  />
                ) : (
                  <div className="table-responsive">
                    <AdminTablePagination label="Partner referrals" {...partnerReferralsPage} />
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Lead ID & Date</th>
                          <th>Patient Name & Phone</th>
                          <th>Patient Notes / Problem</th>
                          <th>Referring Partner</th>
                          <th>Billed Amount (₹)</th>
                          <th>Partner Earnings (₹)</th>
                          <th>Status</th>
                          <th style={{ textAlign: 'right' }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {partnerReferralsPage.rows.map((l) => {
                          const isPending = l.status === 'Pending Approval' || l.status === 'Submitted';
                          const isAccepted = l.status === 'Approved' || l.status === 'Converted';
                          const isRejected = l.status === 'Rejected';
                          const billed = Number(l.billedAmount) || 0;
                          const partnerUser = doctorsList.find(d => d.id === l.partnerId || (d.phone && l.nursePhone && d.phone.replace(/\D/g, '') === l.nursePhone.replace(/\D/g, '')));
                          const { rate: commPct, amount: commRupees } = getPartnerCommission(l, partnerUser);

                          return (
                            <tr key={l.id} style={{ background: isPending ? '#FFFDF5' : undefined, borderLeft: isPending ? '4px solid #F59E0B' : undefined }}>
                              <td>
                                <strong style={{ fontFamily: 'monospace' }}>{l.id}</strong>
                                <div style={{ fontSize: '0.75rem', color: 'var(--neutral-500)', marginTop: '0.2rem' }}>
                                  {l.submittedAt ? formatDateDDMMYY(l.submittedAt) : 'Recent'}
                                </div>
                              </td>

                              <td>
                                <div style={{ fontWeight: 700, color: '#0F172A', fontSize: '0.92rem' }}>
                                  {l.patientName}
                                </div>
                                <div style={{ fontWeight: 600, color: '#334155', fontSize: '0.84rem', marginTop: '2px' }}>
                                  {l.patientPhone}
                                </div>
                              </td>

                              <td style={{ maxWidth: 240 }}>
                                {l.notes ? (
                                  <div style={{
                                    fontSize: '0.8rem',
                                    color: '#0F172A',
                                    background: '#F8FAFC',
                                    border: '1px solid #E2E8F0',
                                    padding: '0.4rem 0.6rem',
                                    borderRadius: 6,
                                    lineHeight: 1.4
                                  }}>
                                    {l.notes}
                                  </div>
                                ) : (
                                  <span style={{ color: '#94A3B8', fontSize: '0.8rem' }}>No notes provided</span>
                                )}
                              </td>

                              <td>
                                <div style={{ fontWeight: 700, color: '#0F172A' }}>
                                  {partnerUser?.name || l.nurseName || 'Referral Partner'}
                                </div>
                                <div style={{ fontSize: '0.74rem', color: '#6D28D9', fontWeight: 600, marginTop: '2px' }}>
                                  Commission: {commPct}%
                                </div>
                              </td>

                              <td>
                                {editingBilledLeadId === l.id ? (
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                    <input
                                      type="number"
                                      value={inlineBilledInput}
                                      onChange={(e) => setInlineBilledInput(Number(e.target.value) || 0)}
                                      style={{
                                        width: 85,
                                        padding: '0.3rem 0.45rem',
                                        fontSize: '0.82rem',
                                        borderRadius: 6,
                                        border: '1px solid #0284C7'
                                      }}
                                    />
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        const newCommRupees = Math.round((inlineBilledInput * commPct) / 100);
                                        if (onUpdateLead) {
                                          try {
                                            await onUpdateLead(l.id, { billedAmount: inlineBilledInput, referralCommissionRupees: newCommRupees });
                                            showToast(`Saved billed amount ₹${inlineBilledInput} (Partner gets ₹${newCommRupees})`);
                                          } catch (error) {
                                            showToast(error instanceof Error ? error.message : 'Could not save billed amount.', 'error');
                                            return;
                                          }
                                        }
                                        setEditingBilledLeadId(null);
                                      }}
                                      className="btn btn-sm btn-primary"
                                      style={{ padding: '0.3rem 0.55rem', fontSize: '0.74rem' }}
                                    >
                                      Save
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingBilledLeadId(null)}
                                      className="btn btn-sm btn-outline"
                                      style={{ padding: '0.3rem 0.55rem', fontSize: '0.74rem' }}
                                    >
                                      ✕
                                    </button>
                                  </div>
                                ) : (
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                                    <strong style={{ fontSize: '0.92rem', color: '#0F172A' }}>
                                      ₹{billed.toLocaleString('en-IN')}
                                    </strong>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingBilledLeadId(l.id);
                                        setInlineBilledInput(billed);
                                      }}
                                      title="Click to edit charged amount"
                                      style={{ background: 'none', border: 'none', color: '#0284C7', cursor: 'pointer', padding: 2 }}
                                    >
                                      <Edit2 size={13} />
                                    </button>
                                  </div>
                                )}
                              </td>

                              <td>
                                <div>
                                  <div style={{ color: '#059669', fontWeight: 800, fontSize: '0.94rem' }}>
                                    ₹{commRupees.toLocaleString('en-IN')}
                                  </div>
                                  <div style={{ fontSize: '0.72rem', color: '#64748B' }}>
                                    {billed > 0 ? `${commPct}% of ₹${billed.toLocaleString('en-IN')}` : `${commPct}% configured`}
                                  </div>
                                </div>
                              </td>

                              <td>
                                <span className={`status-pill ${isAccepted ? 'success' : isPending ? 'warning' : 'danger'}`}>
                                  {getReferralVisitState(l, bookings).label}
                                </span>
                                {isRejected && (l.rejectionReason || l.adminNotes) && (
                                  <div style={{
                                    fontSize: '0.72rem',
                                    color: '#B91C1C',
                                    background: '#FEF2F2',
                                    border: '1px solid #FECACA',
                                    padding: '2px 6px',
                                    borderRadius: 4,
                                    marginTop: '0.3rem',
                                    maxWidth: 180
                                  }}>
                                    {l.rejectionReason || l.adminNotes}
                                  </div>
                                )}
                              </td>

                              <td style={{ textAlign: 'right' }}>
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                                  {isPending && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          if (onUpdateLead) {
                                            const calcComm = Math.round((billed * commPct) / 100);
                                            await onUpdateLead(l.id, {
                                              status: 'Approved',
                                              referralCommissionRupees: calcComm
                                            });
                                            showToast(`✓ Referral for ${l.patientName} accepted!`);
                                          }
                                        }}
                                        className="btn btn-sm"
                                        style={{
                                          background: '#059669',
                                          color: '#ffffff',
                                          border: 'none',
                                          fontWeight: 700,
                                          fontSize: '0.75rem',
                                          borderRadius: 6,
                                          padding: '0.3rem 0.65rem',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '0.25rem'
                                        }}
                                        title="Accept Referral"
                                      >
                                        <CheckCircle size={13} />
                                        <span>Accept</span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={async () => {
                                          const reason = window.prompt('Enter rejection reason for this referral (will be shown to the partner):', 'Service unavailable in patient area');
                                          if (reason !== null && onRejectLead) {
                                            await onRejectLead(l.id, reason);
                                            showToast(`Referral for ${l.patientName} rejected.`);
                                          }
                                        }}
                                        className="btn btn-sm"
                                        style={{
                                          background: '#FEF2F2',
                                          color: '#DC2626',
                                          border: '1px solid #FECACA',
                                          fontWeight: 700,
                                          fontSize: '0.75rem',
                                          borderRadius: 6,
                                          padding: '0.3rem 0.55rem'
                                        }}
                                        title="Reject Referral"
                                      >
                                        Reject
                                      </button>
                                    </>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditLeadModal(l)}
                                    title="Edit Lead"
                                    style={{
                                      background: '#EFF6FF',
                                      border: '1px solid #BFDBFE',
                                      color: '#1D4ED8',
                                      padding: '0.3rem 0.45rem',
                                      borderRadius: 6,
                                      cursor: 'pointer',
                                      display: 'flex',
                                      alignItems: 'center'
                                    }}
                                  >
                                    <Edit2 size={13} />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleDeleteLeadClick(l)}
                                    title="Delete Lead"
                                    style={{
                                      background: '#FEF2F2',
                                      border: '1px solid #FECDD3',
                                      color: '#E11D48',
                                      padding: '0.3rem 0.45rem',
                                      borderRadius: 6,
                                      cursor: 'pointer',
                                      display: 'flex',
                                      alignItems: 'center'
                                    }}
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SUB-TAB 3: LEGACY DOCTOR TELECONSULTATIONS */}
          {partnerSubTab === 'consultations' && (
            <div className="card">
              <div className="card-header" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
                <div>
                  <h3 className="card-title">Doctor Teleconsultation Triage & Rx Queue</h3>
                  <p style={{ fontSize: '0.82rem', color: 'var(--neutral-500)', margin: 0 }}>
                    Manage patient tele-triage requests and clinical prescriptions synced with Supabase <code>consultations</code> table.
                  </p>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  <button
                    onClick={exportConsultationsToCSV}
                    className="btn btn-outline btn-sm"
                    style={{ borderRadius: 9999, fontWeight: 700, gap: '0.4rem', borderColor: '#10B981', color: '#059669', background: '#ECFDF5' }}
                  >
                    <Download size={16} />
                    <span>Export Consults</span>
                  </button>
                  <button
                    onClick={handleOpenCreateConsultModal}
                    className="btn btn-danger btn-sm"
                    style={{ borderRadius: 9999, fontWeight: 700, gap: '0.4rem' }}
                  >
                    <Plus size={16} />
                    <span>New Consultation</span>
                  </button>
                </div>
              </div>

              {/* Filter & Search Toolbar */}
              <div style={{ padding: '0.85rem 1.25rem', borderBottom: '1px solid var(--neutral-200)', background: '#FAFAFA', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ position: 'relative', minWidth: 260, flex: 1 }}>
                  <input
                    type="text"
                    value={consultSearch}
                    onChange={(e) => setConsultSearch(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '0.45rem 0.75rem 0.45rem 2rem',
                      fontSize: '0.85rem',
                      borderRadius: 8,
                      border: '1px solid #CBD5E1'
                    }}
                  />
                  <Search size={14} style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', color: 'var(--neutral-400)' }} />
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.8rem', color: 'var(--neutral-600)', fontWeight: 600 }}>Status:</span>
                  <select
                    value={consultStatusFilter}
                    onChange={(e) => setConsultStatusFilter(e.target.value)}
                    style={{
                      padding: '0.4rem 0.75rem',
                      fontSize: '0.82rem',
                      borderRadius: 8,
                      border: '1px solid #CBD5E1',
                      background: '#FFFFFF',
                      fontWeight: 600
                    }}
                  >
                    <option value="all">All Consultation Statuses ({consultations.length})</option>
                    <option value="Awaiting Call">Awaiting Call</option>
                    <option value="In Progress">In Progress</option>
                    <option value="Completed">Completed</option>
                    <option value="Cancelled">Cancelled</option>
                  </select>
                </div>
              </div>

              {filteredConsults.length === 0 ? (
                <EmptyState
                  title="No Consultations Found"
                  description={consultSearch ? 'No consultation records matched your search.' : 'No patient teleconsultation requests logged.'}
                />
              ) : (
                <>
                  {renderBulkActionBar({
                    entityName: 'Consultations',
                    filteredIds: filteredConsults.map((c) => c.id),
                    selectedSet: selectedConsultIds,
                    setSelectedSet: setSelectedConsultIds,
                    onDeleteMultiple: onDeleteMultipleConsultations
                  })}
                  <div className="table-responsive">
                    <AdminTablePagination label="Consultations" {...consultationsPage} />
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th style={{ width: 40, textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              checked={filteredConsults.length > 0 && filteredConsults.every((c) => selectedConsultIds.has(c.id))}
                              onChange={() => toggleSelectAll(filteredConsults.map((c) => c.id), selectedConsultIds, setSelectedConsultIds)}
                              style={{ cursor: 'pointer', accentColor: '#E11D48', width: 16, height: 16 }}
                              aria-label="Select all matching Consultations across pages"
                            />
                          </th>
                          <th>Request ID</th>
                          <th>Patient Name & Age</th>
                          <th>Phone</th>
                          <th>Symptoms / Chief Complaint</th>
                          <th>Area</th>
                          <th>Prescription</th>
                          <th>Recommended Service</th>
                          <th>Attending Doctor</th>
                          <th>Status</th>
                          <th style={{ textAlign: 'right' }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {consultationsPage.rows.map((c) => {
                          const isSelected = selectedConsultIds.has(c.id);
                          return (
                            <tr key={c.id} style={{ background: isSelected ? '#FFF1F2' : undefined }}>
                              <td style={{ textAlign: 'center', width: 40 }}>
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => toggleItemSelection(c.id, setSelectedConsultIds)}
                                  style={{ cursor: 'pointer', accentColor: '#E11D48', width: 16, height: 16 }}
                                />
                              </td>
                              <td><strong style={{ fontFamily: 'monospace' }}>{c.id}</strong></td>
                              <td>
                                <div><strong>{c.patientName}</strong></div>
                                <div style={{ fontSize: '0.75rem', color: 'var(--neutral-500)' }}>Age: {c.patientAge || '—'}</div>
                              </td>
                              <td>{c.patientPhone}</td>
                              <td style={{ maxWidth: 220 }}>
                                <div style={{ fontSize: '0.82rem', color: 'var(--neutral-700)', lineHeight: 1.4 }}>
                                  {c.symptoms}
                                </div>
                              </td>
                              <td>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                                  <MapPin size={13} style={{ color: 'var(--neutral-500)' }} />
                                  <span>{c.area}</span>
                                </div>
                              </td>
                              <td>
                                {c.prescriptionIssued ? (
                                  <button
                                    type="button"
                                    onClick={() => handleViewConsultPrescription(c)}
                                    title="Click to inspect doctor prescription"
                                    style={{
                                      background: '#ECFDF5',
                                      border: '1px solid #A7F3D0',
                                      padding: '0.35rem 0.65rem',
                                      borderRadius: 8,
                                      textAlign: 'left',
                                      cursor: 'pointer',
                                      display: 'block',
                                      width: '100%',
                                      transition: 'all 0.15s ease'
                                    }}
                                  >
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                      <span className="status-pill success" style={{ fontSize: '0.74rem', padding: '1px 6px' }}>✓ Rx Issued</span>
                                      <Eye size={12} style={{ color: '#059669' }} />
                                    </div>
                                    {c.prescriptionText && (
                                      <div style={{ fontSize: '0.72rem', color: '#065F46', marginTop: '0.25rem', maxWidth: 170, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 600 }}>
                                        {c.prescriptionText}
                                      </div>
                                    )}
                                  </button>
                                ) : (
                                  <span className="status-pill warning" style={{ fontSize: '0.75rem' }}>Pending Rx</span>
                                )}
                              </td>
                              <td>
                                <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>{c.recommendedService || 'saline-infusion'}</span>
                              </td>
                              <td>
                                <select
                                  value={c.doctorName || ''}
                                  onChange={async (e) => {
                                    const newDoc = e.target.value;
                                    if (onUpdateConsultation) {
                                      await onUpdateConsultation(c.id, { doctorName: newDoc || undefined });
                                      showToast(newDoc ? `Assigned to ${newDoc}!` : 'Consultation set to Unassigned');
                                    }
                                  }}
                                  title="Click to assign or reassign attending doctor"
                                  style={{
                                    fontSize: '0.78rem',
                                    fontWeight: c.doctorName ? 700 : 500,
                                    color: c.doctorName ? '#0369A1' : '#64748B',
                                    padding: '0.25rem 0.5rem',
                                    borderRadius: 6,
                                    border: c.doctorName ? '1px solid #BAE6FD' : '1px dashed #CBD5E1',
                                    background: c.doctorName ? '#F0F9FF' : '#F8FAFC',
                                    cursor: 'pointer',
                                    maxWidth: 170
                                  }}
                                >
                                  <option value="">— Unassigned —</option>
                                  {doctorsList.map((doc) => (
                                    <option key={doc.id} value={doc.name}>
                                      {doc.name} ({doc.specialization || 'Doctor'})
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td>
                                <span className={`status-pill ${c.status === 'Completed' ? 'success' :
                                  c.status === 'Awaiting Call' ? 'danger' : 'neutral'
                                  }`}>
                                  {c.status}
                                </span>
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                                  {c.prescriptionIssued && (
                                    <button
                                      type="button"
                                      onClick={() => handleViewConsultPrescription(c)}
                                      title="Inspect Prescribed Clinical Orders & Dosage"
                                      style={{
                                        background: '#ECFDF5',
                                        border: '1px solid #A7F3D0',
                                        color: '#065F46',
                                        padding: '0.3rem 0.55rem',
                                        borderRadius: 6,
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '0.25rem',
                                        fontWeight: 700,
                                        fontSize: '0.74rem'
                                      }}
                                    >
                                      <FileText size={13} />
                                      <span>View Rx</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditConsultModal(c)}
                                    title="Edit Consultation in Supabase"
                                    style={{
                                      background: '#EFF6FF',
                                      border: '1px solid #BFDBFE',
                                      color: '#1D4ED8',
                                      padding: '0.3rem 0.45rem',
                                      borderRadius: 6,
                                      cursor: 'pointer',
                                      display: 'flex',
                                      alignItems: 'center'
                                    }}
                                  >
                                    <Edit2 size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteConsultClick(c)}
                                    title="Delete Consultation from Supabase"
                                    style={{
                                      background: '#FEF2F2',
                                      border: '1px solid #FECDD3',
                                      color: '#E11D48',
                                      padding: '0.3rem 0.45rem',
                                      borderRadius: 6,
                                      cursor: 'pointer',
                                      display: 'flex',
                                      alignItems: 'center'
                                    }}
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

        </div>
      )}

      {/* COUPONS & PROMO ENGINE TAB (FULL SUPABASE CRUD) */}
      {activeTab === 'coupons' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>

          {/* Feedback Toast Banner */}
          {couponFeedback && (
            <div style={{
              padding: '0.85rem 1.25rem',
              background: '#ECFDF5',
              border: '1px solid #A7F3D0',
              borderRadius: 12,
              color: '#065F46',
              fontWeight: 700,
              fontSize: '0.88rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              boxShadow: '0 4px 12px rgba(5, 150, 105, 0.1)'
            }}>
              <CheckCircle size={18} style={{ color: '#059669' }} />
              <span>{couponFeedback}</span>
            </div>
          )}

          {/* Main Card with Toolbar & Table */}
          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
              <div>
                <h3 className="card-title">Promotional Coupons & Discount Directory</h3>
                <p style={{ fontSize: '0.82rem', color: 'var(--neutral-500)', margin: 0 }}>
                  Manage discount codes, percentage cuts, minimum order thresholds, and expiry dates synchronized with Supabase
                </p>
              </div>

              <button
                onClick={handleOpenCreateModal}
                className="btn btn-danger btn-sm"
                style={{ borderRadius: 9999, fontWeight: 700, gap: '0.4rem' }}
              >
                <Plus size={16} />
                <span>Create New Coupon</span>
              </button>
            </div>

            {/* Filter & Search Toolbar */}
            <div style={{ padding: '0.85rem 1.25rem', borderBottom: '1px solid var(--neutral-200)', background: '#FAFAFA', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ position: 'relative', minWidth: 260, flex: 1 }}>
                <input
                  type="text"
                  placeholder="Search by code or description..."
                  value={couponSearch}
                  onChange={(e) => setCouponSearch(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.45rem 0.75rem 0.45rem 2rem',
                    fontSize: '0.85rem',
                    borderRadius: 8,
                    border: '1px solid #CBD5E1'
                  }}
                />
                <Search size={14} style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', color: 'var(--neutral-400)' }} />
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--neutral-600)', fontWeight: 600 }}>Filter:</span>
                <select
                  value={couponStatusFilter}
                  onChange={(e) => setCouponStatusFilter(e.target.value as any)}
                  style={{
                    padding: '0.4rem 0.75rem',
                    fontSize: '0.82rem',
                    borderRadius: 8,
                    border: '1px solid #CBD5E1',
                    background: '#FFFFFF',
                    fontWeight: 600
                  }}
                >
                  <option value="all">All Coupons ({coupons.length})</option>
                  <option value="Active">Active Only</option>
                  <option value="Inactive">Inactive</option>
                  <option value="Expired">Expired</option>
                </select>
              </div>
            </div>

            {/* Coupons Table */}
            {filteredCoupons.length === 0 ? (
              <EmptyState
                title="No Coupons Found"
                description={couponSearch ? 'No coupons matched your search criteria.' : 'No coupons exist in the database. Click "+ Create New Coupon" to add one.'}
              />
            ) : (
              <>
                {renderBulkActionBar({
                  entityName: 'Coupons',
                  filteredIds: filteredCoupons.map((c) => c.id),
                  selectedSet: selectedCouponIds,
                  setSelectedSet: setSelectedCouponIds,
                  onDeleteMultiple: onDeleteMultipleCoupons
                })}
                <div className="table-responsive">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th style={{ width: 40, textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            checked={filteredCoupons.length > 0 && filteredCoupons.every((c) => selectedCouponIds.has(c.id))}
                            onChange={() => toggleSelectAll(filteredCoupons.map((c) => c.id), selectedCouponIds, setSelectedCouponIds)}
                            style={{ cursor: 'pointer', accentColor: '#E11D48', width: 16, height: 16 }}
                            title="Select / Deselect All Coupons"
                          />
                        </th>
                        <th>Coupon Code</th>
                        <th>Discount Value</th>
                        <th>Min Order / Max Cap</th>
                        <th>Description</th>
                        <th>Redemptions</th>
                        <th>Status</th>
                        <th style={{ textAlign: 'right' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredCoupons.map((c) => {
                        const isExpired = c.validUntil && new Date(c.validUntil) < new Date();
                        const displayStatus = isExpired ? 'Expired' : c.status;
                        const usagePct = c.usageLimit ? Math.min(100, Math.round(((c.timesUsed || 0) / c.usageLimit) * 100)) : null;
                        const isSelected = selectedCouponIds.has(c.id);

                        return (
                          <tr key={c.id} style={{ background: isSelected ? '#FFF1F2' : undefined }}>
                            <td style={{ textAlign: 'center', width: 40 }}>
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleItemSelection(c.id, setSelectedCouponIds)}
                                style={{ cursor: 'pointer', accentColor: '#E11D48', width: 16, height: 16 }}
                              />
                            </td>
                            {/* Code */}
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                                <span style={{
                                  fontFamily: 'monospace',
                                  fontWeight: 800,
                                  fontSize: '0.92rem',
                                  color: 'var(--primary-navy-950)',
                                  background: '#F1F5F9',
                                  border: '1px solid #CBD5E1',
                                  padding: '0.2rem 0.55rem',
                                  borderRadius: 6,
                                  letterSpacing: '0.04em'
                                }}>
                                  {c.code}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleCopyCode(c.code)}
                                  title="Copy code"
                                  style={{
                                    background: 'transparent',
                                    border: 'none',
                                    cursor: 'pointer',
                                    color: copiedCode === c.code ? '#059669' : 'var(--neutral-400)',
                                    padding: '0.2rem'
                                  }}
                                >
                                  {copiedCode === c.code ? <Check size={14} /> : <Copy size={14} />}
                                </button>
                              </div>
                            </td>

                            {/* Discount Value */}
                            <td>
                              <div style={{ fontWeight: 800, color: c.discountType === 'flat' ? '#059669' : '#0284C7', fontSize: '0.92rem' }}>
                                {c.discountType === 'flat' ? `Flat ₹${c.discountValue}` : `${c.discountValue}% OFF`}
                              </div>
                              <div style={{ fontSize: '0.72rem', color: 'var(--neutral-500)', textTransform: 'capitalize' }}>
                                {c.discountType} discount
                              </div>
                            </td>

                            {/* Min Order & Max Cap */}
                            <td>
                              <div style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                                Min: ₹{c.minOrderAmount || 0}
                              </div>
                              {c.maxDiscount ? (
                                <div style={{ fontSize: '0.72rem', color: 'var(--neutral-500)' }}>
                                  Cap: ₹{c.maxDiscount}
                                </div>
                              ) : (
                                <div style={{ fontSize: '0.72rem', color: 'var(--neutral-400)' }}>
                                  No cap
                                </div>
                              )}
                            </td>

                            {/* Description */}
                            <td style={{ maxWidth: 220 }}>
                              <div style={{ fontSize: '0.82rem', color: 'var(--neutral-700)', lineHeight: 1.4 }}>
                                {c.description}
                              </div>
                              {c.validUntil && (
                                <div style={{ fontSize: '0.72rem', color: isExpired ? '#DC2626' : 'var(--neutral-500)', marginTop: '0.2rem' }}>
                                  Valid till: {formatDateDDMMYY(c.validUntil)}
                                </div>
                              )}
                            </td>

                            {/* Redemptions */}
                            <td style={{ minWidth: 120 }}>
                              <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--primary-navy-950)' }}>
                                {c.timesUsed || 0} {c.usageLimit ? `/ ${c.usageLimit}` : 'used'}
                              </div>
                              {usagePct !== null && (
                                <div style={{ width: '100%', height: 4, background: '#E2E8F0', borderRadius: 9999, marginTop: '0.25rem', overflow: 'hidden' }}>
                                  <div style={{ width: `${usagePct}%`, height: '100%', background: usagePct >= 90 ? '#DC2626' : '#059669', borderRadius: 9999 }} />
                                </div>
                              )}
                            </td>

                            {/* Status */}
                            <td>
                              <span className={`status-pill ${displayStatus === 'Active' ? 'success' : displayStatus === 'Expired' ? 'danger' : 'neutral'
                                }`}>
                                {displayStatus}
                              </span>
                            </td>

                            {/* Actions */}
                            <td style={{ textAlign: 'right' }}>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                                {/* Quick Toggle Status */}
                                <button
                                  type="button"
                                  onClick={() => handleToggleCouponStatus(c)}
                                  title={c.status === 'Active' ? 'Click to Deactivate' : 'Click to Activate'}
                                  style={{
                                    background: c.status === 'Active' ? '#ECFDF5' : '#F1F5F9',
                                    border: `1px solid ${c.status === 'Active' ? '#A7F3D0' : '#CBD5E1'}`,
                                    color: c.status === 'Active' ? '#059669' : '#64748B',
                                    padding: '0.25rem 0.5rem',
                                    borderRadius: 6,
                                    fontSize: '0.74rem',
                                    fontWeight: 700,
                                    cursor: 'pointer'
                                  }}
                                >
                                  {c.status === 'Active' ? 'Active' : 'Enable'}
                                </button>

                                {/* Edit Button */}
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditModal(c)}
                                  title="Edit Coupon"
                                  style={{
                                    background: '#EFF6FF',
                                    border: '1px solid #BFDBFE',
                                    color: '#1D4ED8',
                                    padding: '0.3rem 0.45rem',
                                    borderRadius: 6,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center'
                                  }}
                                >
                                  <Edit2 size={13} />
                                </button>

                                {/* Delete Button */}
                                <button
                                  type="button"
                                  onClick={() => handleDeleteCouponClick(c)}
                                  title="Delete Coupon"
                                  style={{
                                    background: '#FEF2F2',
                                    border: '1px solid #FECDD3',
                                    color: '#E11D48',
                                    padding: '0.3rem 0.45rem',
                                    borderRadius: 6,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center'
                                  }}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* STAFF & PATIENT CREDENTIALS DIRECTORY TAB */}
      {activeTab === 'credentials' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Master Credentials Directory Card */}
          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
              <div>
                <h3 className="card-title">Staff & Patient Access Credentials Directory</h3>
                <p style={{ fontSize: '0.82rem', color: 'var(--neutral-500)', margin: 0 }}>
                  Master list of 4-digit security PINs, registered login identifiers, and stationed service areas synced with Supabase <code>app_users</code> table
                </p>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => setShowAllPins(!showAllPins)}
                  className="btn btn-outline btn-sm"
                  style={{ borderRadius: 9999, fontWeight: 700 }}
                >
                  {showAllPins ? <EyeOff size={14} /> : <Eye size={14} />}
                  <span>{showAllPins ? 'Hide All PINs' : 'Reveal All PINs'}</span>
                </button>

                <button
                  onClick={handleOpenCreateUserModal}
                  className="btn btn-danger btn-sm"
                  style={{ borderRadius: 9999, fontWeight: 700, gap: '0.4rem' }}
                >
                  <Plus size={16} />
                  <span>Add User Account</span>
                </button>
              </div>
            </div>

            {/* Filter & Search Toolbar */}
            <div style={{ padding: '0.85rem 1.25rem', borderBottom: '1px solid var(--neutral-200)', background: '#FAFAFA', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ position: 'relative', minWidth: 260, flex: 1 }}>
                <input
                  type="text"
                  placeholder="Search by name, email, phone, role, or area..."
                  value={credentialSearch}
                  onChange={(e) => setCredentialSearch(e.target.value)}
                  className="form-control"
                  style={{ paddingLeft: '2.1rem', fontSize: '0.85rem', padding: '0.45rem 0.75rem 0.45rem 2.1rem' }}
                />
                <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--neutral-400)' }} />
              </div>

              <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--neutral-600)', fontWeight: 600 }}>Filter By:</span>
                <button
                  type="button"
                  onClick={() => setCredentialRoleFilter('all')}
                  className={`btn btn-sm ${credentialRoleFilter === 'all' ? 'btn-primary' : 'btn-outline'}`}
                  style={{ fontSize: '0.78rem', padding: '0.3rem 0.65rem' }}
                >
                  All ({appUsers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setCredentialRoleFilter('doctor')}
                  className={`btn btn-sm ${credentialRoleFilter === 'doctor' ? 'btn-primary' : 'btn-outline'}`}
                  style={{ fontSize: '0.78rem', padding: '0.3rem 0.65rem' }}
                >
                  👥 Others / Partners ({doctorsList.length})
                </button>
                <button
                  type="button"
                  onClick={() => setCredentialRoleFilter('pending_doctors')}
                  className="btn btn-sm"
                  style={{
                    fontSize: '0.78rem',
                    padding: '0.3rem 0.65rem',
                    background: credentialRoleFilter === 'pending_doctors' ? '#D97706' : (pendingDoctorsCount > 0 ? '#FEF3C7' : '#FFFFFF'),
                    borderColor: credentialRoleFilter === 'pending_doctors' ? '#B45309' : (pendingDoctorsCount > 0 ? '#FDE68A' : 'var(--neutral-300)'),
                    color: credentialRoleFilter === 'pending_doctors' ? '#FFFFFF' : (pendingDoctorsCount > 0 ? '#B45309' : 'var(--neutral-700)'),
                    fontWeight: pendingDoctorsCount > 0 ? 700 : 500,
                    boxShadow: pendingDoctorsCount > 0 && credentialRoleFilter !== 'pending_doctors' ? '0 0 0 1px #F59E0B' : undefined
                  }}
                >
                  ⏳ Pending Others / Partners ({pendingDoctorsCount})
                </button>
                <button
                  type="button"
                  onClick={() => setCredentialRoleFilter('nurse')}
                  className={`btn btn-sm ${credentialRoleFilter === 'nurse' ? 'btn-primary' : 'btn-outline'}`}
                  style={{ fontSize: '0.78rem', padding: '0.3rem 0.65rem' }}
                >
                  👩‍⚕️ Nurses ({appUsers.filter((u) => u.role === 'nurse').length})
                </button>
                <button
                  type="button"
                  onClick={() => setCredentialRoleFilter('admin')}
                  className={`btn btn-sm ${credentialRoleFilter === 'admin' ? 'btn-primary' : 'btn-outline'}`}
                  style={{ fontSize: '0.78rem', padding: '0.3rem 0.65rem' }}
                >
                  🛡️ Admin ({appUsers.filter((u) => u.role === 'admin').length})
                </button>
              </div>
            </div>

            {/* Credentials Table */}
            {filteredUsers.length === 0 ? (
              <EmptyState
                title="No User Credentials Found"
                description={credentialSearch ? 'No accounts matched your search criteria.' : 'No authenticated staff or patient records found.'}
              />
            ) : (
              <>
                {renderBulkActionBar({
                  entityName: 'Users',
                  filteredIds: filteredUsers.map((u) => u.id),
                  selectedSet: selectedUserIds,
                  setSelectedSet: setSelectedUserIds,
                  onDeleteMultiple: onDeleteMultipleAppUsers
                })}
                <div className="table-responsive">
                  <AdminTablePagination label="Staff credentials" {...credentialsPage} />
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th style={{ width: 40, textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            checked={filteredUsers.length > 0 && filteredUsers.every((u) => selectedUserIds.has(u.id))}
                            onChange={() => toggleSelectAll(filteredUsers.map((u) => u.id), selectedUserIds, setSelectedUserIds)}
                            style={{ cursor: 'pointer', accentColor: '#E11D48', width: 16, height: 16 }}
                            aria-label="Select all matching Users across pages"
                          />
                        </th>
                        <th>Account Name & Designation</th>
                        <th>System Role</th>
                        <th>Registered Login Identifier</th>
                        <th>4-Digit Security PIN</th>
                        <th>Station / Service Area</th>
                        <th>Status</th>
                        <th style={{ textAlign: 'right' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {credentialsPage.rows.map((u) => {
                        const isRevealed = showAllPins || revealedPinIds[u.id];
                        const displayPin = (u.pin && u.pin !== '••••' && u.pin.trim() !== '')
                          ? u.pin.trim()
                          : (u.role === 'admin' ? '2026' : u.role === 'doctor' ? '4321' : '••••');
                        const roleBadgeClass =
                          u.role === 'admin' ? 'admin' :
                            u.role === 'doctor' ? 'doctor' :
                              u.role === 'nurse' ? 'nurse' : 'patient';
                        const isSelected = selectedUserIds.has(u.id);
                        const userStatus = parseUserStatus(u);

                        return (
                          <tr key={u.id} style={{ background: isSelected ? '#FFF1F2' : (userStatus === 'Pending Verification' && u.role === 'doctor' ? '#FFFBEB' : undefined) }}>
                            <td style={{ textAlign: 'center', width: 40 }}>
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleItemSelection(u.id, setSelectedUserIds)}
                                style={{ cursor: 'pointer', accentColor: '#E11D48', width: 16, height: 16 }}
                              />
                            </td>
                            {/* Name & Designation */}
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                                <div style={{
                                  width: 36,
                                  height: 36,
                                  borderRadius: '50%',
                                  background: u.role === 'admin' ? '#EDE9FE' : u.role === 'doctor' ? '#E0F2FE' : u.role === 'nurse' ? '#ECFDF5' : '#FEF3C7',
                                  color: u.role === 'admin' ? '#7C3AED' : u.role === 'doctor' ? '#0284C7' : u.role === 'nurse' ? '#059669' : '#D97706',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  fontWeight: 800,
                                  fontSize: '0.85rem'
                                }}>
                                  {u.name.split(' ').map((n) => n[0]).slice(0, 2).join('')}
                                </div>
                                <div>
                                  <div style={{ fontWeight: 700, color: 'var(--primary-navy-950)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                    <span>{u.name}</span>
                                    {u.role === 'doctor' && (
                                      <span style={{ fontSize: '0.68rem', padding: '1px 6px', borderRadius: 9999, background: '#EFF6FF', color: '#1D4ED8', border: '1px solid #BFDBFE', fontWeight: 700 }}>
                                        Doctor
                                      </span>
                                    )}
                                  </div>
                                  <div style={{ fontSize: '0.75rem', color: 'var(--neutral-500)' }}>{cleanUserDesignation(u.designation) || u.role}</div>
                                  {u.role === 'doctor' && (
                                    <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                                      {u.specialization && (
                                        <span>Specialization: <strong style={{ color: '#0F766E' }}>{u.specialization}</strong></span>
                                      )}
                                      {u.councilRegistrationNumber && (
                                        <span>Council Reg: <strong>{u.councilRegistrationNumber}</strong></span>
                                      )}
                                      {(u.certificateUrl || u.avatarUrl) && (
                                        <a
                                          href={u.certificateUrl || u.avatarUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          style={{
                                            fontSize: '0.68rem',
                                            color: '#0284C7',
                                            background: '#F0F9FF',
                                            border: '1px solid #BAE6FD',
                                            borderRadius: 4,
                                            padding: '1px 5px',
                                            textDecoration: 'none',
                                            fontWeight: 750,
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '2px'
                                          }}
                                        >
                                          📄 View Certificate
                                        </a>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>

                            {/* Role Badge */}
                            <td>
                              <span className={`role-badge ${roleBadgeClass}`}>
                                {u.role === 'doctor' ? (u.profession?.toLowerCase().includes('doctor') ? 'Doctor / Partner' : 'Others / Partner') : u.role}
                              </span>
                            </td>

                            {/* Login Identifier */}
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                {u.email ? <Mail size={13} style={{ color: 'var(--neutral-400)' }} /> : <Phone size={13} style={{ color: 'var(--neutral-400)' }} />}
                                <span style={{ fontWeight: 600, fontSize: '0.84rem' }}>{u.identifier || u.email || u.phone}</span>
                              </div>
                              {u.phone && u.email && (
                                <div style={{ fontSize: '0.72rem', color: 'var(--neutral-500)', marginTop: '0.15rem' }}>
                                  Mobile: {u.phone}
                                </div>
                              )}
                            </td>

                            {/* 4-Digit Security PIN */}
                            <td>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                                <span className="pin-badge" style={{ fontSize: '0.92rem' }}>
                                  <Lock size={12} style={{ color: '#0284C7' }} />
                                  <span>{isRevealed ? displayPin : '••••'}</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => togglePinVisibility(u.id)}
                                  title={isRevealed ? 'Hide PIN' : 'Reveal PIN'}
                                  style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 3, color: 'var(--neutral-400)' }}
                                >
                                  {isRevealed ? <EyeOff size={14} /> : <Eye size={14} />}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard.writeText(displayPin);
                                    setCopiedPinUserId(u.id);
                                    setTimeout(() => setCopiedPinUserId(null), 2000);
                                  }}
                                  title="Copy PIN"
                                  style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 3, color: copiedPinUserId === u.id ? '#059669' : 'var(--neutral-400)' }}
                                >
                                  {copiedPinUserId === u.id ? <Check size={14} /> : <Copy size={14} />}
                                </button>
                              </div>
                            </td>

                            {/* Service Area */}
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.82rem' }}>
                                <MapPin size={13} style={{ color: 'var(--neutral-500)' }} />
                                <span>{u.serviceArea || 'Hyderabad Multi-Zone'}</span>
                              </div>
                            </td>

                            {/* Status */}
                            <td>
                              {userStatus === 'Active' ? (
                                <span className="status-pill success" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                                  <ShieldCheck size={12} />
                                  <span>✓ Active</span>
                                </span>
                              ) : userStatus === 'Pending Verification' ? (
                                <span className="status-pill warning" style={{ background: '#FEF3C7', color: '#B45309', border: '1px solid #FDE68A', display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontWeight: 700 }}>
                                  <Clock size={12} />
                                  <span>⏳ Pending Approval</span>
                                </span>
                              ) : (
                                <span className="status-pill error" style={{ background: '#FEE2E2', color: '#DC2626', border: '1px solid #FECACA', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                                  <XCircle size={12} />
                                  <span>✕ Rejected</span>
                                </span>
                              )}
                            </td>

                            {/* Actions */}
                            <td style={{ textAlign: 'right' }}>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                                {/* Doctor Approval / Rejection Controls */}
                                {u.role === 'doctor' && userStatus !== 'Active' && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const cleanDes = cleanUserDesignation(u.designation);
                                      const updatedDesignation = `[ACTIVE] ${cleanDes}`.trim();
                                      if (onUpdateAppUser) {
                                        await onUpdateAppUser(u.id, {
                                          status: 'Active',
                                          designation: updatedDesignation
                                        });
                                        showToast(`✓ Dr. ${u.name.replace(/^Dr\.\s*/i, '')} has been Approved! They can now log in with email/phone and PIN.`);
                                      }
                                    }}
                                    className="btn btn-sm"
                                    style={{
                                      background: '#059669',
                                      color: '#ffffff',
                                      border: 'none',
                                      fontSize: '0.75rem',
                                      fontWeight: 700,
                                      padding: '0.3rem 0.65rem',
                                      borderRadius: 6,
                                      cursor: 'pointer',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '0.25rem'
                                    }}
                                    title="Approve doctor credentials and grant immediate portal login access"
                                  >
                                    <CheckCircle size={13} />
                                    <span>Approve</span>
                                  </button>
                                )}

                                {u.role === 'doctor' && userStatus !== 'Rejected' && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const cleanDes = cleanUserDesignation(u.designation);
                                      const updatedDesignation = `[REJECTED] ${cleanDes}`.trim();
                                      if (onUpdateAppUser) {
                                        await onUpdateAppUser(u.id, {
                                          status: 'Rejected',
                                          designation: updatedDesignation
                                        });
                                        showToast(`✕ Doctor ${u.name} marked as Rejected. Login access revoked.`);
                                      }
                                    }}
                                    className="btn btn-sm"
                                    style={{
                                      background: '#FEF2F2',
                                      color: '#DC2626',
                                      border: '1px solid #FECACA',
                                      fontSize: '0.75rem',
                                      fontWeight: 600,
                                      padding: '0.3rem 0.55rem',
                                      borderRadius: 6,
                                      cursor: 'pointer',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '0.2rem'
                                    }}
                                    title="Reject doctor application and block login access"
                                  >
                                    <X size={13} />
                                    <span>Reject</span>
                                  </button>
                                )}

                                {/* View Doctor Certificate if available */}
                                {u.avatarUrl && (
                                  <a
                                    href={u.avatarUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="btn btn-outline btn-sm"
                                    style={{ fontSize: '0.72rem', padding: '0.3rem 0.45rem', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}
                                    title="View Uploaded Medical Certificate"
                                  >
                                    <FileText size={12} />
                                    <span>Cert</span>
                                  </a>
                                )}

                                <button
                                  type="button"
                                  onClick={() => {
                                    const details = `Role: ${u.role}\nIdentifier: ${u.identifier || u.email || u.phone}\nPIN: ${u.pin}`;
                                    navigator.clipboard.writeText(details);
                                    setCopiedPinUserId(u.id);
                                    setTimeout(() => setCopiedPinUserId(null), 2000);
                                  }}
                                  className="btn btn-outline btn-sm"
                                  style={{ fontSize: '0.75rem', padding: '0.3rem 0.5rem' }}
                                  title="Copy full login credentials (Identifier & PIN)"
                                >
                                  {copiedPinUserId === u.id ? (
                                    <>
                                      <Check size={12} style={{ color: '#059669' }} />
                                      <span style={{ color: '#059669' }}>Copied!</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy size={12} />
                                      <span>Copy</span>
                                    </>
                                  )}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleOpenEditUserModal(u)}
                                  title="Edit User Credentials in Supabase"
                                  style={{
                                    background: '#EFF6FF',
                                    border: '1px solid #BFDBFE',
                                    color: '#1D4ED8',
                                    padding: '0.3rem 0.45rem',
                                    borderRadius: 6,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center'
                                  }}
                                >
                                  <Edit2 size={13} />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleDeleteUserClick(u)}
                                  title="Delete User from Supabase"
                                  style={{
                                    background: '#FEF2F2',
                                    border: '1px solid #FECDD3',
                                    color: '#E11D48',
                                    padding: '0.3rem 0.45rem',
                                    borderRadius: 6,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center'
                                  }}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          {/* Quick Login Protocol Information Callout */}
          <div style={{
            background: 'linear-gradient(135deg, #0A192F 0%, #0F2744 100%)',
            borderRadius: 18,
            padding: '1.5rem 1.75rem',
            color: '#FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '1.25rem',
            boxShadow: '0 8px 30px -4px rgba(10, 25, 47, 0.25)'
          }}>
            <div style={{ maxWidth: 650 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.35rem' }}>
                <KeyRound size={18} style={{ color: '#38BDF8' }} />
                <h4 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
                  Staff Sign-In
                </h4>
              </div>
              <p style={{ fontSize: '0.84rem', color: '#CBD5E1', lineHeight: 1.5, margin: 0 }}>
                Administrators sign in with their registered email and PIN. Nurses, doctors, and patients can sign in with their registered identifier and PIN.
              </p>
            </div>

            <a
              href="/login"
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-danger"
              style={{ borderRadius: 9999, fontWeight: 700, gap: '0.45rem', padding: '0.6rem 1.25rem' }}
            >
              <span>Test Sign In Portal</span>
              <ExternalLink size={15} />
            </a>
          </div>

        </div>
      )}

      {/* CLOUDFLARE R2 BUCKET STORAGE ENGINE TAB */}
      {activeTab === 'storage' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Storage Filter Toolbar & Table Card */}
          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            {/* Filter Header */}
            <div style={{
              padding: '1.15rem 1.4rem',
              borderBottom: '1px solid var(--neutral-200)',
              background: '#FAFAFA',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '0.75rem'
            }}>
              {/* Category Filter Pills */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                {(['all', 'prescriptions', 'certificates', 'invoices'] as const).map((cat) => {
                  const count = cat === 'all' ? storageObjects.length : storageObjects.filter((o) => o.category === cat).length;
                  const label = cat === 'all' ? 'All Objects' : cat === 'prescriptions' ? 'Prescriptions (Rx)' : cat === 'certificates' ? 'Nurse Certificates' : 'Invoices';
                  const isSelected = storageCategoryFilter === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setStorageCategoryFilter(cat)}
                      style={{
                        padding: '0.35rem 0.75rem',
                        borderRadius: 9999,
                        fontSize: '0.76rem',
                        fontWeight: isSelected ? 800 : 600,
                        border: isSelected ? '1px solid #0284C7' : '1px solid #E2E8F0',
                        background: isSelected ? '#EFF6FF' : '#FFFFFF',
                        color: isSelected ? '#0284C7' : '#475569',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.3rem'
                      }}
                    >
                      <span>{label}</span>
                      <span style={{
                        background: isSelected ? '#0284C7' : '#E2E8F0',
                        color: isSelected ? '#FFFFFF' : '#475569',
                        fontSize: '0.68rem',
                        padding: '1px 6px',
                        borderRadius: 9999
                      }}>
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Action Buttons & Search Box */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', width: 220 }}>
                  <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--neutral-400)' }} />
                  <input
                    type="text"
                    placeholder="Search file, patient, nurse..."
                    value={storageSearch}
                    onChange={(e) => setStorageSearch(e.target.value)}
                    className="form-control"
                    style={{ paddingLeft: '2rem', paddingRight: '0.75rem', fontSize: '0.8rem', height: 34, borderRadius: 8 }}
                  />
                </div>

                <button
                  type="button"
                  onClick={() => setIsR2ConfigModalOpen(true)}
                  className="btn btn-outline btn-sm"
                  style={{ borderRadius: 9999, fontSize: '0.8rem', gap: '0.35rem', height: 34 }}
                  title="Configure Cloudflare R2 credentials"
                >
                  <Settings size={14} />
                  <span>Bucket Settings</span>
                </button>
                <button
                  type="button"
                  onClick={handleSyncStorage}
                  className="btn btn-outline btn-sm"
                  style={{ borderRadius: 9999, fontSize: '0.8rem', gap: '0.35rem', height: 34 }}
                  title="Sync documents and certificates with Cloudflare R2 bucket"
                >
                  <RefreshCw size={14} />
                  <span>Sync Storage</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenCustomInvoiceModal()}
                  className="btn btn-outline btn-sm"
                  style={{ borderRadius: 9999, fontSize: '0.8rem', gap: '0.35rem', height: 34, borderColor: '#BAE6FD', color: '#0284C7', background: '#F0F9FF', fontWeight: 700 }}
                  title="Create or customize patient invoices"
                >
                  <Receipt size={14} />
                  <span>Custom Invoice Generator</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setUploadForm({ fileName: '', category: 'prescriptions', bookingId: '', patientName: '', description: '' });
                    setIsUploadModalOpen(true);
                  }}
                  className="btn btn-danger btn-sm"
                  style={{
                    borderRadius: 9999,
                    fontWeight: 700,
                    fontSize: '0.8rem',
                    gap: '0.35rem',
                    padding: '0.45rem 1rem',
                    height: 34
                  }}
                >
                  <UploadCloud size={15} />
                  <span>Upload Document</span>
                </button>
              </div>
            </div>

            {/* Objects Table */}
            {filteredStorageObjects.length === 0 ? (
              <div style={{ padding: '3rem 1.5rem', textAlign: 'center' }}>
                <EmptyState
                  compact
                  title="No Storage Objects Found"
                  description={storageSearch ? `No objects match "${storageSearch}".` : 'No files found in this category.'}
                />
              </div>
            ) : (
              <>
                {renderBulkActionBar({
                  entityName: 'Storage Files',
                  filteredIds: filteredStorageObjects.map((o) => o.id),
                  selectedSet: selectedStorageIds,
                  setSelectedSet: setSelectedStorageIds,
                  onDeleteMultiple: handleDeleteMultipleStorage
                })}
                <div className="table-responsive">
                  <AdminTablePagination label="Files" {...storagePage} />
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th style={{ width: 40, textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            checked={filteredStorageObjects.length > 0 && filteredStorageObjects.every((o) => selectedStorageIds.has(o.id))}
                            onChange={() => toggleSelectAll(filteredStorageObjects.map((o) => o.id), selectedStorageIds, setSelectedStorageIds)}
                            style={{ cursor: 'pointer', accentColor: '#E11D48', width: 16, height: 16 }}
                            aria-label="Select all matching Files across pages"
                          />
                        </th>
                        <th>Object Key & File Name</th>
                        <th>Category</th>
                        <th>Owner / Metadata (Patient / Nurse)</th>
                        <th>Size</th>
                        <th>Uploaded At</th>
                        <th style={{ textAlign: 'right' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {storagePage.rows.map((obj) => {
                        const isPrescription = obj.category === 'prescriptions';
                        const isInvoice = obj.category === 'invoices';
                        const isSelected = selectedStorageIds.has(obj.id);
                        return (
                          <tr key={obj.id} style={{ background: isSelected ? '#FFF1F2' : undefined }}>
                            <td style={{ textAlign: 'center', width: 40 }}>
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleItemSelection(obj.id, setSelectedStorageIds)}
                                style={{ cursor: 'pointer', accentColor: '#E11D48', width: 16, height: 16 }}
                              />
                            </td>
                            {/* Object Key */}
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                                <div style={{
                                  width: 34,
                                  height: 34,
                                  borderRadius: 8,
                                  background: isPrescription ? '#ECFDF5' : isInvoice ? '#FFFBEB' : '#F1F5F9',
                                  color: isPrescription ? '#059669' : isInvoice ? '#D97706' : '#475569',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0
                                }}>
                                  {isPrescription ? <FileText size={17} /> : isInvoice ? <Receipt size={17} /> : <Cloud size={17} />}
                                </div>
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ fontWeight: 700, fontSize: '0.84rem', color: 'var(--primary-navy-950)' }}>
                                    {obj.fileName}
                                  </div>
                                  <div style={{ fontSize: '0.72rem', color: '#64748B', fontFamily: 'monospace' }}>
                                    {obj.key}
                                  </div>
                                </div>
                              </div>
                            </td>

                            {/* Category Badge */}
                            <td>
                              <span style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.25rem',
                                padding: '2px 8px',
                                borderRadius: 9999,
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                background: isPrescription ? '#ECFDF5' : isInvoice ? '#FFFBEB' : '#EFF6FF',
                                color: isPrescription ? '#059669' : isInvoice ? '#D97706' : '#1D4ED8',
                                border: `1px solid ${isPrescription ? '#A7F3D0' : isInvoice ? '#FDE68A' : '#BFDBFE'}`
                              }}>
                                {isPrescription ? 'Rx Mandatory' : obj.category.toUpperCase()}
                              </span>
                            </td>

                            {/* Metadata */}
                            <td>
                              {obj.category === 'certificates' ? (
                                (() => {
                                  const matchedNurse = nurses.find((n) =>
                                    n.id === obj.metadata?.nurseId ||
                                    n.id === obj.metadata?.bookingId ||
                                    obj.key.toLowerCase().includes(n.id.toLowerCase()) ||
                                    (obj.metadata?.patientName && n.name.toLowerCase() === obj.metadata.patientName.toLowerCase()) ||
                                    obj.fileName.toLowerCase().includes(n.name.toLowerCase().split(' ')[0] || '')
                                  );
                                  const nurseName = matchedNurse?.name || obj.metadata?.patientName || 'Registered Nurse';
                                  const nurseArea = matchedNurse?.serviceArea || 'Hyderabad Zone';
                                  const certVerified = matchedNurse?.certificateVerified;
                                  return (
                                    <div>
                                      <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--primary-navy-950)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                        <span>{nurseName}</span>
                                        {certVerified ? (
                                          <span style={{ fontSize: '0.68rem', padding: '1px 6px', background: '#DCFCE7', color: '#166534', borderRadius: 9999, fontWeight: 700 }}>
                                            ✓ Verified RN
                                          </span>
                                        ) : (
                                          <span style={{ fontSize: '0.68rem', padding: '1px 6px', background: '#FEF3C7', color: '#92400E', borderRadius: 9999, fontWeight: 700 }}>
                                            ⏳ Pending Review
                                          </span>
                                        )}
                                      </div>
                                      <div style={{ fontSize: '0.74rem', color: '#64748B', marginTop: '2px' }}>
                                        {matchedNurse ? `${matchedNurse.qualification} • ${nurseArea} • ${matchedNurse.phone}` : (obj.metadata?.description || 'Nursing Council Reg Certificate')}
                                      </div>
                                    </div>
                                  );
                                })()
                              ) : obj.category === 'invoices' ? (
                                <div>
                                  <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--primary-navy-900)' }}>
                                    Patient: {obj.metadata?.patientName || 'Direct Billing'}
                                  </div>
                                  <div style={{ fontSize: '0.72rem', color: '#64748B' }}>
                                    Ref: {obj.metadata?.bookingId || 'Direct'}
                                  </div>
                                </div>
                              ) : obj.metadata?.patientName ? (
                                <div>
                                  <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--primary-navy-900)' }}>
                                    {obj.metadata.patientName}
                                  </div>
                                  <div style={{ fontSize: '0.72rem', color: '#64748B' }}>
                                    Ref: {obj.metadata.bookingId || 'Direct Upload'}
                                  </div>
                                </div>
                              ) : (
                                <span style={{ fontSize: '0.76rem', color: '#94A3B8' }}>{obj.metadata?.description || 'System asset'}</span>
                              )}
                            </td>

                            {/* Size */}
                            <td>
                              <span style={{ fontSize: '0.82rem', color: 'var(--neutral-700)', fontWeight: 600 }}>
                                {(obj.sizeBytes / 1024).toFixed(0)} KB
                              </span>
                            </td>

                            {/* Upload Date */}
                            <td>
                              <span style={{ fontSize: '0.78rem', color: 'var(--neutral-500)' }}>
                                {formatDateTimeDDMMYY(obj.uploadedAt)}
                              </span>
                            </td>

                            {/* Actions */}
                            <td style={{ textAlign: 'right' }}>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                                {obj.category === 'certificates' && (() => {
                                  const matchedNurse = nurses.find((n) =>
                                    n.id === obj.metadata?.nurseId ||
                                    n.id === obj.metadata?.bookingId ||
                                    obj.key.toLowerCase().includes(n.id.toLowerCase()) ||
                                    (obj.metadata?.patientName && n.name.toLowerCase() === obj.metadata.patientName.toLowerCase()) ||
                                    obj.fileName.toLowerCase().includes(n.name.toLowerCase().split(' ')[0] || '')
                                  );
                                  if (matchedNurse && !matchedNurse.certificateVerified && onUpdateNurseRecord) {
                                    return (
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          await onUpdateNurseRecord(matchedNurse.id, { certificateVerified: true, status: 'Active' });
                                          try {
                                            await dbUpdateNurseById(matchedNurse.id, { certificateVerified: true, status: 'Active' });
                                          } catch { }
                                          broadcastRealtimeUpdate('NURSE_UPDATE', { ...matchedNurse, certificateVerified: true, status: 'Active' });
                                          showToast(`Verified & Approved Certificate for ${matchedNurse.name}!`);
                                        }}
                                        className="btn btn-sm"
                                        style={{
                                          background: '#ECFDF5',
                                          border: '1px solid #A7F3D0',
                                          color: '#059669',
                                          padding: '0.25rem 0.55rem',
                                          borderRadius: 6,
                                          fontSize: '0.72rem',
                                          fontWeight: 700,
                                          cursor: 'pointer'
                                        }}
                                        title="Approve and verify this nurse certificate"
                                      >
                                        ✓ Approve RN
                                      </button>
                                    );
                                  }
                                  return null;
                                })()}

                                {isPrescription && (
                                  <button
                                    type="button"
                                    onClick={() => handleViewStorageObjectPrescription(obj)}
                                    className="btn btn-sm"
                                    style={{
                                      background: '#ECFDF5',
                                      border: '1px solid #A7F3D0',
                                      color: '#059669',
                                      padding: '0.25rem 0.55rem',
                                      borderRadius: 6,
                                      fontSize: '0.74rem',
                                      fontWeight: 700,
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '0.25rem'
                                    }}
                                    title="Inspect Prescription Document"
                                  >
                                    <Eye size={12} />
                                    <span>View Rx</span>
                                  </button>
                                )}

                                {isInvoice && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const matchingBooking = bookings.find((b) => b.id === obj.metadata?.bookingId);
                                      if (matchingBooking) {
                                        handleViewBookingInvoice(matchingBooking);
                                      } else {
                                        window.open(obj.dataUrl || obj.publicUrl, '_blank');
                                      }
                                    }}
                                    className="btn btn-sm"
                                    style={{
                                      background: '#FFFBEB',
                                      border: '1px solid #FDE68A',
                                      color: '#B45309',
                                      padding: '0.25rem 0.55rem',
                                      borderRadius: 6,
                                      fontSize: '0.74rem',
                                      fontWeight: 700,
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '0.25rem'
                                    }}
                                    title="View Invoice"
                                  >
                                    <Receipt size={12} />
                                    <span>Invoice</span>
                                  </button>
                                )}

                                <a
                                  href={obj.publicUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="btn btn-sm"
                                  style={{
                                    background: '#EFF6FF',
                                    border: '1px solid #BFDBFE',
                                    color: '#1E3A8A',
                                    padding: '0.25rem 0.55rem',
                                    borderRadius: 6,
                                    fontSize: '0.74rem',
                                    fontWeight: 700,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.25rem',
                                    textDecoration: 'none'
                                  }}
                                  title="Open file in new tab"
                                >
                                  <ExternalLink size={12} />
                                  <span>View File</span>
                                </a>
                                <button
                                  type="button"
                                  onClick={() => handleCopyPublicUrl(obj.publicUrl)}
                                  style={{
                                    background: '#F1F5F9',
                                    border: '1px solid #CBD5E1',
                                    color: '#334155',
                                    padding: '0.28rem 0.45rem',
                                    borderRadius: 6,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center'
                                  }}
                                  title="Copy Cloudflare Public URL"
                                >
                                  <Copy size={13} />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleDeleteObjectClick(obj)}
                                  style={{
                                    background: '#FEF2F2',
                                    border: '1px solid #FECDD3',
                                    color: '#E11D48',
                                    padding: '0.28rem 0.45rem',
                                    borderRadius: 6,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center'
                                  }}
                                  title="Delete from Storage Bucket"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* CREATE / EDIT COUPON MODAL */}
      {isCouponModalOpen && (
        <div
          className="modal-overlay"
          onClick={() => setIsCouponModalOpen(false)}
          style={{ zIndex: 99999, pointerEvents: 'auto' }}
        >
          <div
            className="modal-box"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 540, borderRadius: 20, pointerEvents: 'auto' }}
          >
            {/* Modal Header */}
            <div className="modal-header" style={{ padding: '1.25rem 1.5rem', background: '#FAFAFA', borderBottom: '1px solid var(--neutral-200)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                <div style={{ width: 36, height: 36, borderRadius: 10, background: 'var(--primary-navy-950)', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Tag size={18} />
                </div>
                <div>
                  <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--primary-navy-950)', margin: 0 }}>
                    {editingCoupon ? `Edit Coupon: ${editingCoupon.code}` : 'Create New Supabase Coupon'}
                  </h3>
                  <div style={{ fontSize: '0.76rem', color: 'var(--neutral-500)', fontWeight: 500 }}>
                    Changes sync immediately across customer booking flows and database
                  </div>
                </div>
              </div>
              <button
                onClick={() => setIsCouponModalOpen(false)}
                style={{ background: '#F1F5F9', border: 'none', borderRadius: '50%', width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <X size={17} />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSaveCoupon} className="modal-body" style={{ padding: '1.25rem 1.5rem' }}>
              {couponFormError && (
                <div style={{ padding: '0.65rem 0.85rem', background: '#FEF2F2', border: '1px solid #FECDD3', borderRadius: 8, color: '#DC2626', fontSize: '0.82rem', fontWeight: 600, marginBottom: '1rem' }}>
                  {couponFormError}
                </div>
              )}

              {/* Row 1: Code & Status */}
              <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                    COUPON CODE *
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. MONSOON50"
                    value={couponForm.code}
                    onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })}
                    style={{
                      fontFamily: 'monospace',
                      fontWeight: 800,
                      letterSpacing: '0.04em',
                      textTransform: 'uppercase'
                    }}
                    className="form-control"
                    required
                  />
                </div>

                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                    STATUS
                  </label>
                  <select
                    className="form-control"
                    value={couponForm.status}
                    onChange={(e) => setCouponForm({ ...couponForm, status: e.target.value as any })}
                  >
                    <option value="Active">Active (Redeemable)</option>
                    <option value="Inactive">Inactive (Hidden)</option>
                  </select>
                </div>
              </div>

              {/* Row 2: Discount Type & Value */}
              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                    DISCOUNT TYPE
                  </label>
                  <select
                    className="form-control"
                    value={couponForm.discountType}
                    onChange={(e) => setCouponForm({ ...couponForm, discountType: e.target.value as any })}
                  >
                    <option value="flat">Flat Amount (₹)</option>
                    <option value="percent">Percentage (%)</option>
                  </select>
                </div>

                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                    {couponForm.discountType === 'flat' ? 'AMOUNT (₹) *' : 'PERCENT (%) *'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={couponForm.discountType === 'percent' ? 100 : 5000}
                    value={couponForm.discountValue}
                    onChange={(e) => setCouponForm({ ...couponForm, discountValue: Number(e.target.value) })}
                    className="form-control"
                    required
                  />
                </div>

                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                    MAX CAP (₹)
                  </label>
                  <input
                    type="number"
                    placeholder="e.g. 500 (No limit)"
                    value={couponForm.maxDiscount}
                    onChange={(e) => setCouponForm({ ...couponForm, maxDiscount: e.target.value })}
                    className="form-control"
                    style={{ background: '#FFFFFF' }}
                  />
                </div>
              </div>

              {/* Row 3: Minimum Order & Usage Limit */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                    MIN ORDER AMOUNT (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={couponForm.minOrderAmount}
                    onChange={(e) => setCouponForm({ ...couponForm, minOrderAmount: Number(e.target.value) })}
                    className="form-control"
                  />
                </div>

                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                    USAGE LIMIT (TOTAL)
                  </label>
                  <input
                    type="number"
                    placeholder="Unlimited"
                    value={couponForm.usageLimit}
                    onChange={(e) => setCouponForm({ ...couponForm, usageLimit: e.target.value })}
                    className="form-control"
                  />
                </div>
              </div>

              {/* Row 4: Valid Until Date */}
              <div style={{ marginBottom: '0.85rem' }}>
                <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                  EXPIRY DATE (OPTIONAL)
                </label>
                <input
                  type="date"
                  value={couponForm.validUntil}
                  onChange={(e) => setCouponForm({ ...couponForm, validUntil: e.target.value })}
                  className="form-control"
                />
              </div>

              {/* Row 5: Description */}
              <div style={{ marginBottom: '1rem' }}>
                <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                  PATIENT DESCRIPTION *
                </label>
                <input
                  type="text"
                  placeholder="e.g. ₹100 flat discount for first home visit in Hyderabad"
                  value={couponForm.description}
                  onChange={(e) => setCouponForm({ ...couponForm, description: e.target.value })}
                  className="form-control"
                  required
                />
              </div>

              <div style={{ marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <input
                  type="checkbox"
                  id="cShowModal"
                  checked={couponForm.showInBookingModal}
                  onChange={(e) => setCouponForm({ ...couponForm, showInBookingModal: e.target.checked })}
                  style={{ width: 16, height: 16, cursor: 'pointer' }}
                />
                <label htmlFor="cShowModal" style={{ fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer', margin: 0 }}>
                  Show this coupon in the Home Screen Booking Modal
                </label>
              </div>

              {/* Live Preview Card */}
              <div style={{ background: '#F8FAFC', border: '1px dashed #CBD5E1', borderRadius: 10, padding: '0.75rem', marginBottom: '1.25rem' }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--neutral-500)', fontWeight: 700, textTransform: 'uppercase', marginBottom: '0.35rem' }}>
                  Live Patient Preview in Booking Modal:
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#ECFDF5', border: '1px solid #A7F3D0', borderRadius: 8, padding: '0.45rem 0.65rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', color: '#065F46', fontWeight: 600 }}>
                    <CheckCircle size={15} style={{ color: '#059669' }} />
                    <span><strong>{couponForm.code || 'CODE'}</strong> applied ({couponForm.description || 'Description'})</span>
                  </div>
                  <span style={{ fontWeight: 800, color: '#059669', fontSize: '0.84rem' }}>
                    -{couponForm.discountType === 'flat' ? `₹${couponForm.discountValue}` : `${couponForm.discountValue}%`}
                  </span>
                </div>
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'flex', gap: '0.65rem', justifyContent: 'flex-end', alignItems: 'center' }}>
                {editingCoupon && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsCouponModalOpen(false);
                      handleDeleteCouponClick(editingCoupon);
                    }}
                    className="btn btn-outline"
                    style={{
                      borderColor: '#FECDD3',
                      color: '#E11D48',
                      background: '#FFF1F2',
                      marginRight: 'auto',
                      borderRadius: 9999,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      fontWeight: 700
                    }}
                  >
                    <Trash2 size={15} />
                    <span>Delete Promo Code</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsCouponModalOpen(false)}
                  className="btn btn-outline"
                  style={{ borderRadius: 9999 }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingCoupon}
                  className="btn btn-danger"
                  style={{ borderRadius: 9999, fontWeight: 700, minWidth: 140, justifyContent: 'center' }}
                >
                  {isSubmittingCoupon ? 'Saving to Supabase...' : editingCoupon ? 'Update Coupon' : 'Create & Publish'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 0. ADMIN REASSIGN / REFER TO OTHER NURSE MODAL */}
      {/* ========================================================================= */}
      {adminReassignBooking && (
        <div
          className="modal-overlay"
          data-lenis-prevent="true"
          onClick={() => setAdminReassignBooking(null)}
          style={{ zIndex: 99999, pointerEvents: 'auto' }}
        >
          <div
            className="modal-box"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 540, borderRadius: 20, pointerEvents: 'auto', maxHeight: '90vh', overflowY: 'auto' }}
          >
            <div className="modal-header" style={{ padding: '1.25rem 1.5rem', background: '#FEF3C7', borderBottom: '1px solid #FDE68A' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                <div style={{ width: 36, height: 36, borderRadius: 10, background: '#D97706', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <RefreshCw size={18} />
                </div>
                <div>
                  <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: '#92400E', margin: 0 }}>
                    Refer & Reassign to Colleague Nurse
                  </h3>
                  <div style={{ fontSize: '0.76rem', color: '#B45309', fontWeight: 600 }}>
                    Order Ref: #{adminReassignBooking.id} • {adminReassignBooking.patientName} ({adminReassignBooking.area})
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAdminReassignBooking(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#92400E', display: 'flex' }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ padding: '1.5rem' }}>
              {/* Previous Nurse Decline Details */}
              <div style={{ background: '#FFF1F2', border: '1px solid #FECDD3', borderRadius: 10, padding: '0.85rem 1rem', marginBottom: '1.25rem' }}>
                <div style={{ fontWeight: 800, color: '#9F1239', fontSize: '0.86rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <AlertCircle size={15} />
                  <span>Assigned Nurse Declined This Order:</span>
                </div>
                <div style={{ fontSize: '0.82rem', color: '#BE123C', marginTop: '0.25rem', fontWeight: 600 }}>
                  {adminReassignBooking.rejectionReason || 'Declined by nurse due to active emergency / schedule conflict.'}
                </div>
                <div style={{ fontSize: '0.74rem', color: '#64748B', marginTop: '0.35rem' }}>
                  Patient: <strong>{adminReassignBooking.patientName}</strong> • Phone: {adminReassignBooking.patientPhone} • Area: <strong>{adminReassignBooking.area}</strong>
                </div>
              </div>

              {/* Select Other Nurse */}
              <div className="form-group" style={{ marginBottom: '1.25rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <label className="form-label" style={{ fontWeight: 750, color: 'var(--primary-navy-950)', margin: 0 }}>
                    Select Available Nurse to Refer Visit To:
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const target = adminReassignBooking;
                      setSearchAssignBooking(target);
                      setNurseSearchQuery('');
                      setNurseSearchFilterArea(target.area || 'all');
                      setAdminReassignBooking(null);
                    }}
                    className="btn btn-outline btn-sm"
                    style={{
                      fontSize: '0.76rem',
                      padding: '0.25rem 0.6rem',
                      borderColor: '#0284C7',
                      color: '#0284C7',
                      background: '#F0F9FF',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.3rem',
                      fontWeight: 750
                    }}
                    title="Open full interactive nurse search & dispatch modal"
                  >
                    <Search size={13} />
                    <span>Search Nurse Roster</span>
                  </button>
                </div>
                <select
                  className="form-control"
                  value={selectedReferralNurseId}
                  onChange={(e) => setSelectedReferralNurseId(e.target.value)}
                  style={{ width: '100%', padding: '0.6rem 0.75rem', borderRadius: 8, fontSize: '0.86rem', border: '1px solid #CBD5E1', fontWeight: 600 }}
                >
                  <option value="" disabled>Choose verified nurse from fleet...</option>
                  {nurses.map((n) => {
                    const isSameArea = n.serviceArea === adminReassignBooking.area;
                    const isPreviousNurse = n.id === adminReassignBooking.assignedNurseId;
                    return (
                      <option
                        key={n.id}
                        value={n.id}
                        disabled={!n.certificateVerified || isPreviousNurse}
                      >
                        {n.name} — Station: {n.serviceArea} {isSameArea ? '★ (Same Area Match)' : ''} {isPreviousNurse ? '(Previously Declined)' : n.certificateVerified ? '✓ Verified' : '⚠️ Unverified'}
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* Referral Note */}
              <div className="form-group" style={{ marginBottom: '1.25rem' }}>
                <label className="form-label" style={{ fontWeight: 700, fontSize: '0.82rem', color: '#475569', marginBottom: '0.35rem', display: 'block' }}>
                  Referral Note / Dispatch Instruction:
                </label>
                <input
                  type="text"
                  className="form-control"
                  value={referralRuleNote}
                  onChange={(e) => setReferralRuleNote(e.target.value)}
                  placeholder="e.g. Reassigned following colleague decline, urgent patient attending"
                  style={{ width: '100%', padding: '0.55rem 0.75rem', borderRadius: 8, fontSize: '0.82rem', border: '1px solid #CBD5E1' }}
                />
              </div>

              <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.5rem' }}>
                <button
                  type="button"
                  onClick={() => setAdminReassignBooking(null)}
                  className="btn btn-outline"
                  style={{ flex: 1, padding: '0.65rem' }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!selectedReferralNurseId}
                  onClick={async () => {
                    if (!selectedReferralNurseId) return;
                    const newNurse = nurses.find((n) => n.id === selectedReferralNurseId);
                    if (!await assignOrder(
                      adminReassignBooking.id,
                      selectedReferralNurseId,
                      referralRuleNote || `Referred by Admin to ${newNurse?.name}`
                    )) return;
                    showToast(`Order #${adminReassignBooking.id} successfully referred and reassigned to Nurse ${newNurse?.name}!`);
                    setAdminReassignBooking(null);
                  }}
                  className="btn btn-primary"
                  style={{
                    flex: 1.5,
                    padding: '0.65rem',
                    background: selectedReferralNurseId ? '#0284C7' : '#94A3B8',
                    color: '#FFF',
                    fontWeight: 800,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.4rem',
                    borderRadius: 8
                  }}
                >
                  <UserCheck size={16} />
                  <span>Confirm Referral & Reassign</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* ========================================================================= */}
      {/* SEARCH NURSE & ASSIGN MODAL (SMART ROUTING) */}
      {/* ========================================================================= */}
      {searchAssignBooking && (
        <div
          className="modal-overlay"
          data-lenis-prevent="true"
          onClick={() => setSearchAssignBooking(null)}
          style={{ zIndex: 99999, pointerEvents: 'auto' }}
        >
          <div
            className="modal-box"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 640, borderRadius: 20, pointerEvents: 'auto', maxHeight: '90vh', overflowY: 'auto' }}
          >
            <div className="modal-header" style={{ padding: '1.25rem 1.5rem', background: '#F0F9FF', borderBottom: '1px solid #BAE6FD' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                <div style={{ width: 38, height: 38, borderRadius: 10, background: '#0284C7', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Search size={20} />
                </div>
                <div>
                  <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: '#0369A1', margin: 0 }}>
                    Search Nurse & Assign Order #{searchAssignBooking.id}
                  </h3>
                  <div style={{ fontSize: '0.78rem', color: '#0284C7', fontWeight: 600 }}>
                    Smart Routing: Select verified nurse in Hyderabad fleet to dispatch order
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSearchAssignBooking(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#0369A1', display: 'flex' }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ padding: '1.5rem' }}>
              {/* Order Brief Summary Card */}
              <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 12, padding: '0.9rem 1.15rem', marginBottom: '1.25rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div>
                    <div style={{ fontWeight: 800, color: 'var(--primary-navy-950)', fontSize: '0.95rem' }}>
                      {searchAssignBooking.patientName} • {searchAssignBooking.serviceTitle}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: '#64748B', display: 'flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.2rem' }}>
                      <MapPin size={13} style={{ color: '#0284C7' }} />
                      <span>Locality: <strong>{searchAssignBooking.area}</strong></span>
                      {searchAssignBooking.fullAddress && <span>({searchAssignBooking.fullAddress})</span>}
                    </div>
                  </div>
                  <span style={{ fontSize: '0.75rem', background: '#ECFDF5', color: '#059669', padding: '3px 8px', borderRadius: 9999, fontWeight: 700, border: '1px solid #A7F3D0', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '2px' }}>
                    <span>Fee: ₹{searchAssignBooking.finalFee !== undefined ? searchAssignBooking.finalFee : (searchAssignBooking.estimatedFee || 0)}</span>
                    {searchAssignBooking.promoCode && (
                      <span style={{ fontSize: '0.65rem', color: '#047857' }}>🎉 {searchAssignBooking.promoCode} (-₹{searchAssignBooking.discountRupees})</span>
                    )}
                  </span>
                </div>
              </div>

              {/* Live Search Input & Filter Pills */}
              <div style={{ marginBottom: '1rem' }}>
                <div style={{ position: 'relative', marginBottom: '0.65rem' }}>
                  <input
                    type="text"
                    placeholder="Search nurse by name, area, phone, qualification..."
                    value={nurseSearchQuery}
                    onChange={(e) => setNurseSearchQuery(e.target.value)}
                    className="form-control"
                    style={{ paddingLeft: '2.2rem', fontSize: '0.88rem', padding: '0.55rem 0.85rem 0.55rem 2.2rem', borderRadius: 8 }}
                    autoFocus
                  />
                  <Search size={15} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: '#94A3B8' }} />
                  {nurseSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setNurseSearchQuery('')}
                      style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: '#94A3B8', cursor: 'pointer' }}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.76rem', color: '#64748B', fontWeight: 600 }}>Filter:</span>
                  <button
                    type="button"
                    onClick={() => setNurseSearchFilterArea('all')}
                    className={`btn btn-sm ${nurseSearchFilterArea === 'all' ? 'btn-primary' : 'btn-outline'}`}
                    style={{ fontSize: '0.72rem', padding: '0.2rem 0.55rem' }}
                  >
                    All Zones ({nurses.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setNurseSearchFilterArea(searchAssignBooking.area)}
                    className={`btn btn-sm ${nurseSearchFilterArea === searchAssignBooking.area ? 'btn-primary' : 'btn-outline'}`}
                    style={{
                      fontSize: '0.72rem',
                      padding: '0.2rem 0.55rem',
                      background: nurseSearchFilterArea === searchAssignBooking.area ? '#059669' : undefined,
                      borderColor: '#059669',
                      color: nurseSearchFilterArea === searchAssignBooking.area ? '#FFF' : '#059669',
                      fontWeight: 750
                    }}
                  >
                    🎯 Matching Locality ({searchAssignBooking.area})
                  </button>
                  <label style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.76rem', cursor: 'pointer', color: '#334155' }}>
                    <input
                      type="checkbox"
                      checked={nurseSearchFilterVerifiedOnly}
                      onChange={(e) => setNurseSearchFilterVerifiedOnly(e.target.checked)}
                    />
                    <span>Verified RNs Only</span>
                  </label>
                </div>
              </div>

              {/* Nurses Results List */}
              <div style={{ maxHeight: 380, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                {(() => {
                  const query = nurseSearchQuery.toLowerCase().trim();
                  const filteredNurses = nurses.filter((n) => {
                    if (nurseSearchFilterVerifiedOnly && !n.certificateVerified) return false;
                    if (nurseSearchFilterArea !== 'all' && n.serviceArea !== nurseSearchFilterArea) return false;
                    if (!query) return true;
                    return (
                      n.name.toLowerCase().includes(query) ||
                      n.phone.includes(query) ||
                      n.serviceArea.toLowerCase().includes(query) ||
                      (n.qualification && n.qualification.toLowerCase().includes(query))
                    );
                  }).sort((a, b) => {
                    const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                    const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                    return timeB - timeA;
                  });

                  if (filteredNurses.length === 0) {
                    return (
                      <div style={{ textAlign: 'center', padding: '2rem 1rem', color: '#64748B', background: '#F8FAFC', borderRadius: 10 }}>
                        <Search size={28} style={{ color: '#94A3B8', marginBottom: '0.4rem' }} />
                        <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>No matching nurses found</div>
                        <div style={{ fontSize: '0.78rem' }}>Try clearing filters or searching another area</div>
                      </div>
                    );
                  }

                  return filteredNurses.map((n) => {
                    const isAreaMatch = n.serviceArea.toLowerCase() === searchAssignBooking.area.toLowerCase();
                    const activeCount = bookings.filter((b) => b.assignedNurseId === n.id && (b.status === 'Assigned' || b.status === 'In-Progress')).length;

                    return (
                      <div
                        key={n.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '0.85rem 1rem',
                          borderRadius: 10,
                          border: isAreaMatch ? '2px solid #10B981' : '1px solid #E2E8F0',
                          background: isAreaMatch ? '#F0FDF4' : '#FFFFFF',
                          gap: '0.75rem',
                          flexWrap: 'wrap'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                          <div style={{
                            width: 40,
                            height: 40,
                            borderRadius: '50%',
                            background: isAreaMatch ? '#10B981' : '#0284C7',
                            color: '#FFF',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontWeight: 800,
                            fontSize: '0.9rem',
                            flexShrink: 0
                          }}>
                            {n.name.charAt(0)}
                          </div>
                          <div>
                            <div style={{ fontWeight: 800, color: 'var(--primary-navy-950)', fontSize: '0.92rem', display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                              <span>{n.name}</span>
                              {n.phone && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openNurseWhatsAppMenu(n);
                                  }}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    width: 20,
                                    height: 20,
                                    borderRadius: '50%',
                                    background: '#25D366',
                                    color: '#FFFFFF',
                                    border: 'none',
                                    cursor: 'pointer',
                                    padding: 0
                                  }}
                                  title={`WhatsApp options for ${n.name} (+91 ${n.phone.replace(/\D/g, '').slice(-10)})`}
                                >
                                  <MessageCircle size={12} fill="#FFFFFF" />
                                </button>
                              )}
                              {n.certificateVerified ? (
                                <span className="status-pill success" style={{ fontSize: '0.68rem', padding: '1px 6px' }}>✓ Verified RN</span>
                              ) : (
                                <span className="status-pill warning" style={{ fontSize: '0.68rem', padding: '1px 6px' }}>Pending</span>
                              )}
                              {isAreaMatch && (
                                <span style={{ fontSize: '0.68rem', background: '#10B981', color: '#FFF', padding: '1px 6px', borderRadius: 9999, fontWeight: 800 }}>
                                  🎯 Area Match
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: '0.78rem', color: '#64748B', display: 'flex', gap: '0.6rem', flexWrap: 'wrap', marginTop: 2 }}>
                              <span>Zone: <strong>{n.serviceArea}</strong></span>
                              <span>•</span>
                              <span>Exp: {n.experienceYears ?? 'Not provided'} yrs</span>
                              <span>•</span>
                              <span>Active Visits: <strong>{activeCount}</strong></span>
                            </div>

                            {/* Procedure Skill Match Indicator */}
                            {(() => {
                              const reqSkill = matchNurseSkillToService(searchAssignBooking.serviceTitle || searchAssignBooking.serviceId);
                              const isSkillMatch = reqSkill && Array.isArray(n.skills) && n.skills.includes(reqSkill);
                              if (!reqSkill && (!n.skills || n.skills.length === 0)) return null;

                              return (
                                <div style={{ marginTop: '0.35rem', display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                                  {reqSkill && (
                                    isSkillMatch ? (
                                      <span style={{ fontSize: '0.72rem', background: '#DCFCE7', color: '#15803D', border: '1px solid #86EFAC', padding: '1px 7px', borderRadius: 9999, fontWeight: 800 }}>
                                        ✓ Trained in {reqSkill}
                                      </span>
                                    ) : (
                                      <span style={{ fontSize: '0.72rem', background: '#FEF3C7', color: '#B45309', border: '1px solid #FCD34D', padding: '1px 7px', borderRadius: 9999, fontWeight: 700 }}>
                                        ⚠️ Requires {reqSkill} (Not selected by nurse)
                                      </span>
                                    )
                                  )}
                                  {Array.isArray(n.skills) && n.skills.length > 0 && (
                                    <span style={{ fontSize: '0.7rem', color: '#64748B' }}>
                                      Procedures: {n.skills.join(', ')}
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={!n.certificateVerified}
                          onClick={async () => {
                            if (!n.certificateVerified) {
                              alert('Cannot assign booking: Nurse certificate is not verified.');
                              return;
                            }
                            if (!await assignOrder(
                              searchAssignBooking.id,
                              n.id,
                              `Smart Search Dispatched: Assigned to ${n.name} (${n.serviceArea})${isAreaMatch ? ' [Rule 2 Locality Match]' : ''}`
                            )) return;
                            showToast(`Order #${searchAssignBooking.id} assigned to Nurse ${n.name}!`);
                            setSearchAssignBooking(null);
                          }}
                          className="btn btn-sm btn-primary"
                          style={{
                            background: n.certificateVerified ? (isAreaMatch ? '#059669' : '#0284C7') : '#94A3B8',
                            borderColor: n.certificateVerified ? (isAreaMatch ? '#059669' : '#0284C7') : '#94A3B8',
                            color: '#FFF',
                            fontWeight: 750,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.35rem',
                            padding: '0.4rem 0.85rem',
                            borderRadius: 6,
                            cursor: n.certificateVerified ? 'pointer' : 'not-allowed'
                          }}
                        >
                          <span>Assign & Dispatch</span>
                          <ArrowRight size={13} />
                        </button>
                      </div>
                    );
                  });
                })()}
              </div>

              <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid #E2E8F0', display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={() => setSearchAssignBooking(null)}
                  className="btn btn-outline btn-sm"
                  style={{ padding: '0.5rem 1.25rem' }}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 1. CREATE / EDIT BOOKING MODAL */}
      {/* ========================================================================= */}
      {isBookingModalOpen && (
        <div
          className="modal-overlay"
          data-lenis-prevent="true"
          onClick={() => setIsBookingModalOpen(false)}
          style={{ zIndex: 99999, pointerEvents: 'auto' }}
        >
          <div
            className="modal-box"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 580, borderRadius: 20, pointerEvents: 'auto', maxHeight: '90vh', overflowY: 'auto' }}
          >
            <div className="modal-header" style={{ padding: '1.25rem 1.5rem', background: '#FAFAFA', borderBottom: '1px solid var(--neutral-200)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                <div style={{ width: 36, height: 36, borderRadius: 10, background: 'var(--primary-navy-950)', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Calendar size={18} />
                </div>
                <div>
                  <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--primary-navy-950)', margin: 0 }}>
                    {editingBooking ? `Edit Booking: ${editingBooking.id}` : 'Create New Patient Booking'}
                  </h3>
                  <div style={{ fontSize: '0.76rem', color: 'var(--neutral-500)', fontWeight: 500 }}>
                    Directly updates dispatch records in Supabase <code>bookings</code> table
                  </div>
                </div>
              </div>
              <button
                onClick={() => setIsBookingModalOpen(false)}
                style={{ background: '#F1F5F9', border: 'none', borderRadius: '50%', width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <X size={17} />
              </button>
            </div>

            <form onSubmit={handleSaveBookingSubmit} className="modal-body" style={{ padding: '1.25rem 1.5rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>PATIENT FULL NAME *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Ramesh Chandra"
                    value={bookingForm.patientName}
                    onChange={(e) => setBookingForm({ ...bookingForm, patientName: e.target.value })}
                    className="form-control"
                  />
                </div>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>PHONE NUMBER *</label>
                  <input
                    type="tel"
                    required
                    placeholder="+91 98765 43210"
                    value={bookingForm.patientPhone}
                    onChange={(e) => setBookingForm({ ...bookingForm, patientPhone: e.target.value })}
                    className="form-control"
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1.2fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>PATIENT AGE</label>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={bookingForm.patientAge}
                    onChange={(e) => setBookingForm({ ...bookingForm, patientAge: e.target.value })}
                    className="form-control"
                  />
                </div>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>GENDER</label>
                  <select
                    className="form-control"
                    value={bookingForm.patientGender}
                    onChange={(e) => setBookingForm({ ...bookingForm, patientGender: e.target.value })}
                  >
                    <option value="">Not specified</option>
                    <option value="Female">Female</option>
                    <option value="Male">Male</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>AREA / LOCALITY</label>
                  <input
                    type="text"
                    list="booking-modal-areas-list"
                    className="form-control"
                    placeholder="e.g. Kondapur, Gachibowli, Kukatpally..."
                    value={bookingForm.area}
                    onChange={(e) => setBookingForm({ ...bookingForm, area: e.target.value })}
                    required
                  />
                  <datalist id="booking-modal-areas-list">
                    <option value="Gachibowli" />
                    <option value="LB Nagar" />
                    <option value="Madhapur" />
                    <option value="Banjara Hills" />
                    <option value="Kukatpally" />
                    <option value="Kondapur" />
                    <option value="Jubilee Hills" />
                    <option value="Secunderabad" />
                  </datalist>
                </div>
              </div>

              {/* Timing Concept: Instant vs Scheduled */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>BOOKING TYPE</label>
                  <select
                    className="form-control"
                    value={bookingForm.bookingType}
                    onChange={(e) => setBookingForm({ ...bookingForm, bookingType: e.target.value as any })}
                  >
                    <option value="instant">⚡ Instant (ASAP Emergency Visit)</option>
                    <option value="scheduled">📅 Scheduled (Specific Date & 2-Hour Slot)</option>
                  </select>
                </div>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                    {bookingForm.bookingType === 'scheduled' ? 'SCHEDULED 2-HR SLOT *' : 'DISPATCH TIMING'}
                  </label>
                  {bookingForm.bookingType === 'scheduled' ? (
                    <input
                      type="text"
                      placeholder="e.g. Tomorrow: 10:00 AM - 12:00 PM"
                      value={bookingForm.scheduledSlot}
                      onChange={(e) => setBookingForm({ ...bookingForm, scheduledSlot: e.target.value })}
                      className="form-control"
                      required
                    />
                  ) : (
                    <input
                      type="text"
                      disabled
                      value="Immediate Dispatch (Within 45 Mins)"
                      className="form-control"
                      style={{ background: '#F1F5F9', color: '#475569' }}
                    />
                  )}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>CLINICAL PROCEDURE</label>
                  <select
                    className="form-control"
                    value={bookingForm.serviceId}
                    onChange={(e) => {
                      const selVal = e.target.value;
                      const sel = services.find((s) => s.id === selVal);
                      setBookingForm({
                        ...bookingForm,
                        serviceId: selVal as ServiceId,
                        serviceTitle: sel ? sel.title : (selVal === 'other' ? (bookingForm.serviceTitle === 'IV Saline Infusion' ? '' : bookingForm.serviceTitle) : bookingForm.serviceTitle),
                        estimatedFee: sel?.priceNumber ?? (selVal === 'other' ? 0 : bookingForm.estimatedFee)
                      });
                    }}
                  >
                    {services.filter(s => s.id !== 'other').map((s) => (
                      <option key={s.id} value={s.id}>{s.title} (₹{s.priceNumber})</option>
                    ))}
                    <option value="other">Other Nursing Service / Custom Care</option>
                  </select>
                </div>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>ESTIMATED FEE (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={bookingForm.estimatedFee}
                    onChange={(e) => setBookingForm({ ...bookingForm, estimatedFee: Number(e.target.value) })}
                    className="form-control"
                  />
                  {bookingForm.estimatedFee === 0 && (bookingForm.serviceId as string) !== 'other' && (
                    <span style={{ fontSize: '0.7rem', color: '#059669', fontWeight: 600 }}>Free / Decided at service</span>
                  )}
                </div>
              </div>

              {(bookingForm.serviceId as string) === 'other' && (
                <div style={{ marginBottom: '0.85rem', animation: 'fadeIn 0.2s ease-in-out' }}>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0369A1' }}>
                    SPECIFY OTHER NURSING PROCEDURE *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Enter custom procedure name (e.g. Nebulization, Tracheostomy care, Bed bath...)"
                    value={bookingForm.serviceTitle}
                    onChange={(e) => setBookingForm({ ...bookingForm, serviceTitle: e.target.value })}
                    className="form-control"
                    style={{ borderColor: '#38BDF8', backgroundColor: '#F0F9FF' }}
                  />
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>DISPATCH STATUS</label>
                  <select
                    className="form-control"
                    value={bookingForm.status}
                    onChange={(e) => setBookingForm({ ...bookingForm, status: e.target.value as any })}
                  >
                    <option value="Pending">Pending (Unassigned)</option>
                    <option value="Assigned">Assigned</option>
                    <option value="In-Progress">In-Progress</option>
                    <option value="Completed">Completed</option>
                    <option value="Cancelled">Cancelled by Patient / Coordinator</option>
                    <option value="Rejected">Rejected by Admin</option>
                  </select>
                </div>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>ASSIGNED NURSE</label>
                  <select
                    className="form-control"
                    value={bookingForm.assignedNurseId}
                    onChange={(e) => setBookingForm({ ...bookingForm, assignedNurseId: e.target.value })}
                  >
                    <option value="">— Unassigned —</option>
                    {nurses.map((n) => (
                      <option key={n.id} value={n.id} disabled={!n.certificateVerified}>
                        {n.name} ({n.serviceArea}) {n.certificateVerified ? '✓ Verified' : '⚠️ No Certificate (Refer Only)'}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {(bookingForm.status === 'Cancelled' || bookingForm.status === 'Rejected') && (
                <div style={{ marginBottom: '0.85rem' }}>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700, color: '#DC2626' }}>
                    REJECTION / CANCELLATION REASON *
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Specify why this booking was cancelled/rejected by Admin..."
                    value={bookingForm.rejectionReason}
                    onChange={(e) => setBookingForm({ ...bookingForm, rejectionReason: e.target.value })}
                    className="form-control"
                    style={{ borderColor: '#FCA5A5', background: '#FEF2F2' }}
                    required
                  />
                </div>
              )}

              <div style={{ marginBottom: '0.85rem' }}>
                <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>STREET ADDRESS</label>
                <input
                  type="text"
                  placeholder="Flat/House number, Apartment, Landmark"
                  value={bookingForm.fullAddress}
                  onChange={(e) => setBookingForm({ ...bookingForm, fullAddress: e.target.value })}
                  className="form-control"
                />
              </div>

              <div style={{ marginBottom: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <input
                  type="checkbox"
                  id="bHasRx"
                  checked={bookingForm.hasPrescription}
                  onChange={(e) => setBookingForm({ ...bookingForm, hasPrescription: e.target.checked })}
                  style={{ width: 16, height: 16, cursor: 'pointer' }}
                />
                <label htmlFor="bHasRx" style={{ fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer', margin: 0 }}>
                  Doctor Clinical Prescription is Verified & Attached
                </label>
              </div>

              <div style={{ marginBottom: '1.25rem' }}>
                <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>DISPATCH / CLINICAL NOTES</label>
                <textarea
                  rows={2}
                  placeholder="Special clinical instructions, gate access codes, etc."
                  value={bookingForm.notes}
                  onChange={(e) => setBookingForm({ ...bookingForm, notes: e.target.value })}
                  className="form-control"
                />
              </div>

              <div style={{ display: 'flex', gap: '0.65rem', justifyContent: 'flex-end', alignItems: 'center' }}>
                {editingBooking && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsBookingModalOpen(false);
                      handleDeleteBookingClick(editingBooking);
                    }}
                    className="btn btn-outline"
                    style={{
                      borderColor: '#FECDD3',
                      color: '#E11D48',
                      background: '#FFF1F2',
                      marginRight: 'auto',
                      borderRadius: 9999,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      fontWeight: 700
                    }}
                  >
                    <Trash2 size={15} />
                    <span>Delete Booking</span>
                  </button>
                )}
                <button type="button" onClick={() => setIsBookingModalOpen(false)} className="btn btn-outline" style={{ borderRadius: 9999 }}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-danger" style={{ borderRadius: 9999, fontWeight: 700, minWidth: 140, justifyContent: 'center' }}>
                  {editingBooking ? 'Update Booking' : 'Create Booking'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. CREATE / EDIT NURSE MODAL */}
      {/* ========================================================================= */}
      {isNurseModalOpen && (
        <div
          className="modal-overlay"
          data-lenis-prevent="true"
          onClick={() => { if (!isSavingNurse) setIsNurseModalOpen(false); }}
          style={{ zIndex: 99999, pointerEvents: 'auto' }}
        >
          <div
            className="modal-box"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 580, borderRadius: 20, pointerEvents: 'auto', maxHeight: '90vh', overflowY: 'auto' }}
          >
            <div className="modal-header" style={{ padding: '1.25rem 1.5rem', background: '#FAFAFA', borderBottom: '1px solid var(--neutral-200)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                <div style={{ width: 36, height: 36, borderRadius: 10, background: 'var(--primary-navy-950)', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Users size={18} />
                </div>
                <div>
                  <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--primary-navy-950)', margin: 0 }}>
                    {editingNurse ? `Edit Nurse: ${editingNurse.name}` : 'Register New Certified Nurse'}
                  </h3>
                  <div style={{ fontSize: '0.76rem', color: 'var(--neutral-500)', fontWeight: 500 }}>
                    Synchronized with Supabase <code>nurses</code> and <code>app_users</code> tables
                  </div>
                </div>
              </div>
              <button
                onClick={() => setIsNurseModalOpen(false)}
                disabled={isSavingNurse}
                style={{ background: '#F1F5F9', border: 'none', borderRadius: '50%', width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <X size={17} />
              </button>
            </div>

            <form onSubmit={handleSaveNurseSubmit} className="modal-body" style={{ padding: '1.25rem 1.5rem' }}>
              <div style={{ marginBottom: '1.5rem' }}>
                <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--primary-navy-950)' }}>
                  NURSE PROFILE AVATAR (Optional)
                </label>
                <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                  {nurseForm.avatarUrl && (
                    <img
                      src={nurseForm.avatarUrl}
                      alt="Avatar preview"
                      style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: '50%', border: '2px solid #E2E8F0' }}
                    />
                  )}
                  <div style={{ flex: 1 }}>
                    <div style={{ position: 'relative' }}>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleNurseAvatarUpload}
                        disabled={isUploadingNurseAvatar}
                        className="form-control"
                        style={{ paddingLeft: '2.5rem' }}
                      />
                      <UploadCloud size={16} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: '#64748B' }} />
                    </div>
                    {isUploadingNurseAvatar && (
                      <div style={{ fontSize: '0.75rem', color: '#0284C7', marginTop: '0.25rem', fontWeight: 600 }}>
                        Uploading avatar...
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>NURSE FULL NAME *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. S. Anitha RN"
                    value={nurseForm.name}
                    onChange={(e) => setNurseForm({ ...nurseForm, name: e.target.value })}
                    className="form-control"
                  />
                </div>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>PHONE NUMBER *</label>
                  <input
                    type="tel"
                    required
                    placeholder="+91 98765 11111"
                    value={nurseForm.phone}
                    onChange={(e) => setNurseForm({ ...nurseForm, phone: e.target.value })}
                    className="form-control"
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>LOGIN EMAIL *</label>
                  <input
                    type="email"
                    name="admin_nurse_email"
                    autoComplete="off"
                    required
                    placeholder="nurse.name@xpressnurse.in"
                    value={nurseForm.email}
                    onChange={(e) => setNurseForm({ ...nurseForm, email: e.target.value })}
                    className="form-control"
                  />
                </div>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>4-DIGIT LOGIN PIN *</label>
                  <input
                    type="text"
                    maxLength={4}
                    required
                    placeholder="e.g. 1234"
                    value={nurseForm.pin}
                    onChange={(e) => setNurseForm({ ...nurseForm, pin: e.target.value.replace(/\D/g, '') })}
                    className="form-control"
                    style={{ fontFamily: 'monospace', fontWeight: 800, letterSpacing: '0.1em' }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1.2fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>WHERE CURRENTLY WORKING *</label>
                  <input
                    type="text"
                    required
                    placeholder="Enter Hospital / Clinic / Organization name"
                    value={nurseForm.currentlyWorkingAt}
                    onChange={(e) => setNurseForm({ ...nurseForm, currentlyWorkingAt: e.target.value })}
                    className="form-control"
                  />
                </div>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>QUALIFICATION</label>
                  <input
                    type="text"
                    placeholder="B.Sc Nursing (Registered RN)"
                    value={nurseForm.qualification}
                    onChange={(e) => setNurseForm({ ...nurseForm, qualification: e.target.value })}
                    className="form-control"
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>EXP. (YEARS)</label>
                  <input
                    type="number"
                    min={0}
                    max={40}
                    value={nurseForm.experienceYears}
                    onChange={(e) => setNurseForm({ ...nurseForm, experienceYears: Number(e.target.value) })}
                    className="form-control"
                  />
                </div>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>RATING</label>
                  <input
                    type="number"
                    step={0.1}
                    min={3.0}
                    max={5.0}
                    value={nurseForm.rating}
                    onChange={(e) => setNurseForm({ ...nurseForm, rating: Number(e.target.value) })}
                    className="form-control"
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>SERVICE ZONE / LOCALITY</label>
                  <input
                    type="text"
                    list="nurse-modal-areas-list"
                    className="form-control"
                    placeholder="e.g. Gachibowli, Kondapur, LB Nagar..."
                    value={nurseForm.serviceArea}
                    onChange={(e) => setNurseForm({ ...nurseForm, serviceArea: e.target.value })}
                  />
                  <datalist id="nurse-modal-areas-list">
                    <option value="Gachibowli" />
                    <option value="LB Nagar" />
                    <option value="Madhapur" />
                    <option value="Banjara Hills" />
                    <option value="Kukatpally" />
                    <option value="Kondapur" />
                    <option value="Jubilee Hills" />
                    <option value="Secunderabad" />
                  </datalist>
                </div>
                <div>
                  <label className="form-label" htmlFor="nurse-approval-status" style={{ fontSize: '0.78rem', fontWeight: 700 }}>NURSE STATUS</label>
                  <select
                    id="nurse-approval-status"
                    className="form-control"
                    value={nurseForm.status}
                    onChange={(e) => {
                      const status = e.target.value;
                      setNurseForm({ ...nurseForm, status, certificateVerified: isNurseApprovedStatus(status, nurseForm.certificateVerified) });
                    }}
                  >
                    <option value="Active">Approved</option>
                    <option value="Pending Verification">Pending</option>
                    <option value="Rejected">Rejected</option>
                    <option value="On-Duty">On-Duty (Currently on visit)</option>
                    <option value="Off-Duty">Off-Duty (Unavailable)</option>
                    <option value="On Leave">On Leave</option>
                    {!['Active', 'Pending Verification', 'Rejected', 'On-Duty', 'Off-Duty', 'On Leave'].includes(nurseForm.status) && (
                      <option value={nurseForm.status}>{nurseForm.status}</option>
                    )}
                  </select>
                </div>
              </div>

              {/* Marital Status, City, District, Mandal & Village */}
              <div style={{ display: 'grid', gridTemplateColumns: nurseForm.city === 'Hyderabad' ? '1fr 1fr' : 'repeat(auto-fit, minmax(130px, 1fr))', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>MARITAL STATUS</label>
                  <select
                    className="form-control"
                    value={nurseForm.maritalStatus}
                    onChange={(e) => setNurseForm({ ...nurseForm, maritalStatus: e.target.value })}
                  >
                    <option value="Single">Single</option>
                    <option value="Married">Married</option>
                  </select>
                </div>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>CITY</label>
                  <select
                    className="form-control"
                    value={nurseForm.city}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNurseForm({
                        ...nurseForm,
                        city: val,
                        ...(val === 'Hyderabad' ? { district: 'Hyderabad', mandal: '', village: '' } : { district: '' })
                      });
                    }}
                  >
                    <option value="Hyderabad">Hyderabad</option>
                    <option value="Non-Hyderabad">Non-Hyderabad</option>
                  </select>
                </div>
                {nurseForm.city !== 'Hyderabad' && (
                  <>
                    <div>
                      <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>DISTRICT</label>
                      <input
                        type="text"
                        placeholder="e.g. Medchal-Malkajgiri"
                        value={nurseForm.district === 'Hyderabad' ? '' : nurseForm.district}
                        onChange={(e) => setNurseForm({ ...nurseForm, district: e.target.value })}
                        className="form-control"
                      />
                    </div>
                    <div>
                      <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>MANDAL / TEHSIL</label>
                      <input
                        type="text"
                        placeholder="e.g. Shamirpet"
                        value={nurseForm.mandal}
                        onChange={(e) => setNurseForm({ ...nurseForm, mandal: e.target.value })}
                        className="form-control"
                      />
                    </div>
                    <div>
                      <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>VILLAGE</label>
                      <input
                        type="text"
                        placeholder="e.g. Aliabad"
                        value={nurseForm.village}
                        onChange={(e) => setNurseForm({ ...nurseForm, village: e.target.value })}
                        className="form-control"
                      />
                    </div>
                  </>
                )}
              </div>

              {/* Clinical Procedures / Services Known Multi-Select */}
              <div style={{ marginBottom: '1rem', background: '#F8FAFC', padding: '0.85rem', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <label className="form-label" style={{ fontSize: '0.8rem', fontWeight: 800, color: '#0F766E', margin: 0 }}>
                    CLINICAL SERVICES / PROCEDURES KNOWN
                  </label>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button
                      type="button"
                      onClick={() => setNurseForm({ ...nurseForm, skills: ['IV Cannulation', 'Injections', 'Foley Replacement', 'Ryles Tube Replacement', 'Suture Removal', 'Enema', 'Dressings', 'Technician'] })}
                      style={{ fontSize: '0.7rem', color: '#0D9488', background: 'transparent', border: 'none', cursor: 'pointer', fontWeight: 700 }}
                    >
                      Select All
                    </button>
                    <span style={{ color: '#CBD5E1' }}>|</span>
                    <button
                      type="button"
                      onClick={() => setNurseForm({ ...nurseForm, skills: [] })}
                      style={{ fontSize: '0.7rem', color: '#EF4444', background: 'transparent', border: 'none', cursor: 'pointer', fontWeight: 700 }}
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.45rem' }}>
                  {[
                    { id: 'IV Cannulation', label: 'IV Cannulation' },
                    { id: 'Injections', label: 'Injections (IM/IV/SC)' },
                    { id: 'Foley Replacement', label: 'Foley Replacement' },
                    { id: 'Ryles Tube Replacement', label: 'Ryles Tube Replacement' },
                    { id: 'Suture Removal', label: 'Suture Removal' },
                    { id: 'Enema', label: 'Enema' },
                    { id: 'Dressings', label: 'Dressings (Wound Care)' },
                    { id: 'Technician', label: 'Technician (Clinical / Lab / Dialysis)' }
                  ].map((service) => {
                    const isChecked = Array.isArray(nurseForm.skills) && nurseForm.skills.includes(service.id);
                    return (
                      <label
                        key={service.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.45rem',
                          padding: '0.35rem 0.6rem',
                          borderRadius: 6,
                          background: isChecked ? '#F0FDF4' : '#FFFFFF',
                          border: `1px solid ${isChecked ? '#86EFAC' : '#E2E8F0'}`,
                          cursor: 'pointer',
                          fontSize: '0.78rem',
                          fontWeight: isChecked ? 700 : 500,
                          color: isChecked ? '#15803D' : '#334155'
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            const cur = Array.isArray(nurseForm.skills) ? [...nurseForm.skills] : [];
                            if (e.target.checked) {
                              if (!cur.includes(service.id)) cur.push(service.id);
                            } else {
                              const idx = cur.indexOf(service.id);
                              if (idx > -1) cur.splice(idx, 1);
                            }
                            setNurseForm({ ...nurseForm, skills: cur });
                          }}
                          style={{ accentColor: '#10B981', cursor: 'pointer' }}
                        />
                        <span>{service.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Granular Referral Breakdown: Patient Ref & Patient Conv */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <div style={{ background: '#F0F9FF', padding: '0.65rem 0.75rem', borderRadius: 8, border: '1px solid #BAE6FD' }}>
                  <label className="form-label" style={{ fontSize: '0.76rem', fontWeight: 800, color: '#0369A1' }}>
                    PATIENT REF (SUBMITTED)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="e.g. 2"
                    value={nurseForm.patientLeads ?? 0}
                    onChange={(e) => {
                      const pL = Number(e.target.value);
                      const nL = Number(nurseForm.nurseLeads ?? 0);
                      setNurseForm({ ...nurseForm, patientLeads: pL, totalLeads: pL + nL, totalReferrals: pL + nL });
                    }}
                    className="form-control"
                    style={{ fontWeight: 800, color: '#0369A1', background: '#FFFFFF', borderColor: '#BAE6FD' }}
                  />
                  <div style={{ fontSize: '0.71rem', color: '#0284C7', marginTop: '3px', fontWeight: 600 }}>
                    Patient referrals submitted
                  </div>
                </div>
                <div style={{ background: '#ECFDF5', padding: '0.65rem 0.75rem', borderRadius: 8, border: '1px solid #A7F3D0' }}>
                  <label className="form-label" style={{ fontSize: '0.76rem', fontWeight: 800, color: '#047857' }}>
                    PATIENT CONV (DONE)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="e.g. 1"
                    value={nurseForm.patientConverted ?? 0}
                    onChange={(e) => {
                      const pC = Number(e.target.value);
                      const nC = Number(nurseForm.nurseConverted ?? 0);
                      setNurseForm({ ...nurseForm, patientConverted: pC, convertedLeads: pC + nC });
                    }}
                    className="form-control"
                    style={{ fontWeight: 800, color: '#047857', background: '#FFFFFF', borderColor: '#A7F3D0' }}
                  />
                  <div style={{ fontSize: '0.71rem', color: '#059669', marginTop: '3px', fontWeight: 600 }}>
                    Completed patient visits (10% paid)
                  </div>
                </div>
              </div>

              {/* Granular Referral Breakdown: Nurse Lead & Nurse Conv */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <div style={{ background: '#FAF5FF', padding: '0.65rem 0.75rem', borderRadius: 8, border: '1px solid #E9D5FF' }}>
                  <label className="form-label" style={{ fontSize: '0.76rem', fontWeight: 800, color: '#6B21A8' }}>
                    NURSE LEAD (COLLEAGUES)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="e.g. 1"
                    value={nurseForm.nurseLeads ?? 0}
                    onChange={(e) => {
                      const nL = Number(e.target.value);
                      const pL = Number(nurseForm.patientLeads ?? 0);
                      setNurseForm({ ...nurseForm, nurseLeads: nL, totalLeads: pL + nL, totalReferrals: pL + nL });
                    }}
                    className="form-control"
                    style={{ fontWeight: 800, color: '#6B21A8', background: '#FFFFFF', borderColor: '#E9D5FF' }}
                  />
                  <div style={{ fontSize: '0.71rem', color: '#7E22CE', marginTop: '3px', fontWeight: 600 }}>
                    Colleague nurse referrals submitted
                  </div>
                </div>
                <div style={{ background: '#FDF4FF', padding: '0.65rem 0.75rem', borderRadius: 8, border: '1px solid #F0ABFC' }}>
                  <label className="form-label" style={{ fontSize: '0.76rem', fontWeight: 800, color: '#86198F' }}>
                    NURSE CONV (APPROVED)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="e.g. 1"
                    value={nurseForm.nurseConverted ?? 0}
                    onChange={(e) => {
                      const nC = Number(e.target.value);
                      const pC = Number(nurseForm.patientConverted ?? 0);
                      setNurseForm({ ...nurseForm, nurseConverted: nC, convertedLeads: pC + nC });
                    }}
                    className="form-control"
                    style={{ fontWeight: 800, color: '#86198F', background: '#FFFFFF', borderColor: '#F0ABFC' }}
                  />
                  <div style={{ fontSize: '0.71rem', color: '#A21CAF', marginTop: '3px', fontWeight: 600 }}>
                    Approved & active colleague nurses (+50 pts)
                  </div>
                </div>
              </div>

              {/* Total Leads & Total Ref Done Summary */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700, color: '#334155' }}>
                    TOTAL LEADS SUBMITTED
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="e.g. 3"
                    value={nurseForm.totalLeads}
                    onChange={(e) => setNurseForm({ ...nurseForm, totalLeads: Number(e.target.value), totalReferrals: Number(e.target.value) })}
                    className="form-control"
                    style={{ fontWeight: 800, color: '#1E293B', background: '#F8FAFC', borderColor: '#CBD5E1' }}
                  />
                  <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: '3px', fontWeight: 600 }}>
                    Patient Ref + Nurse Lead
                  </div>
                </div>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700, color: '#047857' }}>
                    CONVERTED REFERRALS (REF DONE)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="e.g. 2"
                    value={nurseForm.convertedLeads}
                    onChange={(e) => setNurseForm({ ...nurseForm, convertedLeads: Number(e.target.value) })}
                    className="form-control"
                    style={{ fontWeight: 800, color: '#047857', background: '#ECFDF5', borderColor: '#A7F3D0' }}
                  />
                  <div style={{ fontSize: '0.72rem', color: '#059669', marginTop: '3px', fontWeight: 600 }}>
                    Patient Conv + Nurse Conv
                  </div>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700, color: '#B45309' }}>
                    REWARD POINTS BALANCE (⭐ PTS)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="e.g. 500"
                    value={nurseForm.pointsEarned}
                    onChange={(e) => setNurseForm({ ...nurseForm, pointsEarned: Number(e.target.value) })}
                    className="form-control"
                    style={{ fontWeight: 800, color: '#B45309', background: '#FEF3C7', borderColor: '#FDE68A' }}
                  />
                </div>
              </div>

              {editingNurse && onSaveNurseEarnings && (
                <button type="button" className="btn btn-outline" disabled={isSavingNurse}
                  style={{ marginBottom: '0.85rem' }} onClick={() => setEarningsNurse(nurses.find((nurse) => nurse.id === editingNurse.id) ?? editingNurse)}>
                  Manage Earnings
                </button>
              )}

              {/* Ready to do Home Visits */}
              <div style={{ marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.65rem', background: '#F8FAFC', padding: '0.65rem 0.85rem', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                <input
                  type="checkbox"
                  id="nReadyHomeVisit"
                  checked={nurseForm.readyForHomeVisit !== false}
                  onChange={(e) => setNurseForm({ ...nurseForm, readyForHomeVisit: e.target.checked })}
                  style={{ width: 17, height: 17, cursor: 'pointer', accentColor: '#059669' }}
                />
                <label htmlFor="nReadyHomeVisit" style={{ fontSize: '0.85rem', fontWeight: 700, cursor: 'pointer', margin: 0, color: nurseForm.readyForHomeVisit !== false ? '#065F46' : '#64748B' }}>
                  🏠 Ready to do Doorstep Home Visits (Assigned for Home Care Patients)
                </label>
              </div>

              {/* Certificate Document Edit / Upload */}
              <div style={{ marginBottom: '1.25rem', background: '#F0F9FF', padding: '0.85rem', borderRadius: 10, border: '1px solid #BAE6FD' }}>
                <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 800, color: '#0369A1', marginBottom: '0.4rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span>CLINICAL NURSING CERTIFICATE (URL OR UPLOAD)</span>
                  {nurseForm.certificateUrl && (
                    <a href={getSafeBlobUrl(nurseForm.certificateUrl)} target="_blank" rel="noreferrer" style={{ fontSize: '0.72rem', color: '#0284C7', textDecoration: 'underline', fontWeight: 700 }}>
                      View Current Doc ↗
                    </a>
                  )}
                </label>
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  <input
                    type="text"
                    placeholder="Document URL (https://... or data:...)"
                    value={nurseForm.certificateUrl || ''}
                    onChange={(e) => {
                      setNurseForm({ ...nurseForm, certificateUrl: e.target.value });
                    }}
                    className="form-control"
                    style={{ fontSize: '0.82rem' }}
                  />
                  <label style={{ cursor: 'pointer', margin: 0, flexShrink: 0 }}>
                    <input
                      type="file"
                      accept="image/*,.pdf"
                      style={{ display: 'none' }}
                      onChange={async (e) => {
                        if (e.target.files && e.target.files[0]) {
                          const file = e.target.files[0];
                          try {
                            const dataUrl = await new Promise<string>((res) => {
                              const reader = new FileReader();
                              reader.onload = () => res(reader.result as string);
                              reader.onerror = () => res('');
                              reader.readAsDataURL(file);
                            });
                            if (dataUrl) {
                              const upRes = await uploadToCloudflareStorage({
                                fileName: file.name,
                                category: 'certificates',
                                contentType: file.type,
                                sizeBytes: file.size,
                                dataUrl
                              });
                              setNurseForm((prev) => ({
                                ...prev,
                                certificateUrl: upRes.publicUrl
                              }));
                              showToast('Certificate uploaded. Save the nurse record to attach it.');
                            }
                          } catch {
                            showToast('Upload error', 'error');
                          }
                        }
                      }}
                    />
                    <span className="btn btn-sm btn-outline" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem', padding: '0.45rem 0.75rem', fontWeight: 750 }}>
                      <UploadCloud size={14} /> Upload New
                    </span>
                  </label>
                </div>
              </div>

              {/* Referral & Origin Tracking */}
              <div style={{ marginBottom: '1.25rem', background: '#EFF6FF', padding: '0.85rem', borderRadius: 10, border: '1px solid #BFDBFE' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#1D4ED8', marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Sparkles size={14} style={{ color: '#2563EB' }} />
                  <span>REFERRAL &amp; ORIGIN TRACKING</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                  <div>
                    <label className="form-label" style={{ fontSize: '0.74rem', fontWeight: 700, color: '#1E40AF' }}>
                      REFERRED BY (CODE / ID)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. XN-PRIYA101 or nurse-3"
                      value={nurseForm.referredByNurseId || ''}
                      onChange={(e) => setNurseForm({ ...nurseForm, referredByNurseId: e.target.value.toUpperCase() })}
                      className="form-control"
                      style={{ fontSize: '0.8rem', fontWeight: 700, background: '#FFFFFF', borderColor: '#BFDBFE' }}
                    />
                    <div style={{ fontSize: '0.7rem', color: '#3B82F6', marginTop: '2px' }}>
                      Referral code or nurse ID
                    </div>
                  </div>
                  <div>
                    <label className="form-label" style={{ fontSize: '0.74rem', fontWeight: 700, color: '#1E40AF' }}>
                      REFERRING NURSE NAME
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Priya Sharma"
                      value={nurseForm.referredByNurseName || ''}
                      onChange={(e) => setNurseForm({ ...nurseForm, referredByNurseName: e.target.value })}
                      className="form-control"
                      style={{ fontSize: '0.8rem', fontWeight: 700, background: '#FFFFFF', borderColor: '#BFDBFE' }}
                    />
                    <div style={{ fontSize: '0.7rem', color: '#3B82F6', marginTop: '2px' }}>
                      Display name of referring colleague
                    </div>
                  </div>
                </div>
              </div>

              <div style={{ marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <input
                  type="checkbox"
                  id="nCertVer"
                  checked={nurseForm.certificateVerified}
                  disabled={['Active', 'Pending Verification', 'Rejected'].includes(nurseForm.status)}
                  onChange={(e) => setNurseForm({ ...nurseForm, certificateVerified: e.target.checked })}
                  style={{ width: 16, height: 16, cursor: 'pointer' }}
                />
                <label htmlFor="nCertVer" style={{ fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer', margin: 0 }}>
                  Nursing Council Certificate & KYC Background Verified
                </label>
              </div>

              <div style={{ display: 'flex', gap: '0.65rem', justifyContent: 'flex-end', alignItems: 'center' }}>
                {editingNurse && (
                  <button
                    type="button"
                    disabled={isSavingNurse}
                    onClick={() => {
                      setIsNurseModalOpen(false);
                      handleDeleteNurseClick(editingNurse);
                    }}
                    className="btn btn-outline"
                    style={{
                      borderColor: '#FECDD3',
                      color: '#E11D48',
                      background: '#FFF1F2',
                      marginRight: 'auto',
                      borderRadius: 9999,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      fontWeight: 700
                    }}
                  >
                    <Trash2 size={15} />
                    <span>Delete Nurse</span>
                  </button>
                )}
                <button type="button" disabled={isSavingNurse} onClick={() => setIsNurseModalOpen(false)} className="btn btn-outline" style={{ borderRadius: 9999 }}>
                  Cancel
                </button>
                <button type="submit" disabled={isSavingNurse} className="btn btn-danger" style={{ borderRadius: 9999, fontWeight: 700, minWidth: 140, justifyContent: 'center' }}>
                  {isSavingNurse ? 'Saving…' : editingNurse ? 'Update Nurse' : 'Register Nurse'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {earningsNurse && earningsMetrics && onSaveNurseEarnings && (
        <NurseEarningsModal
          key={earningsNurse.id}
          nurse={earningsNurse}
          automaticReceived={Math.max(0, Number(earningsNurse.earningsPaid) || 0)}
          automaticPending={Math.max(0, earningsMetrics.totalMoney - Math.max(0, Number(earningsNurse.earningsPaid) || 0))}
          onSave={async (id, change) => {
            await onSaveNurseEarnings(id, change);
            if (editingNurse?.id === id) {
              setEditingNurse({ ...editingNurse, receivedEarningsOverride: change.received, pendingEarningsOverride: change.pending });
            }
            showToast('Earnings saved to the nurse ledger.');
          }}
          onClose={() => setEarningsNurse(null)}
        />
      )}

      {/* 3. CREATE / EDIT SERVICE MODAL */}
      {/* ========================================================================= */}
      {isServiceModalOpen && (
        <div
          className="modal-overlay"
          data-lenis-prevent="true"
          onClick={() => setIsServiceModalOpen(false)}
          style={{ zIndex: 99999, pointerEvents: 'auto' }}
        >
          <div
            className="modal-box"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 580, borderRadius: 20, pointerEvents: 'auto', maxHeight: '90vh', overflowY: 'auto' }}
          >
            <div className="modal-header" style={{ padding: '1.25rem 1.5rem', background: '#FAFAFA', borderBottom: '1px solid var(--neutral-200)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                <div style={{ width: 36, height: 36, borderRadius: 10, background: 'var(--primary-navy-950)', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Layers size={18} />
                </div>
                <div>
                  <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--primary-navy-950)', margin: 0 }}>
                    {editingService ? `Edit Procedure: ${editingService.title}` : 'Add New Clinical Procedure'}
                  </h3>
                  <div style={{ fontSize: '0.76rem', color: 'var(--neutral-500)', fontWeight: 500 }}>
                    Updates public catalog tariffs in Supabase <code>services</code> table
                  </div>
                </div>
              </div>
              <button
                onClick={() => setIsServiceModalOpen(false)}
                style={{ background: '#F1F5F9', border: 'none', borderRadius: '50%', width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <X size={17} />
              </button>
            </div>

            <form onSubmit={handleSaveServiceSubmit} className="modal-body" style={{ padding: '1.25rem 1.5rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>PROCEDURE TITLE *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. IV Saline & Antibiotic Infusion"
                    value={serviceForm.title}
                    onChange={(e) => setServiceForm({ ...serviceForm, title: e.target.value })}
                    className="form-control"
                  />
                </div>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
                    <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700, margin: 0 }}>SLUG / CODE ID *</label>
                    <span style={{ fontSize: '0.68rem', color: '#059669', fontWeight: 700 }}>
                      Editable
                    </span>
                  </div>
                  <input
                    type="text"
                    required
                    placeholder="saline-infusion"
                    value={serviceForm.id}
                    onChange={(e) => setServiceForm({ ...serviceForm, id: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })}
                    className="form-control"
                    style={{ fontFamily: 'monospace', fontWeight: 600, color: '#0F172A', background: '#FFFFFF' }}
                  />
                  <div style={{ fontSize: '0.68rem', color: '#64748B', marginTop: '2px' }}>
                    System slug identifier (e.g. <code>wound-dressing</code>, <code>saline-infusion</code>)
                  </div>
                </div>
              </div>

              <div style={{ marginBottom: '0.85rem' }}>
                <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>SUBTITLE / SHORT SPEC</label>
                <input
                  type="text"
                  placeholder="Doctor-prescribed medication, electrolyte replenishment"
                  value={serviceForm.subtitle}
                  onChange={(e) => setServiceForm({ ...serviceForm, subtitle: e.target.value })}
                  className="form-control"
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                    <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700, margin: 0 }}>PROCEDURE PRICE (₹) *</label>
                    <div style={{ display: 'flex', gap: '4px' }}>
                      <button
                        type="button"
                        onClick={() => setServiceForm({ ...serviceForm, priceNumber: 0, multiVisitPrice: 0, zeroPriceMode: 'free' })}
                        style={{
                          fontSize: '0.68rem',
                          padding: '2px 7px',
                          borderRadius: 6,
                          border: serviceForm.priceNumber === 0 && serviceForm.zeroPriceMode === 'free' ? '1px solid #059669' : '1px solid #CBD5E1',
                          background: serviceForm.priceNumber === 0 && serviceForm.zeroPriceMode === 'free' ? '#ECFDF5' : '#F8FAFC',
                          color: serviceForm.priceNumber === 0 && serviceForm.zeroPriceMode === 'free' ? '#047857' : '#64748B',
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                        title="Set as 100% Free"
                      >
                        ₹0 Free
                      </button>
                      <button
                        type="button"
                        onClick={() => setServiceForm({ ...serviceForm, priceNumber: 0, multiVisitPrice: 0, zeroPriceMode: 'decided' })}
                        style={{
                          fontSize: '0.68rem',
                          padding: '2px 7px',
                          borderRadius: 6,
                          border: serviceForm.priceNumber === 0 && serviceForm.zeroPriceMode === 'decided' ? '1px solid #0284C7' : '1px solid #CBD5E1',
                          background: serviceForm.priceNumber === 0 && serviceForm.zeroPriceMode === 'decided' ? '#EFF6FF' : '#F8FAFC',
                          color: serviceForm.priceNumber === 0 && serviceForm.zeroPriceMode === 'decided' ? '#0369A1' : '#64748B',
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                        title="Set as To Be Decided At Service"
                      >
                        ₹0 Decided at visit
                      </button>
                    </div>
                  </div>
                  <input
                    type="number"
                    min={0}
                    required
                    value={serviceForm.priceNumber}
                    onChange={(e) => setServiceForm({ ...serviceForm, priceNumber: Number(e.target.value), multiVisitPrice: Number(e.target.value) })}
                    className="form-control"
                  />
                  <span style={{ fontSize: '0.7rem', color: '#059669', fontWeight: 600 }}>Set ₹0 for Free, Decided at Service, or Custom Policy</span>
                </div>
                <div>
                  <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>NIGHT SURCHARGE (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={serviceForm.nightSurcharge}
                    onChange={(e) => setServiceForm({ ...serviceForm, nightSurcharge: Number(e.target.value) })}
                    className="form-control"
                  />
                </div>
              </div>

              {/* Zero-Price Customizer Policy Box */}
              {serviceForm.priceNumber === 0 && (
                <div style={{
                  background: 'linear-gradient(135deg, #F0FDF4 0%, #ECFDF5 100%)',
                  border: '1.5px solid #A7F3D0',
                  borderRadius: 12,
                  padding: '0.85rem',
                  marginBottom: '0.85rem',
                  animation: 'fadeIn 0.2s ease-in-out'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem', flexWrap: 'wrap', gap: '0.4rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontSize: '0.95rem' }}>✨</span>
                      <strong style={{ fontSize: '0.82rem', color: '#065F46' }}>Choose Zero-Price Display Policy:</strong>
                    </div>
                    <span style={{ fontSize: '0.72rem', background: '#D1FAE5', color: '#047857', padding: '3px 8px', borderRadius: 9999, fontWeight: 700, border: '1px solid #A7F3D0' }}>
                      Live: {serviceForm.zeroPriceMode === 'free' ? 'Free • ₹0' : serviceForm.zeroPriceMode === 'decided' ? 'To Be Decided at Service • ₹0' : serviceForm.zeroPriceMode === 'both' ? 'Free / Decided at service • ₹0' : `${serviceForm.customZeroPriceLabel || 'Custom'} • ₹0`}
                    </span>
                  </div>

                  {/* Radio Cards */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '0.5rem' }}>
                    <label style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '7px 10px',
                      borderRadius: 8,
                      background: serviceForm.zeroPriceMode === 'free' ? '#059669' : '#FFFFFF',
                      color: serviceForm.zeroPriceMode === 'free' ? '#FFFFFF' : '#334155',
                      border: '1.5px solid',
                      borderColor: serviceForm.zeroPriceMode === 'free' ? '#047857' : '#CBD5E1',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      boxShadow: serviceForm.zeroPriceMode === 'free' ? '0 2px 6px rgba(5, 150, 105, 0.25)' : 'none',
                      transition: 'all 0.15s ease'
                    }}>
                      <input
                        type="radio"
                        name="zeroPriceOption"
                        checked={serviceForm.zeroPriceMode === 'free'}
                        onChange={() => setServiceForm({ ...serviceForm, zeroPriceMode: 'free' })}
                        style={{ accentColor: '#059669' }}
                      />
                      <span>🟢 Free Only</span>
                    </label>

                    <label style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '7px 10px',
                      borderRadius: 8,
                      background: serviceForm.zeroPriceMode === 'decided' ? '#0284C7' : '#FFFFFF',
                      color: serviceForm.zeroPriceMode === 'decided' ? '#FFFFFF' : '#334155',
                      border: '1.5px solid',
                      borderColor: serviceForm.zeroPriceMode === 'decided' ? '#0369A1' : '#CBD5E1',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      boxShadow: serviceForm.zeroPriceMode === 'decided' ? '0 2px 6px rgba(2, 132, 199, 0.25)' : 'none',
                      transition: 'all 0.15s ease'
                    }}>
                      <input
                        type="radio"
                        name="zeroPriceOption"
                        checked={serviceForm.zeroPriceMode === 'decided'}
                        onChange={() => setServiceForm({ ...serviceForm, zeroPriceMode: 'decided' })}
                        style={{ accentColor: '#0284C7' }}
                      />
                      <span>🔵 To Be Decided</span>
                    </label>

                    <label style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '7px 10px',
                      borderRadius: 8,
                      background: serviceForm.zeroPriceMode === 'both' ? '#4F46E5' : '#FFFFFF',
                      color: serviceForm.zeroPriceMode === 'both' ? '#FFFFFF' : '#334155',
                      border: '1.5px solid',
                      borderColor: serviceForm.zeroPriceMode === 'both' ? '#4338CA' : '#CBD5E1',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      boxShadow: serviceForm.zeroPriceMode === 'both' ? '0 2px 6px rgba(79, 70, 229, 0.25)' : 'none',
                      transition: 'all 0.15s ease'
                    }}>
                      <input
                        type="radio"
                        name="zeroPriceOption"
                        checked={serviceForm.zeroPriceMode === 'both'}
                        onChange={() => setServiceForm({ ...serviceForm, zeroPriceMode: 'both' })}
                        style={{ accentColor: '#4F46E5' }}
                      />
                      <span>🟣 Free / Decided</span>
                    </label>

                    <label style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '7px 10px',
                      borderRadius: 8,
                      background: serviceForm.zeroPriceMode === 'custom' ? '#D97706' : '#FFFFFF',
                      color: serviceForm.zeroPriceMode === 'custom' ? '#FFFFFF' : '#334155',
                      border: '1.5px solid',
                      borderColor: serviceForm.zeroPriceMode === 'custom' ? '#B45309' : '#CBD5E1',
                      fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: serviceForm.zeroPriceMode === 'custom' ? '0 2px 6px rgba(217, 119, 6, 0.25)' : 'none',
                    transition: 'all 0.15s ease'
                    }}>
                    <input
                      type="radio"
                      name="zeroPriceOption"
                      checked={serviceForm.zeroPriceMode === 'custom'}
                      onChange={() => setServiceForm({ ...serviceForm, zeroPriceMode: 'custom' })}
                      style={{ accentColor: '#D97706' }}
                    />
                    <span>✏️ Customize...</span>
                  </label>
                </div>

                  {serviceForm.zeroPriceMode === 'custom' && (
                <div style={{ marginTop: '0.65rem', animation: 'fadeIn 0.2s ease-in-out' }}>
                  <label style={{ fontSize: '0.74rem', fontWeight: 750, color: '#92400E', display: 'block', marginBottom: '4px' }}>
                    CUSTOM PRICING TEXT DISPLAYED TO PATIENTS:
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Free Consultation, Included in Package, Decided after assessment..."
                    value={serviceForm.customZeroPriceLabel}
                    onChange={(e) => setServiceForm({ ...serviceForm, customZeroPriceLabel: e.target.value })}
                    className="form-control"
                    style={{ background: '#FFFFFF', borderColor: '#F59E0B', fontSize: '0.84rem', fontWeight: 600 }}
                  />
                </div>
              )}
          </div>
              )}

          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>TYPICAL DURATION</label>
              <input
                type="text"
                placeholder="45 - 60 mins"
                value={serviceForm.duration}
                onChange={(e) => setServiceForm({ ...serviceForm, duration: e.target.value })}
                className="form-control"
              />
            </div>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>FEATURED BADGE</label>
              <input
                type="text"
                placeholder="Popular / 24/7 Available"
                value={serviceForm.badge}
                onChange={(e) => setServiceForm({ ...serviceForm, badge: e.target.value })}
                className="form-control"
              />
            </div>
          </div>

          <div style={{ marginBottom: '0.85rem' }}>
            <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>CLINICAL DESCRIPTION</label>
            <textarea
              rows={2}
              value={serviceForm.description}
              onChange={(e) => setServiceForm({ ...serviceForm, description: e.target.value })}
              className="form-control"
            />
          </div>

          <div style={{ marginBottom: '1.25rem' }}>
            <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700, display: 'block', marginBottom: '0.4rem' }}>
              SERVICE MAIN IMAGE (Photo)
            </label>
            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
              <input
                type="text"
                value={serviceForm.imageUrl}
                onChange={(e) => setServiceForm({ ...serviceForm, imageUrl: e.target.value })}
                className="form-control"
                style={{ fontSize: '0.85rem' }}
              />
              {serviceForm.imageUrl && (
                <button
                  type="button"
                  onClick={() => setServiceForm({ ...serviceForm, imageUrl: '' })}
                  className="btn btn-outline btn-sm"
                  style={{ color: '#EF4444', borderColor: '#FECDD3', padding: '0 0.75rem', fontWeight: 600 }}
                >
                  Clear
                </button>
              )}
            </div>

            {serviceForm.imageUrl && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.5rem' }}>
                <img
                  src={serviceForm.imageUrl}
                  alt="Main image preview"
                  style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8, border: '1px solid #CBD5E1' }}
                  onError={(e) => { (e.target as HTMLImageElement).src = '/images/doctor_xpressnurse.jpg'; }}
                />
                <span style={{ fontSize: '0.75rem', color: '#059669', fontWeight: 600 }}>✓ Image URL preview active</span>
              </div>
            )}

            <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
              <div style={{ flex: 1 }}>
                <input
                  type="file"
                  accept="image/jpeg, image/png, image/webp"
                  onChange={handleServiceImageUpload}
                  disabled={isUploadingServiceImage}
                  style={{
                    width: '100%',
                    padding: '0.45rem',
                    border: '1px dashed #CBD5E1',
                    borderRadius: 8,
                    fontSize: '0.85rem',
                    background: '#F8FAFC'
                  }}
                />
                <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: '0.2rem' }}>
                  Or upload photo file directly from your computer (auto-hosted to Cloudflare)
                </div>
                {isUploadingServiceImage && (
                  <div style={{ fontSize: '0.75rem', color: '#0284C7', marginTop: '0.25rem', fontWeight: 600 }}>
                    Uploading main image...
                  </div>
                )}
              </div>
            </div>
          </div>

          <div style={{ marginBottom: '1.25rem' }}>
            <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700, display: 'block', marginBottom: '0.4rem' }}>
              SERVICE THUMBNAIL IMAGE (Optional)
            </label>
            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
              <input
                type="text"
                placeholder="Enter thumbnail URL or upload below..."
                value={serviceForm.thumbnailUrl}
                onChange={(e) => setServiceForm({ ...serviceForm, thumbnailUrl: e.target.value })}
                className="form-control"
                style={{ fontSize: '0.85rem' }}
              />
              {serviceForm.thumbnailUrl && (
                <button
                  type="button"
                  onClick={() => setServiceForm({ ...serviceForm, thumbnailUrl: '' })}
                  className="btn btn-outline btn-sm"
                  style={{ color: '#EF4444', borderColor: '#FECDD3', padding: '0 0.75rem', fontWeight: 600 }}
                >
                  Clear
                </button>
              )}
            </div>

            {serviceForm.thumbnailUrl && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.5rem' }}>
                <img
                  src={serviceForm.thumbnailUrl}
                  alt="Thumbnail preview"
                  style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8, border: '1px solid #CBD5E1' }}
                  onError={(e) => { (e.target as HTMLImageElement).src = '/images/doctor_xpressnurse.jpg'; }}
                />
                <span style={{ fontSize: '0.75rem', color: '#059669', fontWeight: 600 }}>✓ Thumbnail preview active</span>
              </div>
            )}

            <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
              <div style={{ flex: 1 }}>
                <input
                  type="file"
                  accept="image/jpeg, image/png, image/webp"
                  onChange={handleServiceThumbnailUpload}
                  disabled={isUploadingServiceThumbnail}
                  style={{
                    width: '100%',
                    padding: '0.45rem',
                    border: '1px dashed #CBD5E1',
                    borderRadius: 8,
                    fontSize: '0.85rem',
                    background: '#F8FAFC'
                  }}
                />
                {isUploadingServiceThumbnail && (
                  <div style={{ fontSize: '0.75rem', color: '#0284C7', marginTop: '0.25rem', fontWeight: 600 }}>
                    Uploading thumbnail...
                  </div>
                )}
              </div>
            </div>
          </div>

          <div style={{ marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <input
              type="checkbox"
              id="sRxReq"
              checked={serviceForm.prescriptionRequired}
              onChange={(e) => setServiceForm({ ...serviceForm, prescriptionRequired: e.target.checked })}
              style={{ width: 16, height: 16, cursor: 'pointer' }}
            />
            <label htmlFor="sRxReq" style={{ fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer', margin: 0 }}>
              Prescription Mandatory (Doctor tele-consult triage prompted if patient has none)
            </label>
          </div>

          <div style={{ display: 'flex', gap: '0.65rem', justifyContent: 'flex-end', alignItems: 'center' }}>
            {editingService && (
              <button
                type="button"
                onClick={() => {
                  setIsServiceModalOpen(false);
                  handleDeleteServiceClick(editingService);
                }}
                className="btn btn-outline"
                style={{
                  borderColor: '#FECDD3',
                  color: '#E11D48',
                  background: '#FFF1F2',
                  marginRight: 'auto',
                  borderRadius: 9999,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  fontWeight: 700
                }}
              >
                <Trash2 size={15} />
                <span>Delete Service</span>
              </button>
            )}
            <button type="button" onClick={() => setIsServiceModalOpen(false)} className="btn btn-outline" style={{ borderRadius: 9999 }}>
              Cancel
            </button>
            <button type="submit" className="btn btn-danger" style={{ borderRadius: 9999, fontWeight: 700, minWidth: 140, justifyContent: 'center' }}>
              {editingService ? 'Update Procedure' : 'Publish Procedure'}
            </button>
          </div>
        </form>
          </div>
        </div >
      )}

{/* ========================================================================= */ }
{/* 4. CREATE / EDIT LEAD MODAL */ }
{/* ========================================================================= */ }
{
  isLeadModalOpen && (
    <div
      className="modal-overlay"
      data-lenis-prevent="true"
      onClick={() => setIsLeadModalOpen(false)}
      style={{ zIndex: 99999, pointerEvents: 'auto' }}
    >
      <div
        className="modal-box"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 540, borderRadius: 20, pointerEvents: 'auto' }}
      >
        <div className="modal-header" style={{ padding: '1.25rem 1.5rem', background: '#FAFAFA', borderBottom: '1px solid var(--neutral-200)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: 'var(--primary-navy-950)', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Activity size={18} />
            </div>
            <div>
              <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--primary-navy-950)', margin: 0 }}>
                {editingLead ? `Edit Referral Lead: ${editingLead.id}` : 'Record Nurse Referral Lead'}
              </h3>
              <div style={{ fontSize: '0.76rem', color: 'var(--neutral-500)', fontWeight: 500 }}>
                Governed by Rule 1 (referrals stay with the nurse) in Supabase <code>leads</code> table
              </div>
            </div>
          </div>
          <button
            onClick={() => setIsLeadModalOpen(false)}
            style={{ background: '#F1F5F9', border: 'none', borderRadius: '50%', width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
          >
            <X size={17} />
          </button>
        </div>

        <form onSubmit={handleSaveLeadSubmit} className="modal-body" style={{ padding: '1.25rem 1.5rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>PATIENT FULL NAME *</label>
              <input
                type="text"
                required
                value={leadForm.patientName}
                onChange={(e) => setLeadForm({ ...leadForm, patientName: e.target.value })}
                className="form-control"
              />
            </div>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>CONTACT PHONE *</label>
              <input
                type="tel"
                required
                value={leadForm.patientPhone}
                onChange={(e) => setLeadForm({ ...leadForm, patientPhone: e.target.value })}
                className="form-control"
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>REFERRING NURSE / PARTNER</label>
              <select
                className="form-control"
                value={leadForm.nurseId}
                onChange={(e) => setLeadForm({ ...leadForm, nurseId: e.target.value })}
              >
                {nurses.map((n) => (
                  <option key={n.id} value={n.id}>{n.name} ({n.serviceArea})</option>
                ))}
                {appUsers.filter(u => u.role === 'doctor').map((u) => (
                  <option key={u.id} value={u.id}>{u.name} (Partner • {u.commissionPercent ?? 0}%)</option>
                ))}
              </select>
            </div>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>PATIENT AREA</label>
              <input list="hyderabad-areas"
                className="form-control"
                value={leadForm.area}
                onChange={(e) => setLeadForm({ ...leadForm, area: e.target.value as HyderabadArea })}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>PROCEDURE NEEDED</label>
              <select
                className="form-control"
                value={leadForm.serviceId}
                onChange={(e) => setLeadForm({ ...leadForm, serviceId: e.target.value as ServiceId })}
              >
                {services.filter(s => s.id !== 'other').map((s) => (
                  <option key={s.id} value={s.id}>{s.title}</option>
                ))}
                <option value="other">Other Nursing Service / Custom Care</option>
              </select>
            </div>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>LEAD STATUS</label>
              <select
                className="form-control"
                value={leadForm.status}
                onChange={(e) => setLeadForm({ ...leadForm, status: e.target.value as any })}
              >
                <option value="Approved">Approved / Accepted</option>
                <option value="Converted">Converted (Award Payout)</option>
                <option value="Pending Approval">Pending Approval / Review</option>
                <option value="Submitted">Submitted (Under Review)</option>
                <option value="Rejected">Rejected</option>
                <option value="Assigned">Assigned</option>
                <option value="Lost">Lost</option>
              </select>
            </div>
          </div>

          {(leadForm.serviceId as string) === 'other' && (
            <div style={{ marginBottom: '0.85rem', animation: 'fadeIn 0.2s ease-in-out' }}>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0369A1' }}>
                SPECIFY OTHER NURSING PROCEDURE *
              </label>
              <input
                type="text"
                required
                value={leadForm.customProcedure}
                onChange={(e) => setLeadForm({ ...leadForm, customProcedure: e.target.value })}
                className="form-control"
                style={{ borderColor: '#38BDF8', backgroundColor: '#F0F9FF' }}
              />
            </div>
          )}

          {/* Billed Amount & Commission */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>BILLED / CHARGED AMOUNT (₹)</label>
              <input
                type="number"
                min={0}
                value={leadForm.billedAmount}
                onChange={(e) => setLeadForm({ ...leadForm, billedAmount: Number(e.target.value) })}
                className="form-control"
                style={{ fontWeight: 750 }}
              />
              <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: '0.2rem' }}>
                Entered by Admin; partner commission calculates automatically from this.
              </div>
            </div>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>LEAD VALUE / REWARD (₹)</label>
              <input
                type="number"
                min={0}
                value={leadForm.leadValueRupees}
                onChange={(e) => setLeadForm({ ...leadForm, leadValueRupees: Number(e.target.value) })}
                className="form-control"
              />
            </div>
          </div>

          {/* Notes */}
          <div style={{ marginBottom: '0.85rem' }}>
            <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>NOTES</label>
            <textarea
              rows={2}
              value={leadForm.notes}
              onChange={(e) => setLeadForm({ ...leadForm, notes: e.target.value })}
              className="form-control"
            />
          </div>

          {/* Rejection Reason (shown if status is Rejected) */}
          {leadForm.status === 'Rejected' && (
            <div style={{ marginBottom: '1rem', background: '#FEF2F2', padding: '0.75rem', borderRadius: 8, border: '1px solid #FECACA' }}>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700, color: '#991B1B' }}>REJECTION REASON (VISIBLE TO PARTNER / NURSE) *</label>
              <input
                type="text"
                value={leadForm.rejectionReason}
                onChange={(e) => setLeadForm({ ...leadForm, rejectionReason: e.target.value })}
                className="form-control"
                style={{ borderColor: '#F87171' }}
              />
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '1.25rem' }}>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>LEAD VALUE (₹)</label>
              <input
                type="number"
                min={0}
                value={leadForm.leadValueRupees}
                onChange={(e) => setLeadForm({ ...leadForm, leadValueRupees: Number(e.target.value) })}
                className="form-control"
              />
            </div>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>POINTS AWARDED</label>
              <input
                type="number"
                min={0}
                value={leadForm.pointsAwarded}
                onChange={(e) => setLeadForm({ ...leadForm, pointsAwarded: Number(e.target.value) })}
                className="form-control"
              />
            </div>
          </div>

          <div style={{ display: 'flex', gap: '0.65rem', justifyContent: 'flex-end', alignItems: 'center' }}>
            {editingLead && (
              <button
                type="button"
                onClick={() => {
                  setIsLeadModalOpen(false);
                  handleDeleteLeadClick(editingLead);
                }}
                className="btn btn-outline"
                style={{
                  borderColor: '#FECDD3',
                  color: '#E11D48',
                  background: '#FFF1F2',
                  marginRight: 'auto',
                  borderRadius: 9999,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  fontWeight: 700
                }}
              >
                <Trash2 size={15} />
                <span>Delete Lead</span>
              </button>
            )}
            <button type="button" onClick={() => setIsLeadModalOpen(false)} className="btn btn-outline" style={{ borderRadius: 9999 }}>
              Cancel
            </button>
            <button type="submit" className="btn btn-danger" style={{ borderRadius: 9999, fontWeight: 700, minWidth: 140, justifyContent: 'center' }}>
              {editingLead ? 'Update Lead' : 'Submit Lead'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

{/* ========================================================================= */ }
{/* 4B. ADMIN LEAD REWARD & APPROVAL DECISION MODAL */ }
{/* ========================================================================= */ }
{
  approvalModalLead && (
    <div
      className="modal-overlay"
      data-lenis-prevent="true"
      onClick={() => setApprovalModalLead(null)}
      style={{ zIndex: 99999, pointerEvents: 'auto' }}
    >
      <div
        className="modal-box"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 580, borderRadius: 20, pointerEvents: 'auto', maxHeight: '90vh', overflowY: 'auto' }}
      >
        {/* Modal Header */}
        <div className="modal-header" style={{ padding: '1.25rem 1.5rem', background: '#FAFAFA', borderBottom: '1px solid var(--neutral-200)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <div style={{ width: 40, height: 40, borderRadius: 12, background: 'linear-gradient(135deg, #059669 0%, #047857 100%)', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Award size={22} />
            </div>
            <div>
              <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--primary-navy-950)', margin: 0 }}>
                {approvalModalLead.partnerId ? 'Approve Partner Referral' : 'Admin Decision: Points & Referral Earnings'}
              </h3>
              <div style={{ fontSize: '0.76rem', color: 'var(--neutral-500)', fontWeight: 500 }}>
                Decide rewards for Referral Lead <strong style={{ color: 'var(--primary-navy-900)' }}>{approvalModalLead.id}</strong>
              </div>
            </div>
          </div>
          <button
            onClick={() => setApprovalModalLead(null)}
            style={{ background: '#F1F5F9', border: 'none', borderRadius: '50%', width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
          >
            <X size={17} />
          </button>
        </div>

        <div className="modal-body" style={{ padding: '1.25rem 1.5rem' }}>
          {/* Lead & Nurse Summary Card */}
          {(() => {
            const partnerIdSet = new Set(doctorsList.map((d) => d.id));
            const partnerPhoneSet = new Set(doctorsList.map((d) => (d.phone || '').replace(/\D/g, '')).filter(Boolean));
            const isModalPartner = Boolean(
              approvalModalLead.partnerId ||
              (approvalModalLead.nurseId && partnerIdSet.has(approvalModalLead.nurseId)) ||
              (approvalModalLead.nursePhone && partnerPhoneSet.has(approvalModalLead.nursePhone.replace(/\D/g, ''))) ||
              (approvalModalLead.nurseName && (approvalModalLead.nurseName.toLowerCase().includes('partner') || approvalModalLead.nurseName.toLowerCase().includes('doctor')))
            );
            const modalPartnerUser = isModalPartner
              ? doctorsList.find(d => d.id === approvalModalLead.partnerId || (d.phone && approvalModalLead.nursePhone && d.phone.replace(/\D/g, '') === approvalModalLead.nursePhone.replace(/\D/g, '')))
              : null;
            const modalCommPct = isModalPartner
              ? ((modalPartnerUser && modalPartnerUser.commissionPercent !== undefined) ? Number(modalPartnerUser.commissionPercent) : 10)
              : 10;
            const referringNurse = nurses.find((n) => n.id === approvalModalLead.nurseId);
            const serviceObj = services.find((s) => s.id === approvalModalLead.serviceId);
            const procedureFee = Number(approvalModalLead.billedAmount) || approvalModalLead.leadValueRupees || serviceObj?.priceNumber || 0;

            const refCandidate = (approvalModalLead.referralType === 'nurse' || approvalModalLead.referredNursePhone)
              ? nurses.find((n) =>
                (approvalModalLead.referredNursePhone && n.phone && n.phone.replace(/\D/g, '') === approvalModalLead.referredNursePhone.replace(/\D/g, '')) ||
                (approvalModalLead.referredNurseName && n.name.toLowerCase() === approvalModalLead.referredNurseName.toLowerCase()) ||
                (approvalModalLead.patientName && n.name.toLowerCase() === approvalModalLead.patientName.toLowerCase())
              )
              : null;
            const modalArea = isModalPartner
              ? (approvalModalLead.area && approvalModalLead.area !== 'Gachibowli' && approvalModalLead.area !== 'Hyderabad Central' ? approvalModalLead.area : (modalPartnerUser?.serviceArea && modalPartnerUser.serviceArea !== 'Gachibowli' ? modalPartnerUser.serviceArea : (modalPartnerUser?.city || 'Hyderabad')))
              : ((refCandidate?.serviceArea && refCandidate.serviceArea !== 'Hyderabad Central')
                ? refCandidate.serviceArea
                : (approvalModalLead.area && approvalModalLead.area !== 'Hyderabad Central' && approvalModalLead.area !== 'Gachibowli' ? approvalModalLead.area : (refCandidate?.serviceArea || approvalModalLead.area || 'Hyderabad Central')));

            return (
              <>
                <div style={{
                  background: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  borderRadius: 12,
                  padding: '1rem',
                  marginBottom: '1.25rem'
                }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
                    <div>
                      <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', color: 'var(--neutral-500)', fontWeight: 700 }}>
                        Patient Information
                      </div>
                      <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--primary-navy-950)' }}>
                        {approvalModalLead.patientName}
                      </div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--neutral-600)' }}>
                        📞 {approvalModalLead.patientPhone}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--neutral-600)', display: 'flex', alignItems: 'center', gap: '0.25rem', marginTop: '0.2rem' }}>
                        <MapPin size={12} style={{ color: 'var(--neutral-400)' }} />
                        <span>{modalArea}, Hyderabad</span>
                      </div>
                    </div>

                    <div>
                      <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', color: 'var(--neutral-500)', fontWeight: 700 }}>
                        Procedure & Value
                      </div>
                      <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--primary-navy-900)' }}>
                        {serviceObj?.title || approvalModalLead.serviceId}
                      </div>
                      <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#059669', marginTop: '0.2rem' }}>
                        Fee: ₹{procedureFee}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--neutral-500)', marginTop: '0.15rem' }}>
                        Submitted: {formatDateDDMMYY(approvalModalLead.submittedAt, 'Recent')}
                      </div>
                    </div>
                  </div>

                  <div style={{
                    borderTop: '1px solid #E2E8F0',
                    paddingTop: '0.65rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '0.5rem'
                  }}>
                    <div>
                      <span style={{ fontSize: '0.75rem', color: 'var(--neutral-500)', fontWeight: 600 }}>
                        {isModalPartner ? 'Referring Partner: ' : 'Referring Nurse: '}
                      </span>
                      <strong style={{ fontSize: '0.85rem', color: 'var(--primary-navy-900)' }}>
                        {isModalPartner
                          ? `${modalPartnerUser?.name || approvalModalLead.nurseName || 'Partner'} (${modalCommPct}% Commission)`
                          : `${referringNurse?.name || approvalModalLead.nurseId} (${referringNurse?.serviceArea || 'Stationed'})`
                        }
                      </strong>
                    </div>
                    {!isModalPartner && referringNurse && (() => {
                      const refM = calculateNurseMetrics(referringNurse, bookings, leads, services);
                      return (
                        <div style={{ fontSize: '0.75rem', color: 'var(--neutral-600)' }}>
                          Current Balance: <strong style={{ color: '#059669' }}>⭐ {refM.totalPoints} pts</strong> | <strong style={{ color: '#059669' }}>₹{refM.totalMoney}</strong>
                        </div>
                      );
                    })()}
                  </div>
                </div>

                {/* Referral Reward: Plain & Clear */}
                <div style={{
                  background: 'linear-gradient(135deg, #ECFDF5 0%, #D1FAE5 100%)',
                  border: '1.5px solid #10B981',
                  borderRadius: 12,
                  padding: '1rem 1.25rem',
                  marginBottom: '1.25rem'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                    <div style={{
                      width: 40,
                      height: 40,
                      borderRadius: '50%',
                      background: '#059669',
                      color: '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0
                    }}>
                      <Award size={22} />
                    </div>
                    <div>
                      <div style={{ fontWeight: 800, color: '#065F46', fontSize: '1rem' }}>
                        {isModalPartner
                          ? `Partner Commission: ${modalCommPct}% (₹${approvalReferralRupees})`
                          : `Referral Reward: +50 Points ${approvalModalLead.referralType !== 'nurse' && !approvalModalLead.referredNursePhone ? `+ 10% Fee (₹${approvalReferralRupees})` : ''}`
                        }
                      </div>
                      <div style={{ fontSize: '0.82rem', color: '#047857', marginTop: '0.15rem' }}>
                        {isModalPartner
                          ? `Credited to partner (${modalPartnerUser?.name || 'Partner'}) upon visit completion.`
                          : (approvalModalLead.referralType !== 'nurse' && !approvalModalLead.referredNursePhone
                            ? `Credited to referring nurse (${referringNurse?.name || 'Nurse'}) after assigned nurse completes the doorstep visit.`
                            : `Credited directly to ${referringNurse?.name || 'Nurse'} upon certificate verification.`)
                        }
                      </div>
                    </div>
                  </div>
                </div>

                {/* Patient Referral Dispatch / Nurse Assignment Option */}
                {approvalModalLead.referralType !== 'nurse' && !approvalModalLead.referredNursePhone && (
                  <div style={{
                    marginBottom: '1.25rem',
                    background: '#F0F9FF',
                    border: '1.5px solid #0284C7',
                    borderRadius: 12,
                    padding: '0.9rem 1.1rem'
                  }}>
                    <label className="form-label" style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0369A1', display: 'flex', alignItems: 'center', gap: '0.35rem', marginBottom: '0.35rem' }}>
                      <Shuffle size={14} />
                      <span>🚗 Assign to Local Nurse Now (Optional)</span>
                    </label>
                    <select
                      value={approvalAssignNurseId}
                      onChange={(e) => setApprovalAssignNurseId(e.target.value)}
                      className="form-control"
                      style={{ fontSize: '0.85rem', fontWeight: 600, background: '#FFFFFF', borderColor: '#BAE6FD' }}
                    >
                      <option value="">Leave Unassigned (Queue directly in "🚗 Assign Nurses" tab)</option>
                      {nurses
                        .filter((n) => n.certificateVerified)
                        .sort((a, b) => (a.serviceArea === approvalModalLead.area ? -1 : 1))
                        .map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.name} — {n.serviceArea} {n.serviceArea === approvalModalLead.area ? '⭐ (Local Area Match)' : ''}
                          </option>
                        ))}
                    </select>
                    <p style={{ fontSize: '0.74rem', color: '#0369A1', margin: '0.35rem 0 0' }}>
                      {approvalAssignNurseId
                        ? `✓ Patient will be immediately assigned to ${nurses.find(n => n.id === approvalAssignNurseId)?.name}. Points (+50) will credit to referring nurse once visit is completed.`
                        : 'Order will queue in "🚗 Assign Nurses" tab and switch there immediately so you can dispatch.'}
                    </p>
                  </div>
                )}

                {/* Admin Input: Optional Note */}
                <div style={{ marginBottom: '1.25rem' }}>
                  <label className="form-label" style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--primary-navy-900)' }}>
                    Office Note (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Patient visit verified. 50 points added to nurse account."
                    value={approvalNotes}
                    onChange={(e) => setApprovalNotes(e.target.value)}
                    className="form-control"
                  />
                </div>

                {/* Reject Confirmation Drawer if toggled */}
                {isRejectConfirmOpen && (
                  <div style={{
                    background: '#FEF2F2',
                    border: '1px solid #FECACA',
                    borderRadius: 12,
                    padding: '0.85rem 1rem',
                    marginBottom: '1.25rem'
                  }}>
                    <div style={{ fontWeight: 800, color: '#991B1B', fontSize: '0.85rem', marginBottom: '0.4rem' }}>
                      Confirm Lead Rejection
                    </div>
                    <p style={{ fontSize: '0.78rem', color: '#B91C1C', margin: '0 0 0.5rem' }}>
                      This will mark the lead as Rejected with 0 points and 0 commission. The nurse will not receive any payout.
                    </p>
                    <input
                      type="text"
                      placeholder="Reason for rejection (e.g. Invalid patient contact, duplicate entry)"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      className="form-control"
                      style={{ marginBottom: '0.65rem' }}
                    />
                    <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        onClick={() => setIsRejectConfirmOpen(false)}
                        className="btn btn-outline btn-sm"
                        style={{ borderRadius: 6, fontSize: '0.78rem' }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleConfirmReject}
                        disabled={isProcessingApproval}
                        className="btn btn-danger btn-sm"
                        style={{ borderRadius: 6, fontWeight: 700, fontSize: '0.78rem' }}
                      >
                        {isProcessingApproval ? 'Rejecting...' : 'Confirm Reject'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Modal Action Buttons */}
                <div style={{ display: 'flex', gap: '0.65rem', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
                  <div>
                    {!isRejectConfirmOpen && (
                      <button
                        type="button"
                        onClick={() => setIsRejectConfirmOpen(true)}
                        className="btn btn-outline btn-sm"
                        style={{
                          color: '#DC2626',
                          borderColor: '#FECACA',
                          background: '#FFF5F5',
                          borderRadius: 9999,
                          fontWeight: 700,
                          fontSize: '0.78rem'
                        }}
                      >
                        Reject Lead
                      </button>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: '0.65rem' }}>
                    <button
                      type="button"
                      onClick={() => setApprovalModalLead(null)}
                      className="btn btn-outline"
                      style={{ borderRadius: 9999 }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmApproval}
                      disabled={isProcessingApproval}
                      className="btn btn-sm"
                      style={{
                        background: 'linear-gradient(135deg, #059669 0%, #047857 100%)',
                        color: '#FFFFFF',
                        border: 'none',
                        borderRadius: 9999,
                        fontWeight: 800,
                        padding: '0.55rem 1.35rem',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.45rem',
                        boxShadow: '0 4px 10px rgba(5,150,105,0.35)',
                        cursor: 'pointer'
                      }}
                    >
                      <CheckCircle size={16} />
                      <span>
                        {isProcessingApproval
                          ? 'Approving...'
                          : approvalAssignNurseId
                            ? `✓ Approve & Assign to ${nurses.find(n => n.id === approvalAssignNurseId)?.name.split(' ')[0] || 'Nurse'}`
                            : '✓ Approve & Go to Assign Nurse'}
                      </span>
                    </button>
                  </div>
                </div>
              </>
            );
          })()}
        </div>
      </div>
    </div>
  )
}
{
  isConsultModalOpen && (
    <div
      className="modal-overlay"
      data-lenis-prevent="true"
      onClick={() => setIsConsultModalOpen(false)}
      style={{ zIndex: 99999, pointerEvents: 'auto' }}
    >
      <div
        className="modal-box"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 580, borderRadius: 20, pointerEvents: 'auto', maxHeight: '90vh', overflowY: 'auto' }}
      >
        <div className="modal-header" style={{ padding: '1.25rem 1.5rem', background: '#FAFAFA', borderBottom: '1px solid var(--neutral-200)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: 'var(--primary-navy-950)', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Stethoscope size={18} />
            </div>
            <div>
              <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--primary-navy-950)', margin: 0 }}>
                {editingConsult ? `Edit Tele-Consult: ${editingConsult.id}` : 'Create Doctor Tele-Consult Request'}
              </h3>
              <div style={{ fontSize: '0.76rem', color: 'var(--neutral-500)', fontWeight: 500 }}>
                Updates prescription queue in Supabase <code>consultations</code> table
              </div>
            </div>
          </div>
          <button
            onClick={() => setIsConsultModalOpen(false)}
            style={{ background: '#F1F5F9', border: 'none', borderRadius: '50%', width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
          >
            <X size={17} />
          </button>
        </div>

        <form onSubmit={handleSaveConsultSubmit} className="modal-body" style={{ padding: '1.25rem 1.5rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>PATIENT FULL NAME *</label>
              <input
                type="text"
                required
                placeholder="e.g. S. Venkat Rao"
                value={consultForm.patientName}
                onChange={(e) => setConsultForm({ ...consultForm, patientName: e.target.value })}
                className="form-control"
              />
            </div>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>CONTACT PHONE *</label>
              <input
                type="tel"
                required
                placeholder="+91 98765 33333"
                value={consultForm.patientPhone}
                onChange={(e) => setConsultForm({ ...consultForm, patientPhone: e.target.value })}
                className="form-control"
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr 1.2fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>AGE</label>
              <input
                type="number"
                min={1}
                max={120}
                value={consultForm.patientAge}
                onChange={(e) => setConsultForm({ ...consultForm, patientAge: e.target.value })}
                className="form-control"
              />
            </div>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>AREA</label>
              <input list="hyderabad-areas" placeholder="Select or enter area"
                className="form-control"
                value={consultForm.area}
                onChange={(e) => setConsultForm({ ...consultForm, area: e.target.value as HyderabadArea })}
              />
            </div>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>STATUS</label>
              <select
                className="form-control"
                value={consultForm.status}
                onChange={(e) => setConsultForm({ ...consultForm, status: e.target.value as any })}
              >
                <option value="Awaiting Call">Awaiting Call</option>
                <option value="In Call">In Call</option>
                <option value="Prescription Issued">Prescription Issued</option>
                <option value="Completed">Completed</option>
              </select>
            </div>
          </div>

          <div style={{ marginBottom: '0.85rem' }}>
            <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>REPORTED SYMPTOMS / CHIEF COMPLAINT *</label>
            <textarea
              rows={2}
              required
              placeholder="e.g. Mild dehydration, post-viral fatigue. Needs doctor consult for IV saline approval."
              value={consultForm.symptoms}
              onChange={(e) => setConsultForm({ ...consultForm, symptoms: e.target.value })}
              className="form-control"
            />
          </div>

          <div style={{ marginBottom: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <input
              type="checkbox"
              id="cRxIss"
              checked={consultForm.prescriptionIssued}
              onChange={(e) => setConsultForm({ ...consultForm, prescriptionIssued: e.target.checked })}
              style={{ width: 16, height: 16, cursor: 'pointer' }}
            />
            <label htmlFor="cRxIss" style={{ fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer', margin: 0 }}>
              Doctor Digital Prescription Issued
            </label>
          </div>

          <div style={{ marginBottom: '0.85rem' }}>
            <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>ISSUED RX INSTRUCTIONS / MEDICATION</label>
            <input
              type="text"
              placeholder="e.g. Normal Saline 500ml IV over 45 min under nurse supervision"
              value={consultForm.prescriptionText}
              onChange={(e) => setConsultForm({ ...consultForm, prescriptionText: e.target.value })}
              className="form-control"
            />
          </div>

          <div style={{ marginBottom: '1rem' }}>
            <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>RECOMMENDED SERVICE FOR NURSING VISIT</label>
            <select
              className="form-control"
              value={consultForm.recommendedService}
              onChange={(e) => setConsultForm({ ...consultForm, recommendedService: e.target.value as ServiceId })}
            >
              {services.map((s) => (
                <option key={s.id} value={s.id}>{s.title}</option>
              ))}
            </select>
          </div>

          <div style={{ marginBottom: '1.25rem' }}>
            <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>
              ATTENDING DOCTOR (MANUAL ASSIGNMENT)
            </label>
            <select
              className="form-control"
              value={consultForm.doctorName}
              onChange={(e) => setConsultForm({ ...consultForm, doctorName: e.target.value })}
            >
              <option value="">Unassigned (No Doctor Auto-Assigned)</option>
              {doctorsList.map((doc) => (
                <option key={doc.id} value={doc.name}>
                  {doc.name} ({doc.specialization || 'Physician'})
                </option>
              ))}
            </select>
            <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: 3 }}>
              Leave as "Unassigned" to keep in triage queue for on-duty doctors. No doctor is auto-assigned.
            </div>
          </div>

          <div style={{ display: 'flex', gap: '0.65rem', justifyContent: 'flex-end', alignItems: 'center' }}>
            {editingConsult && (
              <button
                type="button"
                onClick={() => {
                  setIsConsultModalOpen(false);
                  handleDeleteConsultClick(editingConsult);
                }}
                className="btn btn-outline"
                style={{
                  borderColor: '#FECDD3',
                  color: '#E11D48',
                  background: '#FFF1F2',
                  marginRight: 'auto',
                  borderRadius: 9999,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  fontWeight: 700
                }}
              >
                <Trash2 size={15} />
                <span>Delete Consult</span>
              </button>
            )}
            <button type="button" onClick={() => setIsConsultModalOpen(false)} className="btn btn-outline" style={{ borderRadius: 9999 }}>
              Cancel
            </button>
            <button type="submit" className="btn btn-danger" style={{ borderRadius: 9999, fontWeight: 700, minWidth: 140, justifyContent: 'center' }}>
              {editingConsult ? 'Update Consult' : 'Create Consult'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

{/* ========================================================================= */ }
{/* 6. CREATE / EDIT APP USER & CREDENTIALS MODAL */ }
{/* ========================================================================= */ }
{
  isUserModalOpen && (
    <div
      className="modal-overlay"
      data-lenis-prevent="true"
      onClick={() => setIsUserModalOpen(false)}
      style={{ zIndex: 99999, pointerEvents: 'auto' }}
    >
      <div
        className="modal-box"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 540, borderRadius: 20, pointerEvents: 'auto' }}
      >
        <div className="modal-header" style={{ padding: '1.25rem 1.5rem', background: '#FAFAFA', borderBottom: '1px solid var(--neutral-200)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: 'var(--primary-navy-950)', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <KeyRound size={18} />
            </div>
            <div>
              <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--primary-navy-950)', margin: 0 }}>
                {editingUser ? `Edit Account: ${editingUser.name}` : 'Add New User & Security PIN'}
              </h3>
              <div style={{ fontSize: '0.76rem', color: 'var(--neutral-500)', fontWeight: 500 }}>
                Directly updates portal login credentials in Supabase <code>app_users</code> table
              </div>
            </div>
          </div>
          <button
            onClick={() => setIsUserModalOpen(false)}
            style={{ background: '#F1F5F9', border: 'none', borderRadius: '50%', width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
          >
            <X size={17} />
          </button>
        </div>

        <form onSubmit={handleSaveUserSubmit} className="modal-body" style={{ padding: '1.25rem 1.5rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>ACCOUNT FULL NAME *</label>
              <input
                type="text"
                required
                value={userForm.name}
                onChange={(e) => setUserForm({ ...userForm, name: e.target.value })}
                className="form-control"
              />
            </div>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>SYSTEM ROLE *</label>
              <select
                className="form-control"
                value={userForm.role}
                onChange={(e) => setUserForm({ ...userForm, role: e.target.value as any })}
              >
                <option value="nurse">Nurse</option>
                <option value="doctor">Others (Referral Partner)</option>
                <option value="admin">Administrator (Supabase Auth)</option>
                <option value="patient">Patient</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>LOGIN IDENTIFIER (EMAIL / PHONE) *</label>
              <input
                type="text"
                value={userForm.identifier}
                onChange={(e) => setUserForm({ ...userForm, identifier: e.target.value })}
                className="form-control"
              />
            </div>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>4-DIGIT PIN *</label>
              <input
                type="text"
                maxLength={4}
                required
                value={userForm.pin}
                onChange={(e) => setUserForm({ ...userForm, pin: e.target.value.replace(/\D/g, '') })}
                className="form-control"
                style={{ fontFamily: 'monospace', fontWeight: 800, letterSpacing: '0.1em' }}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>MOBILE NUMBER</label>
              <input
                type="tel"
                value={userForm.phone}
                onChange={(e) => setUserForm({ ...userForm, phone: e.target.value })}
                className="form-control"
              />
            </div>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>EMAIL ADDRESS</label>
              <input
                type="email"
                value={userForm.email}
                onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
                className="form-control"
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>DESIGNATION / CLINICAL TITLE</label>
              <input
                type="text"
                value={userForm.designation}
                onChange={(e) => setUserForm({ ...userForm, designation: e.target.value })}
                className="form-control"
              />
            </div>
            <div>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>STATION / STAY AREA</label>
              <input
                type="text"
                value={userForm.serviceArea}
                onChange={(e) => setUserForm({ ...userForm, serviceArea: e.target.value })}
                className="form-control"
              />
            </div>
          </div>

          {userForm.role === 'doctor' && (
            <div style={{ marginBottom: '0.85rem' }}>
              <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>PARTNER COMMISSION % (E.G. 10 OR 20)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={userForm.commissionPercent}
                onChange={(e) => setUserForm({ ...userForm, commissionPercent: Number(e.target.value) })}
                className="form-control"
                style={{ fontWeight: 750 }}
              />
              <div style={{ fontSize: '0.74rem', color: 'var(--neutral-500)', marginTop: '0.25rem' }}>
                Configured commission % paid to this referral partner on accepted patient visits.
              </div>
            </div>
          )}

          <div style={{ marginBottom: '1.25rem' }}>
            <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>ACCOUNT APPROVAL STATUS *</label>
            <select
              className="form-control"
              value={userForm.status}
              onChange={(e) => setUserForm({ ...userForm, status: e.target.value as any })}
              style={{
                fontWeight: 700,
                background: userForm.status === 'Active' ? '#ECFDF5' : userForm.status === 'Pending Verification' ? '#FFFBEB' : '#FEF2F2',
                borderColor: userForm.status === 'Active' ? '#10B981' : userForm.status === 'Pending Verification' ? '#F59E0B' : '#EF4444',
                color: userForm.status === 'Active' ? '#047857' : userForm.status === 'Pending Verification' ? '#B45309' : '#DC2626'
              }}
            >
              <option value="Active">✓ Active (Approved to Log In)</option>
              <option value="Pending Verification">⏳ Pending Verification (Doctor Login Blocked until Approved)</option>
              <option value="Rejected">✕ Rejected (Login Blocked)</option>
            </select>
            <div style={{ fontSize: '0.74rem', color: 'var(--neutral-500)', marginTop: '0.25rem' }}>
              Doctors can only log in to the medical portal when set to <strong>Active</strong>.
            </div>
          </div>

          <div style={{ display: 'flex', gap: '0.65rem', justifyContent: 'flex-end', alignItems: 'center' }}>
            {editingUser && (
              <button
                type="button"
                onClick={() => {
                  setIsUserModalOpen(false);
                  handleDeleteUserClick(editingUser);
                }}
                className="btn btn-outline"
                style={{
                  borderColor: '#FECDD3',
                  color: '#E11D48',
                  background: '#FFF1F2',
                  marginRight: 'auto',
                  borderRadius: 9999,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  fontWeight: 700
                }}
              >
                <Trash2 size={15} />
                <span>Delete User</span>
              </button>
            )}
            <button type="button" onClick={() => setIsUserModalOpen(false)} className="btn btn-outline" style={{ borderRadius: 9999 }}>
              Cancel
            </button>
            <button type="submit" className="btn btn-danger" style={{ borderRadius: 9999, fontWeight: 700, minWidth: 140, justifyContent: 'center' }}>
              {editingUser ? 'Update Account' : 'Save Account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

{/* 1. CLOUDFLARE R2 PRESCRIPTION VIEWER MODAL */ }
{
  isPrescriptionModalOpen && (
    <div
      className="modal-overlay"
      onClick={() => setIsPrescriptionModalOpen(false)}
      style={{ zIndex: 999999, pointerEvents: 'auto' }}
    >
      <div
        className="modal-box"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 680, borderRadius: 20, pointerEvents: 'auto', maxHeight: '92vh', overflowY: 'auto' }}
      >
        {/* Header */}
        <div className="modal-header" style={{ padding: '1.25rem 1.5rem', background: '#FAFAFA', borderBottom: '1px solid var(--neutral-200)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <div style={{ width: 38, height: 38, borderRadius: 10, background: '#ECFDF5', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <FileCheck size={20} />
            </div>
            <div>
              <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--primary-navy-950)', margin: 0 }}>
                {previewPrescriptionConsultation ? 'Doctor Teleconsultation Clinical Prescription' : 'Cloudflare R2 Verified Prescription'}
              </h3>
              <div style={{ fontSize: '0.76rem', color: '#0284C7', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                <Cloud size={12} />
                <span>
                  {previewPrescriptionConsultation
                    ? `Consultation: ${previewPrescriptionConsultation.id} • Issued by ${previewPrescriptionConsultation.doctorName || 'Attending Physician'}`
                    : `Bucket: ${r2Config.bucketName} • Category: prescriptions`}
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setIsPrescriptionModalOpen(false);
              setPreviewPrescriptionConsultation(null);
            }}
            className="modal-close-btn"
            style={{ background: '#F1F5F9', border: 'none', borderRadius: '50%', width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Content Body */}
        <div style={{ padding: '1.4rem' }}>
          {/* Patient & Booking Metadata Bar */}
          <div style={{
            background: '#F8FAFC',
            border: '1px solid #E2E8F0',
            borderRadius: 12,
            padding: '0.9rem 1.1rem',
            marginBottom: '1.25rem',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
            gap: '0.75rem'
          }}>
            <div>
              <div style={{ fontSize: '0.7rem', color: 'var(--neutral-500)', fontWeight: 700, textTransform: 'uppercase' }}>PATIENT</div>
              <div style={{ fontSize: '0.86rem', fontWeight: 800, color: 'var(--primary-navy-950)' }}>
                {previewPrescriptionConsultation
                  ? `${previewPrescriptionConsultation.patientName} (${previewPrescriptionConsultation.patientAge || '—'} yrs)`
                  : previewPrescriptionBooking?.patientName || previewPrescriptionObject?.metadata?.patientName || 'Home Care Patient'}
              </div>
            </div>
            <div>
              <div style={{ fontSize: '0.7rem', color: 'var(--neutral-500)', fontWeight: 700, textTransform: 'uppercase' }}>PROCEDURE</div>
              <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--primary-navy-900)' }}>
                {previewPrescriptionConsultation
                  ? previewPrescriptionConsultation.recommendedService || 'Saline Infusion'
                  : previewPrescriptionBooking?.serviceTitle || previewPrescriptionObject?.metadata?.serviceTitle || 'Clinical Home Care'}
              </div>
            </div>
            <div>
              <div style={{ fontSize: '0.7rem', color: 'var(--neutral-500)', fontWeight: 700, textTransform: 'uppercase' }}>
                {previewPrescriptionConsultation ? 'CONTACT PHONE' : 'BOOKING REF'}
              </div>
              <div style={{ fontSize: '0.86rem', fontWeight: 800, fontFamily: 'monospace', color: '#0284C7' }}>
                {previewPrescriptionConsultation
                  ? previewPrescriptionConsultation.patientPhone
                  : previewPrescriptionBooking?.id || previewPrescriptionObject?.metadata?.bookingId || 'DIRECT-RX'}
              </div>
            </div>
            <div>
              <div style={{ fontSize: '0.7rem', color: 'var(--neutral-500)', fontWeight: 700, textTransform: 'uppercase' }}>
                {previewPrescriptionConsultation ? 'AREA / ZONE' : 'R2 FILE NAME'}
              </div>
              <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--neutral-700)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {previewPrescriptionConsultation
                  ? previewPrescriptionConsultation.area
                  : previewPrescriptionBooking?.prescriptionFileName || previewPrescriptionObject?.fileName || 'Doctor_Rx.pdf'}
              </div>
            </div>
          </div>

          {/* Document Display / Preview */}
          <div style={{
            border: '1.5px solid #E2E8F0',
            borderRadius: 14,
            overflow: 'hidden',
            background: '#FFFFFF',
            boxShadow: '0 4px 15px rgba(0,0,0,0.04)',
            marginBottom: '1.25rem'
          }}>
            {(() => {
              const srcUrl = previewPrescriptionObject?.dataUrl || previewPrescriptionObject?.publicUrl || previewPrescriptionBooking?.prescriptionUrl;
              const isImage = previewPrescriptionObject?.contentType?.startsWith('image/') ||
                (previewPrescriptionObject?.fileName && previewPrescriptionObject.fileName.toLowerCase().match(/\.(jpg|jpeg|png|gif|webp)$/)) ||
                (srcUrl && typeof srcUrl === 'string' && srcUrl.toLowerCase().match(/\.(jpg|jpeg|png|gif|webp)(\?.*)?$/));

              const safeSrcUrl = typeof srcUrl === 'string' ? encodeURI(srcUrl) : srcUrl;

              if (srcUrl && safeSrcUrl) {
                return isImage ? (
                  <div style={{ padding: '1rem', textAlign: 'center', background: '#F8FAFC' }}>
                    <img
                      src={safeSrcUrl}
                      alt="Prescription Document"
                      style={{ maxWidth: '100%', maxHeight: 420, borderRadius: 8, objectFit: 'contain', boxShadow: '0 2px 10px rgba(0,0,0,0.1)' }}
                    />
                  </div>
                ) : (
                  <div style={{ height: 420 }}>
                    <iframe
                      src={safeSrcUrl}
                      title="Prescription PDF"
                      style={{ width: '100%', height: '100%', border: 'none' }}
                    />
                  </div>
                );
              }

              return (
                /* Formal Rx Document Layout (High Medical Fidelity) */
                <div style={{ padding: '2rem 1.75rem', background: '#FFFFFF', position: 'relative' }}>
                  {/* Watermark */}
                  <div style={{
                    position: 'absolute',
                    top: '50%',
                    left: '50%',
                    transform: 'translate(-50%, -50%) rotate(-25deg)',
                    fontSize: '3.5rem',
                    fontWeight: 900,
                    color: 'rgba(2, 132, 199, 0.05)',
                    pointerEvents: 'none',
                    whiteSpace: 'nowrap'
                  }}>
                    {previewPrescriptionConsultation ? 'DOCTOR TELECONSULTATION RX' : 'CLOUDFLARE R2 VERIFIED'}
                  </div>

                  {/* Prescription Document Header */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '2px solid #0A192F', paddingBottom: '1rem', marginBottom: '1.25rem' }}>
                    <div>
                      <div style={{ fontSize: '1.25rem', fontWeight: 900, color: 'var(--primary-navy-950)' }}>
                        MEDICAL PRESCRIPTION & CLINICAL ORDERS
                      </div>
                      <div style={{ fontSize: '0.8rem', color: '#0284C7', fontWeight: 700 }}>
                        TELANGANA STATE HEALTH SERVICES COMPLIANT
                      </div>
                      <div style={{ fontSize: '0.74rem', color: '#64748B', marginTop: '0.2rem' }}>
                        Verified Doorstep Nursing Execution Protocol • {previewPrescriptionConsultation?.doctorName || previewPrescriptionBooking?.referredByDoctorName || 'Verified Attending Physician'}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <span style={{
                        background: '#ECFDF5',
                        border: '1px solid #A7F3D0',
                        color: '#059669',
                        fontWeight: 800,
                        fontSize: '0.74rem',
                        padding: '3px 9px',
                        borderRadius: 9999,
                        textTransform: 'uppercase'
                      }}>
                        ✓ Valid Clinical Rx
                      </span>
                      <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: '0.35rem' }}>
                        Issued: {formatDateDDMMYY(previewPrescriptionConsultation?.requestedAt || previewPrescriptionObject?.uploadedAt || Date.now())}
                      </div>
                    </div>
                  </div>

                  {/* Actual Uploaded File or Mock Text */}
                  {(() => {
                    const srcUrl = previewPrescriptionObject?.dataUrl || previewPrescriptionObject?.publicUrl || previewPrescriptionBooking?.prescriptionUrl;
                    const isImage = previewPrescriptionObject?.contentType?.startsWith('image/') ||
                      (previewPrescriptionObject?.fileName && previewPrescriptionObject.fileName.toLowerCase().match(/\.(jpg|jpeg|png|gif|webp)$/)) ||
                      (srcUrl && typeof srcUrl === 'string' && srcUrl.toLowerCase().match(/\.(jpg|jpeg|png|gif|webp)(\?.*)?$/));
                    const safeSrcUrl = typeof srcUrl === 'string' ? encodeURI(srcUrl) : srcUrl;

                    if (srcUrl && safeSrcUrl) {
                      return (
                        <div style={{ marginBottom: '1.5rem', textAlign: 'center' }}>
                          {isImage ? (
                            <img src={safeSrcUrl} alt="Prescription" style={{ maxWidth: '100%', maxHeight: '50vh', borderRadius: 8, border: '1px solid #CBD5E1', objectFit: 'contain' }} />
                          ) : (
                            <iframe src={safeSrcUrl} style={{ width: '100%', height: '50vh', borderRadius: 8, border: '1px solid #CBD5E1' }} title="Prescription Document" />
                          )}
                        </div>
                      );
                    }
                    return (
                      <div style={{ marginBottom: '1.5rem' }}>
                        <div style={{ fontSize: '2rem', fontWeight: 900, color: '#E11D48', fontFamily: 'serif', lineHeight: 1, marginBottom: '0.5rem' }}>
                          ℞
                        </div>
                        <div style={{ background: '#F8FAFC', padding: '1.15rem', borderRadius: 10, border: '1px solid #E2E8F0' }}>
                          <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--primary-navy-900)', marginBottom: '0.35rem' }}>
                            Approved Clinical Procedure: {previewPrescriptionConsultation ? previewPrescriptionConsultation.recommendedService : (previewPrescriptionBooking?.serviceTitle || previewPrescriptionObject?.metadata?.serviceTitle || 'Home Clinical Nursing Visit')}
                          </div>
                          {previewPrescriptionConsultation?.symptoms && (
                            <div style={{ fontSize: '0.82rem', color: '#64748B', marginBottom: '0.65rem' }}>
                              <strong>Reported Symptoms / Triage:</strong> "{previewPrescriptionConsultation.symptoms}"
                            </div>
                          )}
                          <div style={{ fontSize: '0.74rem', color: '#475569', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.04em', marginBottom: '0.35rem' }}>
                            Doctor Clinical Orders & Instructions:
                          </div>
                          <p style={{ fontSize: '0.92rem', color: '#0F172A', lineHeight: 1.6, margin: 0, fontWeight: 600, whiteSpace: 'pre-wrap', background: '#FFFFFF', padding: '0.85rem 1rem', borderRadius: 8, border: '1px solid #CBD5E1' }}>
                            {previewPrescriptionConsultation?.prescriptionText || 'Administer sterile doorstep nursing care in strict compliance with attending physician orders. Ensure vitals evaluation (BP, Pulse, SpO2, Temperature) prior to procedure initiation and secure cannula/aseptic dressing upon conclusion.'}
                          </p>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Attending RN & R2 Cloud Verification Tag */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', paddingTop: '1rem', borderTop: '1px dashed #CBD5E1' }}>
                    <div>
                      <div style={{ fontSize: '0.72rem', color: '#64748B' }}>
                        {previewPrescriptionConsultation ? 'Attending Physician:' : 'Cloudflare R2 Object Location:'}
                      </div>
                      <code style={{ fontSize: '0.74rem', background: '#F1F5F9', color: '#0284C7', padding: '2px 6px', borderRadius: 4 }}>
                        {previewPrescriptionConsultation
                          ? `${previewPrescriptionConsultation.doctorName || 'Attending Physician'} • Verified Tele-Consultant`
                          : (previewPrescriptionObject?.key || `prescriptions/${previewPrescriptionBooking?.prescriptionFileName || 'Rx_Verified.pdf'}`)}
                      </code>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--primary-navy-900)' }}>
                        Xpress Nurse Medical Command Center
                      </div>
                      <div style={{ fontSize: '0.72rem', color: '#059669', fontWeight: 700 }}>
                        ✓ Digital Signature Verified
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Cloudflare Public URL Bar */}
          <div style={{
            background: '#F0F9FF',
            border: '1px solid #BAE6FD',
            borderRadius: 10,
            padding: '0.65rem 0.85rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.5rem',
            fontSize: '0.76rem'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', minWidth: 0 }}>
              <Cloud size={14} style={{ color: '#0284C7', flexShrink: 0 }} />
              <span style={{ color: '#0369A1', fontWeight: 700, flexShrink: 0 }}>Public CDN Link:</span>
              <span style={{ color: '#0284C7', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {encodeURI(previewPrescriptionObject?.publicUrl || previewPrescriptionBooking?.prescriptionUrl || `${r2Config.publicDomain}/prescriptions/${previewPrescriptionBooking?.prescriptionFileName || 'Rx_Verified.pdf'}`)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                const rawUrl = previewPrescriptionObject?.publicUrl || previewPrescriptionBooking?.prescriptionUrl || `${r2Config.publicDomain}/prescriptions/${previewPrescriptionBooking?.prescriptionFileName || 'Rx_Verified.pdf'}`;
                const url = encodeURI(rawUrl);
                navigator.clipboard.writeText(url);
                showToast('Cloudflare public URL copied to clipboard!');
              }}
              className="btn btn-sm"
              style={{
                background: '#FFFFFF',
                border: '1px solid #BAE6FD',
                color: '#0284C7',
                padding: '0.2rem 0.6rem',
                borderRadius: 9999,
                fontSize: '0.72rem',
                fontWeight: 700
              }}
            >
              <Copy size={11} />
              <span>Copy Link</span>
            </button>
          </div>
        </div>

        {/* Footer */}
        <div style={{ position: 'sticky', bottom: 0, zIndex: 20, padding: '1rem 1.4rem', background: '#FAFAFA', borderTop: '1px solid var(--neutral-200)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontSize: '0.74rem', color: '#64748B' }}>
            Xpress Nurse Cloudflare Storage Protection • HIPAA & DISHA Compliant
          </div>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            {previewPrescriptionConsultation ? (
              <button
                type="button"
                onClick={() => window.print()}
                className="btn btn-primary btn-sm"
                style={{ borderRadius: 9999, gap: '0.35rem' }}
              >
                <Printer size={13} />
                <span>Print / Save Prescription</span>
              </button>
            ) : (
              <a
                href={previewPrescriptionObject?.dataUrl || previewPrescriptionObject?.publicUrl || previewPrescriptionBooking?.prescriptionUrl || '#'}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary btn-sm"
                style={{ borderRadius: 9999, gap: '0.35rem' }}
              >
                <ExternalLink size={13} />
                <span>Open in Full Tab</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => {
                setIsPrescriptionModalOpen(false);
                setPreviewPrescriptionConsultation(null);
              }}
              className="btn btn-outline btn-sm"
              style={{ borderRadius: 9999 }}
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

{/* 2. CUSTOM INVOICE GENERATOR & PREVIEW MODAL */ }
{
                              isInvoicePreviewModalOpen && previewInvoice && (
                                <div
                                  className="modal-overlay"
                                  data-lenis-prevent="true"
                                  onClick={() => setIsInvoicePreviewModalOpen(false)}
                                  style={{
                                    position: 'fixed',
                                    inset: 0,
                                    zIndex: 999999,
                                    backgroundColor: 'rgba(15, 23, 42, 0.78)',
                                    backdropFilter: 'blur(8px)',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    padding: '1rem',
                                    overflowY: 'auto'
                                  }}
                                >
                                  <div
                                    className="modal-box"
                                    data-lenis-prevent="true"
                                    onClick={(e) => e.stopPropagation()}
                                    onWheel={(e) => e.stopPropagation()}
                                    style={{
                                      maxWidth: 1080,
                                      width: '100%',
                                      borderRadius: 20,
                                      pointerEvents: 'auto',
                                      maxHeight: '94vh',
                                      height: '94vh',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      boxShadow: '0 30px 80px -15px rgba(2, 12, 27, 0.55)',
                                      overflow: 'hidden',
                                      background: '#FFFFFF',
                                      border: '1px solid #CBD5E1'
                                    }}
                                  >
                                    {/* 1. Fixed Header */}
                                    <div className="modal-header" style={{ padding: '0.9rem 1.4rem', background: '#FAFAFA', borderBottom: '1px solid var(--neutral-200)', flexShrink: 0 }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                        <div style={{ width: 40, height: 40, borderRadius: 12, background: '#EFF6FF', color: '#0284C7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                          <Receipt size={22} />
                                        </div>
                                        <div>
                                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                                            <h3 style={{ fontSize: '1.18rem', fontWeight: 800, color: 'var(--primary-navy-950)', margin: 0 }}>
                                              Flexible Custom Invoice Generator
                                            </h3>
                                            <span style={{ fontSize: '0.75rem', fontWeight: 800, padding: '2px 9px', borderRadius: 9999, background: '#ECFDF5', color: '#059669', border: '1px solid #A7F3D0' }}>
                                              Payable: ₹{previewInvoice.totalAmount}
                                            </span>
                                            <span style={{ fontSize: '0.75rem', fontWeight: 700, padding: '2px 9px', borderRadius: 9999, background: '#EFF6FF', color: '#0284C7', border: '1px solid #BFDBFE' }}>
                                              {previewInvoice.items?.length || 1} Service Slot{(previewInvoice.items?.length || 1) > 1 ? 's' : ''}
                                            </span>
                                          </div>
                                          <div style={{ fontSize: '0.74rem', color: 'var(--neutral-500)', marginTop: '2px' }}>
                                            Invoice #{previewInvoice.invoiceNumber} • Add multiple dates, slots, custom line items & discounts
                                          </div>
                                        </div>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => setIsInvoicePreviewModalOpen(false)}
                                        className="modal-close-btn"
                                        style={{ background: '#F1F5F9', border: 'none', borderRadius: '50%', width: 34, height: 34, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                                        title="Close"
                                      >
                                        <X size={18} />
                                      </button>
                                    </div>

                                    {/* 2. Source Selector & Tab Switcher Bar */}
                                    <div style={{ padding: '0.75rem 1.4rem', background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', flexShrink: 0 }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: 1, minWidth: 280, position: 'relative' }}>
                                        <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--primary-navy-950)', whiteSpace: 'nowrap' }}>Order Source:</span>
                                        <select
                                          className="form-control"
                                          style={{ height: 34, fontSize: '0.8rem', fontWeight: 600, background: '#FFFFFF', flex: 1 }}
                                          value={previewInvoice.bookingId}
                                          onChange={(e) => {
                                            const selectedId = e.target.value;
                                            if (selectedId === 'custom') {
                                              handleResetToBlankInvoice();
                                            } else {
                                              const found = bookings.find((b) => b.id === selectedId);
                                              if (found) {
                                                handleSelectExistingPatientBooking(found);
                                              }
                                            }
                                          }}
                                        >
                                          <option value="custom">✏️ Custom / Manual Invoice (Blank Template)</option>
                                          <optgroup label={`Active Patient Bookings (${bookings.length})`}>
                                            {bookings.map((b) => (
                                              <option key={b.id} value={b.id}>
                                                #{b.id} — {cleanPatientNameOnly(b.patientName)} ({b.serviceTitle}) • ₹{b.finalFee !== undefined ? b.finalFee : (b.estimatedFee || 0)} • {b.area}
                                              </option>
                                            ))}
                                          </optgroup>
                                        </select>
                                        <button
                                          type="button"
                                          onClick={handleResetToBlankInvoice}
                                          style={{
                                            height: 34,
                                            padding: '0 0.75rem',
                                            fontSize: '0.75rem',
                                            fontWeight: 700,
                                            borderRadius: 8,
                                            border: '1px solid #CBD5E1',
                                            background: (previewInvoice.bookingId && previewInvoice.bookingId.startsWith('CUSTOM-')) ? '#EFF6FF' : '#FFFFFF',
                                            color: (previewInvoice.bookingId && previewInvoice.bookingId.startsWith('CUSTOM-')) ? '#0284C7' : '#475569',
                                            cursor: 'pointer',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '0.3rem',
                                            whiteSpace: 'nowrap'
                                          }}
                                          title="Create new blank invoice"
                                        >
                                          <Plus size={13} />
                                          <span>Blank</span>
                                        </button>
                                      </div>

                                      {/* View Switcher Pills */}
                                      <div style={{ display: 'inline-flex', background: '#E2E8F0', padding: '3px', borderRadius: 10, gap: '2px' }}>
                                        <button
                                          type="button"
                                          onClick={() => setInvoiceModalTab('edit')}
                                          style={{
                                            padding: '0.4rem 0.95rem',
                                            fontSize: '0.78rem',
                                            fontWeight: 700,
                                            borderRadius: 8,
                                            border: 'none',
                                            cursor: 'pointer',
                                            background: invoiceModalTab === 'edit' ? '#FFFFFF' : 'transparent',
                                            color: invoiceModalTab === 'edit' ? '#0F172A' : '#64748B',
                                            boxShadow: invoiceModalTab === 'edit' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '0.35rem'
                                          }}
                                        >
                                          <Edit2 size={13} />
                                          <span>Customize & Schedules ({previewInvoice.items?.length || 1})</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setInvoiceModalTab('preview')}
                                          style={{
                                            padding: '0.4rem 0.95rem',
                                            fontSize: '0.78rem',
                                            fontWeight: 700,
                                            borderRadius: 8,
                                            border: 'none',
                                            cursor: 'pointer',
                                            background: invoiceModalTab === 'preview' ? '#FFFFFF' : 'transparent',
                                            color: invoiceModalTab === 'preview' ? '#0F172A' : '#64748B',
                                            boxShadow: invoiceModalTab === 'preview' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '0.35rem'
                                          }}
                                        >
                                          <Eye size={13} />
                                          <span>Bill Preview (₹{previewInvoice.totalAmount})</span>
                                        </button>
                                      </div>
                                    </div>

                                    {/* 3. Fully Scrollable Content Body */}
                                    <div
                                      data-lenis-prevent="true"
                                      onWheel={(e) => e.stopPropagation()}
                                      style={{
                                        flex: '1 1 0%',
                                        minHeight: 0,
                                        overflowY: 'auto',
                                        padding: '1.25rem 1.4rem',
                                        WebkitOverflowScrolling: 'touch',
                                        overscrollBehavior: 'contain',
                                        background: '#F8FAFC'
                                      }}
                                    >
                                      {invoiceModalTab === 'edit' ? (
                                        /* EDIT PARAMETERS & MULTI-ROW BUILDER VIEW */
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
                                          {/* Card 1: Patient & Location & Staff Overview */}
                                          <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 14, padding: '1.1rem 1.25rem', boxShadow: '0 1px 3px rgba(0,0,0,0.03)' }}>
                                            <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#334155', textTransform: 'uppercase', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                              <User size={15} style={{ color: '#0284C7' }} />
                                              <span>Patient & Attending Staff Details</span>
                                            </div>

                                            {/* Dedicated Search Field for Existing Patients */}
                                            <div style={{ marginBottom: '1rem', background: '#F0F9FF', border: '1px solid #BAE6FD', borderRadius: 12, padding: '0.85rem 1rem', position: 'relative' }}>
                                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem', flexWrap: 'wrap', gap: '0.35rem' }}>
                                                <label style={{ fontSize: '0.78rem', fontWeight: 800, color: '#0369A1', display: 'flex', alignItems: 'center', gap: '0.35rem', margin: 0 }}>
                                                  <Search size={14} style={{ color: '#0284C7' }} />
                                                  <span>Search Existing Patients</span>
                                                  <span style={{ fontSize: '0.7rem', fontWeight: 600, color: '#0284C7', background: '#E0F2FE', padding: '1px 6px', borderRadius: 4 }}>
                                                    Autofill Name, Phone, Area & History
                                                  </span>
                                                </label>
                                                {previewInvoice.bookingId && !previewInvoice.bookingId.startsWith('CUSTOM-') && (
                                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                                    <span style={{ fontSize: '0.72rem', color: '#059669', fontWeight: 700, background: '#DCFCE7', padding: '2px 8px', borderRadius: 6, border: '1px solid #86EFAC' }}>
                                                      ✓ Linked to Booking #{previewInvoice.bookingId}
                                                    </span>
                                                    <button
                                                      type="button"
                                                      onClick={handleResetToBlankInvoice}
                                                      style={{ fontSize: '0.7rem', color: '#64748B', background: '#FFFFFF', border: '1px solid #CBD5E1', padding: '2px 7px', borderRadius: 6, cursor: 'pointer', fontWeight: 600 }}
                                                    >
                                                      Clear
                                                    </button>
                                                  </div>
                                                )}
                                              </div>

                                              <div style={{ position: 'relative' }}>
                                                <input
                                                  type="text"
                                                  value={customInvoicePatientSearch}
                                                  onChange={(e) => {
                                                    setCustomInvoicePatientSearch(e.target.value);
                                                    setIsPatientSearchDropdownOpen(true);
                                                  }}
                                                  onFocus={() => setIsPatientSearchDropdownOpen(true)}
                                                  onBlur={() => setTimeout(() => setIsPatientSearchDropdownOpen(false), 250)}
                                                  placeholder="Search patient by full name, phone number, booking ref (#BK-...), or area..."
                                                  className="form-control"
                                                  style={{
                                                    minHeight: 40,
                                                    height: 40,
                                                    fontSize: '0.86rem',
                                                    fontWeight: 500,
                                                    paddingLeft: '2.3rem',
                                                    paddingRight: '2rem',
                                                    background: '#FFFFFF',
                                                    borderColor: isPatientSearchDropdownOpen ? '#0284C7' : '#BAE6FD',
                                                    boxShadow: isPatientSearchDropdownOpen ? '0 0 0 3px rgba(2, 132, 199, 0.15)' : 'none'
                                                  }}
                                                />
                                                <Search size={15} style={{ position: 'absolute', left: 11, top: 12, color: '#0284C7', pointerEvents: 'none' }} />
                                                {customInvoicePatientSearch && (
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      setCustomInvoicePatientSearch('');
                                                      setIsPatientSearchDropdownOpen(false);
                                                    }}
                                                    style={{ position: 'absolute', right: 9, top: 11, background: 'none', border: 'none', cursor: 'pointer', color: '#94A3B8' }}
                                                    title="Clear search"
                                                  >
                                                    <X size={15} />
                                                  </button>
                                                )}

                                                {/* Search Results Dropdown */}
                                                {isPatientSearchDropdownOpen && (
                                                  <div style={{
                                                    position: 'absolute',
                                                    top: '100%',
                                                    left: 0,
                                                    right: 0,
                                                    marginTop: 5,
                                                    background: '#FFFFFF',
                                                    borderRadius: 12,
                                                    boxShadow: '0 12px 30px -4px rgba(0,0,0,0.18), 0 4px 8px -2px rgba(0,0,0,0.08)',
                                                    border: '1px solid #CBD5E1',
                                                    maxHeight: 280,
                                                    overflowY: 'auto',
                                                    zIndex: 150
                                                  }}>
                                                    {searchedExistingPatients.length === 0 ? (
                                                      <div style={{ padding: '1rem', fontSize: '0.82rem', color: '#64748B', textAlign: 'center' }}>
                                                        No existing patient matching "{customInvoicePatientSearch}". You can enter custom details below.
                                                      </div>
                                                    ) : (
                                                      <div>
                                                        <div style={{ padding: '0.5rem 0.95rem', background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', fontSize: '0.7rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                          <span>{customInvoicePatientSearch.trim() ? `Found ${searchedExistingPatients.length} Matching Patient${searchedExistingPatients.length > 1 ? 's' : ''}` : `Recent Patients (${searchedExistingPatients.length})`}</span>
                                                          <span style={{ fontSize: '0.67rem', color: '#0284C7', fontWeight: 700 }}>Click to autofill invoice</span>
                                                        </div>
                                                        {searchedExistingPatients.map((b) => (
                                                          <div
                                                            key={b.id}
                                                            onMouseDown={(e) => {
                                                              e.preventDefault();
                                                              handleSelectExistingPatientBooking(b);
                                                            }}
                                                            style={{
                                                              padding: '0.7rem 0.95rem',
                                                              borderBottom: '1px solid #F1F5F9',
                                                              cursor: 'pointer',
                                                              display: 'flex',
                                                              justifyContent: 'space-between',
                                                              alignItems: 'center',
                                                              transition: 'background 0.15s ease'
                                                            }}
                                                            onMouseEnter={(e) => (e.currentTarget.style.background = '#F0F9FF')}
                                                            onMouseLeave={(e) => (e.currentTarget.style.background = '#FFFFFF')}
                                                          >
                                                            <div>
                                                              <div style={{ fontWeight: 800, fontSize: '0.88rem', color: '#0F172A', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                                                <span>{cleanPatientNameOnly(b.patientName)}</span>
                                                                {b.patientAge && (
                                                                  <span style={{ fontSize: '0.72rem', fontWeight: 600, color: '#64748B', background: '#F1F5F9', padding: '1px 6px', borderRadius: 4 }}>
                                                                    {b.patientAge} yrs{b.patientGender ? `, ${b.patientGender}` : ''}
                                                                  </span>
                                                                )}
                                                              </div>
                                                              <div style={{ fontSize: '0.76rem', color: '#475569', marginTop: 3, display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
                                                                <span>📞 <strong>{b.patientPhone}</strong></span>
                                                                <span>📍 {b.area}</span>
                                                                <span style={{ color: '#0284C7', fontWeight: 600, fontFamily: 'monospace' }}>#{b.id}</span>
                                                              </div>
                                                            </div>
                                                            <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: '0.75rem' }}>
                                                              <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#059669' }}>
                                                                ₹{b.finalFee !== undefined ? b.finalFee : (b.estimatedFee || 0)}
                                                              </div>
                                                              <div style={{ fontSize: '0.7rem', color: '#64748B', maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                                {b.serviceTitle}
                                                              </div>
                                                            </div>
                                                          </div>
                                                        ))}
                                                      </div>
                                                    )}
                                                  </div>
                                                )}
                                              </div>
                                            </div>

                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem', marginBottom: '0.75rem' }}>
                                              <div>
                                                <label style={{ fontSize: '0.74rem', fontWeight: 700, color: '#64748B', display: 'block', marginBottom: '3px' }}>Patient Full Name</label>
                                                <input
                                                  type="text"
                                                  value={previewInvoice.patientName || ''}
                                                  onChange={(e) => updateInvoiceCalculation({ patientName: e.target.value })}
                                                  placeholder="Patient name"
                                                  className="form-control"
                                                  style={{ minHeight: 42, height: 42, fontSize: '0.86rem', padding: '0.45rem 0.85rem' }}
                                                />
                                              </div>
                                              <div>
                                                <label style={{ fontSize: '0.74rem', fontWeight: 700, color: '#64748B', display: 'block', marginBottom: '3px' }}>Contact Phone</label>
                                                <input
                                                  type="tel"
                                                  value={previewInvoice.patientPhone || ''}
                                                  onChange={(e) => updateInvoiceCalculation({ patientPhone: e.target.value })}
                                                  placeholder="+91 Phone"
                                                  className="form-control"
                                                  style={{ minHeight: 42, height: 42, fontSize: '0.86rem', padding: '0.45rem 0.85rem' }}
                                                />
                                              </div>
                                              <div>
                                                <label style={{ fontSize: '0.74rem', fontWeight: 700, color: '#64748B', display: 'block', marginBottom: '3px' }}>Patient Age <span style={{ fontWeight: 500 }}>(optional)</span></label>
                                                <input
                                                  type="number"
                                                  min="1"
                                                  max="120"
                                                  value={previewInvoice.patientAge ?? ''}
                                                  onChange={(e) => updateInvoiceCalculation({ patientAge: e.target.value ? Number(e.target.value) : undefined })}
                                                  placeholder="Age in years"
                                                  className="form-control"
                                                  style={{ minHeight: 42, height: 42, fontSize: '0.86rem', padding: '0.45rem 0.85rem' }}
                                                />
                                              </div>
                                              <div>
                                                <label style={{ fontSize: '0.74rem', fontWeight: 700, color: '#64748B', display: 'block', marginBottom: '3px' }}>Patient Gender <span style={{ fontWeight: 500 }}>(optional)</span></label>
                                                <select
                                                  value={previewInvoice.patientGender || ''}
                                                  onChange={(e) => updateInvoiceCalculation({ patientGender: e.target.value || undefined })}
                                                  className="form-control"
                                                  style={{ minHeight: 42, height: 42, fontSize: '0.86rem', padding: '0.45rem 2.2rem 0.45rem 0.85rem', lineHeight: 'normal' }}
                                                >
                                                  <option value="">Not specified</option>
                                                  <option value="Female">Female</option>
                                                  <option value="Male">Male</option>
                                                  <option value="Other">Other</option>
                                                </select>
                                              </div>
                                              <div>
                                                <label style={{ fontSize: '0.74rem', fontWeight: 700, color: '#64748B', display: 'block', marginBottom: '3px' }}>Attending Staff Override</label>
                                                <select
                                                  value={previewInvoice.assignedNurseName || ''}
                                                  onChange={(e) => updateInvoiceCalculation({ assignedNurseName: e.target.value })}
                                                  className="form-control"
                                                  style={{ minHeight: 42, height: 42, fontSize: '0.86rem', padding: '0.45rem 2.2rem 0.45rem 0.85rem', lineHeight: 'normal' }}
                                                >
                                                  <option value="">Unassigned</option>
                                                  {nurses.map((n) => (
                                                    <option key={n.id} value={n.name}>{n.name} ({n.serviceArea}) {n.certificateVerified ? '✓ Verified' : ''}</option>
                                                  ))}
                                                </select>
                                              </div>
                                            </div>

                                            <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 2fr 1fr 1fr', gap: '0.75rem' }}>
                                              <div>
                                                <label style={{ fontSize: '0.74rem', fontWeight: 700, color: '#64748B', display: 'block', marginBottom: '3px' }}>Hyderabad Zone / Area</label>
                                                <select
                                                  value={previewInvoice.area || ''}
                                                  onChange={(e) => updateInvoiceCalculation({ area: e.target.value })}
                                                  className="form-control"
                                                  style={{ minHeight: 42, height: 42, fontSize: '0.86rem', padding: '0.45rem 2.2rem 0.45rem 0.85rem', lineHeight: 'normal' }}
                                                >
                                                  <option value="">Select area</option>
                                                  {HYDERABAD_AREAS.map((a) => (
                                                    <option key={a} value={a}>{a}</option>
                                                  ))}
                                                </select>
                                              </div>
                                              <div>
                                                <label style={{ fontSize: '0.74rem', fontWeight: 700, color: '#64748B', display: 'block', marginBottom: '3px' }}>Full Street Address</label>
                                                <input
                                                  type="text"
                                                  value={previewInvoice.fullAddress || ''}
                                                  onChange={(e) => updateInvoiceCalculation({ fullAddress: e.target.value })}
                                                  placeholder="House/flat, apartment, landmark"
                                                  className="form-control"
                                                  style={{ minHeight: 42, height: 42, fontSize: '0.86rem', padding: '0.45rem 0.85rem' }}
                                                />
                                              </div>
                                              <div>
                                                <label style={{ fontSize: '0.74rem', fontWeight: 700, color: '#64748B', display: 'block', marginBottom: '3px' }}>Payment Status</label>
                                                <select
                                                  value={previewInvoice.paymentStatus}
                                                  onChange={(e) => updateInvoiceCalculation({ paymentStatus: e.target.value as any })}
                                                  className="form-control"
                                                  style={{ minHeight: 42, height: 42, fontSize: '0.86rem', padding: '0.45rem 2.2rem 0.45rem 0.85rem', lineHeight: 'normal' }}
                                                >
                                                  <option value="Paid">Paid</option>
                                                  <option value="Pending">Pending</option>
                                                  <option value="Refunded">Refunded</option>
                                                </select>
                                              </div>
                                              <div>
                                                <label style={{ fontSize: '0.74rem', fontWeight: 700, color: '#64748B', display: 'block', marginBottom: '3px' }}>Payment Mode</label>
                                                <select
                                                  value={previewInvoice.paymentMode}
                                                  onChange={(e) => updateInvoiceCalculation({ paymentMode: e.target.value as any })}
                                                  className="form-control"
                                                  style={{ minHeight: 42, height: 42, fontSize: '0.86rem', padding: '0.45rem 2.2rem 0.45rem 0.85rem', lineHeight: 'normal' }}
                                                >
                                                  <option value="UPI / Online">UPI / Online</option>
                                                  <option value="Cash on Visit">Cash on Visit</option>
                                                  <option value="Corporate Direct">Corporate Direct</option>
                                                </select>
                                              </div>
                                            </div>
                                          </div>

                                          {/* Card 2: FLEXIBLE SERVICE SCHEDULE & LINE ITEMS (THE CORE MULTI-DATE & MULTI-SLOT GENERATOR) */}
                                          <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 14, padding: '1.2rem 1.25rem', boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem', borderBottom: '1px solid #F1F5F9', paddingBottom: '0.75rem' }}>
                                              <div>
                                                <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#1E293B', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                                                  <Calendar size={17} style={{ color: '#0284C7' }} />
                                                  <span>Clinical Service Schedule & Invoice Rows</span>
                                                  <span style={{ fontSize: '0.72rem', background: '#EFF6FF', color: '#0284C7', padding: '2px 8px', borderRadius: 9999, fontWeight: 800 }}>
                                                    {previewInvoice.items?.length || 1} Entries
                                                  </span>
                                                </div>
                                                <div style={{ fontSize: '0.74rem', color: '#64748B', marginTop: '2px' }}>
                                                  Add more dates or extra slots per day. Each entry dynamically generates a distinct line item on the invoice.
                                                </div>
                                              </div>

                                              {/* Top Action Buttons */}
                                              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                                                <button
                                                  type="button"
                                                  onClick={() => handleAddItemRow()}
                                                  className="btn btn-primary btn-sm"
                                                  style={{ fontSize: '0.76rem', padding: '0.35rem 0.8rem', borderRadius: 8, gap: '0.35rem', fontWeight: 700 }}
                                                >
                                                  <Plus size={14} />
                                                  <span>Add Date & Slot Row</span>
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    if (previewInvoice.items && previewInvoice.items.length > 0) {
                                                      handleDuplicateItemWithNextSlot(previewInvoice.items.length - 1);
                                                    } else {
                                                      handleAddItemRow();
                                                    }
                                                  }}
                                                  className="btn btn-outline btn-sm"
                                                  style={{ fontSize: '0.76rem', padding: '0.35rem 0.75rem', borderRadius: 8, gap: '0.3rem', background: '#F8FAFC' }}
                                                  title="Schedule an additional slot on the same date (e.g. Morning + Evening)"
                                                >
                                                  <Clock size={13} />
                                                  <span>+ Same Date (Next Slot)</span>
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    if (previewInvoice.items && previewInvoice.items.length > 0) {
                                                      handleDuplicateItemWithNextDay(previewInvoice.items.length - 1);
                                                    } else {
                                                      handleAddItemRow();
                                                    }
                                                  }}
                                                  className="btn btn-outline btn-sm"
                                                  style={{ fontSize: '0.76rem', padding: '0.35rem 0.75rem', borderRadius: 8, gap: '0.3rem', background: '#F8FAFC' }}
                                                  title="Schedule a visit for the next calendar day"
                                                >
                                                  <Calendar size={13} />
                                                  <span>+ Next Day (+1 Day)</span>
                                                </button>
                                              </div>
                                            </div>

                                            {/* Table of Rows */}
                                            <div style={{ border: '1px solid #E2E8F0', borderRadius: 10, overflow: 'hidden', marginBottom: '0.85rem' }}>
                                              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                                                <thead>
                                                  <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', color: '#475569', fontWeight: 800, textAlign: 'left' }}>
                                                    <th style={{ padding: '0.55rem 0.65rem', width: 34, textAlign: 'center' }}>#</th>
                                                    <th style={{ padding: '0.55rem 0.65rem', minWidth: 200 }}>Procedure / Clinical Service</th>
                                                    <th style={{ padding: '0.55rem 0.65rem', width: 145 }}>Service Date</th>
                                                    <th style={{ padding: '0.55rem 0.65rem', width: 230 }}>Time Slot (M / A / E)</th>
                                                    <th style={{ padding: '0.55rem 0.65rem', width: 70, textAlign: 'center' }}>Visits</th>
                                                    <th style={{ padding: '0.55rem 0.65rem', width: 100, textAlign: 'right' }}>Rate (₹)</th>
                                                    <th style={{ padding: '0.55rem 0.65rem', width: 100, textAlign: 'right' }}>Total (₹)</th>
                                                    <th style={{ padding: '0.55rem 0.65rem', width: 85, textAlign: 'center' }}>Actions</th>
                                                  </tr>
                                                </thead>
                                                <tbody>
                                                  {(previewInvoice.items && previewInvoice.items.length > 0 ? previewInvoice.items : [
                                                    {
                                                      id: 'item-1',
                                                      description: previewInvoice.serviceTitle || services[0]?.title || 'Clinical Nursing Care',
                                                      date: previewInvoice.serviceDate || new Date().toISOString().split('T')[0],
                                                      slot: previewInvoice.timeSlot || '8:00 AM',
                                                      rate: Number(previewInvoice.baseAmount) || 0,
                                                      quantity: Number(previewInvoice.numberOfVisits) || 1,
                                                      amount: (Number(previewInvoice.baseAmount) || 0) * (Number(previewInvoice.numberOfVisits) || 1)
                                                    }
                                                  ]).map((item, index) => {
                                                    const standardSlots = [
                                                      '8:00 AM',
                                                      '2:00 PM',
                                                      '8:00 PM'
                                                    ];
                                                    const isCustomSlot = !standardSlots.includes(item.slot);

                                                    return (
                                                      <tr key={item.id || index} style={{ borderBottom: '1px solid #F1F5F9', background: index % 2 === 1 ? '#FAFAFA' : '#FFFFFF' }}>
                                                        {/* Row Index */}
                                                        <td style={{ padding: '0.55rem 0.4rem', textAlign: 'center', fontWeight: 800, color: '#64748B' }}>
                                                          <span style={{ width: 22, height: 22, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: '#F1F5F9', borderRadius: '50%', fontSize: '0.72rem' }}>
                                                            {index + 1}
                                                          </span>
                                                        </td>

                                                        {/* Procedure / Clinical Service Description */}
                                                        <td style={{ padding: '0.55rem 0.65rem' }}>
                                                          <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                                                            {/* Catalog Dropdown with Auto Price Match */}
                                                            <select
                                                              value={services.some(s => s.title.toLowerCase().trim() === (item.description || '').toLowerCase().trim()) ? services.find(s => s.title.toLowerCase().trim() === (item.description || '').toLowerCase().trim())?.title : 'custom'}
                                                              onChange={(e) => {
                                                                const chosenTitle = e.target.value;
                                                                if (chosenTitle !== 'custom') {
                                                                  const found = services.find(s => s.title === chosenTitle);
                                                                  if (found) {
                                                                    const price = Number(found.priceNumber || found.singleVisitPrice) || 0;
                                                                    handleUpdateItemRow(index, {
                                                                      description: found.title,
                                                                      rate: price
                                                                    });
                                                                  }
                                                                }
                                                              }}
                                                              className="form-control"
                                                              style={{ minHeight: 36, height: 36, fontSize: '0.78rem', fontWeight: 700, borderColor: '#BAE6FD', background: '#F0F9FF', color: '#0369A1', padding: '0.35rem 2rem 0.35rem 0.65rem', lineHeight: 'normal' }}
                                                            >
                                                              <option value="" disabled>-- Select Clinical Service / Procedure --</option>
                                                              {services.map((s) => (
                                                                <option key={s.id} value={s.title}>
                                                                  {s.title} (₹{s.priceNumber || s.singleVisitPrice})
                                                                </option>
                                                              ))}
                                                              <option value="custom">✏️ Custom / Manual Procedure Entry</option>
                                                            </select>

                                                            {/* Editable Description Text Input */}
                                                            <input
                                                              type="text"
                                                              value={item.description}
                                                              onChange={(e) => {
                                                                const val = e.target.value;
                                                                const matchingSrv = services.find(s => s.title.toLowerCase().trim() === val.toLowerCase().trim());
                                                                if (matchingSrv) {
                                                                  handleUpdateItemRow(index, {
                                                                    description: val,
                                                                    rate: Number(matchingSrv.priceNumber || matchingSrv.singleVisitPrice) || item.rate
                                                                  });
                                                                } else {
                                                                  handleUpdateItemRow(index, { description: val });
                                                                }
                                                              }}
                                                              className="form-control"
                                                              style={{ height: 30, fontSize: '0.78rem', fontWeight: 600 }}
                                                              placeholder="Type or customize procedure title..."
                                                            />
                                                          </div>
                                                        </td>

                                                        {/* Service Date */}
                                                        <td style={{ padding: '0.55rem 0.65rem' }}>
                                                          <input
                                                            type="date"
                                                            value={item.date}
                                                            onChange={(e) => handleUpdateItemRow(index, { date: e.target.value })}
                                                            className="form-control"
                                                            style={{ height: 32, fontSize: '0.76rem', background: '#FFFFFF' }}
                                                          />
                                                        </td>

                                                        {/* Time Slot Buttons: M (Morning), A (Afternoon), E (Evening) */}
                                                        <td style={{ padding: '0.55rem 0.65rem' }}>
                                                          {(() => {
                                                            const activeSlots = parseActiveItemSlots(item.slot);
                                                            const isM = activeSlots.includes('M');
                                                            const isA = activeSlots.includes('A');
                                                            const isE = activeSlots.includes('E');

                                                            return (
                                                              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                                                <div style={{ display: 'flex', gap: '4px' }}>
                                                                  <button
                                                                    type="button"
                                                                    onClick={() => handleToggleItemSlot(index, 'M')}
                                                                    style={{
                                                                      flex: 1,
                                                                      padding: '4px 3px',
                                                                      borderRadius: 6,
                                                                      background: isM ? '#0284C7' : '#F8FAFC',
                                                                      color: isM ? '#FFFFFF' : '#475569',
                                                                      border: `1.5px solid ${isM ? '#0284C7' : '#CBD5E1'}`,
                                                                      cursor: 'pointer',
                                                                      display: 'flex',
                                                                      flexDirection: 'column',
                                                                      alignItems: 'center',
                                                                      lineHeight: 1.15,
                                                                      boxShadow: isM ? '0 2px 4px rgba(2,132,199,0.25)' : 'none',
                                                                      transition: 'all 0.15s ease'
                                                                    }}
                                                                    title="Morning Slot (8:00 AM)"
                                                                  >
                                                                    <span style={{ fontSize: '0.82rem', fontWeight: 900 }}>M</span>
                                                                    <span style={{ fontSize: '0.62rem', fontWeight: 700, opacity: isM ? 1 : 0.85 }}>Morning</span>
                                                                  </button>

                                                                  <button
                                                                    type="button"
                                                                    onClick={() => handleToggleItemSlot(index, 'A')}
                                                                    style={{
                                                                      flex: 1,
                                                                      padding: '4px 3px',
                                                                      borderRadius: 6,
                                                                      background: isA ? '#D97706' : '#F8FAFC',
                                                                      color: isA ? '#FFFFFF' : '#475569',
                                                                      border: `1.5px solid ${isA ? '#D97706' : '#CBD5E1'}`,
                                                                      cursor: 'pointer',
                                                                      display: 'flex',
                                                                      flexDirection: 'column',
                                                                      alignItems: 'center',
                                                                      lineHeight: 1.15,
                                                                      boxShadow: isA ? '0 2px 4px rgba(217,119,6,0.25)' : 'none',
                                                                      transition: 'all 0.15s ease'
                                                                    }}
                                                                    title="Afternoon Slot (2:00 PM)"
                                                                  >
                                                                    <span style={{ fontSize: '0.82rem', fontWeight: 900 }}>A</span>
                                                                    <span style={{ fontSize: '0.62rem', fontWeight: 700, opacity: isA ? 1 : 0.85 }}>Afternoon</span>
                                                                  </button>

                                                                  <button
                                                                    type="button"
                                                                    onClick={() => handleToggleItemSlot(index, 'E')}
                                                                    style={{
                                                                      flex: 1,
                                                                      padding: '4px 3px',
                                                                      borderRadius: 6,
                                                                      background: isE ? '#4F46E5' : '#F8FAFC',
                                                                      color: isE ? '#FFFFFF' : '#475569',
                                                                      border: `1.5px solid ${isE ? '#4F46E5' : '#CBD5E1'}`,
                                                                      cursor: 'pointer',
                                                                      display: 'flex',
                                                                      flexDirection: 'column',
                                                                      alignItems: 'center',
                                                                      lineHeight: 1.15,
                                                                      boxShadow: isE ? '0 2px 4px rgba(79,70,229,0.25)' : 'none',
                                                                      transition: 'all 0.15s ease'
                                                                    }}
                                                                    title="Evening Slot (8:00 PM)"
                                                                  >
                                                                    <span style={{ fontSize: '0.82rem', fontWeight: 900 }}>E</span>
                                                                    <span style={{ fontSize: '0.62rem', fontWeight: 700, opacity: isE ? 1 : 0.85 }}>Evening</span>
                                                                  </button>
                                                                </div>

                                                                <div style={{ fontSize: '0.72rem', color: '#0F172A', fontWeight: 800, textAlign: 'center', letterSpacing: '2px' }}>
                                                                  {activeSlots.join(' ')}
                                                                </div>
                                                              </div>
                                                            );
                                                          })()}
                                                        </td>

                                                        {/* Visits / Quantity */}
                                                        <td style={{ padding: '0.55rem 0.65rem', textAlign: 'center' }}>
                                                          <input
                                                            type="number"
                                                            min="1"
                                                            max="30"
                                                            value={item.quantity || 1}
                                                            onChange={(e) => handleUpdateItemRow(index, { quantity: Math.max(1, parseInt(e.target.value) || 1) })}
                                                            className="form-control"
                                                            style={{ height: 32, fontSize: '0.78rem', textAlign: 'center', padding: '0 4px' }}
                                                          />
                                                        </td>

                                                        {/* Rate per Visit (₹) */}
                                                        <td style={{ padding: '0.55rem 0.65rem', textAlign: 'right' }}>
                                                          <div style={{ display: 'flex', alignItems: 'center', gap: '2px', justifyContent: 'flex-end' }}>
                                                            <span style={{ fontSize: '0.78rem', color: '#64748B', fontWeight: 700 }}>₹</span>
                                                            <input
                                                              type="number"
                                                              min="0"
                                                              step="50"
                                                              value={item.rate === 0 ? '' : item.rate}
                                                              placeholder="0"
                                                              onChange={(e) => {
                                                                const val = e.target.value === '' ? 0 : Number(e.target.value);
                                                                handleUpdateItemRow(index, { rate: isNaN(val) ? 0 : val });
                                                              }}
                                                              className="form-control"
                                                              style={{ height: 32, width: 85, fontSize: '0.8rem', textAlign: 'right', padding: '0 6px', fontWeight: 800, background: '#FFFFFF' }}
                                                            />
                                                          </div>
                                                        </td>

                                                        {/* Row Total (₹) */}
                                                        <td style={{ padding: '0.55rem 0.65rem', textAlign: 'right', fontWeight: 800, color: '#0F172A', whiteSpace: 'nowrap' }}>
                                                          ₹{item.amount || (item.rate * (item.quantity || 1))}
                                                        </td>

                                                        {/* Actions */}
                                                        <td style={{ padding: '0.55rem 0.65rem', textAlign: 'center' }}>
                                                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                                            <button
                                                              type="button"
                                                              onClick={() => handleDuplicateItemWithNextSlot(index)}
                                                              title="Duplicate on same date (next slot)"
                                                              style={{ width: 26, height: 26, borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0284C7', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                                                            >
                                                              <Clock size={12} />
                                                            </button>
                                                            <button
                                                              type="button"
                                                              onClick={() => handleDuplicateItemWithNextDay(index)}
                                                              title="Duplicate to next day (+1 day)"
                                                              style={{ width: 26, height: 26, borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                                                            >
                                                              <Calendar size={12} />
                                                            </button>
                                                            <button
                                                              type="button"
                                                              onClick={() => handleRemoveItemRow(index)}
                                                              disabled={!previewInvoice.items || previewInvoice.items.length <= 1}
                                                              title={(!previewInvoice.items || previewInvoice.items.length <= 1) ? 'Cannot delete only row' : 'Delete this row'}
                                                              style={{
                                                                width: 26,
                                                                height: 26,
                                                                borderRadius: 6,
                                                                border: '1px solid #FECACA',
                                                                background: (!previewInvoice.items || previewInvoice.items.length <= 1) ? '#F1F5F9' : '#FEF2F2',
                                                                color: (!previewInvoice.items || previewInvoice.items.length <= 1) ? '#94A3B8' : '#EF4444',
                                                                display: 'flex',
                                                                alignItems: 'center',
                                                                justifyContent: 'center',
                                                                cursor: (!previewInvoice.items || previewInvoice.items.length <= 1) ? 'not-allowed' : 'pointer'
                                                              }}
                                                            >
                                                              <Trash2 size={12} />
                                                            </button>
                                                          </div>
                                                        </td>
                                                      </tr>
                                                    );
                                                  })}
                                                </tbody>
                                              </table>
                                            </div>

                                            {/* Quick Package Helpers */}
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', background: '#F8FAFC', padding: '0.65rem 0.85rem', borderRadius: 8, border: '1px dashed #CBD5E1' }}>
                                              <div style={{ fontSize: '0.74rem', color: '#475569', fontWeight: 600 }}>
                                                ⚡ Quick Add Presets:
                                              </div>
                                              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    const today = new Date().toISOString().split('T')[0];
                                                    handleAddItemRow(today, '8:00 AM');
                                                    handleAddItemRow(today, '8:00 PM');
                                                  }}
                                                  style={{ border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#0284C7', padding: '3px 8px', borderRadius: 6, fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                                                >
                                                  + 8:00 AM & 8:00 PM (2 visits)
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    const today = new Date().toISOString().split('T')[0];
                                                    handleAddItemRow(today, '8:00 AM');
                                                    handleAddItemRow(today, '2:00 PM');
                                                    handleAddItemRow(today, '8:00 PM');
                                                  }}
                                                  style={{ border: '1px solid #FED7AA', background: '#FFF7ED', color: '#C2410C', padding: '3px 8px', borderRadius: 6, fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                                                >
                                                  + All 3 Slots (8am, 2pm, 8pm)
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    const baseD = new Date();
                                                    for (let i = 1; i <= 3; i++) {
                                                      const d = new Date(baseD);
                                                      d.setDate(d.getDate() + i);
                                                      handleAddItemRow(d.toISOString().split('T')[0], '8:00 AM', 'Wound Dressing & Vitals Check', 650);
                                                    }
                                                  }}
                                                  style={{ border: '1px solid #A7F3D0', background: '#ECFDF5', color: '#059669', padding: '3px 8px', borderRadius: 6, fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                                                >
                                                  + 3-Day Plan (8:00 AM)
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    const baseD = new Date();
                                                    for (let i = 1; i <= 7; i++) {
                                                      const d = new Date(baseD);
                                                      d.setDate(d.getDate() + i);
                                                      handleAddItemRow(d.toISOString().split('T')[0], '8:00 AM', 'Post-Surgical Nursing Care', 800);
                                                    }
                                                  }}
                                                  style={{ border: '1px solid #E2E8F0', background: '#FFFFFF', color: '#334155', padding: '3px 8px', borderRadius: 6, fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                                                >
                                                  + 7-Day Care (8:00 AM)
                                                </button>
                                              </div>
                                            </div>
                                          </div>

                                          {/* Card 3: Fee Adjustments, Night Surcharge & Grand Total Summary */}
                                          <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 14, padding: '1.1rem 1.25rem', boxShadow: '0 1px 3px rgba(0,0,0,0.03)' }}>
                                            <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#334155', textTransform: 'uppercase', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                              <DollarSign size={15} style={{ color: '#0284C7' }} />
                                              <span>Adjustments, Concessions & Final Total</span>
                                            </div>

                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.85rem', marginBottom: '0.85rem' }}>
                                              <div>
                                                <label style={{ fontSize: '0.74rem', fontWeight: 700, color: '#64748B', display: 'block', marginBottom: '3px' }}>Night Emergency Surcharge (₹)</label>
                                                <input
                                                  type="number"
                                                  min="0"
                                                  step="50"
                                                  value={previewInvoice.nightSurcharge || 0}
                                                  onChange={(e) => updateInvoiceCalculation({ nightSurcharge: Number(e.target.value) || 0 })}
                                                  className="form-control"
                                                  style={{ minHeight: 42, height: 42, fontSize: '0.86rem', padding: '0.45rem 0.85rem' }}
                                                  placeholder="e.g. 200 for late night"
                                                />
                                              </div>
                                              <div>
                                                <label style={{ fontSize: '0.74rem', fontWeight: 700, color: '#64748B', display: 'block', marginBottom: '3px' }}>Discount / Coupon Concession (₹)</label>
                                                <input
                                                  type="number"
                                                  min="0"
                                                  step="50"
                                                  value={previewInvoice.discountRupees || 0}
                                                  onChange={(e) => updateInvoiceCalculation({ discountRupees: Number(e.target.value) || 0 })}
                                                  className="form-control"
                                                  style={{ minHeight: 42, height: 42, fontSize: '0.86rem', padding: '0.45rem 0.85rem' }}
                                                  placeholder="e.g. 150 discount"
                                                />
                                              </div>
                                              <div>
                                                <label style={{ fontSize: '0.74rem', fontWeight: 700, color: '#64748B', display: 'block', marginBottom: '3px' }}>Invoice Remarks / Clinical Notes</label>
                                                <input
                                                  type="text"
                                                  value={previewInvoice.notes || ''}
                                                  onChange={(e) => updateInvoiceCalculation({ notes: e.target.value })}
                                                  className="form-control"
                                                  style={{ minHeight: 42, height: 42, fontSize: '0.86rem', padding: '0.45rem 0.85rem' }}
                                                  placeholder="e.g. Includes aseptic sterile consumable kit"
                                                />
                                              </div>
                                            </div>

                                            {/* Live Financial Breakdown Card */}
                                            <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 10, padding: '0.85rem 1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                                              <div>
                                                <div style={{ fontSize: '0.82rem', color: '#475569' }}>
                                                  <strong>{previewInvoice.items?.reduce((s, it) => s + (Number(it.quantity) || 1), 0) || previewInvoice.numberOfVisits || 1} Total Visits</strong> across{' '}
                                                  <strong>{new Set((previewInvoice.items || []).map((i) => i.date)).size || 1} Distinct Date{(new Set((previewInvoice.items || []).map((i) => i.date)).size || 1) > 1 ? 's' : ''}</strong>
                                                </div>
                                                <div style={{ fontSize: '0.75rem', color: '#64748B', marginTop: '2px' }}>
                                                  Rows Subtotal: ₹{previewInvoice.items?.reduce((s, it) => s + (Number(it.amount) || 0), 0) || previewInvoice.baseAmount}
                                                  {Boolean(previewInvoice.nightSurcharge && previewInvoice.nightSurcharge > 0) && ` + ₹${previewInvoice.nightSurcharge} night`}
                                                  {Boolean(previewInvoice.discountRupees && previewInvoice.discountRupees > 0) && ` - ₹${previewInvoice.discountRupees} discount`}
                                                </div>
                                              </div>

                                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                                <div style={{ textAlign: 'right' }}>
                                                  <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Total Amount Payable</div>
                                                  <div style={{ fontSize: '1.25rem', fontWeight: 900, color: '#059669', background: '#ECFDF5', padding: '2px 10px', borderRadius: 8, border: '1px solid #A7F3D0' }}>
                                                    ₹{previewInvoice.totalAmount}
                                                  </div>
                                                </div>
                                                <button
                                                  type="button"
                                                  onClick={() => setInvoiceModalTab('preview')}
                                                  className="btn btn-outline btn-sm"
                                                  style={{ fontSize: '0.78rem', padding: '0.4rem 0.85rem', borderRadius: 8, gap: '0.35rem', fontWeight: 700 }}
                                                >
                                                  <Eye size={13} />
                                                  <span>Preview Bill →</span>
                                                </button>
                                              </div>
                                            </div>
                                          </div>
                                        </div>
                                      ) : (
                                        /* OFFICIAL BILL PREVIEW VIEW (TAX INVOICE PAPER) */
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <button
                                              type="button"
                                              onClick={() => setInvoiceModalTab('edit')}
                                              className="btn btn-outline btn-sm"
                                              style={{ borderRadius: 8, fontSize: '0.78rem', gap: '0.35rem', fontWeight: 700 }}
                                            >
                                              <Edit2 size={13} />
                                              <span>← Back to Customize Fields & Dates</span>
                                            </button>
                                            <span style={{ fontSize: '0.74rem', color: '#64748B' }}>
                                              Official printable format with Xpress Nurse credentials • Ready to Print & Download
                                            </span>
                                          </div>

                                          {/* Clean Printable Invoice Card */}
                                          <div style={{ padding: '2rem', background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 16, boxShadow: '0 4px 15px rgba(0,0,0,0.05)' }}>
                                            {/* Header */}
                                            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '2px solid #0A192F', paddingBottom: '1.25rem', marginBottom: '1.5rem' }}>
                                              <div>
                                                <div style={{ fontSize: '1.5rem', fontWeight: 900, color: '#0A192F', letterSpacing: '-0.5px' }}>Xpress Nurse</div>
                                                <div style={{ fontSize: '0.82rem', color: '#0284C7', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', marginTop: '2px' }}>
                                                  24/7 Clinical Home Care Hyderabad
                                                </div>
                                                <div style={{ fontSize: '0.74rem', color: '#64748B', marginTop: '4px' }}>
                                                  NABH Standards Compliant • Registered Clinical Fleet
                                                </div>
                                              </div>
                                              <div style={{ textAlign: 'right' }}>
                                                <div style={{ fontSize: '1.25rem', fontWeight: 900, color: '#0A192F', letterSpacing: '0.02em' }}>INVOICE</div>
                                                <div style={{ fontSize: '0.88rem', color: '#0284C7', fontWeight: 800, margin: '2px 0' }}>{previewInvoice.invoiceNumber}</div>
                                                <div style={{ fontSize: '0.76rem', color: '#64748B' }}>Date: {previewInvoice.invoiceDate}</div>
                                                <div style={{ marginTop: '6px' }}>
                                                  <span style={{
                                                    display: 'inline-block',
                                                    padding: '3px 10px',
                                                    borderRadius: 9999,
                                                    fontSize: '0.72rem',
                                                    fontWeight: 800,
                                                    textTransform: 'uppercase',
                                                    background: previewInvoice.paymentStatus === 'Paid' ? '#ECFDF5' : '#FFFBEB',
                                                    color: previewInvoice.paymentStatus === 'Paid' ? '#059669' : '#D97706',
                                                    border: `1px solid ${previewInvoice.paymentStatus === 'Paid' ? '#A7F3D0' : '#FDE68A'}`
                                                  }}>
                                                    {previewInvoice.paymentStatus}
                                                  </span>
                                                </div>
                                              </div>
                                            </div>

                                            {/* Info Grid */}
                                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.25rem', marginBottom: '1.5rem', background: '#F8FAFC', padding: '1.2rem', borderRadius: 12, border: '1px solid #E2E8F0' }}>
                                              <div>
                                                <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', marginBottom: '6px' }}>BILLED TO (PATIENT)</div>
                                                <div style={{ fontSize: '0.98rem', fontWeight: 800, color: '#0F172A' }}>
                                                  {cleanPatientNameOnly(previewInvoice.patientName) || previewInvoice.patientName}
                                                  {(() => {
                                                    const details: string[] = [];
                                                    if (previewInvoice.patientGender && previewInvoice.patientGender !== 'Patient') details.push(previewInvoice.patientGender);
                                                    if (previewInvoice.patientAge) details.push(`${previewInvoice.patientAge} Yrs`);
                                                    return details.length > 0 ? ` (${details.join(', ')})` : '';
                                                  })()}
                                                </div>
                                                <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: '2px' }}>Phone: {previewInvoice.patientPhone}</div>
                                                <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: '2px' }}>Address: {previewInvoice.fullAddress}</div>
                                                <div style={{ fontSize: '0.8rem', color: '#0284C7', fontWeight: 700, marginTop: '2px' }}>Zone: {previewInvoice.area}, Hyderabad</div>
                                              </div>
                                              <div>
                                                <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', marginBottom: '6px' }}>SERVICE & DISPATCH DETAILS</div>
                                                <div style={{ fontSize: '0.98rem', fontWeight: 800, color: '#0F172A' }}>{previewInvoice.assignedNurseName}</div>
                                                <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: '2px' }}>Booking Ref: <span style={{ fontFamily: 'monospace', fontWeight: 700 }}>{previewInvoice.bookingId}</span></div>
                                                <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: '2px' }}>Payment Mode: {previewInvoice.paymentMode}</div>
                                                <div style={{ fontSize: '0.76rem', color: '#64748B', marginTop: '2px' }}>Supervision: Xpress Nurse Medical Command Center</div>
                                              </div>
                                            </div>

                                            {/* Multi-Row Invoice Table */}
                                            <div className="table-responsive" style={{ marginBottom: '1.25rem', border: '1px solid #E2E8F0', borderRadius: 10, overflow: 'hidden' }}>
                                              <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                                                <thead>
                                                  <tr style={{ background: '#F1F5F9', borderBottom: '2px solid #CBD5E1', color: '#334155', fontWeight: 800 }}>
                                                    <th style={{ width: 45, textAlign: 'center', padding: '0.65rem 0.6rem' }}>#</th>
                                                    <th style={{ padding: '0.65rem 0.8rem' }}>Procedure / Clinical Service</th>
                                                    <th style={{ padding: '0.65rem 0.8rem', width: 120 }}>Date</th>
                                                    <th style={{ padding: '0.65rem 0.8rem', width: 90, textAlign: 'center' }}>Slot</th>
                                                    <th style={{ padding: '0.65rem 0.8rem', width: 90, textAlign: 'right' }}>Rate (₹)</th>
                                                    <th style={{ padding: '0.65rem 0.6rem', width: 65, textAlign: 'center' }}>Visits</th>
                                                    <th style={{ padding: '0.65rem 0.8rem', width: 110, textAlign: 'right' }}>Amount (₹)</th>
                                                  </tr>
                                                </thead>
                                                <tbody>
                                                  {(previewInvoice.items && previewInvoice.items.length > 0 ? previewInvoice.items : [
                                                    {
                                                      id: '1',
                                                      description: previewInvoice.serviceTitle || 'Clinical Nursing Care',
                                                      date: previewInvoice.serviceDate || '-',
                                                      slot: previewInvoice.timeSlot || 'M',
                                                      rate: previewInvoice.baseAmount,
                                                      quantity: previewInvoice.numberOfVisits || 1,
                                                      amount: previewInvoice.baseAmount * (previewInvoice.numberOfVisits || 1)
                                                    }
                                                  ]).map((it, idx) => (
                                                    <tr key={it.id || idx} style={{ borderBottom: '1px solid #E2E8F0', background: idx % 2 === 1 ? '#FAFAFA' : '#FFFFFF' }}>
                                                      <td style={{ textAlign: 'center', fontWeight: 700, color: '#64748B', padding: '0.65rem 0.6rem' }}>{idx + 1}</td>
                                                      <td style={{ padding: '0.65rem 0.8rem' }}>
                                                        <strong style={{ color: '#0F172A' }}>{it.description}</strong>
                                                      </td>
                                                      <td style={{ padding: '0.65rem 0.8rem', whiteSpace: 'nowrap' }}>{it.date || '-'}</td>
                                                      <td style={{ padding: '0.65rem 0.8rem', textAlign: 'center', fontWeight: 800, color: '#0F172A', letterSpacing: '2px' }}>{formatSlotForBill(it.slot)}</td>
                                                      <td style={{ textAlign: 'right', padding: '0.65rem 0.8rem', color: '#475569' }}>₹{it.rate}</td>
                                                      <td style={{ textAlign: 'center', fontWeight: 700, padding: '0.65rem 0.6rem' }}>{it.quantity || 1}</td>
                                                      <td style={{ textAlign: 'right', fontWeight: 800, padding: '0.65rem 0.8rem', color: '#0F172A' }}>₹{it.amount}</td>
                                                    </tr>
                                                  ))}

                                                  {Boolean(previewInvoice.nightSurcharge && previewInvoice.nightSurcharge > 0) && (
                                                    <tr style={{ borderBottom: '1px solid #E2E8F0', background: '#FFFDF5' }}>
                                                      <td style={{ textAlign: 'center', fontWeight: 700, color: '#D97706' }}>•</td>
                                                      <td colSpan={5} style={{ padding: '0.6rem 0.8rem' }}>
                                                        <strong>Night Visit Emergency Surcharge</strong>
                                                        <span style={{ fontSize: '0.74rem', color: '#64748B', display: 'block' }}>Rapid response & late-night clinical dispatch support fee</span>
                                                      </td>
                                                      <td style={{ textAlign: 'right', fontWeight: 800, padding: '0.6rem 0.8rem', color: '#D97706' }}>+₹{previewInvoice.nightSurcharge}</td>
                                                    </tr>
                                                  )}

                                                  {Boolean(previewInvoice.discountRupees && previewInvoice.discountRupees > 0) && (
                                                    <tr style={{ borderBottom: '1px solid #E2E8F0', background: '#F0FDF4' }}>
                                                      <td style={{ textAlign: 'center', fontWeight: 700, color: '#059669' }}>•</td>
                                                      <td colSpan={5} style={{ padding: '0.6rem 0.8rem' }}>
                                                        <strong style={{ color: '#059669' }}>Promotional Coupon / Fee Concession Discount</strong>
                                                      </td>
                                                      <td style={{ textAlign: 'right', fontWeight: 800, padding: '0.6rem 0.8rem', color: '#059669' }}>-₹{previewInvoice.discountRupees}</td>
                                                    </tr>
                                                  )}
                                                </tbody>
                                              </table>
                                            </div>

                                            {/* Bottom Totals */}
                                            <div style={{ width: 340, marginLeft: 'auto', marginBottom: '1.25rem' }}>
                                              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.35rem 0', fontSize: '0.84rem' }}>
                                                <span style={{ color: '#64748B' }}>Total Scheduled Visits:</span>
                                                <strong>{previewInvoice.items?.reduce((s, it) => s + (Number(it.quantity) || 1), 0) || previewInvoice.numberOfVisits || 1} slots</strong>
                                              </div>
                                              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.35rem 0', fontSize: '0.84rem' }}>
                                                <span style={{ color: '#64748B' }}>Service Subtotal:</span>
                                                <strong>₹{previewInvoice.items?.reduce((s, it) => s + (Number(it.amount) || 0), 0) || previewInvoice.baseAmount}</strong>
                                              </div>

                                              {Boolean(previewInvoice.nightSurcharge && previewInvoice.nightSurcharge > 0) && (
                                                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.35rem 0', fontSize: '0.84rem' }}>
                                                  <span style={{ color: '#64748B' }}>Night Surcharge:</span>
                                                  <strong style={{ color: '#D97706' }}>+₹{previewInvoice.nightSurcharge}</strong>
                                                </div>
                                              )}

                                              {Boolean(previewInvoice.discountRupees && previewInvoice.discountRupees > 0) && (
                                                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.35rem 0', fontSize: '0.84rem', color: '#059669' }}>
                                                  <span>Applied Discount:</span>
                                                  <strong>-₹{previewInvoice.discountRupees}</strong>
                                                </div>
                                              )}

                                              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.6rem 0', borderTop: '2px solid #0A192F', fontSize: '1.25rem', fontWeight: 900, marginTop: '6px' }}>
                                                <span>Total Payable:</span>
                                                <span style={{ color: '#059669' }}>₹{previewInvoice.totalAmount}</span>
                                              </div>
                                            </div>

                                            {/* Clinical Remarks / Special Notes Box */}
                                            {Boolean(cleanPatientFacingNotes(previewInvoice.notes)) && (
                                              <div style={{
                                                margin: '1.25rem 0',
                                                padding: '0.85rem 1.1rem',
                                                background: '#F0F9FF',
                                                border: '1.5px solid #BAE6FD',
                                                borderRadius: 10
                                              }}>
                                                <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#0369A1', textTransform: 'uppercase', marginBottom: '4px', letterSpacing: '0.04em', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                                  <FileText size={13} />
                                                  <span>Clinical Remarks / Special Notes:</span>
                                                </div>
                                                <div style={{ fontSize: '0.86rem', color: '#0C4A6E', lineHeight: 1.5, fontWeight: 500 }}>
                                                  {cleanPatientFacingNotes(previewInvoice.notes)}
                                                </div>
                                              </div>
                                            )}

                                            {/* Footer sign */}
                                            <div style={{ borderTop: '1px dashed #CBD5E1', paddingTop: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.74rem', color: '#64748B' }}>
                                              <div>
                                                This is an authentic computer-generated digital tax invoice issued by Xpress Nurse Hyderabad.
                                              </div>
                                              <div style={{ textAlign: 'right', fontWeight: 700, color: '#0F172A' }}>
                                                Authorized Clinical Signatory
                                              </div>
                                            </div>
                                          </div>
                                        </div>
                                      )}
                                    </div>

                                    {/* 4. Fixed Sticky Footer */}
                                    <div style={{ padding: '0.85rem 1.4rem', background: '#FAFAFA', borderTop: '1px solid var(--neutral-200)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.65rem', flexShrink: 0 }}>
                                      <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
                                        <button
                                          type="button"
                                          onClick={handleSaveAndSyncInvoice}
                                          className="btn btn-primary btn-sm"
                                          style={{ borderRadius: 9999, gap: '0.35rem', fontWeight: 700 }}
                                          title="Save invoice and sync updated details with Supabase bookings"
                                        >
                                          <RefreshCw size={14} />
                                          <span>Save & Sync to Supabase</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={handlePrintCurrentInvoice}
                                          className="btn btn-danger btn-sm"
                                          style={{ borderRadius: 9999, gap: '0.35rem', fontWeight: 700 }}
                                          title="Print or save as official PDF"
                                        >
                                          <Printer size={14} />
                                          <span>Print / Save PDF</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={handleSendInvoiceToWhatsApp}
                                          disabled={isSendingInvoiceWhatsApp}
                                          className="btn btn-whatsapp btn-sm"
                                          style={{
                                            borderRadius: 9999,
                                            gap: '0.35rem',
                                            fontWeight: 700,
                                            background: 'linear-gradient(135deg, #25D366 0%, #128C7E 100%)',
                                            color: '#FFFFFF',
                                            border: 'none',
                                            opacity: isSendingInvoiceWhatsApp ? 0.7 : 1,
                                            cursor: isSendingInvoiceWhatsApp ? 'wait' : 'pointer'
                                          }}
                                          title="Download invoice PDF and open patient's WhatsApp chat"
                                        >
                                          <MessageCircle size={14} />
                                          <span>{isSendingInvoiceWhatsApp ? 'Preparing PDF...' : 'Send to WhatsApp'}</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            if (previewInvoice) {
                                              const html = generatePrintableInvoiceHtml(previewInvoice);
                                              const blob = new Blob([html], { type: 'text/html' });
                                              const url = URL.createObjectURL(blob);
                                              const a = document.createElement('a');
                                              a.href = url;
                                              a.download = `${previewInvoice.invoiceNumber}.html`;
                                              document.body.appendChild(a);
                                              a.click();
                                              document.body.removeChild(a);
                                              URL.revokeObjectURL(url);
                                              showToast(`Downloaded ${previewInvoice.invoiceNumber}.html`);
                                            }
                                          }}
                                          className="btn btn-outline btn-sm"
                                          style={{ borderRadius: 9999, gap: '0.35rem', fontWeight: 600 }}
                                          title="Download standalone HTML invoice"
                                        >
                                          <Download size={14} />
                                          <span>Download HTML</span>
                                        </button>
                                      </div>

                                      <button
                                        type="button"
                                        onClick={() => setIsInvoicePreviewModalOpen(false)}
                                        className="btn btn-outline btn-sm"
                                        style={{ borderRadius: 9999 }}
                                      >
                                        Close
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              )
                            }

                            {/* NURSE WHATSAPP ACTION MODAL (Chat or Share Login Pass/PIN) */}
                            {
                              whatsAppNurseMenuTarget && (
                                <div
                                  className="modal-overlay"
                                  onClick={() => setWhatsAppNurseMenuTarget(null)}
                                  style={{ zIndex: 1000000, pointerEvents: 'auto' }}
                                >
                                  <div
                                    className="modal-box"
                                    onClick={(e) => e.stopPropagation()}
                                    style={{ maxWidth: 440, borderRadius: 20, pointerEvents: 'auto', maxHeight: '90dvh', overflowY: 'auto' }}
                                  >
                                    <div className="modal-header" style={{ padding: '1.15rem 1.4rem', background: '#FAFAFA', borderBottom: '1px solid var(--neutral-200)' }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                                        <div style={{ width: 38, height: 38, borderRadius: '50%', background: '#25D366', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                          <MessageCircle size={20} fill="#FFFFFF" />
                                        </div>
                                        <div>
                                          <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--primary-navy-950)', margin: 0 }}>
                                            WhatsApp — {whatsAppNurseMenuTarget.nurse.name}
                                          </h3>
                                          <div style={{ fontSize: '0.76rem', color: 'var(--neutral-500)', fontWeight: 600 }}>
                                            +91 {whatsAppNurseMenuTarget.phone10}
                                          </div>
                                        </div>
                                      </div>
                                      <button
                                        type="button"
                                        className="modal-close-btn"
                                        onClick={() => setWhatsAppNurseMenuTarget(null)}
                                      >
                                        <X size={18} />
                                      </button>
                                    </div>

                                    <div className="modal-body" style={{ padding: '1.25rem 1.4rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                                      {/* Option 1: Normal Chat */}
                                      <a
                                        href={`https://wa.me/91${whatsAppNurseMenuTarget.phone10}?text=${encodeURIComponent(
                                          whatsAppNurseMenuTarget.customChatText || `Hello ${whatsAppNurseMenuTarget.nurse.name}, contacting you from XpressNurse Admin Dispatch.`
                                        )}`}
                                        target="_blank"
                                        rel="noreferrer"
                                        onClick={() => setWhatsAppNurseMenuTarget(null)}
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: '0.85rem',
                                          padding: '0.9rem 1rem',
                                          borderRadius: 12,
                                          border: '1.5px solid #BBF7D0',
                                          background: '#F0FDF4',
                                          textDecoration: 'none',
                                          color: '#0F172A'
                                        }}
                                      >
                                        <div style={{ width: 36, height: 36, borderRadius: 10, background: '#25D366', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                          <MessageCircle size={18} />
                                        </div>
                                        <div style={{ flex: 1 }}>
                                          <div style={{ fontWeight: 800, fontSize: '0.92rem', color: '#14532D' }}>
                                            Chat on WhatsApp
                                          </div>
                                          <div style={{ fontSize: '0.76rem', color: '#166534' }}>
                                            Open regular dispatch chat with {whatsAppNurseMenuTarget.nurse.name}
                                          </div>
                                        </div>
                                        <ArrowRight size={16} style={{ color: '#16A34A' }} />
                                      </a>

                                      {/* Option 2: Share Login Pass / PIN */}
                                      <div style={{
                                        borderRadius: 12,
                                        border: '1.5px solid #BAE6FD',
                                        background: '#F0F9FF',
                                        padding: '0.9rem 1rem',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '0.65rem'
                                      }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                          <div style={{ width: 36, height: 36, borderRadius: 10, background: '#0284C7', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                            <KeyRound size={18} />
                                          </div>
                                          <div style={{ flex: 1 }}>
                                            <div style={{ fontWeight: 800, fontSize: '0.92rem', color: '#0C4A6E' }}>
                                              Share Login Pass / PIN on WhatsApp
                                            </div>
                                            <div style={{ fontSize: '0.76rem', color: '#0369A1' }}>
                                              Send portal login ID & PIN directly to their WhatsApp
                                            </div>
                                          </div>
                                        </div>

                                        {whatsAppNurseMenuTarget.pin ? (
                                          <>
                                            <div style={{
                                              background: '#FFFFFF',
                                              border: '1px solid #BAE6FD',
                                              borderRadius: 8,
                                              padding: '0.55rem 0.75rem',
                                              fontSize: '0.8rem',
                                              color: '#0F172A',
                                              display: 'flex',
                                              flexWrap: 'wrap',
                                              gap: '0.4rem',
                                              justifyContent: 'space-between',
                                              alignItems: 'center'
                                            }}>
                                              <span style={{ wordBreak: 'break-word' }}>Login ID: <strong>{whatsAppNurseMenuTarget.loginId}</strong></span>
                                              <span>PIN: <strong style={{ fontFamily: 'monospace', fontSize: '0.9rem', color: '#0284C7' }}>{whatsAppNurseMenuTarget.pin}</strong></span>
                                            </div>
                                            <a
                                              href={`https://wa.me/91${whatsAppNurseMenuTarget.phone10}?text=${encodeURIComponent(
                                                `Hello ${whatsAppNurseMenuTarget.nurse.name},\n\nYour Xpress Nurse Portal login details:\n• Portal: ${typeof window !== 'undefined' ? window.location.origin : 'https://xpressnurse.in'}/login?portal=nurse\n• Login ID: ${whatsAppNurseMenuTarget.loginId}\n• Password / PIN: ${whatsAppNurseMenuTarget.pin}\n\nPlease keep your login PIN confidential.`
                                              )}`}
                                              target="_blank"
                                              rel="noreferrer"
                                              onClick={() => {
                                                showToast(`Opened WhatsApp to share login PIN with ${whatsAppNurseMenuTarget.nurse.name}.`);
                                                setWhatsAppNurseMenuTarget(null);
                                              }}
                                              className="btn btn-primary btn-sm"
                                              style={{
                                                width: '100%',
                                                justifyContent: 'center',
                                                gap: '0.4rem',
                                                fontWeight: 700,
                                                borderRadius: 10,
                                                textDecoration: 'none'
                                              }}
                                            >
                                              <KeyRound size={14} />
                                              <span>Send Pass to {whatsAppNurseMenuTarget.nurse.name} on WhatsApp</span>
                                            </a>
                                          </>
                                        ) : (
                                          <div style={{ fontSize: '0.78rem', color: '#B45309', background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 8, padding: '0.55rem 0.75rem' }}>
                                            PIN is not available for this nurse record yet. Please set or view their PIN in System Users / Edit Nurse first.
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              )
                            }

                            {/* 3. CLOUDFLARE R2 BUCKET CONFIGURATION MODAL */}
                            {
                              isR2ConfigModalOpen && (
                                <div
                                  className="modal-overlay"
                                  onClick={() => setIsR2ConfigModalOpen(false)}
                                  style={{ zIndex: 999999, pointerEvents: 'auto' }}
                                >
                                  <div
                                    className="modal-box"
                                    onClick={(e) => e.stopPropagation()}
                                    style={{ maxWidth: 540, borderRadius: 20, pointerEvents: 'auto' }}
                                  >
                                    <div className="modal-header" style={{ padding: '1.25rem 1.5rem', background: '#FAFAFA', borderBottom: '1px solid var(--neutral-200)' }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                                        <div style={{ width: 38, height: 38, borderRadius: 10, background: '#EFF6FF', color: '#1D4ED8', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                          <Cloud size={20} />
                                        </div>
                                        <div>
                                          <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--primary-navy-950)', margin: 0 }}>
                                            Cloudflare R2 Bucket Settings
                                          </h3>
                                          <div style={{ fontSize: '0.76rem', color: 'var(--neutral-500)' }}>
                                            Prescriptions & Invoice Storage Configuration
                                          </div>
                                        </div>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => setIsR2ConfigModalOpen(false)}
                                        className="modal-close-btn"
                                        style={{ background: '#F1F5F9', border: 'none', borderRadius: '50%', width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                                      >
                                        <X size={16} />
                                      </button>
                                    </div>

                                    <form onSubmit={handleSaveR2ConfigSubmit} style={{ padding: '1.4rem' }}>
                                      <div style={{ marginBottom: '1rem' }}>
                                        <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>BUCKET NAME *</label>
                                        <input
                                          type="text"
                                          required
                                          value={r2ConfigForm.bucketName}
                                          onChange={(e) => setR2ConfigForm({ ...r2ConfigForm, bucketName: e.target.value })}
                                          className="form-control"
                                        />
                                      </div>

                                      <div style={{ marginBottom: '1rem' }}>
                                        <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>CLOUDFLARE ACCOUNT ID *</label>
                                        <input
                                          type="text"
                                          required
                                          value={r2ConfigForm.accountId}
                                          onChange={(e) => setR2ConfigForm({ ...r2ConfigForm, accountId: e.target.value })}
                                          className="form-control"
                                        />
                                      </div>

                                      <div style={{ marginBottom: '1rem' }}>
                                        <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>PUBLIC CDN DOMAIN (FOR PRESCRIPTION / INVOICE URLS) *</label>
                                        <input
                                          type="url"
                                          required
                                          value={r2ConfigForm.publicDomain}
                                          onChange={(e) => setR2ConfigForm({ ...r2ConfigForm, publicDomain: e.target.value })}
                                          className="form-control"
                                        />
                                      </div>

                                      <div style={{ marginBottom: '1.25rem' }}>
                                        <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>S3 COMPATIBLE ENDPOINT</label>
                                        <input
                                          type="url"
                                          value={r2ConfigForm.endpoint}
                                          onChange={(e) => setR2ConfigForm({ ...r2ConfigForm, endpoint: e.target.value })}
                                          className="form-control"
                                        />
                                      </div>

                                      <div style={{ marginBottom: '1.25rem' }}>
                                        <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>ACCESS KEY ID (API TOKEN KEY)</label>
                                        <input
                                          type="text"
                                          value={r2ConfigForm.accessKeyId || ''}
                                          onChange={(e) => setR2ConfigForm({ ...r2ConfigForm, accessKeyId: e.target.value })}
                                          className="form-control"
                                        />
                                      </div>

                                      <div style={{ marginBottom: '1.25rem' }}>
                                        <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>SECRET ACCESS KEY (API TOKEN SECRET)</label>
                                        <input
                                          type="password"
                                          value={r2ConfigForm.secretAccessKey || ''}
                                          onChange={(e) => setR2ConfigForm({ ...r2ConfigForm, secretAccessKey: e.target.value })}
                                          className="form-control"
                                        />
                                      </div>

                                      <div style={{ display: 'flex', gap: '0.65rem', justifyContent: 'flex-end' }}>
                                        <button type="button" onClick={() => setIsR2ConfigModalOpen(false)} className="btn btn-outline" style={{ borderRadius: 9999 }}>
                                          Cancel
                                        </button>
                                        <button type="submit" className="btn btn-primary" style={{ borderRadius: 9999, fontWeight: 700 }}>
                                          Save R2 Configuration
                                        </button>
                                      </div>
                                    </form>
                                  </div>
                                </div>
                              )
                            }

                            {/* 4. CLOUDFLARE DOCUMENT UPLOAD MODAL */}
                            {
                              isUploadModalOpen && (
                                <div
                                  className="modal-overlay"
                                  onClick={() => setIsUploadModalOpen(false)}
                                  style={{ zIndex: 999999, pointerEvents: 'auto' }}
                                >
                                  <div
                                    className="modal-box"
                                    onClick={(e) => e.stopPropagation()}
                                    style={{ maxWidth: 500, borderRadius: 20, pointerEvents: 'auto' }}
                                  >
                                    <div className="modal-header" style={{ padding: '1.25rem 1.5rem', background: '#FAFAFA', borderBottom: '1px solid var(--neutral-200)' }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                                        <div style={{ width: 38, height: 38, borderRadius: 10, background: '#F0FDF4', color: '#16A34A', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                          <UploadCloud size={20} />
                                        </div>
                                        <div>
                                          <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--primary-navy-950)', margin: 0 }}>
                                            Upload to Cloudflare R2
                                          </h3>
                                          <div style={{ fontSize: '0.76rem', color: 'var(--neutral-500)' }}>
                                            Add object to xpressnurse-storage bucket
                                          </div>
                                        </div>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => setIsUploadModalOpen(false)}
                                        className="modal-close-btn"
                                        style={{ background: '#F1F5F9', border: 'none', borderRadius: '50%', width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                                      >
                                        <X size={16} />
                                      </button>
                                    </div>

                                    <form onSubmit={handleUploadDocumentSubmit} style={{ padding: '1.4rem' }}>
                                      <div style={{ marginBottom: '1rem' }}>
                                        <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>STORAGE CATEGORY *</label>
                                        <select
                                          value={uploadForm.category}
                                          onChange={(e) => setUploadForm({ ...uploadForm, category: e.target.value as StorageCategory })}
                                          className="form-control"
                                        >
                                          <option value="prescriptions">Prescriptions (Patient Rx)</option>
                                          <option value="invoices">Invoices & Receipts</option>
                                          <option value="certificates">Nurse Registration Certificates</option>
                                          <option value="teleconsult-rx">Doctor Teleconsult Orders</option>
                                          <option value="lab-reports">Diagnostic & Lab Reports</option>
                                        </select>
                                      </div>

                                      <div style={{ marginBottom: '1rem' }}>
                                        <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>SELECT DOCUMENT *</label>
                                        <input
                                          type="file"
                                          accept=".pdf,image/png,image/jpeg,image/webp"
                                          required
                                          onChange={(e) => {
                                            const file = e.target.files?.[0];
                                            if (file) {
                                              const reader = new FileReader();
                                              reader.onload = () => {
                                                setUploadForm(prev => ({
                                                  ...prev,
                                                  fileDataUrl: reader.result as string,
                                                  fileSize: file.size,
                                                  fileType: file.type || 'application/pdf',
                                                  fileName: prev.fileName || file.name
                                                }));
                                              };
                                              reader.readAsDataURL(file);
                                            }
                                          }}
                                          className="form-control"
                                          style={{ padding: '0.4rem' }}
                                        />
                                      </div>

                                      <div style={{ marginBottom: '1rem' }}>
                                        <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>FILE NAME *</label>
                                        <input
                                          type="text"
                                          required
                                          placeholder="e.g. Rx_PatientName_Procedure.pdf"
                                          value={uploadForm.fileName}
                                          onChange={(e) => setUploadForm({ ...uploadForm, fileName: e.target.value })}
                                          className="form-control"
                                        />
                                      </div>

                                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '1rem' }}>
                                        <div>
                                          <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>PATIENT NAME</label>
                                          <input
                                            type="text"
                                            placeholder="Patient Name"
                                            value={uploadForm.patientName}
                                            onChange={(e) => setUploadForm({ ...uploadForm, patientName: e.target.value })}
                                            className="form-control"
                                          />
                                        </div>
                                        <div>
                                          <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>BOOKING REF ID</label>
                                          <input
                                            type="text"
                                            placeholder="e.g. BK-1042"
                                            value={uploadForm.bookingId}
                                            onChange={(e) => setUploadForm({ ...uploadForm, bookingId: e.target.value })}
                                            className="form-control"
                                          />
                                        </div>
                                      </div>

                                      <div style={{ marginBottom: '1.25rem' }}>
                                        <label className="form-label" style={{ fontSize: '0.78rem', fontWeight: 700 }}>DESCRIPTION / NOTES</label>
                                        <textarea
                                          rows={2}
                                          placeholder="Clinical notes or description"
                                          value={uploadForm.description}
                                          onChange={(e) => setUploadForm({ ...uploadForm, description: e.target.value })}
                                          className="form-control"
                                        />
                                      </div>

                                      <div style={{ display: 'flex', gap: '0.65rem', justifyContent: 'flex-end' }}>
                                        <button type="button" onClick={() => setIsUploadModalOpen(false)} className="btn btn-outline" style={{ borderRadius: 9999 }}>
                                          Cancel
                                        </button>
                                        <button type="submit" className="btn btn-danger" style={{ borderRadius: 9999, fontWeight: 700 }}>
                                          Upload to R2 Bucket
                                        </button>
                                      </div>
                                    </form>
                                  </div>
                                </div>
                              )
                            }

                            {/* ADMIN IN-APP CERTIFICATE VIEWER MODAL */}
                            {
  adminCertModalOpen && adminCertModalNurse && (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 99999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
      <div style={{ background: '#FFFFFF', borderRadius: 16, width: '100%', maxWidth: 780, maxHeight: '92vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)' }}>
        <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid #E2E8F0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: '#EFF6FF', color: '#0284C7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Shield size={18} />
            </div>
            <div>
              <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                Clinical Registration Certificate — {adminCertModalNurse.name}
              </h3>
              <div style={{ fontSize: '0.78rem', color: '#64748B' }}>
                {adminCertModalNurse.qualification} • Station: {adminCertModalNurse.serviceArea} • Phone: {adminCertModalNurse.phone}
                {adminCertModalNurse.currentlyWorkingAt ? ` • 🏥 ${adminCertModalNurse.currentlyWorkingAt}` : ''}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <button
              type="button"
              onClick={() => setIsEditingNurseCert(!isEditingNurseCert)}
              className="btn btn-sm"
              style={{
                background: isEditingNurseCert ? '#0284C7' : '#EFF6FF',
                color: isEditingNurseCert ? '#FFFFFF' : '#0284C7',
                border: '1px solid #BAE6FD',
                fontWeight: 750,
                borderRadius: 8,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem'
              }}
            >
              <Edit2 size={13} />
              <span>{isEditingNurseCert ? 'Hide Edit Panel' : 'Edit Certificate'}</span>
            </button>
            <button
              type="button"
              onClick={() => setAdminCertModalOpen(false)}
              style={{ background: '#F1F5F9', border: 'none', borderRadius: '50%', width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* CERTIFICATE EDIT / REPLACE PANEL */}
        {isEditingNurseCert && (
          <div style={{ padding: '1.25rem 1.5rem', background: '#F0F9FF', borderBottom: '1.5px solid #BAE6FD' }}>
            <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0369A1', marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Edit2 size={15} />
              <span>Edit / Replace Nurse Certificate Document</span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '0.75rem', alignItems: 'center', marginBottom: '0.75rem' }}>
              <div>
                <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#1E293B', display: 'block', marginBottom: '0.25rem' }}>
                  Certificate URL (or upload a file on the right):
                </label>
                <input
                  type="text"
                  placeholder="https://... or data:image/... or data:application/pdf;..."
                  value={certUrlInput}
                  onChange={(e) => setCertUrlInput(e.target.value)}
                  className="form-control"
                  style={{ fontSize: '0.84rem' }}
                />
              </div>

              <div>
                <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#1E293B', display: 'block', marginBottom: '0.25rem' }}>
                  Upload New File:
                </label>
                <label style={{ cursor: isUploadingNurseCert ? 'not-allowed' : 'pointer', margin: 0 }}>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    disabled={isUploadingNurseCert}
                    style={{ display: 'none' }}
                    onChange={async (e) => {
                      if (e.target.files && e.target.files[0]) {
                        const file = e.target.files[0];
                        setIsUploadingNurseCert(true);
                        try {
                          const dataUrl = await new Promise<string>((resolve) => {
                            const reader = new FileReader();
                            reader.onload = () => resolve(reader.result as string);
                            reader.onerror = () => resolve('');
                            reader.readAsDataURL(file);
                          });
                          if (dataUrl) {
                            const uploadRes = await uploadToCloudflareStorage({
                              fileName: file.name,
                              category: 'certificates',
                              contentType: file.type,
                              sizeBytes: file.size,
                              dataUrl
                            });
                            const savedUrl = uploadRes.publicUrl || dataUrl;
                            setCertUrlInput(savedUrl);
                            showToast('File uploaded! Click "Save Certificate" to persist.');
                          }
                        } catch {
                          showToast('Failed to upload file.', 'error');
                        } finally {
                          setIsUploadingNurseCert(false);
                        }
                      }
                    }}
                  />
                  <span className="btn btn-sm btn-primary" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontWeight: 700, padding: '0.55rem 0.9rem' }}>
                    <UploadCloud size={14} />
                    <span>{isUploadingNurseCert ? 'Uploading...' : 'Choose File'}</span>
                  </span>
                </label>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap' }}>
              {adminCertModalNurse.certificateUrl && (
                <button
                  type="button"
                  onClick={async () => {
                    if (!confirm(`Are you sure you want to remove the certificate document for ${adminCertModalNurse.name}?`)) return;
                    await onUpdateNurseRecord?.(adminCertModalNurse.id, { certificateUrl: '', certificateVerified: false });
                    try {
                      await dbUpdateNurseById(adminCertModalNurse.id, { certificateUrl: '', certificateVerified: false });
                    } catch { }
                    setAdminCertModalNurse({ ...adminCertModalNurse, certificateUrl: undefined, certificateVerified: false });
                    setCertUrlInput('');
                    showToast(`Certificate removed for ${adminCertModalNurse.name}.`);
                  }}
                  className="btn btn-sm btn-outline"
                  style={{ color: '#E11D48', borderColor: '#FECDD3', background: '#FFF1F2', fontWeight: 700 }}
                >
                  Remove Document
                </button>
              )}

              <button
                type="button"
                onClick={async () => {
                  const trimmed = certUrlInput.trim();
                  if (!trimmed) {
                    showToast('Please enter a valid certificate URL or choose a file first.', 'error');
                    return;
                  }
                  await onUpdateNurseRecord?.(adminCertModalNurse.id, { certificateUrl: trimmed, certificateVerified: true, status: 'Active' });
                  try {
                    await dbUpdateNurseById(adminCertModalNurse.id, { certificateUrl: trimmed, certificateVerified: true, status: 'Active' });
                  } catch { }
                  setAdminCertModalNurse({ ...adminCertModalNurse, certificateUrl: trimmed, certificateVerified: true, status: 'Active' });
                  setIsEditingNurseCert(false);
                  showToast(`Certificate for ${adminCertModalNurse.name} saved and verified! Nurse account is now active.`);
                }}
                className="btn btn-sm btn-primary"
                style={{ background: '#16A34A', borderColor: '#16A34A', fontWeight: 750 }}
              >
                ✓ Save & Apply Certificate
              </button>

              <button
                type="button"
                onClick={() => setIsEditingNurseCert(false)}
                className="btn btn-sm btn-outline"
                style={{ fontWeight: 700 }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        <div style={{ padding: '1.5rem', background: '#0F172A', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 400 }}>
          {adminCertModalNurse.certificateUrl ? (
            adminCertModalNurse.certificateUrl.startsWith('data:application/pdf') || adminCertModalNurse.certificateUrl.toLowerCase().split('?')[0].endsWith('.pdf') ? (
              <iframe
                src={getSafeBlobUrl(adminCertModalNurse.certificateUrl)}
                style={{ width: '100%', height: '65vh', border: 'none', borderRadius: 8, background: '#FFFFFF' }}
                title="Nurse PDF Certificate"
              />
            ) : (
              <img
                src={adminCertModalNurse.certificateUrl}
                alt="Nurse Certificate"
                style={{ maxWidth: '100%', maxHeight: '68vh', objectFit: 'contain', borderRadius: 8, boxShadow: '0 10px 25px rgba(0,0,0,0.5)' }}
                onError={(e) => {
                  (e.target as HTMLImageElement).style.display = 'none';
                  const parent = (e.target as HTMLImageElement).parentElement;
                  if (parent) {
                    const iframe = document.createElement('iframe');
                    iframe.src = adminCertModalNurse.certificateUrl || '';
                    iframe.style.width = '100%';
                    iframe.style.height = '65vh';
                    iframe.style.border = 'none';
                    iframe.style.borderRadius = '8px';
                    iframe.style.background = '#FFFFFF';
                    parent.appendChild(iframe);
                  }
                }}
              />
            )
          ) : (
            <div style={{ color: '#FFFFFF', textAlign: 'center', padding: '3rem 1.5rem' }}>
              <div style={{ width: 50, height: 50, borderRadius: '50%', background: 'rgba(255,255,255,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1rem auto', color: '#94A3B8' }}>
                <FileText size={24} />
              </div>
              <h4 style={{ margin: '0 0 0.5rem 0', color: '#F8FAFC', fontSize: '1.05rem' }}>No Certificate Document Available</h4>
              <p style={{ color: '#94A3B8', fontSize: '0.84rem', maxWidth: 420, margin: '0 auto 1.25rem auto' }}>
                This nurse profile currently has no verification certificate attached. You can upload or link one right now.
              </p>
              <button
                type="button"
                onClick={() => setIsEditingNurseCert(true)}
                className="btn btn-sm btn-primary"
                style={{ fontWeight: 750 }}
              >
                + Add / Upload Certificate Now
              </button>
            </div>
          )}
        </div>

        <div style={{ padding: '1rem 1.5rem', borderTop: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', background: '#F8FAFC' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            {adminCertModalNurse.certificateVerified ? (
              <span className="status-pill success" style={{ fontSize: '0.75rem', padding: '3px 9px' }}>✓ Verified Registered RN</span>
            ) : (
              <span className="status-pill warning" style={{ fontSize: '0.75rem', padding: '3px 9px' }}>Pending Admin Review</span>
            )}
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setIsEditingNurseCert(!isEditingNurseCert)}
              className="btn btn-sm btn-outline"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontWeight: 700 }}
            >
              <Edit2 size={14} />
              <span>{isEditingNurseCert ? 'Close Editor' : 'Edit Certificate'}</span>
            </button>

            {adminCertModalNurse.certificateUrl && (
              <button
                type="button"
                onClick={() => {
                  const safeUrl = getSafeBlobUrl(adminCertModalNurse.certificateUrl!);
                  window.open(safeUrl, '_blank');
                }}
                className="btn btn-outline btn-sm"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontWeight: 700 }}
              >
                <ExternalLink size={14} />
                <span>Open in New Tab</span>
              </button>
            )}

            {!adminCertModalNurse.certificateVerified && (
              <button
                type="button"
                onClick={async () => {
                  await onUpdateNurseRecord?.(adminCertModalNurse.id, { certificateVerified: true, status: 'Active' });
                  try {
                    await dbUpdateNurseById(adminCertModalNurse.id, { certificateVerified: true, status: 'Active' });
                  } catch { }
                  setAdminCertModalNurse({ ...adminCertModalNurse, certificateVerified: true, status: 'Active' });
                  showToast(`Nurse ${adminCertModalNurse.name} certificate verified and approved!`);
                  setAdminCertModalOpen(false);
                }}
                className="btn btn-primary btn-sm"
                style={{ background: '#16A34A', borderColor: '#16A34A', fontWeight: 700 }}
              >
                ✓ Verify & Approve Nurse
              </button>
            )}

            <button
              type="button"
              onClick={() => setAdminCertModalOpen(false)}
              className="btn btn-outline btn-sm"
              style={{ fontWeight: 700 }}
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

{/* ========================================================================= */ }
{/* IN-APP PERMANENT DELETION CONFIRMATION MODAL                              */ }
{/* 100% Reliable in all browsers; never blocked by popup/dialog blockers     */ }
{/* ========================================================================= */ }
{
  deleteConfirmTarget && (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-confirm-title"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999999,
        backgroundColor: 'rgba(15, 23, 42, 0.72)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1.25rem'
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isDeletingTarget) {
          setDeleteConfirmTarget(null);
        }
      }}
    >
      <div
        style={{
          background: '#FFFFFF',
          borderRadius: '16px',
          maxWidth: '480px',
          width: '100%',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
          border: '1px solid #FECDD3',
          overflow: 'hidden'
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '1.25rem 1.5rem',
            borderBottom: '1px solid #FEE2E2',
            background: '#FFF1F2',
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem'
          }}
        >
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '10px',
              background: '#FFE4E6',
              color: '#E11D48',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            <Trash2 size={22} />
          </div>
          <div style={{ flex: 1 }}>
            <h3 id="delete-confirm-title" style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: '#9F1239' }}>
              Confirm Permanent Delete
            </h3>
            <span style={{ fontSize: '0.75rem', color: '#BE123C', fontWeight: 600 }}>
              Supabase Live Database Record
            </span>
          </div>
          <button
            type="button"
            disabled={isDeletingTarget}
            onClick={() => setDeleteConfirmTarget(null)}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#9F1239',
              cursor: isDeletingTarget ? 'not-allowed' : 'pointer',
              padding: '4px',
              borderRadius: '6px',
              display: 'flex',
              alignItems: 'center'
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: '1.5rem' }}>
          <p style={{ margin: '0 0 1rem', fontSize: '0.92rem', color: '#334155', lineHeight: 1.5 }}>
            Are you sure you want to permanently delete this <strong>{deleteConfirmTarget.itemType}</strong> from Supabase?
          </p>

          <div
            style={{
              background: '#F8FAFC',
              border: '1px solid #E2E8F0',
              borderRadius: '10px',
              padding: '0.9rem 1.1rem',
              marginBottom: '1rem'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.35rem' }}>
              <span
                style={{
                  fontSize: '0.7rem',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  padding: '2px 8px',
                  borderRadius: '4px',
                  background: '#E2E8F0',
                  color: '#475569'
                }}
              >
                {deleteConfirmTarget.itemType}
              </span>
              <strong style={{ fontSize: '0.95rem', color: '#0F172A' }}>
                {deleteConfirmTarget.itemTitle}
              </strong>
            </div>
            {deleteConfirmTarget.itemDetails && (
              <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748B', lineHeight: 1.4 }}>
                {deleteConfirmTarget.itemDetails}
              </p>
            )}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              fontSize: '0.78rem',
              color: '#B91C1C',
              background: '#FEF2F2',
              padding: '0.6rem 0.85rem',
              borderRadius: '8px'
            }}
          >
            <AlertCircle size={15} style={{ flexShrink: 0 }} />
            <span>This deletion is immediate, syncs in real-time, and cannot be undone.</span>
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '1rem 1.5rem',
            borderTop: '1px solid #E2E8F0',
            background: '#FAFAFA',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: '0.75rem'
          }}
        >
          <button
            type="button"
            disabled={isDeletingTarget}
            onClick={() => setDeleteConfirmTarget(null)}
            className="btn btn-outline btn-sm"
            style={{
              padding: '0.5rem 1.1rem',
              fontWeight: 600,
              fontSize: '0.85rem',
              cursor: isDeletingTarget ? 'not-allowed' : 'pointer'
            }}
          >
            Cancel
          </button>

          <button
            type="button"
            disabled={isDeletingTarget}
            onClick={async () => {
              if (!deleteConfirmTarget) return;
              setIsDeletingTarget(true);
              try {
                await deleteConfirmTarget.onConfirm();
              } catch (err: any) {
                console.error('[Delete Error]:', err);
                showToast(`Error deleting ${deleteConfirmTarget.itemType}: ${err?.message || 'Check database'}`, 'error');
              } finally {
                setIsDeletingTarget(false);
                setDeleteConfirmTarget(null);
              }
            }}
            className="btn btn-sm"
            style={{
              padding: '0.5rem 1.3rem',
              fontWeight: 700,
              fontSize: '0.85rem',
              color: '#FFFFFF',
              background: '#E11D48',
              borderColor: '#E11D48',
              cursor: isDeletingTarget ? 'not-allowed' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              boxShadow: '0 4px 12px rgba(225, 29, 72, 0.3)'
            }}
          >
            {isDeletingTarget ? (
              <>
                <RefreshCw size={14} className="spin-slow" />
                <span>Deleting from Supabase...</span>
              </>
            ) : (
              <>
                <Trash2 size={14} />
                <span>Yes, Permanently Delete</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}

    </div >
  );
};
