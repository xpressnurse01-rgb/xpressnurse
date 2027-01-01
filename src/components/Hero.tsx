import React from 'react';
import { ChevronLeft, ChevronRight, ArrowRight, MessageCircle, Phone, ShieldCheck } from 'lucide-react';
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
      <div className="visit-photo">
        {slides.map(([file, label], i) => (
          <img key={file} src={`/images/${file}.jpg`} alt={label}
            aria-hidden={i !== index} />
        ))}
      </div>
      <div className="container">
        <div className="visit-copy">
          <div className="visit-area">Serving Hyderabad · 7 days a week</div>
          <h1 id="home-title">Expert nursing<br /><span>care at home.</span></h1>
          <p>From injections and IV infusions to wound care, our verified nurses bring professional care to your doorstep.</p>
          <div className="visit-actions">
            <button type="button" onClick={onOpenBooking}>Book a Home Visit <ArrowRight size={20} /></button>
            <a href="https://wa.me/917569657371?text=Hi%20Xpress%20Nurse,%20I%20would%20like%20to%20request%20home%20nursing%20care.">
              <MessageCircle size={20} /> WhatsApp
            </a>
          </div>
          <div className="visit-call">Prefer to call? <a href="tel:+917569657371"><Phone size={16} />+91 75696 57371</a></div>
        </div>
        <div className="visit-trust"><ShieldCheck size={27} /> B.Sc &amp; GNM qualified nurses</div>
        <div className="visit-slider" role="group" aria-label="Service slideshow">
          <button aria-label="Previous slide" onClick={() => setIndex((index + slides.length - 1) % slides.length)}><ChevronLeft /></button>
          <span>{slides[index][1]} &middot; {index + 1}/{slides.length}</span>
          <button aria-label="Next slide" onClick={() => setIndex((index + 1) % slides.length)}><ChevronRight /></button>
        </div>
      </div>
    </section>
  );
};
