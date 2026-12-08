import { useNavigate } from 'react-router';
import { ExternalLink, FileUp, ReceiptText } from 'lucide-react';
import { Button, Card } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { useSettings } from '@/stores/session';
import { gstStateText } from '@/lib/gst';
import { monthName, niceDate, paise0, paise2 } from '@/lib/format';
import { cn } from '@/lib/cn';
import { FeatureButton, useFeatureGate } from '@/features/plan/components/Locked';
import { useGst } from '../queries';
import type { Quarter, ReturnStatus } from '../types';
import { CaDialog } from '../components/CaDialog';
import { PurchaseFormDialog } from '../components/PurchaseFormDialog';
import { FileReturnDialog, RateDialog } from '../components/FileDialogs';
import { GstBillDialog } from '../components/GstBillDialog';

interface Todo { form: string; what: string; due: string; st: ReturnStatus; tax: number; interest: number; late?: number; sales?: number; label: string; period: string; yearly?: boolean; q?: number }

function Actions() {
  const { fy } = useGst();
  return (
    <div className="flex flex-wrap gap-2">
      <FeatureButton feature="ca_pack" label="Send to CA" variant="accent" icon={<FileUp className="size-4" />} onClick={() => openDialog(<CaDialog fy={fy} />)}>Send everything to CA</FeatureButton>
      <FeatureButton feature="purchases" label="Purchase bills" icon={<ReceiptText className="size-4" />} onClick={() => openDialog(<PurchaseFormDialog purchase={null} />)}>Add purchase bill</FeatureButton>
    </div>
  );
}

function GstBillsLink() {
  const settings = useSettings();
  const gate = useFeatureGate('gst_bills', 'GST on bills');
  return <>GST on bills: {gstStateText(settings).text} · <button className="font-semibold text-brand-700 hover:underline" onClick={gate.guard(() => openDialog(<GstBillDialog />))}>change</button></>;
}

