import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Paperclip, Plus, ReceiptText } from 'lucide-react';
import { apiGet } from '@/api/client';
import { Button, Card, Chips, Empty, ErrorState, Notice, PageLoader, Pill, StatCard } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { dmy, paise2 } from '@/lib/format';
import { LockedPage } from '@/features/plan/components/Locked';
import { useFeature } from '@/stores/session';
import { useGst } from '../queries';
import type { PurchasesResponse } from '../types';
import { PERIODS } from '../components/FormParts';
import { PurchaseFormDialog } from '../components/PurchaseFormDialog';

const P2 = paise2;

export function PurchasesPage() {
  const has = useFeature('purchases');
  if (!has) return <LockedPage feature="purchases" title="Purchase bills" points={['Enter supplier bills with GST', 'Photo of every bill, kept safe', 'GSTR-4 Table 4 filled for you', 'Part of the CA pack']} />;
  return <Purchases />;
}

function Purchases() {
  const { fy, ov } = useGst();
  const [period, setPeriod] = useState(0);
  const r = useQuery({ queryKey: ['gst', 'purchases', fy, period], queryFn: () => apiGet<PurchasesResponse>('purchases', { fy, q: period }) });
  const add = () => openDialog(<PurchaseFormDialog purchase={null} />);
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Chips className="flex-1" options={PERIODS} value={period} onChange={setPeriod} />
        <Button variant="primary" icon={<Plus className="size-4" />} onClick={add}>Add purchase</Button>
      </div>
      {r.isPending ? <PageLoader /> : r.isError ? <ErrorState message={r.error.message} onRetry={() => r.refetch()} /> : (() => {
        const { totals: t, rows, label } = r.data;
        return (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard label="Invoices" value={t.n} sub={label} />
              <StatCard label="Taxable value" value={P2(t.taxable)} />
              <StatCard label="GST paid to suppliers" value={P2(t.cgst + t.sgst + t.igst)} sub={`CGST ${P2(t.cgst)} · SGST ${P2(t.sgst)} · IGST ${P2(t.igst)}`} />
              <StatCard label="Total purchases" value={P2(t.total)} tone="brand" />
            </div>
            {ov.settings.gst_scheme === 'composition' && <Notice>Composition dealers cannot claim this GST back (no input tax credit). We keep it for your records and for GSTR-4 Table 4.</Notice>}
            <Card className="overflow-hidden">
              {rows.length ? (
                <ul className="divide-y divide-line-soft">
                  {rows.map(p => (
                    <li key={p.id}>
                      <button onClick={() => openDialog(<PurchaseFormDialog purchase={p} />)} className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-soft">
                        <span className="w-20 shrink-0 text-[12.5px] text-ink-3">{dmy(p.date)}</span>
                        <div className="min-w-0 flex-1">
                          <b className="flex items-center gap-1.5 truncate">{p.supplier}{p.photo ? <Paperclip className="size-3.5 text-ink-3" /> : null}</b>
                          <small className="text-ink-3">{p.inv_no} · {p.gstin ? 'GSTIN ' + p.gstin : 'Unregistered supplier'}</small>
                        </div>
                        <div className="hidden text-right text-[12.5px] sm:block"><span className="tnum">{P2(p.cgst + p.sgst + p.igst)}</span><br /><small className="text-ink-3">{p.igst ? 'IGST' : p.cgst + p.sgst ? 'CGST + SGST' : 'no GST'}</small></div>
                        {p.rcm ? <Pill>Reverse charge</Pill> : null}
                        <b className="tnum w-28 text-right">{P2(p.total)}</b>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <Empty icon={<ReceiptText className="size-6" />} title="No purchases in this period">Press "Add purchase" to enter a supplier bill.</Empty>}
            </Card>
          </>
        );
      })()}
    </>
  );
}
