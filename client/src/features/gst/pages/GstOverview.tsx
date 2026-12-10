import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import {
  AlertTriangle, CalendarCheck, CalendarClock, CheckCircle2, ChevronRight, Clock4, ExternalLink, FileCheck2, FileUp, Gauge,
  IndianRupee, Landmark, Percent, ReceiptText, Smartphone, TrendingUp, Wallet,
} from 'lucide-react';
import { Button, Card, CardHeader, IconBadge, Kpi, Pill } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { useSettings } from '@/stores/session';
import { gstStateText } from '@/lib/gst';
import { monthName, niceDate, paise0, paise2 } from '@/lib/format';
import { cn } from '@/lib/cn';
import { useGst } from '../queries';
import type { Quarter, ReturnStatus } from '../types';
import { StatusPill } from '../components/FormParts';
import { CaDialog } from '../components/CaDialog';
import { PurchaseFormDialog } from '../components/PurchaseFormDialog';
import { FileReturnDialog, RateDialog } from '../components/FileDialogs';
import { GstBillDialog } from '../components/GstBillDialog';

interface Todo { form: string; what: string; due: string; st: ReturnStatus; tax: number; interest: number; late?: number; sales?: number; label: string; period: string; yearly?: boolean; q?: number }

function Actions() {
  const { fy } = useGst();
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
      <Button variant="accent" size="lg" className="md:h-10 md:text-[13.5px]" icon={<FileUp className="size-4" />} onClick={() => openDialog(<CaDialog fy={fy} />)}>Send everything to CA</Button>
      <Button size="lg" className="md:h-10 md:text-[13.5px]" icon={<ReceiptText className="size-4" />} onClick={() => openDialog(<PurchaseFormDialog purchase={null} />)}>Add purchase bill</Button>
    </div>
  );
}

/** One setting line: label + value + "Change" (big enough to tap) */
function SettingRow({ icon, label, value, onChange }: { icon: ReactNode; label: string; value: ReactNode; onChange: () => void }) {
  return (
    <div className="flex items-center gap-3 px-4 py-2.5">
      <IconBadge icon={icon} tone="soil" />
      <div className="min-w-0 flex-1 text-[13px]"><span className="text-ink-3">{label}</span><b className="block truncate text-ink">{value}</b></div>
      <Button variant="ghost" className="h-11 text-brand-700 md:h-9" onClick={onChange} aria-label={`Change ${label.toLowerCase()}`}>Change</Button>
    </div>
  );
}

function GstBillsSetting() {
  const settings = useSettings();
  return <SettingRow icon={<ReceiptText />} label="GST on bills" value={gstStateText(settings).text} onChange={() => openDialog(<GstBillDialog />)} />;
}

/** Regular GST shop: tax collected on bills, purchases and the CA pack (no composition returns). */
function RegularOverview() {
  const { ov } = useGst();
  const sp = ov.split || { months: [], total: { gst: 0, paid: 0 } as NonNullable<typeof ov.split>['total'] };
  const now = sp.months.length ? sp.months[sp.months.length - 1] : null;
  const a = ov.annual;
  const inTax = (a.purchases.cgst || 0) + (a.purchases.sgst || 0) + (a.purchases.igst || 0), outTax = sp.total.gst || 0;
  return (
    <>
      <Card className="flex flex-col gap-3 border-ok/25 bg-ok-soft/60 p-5 sm:flex-row sm:items-center">
        <IconBadge icon={<Landmark />} tone="ok" className="size-11 rounded-xl [&>svg]:size-5" />
        <div className="min-w-0 flex-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-ok">Regular GST</span>
          <b className="block text-[18px] font-extrabold leading-tight">Your CA files your monthly GST returns</b>
          <p className="mt-0.5 text-[13px] text-ink-2">Every month tap <b>Send everything to CA</b>. It has every bill, the GST you collected and your purchases.</p>
        </div>
      </Card>

      <div>
        <h2 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-ink-3">This year · FY {ov.fy}</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Kpi icon={<TrendingUp />} label="GST collected on bills" value={paise0(outTax)} tone="info" />
          <Kpi icon={<ReceiptText />} label="GST paid on purchases" value={paise0(inTax)} tone="soil" />
          <Kpi icon={<IndianRupee />} label="About this much to pay" value={paise0(Math.max(0, outTax - inTax))} tone="brand" strong sub="Your CA confirms" />
          {now && <Kpi icon={<CalendarClock />} label={`${monthName(now.month)} GST collected`} value={paise0(now.gst)} tone="ok" />}
        </div>
      </div>

      <Actions />
      <Card className="divide-y divide-line-soft overflow-hidden"><GstBillsSetting /></Card>
    </>
  );
}

