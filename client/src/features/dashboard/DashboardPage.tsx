import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useNavigate } from 'react-router';
import { ArrowDownRight, ArrowRight, ArrowUpRight, Banknote, Clock4, Package, PenLine, Receipt, Smartphone, SquarePlus, Sprout, Wallet } from 'lucide-react';
import { apiGet } from '@/api/client';
import { Page } from '@/app/layout/AppLayout';
import { Button, Card, CardHeader, Empty, ErrorState, PageLoader } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { useIsOwner, useSession } from '@/stores/session';
import { billNo } from '@/lib/bill';
import { cn } from '@/lib/cn';
import { MONTHS, WEEKDAYS, niceDate, plural, rs, today } from '@/lib/format';
import { TrendChart, Bar } from '@/features/reports/charts';
import { BillPill, openBill } from '@/features/bills/BillsPage';
import { CustomBillDialog } from '@/features/billing/components/CustomBillDialog';
import type { PayMode } from '@/types/api';

interface DayTotals { bills: number; total: number; pcs: number; cash: number; upi: number; later: number }
interface Dashboard {
  today: DayTotals; yesterday: DayTotals; month: DayTotals;
  trend: { k: string; t: number; n: number }[];
  recent: { id: number; bill_no: number; sl_no: string; date: string; time: string; customer: string; total: number; items: number; paid_by: PayMode; kind: 'normal' | 'custom'; status: 'ok' | 'cancelled' }[];
  top: { name: string; qty: number; amount: number }[];
  dues: { total: number; customers: number };
  products: number;
}

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const dayLabel = (ymd: string, full?: boolean) => {
  const d = new Date(ymd + 'T00:00');
  return full ? `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}` : `${d.getDate()} ${MONTHS[d.getMonth()]}`;
};

/** Change against yesterday: ▲ 12% / ▼ 8% / "first sale today" */
function Change({ now, before }: { now: number; before: number }) {
  if (!before) return now ? <span className="text-ok">First sales since yesterday</span> : <span>No sales yesterday</span>;
  const p = Math.round(((now - before) / before) * 100);
  const up = p >= 0;
  return (
    <span className={cn('inline-flex items-center gap-0.5 font-semibold', up ? 'text-ok' : 'text-danger')}>
      {up ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}{Math.abs(p)}% vs yesterday
    </span>
  );
}

function Stat({ icon, label, value, sub, to, tone = 'brand' }: { icon: ReactNode; label: string; value: ReactNode; sub?: ReactNode; to?: string; tone?: 'brand' | 'leaf' | 'soil' | 'info' }) {
  const ring = { brand: 'bg-brand-50 text-brand-700', leaf: 'bg-leaf-100 text-leaf-700', soil: 'bg-soil-100 text-soil-600', info: 'bg-info-soft text-info' }[tone];
  const body = (
    <>
      <div className="flex items-center gap-2.5">
        <span className={cn('grid size-9 shrink-0 place-items-center rounded-xl', ring)}>{icon}</span>
        <span className="text-[12px] font-semibold uppercase tracking-wide text-ink-3">{label}</span>
      </div>
      <div className="tnum mt-3 text-[24px] font-extrabold leading-tight text-ink">{value}</div>
      {sub && <div className="mt-1 text-[12.5px] text-ink-3">{sub}</div>}
    </>
  );
  return to
    ? <Link to={to} className="card block cursor-pointer p-4 transition-[border-color,box-shadow] duration-200 hover:border-brand-200 hover:shadow-[0_10px_30px_rgba(4,70,52,.10)]">{body}</Link>
    : <div className="card p-4">{body}</div>;
}

/** "/": the owner's dashboard; anyone else goes straight to New Bill. */
export function Home() {
  return useIsOwner() ? <DashboardPage /> : <Navigate to="/bill" replace />;
}

