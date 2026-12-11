import { useState } from 'react';
import { Link } from 'react-router';
import { BadgeCheck, CalendarClock, Check, Crown, Download, Loader2, LogOut, Repeat, ShieldCheck, XCircle } from 'lucide-react';
import { queryClient } from '@/app/queryClient';
import { Button, Modal, Spacer } from '@/components/ui';
import { closeDialog, openDialog } from '@/stores/dialogs';
import { download } from '@/api/client';
import { dmy, rs } from '@/lib/format';
import { errorText, toast } from '@/lib/notify';
import { cn } from '@/lib/cn';
import { ShopMark } from '@/features/print/ShopMark';
import { confirmLogout } from '@/app/layout/LogoutDialog';
import { SUB_KEY, cancelAutopay, payForPlan, savedPct, setupAutopay, useSubscription, type Plan, type Subscription } from './queries';

const PER: Record<number, string> = { 1: 'month', 3: '3 months', 12: 'year' };
const FEATURES = ['Unlimited bills, A4 + 3-inch', 'Reports, Pay later, Excel', 'WhatsApp bills and PDF'];

/** The three plans with Razorpay pay buttons (Settings and the plan screen). */
function PlanCards({ d }: { d: Subscription }) {
  const [busy, setBusy] = useState<string | null>(null);
  const autopayOn = !!d.autopay && ['authenticated', 'active', 'pending'].includes(d.autopay.status);
  /** Subscribe = AutoPay from the first payment: charged now (no running plan) or from the plan's end date, then every period. */
  const subscribe = async (p: Plan) => {
    if (busy) return;
    setBusy(p.id);
    try {
      if (await setupAutopay(p)) toast.success(d.active ? `AutoPay is on: the ${p.label.toLowerCase()} plan renews by itself.` : `Thank you! Your ${p.label.toLowerCase()} plan is active and renews automatically.`);
    } catch (e) { toast.error(errorText(e)); }
    setBusy(null);
  };
  /** Pay once (no mandate): for banks / cards without AutoPay; AutoPay is offered after. */
  const pay = async (p: Plan) => {
    if (busy) return;
    setBusy(p.id + ':once');
    try {
      if (await payForPlan(p)) {
        toast.success(`Thank you! Your ${p.label.toLowerCase()} plan is active.`);
        // after a manual payment, offer AutoPay so the next renewal happens by itself
        const now = queryClient.getQueryData<Subscription>(SUB_KEY);
        if (!now?.autopay) openDialog(<AutopayOffer plan={p} until={now?.until ?? null} />);
      }
    } catch (e) { toast.error(errorText(e)); }
    setBusy(null);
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
            <button type="button" disabled={!d.online || !!busy || autopayOn} onClick={() => subscribe(p)}
              title={autopayOn ? 'AutoPay is already on (Settings → Subscription)' : undefined}
              className={cn('mt-5 inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full text-[14px] font-semibold transition-[filter,background-color] duration-150 disabled:cursor-not-allowed disabled:opacity-50',
                best ? 'bg-cta text-white shadow-[0_8px_18px_rgba(11,63,43,.22)] hover:brightness-110' : 'border-2 border-brand-800 bg-white text-brand-800 hover:bg-brand-50')}>
              {busy === p.id && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {autopayOn && d.autopay?.plan === p.id ? 'AutoPay on' : d.active ? 'Renew automatically' : `Subscribe ${rs(p.price)}`}
            </button>
            <span className="mt-1.5 text-center text-[11.5px] text-ink-3">
              {d.active ? `First charge on ${dmy(d.until)}, then` : `${rs(p.price)} now, then`} every {PER[p.months] ?? `${p.months} months`} automatically ·{' '}
              <button type="button" disabled={!d.online || !!busy} onClick={() => pay(p)}
                className="cursor-pointer font-semibold text-brand-800 underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:opacity-50">
                {busy === p.id + ':once' ? 'Opening…' : isCurrent ? 'renew once' : 'pay once'}
              </button>
            </span>
          </div>
        );
      })}
    </div>
  );
}

