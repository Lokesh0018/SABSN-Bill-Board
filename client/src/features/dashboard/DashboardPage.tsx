import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useNavigate } from 'react-router';
import { ArrowDownRight, ArrowUpRight, Download, Plus, Receipt, RefreshCw } from 'lucide-react';
import { apiGet, download } from '@/api/client';
import { ErrorState } from '@/components/ui';
import { useIsOwner, useSession } from '@/stores/session';
import { billNo, payLabel } from '@/lib/bill';
import { cn } from '@/lib/cn';
import { MONTHS, WEEKDAYS, initials, plural, rs, today } from '@/lib/format';
import { toast } from '@/lib/notify';
import { PAY_COLORS, TrendChart, type Point } from '@/features/reports/charts';
import { openBill } from '@/features/bills/BillsPage';
import type { PayMode } from '@/types/api';

interface DayTotals { bills: number; total: number; pcs: number; cash: number; upi: number; later: number }
interface Dashboard {
  today: DayTotals; yesterday: DayTotals; month: DayTotals; last_month: DayTotals;
  trend: { k: string; t: number; n: number }[];
  recent: { id: number; bill_no: number; sl_no: string; date: string; time: string; customer: string; total: number; items: number; paid_by: PayMode; kind: 'normal' | 'custom'; status: 'ok' | 'cancelled' }[];
  dues: { total: number; customers: number; top: { id: number; name: string; phone: string; due: number }[] };
}

/** "/": the owner's dashboard; anyone else goes straight to New Bill. */
export function Home() {
  return useIsOwner() ? <DashboardPage /> : <Navigate to="/bill" replace />;
}

const change = (now: number, before: number) => (before ? Math.round(((now - before) / before) * 100) : null);
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
/** diagonal hatching used for "nothing yet" bars and the Pay later part of the gauge */
const HATCH = 'repeating-linear-gradient(135deg,#C9D3CC 0 2px,transparent 2px 7px)';

/* ---------------- building blocks (reference style: big rounded white cards) ---------------- */

