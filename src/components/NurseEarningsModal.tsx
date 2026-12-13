import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { X } from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { calculateNursePayout } from '../lib/nurseCalculations';
import type { NurseEarningsChange, NurseProfile } from '../types';

interface NurseEarningsModalProps {
  nurse: NurseProfile;
  automaticReceived: number;
  automaticPending: number;
  onSave: (id: string, change: NurseEarningsChange) => Promise<void>;
  onClose: () => void;
}

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0 });
const balanceLimit = 999999999.99;

export function NurseEarningsModal({ nurse, automaticReceived, automaticPending, onSave, onClose }: NurseEarningsModalProps) {
  const previousReceived = nurse.receivedEarningsOverride ?? null;
  const previousPending = nurse.pendingEarningsOverride ?? null;
  const received = previousReceived ?? automaticReceived;
  const automaticTotalEarned = automaticReceived + automaticPending;
  const currentAutomaticPending = Math.max(0, automaticTotalEarned - received);
  const pending = previousPending ?? currentAutomaticPending;
  const [mode, setMode] = useState<'payout' | 'adjust'>('payout');
  const [amount, setAmount] = useState('');
  const [receivedInput, setReceivedInput] = useState(previousReceived?.toString() ?? '');
  const [pendingInput, setPendingInput] = useState(previousPending?.toString() ?? '');
  const [reason, setReason] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDivElement>(null);
  useBodyScrollLock(true);

  useEffect(() => {
    const opener = document.activeElement;
    dialog.current?.focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  const payout = calculateNursePayout(received, pending, Number(amount));
  const adjustedReceived = receivedInput === '' ? null : Number(receivedInput);
  const adjustedPending = pendingInput === '' ? null : Number(pendingInput);
  const adjustmentChanged = adjustedReceived !== previousReceived || adjustedPending !== previousPending;

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (isSaving || !reason.trim()) return;
    setError('');
    if (mode === 'payout' && (!payout || payout.received > balanceLimit)) {
      setError('Enter an amount greater than ₹0 and no more than the amount still owed.');
      return;
    }
    if (mode === 'adjust' && !adjustmentChanged) return;
    setIsSaving(true);
    try {
      await onSave(nurse.id, {
        received: payout && mode === 'payout' ? payout.received : adjustedReceived,
        pending: mode === 'payout' ? null : adjustedPending,
        isPayout: mode === 'payout',
        previousReceived,
        previousPending,
        automaticReceived,
        automaticPending: currentAutomaticPending,
        reason: reason.trim()
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save earnings. Try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="modal-overlay" data-lenis-prevent="true" onClick={() => { if (!isSaving) onClose(); }} style={{ zIndex: 100000 }}>
      <div className="modal-box" ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="nurse-earnings-title"
        onKeyDown={(event) => { if (event.key === 'Escape' && !isSaving) { event.stopPropagation(); onClose(); } }}
        onClick={(event) => event.stopPropagation()} style={{ maxWidth: 500, maxHeight: '90vh', overflowY: 'auto' }}>
        <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
          <div>
            <h3 id="nurse-earnings-title" style={{ margin: 0 }}>Nurse Earnings</h3>
            <div style={{ color: '#64748B', fontSize: '0.85rem' }}>{nurse.name}</div>
          </div>
          <button type="button" className="btn btn-outline btn-sm" aria-label="Close earnings" disabled={isSaving} onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '1rem' }}>
            <div style={{ background: '#ECFDF5', borderRadius: 8, padding: '0.75rem' }}>
              <div>Paid to nurse</div><strong>{currency.format(received)}</strong>
              <div style={{ color: '#475569', fontSize: '0.78rem', marginTop: '0.25rem' }}>Amount already settled</div>
            </div>
            <div style={{ background: '#FFFBEB', borderRadius: 8, padding: '0.75rem' }}>
              <div>Still to pay</div><strong>{currency.format(pending)}</strong>
              <div style={{ color: '#475569', fontSize: '0.78rem', marginTop: '0.25rem' }}>Unpaid amount from bookings</div>
            </div>
          </div>

          {error && <p role="alert" style={{ color: '#B91C1C', margin: '0 0 0.75rem' }}>{error}</p>}
          <form onSubmit={handleSave}>
            <label className="form-label" htmlFor="earnings-action">What do you want to do?</label>
            <select id="earnings-action" className="form-control" value={mode} disabled={isSaving} onChange={(event) => setMode(event.target.value === 'adjust' ? 'adjust' : 'payout')}>
              <option value="payout">Record a payment to the nurse</option>
              <option value="adjust">Correct the totals manually</option>
            </select>
            {mode === 'payout' ? (
              <div style={{ marginTop: '0.75rem' }}>
                <p style={{ color: '#475569', fontSize: '0.85rem', margin: '0 0 0.5rem' }}>
                  Enter how much you paid now. This amount is added to Paid to nurse and subtracted from Still to pay.
                </p>
                <label className="form-label" htmlFor="nurse-payout-amount">Payment amount (₹)</label>
                <input id="nurse-payout-amount" type="number" inputMode="decimal" min={0.01} max={pending} step={0.01} required
                  value={amount} disabled={isSaving} className="form-control" onChange={(event) => setAmount(event.target.value)} />
                <p style={{ color: '#475569', fontSize: '0.85rem', margin: '0.35rem 0 0' }}>
                  {payout ? `After payment: ${currency.format(payout.received)} paid to nurse; ${currency.format(payout.pending)} still to pay.` : 'A payment cannot be more than the amount still to pay.'}
                </p>
              </div>
            ) : (
              <div style={{ marginTop: '0.75rem' }}>
                <p style={{ color: '#475569', fontSize: '0.85rem', margin: '0 0 0.5rem' }}>
                  Use this to correct the totals without recording a new payment. Leave a box blank to use its automatic booking total.
                </p>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                  <div>
                    <label className="form-label" htmlFor="adjust-received">Paid to nurse (₹)</label>
                    <input id="adjust-received" type="number" min={0} max={balanceLimit} step={0.01} value={receivedInput} disabled={isSaving}
                      placeholder={String(automaticReceived)} className="form-control" onChange={(event) => setReceivedInput(event.target.value)} />
                  </div>
                  <div>
                    <label className="form-label" htmlFor="adjust-pending">Still to pay (₹)</label>
                    <input id="adjust-pending" type="number" min={0} max={balanceLimit} step={0.01} value={pendingInput} disabled={isSaving}
                      placeholder={String(currentAutomaticPending)} className="form-control" onChange={(event) => setPendingInput(event.target.value)} />
                  </div>
                </div>
              </div>
            )}
            <div style={{ marginTop: '0.75rem' }}>
              <label className="form-label" htmlFor="payout-reason">Why are you changing this?</label>
              <textarea id="payout-reason" className="form-control" rows={2} required maxLength={500} value={reason} disabled={isSaving} onChange={(event) => setReason(event.target.value)} />
              <p style={{ color: '#64748B', fontSize: '0.78rem', margin: '0.25rem 0 0' }}>This explanation is saved in the nurse’s earnings history.</p>
            </div>
            <button type="submit" className="btn btn-primary" style={{ marginTop: '0.85rem' }} disabled={isSaving || !reason.trim() || (mode === 'payout' ? !payout : !adjustmentChanged)}>
              {isSaving ? 'Saving…' : mode === 'payout' ? 'Save payment' : 'Save corrected totals'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
