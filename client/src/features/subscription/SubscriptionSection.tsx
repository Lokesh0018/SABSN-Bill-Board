import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import qrcode from 'qrcode-generator';
import {
  AlertTriangle, BadgeCheck, CalendarClock, Check, ChevronRight, Clock4, Copy, Crown, Download,
  ExternalLink, Hash, History, Info, LogOut, MessageSquare, QrCode, RefreshCw, Send, ShieldCheck, UserRound, XCircle,
} from 'lucide-react';
import { queryClient } from '@/app/queryClient';
import { Button, Field, FormError, Modal, Pill, Spacer } from '@/components/ui';
import { closeDialog, openDialog } from '@/stores/dialogs';
import { download } from '@/api/client';
import { dmy, rs } from '@/lib/format';
import { errorText, toast } from '@/lib/notify';
import { cn } from '@/lib/cn';
import { ShopMark } from '@/features/print/ShopMark';
import { confirmLogout } from '@/app/layout/LogoutDialog';
import { useIsOwner, useSession } from '@/stores/session';
import {
  SUB_KEY, cancelPendingPayment, savedPct, submitUpiPayment, useSubscription,
  type Plan, type PlanPayment, type Subscription, type UpiConfig,
} from './queries';

const PER: Record<number, string> = { 1: 'month', 3: '3 months', 12: 'year' };
const FEATURES = ['Unlimited bills, A4 + 3-inch', 'Reports, Pay later, Excel', 'WhatsApp bills and PDF'];

/** Format "2026-12-18 14:30:00" → "18-12-2026, 2:30 PM" */
export function formatDateTime(ts: string | null | undefined): string {
  if (!ts) return '—';
  const m = String(ts).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return dmy(String(ts).slice(0, 10));
  const h = Number(m[4]);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${m[3]}-${m[2]}-${m[1]}, ${h12}:${m[5]} ${ampm}`;
}

export function buildUpiUri(upi: UpiConfig, amount: number, note: string) {
  const params = new URLSearchParams({
    pa: upi.upi_id,
    pn: upi.upi_name || 'SABSN Billing',
    am: String(amount),
    cu: 'INR',
    tn: note,
  });
  return `upi://pay?${params.toString()}`;
}