const PayNote = ({ d }: { d: Subscription }) => (
  <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-3">
    <span className="flex items-center gap-1.5"><ShieldCheck className="size-4 shrink-0 text-brand-700" aria-hidden />Secure payment by Razorpay: UPI, cards, netbanking, wallets</span>
    <span className="flex items-center gap-1.5"><CalendarClock className="size-4 shrink-0" aria-hidden />A renewal adds to the current end date: no paid days are lost</span>
    {!d.online && <b className="w-full text-danger">Online payment is not set up on the server yet (Razorpay keys missing).</b>}
  </p>
);

/** Settings → Subscription: current plan + the plans. */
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
            <b className="block text-[20px] leading-tight">{current?.label ?? 'Plan'} plan</b>
            <span className="text-[13px] text-white/80">Active till {dmy(d.until)}{d.last ? ` · last paid ${rs(d.last.amount)}` : ''}</span>
          </div>
          {d.days_left !== null && (
            <div className="rounded-2xl bg-white/12 px-4 py-2 text-center ring-1 ring-white/20">
              <b className="tnum block text-[24px] leading-none">{d.days_left}</b>
              <span className="text-[11px] text-white/75">{d.days_left === 1 ? 'day left' : 'days left'}</span>
            </div>
          )}
        </div>
      </div>
      <AutopayCard d={d} />
      <PlanCards d={d} />
      <PayNote d={d} />
    </div>
  );
}

/** AutoPay status in Settings: on (next charge, turn off) or off (turn on for the current plan). */
function AutopayCard({ d }: { d: Subscription }) {
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const plan = d.plans.find(p => p.id === (d.autopay?.plan ?? d.plan));
  const a = d.autopay;
  const on = !!a && ['authenticated', 'active', 'pending'].includes(a.status);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { if ((await fn()) !== false) toast.success(ok); } catch (e) { toast.error(errorText(e)); }
    setBusy(false); setSure(false);
  };
  if (!plan) return null;
  return (
    <div className={cn('flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3.5', on ? 'bg-[#E8F5EC]' : a?.status === 'halted' ? 'bg-danger-soft' : 'bg-panel')}>
      <span className={cn('grid size-10 shrink-0 place-items-center rounded-full', on ? 'bg-brand-800 text-white' : 'bg-white text-ink-2')} aria-hidden><Repeat className="size-[18px]" /></span>
      <div className="min-w-0 flex-1 text-[13px]">
        <b className="block text-[14px] text-ink">{on ? 'AutoPay is on' : a?.status === 'halted' ? 'AutoPay stopped: a charge failed' : 'AutoPay is off'}</b>
        <span className="text-ink-2">
          {on ? <>{plan.label} plan renews by itself{a?.next_at ? <> · next charge <b>{rs(plan.price)}</b> on <b>{dmy(a.next_at)}</b></> : ''}{a?.method ? ` · ${a.method.toUpperCase()}` : ''}</>
            : a?.status === 'halted' ? 'Turn it on again, or pay below to renew.'
            : `Renew the ${plan.label.toLowerCase()} plan automatically by UPI AutoPay, card or netbanking. Turn it off any time.`}
        </span>
      </div>
      {on ? (
        <Button variant={sure ? 'danger' : 'secondary'} loading={busy} disabled={!d.online} onClick={() => (sure ? run(cancelAutopay, 'AutoPay turned off') : setSure(true))}>
          {sure ? 'Yes, turn off' : 'Turn off'}
        </Button>
      ) : (
        <Button variant="primary" loading={busy} disabled={!d.online} onClick={() => run(() => setupAutopay(plan), 'AutoPay is on')}>Turn on AutoPay</Button>
      )}
    </div>
  );
}

