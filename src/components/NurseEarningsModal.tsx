import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { X } from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { calculateNursePayout } from '../lib/nurseCalculations';
import { hasVerifiedSettlementAdmin, SettlementAdminVerificationRequired, verifySettlementAdmin } from '../lib/supabase';
import type { NurseEarningsChange, NurseProfile } from '../types';

interface NurseEarningsModalProps {
  nurse: NurseProfile;
  automaticReceived: number;
  automaticPending: number;
  adminEmail?: string;
  onSave: (id: string, change: NurseEarningsChange) => Promise<void>;
  onClose: () => void;
}

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0 });
const balanceLimit = 999999999.99;

export function NurseEarningsModal({ nurse, automaticReceived, automaticPending, adminEmail, onSave, onClose }: NurseEarningsModalProps) {
  const previousReceived = nurse.receivedEarningsOverride ?? null;
  const previousPending = nurse.pendingEarningsOverride ?? null;
  const received = previousReceived ?? automaticReceived;
  const pending = previousPending ?? automaticPending;
  const [mode, setMode] = useState<'payout' | 'adjust'>('payout');
  const [amount, setAmount] = useState('');
  const [receivedInput, setReceivedInput] = useState(previousReceived?.toString() ?? '');
  const [pendingInput, setPendingInput] = useState(previousPending?.toString() ?? '');
  const [reason, setReason] = useState('');
  const [verification, setVerification] = useState<'checking' | 'needed' | 'ready'>('checking');
  const [email, setEmail] = useState(adminEmail ?? '');
  const [password, setPassword] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDivElement>(null);
  const busy = isSaving || isVerifying;
  useBodyScrollLock(true);

  useEffect(() => {
    let active = true;
    const opener = document.activeElement;
    dialog.current?.focus();
    hasVerifiedSettlementAdmin().then((verified) => {
      if (active) setVerification(verified ? 'ready' : 'needed');
    }).catch(() => {
      if (active) setVerification('needed');
    });
    return () => {
      active = false;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  const payout = calculateNursePayout(received, pending, Number(amount));
  const adjustedReceived = receivedInput === '' ? null : Number(receivedInput);
  const adjustedPending = pendingInput === '' ? null : Number(pendingInput);
  const adjustmentChanged = adjustedReceived !== previousReceived || adjustedPending !== previousPending;

  const handleVerify = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError('');
    setIsVerifying(true);
    try {
      await verifySettlementAdmin(email, password);
      setPassword('');
      setVerification('ready');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not verify admin access.');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || verification !== 'ready' || !reason.trim()) return;
    setError('');
    if (mode === 'payout' && (!payout || payout.received > balanceLimit)) {
      setError('Enter a payout amount within the pending balance.');
      return;
    }
    if (mode === 'adjust' && !adjustmentChanged) return;
    setIsSaving(true);
    try {
      await onSave(nurse.id, {
        received: payout && mode === 'payout' ? payout.received : adjustedReceived,
        pending: payout && mode === 'payout' ? payout.pending : adjustedPending,
        previousReceived,
        previousPending,
        automaticReceived,
        automaticPending,
        reason: reason.trim()
      });
      onClose();
    } catch (err) {
      if (err instanceof SettlementAdminVerificationRequired) setVerification('needed');
      setError(err instanceof Error ? err.message : 'Could not save earnings. Try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="modal-overlay" data-lenis-prevent="true" onClick={() => { if (!busy) onClose(); }} style={{ zIndex: 100000 }}>
      <div className="modal-box" ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="nurse-earnings-title"
        onKeyDown={(event) => { if (event.key === 'Escape' && !busy) { event.stopPropagation(); onClose(); } }}
        onClick={(event) => event.stopPropagation()} style={{ maxWidth: 500, maxHeight: '90vh', overflowY: 'auto' }}>
        <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
          <div>
            <h3 id="nurse-earnings-title" style={{ margin: 0 }}>Nurse Earnings</h3>
            <div style={{ color: '#64748B', fontSize: '0.85rem' }}>{nurse.name}</div>
          </div>
          <button type="button" className="btn btn-outline btn-sm" aria-label="Close earnings" disabled={busy} onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '1rem' }}>
            <div style={{ background: '#ECFDF5', borderRadius: 8, padding: '0.75rem' }}>
              <div>Received</div><strong>{currency.format(received)}</strong>
            </div>
            <div style={{ background: '#FFFBEB', borderRadius: 8, padding: '0.75rem' }}>
              <div>Pending</div><strong>{currency.format(pending)}</strong>
            </div>
          </div>

          {error && <p role="alert" style={{ color: '#B91C1C', margin: '0 0 0.75rem' }}>{error}</p>}
          {verification === 'checking' && <p role="status">Checking admin access…</p>}
          {verification === 'needed' && (
            <form onSubmit={handleVerify} style={{ background: '#F8FAFC', borderRadius: 8, padding: '0.75rem', marginBottom: '1rem' }}>
              <strong>Verify admin access</strong>
              <p style={{ color: '#475569', fontSize: '0.85rem', margin: '0.35rem 0 0.65rem' }}>Enter the email and password for your verified admin account.</p>
              <label className="form-label" htmlFor="payout-admin-email">Email</label>
              <input className="form-control" id="payout-admin-email" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} />
              <label className="form-label" htmlFor="payout-admin-password" style={{ marginTop: '0.5rem' }}>Password</label>
              <input className="form-control" id="payout-admin-password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
              <button type="submit" className="btn btn-outline" disabled={busy} style={{ marginTop: '0.65rem' }}>{isVerifying ? 'Verifying…' : 'Verify Admin'}</button>
            </form>
          )}

          <form onSubmit={handleSave}>
            <label className="form-label" htmlFor="earnings-action">Action</label>
            <select id="earnings-action" className="form-control" value={mode} disabled={busy} onChange={(event) => setMode(event.target.value === 'adjust' ? 'adjust' : 'payout')}>
              <option value="payout">Record a payout</option>
              <option value="adjust">Adjust balances</option>
            </select>
            {mode === 'payout' ? (
              <div style={{ marginTop: '0.75rem' }}>
                <label className="form-label" htmlFor="nurse-payout-amount">Amount paid (₹)</label>
                <input id="nurse-payout-amount" type="number" inputMode="decimal" min={0.01} max={pending} step={0.01} required
                  value={amount} disabled={busy} className="form-control" onChange={(event) => setAmount(event.target.value)} />
                <p style={{ color: '#475569', fontSize: '0.85rem', margin: '0.35rem 0 0' }}>
                  {payout ? `After payout, ${currency.format(payout.received)} received and ${currency.format(payout.pending)} pending.` : 'The amount moves from Pending to Received.'}
                </p>
              </div>
            ) : (
              <div style={{ marginTop: '0.75rem' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                  <div>
                    <label className="form-label" htmlFor="adjust-received">Received (₹)</label>
                    <input id="adjust-received" type="number" min={0} max={balanceLimit} step={0.01} value={receivedInput} disabled={busy}
                      placeholder={String(automaticReceived)} className="form-control" onChange={(event) => setReceivedInput(event.target.value)} />
                  </div>
                  <div>
                    <label className="form-label" htmlFor="adjust-pending">Pending (₹)</label>
                    <input id="adjust-pending" type="number" min={0} max={balanceLimit} step={0.01} value={pendingInput} disabled={busy}
                      placeholder={String(automaticPending)} className="form-control" onChange={(event) => setPendingInput(event.target.value)} />
                  </div>
                </div>
                <p style={{ color: '#475569', fontSize: '0.85rem', margin: '0.35rem 0 0' }}>Clear a balance to use its automatic booking total.</p>
              </div>
            )}
            <div style={{ marginTop: '0.75rem' }}>
              <label className="form-label" htmlFor="payout-reason">Reason visible to the nurse</label>
              <textarea id="payout-reason" className="form-control" rows={2} required maxLength={500} value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)} />
            </div>
            <button type="submit" className="btn btn-primary" style={{ marginTop: '0.85rem' }} disabled={busy || verification !== 'ready' || !reason.trim() || (mode === 'payout' ? !payout : !adjustmentChanged)}>
              {isSaving ? 'Saving…' : mode === 'payout' ? 'Save Payout' : 'Save Adjustment'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