export function UpiQr({ uri, size = 176 }: { uri: string; size?: number }) {
  const svg = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(uri);
    q.make();
    return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }, [uri]);
  return (
    <div
      className="mx-auto overflow-hidden rounded-2xl border border-line bg-white p-2.5 shadow-sm [&>svg]:block [&>svg]:h-full [&>svg]:w-full"
      style={{ width: size, height: size }}
      aria-label="UPI payment QR code"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

/** Modal where the user pays Admin's UPI ID and submits UTR to notify Admin. */
function UpiPayModal({ plan, upi }: { plan: Plan; upi: UpiConfig }) {
  const [utr, setUtr] = useState('');
  const [payerName, setPayerName] = useState('');
  const [userNote, setUserNote] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const uri = buildUpiUri(upi, plan.price, `SABSN ${plan.label} Plan`);

  const copyUpi = async () => {
    try {
      await navigator.clipboard.writeText(upi.upi_id);
      setCopied(true);
      toast.success('UPI ID copied');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Could not copy UPI ID');
    }
  };

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    const cleanUtr = utr.trim().replace(/\s+/g, '');
    if (!/^[A-Za-z0-9._-]{6,40}$/.test(cleanUtr)) {
      return setErr('Enter a valid 6–40 character UTR / UPI Transaction ID (no spaces).');
    }
    setBusy(true); setErr('');
    try {
      await submitUpiPayment({
        plan: plan.id,
        utr: cleanUtr,
        payer_name: payerName.trim(),
        user_note: userNote.trim(),
      });
      closeDialog();
      toast.success('Payment notification sent! Admin will verify and approve access.');
    } catch (e2) {
      setErr(errorText(e2));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span>Complete UPI Payment</span>
          <span className="inline-flex items-center rounded-full bg-brand-50 px-2.5 py-0.5 text-[12px] font-bold text-brand-800 tnum">
            {plan.label} · {rs(plan.price)}
          </span>
        </span>
      }
      subtitle="Pay using any UPI app, then submit your UTR so Admin can verify and unlock billing."
      size="xl"
      locked={busy}
      onClose={() => { if (!busy) closeDialog(); }}
      footer={
        <>
          <Button onClick={() => closeDialog()} disabled={busy}>Cancel</Button>
          <Spacer />
          <Button variant="primary" size="lg" loading={busy} icon={<Send className="size-4" />} onClick={() => submit()}>
            I Have Paid — Notify Admin
          </Button>
        </>
      }
    >
      <div className="grid items-start gap-6 md:grid-cols-[300px_minmax(0,1fr)]">
        {/* Left: Dark-green Nursery payment pass (QR + UPI ID + Open App) */}
        <div className="relative flex flex-col items-center overflow-hidden rounded-[22px] bg-hero p-5 text-center text-white shadow-hero">
          <svg aria-hidden className="pointer-events-none absolute -right-8 -top-8 size-36 opacity-20" viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="1">
            {[16, 24, 32, 40, 48].map(r => <circle key={r} cx="80" cy="20" r={r} />)}
          </svg>

          <div className="relative flex w-full items-center justify-between gap-2 pb-3">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11.5px] font-semibold text-white ring-1 ring-white/20">
              <QrCode className="size-3.5" aria-hidden /> Scan &amp; Pay
            </span>
            <b className="tnum text-[20px] font-extrabold tracking-tight text-white">{rs(plan.price)}</b>
          </div>

          <div className="relative rounded-2xl bg-white p-2.5 shadow-[0_14px_30px_rgba(0,0,0,.22)]">
            <UpiQr uri={uri} size={170} />
          </div>
          <div className="relative mt-2 text-[11px] font-medium tracking-wide text-white/75">
            GPay · PhonePe · Paytm · BHIM UPI
          </div>

          <div className="relative mt-3.5 flex w-full items-center gap-2.5 rounded-xl bg-white/12 px-3.5 py-2.5 text-left ring-1 ring-white/20">
            <div className="min-w-0 flex-1">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/65">Admin UPI ID</div>
              <div className="mt-0.5 truncate font-mono text-[13px] font-bold text-white" title={upi.upi_id}>{upi.upi_id}</div>
              <div className="truncate text-[11px] text-white/75">{upi.upi_name}</div>
            </div>
            <button type="button" onClick={copyUpi}
              className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-white/15 px-2.5 text-[11.5px] font-semibold text-white transition-colors hover:bg-white/25">
              {copied ? <Check className="size-3.5 text-leaf-300" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>

          <a href={uri}
            className="relative mt-3 inline-flex h-10 w-full items-center justify-center gap-2 whitespace-nowrap rounded-full bg-white px-4 text-[13px] font-bold text-brand-800 shadow-sm transition-colors duration-150 hover:bg-brand-50">
            <ExternalLink className="size-4 shrink-0" aria-hidden /> Open UPI App
          </a>

          {upi.pay_note && (
            <div className="relative mt-3 flex w-full items-start gap-2 rounded-xl bg-black/20 px-3 py-2 text-left text-[11.5px] leading-snug text-white/85">
              <Info className="mt-0.5 size-3.5 shrink-0 text-leaf-300" aria-hidden />
              <span>{upi.pay_note}</span>
            </div>
          )}
        </div>

        {/* Right: Step-by-step verification form */}
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line-soft bg-panel px-3.5 py-2.5 text-[12px] font-semibold">
            <span className="inline-flex items-center gap-1.5 text-brand-800">
              <span className="grid size-5 place-items-center rounded-full bg-brand-800 text-[11px] font-bold text-white">1</span>
              Pay {rs(plan.price)} via UPI
            </span>
            <ChevronRight className="size-3.5 text-ink-3" aria-hidden />
            <span className="inline-flex items-center gap-1.5 text-ink">
              <span className="grid size-5 place-items-center rounded-full bg-leaf-500 text-[11px] font-bold text-brand-900">2</span>
              Enter UTR &amp; Notify Admin
            </span>
          </div>

          <div className="flex items-start gap-2.5 rounded-2xl border border-brand-200/70 bg-brand-50/70 px-4 py-3 text-[12.5px] leading-relaxed text-ink-2">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand-700" aria-hidden />
            <div>
              <b className="text-ink">Approval starts your package:</b> Pay exactly <b className="tnum text-ink">{rs(plan.price)}</b> to{' '}
              <span className="font-mono font-semibold text-ink">{upi.upi_id}</span>. Once Admin verifies your UTR, billing unlocks immediately and your {plan.label.toLowerCase()} timer begins.
            </div>
          </div>

          <Field label="UTR / UPI Transaction Reference *" hint="12-digit UTR or transaction ID from GPay / PhonePe / Paytm (e.g. 412345678901)">
            <div className="relative">
              <Hash className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
              <input
                data-autofocus
                className="input h-11 rounded-xl bg-panel/60 pl-10 font-mono focus:bg-white"
                maxLength={40}
                placeholder="412345678901"
                value={utr}
                onChange={e => setUtr(e.target.value)}
              />
            </div>
          </Field>

          <Field label="Your Name or Sender UPI ID · optional">
            <div className="relative">
              <UserRound className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
              <input
                className="input h-11 rounded-xl bg-panel/60 pl-10 focus:bg-white"
                maxLength={80}
                placeholder="e.g. Ramesh / ramesh@okaxis"
                value={payerName}
                onChange={e => setPayerName(e.target.value)}
              />
            </div>
          </Field>

          <Field label="Note for Admin · optional">
            <div className="relative">
              <MessageSquare className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
              <input
                className="input h-11 rounded-xl bg-panel/60 pl-10 focus:bg-white"
                maxLength={255}
                placeholder="e.g. Paid via PhonePe at 10:15 AM"
                value={userNote}
                onChange={e => setUserNote(e.target.value)}
              />
            </div>
          </Field>

          <FormError>{err}</FormError>
          <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
        </form>
      </div>
    </Modal>
  );
}