/** Shown right after a manual payment: turn on AutoPay for the same plan (first automatic charge when this one ends). */
function AutopayOffer({ plan, until }: { plan: Plan; until: string | null }) {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { if (await setupAutopay(plan)) { toast.success('AutoPay is on'); closeDialog(); } else setBusy(false); }
    catch (e) { toast.error(errorText(e)); setBusy(false); }
  };
  return (
    <Modal title="Turn on AutoPay?" subtitle="Never miss a renewal." size="sm" onClose={() => { if (!busy) closeDialog(); }} locked={busy}
      footer={<><Button onClick={() => closeDialog()} disabled={busy}>Not now</Button><Spacer /><Button variant="primary" loading={busy} onClick={go}>Turn on AutoPay</Button></>}>
      <div className="flex items-start gap-3 rounded-2xl bg-panel p-4 text-[13.5px] text-ink-2">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-brand-800 text-white" aria-hidden><Repeat className="size-5" /></span>
        <p>
          Your <b className="text-ink">{plan.label}</b> plan renews by itself{until ? <> on <b className="text-ink">{dmy(until)}</b></> : ''} for <b className="text-ink">{rs(plan.price)}</b>,
          by UPI AutoPay, card or netbanking. You approve it once in Razorpay; turn it off any time in Settings → Subscription.
        </p>
      </div>
      <p className="text-[12px] text-ink-3">Your bank may ask for a small check amount, which Razorpay returns.</p>
    </Modal>
  );
}

/**
 * Full screen shown after login while no plan is active (the server refuses every feature until then).
 * The owner can pay, download a backup of their data, or log out.
 */
export function PlanScreen({ d }: { d: Subscription }) {
  const ended = d.state === 'ended';
  return (
    <div className="min-h-dvh bg-frame p-3 md:p-6">
      <div className="mx-auto flex max-w-[1100px] flex-col gap-6 rounded-[28px] bg-panel p-5 md:p-10">
        <div className="flex flex-wrap items-center gap-4">
          <ShopMark size="md" />
          <div className="min-w-0 flex-1">
            <h1 className="text-[26px] font-bold leading-tight tracking-tight text-ink md:text-[34px]">{ended ? 'Your plan has ended' : 'Choose a plan to start'}</h1>
            <p className="mt-1 text-[14px] text-ink-3">
              {ended ? <>It ended on <b className="text-ink-2">{dmy(d.until)}</b>. Renew to keep billing. All your bills, products and customers are safe.</>
                : 'SABSN Billing needs an active plan. Subscribe once: the app opens straight away and the plan renews automatically.'}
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
        {ended && (
          <div className="flex items-start gap-3 rounded-2xl bg-danger-soft px-4 py-3 text-[13px] text-danger">
            <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>New bills, reports and the other screens are paused until the plan is renewed.</span>
          </div>
        )}
        <PlanCards d={d} />
        <PayNote d={d} />
        <p className="flex items-center gap-2 text-[12px] text-ink-3"><Crown className="size-4 shrink-0" aria-hidden />Questions about your plan? Contact your SABSN Billing provider.</p>
      </div>
    </div>
  );
}

/** Reminder strip on every page in the last 7 days of a plan (after that the plan screen takes over). */
export function PlanBanner() {
  const d = useSubscription().data;
  const [hidden, setHidden] = useState(() => sessionStorage.getItem('plan-banner') === (d?.until ?? ''));
  if (!d || hidden || d.state !== 'ending') return null;
  return (
    <div role="status" className="mx-auto mt-4 flex w-[calc(100%-2rem)] max-w-[1400px] flex-wrap items-center gap-3 rounded-2xl bg-[#FFF6E5] px-4 py-3 text-[13px] text-[#7A4B00] md:w-[calc(100%-3.5rem)]">
      <CalendarClock className="size-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        Your plan ends {d.days_left === 0 ? <b>today</b> : <>in <b>{d.days_left} {d.days_left === 1 ? 'day' : 'days'}</b> ({dmy(d.until)})</>}. After that the app pauses until it is renewed.
      </span>
      <Link to="/settings#plan" className="inline-flex h-9 items-center rounded-full bg-white px-4 font-semibold text-ink shadow-sm hover:bg-soft">Renew</Link>
      <button type="button" aria-label="Hide for now" className="h-9 cursor-pointer rounded-full px-3 font-semibold opacity-70 hover:opacity-100"
        onClick={() => { sessionStorage.setItem('plan-banner', d.until ?? ''); setHidden(true); }}>Later</button>
    </div>
  );
}
