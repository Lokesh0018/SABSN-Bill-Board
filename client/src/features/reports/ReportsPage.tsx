import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Star } from 'lucide-react';
import { apiGet, download } from '@/api/client';
import { Page } from '@/app/layout/AppLayout';
import { Button, Card, CardHeader, Chips, Empty, ErrorState, PageHeader, PageLoader } from '@/components/ui';
import { useLicense } from '@/stores/session';
import { openDialog } from '@/stores/dialogs';
import { WEEKDAYS, daysAgo, dmy, hourName, plural, rs, rsK, today } from '@/lib/format';
import { toast } from '@/lib/notify';
import { cn } from '@/lib/cn';
import { UpsellDialog } from '@/features/plan/components/UpsellDialog';
import { Bar, Donut, TrendChart, type Point } from './charts';

interface Summary { total: number; bills: number; pcs: number; customers: number; cash: number; upi: number; later?: number; cash_bills: number; upi_bills: number; later_bills?: number }
interface Report {
  from: string; to: string; locked?: boolean; by_month?: boolean;
  summary: Summary; prev?: Summary | null;
  customers: { unique: number; new: number; returning: number; walkin: number };
  hours: { h: number; n: number; t: number }[]; week: { w: number; n: number; t: number }[];
  cats: { name: string; amount: number }[]; top: { name: string; amount: number; qty: number }[];
  trend: Point[]; best_day?: { d: string; t: number }; biggest?: { t: number; no: string; name: string };
  top_customers: { name: string; phone: string; bills: number; amount: number }[]; cancelled: { n: number; t: number };
}

const FILTERS = [{ value: 'today', label: 'Today' }, { value: 'month', label: 'This month' }, { value: 'last', label: 'Last month' }, { value: 'all', label: 'All' }, { value: 'range', label: 'Pick dates' }];
const CAT_COLORS = ['#7A1F2B', '#E8801E', '#F2B01E', '#0F766E', '#2563B8', '#7C3AED', '#9CA3AF'];

function Delta({ now, before, prev }: { now: number; before?: number; prev?: Summary | null }) {
  if (!prev) return null;
  if (!before) return now ? <><em className="font-bold not-italic text-ok">New</em> vs previous period</> : <>No sales in previous period</>;
  const p = Math.round(((now - before) * 100) / before);
  return <><em className={cn('font-bold not-italic', p >= 0 ? 'text-ok' : 'text-danger')}>{p >= 0 ? '▲' : '▼'} {Math.abs(p)}%</em> vs previous period</>;
}

function Kpi({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <Card className="p-4">
      <div className="text-[11.5px] font-semibold uppercase tracking-wide text-ink-3">{label}</div>
      <div className="tnum mt-1 text-[24px] font-extrabold leading-tight">{value}</div>
      <div className="mt-1 min-h-[18px] text-[12px] text-ink-3">{sub}</div>
    </Card>
  );
}

export function ReportsPage() {
  const lic = useLicense();
  const [f, setF] = useState('month');
  const [from, setFrom] = useState(daysAgo(30));
  const [to, setTo] = useState(today());
  const params = { f, ...(f === 'range' ? { from, to } : {}) };
  const q = useQuery({ queryKey: ['reports', params], queryFn: () => apiGet<Report>('reports', params), placeholderData: p => p });
  const d = q.data;

  return (
    <Page wide>
      <PageHeader title="Reports"
        subtitle={d ? (d.from === d.to ? dmy(d.from) : f === 'all' ? `All time · since ${dmy(d.from)}` : `${dmy(d.from)} to ${dmy(d.to)}`) : ' '}
        actions={<Button icon={<Download className="size-4" />} onClick={() => { download('bills/export', params); toast('Excel file downloading…'); }}>Download Excel</Button>} />
      <div className="flex flex-wrap items-center gap-3">
        <Chips options={FILTERS} value={f} onChange={setF} />
        {f === 'range' && (
          <div className="flex items-center gap-2 text-[13px] text-ink-2">
            From <input type="date" className="input h-9 w-auto" value={from} max={to} onChange={e => setFrom(e.target.value)} />
            To <input type="date" className="input h-9 w-auto" value={to} min={from} max={today()} onChange={e => setTo(e.target.value)} />
          </div>
        )}
      </div>
      {q.isPending ? <PageLoader /> : q.isError ? <ErrorState message={q.error.message} onRetry={() => q.refetch()} /> : d && <ReportBody d={d} planName={lic?.plan_name || ''} />}
    </Page>
  );
}