/** Pending verification banner shown when user has notified Admin and is waiting for approval. */
function PendingCard({ p }: { p: PlanPayment }) {
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    await queryClient.invalidateQueries({ queryKey: SUB_KEY });
    setTimeout(() => setRefreshing(false), 400);
  };

  const cancel = async () => {
    setBusy(true);
    try {
      await cancelPendingPayment(p.id);
      toast('Payment request cancelled');
    } catch (e) { toast.error(errorText(e)); }
    setBusy(false);
  };

  return (
    <div role="status" className="rounded-[22px] border border-warn/30 bg-[#FFF8EB] p-5 shadow-card">
      <div className="flex flex-wrap items-start gap-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-warn-soft text-warn" aria-hidden>
          <Clock4 className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <b className="text-[16px] text-ink">Payment submitted — waiting for Admin verification</b>
            <Pill tone="warn">Pending Approval</Pill>
          </div>
          <p className="mt-1 text-[13px] text-ink-2">
            Admin has been notified of your <b className="tnum text-ink">{rs(p.amount)}</b> payment for the{' '}
            <b className="text-ink">{p.plan_label}</b> plan. Your package time will start from the moment Admin verifies and approves it.
          </p>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 rounded-xl bg-white/80 px-3.5 py-2.5 text-[12.5px] text-ink-2">
            <span>UTR: <b className="font-mono text-ink">{p.utr}</b></span>
            <span>UPI ID: <b className="font-mono text-ink">{p.upi_id}</b></span>
            <span>Submitted: <b className="tnum text-ink">{formatDateTime(p.created_at)}</b></span>
            {p.payer_name && <span>Sender: <b className="text-ink">{p.payer_name}</b></span>}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" loading={refreshing} icon={<RefreshCw className="size-3.5" />} onClick={refresh}>
            Check Status
          </Button>
          <Button variant="danger" size="sm" loading={busy} onClick={cancel}>
            Cancel Request
          </Button>
        </div>
      </div>
    </div>
  );
}

