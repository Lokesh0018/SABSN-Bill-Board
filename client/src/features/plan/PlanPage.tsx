import { useState } from 'react';
import { Check, Minus, Repeat } from 'lucide-react';
import { apiPost, legalUrl } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { Page } from '@/app/layout/AppLayout';
import { Button, Card, CardHeader, Empty, ErrorState, PageHeader, PageLoader, Pill, confirmAction } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { useSession } from '@/stores/session';
import { dayBefore, longDate, rs } from '@/lib/format';
import { toast } from '@/lib/notify';
import { cn } from '@/lib/cn';
import type { License } from '@/types/api';
import { usePlan } from './queries';
import { autopayOn, payPlan } from './razorpay';
import { PlanSheet } from './components/PlanSheet';
import { PLAN_ICON } from './constants';
import { printPlanReceipt } from './PlanReceipt';

const STATE: Record<string, [string, 'ok' | 'warn' | 'danger']> = {
  active: ['Active', 'ok'], grace: ['Payment due', 'warn'], readonly: ['Read-only · not paid', 'danger'], blocked: ['Paused', 'danger'], new: ['Not paid yet', 'warn'],
};
const METHOD: Record<string, string> = { razorpay: 'Online', cash: 'Paid to SHM', autopay: 'AutoPay', free: 'Free' };

function AutopayCard({ L }: { L: License }) {
  const A = L.autopay || { status: 'off' };
  const [busy, setBusy] = useState(false);
  if (!L.online_pay) return null;
  if (A.status === 'on') {
    return (
      <Card className="flex items-center gap-4 border-ok/30 bg-ok-soft/50 p-4">
        <div className="grid size-11 place-items-center rounded-xl bg-ok-soft text-ok"><Repeat className="size-5" /></div>
        <div className="flex-1"><b className="block">AutoPay is ON</b><span className="text-[13px] text-ink-2">Your plan is paid by itself every month{A.next_date ? <> · next on <b>{longDate(A.next_date)}</b></> : ''}.</span></div>
        <Button size="sm" onClick={() => confirmAction({
          title: 'Turn off AutoPay?', danger: true, confirmLabel: 'Turn off',
          message: <>No more automatic payments. Your plan stays valid till <b>{longDate(L.valid_till)}</b>; after that please pay each month with the Pay button.</>,
          onConfirm: async () => {
            const r = await apiPost<{ license: License }>('autopay/cancel', {});
            useSession.getState().setLicense(r.license);
            queryClient.invalidateQueries({ queryKey: ['plan'] });
            toast('AutoPay turned off');
          },
        })}>Turn off</Button>
      </Card>
    );
  }
  const [title, sub] = A.status === 'failed' ? ['AutoPay payment failed', 'Pay with the button above, or turn AutoPay on again.']
    : A.status === 'changed' ? ['Plan or price changed: turn AutoPay on again', 'Approve the new amount once.']
      : ['AutoPay', 'Approve once in your UPI app. Then the plan is paid every month by itself. Stop any time.'];
  return (
    <Card className={cn('flex flex-wrap items-center gap-4 p-4', A.status === 'failed' && 'border-danger/30')}>
      <div className="grid size-11 place-items-center rounded-xl bg-saffron-100 text-saffron-700"><Repeat className="size-5" /></div>
      <div className="min-w-[200px] flex-1"><b className="block">{title}</b><span className="text-[13px] text-ink-2">{sub}</span></div>
      <Button variant="primary" loading={busy} onClick={async () => { setBusy(true); await autopayOn(); setBusy(false); }}>Turn on AutoPay</Button>
    </Card>
  );
}