/** Home screen after login: today's sales, quick actions, the last two weeks, latest bills and best-selling plants. */
export function DashboardPage() {
  const navigate = useNavigate();
  const settings = useSession(s => s.settings);
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => apiGet<Dashboard>('dashboard'), refetchOnWindowFocus: true });

  const hero = (
    <section className="relative overflow-hidden rounded-[24px] bg-[linear-gradient(135deg,#055A3E_0%,#044634_60%,#022E21_100%)] p-5 text-white shadow-card md:p-7">
      <svg aria-hidden viewBox="0 0 100 160" className="pointer-events-none absolute -right-6 -bottom-16 h-[230px] rotate-[-24deg] text-leaf-500/25">
        <path d="M50 158C49 128 18 112 12 78 6 42 30 14 50 2c20 12 44 40 38 76-6 34-37 50-38 80Z" fill="currentColor" />
      </svg>
      <svg aria-hidden viewBox="0 0 100 160" className="pointer-events-none absolute right-24 -bottom-20 h-[170px] rotate-[18deg] text-brand-400/30">
        <path d="M50 158C49 128 18 112 12 78 6 42 30 14 50 2c20 12 44 40 38 76-6 34-37 50-38 80Z" fill="currentColor" />
      </svg>
      <div className="relative flex flex-wrap items-end gap-5">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[12.5px] font-semibold uppercase tracking-[.1em] text-leaf-300"><Sprout className="size-4" />{dayLabel(today(), true)}</p>
          <h1 className="mt-1.5 font-display text-[26px] font-extrabold leading-tight md:text-[30px]">{greeting()}!</h1>
          <p className="mt-1 max-w-[520px] text-[14px] text-white/70">
            {q.data ? (q.data.today.bills ? <>{plural(q.data.today.bills, 'bill')} today, <b className="text-white">{rs(q.data.today.total)}</b> in sales.</> : <>No bills yet today. Start with a new bill.</>)
              : <>Here is how {settings.shop_name || 'the nursery'} is doing today.</>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="accent" size="lg" icon={<SquarePlus className="size-5" />} onClick={() => navigate('/bill')}>New Bill</Button>
          <Button size="lg" icon={<PenLine className="size-4" />} className="border-white/25 bg-white/10 text-white hover:bg-white/20" onClick={() => openDialog(<CustomBillDialog />)}>Custom Bill</Button>
        </div>
      </div>
    </section>
  );

  if (q.isPending) return <Page>{hero}<PageLoader /></Page>;
  if (q.isError) return <Page>{hero}<ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} /></Page>;
  const d = q.data;
  const t = d.today;
  const topMax = Math.max(1, ...d.top.map(x => x.amount));
  const pay: [ReactNode, string, number, string][] = [
    [<Banknote key="c" className="size-4" />, 'Cash', t.cash, '#0B6646'],
    [<Smartphone key="u" className="size-4" />, 'UPI', t.upi, '#2563B8'],
    [<Clock4 key="l" className="size-4" />, 'Pay later', t.later, '#8C6248'],
  ];

  return (
    <Page>
      {hero}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Stat icon={<Wallet className="size-[18px]" />} label="Today's sales" value={rs(t.total)} sub={<Change now={t.total} before={d.yesterday.total} />} to="/bills" />
        <Stat icon={<Receipt className="size-[18px]" />} tone="leaf" label="This month" value={rs(d.month.total)} sub={`${plural(d.month.bills, 'bill')} · ${d.month.pcs} pcs`} to="/reports" />
        <Stat icon={<Clock4 className="size-[18px]" />} tone="soil" label="To collect" value={rs(d.dues.total)} sub={d.dues.customers ? `${plural(d.dues.customers, 'customer')} on pay later` : 'Nobody owes money'} to="/dues" />
        <Stat icon={<Package className="size-[18px]" />} tone="info" label="Products" value={d.products} sub="plants, pots & supplies" to="/products" />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card className="p-5">
          <CardHeader title="Sales · last 14 days" subtitle={`${rs(d.trend.reduce((a, p) => a + p.t, 0))} from ${plural(d.trend.reduce((a, p) => a + p.n, 0), 'bill')}`}
            actions={<Link to="/reports" className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12.5px] font-semibold text-brand-600 transition-colors hover:bg-brand-50">Reports <ArrowRight className="size-3.5" /></Link>} />
          <div className="mt-3"><TrendChart points={d.trend} label={(p, full) => dayLabel(String(p.k), full)} /></div>
        </Card>
        <Card className="p-5">
          <CardHeader title="Today's money" subtitle={t.bills ? `${plural(t.bills, 'bill')} · ${t.pcs} pcs` : 'No bills yet today'} />
          <ul className="mt-4 space-y-4">
            {pay.map(([icon, name, v, c]) => (
              <li key={name}>
                <div className="mb-1.5 flex items-center justify-between text-[13.5px]">
                  <span className="flex items-center gap-2 font-semibold text-ink-2"><span style={{ color: c }}>{icon}</span>{name}</span>
                  <b className="tnum">{rs(v)}</b>
                </div>
                <Bar value={v} max={Math.max(1, t.cash + t.upi + t.later)} color={c} />
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card className="overflow-hidden">
          <div className="p-5 pb-3">
            <CardHeader title="Latest bills" actions={<Link to="/bills" className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12.5px] font-semibold text-brand-600 transition-colors hover:bg-brand-50">All bills <ArrowRight className="size-3.5" /></Link>} />
          </div>
          {d.recent.length ? (
            <ul className="divide-y divide-line-soft">
              {d.recent.map(b => (
                <li key={b.id}>
                  <button type="button" onClick={() => openBill(b.id)}
                    className="flex w-full cursor-pointer items-center gap-3 px-5 py-3 text-left transition-colors duration-150 hover:bg-soft">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-[12px] font-extrabold text-brand-700 tnum">#{billNo(b)}</span>
                    <span className="min-w-0 flex-1">
                      <b className={cn('block truncate text-[14px]', b.status === 'cancelled' && 'text-ink-3 line-through')}>{b.customer || 'Walk-in customer'}</b>
                      <small className="text-[12px] text-ink-3">{b.date === today() ? 'Today' : niceDate(b.date, false)} · {b.time} · {plural(b.items, 'pc')}</small>
                    </span>
                    <span className="flex flex-col items-end gap-1">
                      <b className="tnum text-[14.5px]">{rs(b.total)}</b>
                      <BillPill b={b} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <Empty className="pb-8" title="No bills yet" icon={<Receipt className="size-6" />}>Your bills show up here.</Empty>}
        </Card>
        <Card className="p-5">
          <CardHeader title="Best sellers this month" subtitle="By money taken" />
          {d.top.length ? (
            <ol className="mt-4 space-y-3.5">
              {d.top.map((p, i) => (
                <li key={p.name}>
                  <div className="mb-1.5 flex items-center gap-2 text-[13.5px]">
                    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-leaf-100 text-[11px] font-bold text-leaf-700">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate font-semibold">{p.name}</span>
                    <span className="text-[12px] text-ink-3 tnum">{p.qty} pcs</span>
                    <b className="tnum">{rs(p.amount)}</b>
                  </div>
                  <Bar value={p.amount} max={topMax} />
                </li>
              ))}
            </ol>
          ) : <Empty className="py-6" title="Nothing sold yet this month" icon={<Sprout className="size-6" />} />}
        </Card>
      </div>
    </Page>
  );
}
