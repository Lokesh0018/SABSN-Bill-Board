import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3, CalendarCheck, CalendarRange, Clock4, Download, IndianRupee, LayoutGrid, Package, Receipt, ReceiptText,
  RefreshCw, Sprout, Tags, Trophy, UsersRound, Wallet, XCircle,
} from 'lucide-react';
import { apiGet, download } from '@/api/client';
import { Avatar, Card, DateRange, Empty, ErrorState, IconBadge, type KpiTone } from '@/components/ui';
import { WEEKDAYS, daysAgo, dmy, hourName, plural, prettyPhone, rs, today } from '@/lib/format';
import { toast } from '@/lib/notify';
import { cn } from '@/lib/cn';
import { Bar, ColumnChart, PAY_COLORS, SegmentedBar, SeriesTable, TrendChart, ViewToggle, type Point } from './charts';

interface Summary { total: number; bills: number; pcs: number; customers: number; cash: number; upi: number; later?: number; cash_bills: number; upi_bills: number; later_bills?: number }
interface Report {
  from: string; to: string; by_month?: boolean;
  summary: Summary; prev?: Summary | null;
  customers: { unique: number; new: number; returning: number; walkin: number };
  hours: { h: number; n: number; t: number }[]; week: { w: number; n: number; t: number }[];
  cats: { name: string; amount: number }[]; top: { name: string; amount: number; qty: number }[];
  trend: Point[]; best_day?: { d: string; t: number }; biggest?: { t: number; no: string; name: string };
  top_customers: { name: string; phone: string; bills: number; amount: number }[]; cancelled: { n: number; t: number };
}

/** Fill any list the server left out so the page never reads a missing list. */
const withDefaults = (r: Report): Report => ({
  ...r,
  hours: r.hours ?? [], week: r.week ?? [], cats: r.cats ?? [], top: r.top ?? [], top_customers: r.top_customers ?? [],
  cancelled: r.cancelled ?? { n: 0, t: 0 },
  customers: r.customers ?? { unique: r.summary.customers, new: 0, returning: 0, walkin: 0 },
});

const FILTERS = [{ value: 'today', label: 'Today' }, { value: 'month', label: 'This month' }, { value: 'last', label: 'Last month' }, { value: 'all', label: 'All' }, { value: 'range', label: 'Pick dates' }];
/** Monday first, Sunday last (server sends 1 = Sunday … 7 = Saturday) */
const WEEK_ORDER = [2, 3, 4, 5, 6, 7, 1];
const pctOf = (v: number, all: number) => (all ? Math.round((v * 100) / all) : 0);

function Delta({ now, before, prev, onDark }: { now: number; before?: number; prev?: Summary | null; onDark?: boolean }) {
  if (!prev) return null;
  const up = onDark ? 'text-[#9BE3B5]' : 'text-ok', down = onDark ? 'text-[#FFB4A8]' : 'text-danger';
  if (!before) return now ? <><em className={cn('font-bold not-italic', up)}>New</em> vs previous period</> : <>No sales in previous period</>;
  const p = Math.round(((now - before) * 100) / before);
  return <><em className={cn('font-bold not-italic', p >= 0 ? up : down)}>{p >= 0 ? '▲' : '▼'} {Math.abs(p)}%</em> vs previous period</>;
}