const STEPS: [ReactNode, string, ReactNode][] = [
  [<Wallet key="i" />, 'Pay', <>Tap <i>Pay on GST website</i>, log in, create a challan for the amount shown here and pay.</>],
  [<FileCheck2 key="i" />, 'File', <>Returns → CMP-08 (every 3 months) or GSTR-4 (once a year) → enter the numbers from <i>For CA</i> → file with OTP.</>],
  [<Smartphone key="i" />, 'Tell the app', <>Come back and tap <i>I paid &amp; filed</i>.</>],
];

/** Pay → File → Tell the app */
function HowToPay() {
  return (
    <Card className="p-4 md:p-5">
      <CardHeader title="How to pay (about 10 minutes)" subtitle="Three steps, every quarter and once a year" />
      <ol className="mt-4 grid gap-3 md:grid-cols-3">
        {STEPS.map(([icon, t, d], i) => (
          <li key={t} className="flex gap-3 rounded-xl bg-soft p-3.5 text-[13px]">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-700 text-[13px] font-bold text-white" aria-hidden>{i + 1}</span>
            <div className="min-w-0">
              <b className="mb-0.5 flex items-center gap-1.5 text-brand-800"><span className="text-brand-700 [&>svg]:size-4" aria-hidden>{icon}</span>{t}</b>
              <span className="text-ink-2">{d}</span>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-3 flex gap-2 text-[12.5px] text-ink-3"><Clock4 className="mt-0.5 size-3.5 shrink-0" aria-hidden />Late? Every 3 months: 18% a year interest on the tax. Yearly return: ₹50 a day late fee (max ₹2,000, or ₹500 if no tax). Your CA can help.</p>
    </Card>
  );
}

const statusIcon = (st: ReturnStatus, filed: boolean) => filed
  ? <CheckCircle2 className="size-5 text-ok" /> : st === 'overdue' ? <AlertTriangle className="size-5 text-danger" />
    : st === 'due' ? <CalendarClock className="size-5 text-warn" /> : st === 'open' ? <Clock4 className="size-5 text-info" /> : <CalendarCheck className="size-5 text-ink-3" />;

/** One return in the year list: icon · name + period · amount/date · status pill · chevron */
function ReturnRow({ title, sub, value, status, filed, year, onClick }: { title: ReactNode; sub: ReactNode; value: ReactNode; status: ReturnStatus; filed: boolean; year?: boolean; onClick: () => void }) {
  return (
    <li>
      <button onClick={onClick} className="group flex min-h-14 w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-soft focus-visible:bg-soft">
        <span className="shrink-0" aria-hidden>{statusIcon(status, filed)}</span>
        <span className="min-w-0 flex-1">
          <b className="block truncate text-[13.5px]">{title}</b>
          <span className="block truncate text-[12px] text-ink-3">{sub}</span>
        </span>
        <span className="tnum hidden text-right text-[13px] font-semibold sm:block">{value}</span>
        {filed ? <Pill tone="ok">Filed</Pill> : <StatusPill status={status} year={year} />}
        <ChevronRight className="size-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5" aria-hidden />
      </button>
    </li>
  );
}

export function GstOverview() {
  const { ov, fy, setQuarter } = useGst();
  const navigate = useNavigate();
  if (ov.settings.gst_scheme === 'regular') return <RegularOverview />;

  const a = ov.annual, rate = ov.settings.comp_rate;
  const keep = `?fy=${encodeURIComponent(fy)}`;
  const openCmp = (q: number) => { setQuarter(q); navigate(`/gst/cmp08${keep}&q=${q}`); };
  const todo: Todo[] = ov.quarters.filter(x => x.status === 'overdue' || x.status === 'due').map(x => ({
    form: 'CMP-08', what: `Quarterly GST payment for ${x.label}`, due: x.due, st: x.status, tax: x.payable.total, interest: x.interest, sales: x.turnover, label: x.label, period: x.period, q: x.q,
  }));
  if (a.status === 'due' || a.status === 'overdue') todo.push({ form: 'GSTR-4', what: `Yearly GST return for FY ${ov.fy}`, due: a.due, st: a.status, tax: Math.max(0, a.tax - a.paid), interest: 0, late: a.late_fee, label: 'FY ' + ov.fy, period: ov.fy, yearly: true });
  todo.sort((x, y) => x.due.localeCompare(y.due));
  const next = todo[0];
  const used = Math.max(a.turnover, 0), pct = Math.min(100, (used * 100) / ov.limit), lvl = pct >= 95 ? 'late' : pct >= 80 ? 'due' : 'ok';
  const upcoming = ov.quarters.find(x => x.status === 'open' || x.status === 'upcoming');
  const filedCount = ov.quarters.filter(x => x.filing).length + (a.filing ? 1 : 0);

  const qLine = (x: Quarter): string => x.filing ? `paid ${paise2(x.filing.amount_paid || x.payable.total)}`
    : x.status === 'overdue' ? `${paise2(x.payable.total)} · was due ${niceDate(x.due)}`
      : x.status === 'due' ? `${paise2(x.payable.total)} · due ${niceDate(x.due, false)}`
        : x.status === 'open' ? `${paise2(x.payable.total)} so far · due ${niceDate(x.due, false)}`
          : x.status === 'before' ? 'before you started billing here' : `due ${niceDate(x.due)}`;

  const late = next?.st === 'overdue';
  return (
    <>
      {/* what to do now */}
      {next ? (
        <Card className={cn('flex flex-col gap-4 p-5 md:flex-row md:items-center', late ? 'border-danger/30 bg-danger-soft/60' : 'border-warn/30 bg-warn-soft/60')}>
          <span className={cn('grid size-12 shrink-0 place-items-center rounded-2xl [&>svg]:size-6', late ? 'bg-danger/10 text-danger' : 'bg-warn/10 text-warn')} aria-hidden>
            {late ? <AlertTriangle /> : <CalendarClock />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn('text-[11px] font-semibold uppercase tracking-wide', late ? 'text-danger' : 'text-warn')}>{late ? 'Late: please pay now' : 'To do now'}</span>
              <Pill tone="brand">{next.form}</Pill>
              {todo.length > 1 && <Pill tone={late ? 'danger' : 'warn'}>{todo.length} returns waiting</Pill>}
            </div>
            <b className="mt-1 block text-[19px] font-extrabold leading-tight md:text-[21px]">{next.yearly ? `File your yearly GST return by ${niceDate(next.due)}` : `Pay ${paise2(next.tax)} GST by ${niceDate(next.due)}`}</b>
            <p className="mt-1 text-[13px] text-ink-2">
              {next.yearly ? <>Tax still to pay {paise2(next.tax)}{next.late ? ` + late fee ${paise2(next.late)}` : ''}</>
                : <>For {next.label} sales of {paise2(next.sales)} ({rate}%){next.interest ? ` · interest about ${paise2(next.interest)}` : ''}</>}
            </p>
            <button className="mt-1.5 inline-flex min-h-11 items-center gap-1 text-[13px] font-semibold text-brand-700 hover:underline md:min-h-0"
              onClick={() => (next.yearly ? navigate(`/gst/gstr4${keep}`) : openCmp(next.q!))}>
              See the numbers for the form <ChevronRight className="size-4" aria-hidden />
            </button>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row md:flex-col lg:flex-row">
            <a href="https://services.gst.gov.in/services/login" target="_blank" rel="noopener"
              className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-[13.5px] font-semibold text-ink transition-colors hover:bg-soft md:h-10">
              <ExternalLink className="size-4" aria-hidden />Pay on GST website
            </a>
            <Button variant="primary" size="lg" className="md:h-10 md:text-[13.5px]" icon={<CheckCircle2 className="size-4" />}
              onClick={() => openDialog(<FileReturnDialog form={next.form} period={next.period} what={next.what} amountPaise={next.tax + (next.interest || 0)} />)}>I paid &amp; filed</Button>
          </div>
        </Card>
      ) : (
        <Card className="flex items-center gap-4 border-ok/25 bg-ok-soft/60 p-5">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-ok/10 text-ok" aria-hidden><CheckCircle2 className="size-6" /></span>
          <div className="min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-ok">All done</span>
            <b className="block text-[19px] font-extrabold leading-tight md:text-[21px]">Nothing to pay right now</b>
            <p className="mt-0.5 text-[13px] text-ink-2">{upcoming ? `Next: ${upcoming.label} · due ${niceDate(upcoming.due)}` : `Next: yearly GST return · due ${niceDate(a.due)}`}</p>
          </div>
        </Card>
      )}

      {/* the year in numbers */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi icon={<TrendingUp />} label={`Sales · FY ${ov.fy}`} value={paise0(used)} tone="brand" strong />
        <Kpi icon={<IndianRupee />} label="GST for the year" value={paise0(a.tax)} tone="soil" sub={`${rate}% of sales`} />
        <Kpi icon={<Wallet />} label="Already paid" value={paise0(a.paid)} tone="ok" />
        <Kpi icon={<FileCheck2 />} label="Returns filed" value={`${filedCount} of ${ov.quarters.filter(x => x.status !== 'before').length + 1}`} tone={todo.length ? (late ? 'danger' : 'warn') : 'info'}
          sub={todo.length ? `${todo.length} waiting` : 'Nothing waiting'} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        {/* returns of the year */}
        <Card className="overflow-hidden">
          <div className="border-b border-line-soft px-4 py-3">
            <CardHeader title={`Returns · FY ${ov.fy}`} subtitle="Tap a return to see the numbers for the form" />
          </div>
          <ul className="divide-y divide-line-soft">
            {ov.quarters.map(x => (
              <ReturnRow key={x.q} title={<>CMP-08 · Q{x.q} <span className="font-medium text-ink-2">{x.label}</span></>} sub={qLine(x)} value={x.status === 'before' ? '—' : paise2(x.filing ? x.filing.amount_paid || x.payable.total : x.payable.total)}
                status={x.status} filed={!!x.filing} onClick={() => openCmp(x.q)} />
            ))}
            <ReturnRow title={<>GSTR-4 · <span className="font-medium text-ink-2">Yearly GST return</span></>} sub={a.filing ? `filed ${niceDate(a.filing.filed_on)}` : `due ${niceDate(a.due)}`}
              value={niceDate(a.filing ? a.filing.filed_on : a.due, false)} status={a.status} filed={!!a.filing} year onClick={() => navigate(`/gst/gstr4${keep}`)} />
          </ul>
        </Card>

        <div className="flex flex-col gap-4">
          {/* composition limit */}
          <Card className="p-4">
            <div className="flex items-center gap-3">
              <IconBadge icon={<Gauge />} tone={lvl === 'late' ? 'danger' : lvl === 'due' ? 'warn' : 'ok'} />
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">Composition limit</div>
                <div className="text-[13px]"><b className="tnum">{paise0(used)}</b> <span className="text-ink-3">of ₹1.5 crore</span></div>
              </div>
              <b className="tnum text-[15px]">{pct.toFixed(pct < 10 ? 1 : 0)}%</b>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-line-soft" role="progressbar" aria-label="Sales used of the ₹1.5 crore limit" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
              <i className={cn('block h-full rounded-full', lvl === 'late' ? 'bg-danger' : lvl === 'due' ? 'bg-soil-400' : 'bg-ok')} style={{ width: `${pct}%` }} />
            </div>
            {lvl !== 'ok' && <small className={cn('mt-1.5 block font-semibold', lvl === 'late' ? 'text-danger' : 'text-warn')}>{lvl === 'due' ? 'Getting close to ₹1.5 crore: talk to your CA.' : 'Near or above ₹1.5 crore: talk to your CA now.'}</small>}
          </Card>

          <Actions />

          <Card className="divide-y divide-line-soft overflow-hidden">
            <SettingRow icon={<Percent />} label="Tax rate on sales" value={`${rate}%`} onChange={() => openDialog(<RateDialog current={rate} />)} />
            <GstBillsSetting />
          </Card>
        </div>
      </div>

      <HowToPay />
    </>
  );
}