function ReportBody({ d, planName }: { d: Report; planName: string }) {
  const s = d.summary, p = d.prev;
  const avg = s.bills ? Math.round(s.total / s.bills) : 0;
  const pavg = p && p.bills ? Math.round(p.total / p.bills) : 0;
  const locked = !!d.locked;
  const busy = [...d.hours].sort((a, b) => b.n - a.n || b.t - a.t)[0];
  const topCat = d.cats[0];
  const upiPc = s.total ? Math.round((s.upi * 100) / s.total) : 0;

  // one day → sales by hour (9 AM – 9 PM + any other hour with bills)
  const hourly: Point[] = [];
  for (let h = 9; h <= 21; h++) { const r = d.hours.find(x => x.h === h); hourly.push({ k: h, t: r?.t || 0, n: r?.n || 0 }); }
  d.hours.filter(x => x.h < 9 || x.h > 21).forEach(x => hourly.push({ k: x.h, t: x.t, n: x.n }));
  hourly.sort((a, b) => Number(a.k) - Number(b.k));
  const byDay = d.trend.length > 1;
  const trendLabel = (pt: Point, full?: boolean) => {
    const k = String(pt.k);
    return d.by_month ? new Date(k + '-01T00:00').toLocaleDateString('en-IN', { month: 'short', year: full ? 'numeric' : '2-digit' }) : full ? dmy(k) : k.slice(8) + '/' + k.slice(5, 7);
  };

  const cats = d.cats.length > 7 ? [...d.cats.slice(0, 6), { name: `Other categories (${d.cats.length - 6})`, amount: d.cats.slice(6).reduce((a, c) => a + c.amount, 0) }] : d.cats;
  const hrs = Array.from(new Set([...Array.from({ length: 13 }, (_, i) => i + 9), ...d.hours.map(h => h.h)])).sort((a, b) => a - b);
  const hmax = Math.max(1, ...d.hours.map(h => h.n)), wmax = Math.max(1, ...d.week.map(w => w.n));

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Total sales" value={rs(s.total)} sub={<Delta now={s.total} before={p?.total} prev={p} />} />
        <Kpi label="Bills" value={s.bills} sub={p ? <Delta now={s.bills} before={p.bills} prev={p} /> : s.pcs ? `${s.pcs} pieces sold` : null} />
        <Kpi label="Average bill" value={rs(avg)} sub={<Delta now={avg} before={pavg} prev={p} />} />
        <Kpi label="Customers" value={locked ? s.customers : d.customers.unique}
          sub={locked ? null : `${d.customers.new} new · ${d.customers.returning} returning${d.customers.walkin ? ` · ${d.customers.walkin} walk-in` : ''}`} />
      </div>

      {locked ? (
        <Card className="flex flex-wrap items-center gap-4 border-saffron-200 bg-saffron-50 p-4">
          <div className="grid size-11 place-items-center rounded-xl bg-white text-saffron-600"><Star className="size-5" /></div>
          <div className="min-w-[220px] flex-1"><b className="block">See more in Pro: best day, busiest hours, top products, categories, top customers</b><span className="text-[13px] text-ink-2">You are on {planName}. Upgrade to understand your shop better.</span></div>
          <Button variant="primary" onClick={() => openDialog(<UpsellDialog feature="reports_full" label="Full reports" />)}>See Pro</Button>
        </Card>
      ) : (
        <Card className="grid grid-cols-2 gap-px overflow-hidden bg-line p-0 sm:grid-cols-3 lg:grid-cols-5">
          {[
            ['Best day', d.best_day ? `${WEEKDAYS[new Date(d.best_day.d + 'T00:00').getDay()]} ${dmy(d.best_day.d)}` : '—', d.best_day ? rs(d.best_day.t) : 'No sales yet'],
            ['Busiest time', busy ? `${hourName(busy.h)} – ${hourName((busy.h + 1) % 24)}` : '—', busy ? plural(busy.n, 'bill') : ''],
            ['Top category', topCat ? topCat.name : '—', topCat && s.total ? `${Math.round((topCat.amount * 100) / s.total)}% of sales` : ''],
            ['Biggest bill', d.biggest ? rs(d.biggest.t) : '—', d.biggest ? `Sl. No. ${d.biggest.no} · ${d.biggest.name}` : ''],
            ['Paid by UPI', s.total ? upiPc + '%' : '—', s.total ? `Cash ${100 - upiPc}%` : ''],
          ].map(([k, v, sub]) => (
            <div key={k} className="bg-surface p-4">
              <small className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">{k}</small>
              <b className="block truncate text-[15px]">{v}</b>
              <span className="block truncate text-[12px] text-ink-3">{sub}</span>
            </div>
          ))}
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Card className="p-5">
          <CardHeader title={byDay ? 'Sales trend' : 'Sales by hour'} subtitle={byDay ? `${d.by_month ? 'Monthly' : 'Daily'} sales · hover a point to see the amount` : 'Hour by hour'} className="mb-3" />
          {s.bills ? <TrendChart points={byDay ? d.trend : hourly} label={byDay ? trendLabel : pt => hourName(Number(pt.k))} />
            : <Empty title="No sales in this period">Bills you make will show here.</Empty>}
        </Card>
        <Card className="p-5">
          <CardHeader title="Payments" subtitle="Cash vs UPI" className="mb-3" />
          <div className="flex flex-wrap items-center gap-5">
            <Donut parts={[{ v: s.cash, c: '#1F8A55' }, { v: s.upi, c: '#2563B8' }, { v: s.later || 0, c: '#E8801E' }]} center={rsK(s.total)} sub={plural(s.bills, 'bill')} />
            <div className="min-w-[160px] flex-1 space-y-2.5 text-[13px]">
              {[['Cash', '#1F8A55', s.cash_bills, s.cash], ['UPI', '#2563B8', s.upi_bills, s.upi], ...(s.later_bills ? [['Pay later', '#E8801E', s.later_bills, s.later || 0]] : [])].map(([n, c, b, v]) => (
                <div key={n as string} className="flex items-center gap-2">
                  <i className="size-2.5 rounded-full" style={{ background: c as string }} /><b>{n}</b><span className="text-ink-3">{plural(b as number, 'bill')}</span>
                  <em className="tnum ml-auto font-bold not-italic">{rs(v as number)}</em>
                </div>
              ))}
            </div>
          </div>
        </Card>
      </div>

      {!locked && (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="p-5">
              <CardHeader title="By category" subtitle="Share of sales" className="mb-3" />
              <div className="space-y-3">
                {cats.length ? cats.map((c, i) => (
                  <div key={c.name}>
                    <div className="mb-1 flex justify-between gap-2 text-[13px]"><b className="flex items-center gap-2 truncate"><i className="size-2.5 shrink-0 rounded-full" style={{ background: CAT_COLORS[i % 7] }} />{c.name}</b>
                      <span className="tnum shrink-0 text-ink-2">{rs(c.amount)} · {s.total ? Math.round((c.amount * 100) / s.total) : 0}%</span></div>
                    <Bar value={c.amount} max={Math.max(...cats.map(x => x.amount))} color={CAT_COLORS[i % 7]} />
                  </div>
                )) : <Empty title="No sales yet" />}
              </div>
            </Card>
            <Card className="p-5">
              <CardHeader title="Top products" subtitle="By sales value" className="mb-3" />
              <div className="space-y-3">
                {d.top.length ? d.top.map((t, i) => (
                  <div key={t.name} className="flex gap-3">
                    <em className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-50 text-[11.5px] font-bold not-italic text-brand-700">{i + 1}</em>
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex justify-between gap-2 text-[13px]"><b className="truncate">{t.name}</b><span className="tnum shrink-0">{rs(t.amount)}</span></div>
                      <Bar value={t.amount} max={Math.max(...d.top.map(x => x.amount))} />
                      <small className="text-ink-3">{t.qty} sold</small>
                    </div>
                  </div>
                )) : <Empty title="No sales yet" />}
              </div>
            </Card>
            <Card className="p-5">
              <CardHeader title="Busiest times" subtitle="Bills by hour and day" className="mb-3" />
              {s.bills ? (
                <>
                  <div className="flex h-24 items-end gap-1">
                    {hrs.map(h => {
                      const r = d.hours.find(x => x.h === h), v = r ? r.n / hmax : 0;
                      return (
                        <div key={h} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${hourName(h)}: ${r?.n || 0} bills`}>
                          <i className="block w-full rounded-t bg-saffron-500" style={{ height: `${Math.max(4, v * 100)}%`, opacity: r ? 0.35 + v * 0.65 : 0.2 }} />
                          <span className="h-3 text-[9px] text-ink-3">{h % 3 === 0 ? `${h % 12 || 12}${h < 12 ? 'a' : 'p'}` : ''}</span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="mt-4 space-y-1.5">
                    {[2, 3, 4, 5, 6, 7, 1].map(w => {
                      const r = d.week.find(x => x.w === w);
                      return (
                        <div key={w} className="flex items-center gap-2 text-[12px]" title={`${WEEKDAYS[w - 1]}: ${r?.n || 0} bills, ${rs(r?.t || 0)}`}>
                          <span className="w-8 text-ink-3">{WEEKDAYS[w - 1]}</span><div className="flex-1"><Bar value={r?.n || 0} max={wmax} color="#7A1F2B" /></div><em className="tnum w-6 text-right not-italic">{r?.n || 0}</em>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : <Empty title="No sales yet" />}
            </Card>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-5">
              <CardHeader title="Top customers" subtitle="Who bought the most" className="mb-3" />
              <div className="divide-y divide-line-soft">
                {d.top_customers.length ? d.top_customers.map(c => (
                  <div key={c.phone + c.name} className="flex items-center gap-3 py-2.5">
                    <span className="grid size-9 place-items-center rounded-full bg-brand-50 text-[13px] font-bold text-brand-700">{(c.name || '?').trim().charAt(0).toUpperCase()}</span>
                    <div className="min-w-0 flex-1"><b className="block truncate text-[13.5px]">{c.name}</b><small className="text-ink-3">{c.phone} · {plural(c.bills, 'bill')}</small></div>
                    <em className="tnum font-bold not-italic">{rs(c.amount)}</em>
                  </div>
                )) : <Empty title="No customers with phone numbers yet" />}
              </div>
            </Card>
            <Card className="p-5">
              <CardHeader title="Cancelled bills" subtitle="Not counted in sales" className="mb-3" />
              <div className={cn('rounded-xl p-4', d.cancelled.n ? 'bg-danger-soft' : 'bg-soft')}>
                <b className={cn('block text-[15px]', d.cancelled.n && 'text-danger')}>{plural(d.cancelled.n, 'cancelled bill')}</b>
                <span className="text-[13px] text-ink-2">{d.cancelled.n ? `${rs(d.cancelled.t)} not counted in sales` : 'Nothing cancelled in this period'}</span>
              </div>
            </Card>
          </div>
        </>
      )}
    </>
  );
}