export function ReportsPage() {
  const [f, setF] = useState('month');
  const [from, setFrom] = useState(daysAgo(30));
  const [to, setTo] = useState(today());
  const params = { f, ...(f === 'range' ? { from, to } : {}) };
  const q = useQuery({ queryKey: ['reports', params], queryFn: () => apiGet<Report>('reports', params).then(withDefaults), placeholderData: p => p });
  const d = q.data;

  const sub = d ? (d.from === d.to ? dmy(d.from) : f === 'all' ? `All time · since ${dmy(d.from)}` : `${dmy(d.from)} to ${dmy(d.to)}`) : 'How the nursery is selling';
  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5 px-4 py-5 md:px-7 md:py-7">
      {/* header (dashboard style) */}
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-ink md:text-[38px]">Reports</h1>
          <p className="mt-1 text-[14px] text-ink-3">{sub}</p>
        </div>
        <div className="flex items-center gap-2.5">
          <button type="button" onClick={() => q.refetch()} aria-label="Refresh" title="Refresh"
            className="grid size-12 cursor-pointer place-items-center rounded-full border border-line bg-white text-ink-2 transition-colors duration-150 hover:text-ink">
            <RefreshCw className={cn('size-[18px]', q.isFetching && 'animate-spin motion-reduce:animate-none')} aria-hidden />
          </button>
          <button type="button" onClick={() => { download('bills/export', params); toast('Excel file downloading…'); }}
            className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-full bg-[linear-gradient(135deg,#1F7A4D,#0B3F2B)] px-6 text-[14.5px] font-semibold text-white shadow-[0_8px_20px_rgba(11,63,43,.25)] transition-[filter] duration-150 hover:brightness-110">
            <Download className="size-4" aria-hidden /> Download Excel
          </button>
        </div>
      </div>

      {/* period: pill switch in one fixed-height row, so "Pick dates" never resizes it */}
      <div className="flex flex-col gap-3 rounded-[24px] bg-white p-2 shadow-[0_1px_2px_rgba(16,40,28,.04)] md:h-16 md:flex-row md:items-center md:rounded-full md:pr-3">
        <div role="radiogroup" aria-label="Period" className="no-scrollbar flex min-w-0 gap-1 overflow-x-auto md:flex-1">
          {FILTERS.map(o => {
            const on = f === o.value;
            return (
              <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => setF(o.value)}
                className={cn('inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-4 text-[13.5px] font-semibold transition-colors duration-150 md:h-12 md:px-5',
                  on ? 'bg-brand-800 text-white shadow-[0_6px_14px_rgba(11,63,43,.22)]' : 'text-ink-3 hover:bg-soft hover:text-ink')}>
                {o.value === 'range' && <CalendarRange className="size-4" aria-hidden />}{o.label}
              </button>
            );
          })}
        </div>
        {f === 'range' && <DateRange from={from} to={to} max={today()} onFrom={setFrom} onTo={setTo} className="animate-[fade_.15s_ease-out] max-md:px-1 max-md:pb-1" />}
      </div>

      {q.isPending ? <ReportSkeleton /> : q.isError ? <ErrorState message={q.error.message} onRetry={() => q.refetch()} /> : d && (
        <div aria-busy={q.isPlaceholderData} className={cn('flex flex-col gap-5 transition-opacity duration-200', q.isPlaceholderData && 'opacity-60')}>
          <ReportBody d={d} />
        </div>
      )}
    </div>
  );
}

function ReportSkeleton() {
  const blk = 'animate-pulse rounded-[24px] bg-white motion-reduce:animate-none';
  return (
    <>
      <div className="grid grid-cols-2 gap-5 lg:grid-cols-4">{[0, 1, 2, 3].map(i => <div key={i} className={cn(blk, 'h-[150px]')} />)}</div>
      <div className={cn(blk, 'h-[88px]')} />
      <div className={cn(blk, 'h-[320px]')} />
      <div className="grid gap-5 lg:grid-cols-2"><div className={cn(blk, 'h-[260px]')} /><div className={cn(blk, 'h-[260px]')} /></div>
    </>
  );
}

