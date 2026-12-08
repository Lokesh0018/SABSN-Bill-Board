import { Check } from 'lucide-react';
import { useSession } from '@/stores/session';
import { openDialog } from '@/stores/dialogs';
import { Button, ErrorState, Spinner } from '@/components/ui';
import { AuthLayout } from '@/features/auth/AuthLayout';
import { cn } from '@/lib/cn';
import { usePlans } from './queries';
import { PlanSheet } from './components/PlanSheet';
import { PLAN_ICON, PLAN_POINTS } from './constants';

/** New shop: the owner picks a plan and pays before billing starts. The month starts on the day they pay. */
export function PickPlanPage() {
  const q = usePlans();
  const { license, settings, logout } = useSession();
  const shop = license?.shop || settings.shop_name || '';
  return (
    <AuthLayout wide>
      <div className="mb-6 text-center">
        <div className="mx-auto mb-3 grid size-16 place-items-center rounded-2xl bg-gradient-to-br from-marigold-400 to-saffron-500 text-[30px] shadow-lg shadow-saffron-500/30">👑</div>
        <h1 className="font-display text-[26px] font-extrabold text-brand-700">Pick your plan</h1>
        <p className="mt-1 text-[13.5px] text-ink-3"><b className="text-ink">{shop}</b> · your month starts on the day you pay</p>
      </div>
      {q.isPending ? <div className="flex justify-center py-10"><Spinner /></div>
        : q.isError ? <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
          : (
            <div className="grid gap-4 md:grid-cols-3">
              {q.data.plans.map(p => (
                <button key={p.id} onClick={() => openDialog(<PlanSheet plan={p} license={license || {}} first />)}
                  className={cn('relative flex flex-col rounded-2xl border-2 bg-surface p-5 text-left transition hover:-translate-y-0.5 hover:shadow-card',
                    p.popular ? 'border-saffron-400' : 'border-line hover:border-brand-200')}>
                  {p.popular && <span className="absolute -top-2.5 left-5 rounded-full bg-saffron-500 px-2.5 py-0.5 text-[11px] font-bold text-white">Most popular</span>}
                  <span className="text-[28px]">{PLAN_ICON[p.id] || '⭐'}</span>
                  <b className="mt-1 text-[17px]">{p.name}</b>
                  <div className="my-3"><strong className="text-[28px] font-extrabold">₹{p.price}</strong><span className="ml-1 text-[12px] text-ink-3">/ month + 18% GST</span></div>
                  <ul className="mb-5 flex-1 space-y-1.5 text-[13px]">{(PLAN_POINTS[p.id] || []).map(x => <li key={x} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-ok" />{x}</li>)}</ul>
                  <span className={cn('rounded-xl py-2.5 text-center text-[13.5px] font-bold', p.popular ? 'bg-brand-700 text-white' : 'bg-brand-50 text-brand-700')}>Choose {p.name}</span>
                </button>
              ))}
            </div>
          )}
      <p className="mt-5 text-center text-[12px] text-ink-3">Pay by UPI, card or net banking. Your receipt is a GST tax invoice.</p>
      <div className="mt-3 flex justify-center"><Button variant="ghost" onClick={() => logout()}>Log out</Button></div>
    </AuthLayout>
  );
}
