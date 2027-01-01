import React, { useEffect, useState, useRef } from 'react';
import { 
  MapPin, 
  CheckCircle, 
  ShieldCheck, 
  Clock, 
  PhoneCall, 
  MessageCircle, 
  Calendar, 
  HelpCircle, 
  ArrowRight,
  ChevronRight,
  ChevronLeft,
  Award,
  Sparkles,
  HeartPulse,
  UserCheck,
  Stethoscope,
  ChevronDown,
  Star,
  FileText,
  Activity
} from 'lucide-react';
import { 
  HyderabadSeoPage, 
  getRelatedServicesForArea, 
  getNearbyAreaPagesForService,
  HYDERABAD_AREAS
} from '../data/hyderabadSeoPages';

interface LocalSeoPageProps {
  page: HyderabadSeoPage;
  consultationFee?: number;
  onNavigate: (path: string) => void;
  onOpenBookingForService: (serviceId: string, areaHint?: string) => void;
}

function getServiceImage(service: string, serviceId: string): string {
  const s = service.toLowerCase();
  if (serviceId === 'saline-infusion' || s.includes('saline') || s.includes('iv drip')) {
    return '/images/services/saline-infusion.jpg';
  }
  if (serviceId === 'wound-dressing' || s.includes('wound') || s.includes('bed sore')) {
    return '/images/services/wound-dressing.jpg';
  }
  if (serviceId === 'foleys-catheter' || s.includes('catheter')) {
    return '/images/services/foleys-catheter.jpg';
  }
  if (serviceId === 'ryles-tube' || s.includes('ryles')) {
    return '/images/services/ryles-tube.jpg';
  }
  if (serviceId === 'suture-removal' || s.includes('suture') || s.includes('stitch')) {
    return '/images/services/suture-removal.jpg';
  }
  if (s.includes('lab') || s.includes('sample') || s.includes('blood test')) {
    return '/images/services/lab-diagnostics.jpg';
  }
  if (serviceId === 'doctor-consult' || s.includes('doctor') || s.includes('teleconsult')) {
    return '/images/services/doctor-consult.jpg';
  }
  return '/images/services/personalized-nursing.jpg';
}