function Panel({ title, action, className, children }: { title: string; action?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className={cn('flex min-w-0 flex-col rounded-[24px] bg-white p-5 shadow-[0_1px_2px_rgba(16,40,28,.04)] md:p-6', className)}>
      <header className="mb-4 flex items-center gap-3">
        <h2 className="flex-1 text-[17px] font-bold tracking-tight text-ink">{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

const PillLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link to={to} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-brand-700/60 px-3.5 text-[12.5px] font-semibold text-brand-800 transition-colors duration-150 hover:bg-brand-50">
    {children}
  </Link>
);

/** Change vs a named period, in the reference's small "▲ Increased from …" style */
function Trend({ now, before, period, onDark }: { now: number; before: number; period: string; onDark?: boolean }) {
  const p = change(now, before);
  const box = (up: boolean) => cn('grid size-5 place-items-center rounded-md border',
    onDark ? 'border-white/40 text-white' : up ? 'border-ok/50 text-ok' : 'border-danger/50 text-danger');
  if (p === null) return <span className={cn('text-[12px]', onDark ? 'text-white/70' : 'text-ink-3')}>{now ? `First sales vs ${period}` : `Nothing ${period} either`}</span>;
  const up = p >= 0;
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-[12px] font-medium', onDark ? 'text-leaf-200' : up ? 'text-ok' : 'text-danger')}>
      <span className={box(up)} aria-hidden>{up ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}</span>
      {up ? 'Up' : 'Down'} {Math.abs(p)}% from {period}
    </span>
  );
}

/** KPI card: title + round ↗ link, big number, trend. `hero` = the filled green one. */
function Kpi({ to, label, value, foot, hero }: { to: string; label: string; value: string; foot: ReactNode; hero?: boolean }) {
  return (
    <Link to={to} className={cn('group relative flex min-h-[150px] cursor-pointer flex-col overflow-hidden rounded-[24px] p-5 transition-shadow duration-200',
      hero ? 'bg-[radial-gradient(120%_120%_at_0%_100%,#2E8A5B_0%,#14603F_45%,#0B3F2B_100%)] text-white shadow-[0_14px_30px_rgba(11,63,43,.28)]'
        : 'bg-white text-ink shadow-[0_1px_2px_rgba(16,40,28,.04)] hover:shadow-[0_10px_26px_rgba(16,40,28,.08)]')}>
      <div className="flex items-start justify-between gap-3">
        <span className={cn('text-[15px] font-semibold', hero ? 'text-white' : 'text-ink')}>{label}</span>
        <span aria-hidden className={cn('grid size-9 shrink-0 place-items-center rounded-full border transition-colors duration-150',
          hero ? 'border-white bg-white text-brand-800' : 'border-ink/70 text-ink group-hover:bg-ink group-hover:text-white')}>
          <ArrowUpRight className="size-4" />
        </span>
      </div>
      <div className={cn('tnum mt-auto pt-4 text-[34px] font-bold leading-none tracking-tight md:text-[40px]', hero ? 'text-white' : 'text-ink')}>{value}</div>
      <div className="mt-3">{foot}</div>
    </Link>
  );
}

/** Sales of the last 7 days as pill bars: best day darkest with its amount, days without sales hatched. */
function WeekBars({ days }: { days: { k: string; t: number; n: number }[] }) {
  const max = Math.max(1, ...days.map(d => d.t));
  const best = days.reduce((b, d, i) => (d.t > days[b].t ? i : b), 0);
  const [hi, setHi] = useState<number | null>(null);
  return (
    <div className="flex h-[210px] items-end gap-2.5 sm:gap-4" role="group" onPointerLeave={() => setHi(null)}
      aria-label={'Sales this week: ' + days.map(d => `${WEEKDAYS[new Date(d.k + 'T00:00').getDay()]} ${rs(d.t)}`).join(', ')}>
      {days.map((d, i) => {
        const empty = d.t <= 0;
        const h = empty ? 62 : Math.max(26, Math.round((d.t / max) * 100));
        const isBest = !empty && i === best;
        const isToday = d.k === today();
        const on = hi === i;
        const dt = new Date(d.k + 'T00:00');
        return (
          <div key={d.k} tabIndex={0} aria-label={`${WEEKDAYS[dt.getDay()]} ${dt.getDate()} ${MONTHS[dt.getMonth()]}: ${rs(d.t)}, ${plural(d.n, 'bill')}`}
            onPointerEnter={() => setHi(i)} onFocus={() => setHi(i)} onBlur={() => setHi(null)}
            className="flex h-full min-w-0 flex-1 cursor-pointer flex-col items-center justify-end gap-2 rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50">
            {isBest && hi === null && <span className="tnum rounded-full border border-line bg-white px-2 py-0.5 text-[11px] font-semibold text-ink shadow-sm">{rs(d.t)}</span>}
            <div className="relative w-full max-w-[56px] rounded-full transition-[transform,opacity,filter] duration-200 ease-out"
              style={{
                height: `${empty ? h * 0.9 : h * 0.78}%`,
                background: empty ? HATCH : isBest ? '#0E4A33' : isToday ? '#2E8A5B' : '#5FB88A',
                outline: empty ? '1.5px solid #D5DED8' : undefined, outlineOffset: -1.5,
                opacity: hi !== null && !on ? 0.45 : 1,
                transform: on ? 'translateY(-6px)' : undefined,
                filter: on && !empty ? 'brightness(1.12) drop-shadow(0 8px 14px rgba(11,63,43,.28))' : undefined,
              }}>
              {on && (
                <div role="status" className={cn('chart-tip pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 -translate-x-1/2 whitespace-nowrap', 'rounded-xl border border-line bg-white px-3 py-1.5 text-left shadow-[0_10px_30px_rgba(18,38,29,.16)]')}>
                  <div className="tnum text-[14px] font-extrabold leading-tight text-ink">{rs(d.t)}</div>
                  <div className="text-[11.5px] text-ink-3">{WEEKDAYS[dt.getDay()]}, {dt.getDate()} {MONTHS[dt.getMonth()]} · {plural(d.n, 'bill')}</div>
                </div>
              )}
            </div>
            <span className={cn('text-[12.5px] font-medium transition-colors duration-150', isToday || on ? 'font-bold text-ink' : 'text-ink-3')}>{WEEKDAYS[dt.getDay()].charAt(0)}</span>
          </div>
        );
      })}
    </div>
  );
}

const dayLabel = (p: Point, full?: boolean) => {
  const dt = new Date(String(p.k) + 'T00:00');
  return full ? `${WEEKDAYS[dt.getDay()]}, ${dt.getDate()} ${MONTHS[dt.getMonth()]}` : `${dt.getDate()} ${MONTHS[dt.getMonth()]}`;
};

/**
 * This month so far vs the same days of last month, per payment method: this month is the solid bar in the method's
 * colour, last month a thin grey bar under it; name, amount and the change sit as text (never colour alone).
 */
function MonthCompare({ now, before }: { now: DayTotals; before: DayTotals }) {
  const rows: { name: keyof typeof PAY_COLORS; a: number; b: number }[] = [
    { name: 'Cash', a: now.cash, b: before.cash },
    { name: 'UPI', a: now.upi, b: before.upi },
    { name: 'Pay later', a: now.later, b: before.later },
  ];
  const max = Math.max(1, ...rows.flatMap(r => [r.a, r.b]));
  const pctW = (v: number) => (v > 0 ? Math.max(2, (v / max) * 100) : 0);
  const diff = change(now.total, before.total);
  return (
    <div className="flex flex-1 flex-col">
      <ul className="flex flex-col gap-4">
        {rows.map(r => {
          const c = change(r.a, r.b);
          return (
            <li key={r.name} tabIndex={0} aria-label={`${r.name}: ${rs(r.a)} this month, ${rs(r.b)} last month`}
              className="group/row relative -mx-2 cursor-pointer rounded-xl px-2 py-1 outline-none transition-colors duration-150 hover:bg-soft focus-visible:bg-soft">
              <div role="status" className="pointer-events-none absolute bottom-full right-2 z-10 mb-1 hidden whitespace-nowrap rounded-xl border border-line bg-white px-3 py-1.5 text-left shadow-[0_10px_30px_rgba(18,38,29,.16)] group-hover/row:block group-hover/row:[animation:tip-in_.16s_ease-out_both] group-focus-visible/row:block">
                <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-ink-2"><i aria-hidden className="size-2 rounded-full" style={{ background: PAY_COLORS[r.name] }} />{r.name}</div>
                <div className="tnum mt-0.5 flex gap-3 text-[12px]"><span className="text-ink-3">This month</span><b className="ml-auto text-ink">{rs(r.a)}</b></div>
                <div className="tnum flex gap-3 text-[12px]"><span className="text-ink-3">Last month</span><b className="ml-auto text-ink-2">{rs(r.b)}</b></div>
                {c !== null && <div className={cn('tnum text-[11.5px] font-semibold', c >= 0 ? 'text-ok' : 'text-danger')}>{c >= 0 ? '▲' : '▼'} {Math.abs(c)}% vs last month</div>}
              </div>
              <div className="mb-1.5 flex items-baseline gap-2">
                <span aria-hidden className="size-2.5 rounded-full" style={{ background: PAY_COLORS[r.name] }} />
                <span className="flex-1 text-[13px] font-semibold text-ink">{r.name}</span>
                <b className="tnum text-[13.5px] text-ink">{rs(r.a)}</b>
                {c !== null && <span className={cn('tnum w-11 text-right text-[11.5px] font-semibold', c >= 0 ? 'text-ok' : 'text-danger')}>{c >= 0 ? '+' : ''}{c}%</span>}
              </div>
              <div className="flex flex-col gap-1">
                <span className="h-2.5 origin-left overflow-hidden rounded-full bg-line-soft transition-transform duration-200 group-hover/row:scale-y-125">
                  <span className="block h-full rounded-full transition-[width,filter] duration-500 group-hover/row:brightness-110 motion-reduce:transition-none" style={{ width: `${pctW(r.a)}%`, background: PAY_COLORS[r.name] }} />
                </span>
                <span className="h-1 overflow-hidden rounded-full">
                  <span className="block h-full rounded-full bg-[#B9C7BE] transition-colors duration-200 group-hover/row:bg-[#8FA398]" style={{ width: `${pctW(r.b)}%` }} />
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="mt-auto flex items-center gap-4 border-t border-line-soft pt-3 text-[11.5px] text-ink-3 max-lg:mt-5">
        <span className="flex items-center gap-1.5"><span aria-hidden className="h-2 w-4 rounded-full bg-brand-700" />This month</span>
        <span className="flex items-center gap-1.5"><span aria-hidden className="h-1 w-4 rounded-full bg-[#B9C7BE]" />Last month</span>
        <span className="tnum ml-auto font-semibold text-ink-2">{rs(now.total)}{diff !== null && <span className={cn('ml-1.5', diff >= 0 ? 'text-ok' : 'text-danger')}>{diff >= 0 ? '▲' : '▼'} {Math.abs(diff)}%</span>}</span>
      </div>
    </div>
  );
}

/** Half-circle gauge: this month's money split into Cash, UPI (collected) and Pay later (hatched, still to come). */
function Gauge({ cash, upi, later }: { cash: number; upi: number; later: number }) {
  const all = cash + upi + later;
  const collected = all ? Math.round(((cash + upi) / all) * 100) : 0;
  const R = 90, C = Math.PI * R, W = 30;
  const parts = [
    { v: cash, color: PAY_COLORS.Cash, label: 'Cash' },
    { v: upi, color: PAY_COLORS.UPI, label: 'UPI' },
    { v: later, color: 'url(#later-hatch)', label: 'Pay later' },
  ];
  let acc = 0;
  const [hi, setHi] = useState<string | null>(null);
  const cur = parts.find(p => p.label === hi);
  const share = (v: number) => (all ? Math.round((v / all) * 100) : 0);
  return (
    <div className="flex flex-col items-center" onPointerLeave={() => setHi(null)}>
      <svg viewBox="0 0 220 126" className="w-full max-w-[300px] overflow-visible" role="group"
        aria-label={`This month: ${collected}% collected. Cash ${rs(cash)}, UPI ${rs(upi)}, Pay later ${rs(later)}.`}>
        <defs>
          <pattern id="later-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="7" height="7" fill="#F3EDE7" /><rect width="2.5" height="7" fill={PAY_COLORS['Pay later']} />
          </pattern>
        </defs>
        <path d={`M ${110 - R} 112 A ${R} ${R} 0 0 1 ${110 + R} 112`} fill="none" stroke="#EDF2EA" strokeWidth={W} strokeLinecap="round" />
        {all > 0 && parts.map(p => {
          if (p.v <= 0) return null;
          const len = (p.v / all) * C;
          const on = hi === p.label;
          const el = <path key={p.label} d={`M ${110 - R} 112 A ${R} ${R} 0 0 1 ${110 + R} 112`} fill="none" stroke={p.color} strokeWidth={on ? W + 8 : W}
            strokeDasharray={`${Math.max(0, len - 3)} ${C}`} strokeDashoffset={-acc} tabIndex={0} role="img" aria-label={`${p.label}: ${rs(p.v)}, ${share(p.v)}%`}
            className="cursor-pointer outline-none" onPointerEnter={() => setHi(p.label)} onFocus={() => setHi(p.label)} onBlur={() => setHi(null)}
            style={{ opacity: hi && !on ? 0.4 : 1, transition: 'stroke-width .2s cubic-bezier(.2,.8,.2,1), opacity .2s', filter: on ? 'drop-shadow(0 4px 8px rgba(11,63,43,.25))' : undefined }} />;
          acc += len;
          return el;
        })}
        {/* centre readout doubles as the tooltip: the hovered part's amount and share */}
        <g key={hi || 'all'} className="chart-tip">
          <text x="110" y={cur ? 90 : 98} textAnchor="middle" className="fill-ink text-[34px] font-bold tnum">{cur ? `${share(cur.v)}%` : `${collected}%`}</text>
          {cur && <text x="110" y="106" textAnchor="middle" className="fill-ink-2 text-[12px] font-semibold tnum">{rs(cur.v)}</text>}
          <text x="110" y="120" textAnchor="middle" className="fill-ink-3 text-[11px]">{cur ? `${cur.label} this month` : 'collected this month'}</text>
        </g>
      </svg>
      <div className="mt-3 flex flex-wrap justify-center gap-x-5 gap-y-1.5 text-[12.5px] text-ink-2">
        {parts.map(p => (
          <span key={p.label} onPointerEnter={() => setHi(p.label)}
            className={cn('flex cursor-default items-center gap-1.5 rounded-full px-1.5 transition-opacity duration-200', hi && hi !== p.label && 'opacity-45')}>
            <i className="size-3 rounded-full" style={{ background: p.label === 'Pay later' ? `repeating-linear-gradient(135deg,${PAY_COLORS['Pay later']} 0 2px,#F3EDE7 2px 5px)` : p.color }} />
            {p.label} <b className="tnum font-semibold">{rs(p.v)}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Live clock (seconds) for the dark "Shop" card */
function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  return now;
}

const Avatar = ({ name, tone = 0 }: { name: string; tone?: number }) => {
  const bg = ['#FDE7D3', '#DCF0E2', '#E4E3FB', '#FBE3E8', '#DDEBFA'][tone % 5];
  return <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full text-[13px] font-bold text-ink" style={{ background: bg }}>{initials(name) || '?'}</span>;
};

const PAY_TAG: Record<string, string> = {
  Cash: 'border-ok/40 bg-ok-soft text-ok', UPI: 'border-info/40 bg-info-soft text-info', Later: 'border-[#9A5B2E]/40 bg-[#F6EDE6] text-[#9A5B2E]',
};

/* ---------------- the page ---------------- */

export function DashboardPage() {
  const navigate = useNavigate();
  const user = useSession(s => s.user);
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => apiGet<Dashboard>('dashboard'), refetchOnWindowFocus: true, refetchInterval: 120_000 });
  const d = q.data;
  const now = useClock();
  const week = useMemo(() => (d ? d.trend.slice(-7) : []), [d]);
  const weekTotal = week.reduce((a, p) => a + p.t, 0);

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5 px-4 py-5 md:px-7 md:py-7">
      {/* header */}
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-ink md:text-[38px]">Dashboard</h1>
          <p className="mt-1 text-[14px] text-ink-3">{greeting()}{user?.name ? `, ${user.name}` : ''}. Today's sales, bills and pay later at a glance.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button type="button" onClick={() => q.refetch()} aria-label="Refresh" title="Refresh"
            className="grid size-12 cursor-pointer place-items-center rounded-full border border-line bg-white text-ink-2 transition-colors duration-150 hover:text-ink">
            <RefreshCw className={cn('size-[18px]', q.isFetching && 'animate-spin motion-reduce:animate-none')} aria-hidden />
          </button>
          <button type="button" onClick={() => navigate('/bill')}
            className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-full bg-[linear-gradient(135deg,#1F7A4D,#0B3F2B)] px-6 text-[14.5px] font-semibold text-white shadow-[0_8px_20px_rgba(11,63,43,.25)] transition-[filter] duration-150 hover:brightness-110">
            <Plus className="size-4" aria-hidden /> New Bill
          </button>
          <button type="button" onClick={() => { download('bills/export', { f: 'month' }); toast('Excel file downloading…'); }}
            className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-full border-2 border-brand-800 bg-white px-5 text-[14.5px] font-semibold text-brand-800 transition-colors duration-150 hover:bg-brand-50">
            <Download className="size-4" aria-hidden /> Download Excel
          </button>
        </div>
      </div>

      {q.isError ? <ErrorState message={q.error.message} onRetry={() => q.refetch()} /> : !d ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map(i => <div key={i} className="h-[150px] animate-pulse rounded-[24px] bg-white motion-reduce:animate-none" />)}</div>
      ) : (
        <>
          {/* KPIs */}
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi hero to="/bills" label="Today's sales" value={rs(d.today.total)} foot={<Trend onDark now={d.today.total} before={d.yesterday.total} period="yesterday" />} />
            <Kpi to="/reports" label="This month" value={rs(d.month.total)} foot={<Trend now={d.month.total} before={d.last_month.total} period="last month" />} />
            <Kpi to="/bills" label="Bills today" value={String(d.today.bills)} foot={<Trend now={d.today.bills} before={d.yesterday.bills} period="yesterday" />} />
            <Kpi to="/dues" label="Pay later" value={rs(d.dues.total)} foot={<span className="text-[12px] text-ink-3">{plural(d.dues.customers, 'customer')} to collect from</span>} />
          </div>

          {/* row 2: week · 14-day trend · month comparison */}
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <Panel title="Sales this week" action={<span className="tnum text-[13px] font-semibold text-ink-2">{rs(weekTotal)}</span>}>
              <WeekBars days={week} />
            </Panel>

            <Panel title="Sales · last 14 days" action={<PillLink to="/reports">Reports</PillLink>}>
              <div className="mt-auto"><TrendChart points={d.trend} label={dayLabel} height={210} mark="peak" /></div>
            </Panel>

            <Panel title="This month vs last month" className="lg:col-span-2 xl:col-span-1"
              action={<span className="text-[11.5px] font-medium text-ink-3">same days</span>}>
              <MonthCompare now={d.month} before={d.last_month} />
            </Panel>
          </div>

          {/* row 3: recent bills · money collected · shop clock */}
          <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,0.9fr)]">
            <Panel title="Recent bills" action={<PillLink to="/bill"><Plus className="size-3.5" aria-hidden />New bill</PillLink>}>
              {d.recent.length ? (
                <ul className="flex flex-col gap-1">
                  {d.recent.slice(0, 5).map((b, i) => {
                    const off = b.status === 'cancelled';
                    return (
                      <li key={b.id}>
                        <button type="button" onClick={() => openBill(b.id)}
                          className={cn('flex w-full cursor-pointer items-center gap-3 rounded-xl px-1 py-1.5 text-left transition-colors duration-150 hover:bg-soft', off && 'opacity-60')}>
                          <Avatar name={b.customer} tone={i + 2} />
                          <span className="min-w-0 flex-1">
                            <b className="block truncate text-[14px] font-semibold text-ink">{b.customer}</b>
                            <span className="block truncate text-[12px] text-ink-3">Bill <b className="font-semibold text-ink-2">{billNo(b)}</b> · {plural(b.items, 'pc')} · {b.time}</span>
                          </span>
                          <span className="flex shrink-0 flex-col items-end gap-1">
                            <b className={cn('tnum text-[14px]', off && 'line-through')}>{rs(b.total)}</b>
                            <span className={cn('rounded-md border px-1.5 py-px text-[10.5px] font-semibold', off ? 'border-danger/40 bg-danger-soft text-danger' : PAY_TAG[b.paid_by] || PAY_TAG.Cash)}>
                              {off ? 'Cancelled' : payLabel(b.paid_by)}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : <p className="text-[13.5px] text-ink-3">No bills yet. Tap "New bill" to make the first one.</p>}
            </Panel>

            <Panel title="Money collected">
              <Gauge cash={d.month.cash} upi={d.month.upi} later={d.month.later} />
            </Panel>

            <section aria-label="Shop" className="relative flex min-h-[260px] flex-col overflow-hidden rounded-[24px] bg-[radial-gradient(120%_90%_at_100%_100%,#2E8A5B_0%,#0F4A32_45%,#06281B_100%)] p-6 text-white lg:col-span-2 xl:col-span-1">
              <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full opacity-25" viewBox="0 0 300 260" preserveAspectRatio="none" fill="none" stroke="#8FD3A8" strokeWidth=".8">
                {Array.from({ length: 9 }, (_, i) => <path key={i} d={`M -20 ${170 + i * 12} C 80 ${110 + i * 14}, 170 ${250 - i * 6}, 320 ${120 + i * 15}`} />)}
              </svg>
              <div className="relative flex flex-1 flex-col">
                <h2 className="text-[17px] font-semibold">Shop today</h2>
                <p className="text-[12.5px] text-white/65">{WEEKDAYS[now.getDay()]}, {now.getDate()} {MONTHS[now.getMonth()]}</p>
                <div className="tnum mt-auto text-center text-[40px] font-bold tracking-tight md:text-[44px]" aria-live="off">
                  {now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}
                </div>
                <p className="tnum text-center text-[13px] text-white/75">{plural(d.today.bills, 'bill')} · {rs(d.today.total)}</p>
                <div className="mt-auto flex justify-center gap-3 pt-5">
                  <button type="button" onClick={() => navigate('/bill')} aria-label="New bill" title="New bill"
                    className="grid size-12 cursor-pointer place-items-center rounded-full bg-white text-brand-800 transition-transform duration-150 hover:scale-105 motion-reduce:hover:scale-100">
                    <Plus className="size-5" />
                  </button>
                  <button type="button" onClick={() => navigate('/bills')} aria-label="Today's bills" title="Today's bills"
                    className="grid size-12 cursor-pointer place-items-center rounded-full bg-[#E5484D] text-white transition-transform duration-150 hover:scale-105 motion-reduce:hover:scale-100">
                    <Receipt className="size-5" />
                  </button>
                </div>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
