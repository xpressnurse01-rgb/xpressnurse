import React, { useState } from 'react';
import { ServiceId, ServiceItem } from '../types';
import { ArrowRight, Bandage, CheckCircle2, Droplets, FileText, HeartPulse, LayoutGrid, Search, Stethoscope, Syringe, X } from 'lucide-react';

interface ServicesSectionProps {
  services?: ServiceItem[];
  onSelectServiceToBook: (serviceId: ServiceId) => void;
}

const categories = [
  { label: 'All services', icon: LayoutGrid, match: /.*/ },
  { label: 'IV & injections', icon: Syringe, match: /infusion|injection|saline|\biv\b/i },
  { label: 'Wound care', icon: Bandage, match: /wound|dressing|suture|staple/i },
  { label: 'Catheters & tubes', icon: Droplets, match: /catheter|tube|ryles/i },
  { label: 'Tests & vitals', icon: HeartPulse, match: /vitals|lab|blood test|health assessment/i },
  { label: 'Doctor consult', icon: Stethoscope, match: /doctor|consultation/i },
];

function servicePrice(service: ServiceItem) {
  const amount = service.priceNumber ?? service.singleVisitPrice;
  if (!amount || service.id === 'other') {
    const quote = service.indicativePrice?.replace(/\s*•?\s*₹0$/, '').trim();
    return { value: quote || 'Price on request', note: '', variable: true };
  }
  const wound = service.id === 'wound-dressing';
  return {
    value: (wound ? 'From ' : '') + '₹' + amount.toLocaleString('en-IN'),
    note: wound ? 'Varies by wound' : 'Zero advance',
    variable: false,
  };
}

export const ServicesSection: React.FC<ServicesSectionProps> = ({ services = [], onSelectServiceToBook }) => {
  const [category, setCategory] = useState(0);
  const [query, setQuery] = useState('');
  const terms = query.trim().toLowerCase().split(/\s+/);
  const results = services.filter(service => {
    const name = [service.id, service.title].join(' ');
    const text = [name, service.subtitle, service.description].join(' ').toLowerCase();
    return categories[category].match.test(name) && terms.every(term => text.includes(term));
  });

  return (
    <section className="care-catalog" id="services" aria-labelledby="catalog-heading">
      <div className="container">
        <div className="catalog-heading">
          <div>
            <span className="care-kicker">Our services</span>
            <h2 id="catalog-heading">Find the <em>right care</em></h2>
            <p>Compare prices and see when a prescription is needed.</p>
          </div>
          <div className="care-search">
            <Search size={21} />
            <input aria-label="Search services" placeholder="Search injections, IV, wound care…" value={query}
              onChange={event => setQuery(event.target.value)} />
            {query && <button aria-label="Clear search" onClick={() => setQuery('')}><X size={19} /></button>}
          </div>
        </div>
        <div className="care-filters" role="group" aria-label="Filter services">
          {categories.map(({ label, icon: Icon }, i) => (
            <button key={label} aria-pressed={category === i} onClick={() => setCategory(i)}>
              <Icon size={17} />{label}
            </button>
          ))}
        </div>
        <span className="care-live" role="status">{results.length} services found</span>
        <div className="care-grid">
          {results.map(service => {
            const price = servicePrice(service);
            const rx = service.prescriptionRequired;
            return (
              <article className="care-item" key={service.id}>
                <div className="care-image">
                  <img loading="lazy" alt="" src={service.imageUrl || service.thumbnailUrl || '/images/hero_home_nursing.jpg'}
                    onError={event => {
                      if (!event.currentTarget.src.endsWith('/images/hero_home_nursing.jpg')) {
                        event.currentTarget.src = '/images/hero_home_nursing.jpg';
                      }
                    }} />
                </div>
                <div className="care-info">
                  <span className={rx ? 'care-tag needs-rx' : 'care-tag'}>
                    {rx ? <FileText size={14} /> : <CheckCircle2 size={14} />}
                    {rx ? 'Prescription required' : 'Direct booking'}
                  </span>
                  <h3>{service.title}</h3>
                  <p>{service.subtitle}</p>
                </div>
                <div className="care-rate">
                  <div className={price.variable ? 'care-quote' : ''}>
                    <strong>{price.value}</strong>
                    {price.note && <small>{price.note}</small>}
                  </div>
                  <button aria-label={`Book ${service.title}`} onClick={() => onSelectServiceToBook(service.id)}>
                    {service.id === 'doctor-consult' ? 'Consult' : 'Book visit'} <ArrowRight size={17} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
        {!results.length && <div className="care-empty">
          <p>{services.length ? 'No matching services. Try another name or category.' : 'Services are currently unavailable.'}</p>
          {services.length > 0 && <button onClick={() => { setQuery(''); setCategory(0); }}>Show all services</button>}
        </div>}
      </div>
    </section>
  );
};
