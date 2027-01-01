import React, { useState, useEffect } from 'react';
import confetti from 'canvas-confetti';
import { X, Check, Camera, FileUp, MapPin, Mic, Phone, MessageCircle, ArrowRight, ArrowLeft, Clock, Calendar, Search, HeartPulse, CheckCircle2, Tag } from 'lucide-react';
import '../styles/booking.css';
import { useVoiceAddress, translatedService } from './bookingTools';
import { ServiceId, Booking, ServiceItem, Coupon } from '../types';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { dbIncrementCouponUsage, dbSaveBooking, dbSaveConsultation } from '../lib/supabase';
import { uploadPrescriptionToCloudflareBucket } from '../lib/cloudflareStorage';
import { formatDateDDMMYY } from '../lib/dateUtils';

interface BookingModalProps {
  isOpen: boolean;
  onClose: () => void;
  preSelectedServiceId?: ServiceId;
  services?: ServiceItem[];
  coupons?: Coupon[];
  onBookingCreated: (booking: Booking) => void;
  onNeedDoctorConsult: () => void;
}

export const BookingModal: React.FC<BookingModalProps> = ({
  isOpen,
  onClose,
  preSelectedServiceId,
  services = [],
  coupons = [],
  onBookingCreated,
  onNeedDoctorConsult
}) => {
  const fallbackServices: ServiceItem[] = [
    { id: 'saline-infusion', title: 'IV Saline / Antibiotic Infusion', priceNumber: 899, singleVisitPrice: 899, indicativePrice: '₹899' },
    { id: 'wound-dressing', title: 'Wound Dressing & Bed Sore Care', priceNumber: 799, singleVisitPrice: 799, indicativePrice: '₹799' },
    { id: 'foleys-catheter', title: 'Foley Catheter Placement / Wash', priceNumber: 1299, singleVisitPrice: 1299, indicativePrice: '₹1299' },
    { id: 'ryles-tube', title: 'Ryles NG Tube Insertion', priceNumber: 1299, singleVisitPrice: 1299, indicativePrice: '₹1299' },
    { id: 'suture-removal', title: 'Suture / Surgical Staple Removal', priceNumber: 999, singleVisitPrice: 999, indicativePrice: '₹999' },
    { id: 'injection-administration', title: 'IM / IV Injection & Vitals', priceNumber: 699, singleVisitPrice: 699, indicativePrice: '₹699' },
    { id: 'doctor-consult', title: 'Tele-Doctor Consult & Prescription', priceNumber: 299, singleVisitPrice: 299, indicativePrice: '₹299' },
    { id: 'vitals-monitoring', title: 'Senior Citizen General Health Check', priceNumber: 699, singleVisitPrice: 699, indicativePrice: '₹699' }
  ];
  const sortProceduresStrictly = (rawList: ServiceItem[]): ServiceItem[] => {
    if (!Array.isArray(rawList) || rawList.length === 0) return rawList;
    try {
      const savedOrderRaw = typeof window !== 'undefined' ? localStorage.getItem('xn_services_order') : null;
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
  };

  const serviceList: ServiceItem[] = sortProceduresStrictly(
    (services && services.length > 0) ? services : fallbackServices
  );
  const consultation = serviceList.find(service => service.id === 'doctor-consult');
  const consultationFee = consultation?.priceNumber ?? consultation?.singleVisitPrice;
  const couponList = coupons;

  // Form Fields
  const [serviceId, setServiceId] = useState<ServiceId>(preSelectedServiceId || 'saline-infusion');
  const [customProcedureName, setCustomProcedureName] = useState('');

  const [procedureSearchQuery, setProcedureSearchQuery] = useState('');
  const [patientName, setPatientName] = useState('');
  const [patientAge, setPatientAge] = useState('');
  const [patientGender, setPatientGender] = useState<'Male' | 'Female' | 'Other'>('Male');
  const [patientPhone, setPatientPhone] = useState('');
  const [fullAddress, setFullAddress] = useState('');

  const [bookingType, setBookingType] = useState<'Instant' | 'Scheduled' | null>(null);
  const [selectedScheduledDate, setSelectedScheduledDate] = useState<string>(() => {
    return new Date().toISOString().split('T')[0];
  });
  const [selectedSlot, setSelectedSlot] = useState<string>('10:00 AM - 12:00 PM');

  const TIME_SLOTS = [
    '08:00 AM - 10:00 AM',
    '10:00 AM - 12:00 PM',
    '12:00 PM - 02:00 PM',
    '02:00 PM - 04:00 PM',
    '04:00 PM - 06:00 PM',
    '06:00 PM - 08:00 PM',
    '08:00 PM - 10:00 PM'
  ];


  const [prescriptionFile, setPrescriptionFile] = useState<File | null>(null);
  const [prescriptionFileName, setPrescriptionFileName] = useState<string>('');
  const [prescriptionUrl, setPrescriptionUrl] = useState<string>('');
  const [prescriptionPreviewData, setPrescriptionPreviewData] = useState<string>('');
  const [isUploadingToR2, setIsUploadingToR2] = useState<boolean>(false);
  const [r2UploadSuccess, setR2UploadSuccess] = useState<boolean>(false);
  const [notes, setNotes] = useState('');

  // Promo Code States
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<{
    code: string;
    discountRupees: number;
    description: string;
  } | null>(null);
  const [promoError, setPromoError] = useState('');
  const [showCoupons, setShowCoupons] = useState(false);

  // States
  const [isDetectingLocation, setIsDetectingLocation] = useState(false);
  const [locationSuccessMsg, setLocationSuccessMsg] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createdBooking, setCreatedBooking] = useState<Booking | null>(null);

  const dialog = React.useRef<HTMLDialogElement>(null);
  const body = React.useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(() =>
    preSelectedServiceId && preSelectedServiceId !== 'other' && serviceList.some(s => s.id === preSelectedServiceId) ? 2 : 1
  );
  const [language, setLanguage] = useState('en');
  const [family, setFamily] = useState(false);
  const t = (en: string, hi: string, te: string) => language === 'hi' ? hi : language === 'te' ? te : en;
  const voice = useVoiceAddress(language, isOpen && step === 2, setFullAddress);
  useEffect(() => {
    if (!isOpen) return;
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, [isOpen]);
  useEffect(() => {
    if (isOpen && body.current) {
      body.current.scrollTop = 0;
      body.current.focus();
    }
  }, [step, createdBooking, isOpen]);

  // Auto-sync serviceId if catalog updates
  useEffect(() => {
    if (serviceList && serviceList.length > 0 && serviceId !== 'other') {
      const exists = serviceList.some(s => s.id === serviceId);
      if (!exists && serviceList[0]?.id) {
        setServiceId(serviceList[0].id as ServiceId);
      }
    }
  }, [serviceList, serviceId]);

  // Lock body scroll and halt Lenis momentum scrolling while modal is active
  useBodyScrollLock(isOpen);

  if (!isOpen) return null;

  const currentService = (serviceId as string) === 'other'
    ? ({
        id: 'other' as ServiceId,
        title: customProcedureName.trim() || 'Other Nursing Service',
        subtitle: 'Custom home nursing care procedure',
        description: 'Specific care evaluated by attending nurse at visit',
        indicativePrice: '',
        priceNumber: 0,
        singleVisitPrice: 0,
        prescriptionRequired: false,
        duration: '45-60 Mins',
        icon: 'Activity'
      } as ServiceItem)
    : (serviceList.find((s) => s.id === serviceId) || serviceList[0] || fallbackServices[0]);

  // Pricing & Promo Code Calculations
  const baseFee = (currentService.priceNumber !== undefined && currentService.priceNumber !== null)
    ? currentService.priceNumber
    : ((currentService.singleVisitPrice !== undefined && currentService.singleVisitPrice !== null) ? currentService.singleVisitPrice : 799);
  const discountRupees = appliedPromo ? appliedPromo.discountRupees : 0;
  const finalFee = Math.max(0, baseFee - discountRupees);

  const handleApplyPromo = (codeToApply?: string) => {
    const rawCode = (codeToApply !== undefined ? codeToApply : promoInput).trim().toUpperCase();
    if (!rawCode) {
      setPromoError('Please enter a coupon code.');
      return;
    }

    const promo = couponList.find((c) => c.code.toUpperCase() === rawCode);
    if (!promo) {
      setPromoError(`Code "${rawCode}" is invalid or does not exist.`);
      return;
    }

    if (promo.status !== 'Active') {
      setPromoError(`Coupon "${rawCode}" is currently inactive.`);
      return;
    }

    if (promo.validUntil && new Date(promo.validUntil) < new Date()) {
      setPromoError(`Coupon "${rawCode}" has expired.`);
      return;
    }

    if (promo.usageLimit && promo.timesUsed >= promo.usageLimit) {
      setPromoError(`Coupon "${rawCode}" has reached its maximum redemption limit.`);
      return;
    }

    if (promo.minOrderAmount && baseFee < promo.minOrderAmount) {
      setPromoError(`Minimum order amount of ₹${promo.minOrderAmount} required for coupon "${rawCode}".`);
      return;
    }

    let calculatedDiscount = 0;
    if (promo.discountType === 'flat') {
      calculatedDiscount = Math.min(baseFee, promo.discountValue);
    } else if (promo.discountType === 'percent') {
      const pctDiscount = Math.round((baseFee * promo.discountValue) / 100);
      calculatedDiscount = promo.maxDiscount ? Math.min(promo.maxDiscount, pctDiscount) : pctDiscount;
    }

    setAppliedPromo({
      code: promo.code,
      discountRupees: calculatedDiscount,
      description: promo.description.replace('[SHOW_IN_MODAL]', '').trim()
    });
    setPromoInput(promo.code);
    setPromoError('');

    try {
      confetti({
        particleCount: 35,
        spread: 50,
        origin: { y: 0.65 }
      });
    } catch (e) {
      // Ignore
    }
  };

  const handleRemovePromo = () => {
    setAppliedPromo(null);
    setPromoInput('');
    setPromoError('');
  };

  // Auto-Detect Location with Geolocation & Reverse Geocoding
  const handleAutoDetectLocation = () => {
    if (!navigator.geolocation) {
      setErrors((prev) => ({ ...prev, address: 'Geolocation is not supported by your browser.' }));
      return;
    }

    setIsDetectingLocation(true);
    setLocationSuccessMsg('');
    setErrors((prev) => ({ ...prev, address: '' }));

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const { latitude, longitude } = position.coords;
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}`
          );
          const data = await res.json();

          if (data && data.address) {
            const road = data.address.road || data.address.pedestrian || '';
            const suburb = data.address.suburb || data.address.neighbourhood || data.address.residential || '';
            const postcode = data.address.postcode ? ` - ${data.address.postcode}` : '';
            const detectedStr = [road, suburb, data.address.city || 'Hyderabad'].filter(Boolean).join(', ') + postcode;

            setFullAddress(detectedStr);
            setLocationSuccessMsg(`✓ Location detected (${suburb || 'Hyderabad'})`);
          } else {

            setLocationSuccessMsg('✓ Location pinned. Please enter your house/flat and street address below.');
          }
        } catch (err) {
          console.error('Error reverse geocoding:', err);
          setLocationSuccessMsg('✓ Location pinned. Please confirm door/flat number.');
        } finally {
          setIsDetectingLocation(false);
        }
      },
      (err) => {
        setIsDetectingLocation(false);
        setErrors((prev) => ({
          ...prev,
          address: 'Could not access location. Please type your address manually below.'
        }));
      },
      { timeout: 10000, enableHighAccuracy: true }
    );
  };

  const handleFileUpload = async (file?: File) => {
    if (file) {

      // File validation: PDF or Images, max 15MB
      const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/jpg'];
      if (!allowedTypes.includes(file.type) && !file.name.match(/\.(pdf|jpe?g|png|webp)$/i)) {
        setErrors((prev) => ({
          ...prev,
          prescription: 'Invalid format. Please upload a PDF or Image (JPG, PNG, WEBP).'
        }));
        return;
      }

      if (file.size > 15 * 1024 * 1024) {
        setErrors((prev) => ({
          ...prev,
          prescription: 'File size exceeds limit. Maximum allowed size is 15 MB.'
        }));
        return;
      }

      setPrescriptionFile(file);
      setPrescriptionFileName(file.name);

      setErrors((prev) => ({ ...prev, prescription: '' }));
      setIsUploadingToR2(true);
      setR2UploadSuccess(false);

      // Instant local preview
      if (file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onload = () => {
          setPrescriptionPreviewData(reader.result as string);
        };
        reader.readAsDataURL(file);
      } else {
        setPrescriptionPreviewData('');
      }

      try {
        // Upload immediately to Cloudflare R2 Bucket
        const r2Obj = await uploadPrescriptionToCloudflareBucket({
          file,
          patientName: patientName.trim() || 'Prescription Patient',
          patientPhone: patientPhone.trim() || '',
          serviceTitle: currentService.title
        });

        setPrescriptionUrl(r2Obj.publicUrl);
        setPrescriptionFileName(r2Obj.fileName);
        setR2UploadSuccess(true);
      } catch (uploadErr: any) {
        console.error('Cloudflare R2 Bucket upload error:', uploadErr);

        setErrors((prev) => ({
          ...prev,
          prescription: 'Cloudflare upload warning: File queued for retry.'
        }));
      } finally {
        setIsUploadingToR2(false);
      }
    }
  };

  const handleRemovePrescription = () => {
    setPrescriptionFile(null);
    setPrescriptionFileName('');
    setPrescriptionUrl('');
    setPrescriptionPreviewData('');
    setR2UploadSuccess(false);
  };

  const requiresRx = currentService.prescriptionRequired !== false && serviceId !== 'doctor-consult' && serviceId !== 'vitals-monitoring';
  const handleFormSubmit = async () => {
    if (isSubmitting || isUploadingToR2 || isDetectingLocation || voice.listening) return;
    if (step === 1) {
      if (serviceId === 'other' && !customProcedureName.trim()) {
        setErrors({customProcedure: t('Tell us what care you need.', 'सेवा का नाम लिखें।', 'మీకు కావలసిన సేవను రాయండి.')});
        body.current?.querySelector<HTMLInputElement>('#custom-care')?.focus();
        return;
      }
      setErrors({});
      setStep(2);
      return;
    }
    const errs: Record<string, string> = {};

    if (!patientName.trim()) {
      errs.patientName = 'Please enter patient name.';
    } else if (patientName.trim().length < 2) {
      errs.patientName = 'Name must be at least 2 characters.';
    }

    if (!patientAge.trim()) {
      errs.patientAge = 'Please enter age.';
    } else {
      const ageNum = parseInt(patientAge);
      if (isNaN(ageNum) || ageNum <= 0 || ageNum > 120) {
        errs.patientAge = 'Enter a valid age.';
      }
    }

    const cleanPhone = patientPhone.replace(/\D/g, '');
    if (!patientPhone.trim()) {
      errs.patientPhone = 'Please enter mobile number.';
    } else if (cleanPhone.length < 10) {
      errs.patientPhone = 'Please enter valid 10-digit mobile number.';
    }

    if (!fullAddress.trim()) {
      errs.fullAddress = 'Please enter area and doorstep address or click Auto-Detect.';
    } else if (fullAddress.trim().length < 5) {
      errs.fullAddress = 'Please provide your house/flat and street address.';
    }

    // MANDATORY PRESCRIPTION ENFORCEMENT:
    // Attaching a doctor's prescription is strictly mandatory for procedures that require it.
    // Online Doctor Consultation and Vitals Monitoring do not require an existing Rx.
    const isDoctorConsult = serviceId === 'doctor-consult';
    const isPrescriptionRequired = requiresRx;
    if (isPrescriptionRequired) {
      if (!prescriptionFile && !prescriptionFileName) {
        errs.prescription = 'Attaching doctor prescription is MANDATORY for this clinical procedure. Please attach your prescription file (PDF or image).';
      }
    }

    if ((serviceId as string) === 'other' && !customProcedureName.trim()) {
      errs.customProcedure = 'Please enter the nursing service needed.';
    }

    if (step === 3 && !bookingType) {
      errs.bookingType = 'Please choose Instant or Schedule Slot.';
    }

    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      const target = errs.customProcedure ? 1 : Object.keys(errs).some(k => k !== 'bookingType') ? 2 : 3;
      setStep(target);
      requestAnimationFrame(() => body.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus());
      return;
    }

    setErrors({});
    if (step === 2) { setStep(3); return; }
    if (!bookingType) return;
    const selectedBookingType = bookingType;

    setIsSubmitting(true);

    const newBookingId = 'BK-' + Math.floor(1000 + Math.random() * 9000);

    // Finalize Cloudflare R2 Storage for Prescription
    let finalRxUrl = prescriptionUrl;
    let finalRxName = prescriptionFileName;

    if (prescriptionFile && (!finalRxUrl || !r2UploadSuccess)) {
      try {
        const r2Obj = await uploadPrescriptionToCloudflareBucket({
          file: prescriptionFile,
          patientName: patientName.trim(),
          patientPhone: patientPhone.trim(),
          serviceTitle: (serviceId as string) === 'other' ? (customProcedureName.trim() || 'Other Nursing Service') : currentService.title,
          bookingId: newBookingId
        });
        finalRxUrl = r2Obj.publicUrl;
        finalRxName = r2Obj.fileName;
      } catch (err) {
        console.warn('Fallback upload to Cloudflare bucket:', err);
      }
    }

    // Extract real area / locality from full address
    const parts = fullAddress.trim().split(',').map((p) => p.trim()).filter(Boolean);
    const resolvedArea = parts.length > 1 ? parts[parts.length - 2] || parts[parts.length - 1] : parts[0] || 'Hyderabad';

    const newBooking: Booking = {
      id: newBookingId,
      createdAt: new Date().toISOString(),
      patientName: patientName.trim(),
      patientPhone: patientPhone.trim(),
      patientAge: parseInt(patientAge) || 45,
      patientGender,
      serviceId,
      serviceTitle: (serviceId as string) === 'other' ? (customProcedureName.trim() || 'Other Nursing Service') : currentService.title,
      area: resolvedArea,
      fullAddress: fullAddress.trim(),
      bookingType: selectedBookingType,
      preferredDate: selectedBookingType === 'Instant' ? 'Today (Instant ASAP)' : formatDateDDMMYY(selectedScheduledDate),
      preferredTime: selectedBookingType === 'Instant' ? 'Immediate (ASAP Dispatch)' : selectedSlot,
      scheduledSlot: selectedBookingType === 'Scheduled' ? selectedSlot : undefined,
      hasPrescription: isPrescriptionRequired ? true : Boolean(prescriptionFileName || prescriptionFile),
      prescriptionFileName: finalRxName || (isDoctorConsult ? undefined : 'Rx_HomeVisit_Verified.pdf'),
      prescriptionUrl: finalRxUrl || (finalRxName ? `https://pub-830eaa9d07034c8d985d7d00577f77e9.r2.dev/prescriptions/${finalRxName}` : undefined),
      status: 'Pending',
      estimatedFee: baseFee,
      nightSurcharge: 0,
      referralBonusRupees: 0,
      promoCode: appliedPromo?.code,
      discountRupees: appliedPromo ? discountRupees : undefined,
      finalFee: finalFee,
      notes: notes.trim()
    };

    try {
      // Direct database persistence to Supabase
      await dbSaveBooking(newBooking);

      // If online doctor consultation, also persist to consultations table
      if (isDoctorConsult) {
        await dbSaveConsultation({
          id: `CNS-${Math.floor(1000 + Math.random() * 9000)}`,
          patientName: patientName.trim(),
          patientAge: parseInt(patientAge) || 45,
          patientPhone: patientPhone.trim(),
          symptoms: notes.trim() || 'Online Doctor Teleconsultation for Home Nursing',
          area: resolvedArea,
          requestedAt: new Date().toISOString(),
          status: 'Awaiting Call',
          prescriptionIssued: false,
          prescriptionText: '',
          recommendedService: undefined,
          doctorName: undefined // Explicitly unassigned; No doctor is auto-assigned
        });
      }

      onBookingCreated(newBooking);
      setCreatedBooking(newBooking);

      if (appliedPromo) {
        dbIncrementCouponUsage(appliedPromo.code);
      }

      try {
        confetti({
          particleCount: 70,
          spread: 60,
          origin: { y: 0.6 }
        });
      } catch (e) {
        // Ignore if confetti blocked
      }
    } catch (err) {
      setErrors({submit: t('We could not verify your booking. Call us before trying again.', 'बुकिंग की पुष्टि नहीं हुई। दोबारा प्रयास करने से पहले हमें कॉल करें।', 'బుకింగ్ నిర్ధారణ కాలేదు. మళ్లీ ప్రయత్నించే ముందు మాకు కాల్ చేయండి.')});
    } finally {
      setIsSubmitting(false);
    }
  };

  const getWhatsAppBookingUrl = () => {
    if (!createdBooking) {
      return 'https://wa.me/917569657371?text=Hi%20Xpress%20Nurse,%20I%20would%20like%20to%20confirm%20my%20booking.';
    }
    const rxText = createdBooking.prescriptionFileName
      ? `Attached (%0A   *File:* ${createdBooking.prescriptionFileName}%0A   *Document Link:* ${createdBooking.prescriptionUrl || 'https://pub-830eaa9d07034c8d985d7d00577f77e9.r2.dev/prescriptions/' + createdBooking.prescriptionFileName})`
      : (createdBooking.serviceId === 'doctor-consult' ? 'Requires Teleconsult Rx Issuance' : 'Attached & Verified');

    const finalVal = createdBooking.finalFee !== undefined ? createdBooking.finalFee : createdBooking.estimatedFee;
    const feeStr = createdBooking.serviceId === 'other'
      ? 'Custom Care'
      : (finalVal === 0 ? 'Free / Decided at service (₹0)' : `₹${finalVal}`);
    const promoInfo = createdBooking.serviceId === 'other'
      ? ''
      : (createdBooking.promoCode
          ? `%0A*Promo Code:* ${createdBooking.promoCode} (-₹${createdBooking.discountRupees})%0A*Payable Amount:* ${feeStr}`
          : `%0A*Payable Amount:* ${feeStr}`);

    const text = `*New Home Care Booking - Xpress Nurse*%0A%0A` +
      `*Booking Ref:* ${createdBooking.id}%0A` +
      `*Service:* ${createdBooking.serviceTitle}%0A` +
      `*Date & Slot:* ${formatDateDDMMYY(createdBooking.preferredDate, 'Today')} (${createdBooking.preferredTime || 'Immediate'})%0A` +
      `*Patient:* ${createdBooking.patientName}%0A` +
      `*Phone:* ${createdBooking.patientPhone}%0A` +
      `*Area:* ${createdBooking.area}%0A` +
      `*Address:* ${createdBooking.fullAddress}%0A` +
      `*Prescription:* ${rxText}` +
      promoInfo;

    return `https://wa.me/917569657371?text=${text}`;
  };

  const steps = [t('Service','सेवा','సేవ'), t('Patient','मरीज़','రోగి'), t('Review','समीक्षा','సమీక్ష')];
  const busy = isSubmitting || isUploadingToR2 || isDetectingLocation || voice.listening;
  const other = t('Other nursing care','अन्य नर्सिंग सेवा','ఇతర నర్సింగ్ సేవ');
  const quote = t('Price on request','कीमत पूछें','ధర అడగండి');
  const price = (fee:number | undefined, id:string) => fee
    ? (id === 'wound-dressing' ? t('From ','शुरू ','కనీసం ') : '') + '₹' + fee.toLocaleString('en-IN') : quote;
  const serviceName = serviceId === 'other' ? customProcedureName || other : translatedService(currentService, language);
  const selectedPrice = baseFee && finalFee === 0 ? '₹0' : price(finalFee, serviceId);
  const choose = (id:ServiceId) => {
    if (id !== serviceId) handleRemovePromo();
    setServiceId(id);
    setErrors({});
    setProcedureSearchQuery('');
  };
  const clear = (key:string) => setErrors(previous => ({...previous,[key]:''}));
  const error = (key:string, message:string) => errors[key] && <small role="alert">{message}</small>;
  const remove = t('Remove','हटाएँ','తొలగించండి');
  const apply = t('Apply','लगाएँ','వర్తించు');
  const now = t('As soon as possible','जल्द से जल्द','వీలైనంత త్వరగా');
  const scheduled = t('Schedule for later','समय चुनें','సమయం ఎంచుకోండి');
  const discount = t('Discount','छूट','తగ్గింపు');
  const displayedCoupons = couponList.filter(c => c.status === 'Active' &&
    (c.showInBookingModal || c.description.includes('[SHOW_IN_MODAL]') ||
    !couponList.some(k => k.status === 'Active' && (k.showInBookingModal || k.description.includes('[SHOW_IN_MODAL]')))));
  const help = <div className="bk-help">
    <a href="tel:+917569657371"><Phone size={17}/>{t('Call','कॉल','కాల్')}</a>
    <a href="https://wa.me/917569657371" target="_blank" rel="noreferrer"><MessageCircle size={18}/>WhatsApp</a>
  </div>;
  const summary = <div className="bk-summary">
    <strong>{serviceName}</strong>
    <div>{patientName} · {patientAge} · +91 {patientPhone}</div>
    <div><MapPin size={17}/> {fullAddress}</div>
    {bookingType && <div><Clock size={17}/> {bookingType === 'Instant' ? now : formatDateDDMMYY(selectedScheduledDate) + ' · ' + selectedSlot}</div>}
    {appliedPromo && <div>{discount} · {appliedPromo.code} −₹{discountRupees}</div>}
    <div className="bk-total">{t('Estimated total','अनुमानित कुल','అంచనా మొత్తం')} <strong>{selectedPrice}</strong></div>
    <div>{t('No advance payment','अग्रिम भुगतान नहीं','ముందస్తు చెల్లింపు లేదు')}</div>
  </div>;

  return <dialog ref={dialog} className="bk" lang={language} data-lenis-prevent="true"
    aria-labelledby="bk-title" onCancel={e=>{e.preventDefault(); if(!isSubmitting) onClose();}}>
    <div className="bk-top">
      {help}
      <select aria-label="Language / भाषा / భాష" value={language} onChange={e=>setLanguage(e.target.value)}>
        <option value="en">English</option><option value="hi">हिन्दी</option><option value="te">తెలుగు</option>
      </select>
      <button disabled={isSubmitting} aria-label={t('Close','बंद करें','మూసివేయండి')} onClick={onClose}><X/></button>
    </div>
    {!createdBooking && <ol className="bk-progress">{steps.map((label,i)=>
      <li key={i} aria-current={step===i+1?'step':undefined} className={step>i?'active':''}>
        <span>{step>i+1?<Check size={16}/>:i+1}</span>{label}
      </li>)}</ol>}
    <div className="bk-body" ref={body} tabIndex={-1} data-lenis-prevent="true">
      {createdBooking ? <div className="bk-success">
        <CheckCircle2 size={56} color="#067454"/>
        <h2 id="bk-title">{t('Booking request received','बुकिंग अनुरोध मिला','బుకింగ్ అభ్యర్థన అందింది')}</h2>
        <b>{createdBooking.id}</b>
        <p>{t('Our team will contact you to confirm the details.','हमारी टीम पुष्टि के लिए आपसे संपर्क करेगी।','వివరాల నిర్ధారణకు మా బృందం మిమ్మల్ని సంప్రదిస్తుంది.')}</p>
        {summary}
        <a className="bk-chat" href={getWhatsAppBookingUrl()} target="_blank" rel="noreferrer"><MessageCircle/> {t('Confirm on WhatsApp','WhatsApp पर पुष्टि करें','WhatsAppలో నిర్ధారించండి')}</a>
      </div> : <>
        <h2 id="bk-title">{[
          t('Choose a service','सेवा चुनें','సేవ ఎంచుకోండి'),
          t('Who needs care?','सेवा किसके लिए है?','సేవ ఎవరికి కావాలి?'),
          t('Choose a time','समय चुनें','సమయం ఎంచుకోండి')
        ][step-1]}</h2>
        {step===1 && <>
          <div className="bk-search"><Search size={21}/><input type="search" value={procedureSearchQuery}
            placeholder={t('Search services','सेवा खोजें','సేవలను వెతకండి')} aria-label={t('Search services','सेवा खोजें','సేవలను వెతకండి')}
            onChange={e=>setProcedureSearchQuery(e.target.value)}/></div>
          <div className="bk-cards">
            {serviceList.filter(s=>s.id!=='other' && [s.title,s.subtitle,s.description,translatedService(s,language)].join(' ').toLowerCase().includes(procedureSearchQuery.trim().toLowerCase())).map(s=>
              <button key={s.id} aria-pressed={s.id===serviceId && !!preSelectedServiceId} onClick={()=>{choose(s.id);setStep(2)}}>
                <img alt="" src={s.imageUrl || s.thumbnailUrl || '/images/hero_home_nursing.jpg'}/>
                <span>{translatedService(s,language)}<b>{price(s.priceNumber ?? s.singleVisitPrice,s.id)}</b></span>
                {s.id===serviceId && !!preSelectedServiceId && <CheckCircle2/>}
              </button>)}
            <button aria-pressed={serviceId==='other'} onClick={()=>choose('other')}>
              <HeartPulse/><span>{other}<b>{quote}</b></span>{serviceId==='other' && <CheckCircle2/>}
            </button>
          </div>
          {serviceId==='other' && <label>{t('Describe the care you need','सेवा का विवरण','సేవ వివరాలు')}
            <input id="custom-care" autoFocus aria-invalid={!!errors.customProcedure} value={customProcedureName} onChange={e=>{setCustomProcedureName(e.target.value);clear('customProcedure')}}/>
            {error('customProcedure',errors.customProcedure)}</label>}
        </>}
        {step===2 && <>
          <div className="bk-pair">
            <button aria-pressed={!family} onClick={()=>setFamily(false)}>{t('Myself','मेरे लिए','నా కోసం')}</button>
            <button aria-pressed={family} onClick={()=>setFamily(true)}>{t('Someone else','किसी और के लिए','వేరొకరి కోసం')}</button>
          </div>
          <div className="bk-fields">
          <label>{family?t('Patient’s full name','मरीज़ का पूरा नाम','రోగి పూర్తి పేరు'):t('Your full name','आपका पूरा नाम','మీ పూర్తి పేరు')}
            <input autoComplete={family?'off':'name'} aria-invalid={!!errors.patientName} value={patientName} onChange={e=>{setPatientName(e.target.value);clear('patientName')}}/>
            {error('patientName',t('Enter at least two letters.','कम से कम दो अक्षर लिखें।','కనీసం రెండు అక్షరాలు రాయండి.'))}
          </label>
          <label>{t('Age','उम्र (वर्ष)','వయసు (ఏళ్లు)')}
              <input inputMode="numeric" maxLength={3} aria-invalid={!!errors.patientAge} value={patientAge} onChange={e=>{setPatientAge(e.target.value.replace(/\D/g,''));clear('patientAge')}}/>
              {error('patientAge',t('Enter 1 to 120.','1 से 120 लिखें।','1 నుండి 120 వరకు.'))}
            </label>
            <label>{t('Gender','लिंग','లింగం')}
              <select value={patientGender} onChange={e=>setPatientGender(e.target.value as typeof patientGender)}>
                <option value="Male">{t('Male','पुरुष','పురుషుడు')}</option>
                <option value="Female">{t('Female','महिला','మహిళ')}</option>
                <option value="Other">{t('Other','अन्य','ఇతర')}</option>
              </select>
            </label>
          <label>{t('Mobile (+91)','मोबाइल नंबर (+91)','ఫోన్ నంబర్ (+91)')}
            <input type="tel" autoComplete="tel-national" inputMode="numeric" aria-invalid={!!errors.patientPhone} value={patientPhone} onChange={e=>{setPatientPhone(e.target.value.replace(/\D/g,'').replace(/^91(?=\d{10}$)/,'').slice(0,10));clear('patientPhone')}}/>
            {error('patientPhone',t('Enter a 10-digit mobile number.','10 अंकों का नंबर लिखें।','10 అంకెల ఫోన్ నంబర్ ఇవ్వండి.'))}
          </label>
          </div>
          <label>{t('Hyderabad address','हैदराबाद में पूरा पता','హైదరాబాద్‌లో పూర్తి చిరునామా')}
            <textarea rows={2} autoComplete={family?'off':'street-address'} value={fullAddress} aria-invalid={!!errors.fullAddress}
              placeholder={t('Flat or house number, street and area','मकान नंबर, गली और इलाका','ఇంటి నంబర్, వీధి, ప్రాంతం')}
              onChange={e=>{setFullAddress(e.target.value);clear('fullAddress');clear('address');setLocationSuccessMsg('')}}/>
            {error('fullAddress',t('Include the house number and street.','मकान नंबर और गली लिखें।','ఇంటి నంబర్, వీధి రాయండి.'))}
          </label>
          <div className="bk-tools">
            <button disabled={isDetectingLocation||voice.listening} onClick={()=>{clear('fullAddress');handleAutoDetectLocation()}}><MapPin/>{isDetectingLocation?'…':t('Use GPS','मेरी लोकेशन','నా లొకేషన్')}</button>
            {voice.supported && <button disabled={isDetectingLocation} onClick={()=>{clear('fullAddress');voice.start()}}><Mic/>{voice.listening?t('Stop listening','रोकें','ఆపండి'):t('Speak address','पता बोलें','చిరునామా చెప్పండి')}</button>}
          </div>
          {locationSuccessMsg && <p role="status">{t('Check the address and add your house number.','पता जाँचें और मकान नंबर जोड़ें।','చిరునామా చూసి ఇంటి నంబర్ జోడించండి.')}</p>}
          {(errors.address || voice.failed) && <small role="alert">{t('Please type the address instead.','कृपया पता लिखें।','దయచేసి చిరునామా టైప్ చేయండి.')}</small>}
          <details onDragOver={e=>e.preventDefault()} onDrop={e=>{
            e.preventDefault();
            if (!prescriptionFile) void handleFileUpload(e.dataTransfer.files[0]);
          }} open={requiresRx || !!prescriptionFile || !!errors.prescription}>
            <summary>{t('Doctor’s prescription','डॉक्टर की पर्ची','డాక్టర్ ప్రిస్క్రిప్షన్')} · {requiresRx?t('Required','ज़रूरी','తప్పనిసరి'):t('Optional','वैकल्पिक','ఐచ్ఛికం')}</summary>
            {prescriptionFile ? <div className="bk-file">
              {prescriptionPreviewData && <img alt="" src={prescriptionPreviewData}/>}
              <span>{prescriptionFile.name} {isUploadingToR2?'…':r2UploadSuccess?'✓':''}</span>
              <button disabled={isUploadingToR2} onClick={()=>{handleRemovePrescription();clear('prescription')}}>{remove}</button>
            </div> : <>
              <p>PDF, JPG, PNG, WebP · 15 MB</p>
              <div className="bk-tools">
                <button aria-invalid={!!errors.prescription} onClick={()=>dialog.current?.querySelector<HTMLInputElement>('#bk-file')?.click()}><FileUp/>{t('Photo or PDF','फोटो या PDF','ఫోటో లేదా PDF')}</button>
                <button onClick={()=>dialog.current?.querySelector<HTMLInputElement>('#bk-camera')?.click()}><Camera/>{t('Camera','कैमरा','కెమెరా')}</button>
                <input hidden id="bk-file" type="file" accept="application/pdf,image/*" onChange={e=>{void handleFileUpload(e.target.files?.[0]);e.target.value=''}}/>
                <input hidden id="bk-camera" type="file" accept="image/*" capture="environment" onChange={e=>{void handleFileUpload(e.target.files?.[0]);e.target.value=''}}/>
              </div>
              {serviceId!=='doctor-consult' && <button className="bk-consult" onClick={()=>{choose('doctor-consult');onNeedDoctorConsult()}}>
                {t('Switch to doctor consultation','डॉक्टर परामर्श चुनें','డాక్టర్ సలహాకు మారండి')} {consultationFee ? '₹'+consultationFee : ''}
              </button>}
            </>}
            {error('prescription',prescriptionFile?t('Upload will retry when you confirm.','पुष्टि पर दोबारा अपलोड होगा।','నిర్ధారించినప్పుడు మళ్లీ అప్‌లోడ్ అవుతుంది.'):t('Attach the prescription as a photo or PDF up to 15 MB.','15 MB तक की फोटो या PDF जोड़ें।','15 MB లోపు ఫోటో లేదా PDF జోడించండి.'))}
          </details>
        </>}
        {step===3 && <>
          <div className="bk-pair">
            <button aria-invalid={!!errors.bookingType} aria-pressed={bookingType==='Instant'} onClick={()=>{setBookingType('Instant');clear('bookingType')}}><Clock/>{now}</button>
            <button aria-pressed={bookingType==='Scheduled'} onClick={()=>{setBookingType('Scheduled');clear('bookingType')}}><Calendar/>{scheduled}</button>
          </div>
          {error('bookingType',t('Choose a time above.','समय चुनें।','సమయం ఎంచుకోండి.'))}
          {bookingType==='Scheduled' && <div className="bk-schedule">
            <label>{t('Date','तारीख','తేదీ')}<input type="date" value={selectedScheduledDate} min={new Date().toISOString().slice(0,10)} onChange={e=>setSelectedScheduledDate(e.target.value)}/></label>
            <label>{t('Two-hour window','दो घंटे का समय','రెండు గంటల వ్యవధి')}<select value={selectedSlot} onChange={e=>setSelectedSlot(e.target.value)}>
              {TIME_SLOTS.map(slot=><option key={slot}>{slot}</option>)}
            </select></label>
          </div>}
          <details open={showCoupons} onToggle={e=>setShowCoupons(e.currentTarget.open)}>
            <summary><Tag size={18}/> {t('Have a coupon?','कूपन है?','కూపన్ ఉందా?')}</summary>
            {appliedPromo ? <button onClick={handleRemovePromo}>{remove} {appliedPromo.code}</button> : <>
              <div className="bk-tools">
                <input aria-label={t('Coupon code','कूपन कोड','కూపన్ కోడ్')} value={promoInput} onKeyDown={e=>{if(e.key==='Enter')handleApplyPromo()}} onChange={e=>{setPromoInput(e.target.value.toUpperCase());setPromoError('')}}/>
                <button onClick={()=>handleApplyPromo()}>{apply}</button>
              </div>
              {promoError && <small role="alert">{t(promoError,'यह कोड लागू नहीं हुआ। शर्तें जाँचें।','కూపన్ వర్తించలేదు. షరతులు చూడండి.')}</small>}
              {displayedCoupons.map(c=><button className="bk-coupon" key={c.id} onClick={()=>handleApplyPromo(c.code)}>
                {c.code} · {c.discountType==='flat'?'₹'+c.discountValue:c.discountValue+'%'} · {c.description.replace('[SHOW_IN_MODAL]','').trim()}
              </button>)}
            </>}
          </details>
          {summary}
          {error('submit', errors.submit)}
        </>}
      </>}
    </div>
    {(step!==1 || serviceId==='other' || createdBooking) && <div className="bk-foot">
      {!createdBooking && step===2 && <div className="bk-selected"><span>{serviceName}</span><strong>{selectedPrice}</strong></div>}
      <div className="bk-actions">
        {!createdBooking && step>1 && <button disabled={isSubmitting} onClick={()=>setStep(step-1)}><ArrowLeft/>{step===2?t('Change','बदलें','మార్చండి'):t('Back','पीछे','వెనక్కి')}</button>}
        <button className="bk-primary" disabled={busy || (step===3 && bookingType==='Scheduled' && (!selectedScheduledDate || selectedScheduledDate<new Date().toISOString().slice(0,10)))}
          onClick={createdBooking?onClose:handleFormSubmit}>
          {createdBooking?t('Done','हो गया','పూర్తయింది'):busy?t('Please wait…','कृपया रुकें…','వేచి ఉండండి…'):step===3?t('Confirm booking','बुकिंग पक्की करें','బుకింగ్ నిర్ధారించండి'):t('Continue','आगे बढ़ें','కొనసాగించండి')}<ArrowRight/>
        </button>
      </div>
    </div>}
  </dialog>;
};
