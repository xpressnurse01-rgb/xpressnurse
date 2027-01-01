import React from 'react';
import { 
  Award, 
  ShieldCheck, 
  Clock, 
  BadgePercent, 
  HeartHandshake, 
  Sparkles,
  ChevronDown
} from 'lucide-react';

export const WhyChooseUs: React.FC = () => {
  const pillars = [
    {
      icon: <Award size={22} />,
      title: 'Trained & Experienced Nurses',
      description: 'Our B.Sc and GNM nurses have experience in hospital wards and intensive care units.'
    },
    {
      icon: <ShieldCheck size={22} />,
      title: 'Hygienic & Safe Procedures',
      description: 'Nurses bring sealed, sterile supplies and open them in front of you.'
    },
    {
      icon: <Clock size={22} />,
      title: 'Local nurse visits',
      description: 'We assign the nearest available verified nurse to your home.'
    },
    {
      icon: <BadgePercent size={22} />,
      title: 'Fair, Transparent Charges',
      description: 'Clear, upfront charges inclusive of sterile consumables and nurse visit. Pay safely at home only after your procedure is successfully completed.'
    },
    {
      icon: <Sparkles size={22} />,
      title: 'Available Every Day of the Week',
      description: 'Book a home visit any day of the week or speak to a doctor online.'
    },
    {
      icon: <HeartHandshake size={22} />,
      title: 'Compassionate & Reliable Care',
      description: 'Our nurses explain each step and take time to answer your questions.'
    }
  ];

  return (
    <section className="section-spacing why-us-editorial-section" id="why-us">
      <div className="container family-layout">
        <div className="family-photo">
          <img src="/images/hero_home_nursing_backup.jpg" alt="A nurse checking a patient's pulse at home" loading="lazy" />
        </div>
        <div className="family-copy">
          <span className="care-kicker">Our standards</span>
          <h2>Why families choose <em>Xpress Nurse</em></h2>
          {pillars.map((pillar, i) => (
            <details key={pillar.title} open={i === 0}>
              <summary>{pillar.icon}{pillar.title}<ChevronDown size={18}/></summary>
              <p>{pillar.description}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
};
