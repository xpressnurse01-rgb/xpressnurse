import { AppUser, NurseLead } from '../types';

// Both portals use the same saved bill and configured partner rate.
export function getPartnerCommission(lead: NurseLead, partner?: AppUser | null) {
  const configuredRate = partner?.commissionPercent ?? lead.partnerCommissionPercent;
  const rate = Number.isFinite(Number(configuredRate)) ? Math.max(0, Number(configuredRate)) : 0;
  const billed = Math.max(0, Number(lead.billedAmount) || 0);
  const amount = lead.status === 'Rejected' ? 0 : configuredRate != null
    ? Math.round(billed * rate / 100)
    : Math.max(0, Number(lead.referralCommissionRupees) || 0);
  return { rate, billed, amount };
}
