import { useState } from 'react';
import { Check, CheckCircle2, Copy, Download, Search, ShieldCheck, XCircle } from 'lucide-react';
import { download } from '@/api/client';
import { Button, Chips, Empty, ErrorState, Field, FormError, ListSkeleton, Modal, PageHeader, Pill, SearchInput, Spacer } from '@/components/ui';
import { closeDialog, openDialog } from '@/stores/dialogs';
import { useDebounced } from '@/hooks/useDebounced';
import { rs } from '@/lib/format';
import { errorText, toast } from '@/lib/notify';
import { formatDateTime } from '@/features/subscription/SubscriptionSection';
import type { PlanPayment } from '@/features/subscription/queries';
import { adminApprovePayment, adminRejectPayment, useAdminPayments } from './queries';

export function openApproveDialog(p: PlanPayment, isCurrentlyActive: boolean, currentExpiresAt: string | null) {
  openDialog(<ApproveModal payment={p} isCurrentlyActive={isCurrentlyActive} currentExpiresAt={currentExpiresAt} />);
}

export function openRejectDialog(p: PlanPayment) {
  openDialog(<RejectModal payment={p} />);
}

function ApproveModal({ payment: p, isCurrentlyActive, currentExpiresAt }: { payment: PlanPayment; isCurrentlyActive: boolean; currentExpiresAt: string | null }) {
  const [note, setNote] = useState('Verified in UPI statement');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const approve = async () => {
    if (!confirmed) return setErr('Please confirm that you have verified the payment in your UPI / bank app.');
    setBusy(true); setErr('');
    try {
      await adminApprovePayment(p.id, note.trim());
      closeDialog();
      toast.success(`Approved ${p.plan_label} (${rs(p.amount)}) — application access is now active!`);
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  };

  return (
    <Modal
      title={`Verify & approve #${p.id}`}
      subtitle="Confirm UPI receipt before unlocking billing access"
      size="md"
      locked={busy}
      onClose={() => { if (!busy) closeDialog(); }}
      footer={
        <>
          <Button onClick={() => closeDialog()} disabled={busy}>Cancel</Button>
          <Spacer />
          <Button variant="primary" loading={busy} icon={<CheckCircle2 className="size-4" />} onClick={approve}>
            Verify &amp; Approve Access
          </Button>
        </>
      }
    >
      <div className="rounded-2xl border border-line-soft bg-panel p-4 text-[13px] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-ink-3">Package</span>
          <b className="text-ink">{p.plan_label} ({p.months} {p.months === 1 ? 'month' : 'months'})</b>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-ink-3">Amount Expected</span>
          <b className="tnum text-[16px] text-brand-800">{rs(p.amount)}</b>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-ink-3">UTR / Transaction Ref</span>
          <b className="font-mono text-ink">{p.utr}</b>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-ink-3">Paid to UPI ID</span>
          <span className="font-mono text-ink-2">{p.upi_id}</span>
        </div>
        {p.payer_name && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-ink-3">Sender</span>
            <span className="font-medium text-ink">{p.payer_name}</span>
          </div>
        )}
        {p.user_note && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-ink-3">User Note</span>
            <span className="text-ink-2">{p.user_note}</span>
          </div>
        )}
      </div>

      <div className="rounded-2xl bg-ok-soft px-4 py-3 text-[12.5px] leading-relaxed text-[#17643f]">
        <b className="block">Access timing:</b>
        {isCurrentlyActive && currentExpiresAt
          ? <>Current plan is active until <b>{formatDateTime(currentExpiresAt)}</b>. Approving adds <b>{p.months} {p.months === 1 ? 'month' : 'months'}</b> onto that expiry.</>
          : <>Package time starts <b>immediately from approval time (now)</b> and runs for <b>{p.months} {p.months === 1 ? 'month' : 'months'}</b>. After expiry, billing locks until the next verified payment.</>}
      </div>

      <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line bg-white px-3.5 py-3 text-[13px] font-medium text-ink">
        <input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
        <span>I have checked my UPI / bank app and confirmed receipt of <b className="tnum">{rs(p.amount)}</b> with UTR <span className="font-mono">{p.utr}</span>.</span>
      </label>

      <Field label="Verification note · optional">
        <input className="input" maxLength={255} value={note} onChange={e => setNote(e.target.value)} />
      </Field>
      <FormError>{err}</FormError>
    </Modal>
  );
}

const REJECT_PRESETS = [
  'Payment not received in UPI / bank statement',
  'UTR / transaction reference not found',
  'Paid amount does not match selected package',
  'Duplicate payment submission',
];

