import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Building2, FileStack, Info, Landmark, Paperclip, Plus, ReceiptText, Wallet } from 'lucide-react';
import { apiGet } from '@/api/client';
import { Avatar, Button, Card, Chips, Empty, ErrorState, Kpi, KpiSkeleton, ListSkeleton, Notice, Pill } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { dmy, paise2 } from '@/lib/format';
import { useGst } from '../queries';
import type { Purchase, PurchasesResponse } from '../types';
import { PERIODS } from '../components/FormParts';
import { PurchaseFormDialog } from '../components/PurchaseFormDialog';

const P2 = paise2;
const taxOf = (p: Purchase) => p.cgst + p.sgst + p.igst;
const taxKind = (p: Purchase) => (p.igst ? 'IGST' : p.cgst + p.sgst ? 'CGST + SGST' : 'no GST');

export function PurchasesPage() {
  const { fy, ov } = useGst();
  const [period, setPeriod] = useState(0);
  const r = useQuery({ queryKey: ['gst', 'purchases', fy, period], queryFn: () => apiGet<PurchasesResponse>('purchases', { fy, q: period }) });
  const add = () => openDialog(<PurchaseFormDialog purchase={null} />);
  const edit = (p: Purchase) => openDialog(<PurchaseFormDialog purchase={p} />);
  return (
    <>
      {/* period + add */}
      <Card className="flex flex-col gap-3 p-3 md:flex-row md:items-center">
        <Chips className="min-w-0 flex-1" options={PERIODS} value={period} onChange={setPeriod} />
        <Button variant="primary" size="lg" className="md:h-10 md:text-[13.5px]" icon={<Plus className="size-4" />} onClick={add}>Add purchase</Button>
      </Card>

      {r.isPending ? <><KpiSkeleton /><ListSkeleton /></> : r.isError ? <ErrorState message={r.error.message} onRetry={() => r.refetch()} /> : (() => {
        const { totals: t, rows, label } = r.data;
        return (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Kpi icon={<FileStack />} label="Invoices" value={String(t.n)} tone="brand" sub={label} />
              <Kpi icon={<Wallet />} label="Taxable value" value={P2(t.taxable)} tone="info" />
              <Kpi icon={<Landmark />} label="GST paid to suppliers" value={P2(t.cgst + t.sgst + t.igst)} tone="soil" sub={`CGST ${P2(t.cgst)} · SGST ${P2(t.sgst)} · IGST ${P2(t.igst)}`} />
              <Kpi icon={<ReceiptText />} label="Total purchases" value={P2(t.total)} tone="brand" strong />
            </div>
            {ov.settings.gst_scheme === 'composition' && <Notice tone="info" icon={<Info className="size-4" />}>Composition dealers cannot claim this GST back (no input tax credit). We keep it for your records and for GSTR-4 Table 4.</Notice>}
            <Card className="overflow-hidden">
              {rows.length ? (
                <>
                  {/* desktop */}
                  <table className="hidden w-full text-[13px] md:table">
                    <thead className="bg-soft text-left text-[11px] font-semibold uppercase tracking-wide text-ink-3">
                      <tr>
                        <th className="px-4 py-2.5">Date</th><th className="px-3 py-2.5">Supplier</th><th className="px-3 py-2.5">Invoice</th>
                        <th className="px-3 py-2.5 text-right">Taxable</th><th className="px-3 py-2.5 text-right">GST</th><th className="px-4 py-2.5 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line-soft">
                      {rows.map(p => (
                        <tr key={p.id} onClick={() => edit(p)} tabIndex={0} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); edit(p); } }}
                          aria-label={`Open invoice ${p.inv_no} from ${p.supplier}`}
                          className="cursor-pointer transition-colors duration-150 hover:bg-soft focus-visible:bg-soft focus-visible:outline-none">
                          <td className="tnum whitespace-nowrap px-4 py-3 text-ink-2">{dmy(p.date)}</td>
                          <td className="px-3 py-3">
                            <span className="flex min-w-0 items-center gap-2.5">
                              <Avatar name={p.supplier} />
                              <span className="min-w-0">
                                <b className="flex items-center gap-1.5 truncate text-[13.5px]">{p.supplier}{p.photo ? <Paperclip className="size-3.5 shrink-0 text-ink-3" aria-label="Bill photo saved" /> : null}</b>
                                <span className="block truncate font-mono text-[11.5px] text-ink-3">{p.gstin || 'Unregistered supplier'}</span>
                              </span>
                            </span>
                          </td>
                          <td className="px-3 py-3">
                            <span className="font-mono text-[12.5px] font-semibold">{p.inv_no}</span>
                            {p.rcm ? <Pill tone="warn" className="ml-2">Reverse charge</Pill> : null}
                          </td>
                          <td className="tnum px-3 py-3 text-right">{P2(p.taxable)}</td>
                          <td className="px-3 py-3 text-right"><span className="tnum block">{P2(taxOf(p))}</span><span className="text-[11.5px] text-ink-3">{taxKind(p)}</span></td>
                          <td className="tnum px-4 py-3 text-right text-[14.5px] font-bold">{P2(p.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="border-t border-line bg-soft/60 text-[13px] font-bold">
                      <tr>
                        <td className="px-4 py-2.5" colSpan={3}>Total · {label}</td>
                        <td className="tnum px-3 py-2.5 text-right">{P2(t.taxable)}</td>
                        <td className="tnum px-3 py-2.5 text-right">{P2(t.cgst + t.sgst + t.igst)}</td>
                        <td className="tnum px-4 py-2.5 text-right">{P2(t.total)}</td>
                      </tr>
                    </tfoot>
                  </table>

                  {/* phone */}
                  <ul className="divide-y divide-line-soft md:hidden">
                    {rows.map(p => (
                      <li key={p.id}>
                        <button onClick={() => edit(p)} className="flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-soft focus-visible:bg-soft">
                          <Avatar name={p.supplier} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline justify-between gap-2">
                              <b className="flex min-w-0 items-center gap-1.5 text-[14px]"><span className="truncate">{p.supplier}</span>{p.photo ? <Paperclip className="size-3.5 shrink-0 text-ink-3" aria-label="Bill photo saved" /> : null}</b>
                              <b className="tnum shrink-0 text-[15px]">{P2(p.total)}</b>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-ink-3">
                              <span className="font-mono font-semibold text-ink-2">{p.inv_no}</span><span>· {dmy(p.date)}</span>
                              {p.rcm ? <Pill tone="warn" className="ml-auto">Reverse charge</Pill> : null}
                            </div>
                            <div className="tnum mt-1 text-[12px] text-ink-2">Taxable {P2(p.taxable)} · {taxKind(p)} {P2(taxOf(p))}</div>
                            <div className="truncate font-mono text-[11.5px] text-ink-3">{p.gstin || 'Unregistered supplier'}</div>
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <Empty icon={<Building2 className="size-6" />} title="No purchases in this period">
                  Tap <b>Add purchase</b> to enter a supplier bill, or pick <b>Full year</b> above.
                </Empty>
              )}
            </Card>
          </>
        );
      })()}
    </>
  );
}