function Row({ label, value, onClick, big }: { label: React.ReactNode; value: React.ReactNode; onClick?: () => void; big?: boolean }) {
  const cls = cn('flex w-full items-center justify-between gap-3 px-5 py-3 text-left text-[13.5px]', onClick && 'hover:bg-soft', big && 'bg-saffron-50 text-[15px]');
  return onClick ? <button className={cls} onClick={onClick}><span>{label}</span><b className="tnum text-right">{value}</b></button>
    : <div className={cls}><span>{label}</span><b className="tnum text-right">{value}</b></div>;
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
      <div className="rounded-3xl bg-gradient-to-br from-ok to-[#14633c] p-6 text-white shadow-card">
        <small className="text-[12px] font-semibold uppercase tracking-wider text-white/70">Regular GST</small>
        <b className="mt-1 block text-[20px] font-extrabold">Your CA files your monthly GST returns</b>
        <p className="mt-1 text-[13.5px] text-white/80">Every month tap <b>Send everything to CA</b>. It has every bill, the GST you collected and your purchases.</p>
      </div>
      <Card className="overflow-hidden">
        <h3 className="px-5 pt-4 pb-2 text-[15px] font-bold">This year · FY {ov.fy}</h3>
        <div className="divide-y divide-line-soft">
          <Row label="GST you collected on bills" value={paise0(outTax)} />
          <Row label="GST you paid on purchases" value={paise0(inTax)} />
          <Row big label={<>About this much to pay <small className="text-ink-3">(your CA confirms)</small></>} value={paise0(Math.max(0, outTax - inTax))} />
          {now && <Row label={`This month (${monthName(now.month)}) GST collected`} value={paise0(now.gst)} />}
        </div>
      </Card>
      <Actions />
      <p className="text-[12.5px] text-ink-3"><GstBillsLink /></p>
    </>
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

  const qLine = (x: Quarter): [string, string] => x.filing ? ['✅', `paid ${paise2(x.filing.amount_paid || x.payable.total)}`]
    : x.status === 'overdue' ? ['🔴', `${paise2(x.payable.total)} · was due ${niceDate(x.due)}`]
      : x.status === 'due' ? ['⏰', `${paise2(x.payable.total)} · due ${niceDate(x.due, false)}`]
        : x.status === 'open' ? ['🕒', `${paise2(x.payable.total)} so far · due ${niceDate(x.due, false)}`]
          : x.status === 'before' ? ['—', 'before you started billing here'] : ['⏳', `due ${niceDate(x.due)}`];

  return (
    <>
      {next ? (
        <div className={cn('rounded-3xl p-6 text-white shadow-card', next.st === 'overdue' ? 'bg-gradient-to-br from-danger to-[#7c1d16]' : 'bg-gradient-to-br from-saffron-500 to-saffron-700')}>
          <small className="text-[12px] font-semibold uppercase tracking-wider text-white/75">{next.st === 'overdue' ? 'Late: please pay now' : 'To do now'}</small>
          <b className="mt-1 block text-[21px] font-extrabold leading-tight">{next.yearly ? `File your yearly GST return by ${niceDate(next.due)}` : `Pay ${paise2(next.tax)} GST by ${niceDate(next.due)}`}</b>
          <p className="mt-1 text-[13.5px] text-white/85">
            {next.yearly ? <>Tax still to pay {paise2(next.tax)}{next.late ? ` + late fee ${paise2(next.late)}` : ''}</>
              : <>For {next.label} sales of {paise2(next.sales)} ({rate}%){next.interest ? ` · interest about ${paise2(next.interest)}` : ''}</>}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <a href="https://services.gst.gov.in/services/login" target="_blank" rel="noopener" className="inline-flex h-10 items-center gap-2 rounded-xl bg-white/15 px-4 text-[13.5px] font-semibold hover:bg-white/25"><ExternalLink className="size-4" />Pay on GST website</a>
            <Button className="bg-white text-ink hover:bg-white/90" onClick={() => openDialog(<FileReturnDialog form={next.form} period={next.period} what={next.what} amountPaise={next.tax + (next.interest || 0)} />)}>✓ I paid &amp; filed</Button>
          </div>
          <button className="mt-3 text-[13px] font-semibold text-white/85 underline-offset-2 hover:underline" onClick={() => (next.yearly ? navigate(`/gst/gstr4${keep}`) : openCmp(next.q!))}>See the numbers for the form ›</button>
        </div>
      ) : (
        <div className="rounded-3xl bg-gradient-to-br from-ok to-[#14633c] p-6 text-white shadow-card">
          <small className="text-[12px] font-semibold uppercase tracking-wider text-white/70">All done</small>
          <b className="mt-1 block text-[21px] font-extrabold">Nothing to pay right now ✓</b>
          <p className="mt-1 text-[13.5px] text-white/80">{upcoming ? `Next: ${upcoming.label} · due ${niceDate(upcoming.due)}` : `Next: yearly GST return · due ${niceDate(a.due)}`}</p>
        </div>
      )}

      <Card className="overflow-hidden">
        <h3 className="px-5 pt-4 pb-2 text-[15px] font-bold">This year · FY {ov.fy}</h3>
        <div className="divide-y divide-line-soft">
          {ov.quarters.map(x => { const [ico, txt] = qLine(x); return <Row key={x.q} label={`${ico} ${x.label}`} value={txt} onClick={() => openCmp(x.q)} />; })}
          <Row label={`${a.filing ? '✅' : a.status === 'overdue' ? '🔴' : '📄'} Yearly GST return`} value={a.filing ? `filed ${niceDate(a.filing.filed_on)}` : `due ${niceDate(a.due)}`} onClick={() => navigate(`/gst/gstr4${keep}`)} />
          <div className="px-5 py-4">
            <div className="mb-2 flex flex-wrap justify-between gap-2 text-[13px]"><span>Sales this year <b className="tnum">{paise0(used)}</b></span><span className="text-ink-3">limit ₹1.5 crore</span></div>
            <div className="h-2 overflow-hidden rounded-full bg-line-soft"><i className={cn('block h-full rounded-full', lvl === 'late' ? 'bg-danger' : lvl === 'due' ? 'bg-marigold-400' : 'bg-ok')} style={{ width: `${pct}%` }} /></div>
            {lvl !== 'ok' && <small className={cn('mt-1.5 block font-semibold', lvl === 'late' ? 'text-danger' : 'text-warn')}>{lvl === 'due' ? 'Getting close to ₹1.5 crore: talk to your CA.' : 'Near or above ₹1.5 crore: talk to your CA now.'}</small>}
          </div>
        </div>
      </Card>

      <Actions />

      <details className="card group p-5">
        <summary className="cursor-pointer list-none text-[14.5px] font-bold">How to pay (about 10 minutes) <span className="text-ink-3 group-open:hidden">›</span></summary>
        <ol className="mt-4 grid gap-3 md:grid-cols-3">
          {[['Pay', <>Tap <i>Pay on GST website</i>, log in, create a challan for the amount shown here and pay.</>],
            ['File', <>Returns → CMP-08 (every 3 months) or GSTR-4 (once a year) → enter the numbers from <i>For CA</i> → file with OTP.</>],
            ['Tell the app', <>Come back and tap <i>I paid &amp; filed</i>.</>]].map(([t, d], i) => (
            <li key={i} className="rounded-xl bg-soft p-3.5 text-[13px]"><b className="mb-1 block text-brand-700">{i + 1}. {t}</b><span className="text-ink-2">{d}</span></li>
          ))}
        </ol>
        <p className="mt-3 text-[12.5px] text-ink-3">Late? Every 3 months: 18% a year interest on the tax. Yearly return: ₹50 a day late fee (max ₹2,000, or ₹500 if no tax). Your CA can help.</p>
      </details>
      <p className="text-[12.5px] text-ink-3">
        Tax rate on sales {rate}% · <button className="font-semibold text-brand-700 hover:underline" onClick={() => openDialog(<RateDialog current={rate} />)}>change</button> · <GstBillsLink />
      </p>
    </>
  );
}
