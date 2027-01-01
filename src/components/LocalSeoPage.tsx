import React, { useEffect, useState } from 'react';
import type { ServiceItem } from '../types';
import { MapPin, ShieldCheck, Clock, PhoneCall, MessageCircle, ArrowRight, ChevronRight, ChevronDown, HeartPulse, Calendar, Stethoscope } from 'lucide-react';
import { 
  HyderabadSeoPage, 
  getRelatedServicesForArea, 
  getNearbyAreaPagesForService,
  HYDERABAD_SEO_PAGES
} from '../data/hyderabadSeoPages';

interface LocalSeoPageProps {
  page: HyderabadSeoPage;
  services: ServiceItem[];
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
  services,
  consultationFee,
  onNavigate,
  onOpenBookingForService
}) => {
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  const general = page.service === 'Home Nursing Services';
  const serviceId = general ? '' : page.service.startsWith('Lab Sample') ? 'lab-diagnostics' : page.serviceId;
  const doctor = serviceId === 'doctor-consult';
  const service = services.find(item => item.id === serviceId);
  const homePrices = services.filter(item => item.id !== 'doctor-consult')
    .map(item => item.priceNumber ?? item.singleVisitPrice ?? 0).filter(value => value > 0);
  const amount = general ? (homePrices.length ? Math.min(...homePrices) : undefined)
    : service?.priceNumber ?? service?.singleVisitPrice;
  const price = amount ? `${general || serviceId === 'wound-dressing' ? 'From ' : ''}₹${amount.toLocaleString('en-IN')}` : 'Price on request';
  const book = () => onOpenBookingForService(service ? serviceId : '', page.area);
  const action = general ? 'Choose a service' : doctor ? 'Book consultation' : 'Book a home visit';
  const visit = doctor ? 'consultation' : 'visit';
  const rx = service?.prescriptionRequired;
  const prescription = general || rx == null
    ? 'Requirements vary by service. Choose a procedure to see what to bring.'
    : rx ? 'Attach a photo or PDF of your prescription when you book.' : 'You can book without uploading a prescription.';
  const faqs = [
    {q: `How much does ${page.service} cost in ${page.area}?`,
      a: amount ? `${price}. Check the estimate in your booking summary before you confirm. No advance payment is required.` : 'Call or message us for an estimate before booking.'},
    {q: `How do I choose a time for my ${visit}?`, a: 'Select the earliest available time or choose a date and a two-hour window. Our team will contact you to confirm availability.'},
    {q: 'Do I need a prescription?', a: prescription},
    {q: `Can I book on weekends in ${page.area}?`, a: 'Yes. We accept bookings seven days a week, including weekends and public holidays.'},
    {q: 'Can I book for a family member?', a: 'Yes. Choose “Someone else” and enter the patient’s name, age, address and a contact number.'},
    {q: 'Is Express Nurse the same as Xpress Nurse?', a: 'Xpress Nurse is our official name. You may also know us as Express Nurse.'}
  ];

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
          "priceRange": amount ? price : undefined,
          "image": "https://www.xpressnurse.in/images/Xpressnurse%20Healthcare%20Logo.png",
          "description": `${page.metaDescription} Also known as Express Nurse ${page.area}.`,
          "address": {
            "@type": "PostalAddress",
            "streetAddress": `${page.area}`,
            "addressLocality": "Hyderabad",
            "addressRegion": "Telangana",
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
          "mainEntity": faqs.map(({q, a}) => ({
            "@type": "Question", name: q, acceptedAnswer: {"@type": "Answer", text: a}
          }))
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
  }, [page, price, prescription]);

  const relatedServices = getRelatedServicesForArea(page.area, page.slug);
  const nearbyAreaPages = getNearbyAreaPagesForService(page.service, page.area, page.slug);

  const image = general ? '/images/hero_home_nursing.jpg' : getServiceImage(page.service, serviceId);
  const whatsappUrl = 'https://wa.me/917569657371?text=' + encodeURIComponent(
    `Hi Xpress Nurse, I am interested in ${page.service} in ${page.area}, Hyderabad. Can you confirm the price and availability?`
  );
  const steps = [
    [general ? 'Choose your service' : 'Enter patient details', general ? 'Select a procedure and check its price.' : 'Book for yourself or someone else with a contact number and address.'],
    ['Choose a time', `Request the earliest available ${visit} or schedule a two-hour window.`],
    ['Review and confirm', `Check your details and price. Our team will contact you to confirm your ${visit}.`]
  ];
  const localLink = (item:HyderabadSeoPage, label:string) =>
    <a key={item.slug} href={`/${item.slug}`} onClick={e=>{
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      onNavigate('/'+item.slug);
    }}>{label}<ChevronRight size={16}/></a>;

  return <div className="local-seo-page-root area-page">
    <section className="area-intro">
      <nav className="container area-trail" aria-label="Breadcrumb">
        <a href="/" onClick={e=>{e.preventDefault();onNavigate('/')}}>Home</a>
        <ChevronRight size={15}/> Hyderabad <ChevronRight size={15}/> {page.area}
      </nav>
      <div className="container area-grid">
        <div className="area-copy">
          <span className="care-kicker">{page.zone} · 7 days a week</span>
          <h1>{page.service} <em>in {page.area}, Hyderabad</em></h1>
          <p>{doctor ? 'Speak to a doctor by phone or video from home.' : general ? 'Get help with injections, IV infusions, wound dressing and other nursing needs at home.' : `Book a verified nurse for ${page.service.toLowerCase()} near ${page.landmarks.slice(0,2).join(' and ')}.`}</p>
          <div className="area-price"><strong>{price}</strong> No advance payment</div>
          <div className="visit-actions">
            <button onClick={book}>{action}<ArrowRight size={18}/></button>
            <a href={whatsappUrl} target="_blank" rel="noreferrer"><MessageCircle size={19}/>WhatsApp</a>
          </div>
          <div className="visit-call">Questions? <a href="tel:+917569657371"><PhoneCall size={16}/> +91 75696 57371</a></div>
        </div>
        <div className="visit-photo">
          <div className="visit-frame"><img src={image} alt={page.h1} aria-hidden="false"/></div>
          <div className="visit-trust"><ShieldCheck size={26}/><div>{doctor ? 'Online consultation' : 'Verified nurses'}<small>{doctor ? 'Phone or video' : 'B.Sc & GNM qualified'}</small></div></div>
        </div>
      </div>
    </section>
    <div className="area-band"><div className="container"><MapPin/><div><strong>Serving {page.area}</strong><p>{page.landmarks.join(' · ')}</p></div></div></div>
    <section className="container area-block">
      <span className="care-kicker">How it works</span>
      <h2>Your {visit} in <em>three steps</em></h2>
      <div className="area-steps">
        {steps.map(([title,text],i)=><article key={title}><span>0{i+1}</span><h3>{title}</h3><p>{text}</p></article>)}
      </div>
    </section>
    <section className="area-standards">
      <div className="container area-grid">
        <img loading="lazy" src="/images/xpressnurse_team_uniforms.jpg" alt={`Xpress Nurse team serving ${page.area}`}/>
        <div>
          <span className="care-kicker">Our standards</span>
          <h2>Care for families in <em>{page.area}</em></h2>
          <p><ShieldCheck/>{doctor ? 'Discuss your symptoms and medication with a doctor online.' : 'Our nurses bring sealed, single-use supplies and open them in front of you.'}</p>
          <p><Clock/>Choose your time and pay after your {visit}.</p>
          <p><HeartPulse/>{prescription}</p>
          <button className="area-link" onClick={()=>onOpenBookingForService('',page.area)}>Explore all services <ArrowRight size={18}/></button>
        </div>
      </div>
    </section>
    <section className="container area-block area-questions" id="faq">
      <div>
        <span className="care-kicker">Frequently asked questions</span>
        <h2>Before you <em>book</em></h2>
        <p>{page.service} in {page.area}</p>
      </div>
      <div>{faqs.map(({q,a},i)=><div className="area-faq" key={q}>
        <button aria-expanded={i===openFaqIndex} aria-controls={`faq-${i}`} onClick={()=>setOpenFaqIndex(i===openFaqIndex?null:i)}>{q}<ChevronDown size={18}/></button>
        <p id={`faq-${i}`} hidden={i!==openFaqIndex}>{a}</p>
      </div>)}</div>
    </section>
    <div className="container area-final">
      <div><Stethoscope/><h2>{doctor ? 'Speak to a doctor' : 'Need a prescription?'}</h2>
        <p>A doctor can assess you online and prescribe medication if appropriate.</p></div>
      <button onClick={()=>onOpenBookingForService('doctor-consult',page.area)}>Consult a doctor {consultationFee ? `· ₹${consultationFee}` : ''}</button>
    </div>
    <section className="container area-block">
      <div className="area-directory">
        <div><h3>Other services in {page.area}</h3>{relatedServices.map(item=>localLink(item,item.service))}</div>
        <div><h3>{page.service} in nearby areas</h3>{nearbyAreaPages.map(item=>localLink(item,item.area))}</div>
      </div>
      <details className="area-listing"><summary>All Hyderabad service areas</summary>
        <div>{HYDERABAD_SEO_PAGES.filter(item=>item.service==='Home Nursing Services').map(item=>localLink(item,item.area))}</div>
      </details>
      <div className="area-end"><span>{page.service} · {page.area}</span><button onClick={book}><Calendar size={19}/>{action}</button></div>
    </section>
  </div>;
};
