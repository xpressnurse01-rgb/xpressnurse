import React from 'react';
import { Video, CheckCircle2, ArrowRight, Clock, ShieldCheck, Stethoscope, PhoneCall } from 'lucide-react';

interface DoctorConsultSectionProps {
  onOpenBookingDoctor: () => void;
}

export const DoctorConsultSection: React.FC<DoctorConsultSectionProps> = ({ onOpenBookingDoctor }) => {
  return (
    <section className="section-spacing doctor-consult-section" id="doctor-consult">
      <div className="container">
        <div className="doctor-hero-box reveal-on-scroll">
          <div className="doctor-hero-grid">
            {/* Left Content */}
            <div className="doctor-hero-content">
              <div className="doctor-eyebrow-pill">
                <Stethoscope size={14} />
                <span>Online consultation</span>
              </div>

              <h2 className="doctor-section-title">
                Talk to a doctor <br />
                <span className="doctor-highlight-sky">from home.</span>
              </h2>

              <p className="doctor-section-lead">
                Discuss your symptoms and medications by phone or video. If appropriate, your doctor can send a digital prescription on WhatsApp.
              </p>

              <div className="doctor-features-grid">
                <div className="doctor-feature-item">
                  <CheckCircle2 size={16} className="feature-check" />
                  <span>Phone or video appointment</span>
                </div>
                <div className="doctor-feature-item">
                  <CheckCircle2 size={16} className="feature-check" />
                  <span>Coordination with your visiting nurse</span>
                </div>
                <div className="doctor-feature-item">
                  <CheckCircle2 size={16} className="feature-check" />
                  <span>Medication Guidance &amp; Symptom Review</span>
                </div>
                <div className="doctor-feature-item">
                  <CheckCircle2 size={16} className="feature-check" />
                  <span>Certified Medical Practitioners</span>
                </div>
              </div>

              <div className="doctor-cta-group">
                <button onClick={onOpenBookingDoctor} className="doctor-main-pill-btn">
                  <Video size={17} />
                  <span>Talk to a Doctor</span>
                  <ArrowRight size={15} />
                </button>

                <a
                  href="https://wa.me/917569657371?text=Hi%20Xpress%20Nurse,%20I%20would%20like%20to%20consult%20a%20doctor%20online%20for%20a%20home%20nursing%20prescription."
                  target="_blank"
                  rel="noreferrer"
                  className="doctor-ghost-pill-btn"
                >
                  <PhoneCall size={15} />
                  <span>WhatsApp: 75696 57371</span>
                </a>
              </div>
            </div>

            <img className="consult-photo" src="/images/services/doctor-consult.jpg"
              loading="lazy" alt="Doctor holding a tablet for an online consultation" />
          </div>
        </div>
      </div>
    </section>
  );
};
