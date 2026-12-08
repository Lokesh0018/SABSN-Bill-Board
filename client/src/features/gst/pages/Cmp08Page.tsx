import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { apiGet } from '@/api/client';
import { Button, Card, Chips, ErrorState, PageLoader } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { useSettings } from '@/stores/session';
import { dmy, paise2, today } from '@/lib/format';
import { useGst } from '../queries';
import type { Cmp08 } from '../types';
import { FormHead, StatusPill } from '../components/FormParts';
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
  return (
    <>
      <Chips options={ov.quarters.map(z => ({ value: z.q, label: `Q${z.q} · ${z.label}` }))} value={q} onChange={setQuarter} />
      {r.isPending ? <PageLoader /> : r.isError ? <ErrorState message={r.error.message} onRetry={() => r.refetch()} /> : x && (
        <Card className="space-y-4 p-5">
          <Cmp08Form x={x} q={q} />
          <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-saffron-50 p-4">
            <div className="min-w-[240px] flex-1">
              <small className="text-[12px] font-semibold uppercase tracking-wide text-ink-3">Total tax to pay for Q{q}</small>
              <b className="tnum block text-[24px] font-extrabold text-brand-700">{P2(x.payable.total + (x.filing ? 0 : x.interest))}</b>
              <span className="text-[12.5px] text-ink-2">Central {P2(x.payable.cgst)} + State {P2(x.payable.sgst)}{x.payable.igst ? ' + Integrated ' + P2(x.payable.igst) : ''}{x.interest && !x.filing ? ' + interest ' + P2(x.interest) : ''} · {x.settings.comp_rate}% of sales {P2(x.turnover)} ({x.bills} bills)</span>
            </div>
            {x.filing ? (
              <div className="flex items-center gap-3">
                <div className="rounded-xl bg-ok-soft px-3.5 py-2 text-[12.5px] font-semibold text-ok">✓ Filed on {dmy(x.filing.filed_on)}{x.filing.arn && <><br />ARN {x.filing.arn}</>}{x.filing.amount_paid ? <><br />Paid {P2(x.filing.amount_paid)}</> : null}</div>
                <Button size="sm" onClick={() => undoFiled('CMP-08', x.period)}>Undo filed</Button>
              </div>
            ) : <Button variant="primary" onClick={() => openDialog(<FileReturnDialog form="CMP-08" period={x.period} what={`CMP-08 · Q${q} ${x.label}`} amountPaise={x.payable.total + x.interest} />)}>Mark as filed</Button>}
          </div>
          <p className="rounded-xl bg-soft p-3.5 text-[12.5px] leading-relaxed text-ink-2"><b>Where to enter this:</b> gst.gov.in → Services → Returns → <i>Statement for composition taxpayer (CMP-08)</i> → choose FY {x.fy}, quarter Q{q} → type rows 1 and 2 from the table → pay by challan → file with OTP. No sales and no tax? File a "Nil" statement.</p>
          <Button icon={<Printer className="size-4" />} onClick={() => printGstForm(<><Cmp08Form x={x} q={q} /><p className="gpf">Total tax payable: <b>{P2(x.payable.total)}</b> · Prepared by {settings.shop_name} on {dmy(today())}. Check with your CA before filing.</p></>, `CMP-08-Q${q}-FY${x.fy}`)}>Print / Save PDF</Button>
        </Card>
      )}
    </>
  );
}