function ReportBody({ d }: { d: Report }) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const s = d.summary, p = d.prev;
  const avg = s.bills ? Math.round(s.total / s.bills) : 0;
  const pavg = p && p.bills ? Math.round(p.total / p.bills) : 0;
  const busy = [...d.hours].sort((a, b) => b.n - a.n || b.t - a.t)[0];   // busiest hour, also drawn in the accent
  const topCat = d.cats[0];

  // one day → sales by hour (9 AM – 9 PM + any other hour with bills)
  const hrs = Array.from(new Set([...Array.from({ length: 13 }, (_, i) => i + 9), ...d.hours.map(h => h.h)])).sort((a, b) => a - b);
  const hourly: Point[] = hrs.map(h => { const r = d.hours.find(x => x.h === h); return { k: h, t: r?.t || 0, n: r?.n || 0 }; });
  const byDay = d.trend.length > 1;
  // daily totals are separate amounts, so columns (one per day); a line only for long runs where the shape matters
  // every period is drawn as a line: by hour (one day), by day, or by month — the best point is marked
  const trendLabel = (pt: Point, full?: boolean) => {
    const k = String(pt.k);
    return d.by_month ? new Date(k + '-01T00:00').toLocaleDateString('en-IN', { month: 'short', year: full ? 'numeric' : '2-digit' }) : full ? dmy(k) : k.slice(8) + '/' + k.slice(5, 7);
  };

  const cats = d.cats.length > 7 ? [...d.cats.slice(0, 6), { name: `Other categories (${d.cats.length - 6})`, amount: d.cats.slice(6).reduce((a, c) => a + c.amount, 0) }] : d.cats;
  const catMax = Math.max(1, ...cats.map(c => c.amount));
  const topMax = Math.max(1, ...d.top.map(t => t.amount));
  const custMax = Math.max(1, ...d.top_customers.map(c => c.amount));
  const wmax = Math.max(1, ...d.week.map(w => w.n));

  return (
    <>
      {/* headline numbers */}
      <div className="grid grid-cols-2 gap-3 md:gap-5 lg:grid-cols-4">
        <Tile hero icon={<IndianRupee />} label="Total sales" value={rs(s.total)} sub={<Delta onDark now={s.total} before={p?.total} prev={p} />} />
        <Tile icon={<Receipt />} label="Bills" value={String(s.bills)}
          sub={p ? <Delta now={s.bills} before={p.bills} prev={p} /> : s.pcs ? `${s.pcs} pieces sold` : undefined} />
        <Tile icon={<ReceiptText />} label="Average bill" value={rs(avg)} sub={<Delta now={avg} before={pavg} prev={p} />} />
        <Tile icon={<UsersRound />} label="Customers" value={String(d.customers.unique)}
          sub={`${d.customers.new} new · ${d.customers.returning} returning${d.customers.walkin ? ` · ${d.customers.walkin} walk-in` : ''}`} />
      </div>

      {!s.bills ? (
        <Card className="rounded-[24px] border-0 shadow-[0_1px_2px_rgba(16,40,28,.04)]">
          <Empty icon={<BarChart3 className="size-6" />} title="No sales in this period">
            {d.cancelled.n ? `${plural(d.cancelled.n, 'bill')} cancelled (${rs(d.cancelled.t)}), nothing else. ` : ''}
            Pick a longer period such as "This month" or "All" to see charts and top sellers.
          </Empty>
        </Card>
      ) : (
        <>
          {/* quick facts */}
          <section aria-label="Quick facts" className="grid grid-cols-2 gap-px overflow-hidden rounded-[24px] bg-line-soft shadow-[0_1px_2px_rgba(16,40,28,.04)] sm:grid-cols-3 lg:grid-cols-5">
            <Fact icon={<CalendarCheck />} tone="brand" label="Best day"
              value={d.best_day ? `${WEEKDAYS[new Date(d.best_day.d + 'T00:00').getDay()]} ${dmy(d.best_day.d)}` : '—'} sub={d.best_day ? rs(d.best_day.t) : 'No sales yet'} />
            <Fact icon={<Clock4 />} tone="info" label="Busiest time"
              value={busy ? `${hourName(busy.h)} – ${hourName((busy.h + 1) % 24)}` : '—'} sub={busy ? plural(busy.n, 'bill') : ''} />
            <Fact icon={<Tags />} tone="ok" label="Top category" value={topCat ? topCat.name : '—'} sub={topCat ? `${pctOf(topCat.amount, s.total)}% of sales` : ''} />
            <Fact icon={<Trophy />} tone="warn" label="Biggest bill" value={d.biggest ? rs(d.biggest.t) : '—'} sub={d.biggest ? `Sl. No. ${d.biggest.no} · ${d.biggest.name}` : ''} />
            <Fact icon={<Package />} tone="soil" label="Pieces sold" value={String(s.pcs)} sub={s.bills ? `${(s.pcs / s.bills).toFixed(1)} per bill` : ''}
              className="col-span-2 sm:col-span-1" />
          </section>

          <div className="grid gap-5 lg:grid-cols-2">
            {/* trend */}
            <Panel className="lg:col-span-2" icon={<BarChart3 />} title={byDay ? 'Sales trend' : 'Sales by hour'}
              subtitle={byDay ? `${d.by_month ? 'Monthly' : 'Daily'} sales in ₹ · best ${d.by_month ? 'month' : 'day'} marked · point at the line for the amount` : 'Sales in ₹ through the day, hour by hour · busiest hour marked · point at the line for the amount'}
              actions={<ViewToggle value={view} onChange={setView} />}>
              {view === 'chart'
                ? <TrendChart points={byDay ? d.trend : hourly} label={byDay ? trendLabel : pt => hourName(Number(pt.k))} mark="peak" />
                : <SeriesTable points={byDay ? d.trend : hourly} label={byDay ? pt => trendLabel(pt, true) : pt => hourName(Number(pt.k))} />}
            </Panel>

            {/* payments */}
            <Panel icon={<Wallet />} tone="ok" title="How it was paid" subtitle={`Cash, UPI and pay later share of ${rs(s.total)} · ${plural(s.bills, 'bill')}`}>
              <SegmentedBar parts={[
                { name: 'Cash', value: s.cash, color: PAY_COLORS.Cash, note: plural(s.cash_bills, 'bill') },
                { name: 'UPI', value: s.upi, color: PAY_COLORS.UPI, note: plural(s.upi_bills, 'bill') },
                ...(s.later_bills ? [{ name: 'Pay later', value: s.later || 0, color: PAY_COLORS['Pay later'], note: plural(s.later_bills, 'bill') }] : []),
              ]} />
              <div className={cn('mt-5 flex items-center gap-3 rounded-2xl px-4 py-3 text-[13px]', d.cancelled.n ? 'bg-danger-soft' : 'bg-soft')}>
                <XCircle className={cn('size-4 shrink-0', d.cancelled.n ? 'text-danger' : 'text-ink-3')} aria-hidden />
                {d.cancelled.n
                  ? <span className="min-w-0"><b className="text-danger">{plural(d.cancelled.n, 'cancelled bill')}</b> <span className="text-ink-2">· {rs(d.cancelled.t)} not counted in sales</span></span>
                  : <span className="text-ink-2">No cancelled bills in this period</span>}
              </div>
            </Panel>

            {/* categories */}
            <Panel icon={<LayoutGrid />} tone="soil" title="By category" subtitle="Share of sales for each category">
              {cats.length ? (
                <ul className="space-y-3.5">
                  {cats.map(c => (
                    <li key={c.name}>
                      <div className="mb-1.5 flex items-baseline justify-between gap-2 text-[13px]">
                        <b className="min-w-0 truncate">{c.name}</b>
                        <span className="tnum shrink-0 text-ink-2">{rs(c.amount)} <span className="inline-block w-9 text-right text-[12px] font-semibold text-ink-3">{pctOf(c.amount, s.total)}%</span></span>
                      </div>
                      <Bar value={c.amount} max={catMax} tip={{ value: rs(c.amount), label: `${c.name} · ${pctOf(c.amount, s.total)}% of sales` }} />
                    </li>
                  ))}
                </ul>
              ) : <Empty icon={<Tags className="size-6" />} title="No categories yet" className="py-6">Give products a category to see this split.</Empty>}
            </Panel>

            {/* top products */}
            <Panel flush icon={<Sprout />} title="Top products" subtitle="Best sellers by sales value">
              {d.top.length ? (
                <DataTable cols={['#', 'Product', 'Qty', 'Share', 'Sales']}>
                  {d.top.map((t, i) => (
                    <tr key={t.name} className="transition-colors duration-150 hover:bg-soft">
                      <td className="py-3 pl-5 pr-2 md:pl-6"><Rank n={i + 1} /></td>
                      <td className="max-w-0 px-2 py-2.5"><b className="block truncate text-[13px]" title={t.name}>{t.name}</b></td>
                      <td className="tnum px-2 py-2.5 text-right text-ink-2">{t.qty}</td>
                      <td className="px-2 py-2.5"><Share value={t.amount} max={topMax} total={s.total} /></td>
                      <td className="tnum py-3 pl-2 pr-5 text-right font-bold md:pr-6">{rs(t.amount)}</td>
                    </tr>
                  ))}
                </DataTable>
              ) : <Empty icon={<Sprout className="size-6" />} title="No products sold yet" className="py-8" />}
            </Panel>

            {/* top customers */}
            <Panel flush icon={<UsersRound />} tone="info" title="Top customers" subtitle="Who bought the most (bills with a phone number)">
              {d.top_customers.length ? (
                <DataTable cols={['#', 'Customer', 'Bills', 'Share', 'Bought']}>
                  {d.top_customers.map((c, i) => (
                    <tr key={c.phone + c.name} className="transition-colors duration-150 hover:bg-soft">
                      <td className="py-3 pl-5 pr-2 md:pl-6"><Rank n={i + 1} /></td>
                      <td className="max-w-0 px-2 py-2.5">
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Avatar name={c.name} className="size-8 text-[11px] max-sm:hidden" />
                          <span className="min-w-0">
                            <b className="block truncate text-[13px]" title={c.name}>{c.name}</b>
                            <span className="tnum block truncate text-[11.5px] text-ink-3">{c.phone ? prettyPhone(c.phone) : '—'}</span>
                          </span>
                        </span>
                      </td>
                      <td className="tnum px-2 py-2.5 text-right text-ink-2">{c.bills}</td>
                      <td className="px-2 py-2.5"><Share value={c.amount} max={custMax} total={s.total} /></td>
                      <td className="tnum py-3 pl-2 pr-5 text-right font-bold md:pr-6">{rs(c.amount)}</td>
                    </tr>
                  ))}
                </DataTable>
              ) : (
                <Empty icon={<UsersRound className="size-6" />} title="No customers with phone numbers yet" className="py-8">
                  Add the customer's phone number on a bill to see your regular buyers here.
                </Empty>
              )}
            </Panel>

            {/* busiest times */}
            <Panel className="lg:col-span-2" icon={<Clock4 />} tone="warn" title="Busiest times" subtitle="Number of bills by hour of the day and by day of the week">
              <div className="grid gap-6 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <div className="min-w-0">
                  <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-3">By hour</h4>
                  <ColumnChart measure="count" height={190} highlight={busy?.h} points={hourly}
                    label={pt => hourName(Number(pt.k))} tick={pt => (Number(pt.k) % 3 === 0 ? `${Number(pt.k) % 12 || 12}${Number(pt.k) < 12 ? 'a' : 'p'}` : '')} />
                </div>
                <div className="min-w-0">
                  <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-3">By day of week</h4>
                  <ul className="space-y-2">
                    {WEEK_ORDER.map(w => {
                      const r = d.week.find(x => x.w === w);
                      const top = !!r?.n && r.n === wmax;
                      return (
                        <li key={w} className="flex items-center gap-2.5 text-[12.5px]">
                          <span className={cn('w-9 shrink-0', top ? 'font-bold text-ink' : 'text-ink-3')}>{WEEKDAYS[w - 1]}</span>
                          <div className="flex-1"><Bar value={r?.n || 0} max={wmax} tip={{ value: plural(r?.n || 0, 'bill'), label: `${WEEKDAYS[w - 1]} · ${rs(r?.t || 0)}` }} /></div>
                          <span className="tnum w-8 shrink-0 text-right font-semibold">{r?.n || 0}</span>
                          <span className="tnum hidden w-20 shrink-0 text-right text-ink-3 sm:inline">{rs(r?.t || 0)}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>
            </Panel>
          </div>
        </>
      )}
    </>
  );
}

/* ---------------- pieces ---------------- */

/** A report card (dashboard style): round tinted icon + title + one-line "what this shows". `flush` lets a list run edge to edge. */
function Panel({ icon, tone = 'brand', title, subtitle, actions, flush, className, children }: {
  icon: ReactNode; tone?: KpiTone; title: ReactNode; subtitle: ReactNode; actions?: ReactNode; flush?: boolean; className?: string; children: ReactNode;
}) {
  return (
    <section className={cn('flex min-w-0 flex-col overflow-hidden rounded-[24px] bg-white shadow-[0_1px_2px_rgba(16,40,28,.04)]', className)}>
      <header className="flex items-start gap-3.5 px-5 pb-4 pt-5 md:px-6 md:pt-6">
        <IconBadge icon={icon} tone={tone} className="size-11 rounded-full [&>svg]:size-5" />
        <div className="min-w-0 flex-1">
          <h2 className="text-[17px] font-bold leading-tight tracking-tight text-ink">{title}</h2>
          <p className="mt-1 text-[12.5px] text-ink-3">{subtitle}</p>
        </div>
        {actions}
      </header>
      <div className={cn('min-w-0 flex-1', !flush && 'px-5 pb-6 md:px-6')}>{children}</div>
    </section>
  );
}

/** Headline number tile (dashboard KPI look); `hero` = dark green */
function Tile({ icon, label, value, sub, hero }: { icon: ReactNode; label: string; value: string; sub?: ReactNode; hero?: boolean }) {
  return (
    <div className={cn('flex min-w-0 flex-col rounded-[24px] p-4 md:p-6',
      hero ? 'bg-[radial-gradient(120%_90%_at_100%_0%,#1F7A4D_0%,#0B3F2B_60%,#06281B_100%)] text-white shadow-[0_14px_30px_rgba(11,63,43,.25)]' : 'bg-white shadow-[0_1px_2px_rgba(16,40,28,.04)]')}>
      <div className="flex items-center gap-2">
        <span className={cn('flex-1 text-[13px] font-semibold md:text-[14px]', hero ? 'text-white/85' : 'text-ink')}>{label}</span>
        <span aria-hidden className={cn('grid size-9 place-items-center rounded-full [&>svg]:size-4', hero ? 'bg-white/15 text-white' : 'border border-line text-ink-2')}>{icon}</span>
      </div>
      <b className={cn('tnum mt-3 truncate text-[24px] font-bold leading-tight tracking-tight md:text-[32px]', hero ? 'text-white' : 'text-ink')}>{value}</b>
      {sub && <span className={cn('mt-1.5 text-[11.5px] md:text-[12px]', hero ? 'text-white/75' : 'text-ink-3')}>{sub}</span>}
    </div>
  );
}

/** One quick fact in the facts strip */
function Fact({ icon, tone, label, value, sub, className }: { icon: ReactNode; tone: KpiTone; label: string; value: string; sub: string; className?: string }) {
  return (
    <div className={cn('flex min-w-0 items-center gap-3 bg-white p-4 transition-colors duration-150 hover:bg-[#FAFCF9] md:p-5', className)}>
      <IconBadge icon={icon} tone={tone} className="size-10 rounded-full [&>svg]:size-[18px]" />
      <div className="min-w-0">
        <div className="text-[11px] font-semibold uppercase tracking-[.1em] text-ink-3">{label}</div>
        <b className="block truncate text-[15px] text-ink" title={value}>{value}</b>
        <span className="tnum block truncate text-[12px] text-ink-3" title={sub}>{sub}</span>
      </div>
    </div>
  );
}

/** Compact ranked table (soft uppercase header like the Bills table): rank · name · count · share bar · amount */
function DataTable({ cols, children }: { cols: [string, string, string, string, string]; children: ReactNode }) {
  return (
    <div className="border-t border-line-soft">
      <table className="w-full table-fixed text-[13px]">
        <colgroup><col className="w-14 sm:w-16" /><col /><col className="w-14" /><col className="w-28 sm:w-36" /><col className="w-24 sm:w-28" /></colgroup>
        <thead className="bg-[#F5F7F3] text-[11px] font-semibold uppercase tracking-[.1em] text-ink-3">
          <tr>
            <th className="py-2.5 pl-5 pr-2 text-left md:pl-6"><span className="sr-only">Rank</span>{cols[0]}</th>
            <th className="px-2 py-2 text-left">{cols[1]}</th>
            <th className="px-2 py-2 text-right">{cols[2]}</th>
            <th className="px-2 py-2 text-left">{cols[3]}</th>
            <th className="py-2.5 pl-2 pr-5 text-right md:pr-6">{cols[4]}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line-soft">{children}</tbody>
      </table>
    </div>
  );
}

/** Small bar (relative to the top row) + the % of all sales */
function Share({ value, max, total }: { value: number; max: number; total: number }) {
  return (
    <span className="flex items-center gap-2" title={`${pctOf(value, total)}% of all sales`}>
      <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-line-soft" aria-hidden>
        <span className="block h-full rounded-full bg-[linear-gradient(90deg,#2E8A5B,#0E4A33)]" style={{ width: `${Math.max(3, (value / max) * 100)}%` }} />
      </span>
      <span className="tnum w-9 shrink-0 text-right text-[12px] font-semibold text-ink-2">{value > 0 && pctOf(value, total) === 0 ? '<1' : pctOf(value, total)}%</span>
    </span>
  );
}

function Rank({ n }: { n: number }) {
  return (
    <span
      className={cn('grid size-7 shrink-0 place-items-center rounded-full text-[11.5px] font-bold', n === 1 ? 'bg-[linear-gradient(135deg,#1F7A4D,#0B3F2B)] text-white shadow-[0_4px_10px_rgba(11,63,43,.3)]' : n <= 3 ? 'bg-brand-700 text-white' : 'bg-soft text-ink-2')}>
      {n}
    </span>
  );
}