export function PlanPage() {
  const q = usePlan();
  const settings = useSession(s => s.settings);
  const [paying, setPaying] = useState(false);
  if (q.isPending) return <Page><PageLoader /></Page>;
  if (q.isError) return <Page><ErrorState message={q.error.message} onRetry={() => q.refetch()} /></Page>;
  const d = q.data;
  const L = d.license;
  const [stLabel, stTone] = STATE[L.state] || STATE.active;
  const left = Math.max(0, L.days_left);
  const pctLeft = L.state === 'active' ? Math.max(4, Math.min(100, (left * 100) / 30)) : 100;
  const autopayOnNow = L.online_pay && L.autopay?.status === 'on' && L.state !== 'readonly';

  return (
    <Page wide>
      <PageHeader title="My Plan" subtitle="Your plan, payments and receipts" />

      <div className={cn('relative overflow-hidden rounded-3xl p-6 text-white shadow-card md:p-7',
        L.state === 'active' ? 'bg-gradient-to-br from-brand-700 via-brand-800 to-brand-900' : L.state === 'grace' ? 'bg-gradient-to-br from-saffron-600 to-brand-800' : 'bg-gradient-to-br from-[#8f2a22] to-brand-900')}>
        <div className="pointer-events-none absolute -right-16 -top-16 size-64 rounded-full bg-white/5" />
        <div className="relative flex flex-wrap items-center gap-6">
          <div className="flex min-w-[260px] flex-1 items-center gap-4">
            <div className="grid size-16 place-items-center rounded-2xl bg-white/12 text-[32px]">{PLAN_ICON[L.plan]}</div>
            <div className="flex-1">
              <div className="text-[12px] font-semibold uppercase tracking-wider text-white/60">Your plan</div>
              <div className="flex flex-wrap items-center gap-2"><h2 className="text-[26px] font-extrabold">{L.plan_name}</h2><Pill tone={stTone}>{stLabel}</Pill></div>
              <p className="mt-0.5 text-[13.5px] text-white/80">
                {L.state === 'active' ? <>Valid till <b className="text-white">{longDate(L.valid_till)}</b> · {left} day{left === 1 ? '' : 's'} left</>
                  : L.state === 'grace' ? <>This month's payment is due · pay by <b className="text-white">{longDate(dayBefore(L.readonly_from))}</b></>
                    : <>Ended {longDate(L.valid_till)} · new bills paused</>}
              </p>
              <div className="mt-3 h-1.5 max-w-sm overflow-hidden rounded-full bg-white/15">
                <i className={cn('block h-full rounded-full', L.state !== 'active' ? 'bg-red-300' : left <= 5 ? 'bg-marigold-400' : 'bg-emerald-300')} style={{ width: `${pctLeft}%` }} />
              </div>
            </div>
          </div>
          <div className="flex flex-col items-start gap-1.5 md:items-end">
            <div><b className="text-[30px] font-extrabold">₹{L.price}</b><span className="ml-1 text-[13px] text-white/65">+ GST · a month</span></div>
            {autopayOnNow ? <><Pill tone="ok">🔁 Paid by AutoPay</Pill><small className="text-white/65">Next payment goes by itself on {longDate(L.autopay?.next_date)}</small></>
              : L.online_pay && L.state === 'active' && L.days_left > 7 ? <><Pill tone="ok">✅ Paid till {longDate(L.valid_till)}</Pill><small className="text-white/65">The Pay button comes 7 days before this date</small></>
                : L.online_pay ? <><Button variant="accent" size="lg" loading={paying} onClick={async () => { setPaying(true); await payPlan(); setPaying(false); }}>Pay now</Button><small className="text-white/65">UPI · cards · net banking · secured by Razorpay</small></>
                  : <><Button disabled>Online payment coming soon</Button><small className="text-white/65">Pay SHM Technologies directly for now{L.support_phone ? ' · ' + L.support_phone : ''}; they add the month.</small></>}
          </div>
        </div>
      </div>

      <AutopayCard L={L} />

      <section className="space-y-3">
        <CardHeader title="Compare plans" subtitle="Every plan is monthly. Change any time." />
        <div className="grid gap-4 md:grid-cols-3">
          {d.plans.map(p => (
            <div key={p.id} className={cn('card relative flex flex-col p-5', p.id === L.plan && 'ring-2 ring-brand-700', p.popular && p.id !== L.plan && 'ring-2 ring-saffron-400')}>
              {p.popular && <span className="absolute -top-2.5 left-5 rounded-full bg-saffron-500 px-2.5 py-0.5 text-[11px] font-bold text-white">Most popular</span>}
              <div className="flex items-center gap-2.5"><span className="text-[24px]">{PLAN_ICON[p.id]}</span><div><b className="block text-[16px]">{p.name}</b><small className="text-ink-3">{p.tag}</small></div></div>
              <div className="my-4"><b className="text-[28px] font-extrabold">₹{p.price}</b><span className="ml-1 text-[12.5px] text-ink-3">+ GST · a month</span></div>
              <ul className="mb-5 flex-1 space-y-2 text-[13px]">
                {d.features.map(f => {
                  const yes = f.id === 'core' || f.id.startsWith('core') || (p.features || []).includes(f.id);
                  return <li key={f.id} className={cn('flex items-start gap-2', !yes && 'text-ink-3')}>{yes ? <Check className="mt-0.5 size-4 shrink-0 text-ok" /> : <Minus className="mt-0.5 size-4 shrink-0" />}{f.label}</li>;
                })}
              </ul>
              {p.id === L.plan ? <Button disabled block>✓ Your plan</Button>
                : <Button variant={p.popular ? 'primary' : 'secondary'} block onClick={() => openDialog(<PlanSheet plan={p} license={L} />)}>Choose {p.name}</Button>}
            </div>
          ))}
        </div>
      </section>

      <Card className="overflow-hidden">
        <div className="p-5 pb-3"><CardHeader title="Payment history" subtitle="Download a receipt for your accounts" /></div>
        {d.payments.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="bg-soft text-left text-[11px] uppercase tracking-wide text-ink-3"><tr><th className="px-5 py-2.5">Paid on</th><th className="px-3 py-2.5">For</th><th className="px-3 py-2.5 text-right">Amount</th><th className="px-5 py-2.5" /></tr></thead>
              <tbody className="divide-y divide-line-soft">
                {d.payments.map(p => (
                  <tr key={p.id}>
                    <td className="px-5 py-3 whitespace-nowrap">{longDate(p.paid_at.slice(0, 10))}<br /><small className="text-ink-3">{p.receipt} · {METHOD[p.method] || p.method}</small></td>
                    <td className="px-3 py-3">{p.plan}<br /><small className="text-ink-3">{longDate(p.from)} – {longDate(p.to)}</small></td>
                    <td className="tnum px-3 py-3 text-right font-bold">{p.amount ? rs(p.amount) : 'Free'}</td>
                    <td className="px-5 py-3 text-right"><Button size="sm" onClick={() => printPlanReceipt(p, L, String(settings.gstin || ''))}>Receipt</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty title="No payments yet">Your payments and receipts will show here.</Empty>}
      </Card>
      <p className="text-center text-[12.5px] text-ink-3">
        {[['terms', 'Terms'], ['privacy', 'Privacy'], ['refund', 'Refund'], ['contact', 'Contact']].map(([h, t], i) => (
          <span key={h}>{i > 0 && ' · '}<a className="hover:underline" href={legalUrl(h)} target="_blank" rel="noopener">{t}</a></span>
        ))}
      </p>
    </Page>
  );
}
