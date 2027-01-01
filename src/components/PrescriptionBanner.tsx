import React from 'react';
import { ArrowRight, FileCheck, Stethoscope, Sparkles } from 'lucide-react';

interface PrescriptionBannerProps {
  onDoctorConsultClick: () => void;
}

export const PrescriptionBanner: React.FC<PrescriptionBannerProps> = ({ onDoctorConsultClick }) => {
  return (
    <div className="rx-editorial-strip">
      <div className="container">
        <div className="rx-strip-card reveal-on-scroll">
          <div className="rx-strip-left">
            <div className="rx-icon-badge">
              <FileCheck size={18} />
            </div>
            <div className="rx-text-wrap">
              <span className="rx-eyebrow">When do I need a prescription?</span>
              <p className="rx-message">
                A valid doctor’s prescription is required for IV infusions, catheterization, Ryles tube, and suture removal. 
                <span className="rx-highlight"> Need help? Speak to a doctor online.</span>
              </p>
            </div>
          </div>

          <button
            onClick={onDoctorConsultClick}
            className="rx-consult-cta"
          >
            <Stethoscope size={15} />
            <span>Consult a doctor</span>
            <ArrowRight size={14} />
          </button>
        </div>
      </div>
    </div>
  );
};