function RejectedBanner({ p }: { p: PlanPayment }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-2xl border border-danger/20 bg-danger-soft px-4 py-3.5 text-[13px] text-danger">
      <XCircle className="mt-0.5 size-4.5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <b className="block text-[13.5px]">Previous payment request was rejected (UTR: <span className="font-mono">{p.utr}</span>)</b>
        <span>Reason: {p.admin_note || 'Could not verify payment.'} Please verify your payment and submit again.</span>
      </div>
    </div>
  );
}

/** The package cards with UPI pay triggers. */
function PlanCards({ d }: { d: Subscription }) {
  const blockedByPending = !!d.pending;
  const openPay = (p: Plan) => {
    if (!d.upi.configured) return toast.error('Admin has not configured a UPI ID yet.');
    if (blockedByPending) return toast('A payment request is already awaiting admin verification.');
    openDialog(<UpiPayModal plan={p} upi={d.upi} />);
  };

  return (
    <div role="list" className="grid gap-4 md:grid-cols-3">
      {d.plans.map(p => {
        const save = savedPct(d.plans, p);
        const best = p.months === 12;
        const isCurrent = d.plan === p.id && d.active;
        return (
          <div key={p.id} role="listitem"
            className={cn('relative flex flex-col rounded-[20px] border-2 bg-white p-5 transition-shadow duration-200 hover:shadow-[0_14px_34px_rgba(16,40,28,.10)]',
              best ? 'border-brand-700' : 'border-line-soft')}>
            {best && <span className="absolute -top-3 left-5 rounded-full bg-brand-800 px-3 py-1 text-[11px] font-semibold text-white">Best value</span>}
            <div className="flex items-center gap-2">
              <b className="flex-1 text-[16px] text-ink">{p.label}</b>
              {p.test ? <span className="rounded-full bg-[#FFF6E5] px-2.5 py-0.5 text-[11.5px] font-semibold text-[#7A4B00]">Test price</span>
                : save > 0 && <span className="rounded-full bg-[#E8F5EC] px-2.5 py-0.5 text-[11.5px] font-semibold text-brand-800">Save {save}%</span>}
            </div>
            <div className="mt-3 flex items-baseline gap-1">
              <b className="tnum text-[30px] font-bold leading-none tracking-tight text-ink">{rs(p.price)}</b>
              <span className="text-[13px] text-ink-3">/ {PER[p.months] ?? `${p.months} months`}</span>
            </div>
            <span className="tnum mt-1 text-[12px] text-ink-3">{p.months > 1 ? `${rs(Math.round(p.price / p.months))} a month` : 'Pay month by month'}</span>
            <ul className="mt-4 space-y-1.5 text-[12.5px] text-ink-2">
              {FEATURES.map(t => <li key={t} className="flex items-center gap-2"><Check className="size-3.5 shrink-0 text-brand-700" aria-hidden />{t}</li>)}
            </ul>
            <button type="button" disabled={!d.upi.configured || blockedByPending} onClick={() => openPay(p)}
              className={cn('mt-5 inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full text-[14px] font-semibold transition-[filter,background-color] duration-150 disabled:cursor-not-allowed disabled:opacity-50',
                best ? 'bg-cta text-white shadow-[0_8px_18px_rgba(11,63,43,.22)] hover:brightness-110' : 'border-2 border-brand-800 bg-white text-brand-800 hover:bg-brand-50')}>
              <QrCode className="size-4" aria-hidden />
              {blockedByPending ? 'Verification Pending' : isCurrent ? `Extend via UPI · ${rs(p.price)}` : `Pay ${rs(p.price)} via UPI`}
            </button>
            <span className="mt-1.5 text-center text-[11.5px] text-ink-3">
              {d.active ? 'Extends from current expiry upon approval' : 'Starts from admin approval time'}
            </span>
          </div>
        );
      })}
    </div>
  );
}