export const LocalSeoPage: React.FC<LocalSeoPageProps> = ({
  page,
  consultationFee,
  onNavigate,
  onOpenBookingForService
}) => {
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  // Update document title, meta description, and canonical URL
  useEffect(() => {
    document.title = page.title;

    let metaDesc = document.querySelector('meta[name="description"]');
    if (!metaDesc) {
      metaDesc = document.createElement('meta');
      metaDesc.setAttribute('name', 'description');
      document.head.appendChild(metaDesc);
    }
    metaDesc.setAttribute('content', page.metaDescription);

    let canonical = document.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }
    canonical.setAttribute('href', `https://www.xpressnurse.in/${page.slug}`);

    // Inject Schema.org JSON-LD Structured Data for LocalBusiness & MedicalBusiness
    const schemaData = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "MedicalBusiness",
          "@id": `https://www.xpressnurse.in/${page.slug}#localbusiness`,
          "name": `Xpress Nurse — ${page.service} in ${page.area}`,
          "alternateName": [
            `Express Nurse ${page.area}`,
            `ExpressNurse ${page.area}`,
            "Express Nurse Hyderabad",
            "ExpressNurse",
            `Express Nurse — ${page.service} in ${page.area}`
          ],
          "url": `https://www.xpressnurse.in/${page.slug}`,
          "telephone": "+917569657371",
          "priceRange": `₹${page.indicativePrice}`,
          "image": "https://www.xpressnurse.in/images/Xpressnurse%20Healthcare%20Logo.png",
          "description": `${page.metaDescription} Also known as Express Nurse ${page.area}.`,
          "address": {
            "@type": "PostalAddress",
            "streetAddress": `${page.area}`,
            "addressLocality": "Hyderabad",
            "addressRegion": "Telangana",
            "postalCode": "500081",
            "addressCountry": "IN"
          },
          "areaServed": [
            {
              "@type": "AdministrativeArea",
              "name": `${page.area}, Hyderabad`
            }
          ],
          "openingHoursSpecification": {
            "@type": "OpeningHoursSpecification",
            "dayOfWeek": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
            "opens": "08:00",
            "closes": "22:00"
          }
        },
        {
          "@type": "FAQPage",
          "@id": `https://www.xpressnurse.in/${page.slug}#faq`,
          "mainEntity": [
            {
              "@type": "Question",
              "name": `Is Xpress Nurse also called Express Nurse in ${page.area}?`,
              "acceptedAnswer": {
                "@type": "Answer",
                "text": `Yes! Many patients search for "Express Nurse" or "ExpressNurse" when looking for immediate home healthcare in ${page.area}. Xpress Nurse is the official registered service delivering qualified doorstep nurses across Hyderabad.`
              }
            },
            {
              "@type": "Question",
              "name": `How soon can a nurse reach my home in ${page.area}?`,
              "acceptedAnswer": {
                "@type": "Answer",
                "text": `Our registered nurses are locally based across ${page.area} and neighboring ${page.zone} hubs. We dispatch the nearest available verified nurse promptly upon booking confirmation.`
              }
            },
            {
              "@type": "Question",
              "name": `Is ${page.service} available on weekends in ${page.area}?`,
              "acceptedAnswer": {
                "@type": "Answer",
                "text": `Yes, Xpress Nurse operates 7 days a week including Sundays and public holidays across ${page.area}, Hyderabad.`
              }
            },
            {
              "@type": "Question",
              "name": `Do I need a doctor's prescription for ${page.service} in ${page.area}?`,
              "acceptedAnswer": {
                "@type": "Answer",
                "text": `Clinical procedures such as IV infusions, injections, and catheterization require a valid prescription. If you don't have one, our on-call tele-doctor can assess the patient and issue a digital prescription.`
              }
            }
          ]
        }
      ]
    };

    const scriptId = 'local-seo-schema-script';
    let scriptTag = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (!scriptTag) {
      scriptTag = document.createElement('script');
      scriptTag.id = scriptId;
      scriptTag.type = 'application/ld+json';
      document.head.appendChild(scriptTag);
    }
    scriptTag.text = JSON.stringify(schemaData);

    return () => {
      const existing = document.getElementById(scriptId);
      if (existing) existing.remove();
    };
  }, [page]);

  const relatedServices = getRelatedServicesForArea(page.area, page.slug);
  const nearbyAreaPages = getNearbyAreaPagesForService(page.service, page.area, page.slug);

  const heroImage = getServiceImage(page.service, page.serviceId);

  interface SeoSlide {
    id: string;
    serviceId: string;
    image: string;
    title: string;
    tag: string;
    description: string;
  }

  const SEO_ALL_SERVICES_SLIDES: SeoSlide[] = [
    {
      id: 'saline-infusion',
      serviceId: 'saline-infusion',
      image: '/images/services/saline-infusion.jpg',
      title: 'IV Saline & Fluid Infusions',
      tag: 'Single & Multi Visit',
      description: `Sterile IV cannulation & normal saline infusions at home in ${page.area}`
    },
    {
      id: 'wound-dressing',
      serviceId: 'wound-dressing',
      image: '/images/services/wound-dressing.jpg',
      title: 'Wound Care & Surgical Dressing',
      tag: 'Aseptic Dressing',
      description: `Post-op surgical dressing & diabetic ulcer recovery at home in ${page.area}`
    },
    {
      id: 'foleys-catheter',
      serviceId: 'foleys-catheter',
      image: '/images/services/foleys-catheter.jpg',
      title: 'Foley Catheter Replacement',
      tag: 'Sterile Catheter Care',
      description: `Gentle catheter insertion, bag change & bladder wash in ${page.area}`
    },
    {
      id: 'ryles-tube',
      serviceId: 'ryles-tube',
      image: '/images/services/ryles-tube.jpg',
      title: 'Ryles / NG Tube Care',
      tag: 'Enteral Tube Support',
      description: `Safe nasogastric feeding tube insertion & care in ${page.area}`
    },
    {
      id: 'suture-removal',
      serviceId: 'suture-removal',
      image: '/images/services/suture-removal.jpg',
      title: 'Suture & Staple Removal',
      tag: 'Post-Surgical Care',
      description: `Sterile surgical stitch & staple removal with antiseptic care in ${page.area}`
    },
    {
      id: 'lab-diagnostics',
      serviceId: 'lab-diagnostics',
      image: '/images/services/lab-diagnostics.jpg',
      title: 'Doorstep Lab Sample Collection',
      tag: 'Home Phlebotomy',
      description: `Hygienic blood draw with barcode-sealed vacutainers in ${page.area}`
    },
    {
      id: 'doctor-consult',
      serviceId: 'doctor-consult',
      image: '/images/services/doctor-consult.jpg',
      title: 'Online Doctor Consultation',
      tag: 'Instant Digital Rx',
      description: `Connect with verified MBBS/MD doctors via WhatsApp call in ${page.area}`
    },
    {
      id: 'injection-administration',
      serviceId: 'injection-administration',
      image: '/images/services/injection-administration.jpg',
      title: 'IM & SC Injections at Home',
      tag: 'Prescribed Injections',
      description: `Hygienic injection administration & vital parameters check in ${page.area}`
    },
    {
      id: 'vitals-monitoring',
      serviceId: 'vitals-monitoring',
      image: '/images/services/personalized-nursing.jpg',
      title: 'Vitals & Senior Health Check',
      tag: 'Elderly Home Care',
      description: `Digital BP, SpO2, blood sugar & pulse observation in ${page.area}`
    }
  ];

  const currentServiceSlide: SeoSlide = {
    id: `seo-primary-${page.serviceId}`,
    serviceId: page.serviceId,
    image: heroImage,
    title: page.service,
    tag: `${page.area} Verified`,
    description: `Doorstep ${page.service} by certified nurses attending in ${page.area}, Hyderabad`
  };

  const seoSlides: SeoSlide[] = [
    currentServiceSlide,
    ...SEO_ALL_SERVICES_SLIDES.filter((s) => s.serviceId !== page.serviceId)
  ];

  const [currentSlide, setCurrentSlide] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const slideCount = seoSlides.length;
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    setCurrentSlide(0);
  }, [page.slug]);

  useEffect(() => {
    if (isPaused) return;
    timerRef.current = setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % slideCount);
    }, 1100);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isPaused, slideCount]);

  const handlePrev = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentSlide((prev) => (prev - 1 + slideCount) % slideCount);
  };

  const handleNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentSlide((prev) => (prev + 1) % slideCount);
  };

  const whatsappMessage = encodeURIComponent(
    `Hi Xpress Nurse, I would like to book ${page.service} at my home in ${page.area}, Hyderabad.`
  );
  const whatsappUrl = `https://wa.me/917569657371?text=${whatsappMessage}`;

  const faqs = [
    {
      q: `Is Xpress Nurse also known as Express Nurse in ${page.area}?`,
      a: `Yes! Many Hyderabad families search for "Express Nurse" or "ExpressNurse" when looking for fast home nursing care. Xpress Nurse is the official verified platform providing certified doorstep nurses, IV saline therapy, and doctor consultations across ${page.area}.`
    },
    {
      q: `How soon can a verified nurse reach my address in ${page.area}?`,
      a: `Our Hyderabad dispatch team coordinates with nursing staff stationed across ${page.area} and adjacent ${page.zone} hubs. Once your booking is confirmed, the nearest available certified nurse is assigned to visit your home without requiring hospital travel.`
    },
    {
      q: `Is ${page.service} available on weekends and holidays in ${page.area}?`,
      a: `Yes! Medical care cannot wait for working hours. Xpress Nurse provides doorstep nursing care 7 days a week, from 8:00 AM to 10:00 PM across all residential communities in ${page.area}.`
    },
    {
      q: `What qualifications do the attending nurses hold?`,
      a: `Every attending healthcare professional is a licensed B.Sc Nursing or GNM registered nurse with verified State Nursing Council credentials, clean background checks, and hands-on hospital clinical training.`
    },
    {
      q: `Do I need a doctor's prescription for ${page.service}?`,
      a: `Clinical procedures (such as IV infusions, antibiotic drips, catheters, and Ryles tube insertions) require a valid clinical prescription. If you do not have one, our in-house consulting tele-doctor can assess the patient and issue a digital prescription online.`
    }
  ];

  return (
    <div className="local-seo-page-root">
      {/* 1. Breadcrumb Navigation */}
      <div className="container" style={{ paddingTop: '1.25rem', paddingBottom: '0.5rem' }}>
        <nav aria-label="Breadcrumb" style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.82rem', color: '#52647A', flexWrap: 'wrap' }}>
          <a href="/" onClick={(e) => { e.preventDefault(); onNavigate('/'); }} style={{ color: '#08689B', textDecoration: 'none', fontWeight: 600 }}>Home</a>
          <ChevronRight size={13} style={{ color: '#94A3B8' }} />
          <span style={{ color: '#52647A' }}>Hyderabad</span>
          <ChevronRight size={13} style={{ color: '#94A3B8' }} />
          <span style={{ color: '#52647A' }}>{page.area}</span>
          <ChevronRight size={13} style={{ color: '#94A3B8' }} />
          <span style={{ color: '#0F172A', fontWeight: 700 }}>{page.service}</span>
        </nav>
      </div>

      {/* 2. Hero Section (Split 2-Column Luxury Healthtech Layout) */}
      <section className="local-seo-hero" style={{
        background: 'linear-gradient(180deg, #F0F9FF 0%, #FFFFFF 100%)',
        padding: '2.5rem 0 3.5rem',
        borderBottom: '1px solid #E2E8F0'
      }}>
        <div className="container">
          <div className="local-seo-hero-grid" style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))',
            gap: '2.5rem',
            alignItems: 'center'
          }}>
            {/* Left Content Column */}
            <div>
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                background: '#E0F2FE',
                color: '#0369A1',
                padding: '0.35rem 0.95rem',
                borderRadius: 9999,
                fontSize: '0.84rem',
                fontWeight: 800,
                marginBottom: '1rem',
                border: '1px solid #BAE6FD'
              }}>
                <MapPin size={14} style={{ color: '#08689B' }} />
                <span>Doorstep Nursing in {page.area}, Hyderabad ({page.zone})</span>
              </div>

              <h1 style={{
                fontSize: 'clamp(1.85rem, 3.5vw, 2.75rem)',
                color: 'var(--primary-navy-950)',
                fontWeight: 850,
                letterSpacing: '-0.025em',
                lineHeight: 1.25,
                marginBottom: '1.2rem'
              }}>
                {page.h1}
              </h1>

              <p style={{
                fontSize: '1.05rem',
                color: '#475569',
                lineHeight: 1.65,
                marginBottom: '1.5rem'
              }}>
                Need certified clinical home care in <strong>{page.area}</strong>? Xpress Nurse dispatches licensed, verified Registered Nurses directly to your doorstep. We regularly attend patients and elderly family members in residential communities and apartments near <strong>{page.landmarks.slice(0, 3).join(', ')}</strong>.
              </p>

              {/* Price Transparency Badge */}
              <div style={{
                display: 'inline-flex',
                alignItems: 'baseline',
                gap: '0.65rem',
                background: '#F8FAFC',
                border: '1.5px solid #E2E8F0',
                padding: '0.5rem 1rem',
                borderRadius: 12,
                marginBottom: '1.75rem'
              }}>
                <span style={{ fontSize: '0.82rem', color: '#52647A', fontWeight: 700, textTransform: 'uppercase' }}>Doorstep Visit Fee:</span>
                <span style={{ fontSize: '1.45rem', fontWeight: 850, color: '#08689B' }}>₹{page.indicativePrice}</span>
                <span style={{ fontSize: '0.8rem', color: '#067254', fontWeight: 700 }}>• Zero Hidden Surcharges</span>
              </div>

              {/* Direct CTAs */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => onOpenBookingForService(page.serviceId, page.area)}
                  className="btn btn-primary"
                  style={{
                    padding: '0.85rem 1.85rem',
                    fontSize: '1rem',
                    fontWeight: 800,
                    borderRadius: 9999,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    boxShadow: '0 8px 24px rgba(2, 132, 199, 0.3)'
                  }}
                >
                  <Calendar size={18} />
                  <span>Book {page.service.split('(')[0].trim()} Now</span>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenBookingForService('', page.area)}
                  className="btn btn-secondary btn-lg"
                  style={{
                    padding: '0.85rem 1.65rem',
                    fontSize: '0.96rem',
                    fontWeight: 700,
                    borderRadius: 9999,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    background: '#F0F9FF',
                    border: '1.5px solid #BAE6FD',
                    color: '#08689B',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                    boxShadow: '0 4px 14px rgba(2, 132, 199, 0.12)'
                  }}
                >
                  <Sparkles size={16} style={{ color: '#08689B' }} />
                  <span>Book Other Services</span>
                </button>

                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-outline"
                  style={{
                    padding: '0.85rem 1.65rem',
                    fontSize: '0.96rem',
                    fontWeight: 700,
                    borderRadius: 9999,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    background: '#FFFFFF',
                    borderColor: '#25D366',
                    color: '#15803D'
                  }}
                >
                  <MessageCircle size={18} style={{ color: '#25D366' }} />
                  <span>WhatsApp 24/7</span>
                </a>

                <a
                  href="tel:+917569657371"
                  className="btn btn-outline"
                  style={{
                    padding: '0.85rem 1.35rem',
                    fontSize: '0.96rem',
                    fontWeight: 700,
                    borderRadius: 9999,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    background: '#FFFFFF'
                  }}
                >
                  <PhoneCall size={16} />
                  <span>75696 57371</span>
                </a>
              </div>

              {/* Trust Features Bar */}
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '1.25rem',
                flexWrap: 'wrap',
                marginTop: '2rem',
                paddingTop: '1.5rem',
                borderTop: '1px solid #E2E8F0',
                fontSize: '0.84rem',
                color: '#475569'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <ShieldCheck size={16} style={{ color: '#067254' }} />
                  <span>Verified B.Sc / GNM Nurses</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <CheckCircle size={16} style={{ color: '#08689B' }} />
                  <span>100% Sterile Consumables</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Clock size={16} style={{ color: '#D97706' }} />
                  <span>7 Days a Week Availability</span>
                </div>
              </div>
            </div>

            {/* Right Visual Image Column: Sliding Multi-Service Visual Showcase */}
            <div style={{ position: 'relative' }}>
              <div 
                className="hero-image-stage hero-slideshow-container"
                style={{
                  maxWidth: '100%',
                  height: 440,
                  borderRadius: 24,
                  boxShadow: '0 20px 45px rgba(2, 132, 199, 0.2)'
                }}
                onMouseEnter={() => setIsPaused(true)}
                onMouseLeave={() => setIsPaused(false)}
              >
                {/* Backing Ambient Frame */}
                <div className="image-stage-backdrop" />

                {/* Slides Container */}
                <div 
                  className="hero-slides-wrapper" 
                  onClick={() => onOpenBookingForService(seoSlides[currentSlide].serviceId, page.area)}
                >
                  {seoSlides.map((slide, idx) => (
                    <div
                      key={slide.id}
                      className={`hero-slide-item ${idx === currentSlide ? 'active' : ''}`}
                      aria-hidden={idx !== currentSlide}
                    >
                      <img
                        src={slide.image}
                        alt={`${slide.title} in ${page.area}, Hyderabad`}
                        className="hero-main-photo"
                        loading={idx === 0 ? 'eager' : 'lazy'}
                      />
                    </div>
                  ))}
                </div>

                {/* Crisp Dynamic Slideshow Caption Card Overlay (No blur) */}
                <div 
                  className="hero-slideshow-caption" 
                  onClick={() => onOpenBookingForService(seoSlides[currentSlide].serviceId, page.area)}
                >
                  <div className="hero-caption-top">
                    <span className="hero-caption-tag">{seoSlides[currentSlide].tag}</span>
                    <span className="hero-caption-counter">
                      {currentSlide + 1} / {slideCount}
                    </span>
                  </div>
                  <h3 className="hero-caption-title">{seoSlides[currentSlide].title}</h3>
                  <p className="hero-caption-desc">{seoSlides[currentSlide].description}</p>
                  <div className="hero-caption-cta">
                    <span>Book For {page.area}</span>
                    <ArrowRight size={13} />
                  </div>
                </div>

                {/* Slideshow Arrow Controls */}
                <button
                  type="button"
                  className="hero-slide-btn hero-slide-prev"
                  onClick={handlePrev}
                  aria-label="Previous service"
                >
                  <ChevronLeft size={20} />
                </button>
                <button
                  type="button"
                  className="hero-slide-btn hero-slide-next"
                  onClick={handleNext}
                  aria-label="Next service"
                >
                  <ChevronRight size={20} />
                </button>

                {/* Slideshow Indicator Dots */}
                <div className="hero-slides-dots" onClick={(e) => e.stopPropagation()}>
                  {seoSlides.map((slide, idx) => (
                    <button
                      key={slide.id}
                      type="button"
                      className={`hero-slide-dot ${idx === currentSlide ? 'active' : ''}`}
                      onClick={() => setCurrentSlide(idx)}
                      aria-label={`Go to slide ${idx + 1}: ${slide.title}`}
                    />
                  ))}
                </div>
              </div>

              {/* Floating Verified Badge */}
              <div style={{
                position: 'absolute',
                top: -12,
                right: 0,
                background: '#FFFFFF',
                borderRadius: 14,
                padding: '0.65rem 1rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.6rem',
                boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
                border: '1px solid #E2E8F0',
                zIndex: 8
              }}>
                <div style={{ width: 34, height: 34, borderRadius: '50%', background: '#DEF7EC', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#03543F' }}>
                  <UserCheck size={18} />
                </div>
                <div>
                  <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#0F172A' }}>Registered Nurse (RN)</div>
                  <div style={{ fontSize: '0.72rem', color: '#067254', fontWeight: 700 }}>Council Verified Staff</div>
                </div>
              </div>

              {/* Floating Vitals Check Badge */}
              <div style={{
                position: 'absolute',
                bottom: -14,
                left: 0,
                background: '#FFFFFF',
                borderRadius: 14,
                padding: '0.6rem 0.9rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.55rem',
                boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
                border: '1px solid #E2E8F0',
                zIndex: 8
              }}>
                <div style={{ width: 32, height: 32, borderRadius: '50%', background: '#EFF6FF', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#08689B' }}>
                  <Activity size={16} />
                </div>
                <div>
                  <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#0F172A' }}>Vitals Checked</div>
                  <div style={{ fontSize: '0.72rem', color: '#52647A' }}>BP, Pulse, SpO2 & Temp</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. How Doorstep Care Works in 3 Simple Steps */}
      <section style={{ padding: '3.5rem 0', background: '#FFFFFF', borderBottom: '1px solid #E2E8F0' }}>
        <div className="container" style={{ maxWidth: 960 }}>
          <div style={{ textAlign: 'center', marginBottom: '2.5rem' }}>
            <div className="section-badge" style={{ margin: '0 auto 0.5rem' }}>Simple 3-Step Process</div>
            <h2 style={{ fontSize: '1.85rem', fontWeight: 850, color: 'var(--primary-navy-950)', margin: '0 0 0.5rem' }}>
              How Doorstep Nursing Works in {page.area}
            </h2>
            <p style={{ color: '#52647A', fontSize: '0.95rem', margin: 0 }}>
              Convenient, safe clinical home care without the hassle of hospital waiting rooms.
            </p>
          </div>

          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: '1.5rem'
          }}>
            <div style={{
              background: '#F8FAFC',
              borderRadius: 16,
              padding: '1.75rem',
              border: '1px solid #E2E8F0',
              position: 'relative'
            }}>
              <div style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                background: '#08689B',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 900,
                fontSize: '1.2rem',
                marginBottom: '1rem',
                boxShadow: '0 4px 12px rgba(2, 132, 199, 0.25)'
              }}>
                1
              </div>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: '#0F172A', marginBottom: '0.5rem' }}>
                Book in 60 Seconds
              </h3>
              <p style={{ fontSize: '0.88rem', color: '#52647A', lineHeight: 1.6, margin: 0 }}>
                Select {page.service}, enter your patient address in {page.area}, and choose your preferred time slot online or over WhatsApp.
              </p>
            </div>

            <div style={{
              background: '#F8FAFC',
              borderRadius: 16,
              padding: '1.75rem',
              border: '1px solid #E2E8F0',
              position: 'relative'
            }}>
              <div style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                background: '#08689B',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 900,
                fontSize: '1.2rem',
                marginBottom: '1rem',
                boxShadow: '0 4px 12px rgba(2, 132, 199, 0.25)'
              }}>
                2
              </div>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: '#0F172A', marginBottom: '0.5rem' }}>
                Nurse Dispatched
              </h3>
              <p style={{ fontSize: '0.88rem', color: '#52647A', lineHeight: 1.6, margin: 0 }}>
                A council-certified Registered Nurse arrives at your home equipped with sterile sealed disposables and a clinical vitals kit.
              </p>
            </div>

            <div style={{
              background: '#F8FAFC',
              borderRadius: 16,
              padding: '1.75rem',
              border: '1px solid #E2E8F0',
              position: 'relative'
            }}>
              <div style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                background: '#08689B',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 900,
                fontSize: '1.2rem',
                marginBottom: '1rem',
                boxShadow: '0 4px 12px rgba(2, 132, 199, 0.25)'
              }}>
                3
              </div>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: '#0F172A', marginBottom: '0.5rem' }}>
                Safe Clinical Care
              </h3>
              <p style={{ fontSize: '0.88rem', color: '#52647A', lineHeight: 1.6, margin: 0 }}>
                The nurse administers {page.service} following strict hospital protocols, logs session vitals, and issues a digital invoice.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Clinical Procedure & Standards in Area */}
      <section style={{ padding: '3.5rem 0', background: '#F8FAFC' }}>
        <div className="container" style={{ maxWidth: 980 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '2rem', alignItems: 'center' }}>
            {/* Left Content */}
            <div>
              <div className="section-badge" style={{ marginBottom: '0.5rem' }}>Clinical Excellence</div>
              <h2 style={{ fontSize: '1.65rem', fontWeight: 850, color: 'var(--primary-navy-950)', marginBottom: '1rem', lineHeight: 1.3 }}>
                Why Families in {page.area} Choose Xpress Nurse
              </h2>
              <p style={{ color: '#475569', lineHeight: 1.65, fontSize: '0.96rem', marginBottom: '1.5rem' }}>
                Whether it is post-surgical recovery, elderly bedridden care, or chronic therapy, Xpress Nurse brings certified clinical expertise to your bedside:
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.65rem' }}>
                  <div style={{ width: 22, height: 22, borderRadius: '50%', background: '#DEF7EC', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#03543F', flexShrink: 0, marginTop: 2 }}>
                    ✓
                  </div>
                  <div>
                    <strong style={{ fontSize: '0.92rem', color: '#0F172A' }}>Baseline Vitals Recorded Every Visit</strong>
                    <div style={{ fontSize: '0.84rem', color: '#52647A' }}>Every procedure begins with checking blood pressure, pulse rate, oxygen saturation (SpO2), and temperature.</div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.65rem' }}>
                  <div style={{ width: 22, height: 22, borderRadius: '50%', background: '#DEF7EC', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#03543F', flexShrink: 0, marginTop: 2 }}>
                    ✓
                  </div>
                  <div>
                    <strong style={{ fontSize: '0.92rem', color: '#0F172A' }}>Single-Use Sealed Medical Kits</strong>
                    <div style={{ fontSize: '0.84rem', color: '#52647A' }}>Strict aseptic protocol using hospital-grade single-use needles, catheters, IV cannulas, and sterile dressings.</div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.65rem' }}>
                  <div style={{ width: 22, height: 22, borderRadius: '50%', background: '#DEF7EC', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#03543F', flexShrink: 0, marginTop: 2 }}>
                    ✓
                  </div>
                  <div>
                    <strong style={{ fontSize: '0.92rem', color: '#0F172A' }}>Doctor Collaboration On-Demand</strong>
                    <div style={{ fontSize: '0.84rem', color: '#52647A' }}>Instant tele-doctor clearance available if an updated dose or prescription renewal is needed.</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Image */}
            <div>
              <div style={{
                borderRadius: 18,
                overflow: 'hidden',
                boxShadow: '0 16px 36px rgba(0,0,0,0.08)',
                border: '1px solid #E2E8F0',
                position: 'relative'
              }}>
                <img
                  src="/images/xpressnurse_team_uniforms.jpg"
                  alt={`Certified Nurses Serving ${page.area} wearing official Xpress Nurse uniforms`}
                  style={{
                    width: '100%',
                    height: 330,
                    objectFit: 'cover',
                    display: 'block'
                  }}
                />
                <div style={{
                  position: 'absolute',
                  bottom: 0,
                  left: 0,
                  right: 0,
                  background: 'linear-gradient(to top, rgba(4, 13, 26, 0.9) 0%, transparent 100%)',
                  padding: '16px 18px 12px',
                  color: '#fff',
                  fontSize: '0.84rem',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8
                }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#22C55E', display: 'inline-block' }}></span>
                  Official Xpress Nurse Clinical Staff &amp; Doctors serving {page.area}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Tele-Doctor Consultation Banner */}
      <section style={{ padding: '2.5rem 0', background: '#FFFFFF' }}>
        <div className="container" style={{ maxWidth: 960 }}>
          <div style={{
            background: 'linear-gradient(135deg, #040D1A 0%, #163B66 100%)',
            borderRadius: 18,
            padding: '2rem',
            color: '#FFFFFF',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: '1.75rem',
            alignItems: 'center',
            boxShadow: '0 12px 30px rgba(4, 13, 26, 0.15)'
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', color: '#38BDF8', fontSize: '0.84rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: '0.5rem' }}>
                <Stethoscope size={16} />
                <span>Doctor Teleconsultation & Clearance</span>
              </div>
              <h3 style={{ fontSize: '1.45rem', fontWeight: 850, color: '#FFFFFF', margin: '0 0 0.75rem' }}>
                Need a Prescription Before Your Nurse Visit?
              </h3>
              <p style={{ fontSize: '0.9rem', color: '#CBD5E1', lineHeight: 1.6, margin: 0 }}>
                If your prescription has expired or you need clinical dosage evaluation for {page.service}, our consulting MBBS / MD physicians evaluate patients online and issue instant valid digital prescriptions.
              </p>
            </div>

            <div style={{ textAlign: 'center', background: 'rgba(255, 255, 255, 0.08)', padding: '1.5rem', borderRadius: 14, border: '1px solid rgba(255, 255, 255, 0.15)' }}>
              <div style={{ fontSize: '0.82rem', color: '#94A3B8', textTransform: 'uppercase', fontWeight: 700 }}>
                Online Tele-Doctor Consult
              </div>
              <div style={{ fontSize: '2rem', fontWeight: 850, color: '#FFFFFF', margin: '0.25rem 0' }}>
                {consultationFee ? `₹${consultationFee}` : 'Online consultation'}
              </div>
              <div style={{ fontSize: '0.78rem', color: '#38BDF8', marginBottom: '1rem' }}>
                Instant Video / Audio Clinical Review
              </div>
              <button
                type="button"
                onClick={() => onOpenBookingForService('doctor-consult', page.area)}
                className="btn btn-primary"
                style={{
                  width: '100%',
                  padding: '0.65rem 1rem',
                  fontSize: '0.9rem',
                  fontWeight: 800,
                  borderRadius: 8
                }}
              >
                Book Doctor Consult →
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 6. Local FAQ Accordion */}
      <section style={{ padding: '3.5rem 0', background: '#F8FAFC', borderTop: '1px solid #E2E8F0', borderBottom: '1px solid #E2E8F0' }}>
        <div className="container" style={{ maxWidth: 840 }}>
          <div style={{ textAlign: 'center', marginBottom: '2.5rem' }}>
            <div className="section-badge" style={{ margin: '0 auto 0.5rem' }}>Frequently Asked Questions</div>
            <h2 style={{ fontSize: '1.85rem', fontWeight: 850, color: 'var(--primary-navy-950)', margin: '0 0 0.5rem' }}>
              Frequently Asked Questions About {page.service} in {page.area}
            </h2>
            <p style={{ color: '#52647A', fontSize: '0.94rem', margin: 0 }}>
              Helpful information on doorstep nursing visits in your neighborhood.
            </p>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {faqs.map((faq, idx) => {
              const isOpen = openFaqIndex === idx;
              return (
                <div 
                  key={idx}
                  style={{
                    background: '#FFFFFF',
                    borderRadius: 12,
                    border: '1px solid #E2E8F0',
                    overflow: 'hidden',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.02)'
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                    style={{
                      width: '100%',
                      padding: '1.15rem 1.4rem',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      background: 'none',
                      border: 'none',
                      textAlign: 'left',
                      cursor: 'pointer',
                      fontSize: '1rem',
                      fontWeight: 800,
                      color: '#0F172A',
                      gap: '0.75rem'
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <HelpCircle size={18} style={{ color: '#08689B', flexShrink: 0 }} />
                      <span>{faq.q}</span>
                    </span>
                    <ChevronDown 
                      size={18} 
                      style={{ 
                        color: '#52647A',
                        transform: isOpen ? 'rotate(180deg)' : 'none',
                        transition: 'transform 0.2s ease',
                        flexShrink: 0
                      }} 
                    />
                  </button>
                  {isOpen && (
                    <div style={{
                      padding: '0 1.4rem 1.25rem 2.75rem',
                      color: '#475569',
                      fontSize: '0.92rem',
                      lineHeight: 1.65,
                      borderTop: '1px solid #F1F5F9'
                    }}>
                      {faq.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 7. Hyper-Local Internal Links Web (Google SEO Anchor Web) */}
      <section style={{ padding: '3.5rem 0', background: '#FFFFFF' }}>
        <div className="container" style={{ maxWidth: 980 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '2.5rem' }}>
            {/* Related Services in this Area */}
            <div>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#0F172A', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <HeartPulse size={18} style={{ color: '#E11D48' }} />
                <span>Other Nursing Services in {page.area}</span>
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                {relatedServices.map((rel) => (
                  <a
                    key={rel.slug}
                    href={`/${rel.slug}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate(`/${rel.slug}`);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '0.75rem 1rem',
                      background: '#F8FAFC',
                      borderRadius: 10,
                      border: '1px solid #E2E8F0',
                      textDecoration: 'none',
                      color: '#0F172A',
                      fontWeight: 700,
                      fontSize: '0.88rem',
                      transition: 'all 0.2s ease'
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.borderColor = '#08689B')}
                    onMouseLeave={(e) => (e.currentTarget.style.borderColor = '#E2E8F0')}
                  >
                    <span>{rel.service} in {rel.area}</span>
                    <ArrowRight size={14} style={{ color: '#08689B' }} />
                  </a>
                ))}
              </div>
              <div style={{ marginTop: '0.85rem' }}>
                <button
                  type="button"
                  onClick={() => onOpenBookingForService('', page.area)}
                  style={{
                    width: '100%',
                    padding: '0.8rem 1.25rem',
                    background: '#08689B',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: 10,
                    fontWeight: 800,
                    fontSize: '0.92rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.5rem',
                    boxShadow: '0 4px 12px rgba(2, 132, 199, 0.25)'
                  }}
                >
                  <Sparkles size={16} />
                  <span>Book Other Services in {page.area}</span>
                  <ArrowRight size={15} />
                </button>
              </div>
            </div>

            {/* Same Service in Nearby Localities */}
            <div>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#0F172A', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <MapPin size={18} style={{ color: '#08689B' }} />
                <span>{page.service} in Nearby Areas</span>
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                {nearbyAreaPages.map((near) => (
                  <a
                    key={near.slug}
                    href={`/${near.slug}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate(`/${near.slug}`);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '0.75rem 1rem',
                      background: '#F8FAFC',
                      borderRadius: 10,
                      border: '1px solid #E2E8F0',
                      textDecoration: 'none',
                      color: '#0F172A',
                      fontWeight: 700,
                      fontSize: '0.88rem',
                      transition: 'all 0.2s ease'
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.borderColor = '#08689B')}
                    onMouseLeave={(e) => (e.currentTarget.style.borderColor = '#E2E8F0')}
                  >
                    <span>{near.service} in {near.area}</span>
                    <ArrowRight size={14} style={{ color: '#08689B' }} />
                  </a>
                ))}
              </div>
            </div>
          </div>

          {/* Citywide All 35 Areas Explorer */}
          <div style={{ marginTop: '3.5rem', paddingTop: '2rem', borderTop: '1px solid #E2E8F0' }}>
            <h4 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#334155', marginBottom: '0.85rem' }}>
              Xpress Nurse Serves All 35 Neighborhoods Across Hyderabad:
            </h4>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
              {HYDERABAD_AREAS.map((area) => {
                const areaGeneralSlug = `nursing-services-${area.toLowerCase().trim().replace(/\s+/g, '-')}`;
                return (
                  <a
                    key={area}
                    href={`/${areaGeneralSlug}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate(`/${areaGeneralSlug}`);
                    }}
                    style={{
                      padding: '0.3rem 0.65rem',
                      background: area === page.area ? '#08689B' : '#F1F5F9',
                      color: area === page.area ? '#FFFFFF' : '#475569',
                      borderRadius: 9999,
                      fontSize: '0.78rem',
                      fontWeight: area === page.area ? 800 : 600,
                      textDecoration: 'none',
                      border: area === page.area ? 'none' : '1px solid #E2E8F0'
                    }}
                  >
                    {area}
                  </a>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 8. Bottom Sticky Quick Action Bar on Mobile */}
      <div className="local-seo-bottom-bar mobile-only-cta" style={{
        position: 'fixed',
        bottom: 0,
        left: 0,
        right: 0,
        zIndex: 850,
        background: '#FFFFFF',
        borderTop: '1px solid #E2E8F0',
        padding: '0.65rem 1rem',
        display: 'flex',
        alignItems: 'center',
        gap: '0.5rem',
        boxShadow: '0 -4px 16px rgba(0,0,0,0.08)'
      }}>
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noreferrer"
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.35rem',
            background: '#F0FDF4',
            border: '1px solid #86EFAC',
            color: '#15803D',
            padding: '0.6rem 0.5rem',
            borderRadius: 8,
            fontSize: '0.84rem',
            fontWeight: 700,
            textDecoration: 'none'
          }}
        >
          <MessageCircle size={16} style={{ color: '#25D366' }} />
          <span>WhatsApp</span>
        </a>

        <button
          type="button"
          onClick={() => onOpenBookingForService(page.serviceId, page.area)}
          style={{
            flex: 2,
            background: '#08689B',
            color: '#FFFFFF',
            border: 'none',
            padding: '0.65rem 0.75rem',
            borderRadius: 8,
            fontSize: '0.88rem',
            fontWeight: 800,
            cursor: 'pointer'
          }}
        >
          Book in {page.area} (₹{page.indicativePrice})
        </button>

        <button
          type="button"
          onClick={() => onOpenBookingForService('', page.area)}
          style={{
            flex: 1.2,
            background: '#F0F9FF',
            color: '#08689B',
            border: '1px solid #BAE6FD',
            padding: '0.65rem 0.5rem',
            borderRadius: 8,
            fontSize: '0.78rem',
            fontWeight: 700,
            cursor: 'pointer',
            whiteSpace: 'nowrap'
          }}
        >
          Other Services
        </button>
      </div>
    </div>
  );
};
