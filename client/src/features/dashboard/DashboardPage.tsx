import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useNavigate } from 'react-router';
import {
  ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, CalendarRange, Clock4, Phone, Receipt, RefreshCw, SquarePlus, TrendingUp, Wallet,
} from 'lucide-react';
import { apiGet } from '@/api/client';
import { Page } from '@/app/layout/AppLayout';
import { ErrorState } from '@/components/ui';
import { useIsOwner } from '@/stores/session';
import { billNo } from '@/lib/bill';
import { cn } from '@/lib/cn';
import { MONTHS, WEEKDAYS, niceDate, plural, prettyPhone, rs, today } from '@/lib/format';
import { ColumnChart, PAY_COLORS, SegmentedBar, SeriesTable, ViewToggle } from '@/features/reports/charts';
import { BillPill, openBill } from '@/features/bills/BillsPage';
import { PrintBillButton } from '@/features/print/PrintBillButton';
import type { PayMode } from '@/types/api';

interface DayTotals { bills: number; total: number; pcs: number; cash: number; upi: number; later: number }
interface Dashboard {
  today: DayTotals; yesterday: DayTotals; month: DayTotals; last_month: DayTotals;
  trend: { k: string; t: number; n: number }[];
  recent: { id: number; bill_no: number; sl_no: string; date: string; time: string; customer: string; total: number; items: number; paid_by: PayMode; kind: 'normal' | 'custom'; status: 'ok' | 'cancelled' }[];
  dues: { total: number; customers: number; top: { id: number; name: string; phone: string; due: number }[] };
}

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const dateOf = (ymd: string) => new Date(ymd + 'T00:00');
const dayLong = (ymd: string) => { const d = dateOf(ymd); return `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`; };
const change = (now: number, before: number) => (before ? Math.round(((now - before) / before) * 100) : null);

/** "/": the owner's dashboard; anyone else goes straight to New Bill. */
export function Home() {
  return useIsOwner() ? <DashboardPage /> : <Navigate to="/bill" replace />;
}

/* ---------------- building blocks ---------------- */

/** Signed change vs a named period. Colour = direction; the arrow + words carry it too. */
function Delta({ now, before, period, onDark }: { now: number; before: number; period: string; onDark?: boolean }) {
  const p = change(now, before);
  if (p === null) return <span className={onDark ? 'text-white/60' : 'text-ink-3'}>{now ? `No sales ${period} to compare` : `No sales ${period} either`}</span>;
  const up = p >= 0;
  return (
    <span className={cn('inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[12px] font-bold',
      onDark ? (up ? 'bg-leaf-400/20 text-leaf-200' : 'bg-white/10 text-white/80') : (up ? 'bg-ok-soft text-ok' : 'bg-danger-soft text-danger'))}>
      {up ? <ArrowUpRight className="size-3.5" aria-hidden /> : <ArrowDownRight className="size-3.5" aria-hidden />}
      {up ? '+' : '−'}{Math.abs(p)}% <span className="font-medium opacity-80">vs {period}</span>
    </span>
  );
}

const AllLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link to={to} className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-[12.5px] font-semibold text-brand-600 transition-colors duration-200 hover:bg-brand-50 hover:text-brand-800">
    {children} <ArrowRight className="size-3.5" aria-hidden />
  </Link>
);

/** Every card on the page has the same frame: icon, title, one-line summary, optional action. */
function Card({ title, sub, icon, action, flush, className, children }: {
  title: string; sub?: ReactNode; icon: ReactNode; action?: ReactNode; flush?: boolean; className?: string; children: ReactNode;
}) {
  return (
    <section aria-label={title} className={cn('flex flex-col overflow-hidden rounded-[22px] border border-line bg-surface shadow-card', className)}>
      <header className="flex items-center gap-3 px-5 pt-5 pb-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700" aria-hidden>{icon}</span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-bold leading-tight text-ink">{title}</h2>
          {sub && <p className="mt-0.5 truncate text-[12.5px] text-ink-3">{sub}</p>}
        </div>
        {action}
      </header>
      <div className={cn('flex-1', !flush && 'px-5 pb-5')}>{children}</div>
    </section>
  );
}