const PayNote = ({ d }: { d: Subscription }) => (
  <div className="space-y-2">
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-3">
      <span className="flex items-center gap-1.5">
        <ShieldCheck className="size-4 shrink-0 text-brand-700" aria-hidden />
        {d.upi.configured
          ? <>Pay directly to Admin UPI ID <b className="font-mono text-ink-2">{d.upi.upi_id}</b> ({d.upi.upi_name})</>
          : 'Waiting for Admin to configure a UPI ID'}
      </span>
      <span className="flex items-center gap-1.5">
        <CalendarClock className="size-4 shrink-0" aria-hidden />
        Package time begins when Admin verifies and approves your payment
      </span>
    </p>
    {!d.upi.configured && (
      <div className="flex items-center gap-2 rounded-xl bg-warn-soft px-3.5 py-2.5 text-[12.5px] font-medium text-warn">
        <AlertTriangle className="size-4 shrink-0" aria-hidden />
        Admin has not set a UPI ID yet. Please ask the administrator to configure the UPI ID in the Admin Dashboard.
      </div>
    )}
  </div>
);

function PaymentHistory({ rows }: { rows: PlanPayment[] }) {
  if (!rows.length) return null;
  return (
    <div className="rounded-2xl border border-line-soft bg-white overflow-hidden">
      <div className="flex items-center gap-2 border-b border-line-soft bg-soft/60 px-4 py-2.5 text-[12.5px] font-bold text-ink">
        <History className="size-4 text-brand-700" aria-hidden /> Payment &amp; Verification History
      </div>
      <div className="divide-y divide-line-soft">
        {rows.slice(0, 6).map(r => (
          <div key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-[12.5px]">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <b className="text-ink">{r.plan_label} · <span className="tnum">{rs(r.amount)}</span></b>
                <Pill tone={r.status === 'approved' ? 'ok' : r.status === 'pending' ? 'warn' : r.status === 'rejected' ? 'danger' : 'off'}>
                  {r.status === 'approved' ? 'Approved' : r.status === 'pending' ? 'Pending' : r.status === 'rejected' ? 'Rejected' : 'Cancelled'}
                </Pill>
              </div>
              <div className="mt-0.5 text-[11.5px] text-ink-3">
                UTR: <span className="font-mono text-ink-2">{r.utr || '—'}</span>
                {' · '}Submitted {formatDateTime(r.created_at)}
                {r.period_from && r.period_to && <> · Access: {formatDateTime(r.period_from)} → {formatDateTime(r.period_to)}</>}
                {r.status === 'rejected' && r.admin_note && <span className="text-danger"> · {r.admin_note}</span>}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Settings → Subscription: current plan + UPI renewal + payment history. */
export function SubscriptionBody() {
  const q = useSubscription();
  const d = q.data;
  if (q.isPending) return <div className="h-[260px] animate-pulse rounded-2xl bg-panel motion-reduce:animate-none" />;
  if (q.isError || !d) return <p className="text-[13px] text-danger">Could not load the plan. {q.error ? errorText(q.error) : ''}</p>;
  const current = d.plans.find(p => p.id === d.plan);

  return (
    <div className="space-y-5">
      <div className="relative overflow-hidden rounded-[20px] bg-hero p-5 text-white shadow-hero">
        <div className="relative flex flex-wrap items-center gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-full bg-white/15" aria-hidden><BadgeCheck className="size-6" /></span>
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-semibold uppercase tracking-[.12em] text-white/70">Your plan</div>
            <b className="block text-[20px] leading-tight">{current?.label ?? d.plan ?? 'No'} plan</b>
            <span className="text-[13px] text-white/80">
              {d.active
                ? <>Active till {formatDateTime(d.expires_at)}{d.started_at ? ` · started ${formatDateTime(d.started_at)}` : ''}</>
                : 'Inactive — pay via UPI and wait for admin approval'}
            </span>
          </div>
          {d.days_left !== null && d.active && (
            <div className="rounded-2xl bg-white/12 px-4 py-2 text-center ring-1 ring-white/20">
              <b className="tnum block text-[24px] leading-none">{d.days_left}</b>
              <span className="text-[11px] text-white/75">{d.days_left === 1 ? 'day left' : 'days left'}</span>
            </div>
          )}
        </div>
      </div>

      {d.pending && <PendingCard p={d.pending} />}
      {!d.pending && d.latest_rejected && <RejectedBanner p={d.latest_rejected} />}
      <PlanCards d={d} />
      <PayNote d={d} />
      <PaymentHistory rows={d.history} />
    </div>
  );
}

/**
 * Full screen shown after login while no plan is active (until Admin verifies UPI payment and approves access).
 */
export function PlanScreen({ d }: { d: Subscription }) {
  const ended = d.state === 'ended';
  const scheduled = d.state === 'scheduled';
  return (
    <div className="min-h-dvh bg-frame p-3 md:p-6">
      <div className="mx-auto flex max-w-[1100px] flex-col gap-6 rounded-[28px] bg-panel p-5 md:p-10">
        <div className="flex flex-wrap items-center gap-4">
          <ShopMark size="md" />
          <div className="min-w-0 flex-1">
            <h1 className="text-[26px] font-bold leading-tight tracking-tight text-ink md:text-[34px]">
              {d.pending ? 'Waiting for Admin approval' : scheduled ? 'Plan scheduled to start soon' : ended ? 'Your plan has ended' : 'Choose a plan to start'}
            </h1>
            <p className="mt-1 text-[14px] text-ink-3">
              {d.pending
                ? 'Your UPI payment notification has been sent to the administrator. Billing unlocks automatically once verified.'
                : scheduled
                  ? <>Your <b className="text-ink-2">{d.plan}</b> plan is assigned and will start on <b className="text-ink-2">{formatDateTime(d.started_at)}</b> (valid until <b className="text-ink-2">{formatDateTime(d.expires_at)}</b>).</>
                  : ended
                    ? <>It ended on <b className="text-ink-2">{formatDateTime(d.expires_at)}</b>. Pay via UPI and submit your UTR to renew. All your bills, products and customers are safe.</>
                    : 'Pay via UPI to the administrator’s UPI ID below. Once verified and approved, your package timer starts immediately.'}
            </p>
          </div>
          <button type="button" onClick={() => { download('backup'); toast('Backup downloading…'); }}
            className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border border-line bg-white px-4 text-[13.5px] font-semibold text-ink-2 hover:text-ink">
            <Download className="size-4" aria-hidden /> Backup
          </button>
          <button type="button" onClick={confirmLogout}
            className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border border-line bg-white px-4 text-[13.5px] font-semibold text-ink-2 hover:text-danger">
            <LogOut className="size-4" aria-hidden /> Log out
          </button>
        </div>

        {!d.pending && (
          <div className="flex items-start gap-3 rounded-2xl bg-danger-soft px-4 py-3 text-[13px] text-danger">
            <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>Billing, reports and shop screens are locked until Admin verifies your UPI payment and approves access.</span>
          </div>
        )}

        {d.pending && <PendingCard p={d.pending} />}
        {!d.pending && d.latest_rejected && <RejectedBanner p={d.latest_rejected} />}

        <PlanCards d={d} />
        <PayNote d={d} />
        <PaymentHistory rows={d.history} />

        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ink-3">
          <span className="flex items-center gap-2"><Crown className="size-4 shrink-0" aria-hidden />Questions about your plan? Contact your SABSN Billing administrator.</span>
          <a href="/admin" className="font-semibold text-brand-800 underline-offset-2 hover:underline">Admin Portal →</a>
        </div>
      </div>
    </div>
  );
}

/** Shown to Staff users when the subscription plan is expired/inactive. */
export function StaffPlanLockedScreen({ d }: { d: Subscription }) {
  const user = useSession(s => s.user);
  const refresh = () => queryClient.invalidateQueries({ queryKey: SUB_KEY });
  return (
    <div className="flex min-h-dvh items-center justify-center bg-frame p-4">
      <div className="w-full max-w-[540px] rounded-[28px] bg-panel p-6 shadow-[0_20px_50px_rgba(16,40,28,.10)] md:p-9">
        <div className="flex items-center gap-3">
          <ShopMark size="md" />
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-semibold uppercase tracking-wider text-ink-3">Logged in as {user?.name || 'Staff'}</div>
            <h1 className="text-[24px] font-bold leading-tight text-ink">
              {d.state === 'ended' ? 'Subscription Plan Expired' : d.state === 'scheduled' ? 'Plan Scheduled' : 'Subscription Not Active'}
            </h1>
          </div>
        </div>
        <div className="mt-5 flex items-start gap-3 rounded-2xl bg-danger-soft px-4 py-3.5 text-[13.5px] text-danger">
          <XCircle className="mt-0.5 size-5 shrink-0" aria-hidden />
          <div>
            <b className="block">Billing is paused</b>
            <span>
              {d.state === 'ended'
                ? <>The subscription expired on <b>{formatDateTime(d.expires_at)}</b>. Billing cannot be used until a renewal is verified and approved by the administrator.</>
                : d.state === 'scheduled'
                  ? <>Your plan is scheduled to start on <b>{formatDateTime(d.started_at)}</b> and will remain active until <b>{formatDateTime(d.expires_at)}</b>.</>
                  : 'The shop’s subscription is not active yet. Please ask the shop owner or administrator to activate the plan.'}
            </span>
          </div>
        </div>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <Button variant="secondary" icon={<RefreshCw className="size-4" />} onClick={refresh}>Check Status</Button>
          <Button variant="danger" icon={<LogOut className="size-4" />} onClick={confirmLogout}>Log out</Button>
        </div>
      </div>
    </div>
  );
}

/** Shown when Admin has specifically disallowed billing access for this user account. */
export function BillingDisallowedScreen() {
  const user = useSession(s => s.user);
  const refresh = () => useSession.getState().refreshMe();
  return (
    <div className="flex min-h-dvh items-center justify-center bg-frame p-4">
      <div className="w-full max-w-[540px] rounded-[28px] bg-panel p-6 shadow-[0_20px_50px_rgba(16,40,28,.10)] md:p-9">
        <div className="flex items-center gap-3">
          <ShopMark size="md" />
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-semibold uppercase tracking-wider text-ink-3">{user?.name} · {user?.role === 'owner' ? 'Owner' : 'Staff'}</div>
            <h1 className="text-[24px] font-bold leading-tight text-ink">Billing Access Disabled</h1>
          </div>
        </div>
        <div className="mt-5 flex items-start gap-3 rounded-2xl bg-warn-soft px-4 py-3.5 text-[13.5px] text-warn">
          <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden />
          <div>
            <b className="block text-ink">You are not allowed to use billing right now</b>
            <span className="text-ink-2">
              The administrator has disallowed billing access for your user account. Once the administrator enables billing for your account, this screen will unlock automatically.
            </span>
          </div>
        </div>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <Button variant="secondary" icon={<RefreshCw className="size-4" />} onClick={refresh}>Refresh Access</Button>
          <Button variant="danger" icon={<LogOut className="size-4" />} onClick={confirmLogout}>Log out</Button>
        </div>
      </div>
    </div>
  );
}

/** Reminder strip on every page in the last 7 days of a plan (after expiry the plan screen takes over). */
export function PlanBanner() {
  const d = useSubscription().data;
  const owner = useIsOwner();
  const [hidden, setHidden] = useState(() => sessionStorage.getItem('plan-banner') === (d?.until ?? ''));
  if (!d || hidden || d.state !== 'ending') return null;
  return (
    <div role="status" className="mx-auto mt-4 flex w-[calc(100%-2rem)] max-w-[1400px] flex-wrap items-center gap-3 rounded-2xl bg-[#FFF6E5] px-4 py-3 text-[13px] text-[#7A4B00] md:w-[calc(100%-3.5rem)]">
      <CalendarClock className="size-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        Your plan ends {d.days_left === 0 ? <b>today</b> : <>in <b>{d.days_left} {d.days_left === 1 ? 'day' : 'days'}</b> ({formatDateTime(d.expires_at)})</>}. After expiry, billing pauses until Admin verifies your renewal payment.
      </span>
      {owner && <Link to="/settings#plan" className="inline-flex h-9 items-center rounded-full bg-white px-4 font-semibold text-ink shadow-sm hover:bg-soft">Renew</Link>}
      <button type="button" aria-label="Hide for now" className="h-9 cursor-pointer rounded-full px-3 font-semibold opacity-70 hover:opacity-100"
        onClick={() => { sessionStorage.setItem('plan-banner', d.until ?? ''); setHidden(true); }}>Later</button>
    </div>
  );
}
