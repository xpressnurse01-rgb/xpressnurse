import React from 'react';
import { ArrowRight, MessageCircle, Phone, ShieldCheck, CalendarDays, Wallet, MapPin } from 'lucide-react';
import '../styles/home-intro.css';

interface HeroProps {
  onOpenBooking: () => void;
  onOpenQrModal: () => void;
}

const slides = [
  ['hero_home_nursing', 'Home nursing'],
  ['services/saline-infusion', 'IV infusions'],
  ['services/wound-dressing', 'Wound dressing'],
  ['services/foleys-catheter', 'Catheter care'],
  ['services/ryles-tube', 'Feeding tube care'],
  ['services/suture-removal', 'Suture removal'],
  ['services/lab-diagnostics', 'Lab sample collection'],
  ['services/doctor-consult', 'Online doctor consultation'],
  ['services/injection-administration', 'Injections'],
  ['services/personalized-nursing', 'Personalized nursing'],
];

export const Hero: React.FC<HeroProps> = ({ onOpenBooking }) => {
  const [index, setIndex] = React.useState(0);

  React.useEffect(() => {
    const timer = window.setTimeout(() => setIndex((index + 1) % slides.length), 2000);
    return () => window.clearTimeout(timer);
  }, [index]);

  return (
    <section className="home-intro" id="home" aria-labelledby="home-title">
      <div className="container visit-layout">
      <div className="visit-photo">
        <div className="visit-frame">
        {slides.map(([file, label], i) => (
          <img key={file} src={`/images/${file}.jpg`} alt={label}
            aria-hidden={i !== index} />
        ))}
        </div>
        <svg className="visit-pulse" viewBox="0 0 210 115" fill="none" aria-hidden="true">
          <path d="M4 64H36L46 49L58 86L74 25L89 64H112C165 24 121 4 115 32C91 -5 65 38 112 64C141 81 167 73 205 52" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
        <div className="visit-trust"><ShieldCheck size={30}/><div>Verified nurses<small>B.Sc &amp; GNM qualified</small></div></div>
      </div>
        <div className="visit-copy">
          <div className="visit-area">Home visits across Hyderabad</div>
          <h1 id="home-title">Expert nursing,<br /><em>right at home.<svg viewBox="0 0 310 22" aria-hidden="true"><path d="M5 18 Q132 -6 305 11 Q166 8 5 22Z" fill="currentColor"/></svg></em></h1>
          <p>Book a qualified nurse for injections, IV infusions, wound care and more, in the comfort of your home.</p>
          <div className="visit-actions">
            <button type="button" onClick={onOpenBooking}>Book a Home Visit <ArrowRight size={20} /></button>
            <a href="https://wa.me/917569657371?text=Hi%20Xpress%20Nurse,%20I%20would%20like%20to%20request%20home%20nursing%20care.">
              <MessageCircle size={20} /> WhatsApp
            </a>
          </div>
          <div className="visit-call">Prefer to call? <a href="tel:+917569657371"><Phone size={16} />+91 75696 57371</a></div>
        </div>
      </div>
      <div className="visit-facts">
        <div className="container">
          <div><CalendarDays/><span>7 days a week<small>Choose your visit time</small></span></div>
          <div><MapPin/><span>Local nurses<small>Matched by location</small></span></div>
          <div><Wallet/><span>Pay after care<small>No advance payment</small></span></div>
        </div>
      </div>
    </section>
  );
};