function RejectModal({ payment: p }: { payment: PlanPayment }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const reject = async () => {
    if (reason.trim().length < 3) return setErr('Please provide a reason for rejecting this payment.');
    setBusy(true); setErr('');
    try {
      await adminRejectPayment(p.id, reason.trim());
      closeDialog();
      toast('Payment request rejected');
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  };

  return (
    <Modal
      title={`Reject payment #${p.id}`}
      subtitle={`UTR: ${p.utr} · ${rs(p.amount)}`}
      size="sm"
      locked={busy}
      onClose={() => { if (!busy) closeDialog(); }}
      footer={
        <>
          <Button onClick={() => closeDialog()} disabled={busy}>Cancel</Button>
          <Spacer />
          <Button variant="danger" loading={busy} icon={<XCircle className="size-4" />} onClick={reject}>
            Reject Request
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap gap-1.5">
        {REJECT_PRESETS.map(preset => (
          <button key={preset} type="button" onClick={() => setReason(preset)}
            className={`cursor-pointer rounded-full border px-3 py-1.5 text-[12px] font-medium transition-colors ${
              reason === preset ? 'border-brand-800 bg-brand-800 text-white' : 'border-line bg-soft text-ink-2 hover:bg-white hover:text-ink'
            }`}>
            {preset}
          </button>
        ))}
      </div>
      <Field label="Reason shown to the billboard user *">
        <textarea data-autofocus className="input" rows={3} maxLength={255} placeholder="Explain why the payment could not be verified…"
          value={reason} onChange={e => setReason(e.target.value)} />
      </Field>
      <FormError>{err}</FormError>
    </Modal>
  );
}

export function AdminPaymentsTab({ isActive, expiresAt }: { isActive: boolean; expiresAt: string | null }) {
  const [status, setStatus] = useState<'all' | 'pending' | 'approved' | 'rejected' | 'cancelled'>('all');
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const dq = useDebounced(search, 250);
  const q = useAdminPayments(status, dq);

  const copyUtr = async (id: number, utr: string) => {
    try {
      await navigator.clipboard.writeText(utr);
      setCopiedId(id);
      toast.success('UTR copied');
      setTimeout(() => setCopiedId(null), 1500);
    } catch { /* ignore */ }
  };

  const counts = q.data?.counts;
  const rows = q.data?.payments || [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Payment Verifications"
        subtitle="Verify UTR references submitted by the shop before approving billing access."
        actions={
          <Button variant="accent" icon={<Download className="size-4" />} onClick={() => { download('admin/payments/export'); toast('Exporting CSV…'); }}>
            Export CSV
          </Button>
        }
      />

      <div className="card flex flex-wrap items-center gap-3 p-4">
        <Chips
          value={status}
          onChange={setStatus}
          options={[
            { value: 'all', label: `All${counts ? ` (${counts.all})` : ''}` },
            { value: 'pending', label: `Pending${counts ? ` (${counts.pending})` : ''}` },
            { value: 'approved', label: `Approved${counts ? ` (${counts.approved})` : ''}` },
            { value: 'rejected', label: `Rejected${counts ? ` (${counts.rejected})` : ''}` },
            { value: 'cancelled', label: `Cancelled${counts ? ` (${counts.cancelled})` : ''}` },
          ]}
        />
        <div className="min-w-[220px] flex-1 sm:max-w-xs sm:ml-auto">
          <SearchInput value={search} onChange={e => setSearch(e.target.value)} placeholder="Search UTR, sender, note…" />
        </div>
      </div>

      {q.isPending ? <ListSkeleton rows={6} /> : q.isError ? <ErrorState message={errorText(q.error)} onRetry={() => q.refetch()} /> : rows.length === 0 ? (
        <div className="card">
          <Empty icon={<Search className="size-5" />} title="No payment records match"
            children={status !== 'all' ? 'Try switching the status filter or clearing the search.' : 'When the billboard user submits a UPI payment notification, it will appear here.'} />
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="divide-y divide-line-soft">
            {rows.map(p => (
              <div key={p.id} className="flex flex-wrap items-center gap-4 px-5 py-4 transition-colors duration-150 hover:bg-soft/60">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[12px] font-bold text-ink-3">#{p.id}</span>
                    <b className="text-[15px] text-ink">{p.plan_label}</b>
                    <b className="tnum text-[15px] text-brand-800">{rs(p.amount)}</b>
                    <Pill tone={p.status === 'approved' ? 'ok' : p.status === 'pending' ? 'warn' : p.status === 'rejected' ? 'danger' : 'off'}>
                      {p.status === 'approved' ? 'Verified & Approved' : p.status === 'pending' ? 'Pending Verification' : p.status === 'rejected' ? 'Rejected' : 'Cancelled'}
                    </Pill>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-ink-2">
                    <span className="inline-flex items-center gap-1.5">
                      UTR: <b className="font-mono text-ink">{p.utr || '—'}</b>
                      {p.utr && (
                        <button type="button" onClick={() => copyUtr(p.id, p.utr)} aria-label="Copy UTR"
                          className="grid size-6 cursor-pointer place-items-center rounded-md text-ink-3 hover:bg-line-soft hover:text-ink">
                          {copiedId === p.id ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
                        </button>
                      )}
                    </span>
                    <span>Paid to: <span className="font-mono">{p.upi_id || '—'}</span></span>
                    {p.payer_name && <span>Sender: <b className="text-ink">{p.payer_name}</b></span>}
                    <span>Submitted: <span className="tnum">{formatDateTime(p.created_at)}</span></span>
                  </div>
                  {(p.user_note || p.admin_note || p.period_to) && (
                    <div className="text-[12px] text-ink-3">
                      {p.user_note && <span className="mr-3">User note: “{p.user_note}”</span>}
                      {p.period_from && p.period_to && (
                        <span className="mr-3 font-medium text-ok">
                          Package: {formatDateTime(p.period_from)} → {formatDateTime(p.period_to)}
                        </span>
                      )}
                      {p.admin_note && <span className={p.status === 'rejected' ? 'font-medium text-danger' : ''}>Admin: {p.admin_note}</span>}
                    </div>
                  )}
                </div>

                {p.status === 'pending' && (
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <Button variant="primary" size="sm" icon={<ShieldCheck className="size-4" />}
                      onClick={() => openApproveDialog(p, isActive, expiresAt)}>
                      Verify &amp; Approve
                    </Button>
                    <Button variant="danger" size="sm" icon={<XCircle className="size-4" />}
                      onClick={() => openRejectDialog(p)}>
                      Reject
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