/** Stat tile: label · value (proportional figures) · delta vs a named period. */
function Tile({ to, icon, tone, label, value, foot }: { to: string; icon: ReactNode; tone: string; label: string; value: string; foot: ReactNode }) {
  return (
    <Link to={to} className="group flex cursor-pointer flex-col rounded-[22px] border border-line bg-surface p-5 shadow-card transition-[border-color,box-shadow] duration-200 hover:border-brand-200 hover:shadow-[0_12px_30px_rgba(4,70,52,.10)]">
      <div className="flex items-center gap-2.5">
        <span className={cn('grid size-9 shrink-0 place-items-center rounded-xl', tone)} aria-hidden>{icon}</span>
        <span className="text-[13px] font-semibold text-ink-2">{label}</span>
        <ArrowUpRight className="ml-auto size-4 text-ink-3 opacity-0 transition-opacity duration-200 group-hover:opacity-100" aria-hidden />
      </div>
      <div className="mt-3 text-[28px] font-extrabold leading-none tracking-tight text-ink">{value}</div>
      <div className="mt-2.5 text-[12.5px]">{foot}</div>
    </Link>
  );
}

const Skel = ({ className }: { className: string }) => <div className={cn('animate-pulse rounded-[22px] bg-line-soft motion-reduce:animate-none', className)} />;

/* ---------------- the page ---------------- */

/**
 * Home after login. Reading order: today (the one big number + New Bill) → three period tiles →
 * daily sales + how money came in → latest bills + who still has to pay.
 */
