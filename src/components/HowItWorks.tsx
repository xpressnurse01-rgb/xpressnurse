import React from 'react';
import { CalendarCheck, Navigation, UserCheck, ArrowRight, Sparkles } from 'lucide-react';

export const HowItWorks: React.FC = () => {
  const steps = [
    {
      num: '01',
      icon: <CalendarCheck size={24} />,
      title: 'Choose your service',
      text: 'Choose a procedure and check the price. No advance payment is needed.'
    },
    {
      num: '02',
      icon: <Navigation size={24} />,
      title: 'Share your address',
      text: 'Enter your address or use your current location. Attach a prescription if required.'
    },
    {
      num: '03',
      icon: <UserCheck size={24} />,
      title: 'Meet your nurse',
      text: 'A verified nurse visits you with the supplies for your procedure. Pay after your visit.'
    }
  ];

  return (
    <section className="section-spacing how-it-works-section" id="how-it-works">
      <div className="container">
        <div className="section-header text-center reveal-on-scroll">
          <span className="section-badge">
            <Sparkles size={13} />
            <span>How it works</span>
          </span>
          <h2 className="section-title">Book a home visit in three steps</h2>
          <p className="section-subtitle">
            Reliable, timely hospital-grade nursing delivered to your home without complex paperwork.
          </p>
        </div>

        <div className="how-it-works-grid">
          {steps.map((step, idx) => (
            <div key={step.num} className={`step-card-editorial reveal-on-scroll reveal-delay-${idx + 1}`}>
              <div className="step-card-top">
                <div className="step-icon-wrapper">
                  {step.icon}
                </div>
                <span className="step-capsule-badge">Step {step.num}</span>
              </div>
              <h3 className="step-card-title">{step.title}</h3>
              <p className="step-card-desc">{step.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
