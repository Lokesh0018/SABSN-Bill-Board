import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import qrcode from 'qrcode-generator';
import { BadgeCheck, CalendarClock, Check, Clock4, Copy, Crown, Smartphone, XCircle } from 'lucide-react';
import { apiPost } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { Button, Field, FormError, Modal, Spacer } from '@/components/ui';
import { closeDialog, openDialog } from '@/stores/dialogs';
import { dmy, rs } from '@/lib/format';
import { errorText, toast } from '@/lib/notify';
import { cn } from '@/lib/cn';
import { SUB_KEY, savedPct, upiLink, useSubscription, type Plan, type Subscription } from './queries';

const PER: Record<number, string> = { 1: 'month', 3: '3 months', 12: 'year' };

/** Settings → Subscription: current plan, the three plans, pay by UPI. */
export function SubscriptionBody() {
  const q = useSubscription();
  const d = q.data;
  if (q.isPending) return <div className="h-[260px] animate-pulse rounded-2xl bg-panel motion-reduce:animate-none" />;
  if (q.isError || !d) return <p className="text-[13px] text-danger">Could not load the plan. {q.error ? errorText(q.error) : ''}</p>;
  const current = d.plans.find(p => p.id === d.plan);

  return (
    <div className="space-y-5">
      {/* status */}
      <div className={cn('relative overflow-hidden rounded-[20px] p-5 text-white', d.state === 'ended' ? 'bg-[linear-gradient(135deg,#9A3B2E,#5C1F17)]' : 'bg-hero shadow-hero')}>
        <div className="relative flex flex-wrap items-center gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-full bg-white/15" aria-hidden>
            {d.state === 'ended' ? <XCircle className="size-6" /> : d.state === 'none' ? <Crown className="size-6" /> : <BadgeCheck className="size-6" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-semibold uppercase tracking-[.12em] text-white/70">Your plan</div>
            <b className="block text-[20px] leading-tight">
              {d.state === 'none' ? 'No plan yet' : `${current?.label ?? 'Plan'} plan${d.state === 'ended' ? ' · ended' : ''}`}
            </b>
            <span className="text-[13px] text-white/80">
              {d.state === 'none' ? 'Choose a plan below. Billing keeps working while you decide.'
                : d.state === 'ended' ? `Ended on ${dmy(d.until)}. Billing still works: renew to stay covered.`
                : `Active till ${dmy(d.until)}`}
            </span>
          </div>
          {d.days_left !== null && d.state !== 'ended' && (
            <div className="rounded-2xl bg-white/12 px-4 py-2 text-center ring-1 ring-white/20">
              <b className="tnum block text-[24px] leading-none">{d.days_left}</b>
              <span className="text-[11px] text-white/75">{d.days_left === 1 ? 'day left' : 'days left'}</span>
            </div>
          )}
        </div>
      </div>

      {/* waiting / last decision */}
      {d.pending ? (
        <div className="flex items-start gap-3 rounded-2xl bg-[#FFF6E5] px-4 py-3 text-[13px] text-[#7A4B00]">
          <Clock4 className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span><b>Payment received for checking:</b> {labelOf(d, d.pending.plan)} · {rs(d.pending.amount)} · UPI ref <span className="font-mono">{d.pending.utr}</span>. Your plan is extended as soon as it is confirmed (usually within a day).</span>
        </div>
      ) : d.last?.status === 'rejected' ? (
        <div className="flex items-start gap-3 rounded-2xl bg-danger-soft px-4 py-3 text-[13px] text-danger">
          <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>The payment with UPI ref <span className="font-mono">{d.last.utr}</span> could not be found. Please check the reference number and send it again.</span>
        </div>
      ) : null}

      {/* plans */}
      <div role="list" className="grid gap-4 md:grid-cols-3">
        {d.plans.map(p => {
          const save = savedPct(d.plans, p);
          const best = p.months === 12;
          const isCurrent = d.plan === p.id && d.state !== 'none' && d.state !== 'ended';
          return (
            <div key={p.id} role="listitem"
              className={cn('relative flex flex-col rounded-[20px] border-2 bg-white p-5 transition-shadow duration-200 hover:shadow-[0_14px_34px_rgba(16,40,28,.10)]',
                best ? 'border-brand-700' : 'border-line-soft')}>
              {best && <span className="absolute -top-3 left-5 rounded-full bg-brand-800 px-3 py-1 text-[11px] font-semibold text-white">Best value</span>}
              <div className="flex items-center gap-2">
                <b className="flex-1 text-[16px] text-ink">{p.label}</b>
                {save > 0 && <span className="rounded-full bg-[#E8F5EC] px-2.5 py-0.5 text-[11.5px] font-semibold text-brand-800">Save {save}%</span>}
              </div>
              <div className="mt-3 flex items-baseline gap-1">
                <b className="tnum text-[30px] font-bold leading-none tracking-tight text-ink">{rs(p.price)}</b>
                <span className="text-[13px] text-ink-3">/ {PER[p.months] ?? `${p.months} months`}</span>
              </div>
              <span className="tnum mt-1 text-[12px] text-ink-3">{p.months > 1 ? `${rs(Math.round(p.price / p.months))} a month` : 'Pay month by month'}</span>
              <ul className="mt-4 space-y-1.5 text-[12.5px] text-ink-2">
                {['Unlimited bills, A4 + 3-inch', 'Reports, Pay later, Excel', 'WhatsApp bills and PDF'].map(t => (
                  <li key={t} className="flex items-center gap-2"><Check className="size-3.5 shrink-0 text-brand-700" aria-hidden />{t}</li>
                ))}
              </ul>
              <button type="button" disabled={!!d.pending} onClick={() => openDialog(<PayDialog sub={d} plan={p} />)}
                className={cn('mt-5 inline-flex h-11 w-full cursor-pointer items-center justify-center rounded-full text-[14px] font-semibold transition-[filter,background-color] duration-150 disabled:cursor-not-allowed disabled:opacity-50',
                  best ? 'bg-cta text-white shadow-[0_8px_18px_rgba(11,63,43,.22)] hover:brightness-110' : 'border-2 border-brand-800 bg-white text-brand-800 hover:bg-brand-50')}>
                {isCurrent ? 'Renew' : d.state === 'none' || d.state === 'ended' ? 'Choose' : 'Switch'} {p.label.toLowerCase()}
              </button>
            </div>
          );
        })}
      </div>
      <p className="flex items-center gap-2 text-[12px] text-ink-3">
        <CalendarClock className="size-4 shrink-0" aria-hidden />
        A new plan starts when the current one ends, so no paid days are lost.
      </p>
    </div>
  );
}

const labelOf = (d: Subscription, id: string) => d.plans.find(p => p.id === id)?.label ?? id;

/** Pay by UPI: QR (scan with any UPI app) or open the UPI app on this phone, then send the UPI reference. */
function PayDialog({ sub, plan }: { sub: Subscription; plan: Plan }) {
  const [utr, setUtr] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const link = sub.pay ? upiLink(sub.pay, plan) : '';
  const qr = useMemo(() => {
    if (!link) return '';
    const g = qrcode(0, 'M'); g.addData(link); g.make();
    return g.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }, [link]);
  const clean = utr.replace(/\s+/g, '').toUpperCase();

  const send = async () => {
    if (!/^[0-9A-Z]{6,30}$/.test(clean)) return setErr('Type the UPI reference number (UTR) from your payment app: usually 12 digits.');
    setBusy(true); setErr('');
    try {
      await apiPost('subscription/paid', { plan: plan.id, utr: clean });
      queryClient.invalidateQueries({ queryKey: SUB_KEY });
      closeDialog();
      toast.success('Thank you! Your payment is being checked.');
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  };

  return (
    <Modal title={`${plan.label} plan · ${rs(plan.price)}`} subtitle="Pay by UPI, then send the UPI reference number." size="sm" onClose={() => closeDialog()} locked={busy}
      footer={<><Button onClick={() => closeDialog()} disabled={busy}>Cancel</Button><Spacer />
        <Button variant="primary" loading={busy} disabled={!sub.pay} onClick={send}>I have paid</Button></>}>
      {sub.pay ? (
        <>
          <div className="flex flex-col items-center gap-3 rounded-2xl bg-panel p-4">
            <span className="qr block size-48 rounded-xl bg-white p-2 [&>svg]:size-full" role="img" aria-label={`UPI QR code to pay ${rs(plan.price)} to ${sub.pay.payee}`} dangerouslySetInnerHTML={{ __html: qr }} />
            <div className="text-center text-[12.5px] text-ink-2">Scan with GPay, PhonePe, Paytm or any UPI app</div>
            <div className="flex w-full items-center gap-2 rounded-xl bg-white px-3 py-2 text-[13px] ring-1 ring-line-soft">
              <span className="min-w-0 flex-1"><span className="block text-[11px] text-ink-3">Pay to {sub.pay.payee}</span><b className="block truncate font-mono">{sub.pay.upi}</b></span>
              <button type="button" aria-label="Copy UPI ID" className="grid size-10 cursor-pointer place-items-center rounded-full text-ink-2 hover:bg-soft"
                onClick={() => { navigator.clipboard?.writeText(sub.pay!.upi).then(() => toast('UPI ID copied'), () => {}); }}>
                <Copy className="size-4" />
              </button>
            </div>
            <a href={link} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-cta text-[14px] font-semibold text-white md:hidden">
              <Smartphone className="size-4" aria-hidden /> Open UPI app
            </a>
          </div>
          <Field label="UPI reference number (UTR)" hint="After paying, your UPI app shows a 12-digit reference. Type it here.">
            <input className="input font-mono tracking-wider" data-autofocus inputMode="text" maxLength={30} autoComplete="off" spellCheck={false}
              placeholder="e.g. 431245678901" value={utr} onChange={e => setUtr(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') send(); }} />
          </Field>
        </>
      ) : (
        <p className="rounded-2xl bg-panel p-4 text-[13px] text-ink-2">Online payment is not set up yet. Please ask your app provider for the payment details.</p>
      )}
      <FormError>{err}</FormError>
    </Modal>
  );
}

/** Reminder strip on every page: 7 days before the plan ends, and after it ended (billing keeps working). */
export function PlanBanner() {
  const d = useSubscription().data;
  const [hidden, setHidden] = useState(() => sessionStorage.getItem('plan-banner') === (d?.until ?? ''));
  if (!d || hidden || (d.state !== 'ending' && d.state !== 'ended') || d.pending) return null;
  const ended = d.state === 'ended';
  return (
    <div role="status" className={cn('mx-auto mt-4 flex w-[calc(100%-2rem)] max-w-[1400px] flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-[13px] md:w-[calc(100%-3.5rem)]',
      ended ? 'bg-danger-soft text-danger' : 'bg-[#FFF6E5] text-[#7A4B00]')}>
      <CalendarClock className="size-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        {ended ? <>Your plan ended on <b>{dmy(d.until)}</b>. Billing still works: renew to stay covered.</>
          : <>Your plan ends {d.days_left === 0 ? <b>today</b> : <>in <b>{d.days_left} {d.days_left === 1 ? 'day' : 'days'}</b> ({dmy(d.until)})</>}.</>}
      </span>
      <Link to="/settings#plan" className="inline-flex h-9 items-center rounded-full bg-white px-4 font-semibold text-ink shadow-sm hover:bg-soft">Renew</Link>
      <button type="button" aria-label="Hide for now" className="h-9 cursor-pointer rounded-full px-3 font-semibold opacity-70 hover:opacity-100"
        onClick={() => { sessionStorage.setItem('plan-banner', d.until ?? ''); setHidden(true); }}>Later</button>
    </div>
  );
}
