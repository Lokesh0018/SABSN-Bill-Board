import { useQuery } from '@tanstack/react-query';
import { IndianRupee, Printer, ReceiptText, TrendingUp, Wallet } from 'lucide-react';
import { apiGet } from '@/api/client';
import { Button, Card, CardHeader, ErrorState, Kpi, KpiSkeleton, ListSkeleton } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { useSettings } from '@/stores/session';
import { dmy, paise2, today } from '@/lib/format';
import { useGst } from '../queries';
import type { Gstr4, Invoice } from '../types';
import { FormHead, PayPanel, StatusPill, Steps } from '../components/FormParts';
import { FileReturnDialog, undoFiled } from '../components/FileDialogs';
import { printGstForm } from '../print';

const P2 = paise2;
const T4: Record<string, string> = {
  A: 'Inward supplies received from a registered supplier (other than supplies attracting reverse charge)',
  B: 'Inward supplies received from a registered supplier (attracting reverse charge)',
  C: 'Inward supplies received from an unregistered supplier', D: 'Import of service',
};
const sum = (list: { [k: string]: number | string }[], k: string) => list.reduce((a, t) => a + Number(t[k] || 0), 0);

function Invoices({ list }: { list: Invoice[] }) {
  if (!list.length) return <p className="gnone muted">None</p>;
  return (
    <div className="overflow-x-auto">
      <table className="gt">
        <thead><tr><th>Supplier GSTIN</th><th>Supplier</th><th>Invoice no.</th><th>Date</th><th className="r">Value</th><th className="r">Rate</th><th className="r">Taxable</th><th className="r">Integrated</th><th className="r">Central</th><th className="r">State/UT</th><th>Place of supply</th></tr></thead>
        <tbody>{list.map((i, n) => (
          <tr key={n}><td>{i.gstin || '—'}</td><td>{i.supplier}</td><td>{i.no}</td><td>{dmy(i.date)}</td><td className="r">{P2(i.value)}</td><td className="r">{i.rate}%</td><td className="r">{P2(i.taxable)}</td><td className="r">{P2(i.igst)}</td><td className="r">{P2(i.cgst)}</td><td className="r">{P2(i.sgst)}</td><td>{i.pos}</td></tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function Gstr4Form({ y, printing }: { y: Gstr4; printing?: boolean }) {
  const t5 = y.t5, t8 = y.t8_total;
  return (
    <>
      <FormHead title="GSTR-4" sub="Return for financial year (composition taxpayer)" rows={[
        ['GSTIN', y.settings.gstin], ['Trade name', y.settings.shop_name], ['Financial year', y.fy], ['3(a) Turnover in previous year', P2(y.t3a)], ['Due date', dmy(y.due)], ['Status', <StatusPill key="s" status={y.status} year />],
      ]} />
      <h4 className="gth">Table 4 · Inward supplies including supplies on which tax is to be paid on reverse charge</h4>
      <div className="overflow-x-auto"><table className="gt">
        <thead><tr><th>Row</th><th>Description</th><th className="r">Invoices</th><th className="r">Taxable value</th><th className="r">Integrated</th><th className="r">Central</th><th className="r">State/UT</th></tr></thead>
        <tbody>{Object.entries(y.t4).map(([k, t]) => <tr key={k}><td>4{k}</td><td>{T4[k]}</td><td className="r">{t.n}</td><td className="r">{P2(t.taxable)}</td><td className="r">{P2(t.igst)}</td><td className="r">{P2(t.cgst)}</td><td className="r">{P2(t.sgst)}</td></tr>)}</tbody>
      </table></div>
      <details className="rounded-xl border border-line p-3 text-[13px]" open={printing}>
        <summary className="cursor-pointer font-semibold">Show every invoice (Table 4A, 4B, 4C)</summary>
        {(['A', 'B', 'C'] as const).map(k => <div key={k} className="mt-3"><h5 className="mb-1.5 text-[12.5px] font-bold">4{k} · {T4[k]}</h5><Invoices list={y.t4_invoices[k]} /></div>)}
      </details>
      <h4 className="gth">Table 5 · Summary of self-assessed liability as per FORM GST CMP-08</h4>
      <div className="overflow-x-auto"><table className="gt">
        <thead><tr><th>Sl.</th><th>Description</th><th className="r">Value</th><th className="r">Integrated</th><th className="r">Central</th><th className="r">State/UT</th></tr></thead>
        <tbody>
          <tr><td>1</td><td>Outward supplies (including exempt supplies)</td><td className="r">{P2(t5.outward.value)}</td><td className="r">{P2(0)}</td><td className="r">{P2(t5.outward.cgst)}</td><td className="r">{P2(t5.outward.sgst)}</td></tr>
          <tr><td>2</td><td>Inward supplies attracting reverse charge including import of services</td><td className="r">{P2(t5.inward_rcm.value)}</td><td className="r">{P2(t5.inward_rcm.igst)}</td><td className="r">{P2(t5.inward_rcm.cgst)}</td><td className="r">{P2(t5.inward_rcm.sgst)}</td></tr>
          <tr className="gsum"><td>3</td><td><b>Tax paid (1+2)</b></td><td /><td className="r">{P2(t5.tax.igst)}</td><td className="r">{P2(t5.tax.cgst)}</td><td className="r">{P2(t5.tax.sgst)}</td></tr>
          <tr><td>4</td><td>Interest paid, if any</td><td /><td /><td className="r" colSpan={2}>{P2(t5.interest)}</td></tr>
        </tbody>
      </table></div>
      <div className="overflow-x-auto"><table className="gt gtq">
        <thead><tr><th>Quarter</th><th>Period</th><th className="r">Outward value</th><th className="r">Reverse charge</th><th className="r">Tax</th><th>CMP-08</th></tr></thead>
        <tbody>{y.t5_quarters.map(t => <tr key={t.q}><td>Q{t.q}</td><td>{t.label}</td><td className="r">{P2(t.turnover)}</td><td className="r">{P2(t.rcm)}</td><td className="r">{P2(t.payable.total)}</td><td><StatusPill status={t.status} /></td></tr>)}</tbody>
      </table></div>
      <h4 className="gth">Table 6 · Tax rate wise details of outward supplies / inward supplies attracting reverse charge</h4>
      <div className="overflow-x-auto"><table className="gt">
        <thead><tr><th>Sl.</th><th>Type of supply</th><th className="r">Rate</th><th className="r">Value</th><th className="r">Integrated</th><th className="r">Central</th><th className="r">State/UT</th></tr></thead>
        <tbody>
          {y.t6.map((t, i) => <tr key={i}><td>{i + 1}</td><td>{t.type}</td><td className="r">{t.rate}%</td><td className="r">{P2(t.value)}</td><td className="r">{P2(t.igst)}</td><td className="r">{P2(t.cgst)}</td><td className="r">{P2(t.sgst)}</td></tr>)}
          <tr className="gsum"><td /><td><b>Total</b></td><td /><td className="r">{P2(sum(y.t6, 'value'))}</td><td className="r">{P2(sum(y.t6, 'igst'))}</td><td className="r">{P2(sum(y.t6, 'cgst'))}</td><td className="r">{P2(sum(y.t6, 'sgst'))}</td></tr>
        </tbody>
      </table></div>
      <h4 className="gth">Table 7 · TDS/TCS credit received</h4><p className="gnone muted">None</p>
      <h4 className="gth">Table 8 · Tax, interest, late fee payable and paid</h4>
      <div className="overflow-x-auto"><table className="gt">
        <thead><tr><th>Sl.</th><th>Type of tax</th><th className="r">Payable (table 6)</th><th className="r">Already paid (CMP-08)</th><th className="r">Balance</th><th className="r">Interest payable</th><th className="r">Late fee payable</th></tr></thead>
        <tbody>
          {y.t8.map((t, i) => <tr key={i}><td>{i + 1}</td><td>{t.type}</td><td className="r">{P2(t.payable)}</td><td className="r">{P2(t.paid)}</td><td className="r">{P2(t.balance)}</td><td className="r">{P2(t.interest)}</td><td className="r">{P2(t.late_fee)}</td></tr>)}
          <tr className="gsum"><td /><td><b>Total</b></td><td className="r">{P2(t8.payable)}</td><td className="r">{P2(t8.paid)}</td><td className="r"><b>{P2(t8.balance)}</b></td><td className="r">{P2(t8.interest)}</td><td className="r">{P2(t8.late_fee)}</td></tr>
        </tbody>
      </table></div>
      <h4 className="gth">Table 9 · Refund claimed from electronic cash ledger</h4><p className="gnone muted">Not applicable</p>
    </>
  );
}

export function Gstr4Page() {
  const { fy } = useGst();
  const settings = useSettings();
  const r = useQuery({ queryKey: ['gst', 'gstr4', fy], queryFn: () => apiGet<Gstr4>('gst/gstr4', { fy }) });
  if (r.isPending) return <><KpiSkeleton /><ListSkeleton rows={6} /></>;
  if (r.isError) return <ErrorState message={r.error.message} onRetry={() => r.refetch()} />;
  const y = r.data, t8 = y.t8_total;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi icon={<TrendingUp />} label={`Sales · FY ${y.fy}`} value={P2(y.turnover)} tone="brand" sub={`${y.bills} bills`} />
        <Kpi icon={<ReceiptText />} label="Purchases" value={P2(y.purchases.total)} tone="soil" />
        <Kpi icon={<Wallet />} label="Already paid (CMP-08)" value={P2(t8.paid)} tone="ok" />
        <Kpi icon={<IndianRupee />} label="Balance to pay" value={P2(t8.balance + t8.late_fee)} tone="brand" strong sub={t8.late_fee ? `incl. late fee ${P2(t8.late_fee)}` : `due ${dmy(y.due)}`} />
      </div>
      <Card className="space-y-4 p-4 md:p-5">
        <CardHeader title={<span className="flex flex-wrap items-center gap-2">GSTR-4 · <span className="font-semibold text-ink-2">FY {y.fy}</span><StatusPill status={y.status} year /></span>}
          subtitle={`Yearly return for composition shops · due ${dmy(y.due)}`}
          actions={<Button className="h-11 md:h-10" icon={<Printer className="size-4" />}
            onClick={() => printGstForm(<><Gstr4Form y={y} printing /><p className="gpf">Prepared by {settings.shop_name} on {dmy(today())}. Check with your CA before filing.</p></>, `GSTR-4-FY${y.fy}`)}>
            <span className="sr-only sm:not-sr-only">Print / Save PDF</span></Button>} />
        <PayPanel label={`Balance to pay for FY ${y.fy}`} amount={P2(t8.balance + t8.late_fee)} filing={y.filing}
          detail={<>Tax {P2(t8.payable)} − already paid {P2(t8.paid)}{t8.late_fee ? ' + late fee ' + P2(t8.late_fee) : ''} · sales {P2(y.turnover)} ({y.bills} bills) · purchases {P2(y.purchases.total)}</>}
          onFile={() => openDialog(<FileReturnDialog form="GSTR-4" period={y.fy} what={`GSTR-4 · FY ${y.fy}`} amountPaise={t8.balance + t8.late_fee} />)}
          onUndo={() => undoFiled('GSTR-4', y.fy)} />
        <Gstr4Form y={y} />
        <Steps title="Where to enter this" foot={<>Due {dmy(y.due)}.</>} steps={[
          <>gst.gov.in → Services → Returns → <i>Annual return (GSTR-4)</i></>,
          <>Choose FY <b>{y.fy}</b></>,
          <>Tables 3(a), 4A, 4B and 5 are mostly filled by the portal: compare them with the numbers here</>,
          <>Pay any balance, then file with OTP and tap <i>Mark as filed</i></>,
        ]} />
      </Card>
    </>
  );
}
