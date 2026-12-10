import { useQuery } from '@tanstack/react-query';
import { CalendarClock, Printer } from 'lucide-react';
import { apiGet } from '@/api/client';
import { Button, Card, CardHeader, Chips, ErrorState, ListSkeleton } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { useSettings } from '@/stores/session';
import { dmy, paise2, today } from '@/lib/format';
import { useGst } from '../queries';
import type { Cmp08 } from '../types';
import { FormHead, PayPanel, StatusPill, Steps } from '../components/FormParts';
import { FileReturnDialog, undoFiled } from '../components/FileDialogs';
import { printGstForm } from '../print';

const P2 = paise2;
const cell = (v: number | null) => (v === null ? '' : P2(v));

function Cmp08Form({ x, q }: { x: Cmp08; q: number }) {
  const half = (n: number) => Math.round(n / 2);
  const row = (n: number, d: React.ReactNode, v: number | null, i: number | null, c: number | null, s: number | null, cls = '') => (
    <tr className={cls}><td>{n}</td><td>{d}</td><td className="r tnum">{cell(v)}</td><td className="r tnum">{cell(i)}</td><td className="r tnum">{cell(c)}</td><td className="r tnum">{cell(s)}</td><td className="r tnum">{P2(0)}</td></tr>
  );
  return (
    <>
      <FormHead title="CMP-08" sub="Statement for payment of self-assessed tax" rows={[
        ['GSTIN', x.settings.gstin], ['Trade name', x.settings.shop_name], ['Financial year', x.fy], ['Quarter', `Q${q} · ${x.label}`], ['Due date', dmy(x.due)], ['Status', <StatusPill key="s" status={x.status} />],
      ]} />
      <div className="overflow-x-auto">
        <table className="gt">
          <thead><tr><th>Sl.</th><th>Description</th><th className="r">Value</th><th className="r">Integrated tax</th><th className="r">Central tax</th><th className="r">State/UT tax</th><th className="r">Cess</th></tr></thead>
          <tbody>
            {row(1, 'Outward supplies (including exempt supplies)', x.turnover, 0, x.tax.cgst, x.tax.sgst)}
            {row(2, 'Inward supplies attracting reverse charge including import of services', x.rcm.value, x.rcm.igst, x.rcm.cgst, x.rcm.sgst)}
            {row(3, <b>Tax payable (1+2)</b>, null, x.payable.igst, x.payable.cgst, x.payable.sgst, 'gsum')}
            {row(4, <>Interest payable, if any{x.interest && !x.filing ? <small> (estimate · 18% a year, late)</small> : null}</>, null, 0, half(x.interest), x.interest - half(x.interest))}
            {row(5, <>Tax and interest paid{x.filing ? null : <small> (fill after you pay)</small>}</>, null, null, x.filing ? half(x.paid) : null, x.filing ? x.paid - half(x.paid) : null)}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function Cmp08Page() {
  const { ov, fy, quarter: q, setQuarter } = useGst();
  const settings = useSettings();
  const r = useQuery({ queryKey: ['gst', 'cmp08', fy, q], queryFn: () => apiGet<Cmp08>('gst/cmp08', { fy, q }) });
  const x = r.data;
  const print = (x: Cmp08) => printGstForm(<><Cmp08Form x={x} q={q} /><p className="gpf">Total tax payable: <b>{P2(x.payable.total)}</b> · Prepared by {settings.shop_name} on {dmy(today())}. Check with your CA before filing.</p></>, `CMP-08-Q${q}-FY${x.fy}`);
  return (
    <>
      <Card className="flex flex-col gap-3 p-3 md:flex-row md:items-center">
        <span className="flex shrink-0 items-center gap-2 px-1 text-[12px] font-semibold uppercase tracking-wide text-ink-3"><CalendarClock className="size-4" aria-hidden />Quarter</span>
        <Chips className="min-w-0 flex-1" options={ov.quarters.map(z => ({ value: z.q, label: `Q${z.q} · ${z.label}` }))} value={q} onChange={setQuarter} />
        {x && <Button className="h-11 md:h-10" icon={<Printer className="size-4" />} onClick={() => print(x)}>Print / Save PDF</Button>}
      </Card>
      {r.isPending ? <ListSkeleton rows={6} /> : r.isError ? <ErrorState message={r.error.message} onRetry={() => r.refetch()} /> : x && (
        <Card className="space-y-4 p-4 md:p-5">
          <CardHeader title={<span className="flex flex-wrap items-center gap-2">CMP-08 · Q{q} <span className="font-semibold text-ink-2">{x.label}</span><StatusPill status={x.status} /></span>}
            subtitle={`Quarterly payment of composition tax · due ${dmy(x.due)}`} />
          <PayPanel label={`Total tax to pay for Q${q}`} amount={P2(x.payable.total + (x.filing ? 0 : x.interest))} filing={x.filing}
            detail={<>Central {P2(x.payable.cgst)} + State {P2(x.payable.sgst)}{x.payable.igst ? ' + Integrated ' + P2(x.payable.igst) : ''}{x.interest && !x.filing ? ' + interest ' + P2(x.interest) : ''} · {x.settings.comp_rate}% of sales {P2(x.turnover)} ({x.bills} bills)</>}
            onFile={() => openDialog(<FileReturnDialog form="CMP-08" period={x.period} what={`CMP-08 · Q${q} ${x.label}`} amountPaise={x.payable.total + x.interest} />)}
            onUndo={() => undoFiled('CMP-08', x.period)} />
          <Cmp08Form x={x} q={q} />
          <Steps title="Where to enter this" foot={<>No sales and no tax? File a &quot;Nil&quot; statement.</>} steps={[
            <>gst.gov.in → Services → Returns → <i>Statement for composition taxpayer (CMP-08)</i></>,
            <>Choose FY <b>{x.fy}</b>, quarter <b>Q{q}</b></>,
            <>Type rows <b>1</b> and <b>2</b> from the table above</>,
            <>Pay by challan, then file with OTP</>,
          ]} />
        </Card>
      )}
    </>
  );
}