export function DashboardPage() {
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => apiGet<Dashboard>('dashboard'), refetchOnWindowFocus: true, refetchInterval: 120_000 });
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const d = q.data;
  const t = d?.today;

  const week = useMemo(() => {
    if (!d) return null;
    const last7 = d.trend.slice(-7), before7 = d.trend.slice(0, 7);
    const sold = d.trend.filter(p => p.t > 0);
    return {
      total: last7.reduce((a, p) => a + p.t, 0), bills: last7.reduce((a, p) => a + p.n, 0),
      before: before7.reduce((a, p) => a + p.t, 0),
      sum14: d.trend.reduce((a, p) => a + p.t, 0), bills14: d.trend.reduce((a, p) => a + p.n, 0),
      avg: sold.length ? Math.round(sold.reduce((a, p) => a + p.t, 0) / sold.length) : 0,
    };
  }, [d]);

  return (
    <Page wide>
      {/* 1 · today */}
      <section className="relative isolate overflow-hidden rounded-[28px] bg-[radial-gradient(640px_300px_at_100%_0%,rgba(136,187,85,.25),transparent_60%),linear-gradient(135deg,#055A3E_0%,#044634_60%,#022E21_100%)] p-6 text-white shadow-[0_18px_44px_rgba(2,46,33,.2)] md:p-8">
        <svg aria-hidden viewBox="0 0 100 160" className="pointer-events-none absolute -right-6 -bottom-16 -z-10 h-[230px] rotate-[-24deg] text-leaf-500/20">
          <path d="M50 158C49 128 18 112 12 78 6 42 30 14 50 2c20 12 44 40 38 76-6 34-37 50-38 80Z" fill="currentColor" />
        </svg>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[12.5px] font-bold uppercase tracking-[.12em] text-leaf-300">{dayLong(today())}</p>
            <h1 className="mt-1 font-display text-[24px] font-extrabold leading-tight md:text-[28px]">{greeting()}!</h1>
          </div>
          <button type="button" onClick={() => q.refetch()} aria-label="Refresh" title="Refresh"
            className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl border border-white/20 bg-white/10 transition-colors duration-200 hover:bg-white/20">
            <RefreshCw className={cn('size-[18px]', q.isFetching && 'animate-spin motion-reduce:animate-none')} aria-hidden />
          </button>
        </div>
        <div className="mt-6 flex flex-wrap items-end justify-between gap-6">
          <div aria-live="polite">
            <div className="text-[12px] font-bold uppercase tracking-[.1em] text-white/60">Today's sales</div>
            <div className="mt-1.5 text-[48px] font-extrabold leading-none tracking-tight md:text-[56px]">{t ? rs(t.total) : '—'}</div>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-white/75">
              {t && d && <><span>{plural(t.bills, 'bill')} · {t.pcs} pcs</span><Delta now={t.total} before={d.yesterday.total} period="yesterday" onDark /></>}
            </div>
          </div>
          <button type="button" onClick={() => navigate('/bill')}
            className="inline-flex h-14 cursor-pointer items-center gap-2.5 rounded-2xl bg-leaf-500 px-7 text-[17px] font-extrabold text-brand-900 shadow-lg shadow-black/25 transition-colors duration-200 hover:bg-leaf-400 max-sm:w-full max-sm:justify-center">
            <SquarePlus className="size-6" aria-hidden /> New Bill
          </button>
        </div>
      </section>

      {q.isError && <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />}

      {!d || !week ? (
        <>
          <div className="grid gap-4 sm:grid-cols-3">{[0, 1, 2].map(i => <Skel key={i} className="h-[132px]" />)}</div>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"><Skel className="h-[360px]" /><Skel className="h-[360px]" /></div>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]"><Skel className="h-[420px]" /><Skel className="h-[420px]" /></div>
        </>
      ) : (
        <div className={cn('flex flex-col gap-4 transition-opacity duration-200', q.isFetching && 'opacity-80')}>
          {/* 2 · period tiles */}
          <div className="grid gap-4 sm:grid-cols-3">
            <Tile to="/reports" icon={<CalendarRange className="size-[18px]" />} tone="bg-brand-50 text-brand-700" label="Last 7 days" value={rs(week.total)}
              foot={<Delta now={week.total} before={week.before} period="week before" />} />
            <Tile to="/reports" icon={<TrendingUp className="size-[18px]" />} tone="bg-leaf-100 text-leaf-700" label={`${MONTHS[new Date().getMonth()]} so far`} value={rs(d.month.total)}
              foot={<Delta now={d.month.total} before={d.last_month.total} period="last month" />} />
            <Tile to="/dues" icon={<Clock4 className="size-[18px]" />} tone="bg-soil-100 text-soil-600" label="To collect" value={rs(d.dues.total)}
              foot={<span className="text-ink-3">{d.dues.customers ? `${plural(d.dues.customers, 'customer')} on pay later` : 'Nobody owes money'}</span>} />
          </div>

          {/* 3 · charts */}
          <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Card title="Daily sales" icon={<BarChart3 className="size-[18px]" />}
              sub={`Last 14 days · ${rs(week.sum14)} from ${plural(week.bills14, 'bill')} · average day ${week.avg ? rs(week.avg) : '—'}`}
              action={<ViewToggle value={view} onChange={setView} />}>
              {view === 'chart'
                ? <ColumnChart points={d.trend} highlight={today()} label={p => dayLong(String(p.k))}
                    tick={(p, i) => (p.k === today() ? 'Today' : i % 2 === (d.trend.length - 1) % 2 ? String(dateOf(String(p.k)).getDate()) : '')} />
                : <SeriesTable points={d.trend} label={p => dayLong(String(p.k))} />}
            </Card>

            <Card title="How money came in" icon={<Wallet className="size-[18px]" />} sub="Cash, UPI and pay later">
              <div className="space-y-6">
                {([['Today', d.today], [`${MONTHS[new Date().getMonth()]} so far`, d.month]] as const).map(([name, x]) => (
                  <div key={name}>
                    <div className="mb-2 flex items-baseline justify-between gap-2">
                      <span className="text-[13px] font-semibold text-ink-2">{name}</span>
                      <b className="text-[18px] font-extrabold text-ink">{rs(x.cash + x.upi + x.later)}</b>
                    </div>
                    <SegmentedBar legend={false} parts={[
                      { name: 'Cash', value: x.cash, color: PAY_COLORS.Cash },
                      { name: 'UPI', value: x.upi, color: PAY_COLORS.UPI },
                      { name: 'Pay later', value: x.later, color: PAY_COLORS['Pay later'] },
                    ]} />
                  </div>
                ))}
                <table className="w-full text-[13px]">
                  <caption className="sr-only">Money by payment type, today and this month</caption>
                  <thead><tr className="text-[11.5px] uppercase tracking-wide text-ink-3"><th className="pb-1.5 text-left font-semibold">Paid by</th><th className="pb-1.5 text-right font-semibold">Today</th><th className="pb-1.5 text-right font-semibold">Month</th></tr></thead>
                  <tbody className="divide-y divide-line-soft">
                    {([['Cash', 'cash'], ['UPI', 'upi'], ['Pay later', 'later']] as const).map(([n, k]) => (
                      <tr key={n}>
                        <td className="py-1.5"><span className="inline-flex items-center gap-2"><i aria-hidden className="size-3 rounded-[3px]" style={{ background: PAY_COLORS[n] }} />{n}</span></td>
                        <td className="py-1.5 text-right font-semibold tnum">{rs(d.today[k])}</td>
                        <td className="py-1.5 text-right tnum text-ink-2">{rs(d.month[k])}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>

          {/* 4 · lists */}
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <Card title="Latest bills" icon={<Receipt className="size-[18px]" />} action={<AllLink to="/bills">All bills</AllLink>} flush>
              {d.recent.length ? (
                <ul className="divide-y divide-line-soft border-t border-line-soft">
                  {d.recent.map(b => (
                    <li key={b.id} className="flex items-center gap-1 pr-4 transition-colors duration-150 hover:bg-soft">
                      <button type="button" onClick={() => openBill(b.id)} aria-label={`Open bill ${billNo(b)}, ${b.customer || 'walk-in'}, ${rs(b.total)}`}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-3 pl-5 pr-2 text-left">
                        <span title={`Sl. No. ${billNo(b)}`} className="block h-10 min-w-10 max-w-[96px] shrink-0 truncate rounded-xl bg-brand-50 px-2 text-center text-[12px] leading-10 font-extrabold text-brand-700 tnum">#{billNo(b)}</span>
                        <span className="min-w-0 flex-1">
                          <b className={cn('block truncate text-[14px]', b.status === 'cancelled' && 'text-ink-3 line-through')}>{b.customer || 'Walk-in customer'}</b>
                          <small className="text-[12px] text-ink-3">{b.date === today() ? 'Today' : niceDate(b.date, false)} · {b.time} · {plural(b.items, 'pc')}</small>
                        </span>
                        <span className="flex flex-col items-end gap-1">
                          <b className="text-[14.5px] tnum">{rs(b.total)}</b>
                          <BillPill b={b} />
                        </span>
                      </button>
                      <PrintBillButton id={b.id} label={billNo(b)} />
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="px-5 pb-8 pt-2 text-center">
                  <p className="text-[13.5px] text-ink-3">No bills yet.</p>
                  <button type="button" onClick={() => navigate('/bill')} className="mt-3 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-brand-700 px-4 text-[14px] font-bold text-white transition-colors duration-200 hover:bg-brand-800">
                    <SquarePlus className="size-4" aria-hidden /> Make the first bill
                  </button>
                </div>
              )}
            </Card>

            <Card title="Pay later" icon={<Clock4 className="size-[18px]" />}
              sub={d.dues.customers ? `${rs(d.dues.total)} to collect from ${plural(d.dues.customers, 'customer')}` : 'Nobody owes money'}
              action={d.dues.customers ? <AllLink to="/dues">All</AllLink> : undefined}>
              {d.dues.top.length ? (
                <ul className="space-y-2">
                  {d.dues.top.map(c => (
                    <li key={c.id} className="flex items-center gap-3 rounded-2xl bg-soft px-3 py-2.5">
                      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-soil-100 text-[13px] font-bold text-soil-600" aria-hidden>{c.name.charAt(0).toUpperCase()}</span>
                      <span className="min-w-0 flex-1">
                        <b className="block truncate text-[13.5px]">{c.name}</b>
                        <small className="text-[12px] text-ink-3 tnum">{c.phone ? prettyPhone(c.phone) : 'No phone'}</small>
                      </span>
                      <b className="text-[14px] text-soil-600 tnum">{rs(c.due)}</b>
                      {c.phone && (
                        <a href={`tel:+91${c.phone}`} aria-label={`Call ${c.name}`} title={`Call ${c.name}`}
                          className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl border border-line bg-surface text-brand-700 transition-colors duration-200 hover:border-brand-300 hover:bg-brand-50">
                          <Phone className="size-4" aria-hidden />
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              ) : <p className="pb-3 pt-2 text-center text-[13.5px] text-ink-3">All bills are paid.</p>}
            </Card>
          </div>
        </div>
      )}
    </Page>
  );
}
