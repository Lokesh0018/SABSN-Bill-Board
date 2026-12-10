import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Download, Receipt } from 'lucide-react';
import { apiGet, download } from '@/api/client';
import { Page } from '@/app/layout/AppLayout';
import { Button, Card, Chips, Empty, ErrorState, PageHeader, PageLoader, Pill, SearchInput } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { useIsOwner } from '@/stores/session';
import { useDebounced } from '@/hooks/useDebounced';
import { billNo, payLabel, shortDevice } from '@/lib/bill';
import { daysAgo, dmy, rs, today } from '@/lib/format';
import { notifyError, toast } from '@/lib/notify';
import type { Bill, BillRow, BillsResponse } from '@/types/api';
import { BillViewDialog } from './BillViewDialog';
import { PrintBillButton } from '@/features/print/PrintBillButton';

const PAGE = 200;
const OWNER_FILTERS = [{ value: 'today', label: 'Today' }, { value: 'month', label: 'This month' }, { value: 'last', label: 'Last month' }, { value: 'all', label: 'All' }, { value: 'range', label: 'Pick dates' }];
const STAFF_FILTERS = [{ value: 'today', label: 'Today' }, { value: 'all', label: 'Last 7 days' }];

export function BillPill({ b }: { b: Pick<BillRow, 'status' | 'kind' | 'paid_by'> }) {
  if (b.status === 'cancelled') return <Pill tone="cancelled">Cancelled</Pill>;
  return <Pill tone={b.paid_by === 'Cash' ? 'cash' : b.paid_by === 'Later' ? 'later' : 'upi'}>{payLabel(b.paid_by)}</Pill>;
}

export async function openBill(id: number) {
  try { const d = await apiGet<{ bill: Bill }>('bills/get', { id }); openDialog(<BillViewDialog bill={d.bill} />); }
  catch (e) { notifyError(e); }
}

export function BillsPage() {
  const owner = useIsOwner();
  const [f, setF] = useState('today');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState(daysAgo(30));
  const [to, setTo] = useState(today());
  const q = useDebounced(search.trim(), 300);
  const params = { f, q, ...(f === 'range' ? { from, to } : {}) };

  const list = useInfiniteQuery({
    queryKey: ['bills', params],
    queryFn: ({ pageParam }) => apiGet<BillsResponse>('bills', { ...params, page: pageParam }),
    initialPageParam: 1,
    getNextPageParam: (last, all) => (last.bills.length < PAGE ? undefined : all.length + 1),
  });
  const first = list.data?.pages[0];
  const s = first?.summary;
  const c = first?.customer;
  const rows = list.data?.pages.flatMap(p => p.bills) || [];

  return (
    <Page wide>
      <PageHeader title="Bills" subtitle={owner ? 'Full bill history: search, open, reprint, download' : 'Bills from the last 7 days: search, open, reprint'}
        actions={owner && <Button variant="accent" icon={<Download className="size-4" />} onClick={() => { download('bills/export', params); toast('Excel file downloading…'); }}>Download Excel</Button>} />
      <SearchInput placeholder="Bill number, customer name or phone…" value={search} onChange={e => setSearch(e.target.value)} />
      <div className="flex flex-wrap items-center gap-3">
        <Chips options={owner ? OWNER_FILTERS : STAFF_FILTERS} value={f} onChange={setF} />
        {f === 'range' && (
          <div className="flex items-center gap-2 text-[13px] text-ink-2">
            From <input type="date" className="input h-9 w-auto" value={from} max={to} onChange={e => setFrom(e.target.value)} />
            To <input type="date" className="input h-9 w-auto" value={to} min={from} max={today()} onChange={e => setTo(e.target.value)} />
          </div>
        )}
      </div>

      {s && (
        <div className="flex flex-wrap gap-2">
          {s.total === null ? (
            <>
              <SumChip label="Bills · last 7 days" value={String(s.bills)} />
              {!!s.later && <SumChip label="Pay later" value={rs(s.later)} tone="text-soil-600" />}
            </>
          ) : (
            <>
              <SumChip label="Bills" value={String(s.bills)} />
              <SumChip label="Total" value={rs(s.total)} tone="text-brand-700" />
              <SumChip label="Cash" value={rs(s.cash)} tone="text-ok" />
              <SumChip label="UPI" value={rs(s.upi)} tone="text-info" />
              {!!s.cancelled && <SumChip label="Cancelled (not counted)" value={String(s.cancelled)} tone="text-danger" />}
            </>
          )}
        </div>
      )}
      {c && (
        <Card className="flex flex-wrap gap-x-6 gap-y-1 border-leaf-200 bg-leaf-50 px-4 py-3 text-[13px]">
          <span>Customer: <b>{c.name}</b> · {c.phone}</span>
          <span><b>{c.bills}</b> bills since {dmy(c.since)}</span>
          <span>Total bought <b>{rs(c.total)}</b></span>
        </Card>
      )}

      {list.isPending ? <PageLoader /> : list.isError ? <ErrorState message={list.error.message} onRetry={() => list.refetch()} /> : (
        <Card className="overflow-hidden">
          {rows.length ? (
            <>
              <table className="hidden w-full text-[13px] md:table">
                <thead className="bg-soft text-left text-[11px] uppercase tracking-wide text-ink-3">
                  <tr><th className="px-4 py-2.5">Sl. No.</th><th className="px-3 py-2.5">Date</th><th className="px-3 py-2.5">Customer</th><th className="px-3 py-2.5">Items</th><th className="px-3 py-2.5">Paid by</th><th className="px-4 py-2.5 text-right">Total</th><th className="w-16 px-3 py-2.5"><span className="sr-only">Print</span></th></tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {rows.map(b => (
                    <tr key={b.id} onClick={() => openBill(b.id)} className="cursor-pointer hover:bg-soft">
                      <td className="px-4 py-3"><b className="text-[14px] text-[#B42318]">{billNo(b)}</b></td>
                      <td className="px-3 py-3 whitespace-nowrap">{dmy(b.date)}<br /><small className="text-ink-3">{b.time}{b.device ? ' · ' + shortDevice(b.device) : ''}</small></td>
                      <td className="px-3 py-3"><b>{b.name}</b><br /><small className="text-ink-3">{b.phone}</small></td>
                      <td className="max-w-[280px] truncate px-3 py-3 text-ink-2">{b.items}</td>
                      <td className="px-3 py-3"><BillPill b={b} /></td>
                      <td className="tnum px-4 py-3 text-right text-[14px] font-bold">{rs(b.total)}</td>
                      <td className="px-3 py-2 text-right"><PrintBillButton id={b.id} label={billNo(b)} className="ml-auto" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ul className="divide-y divide-line-soft md:hidden">
                {rows.map(b => (
                  <li key={b.id} className="flex items-center gap-2 pr-3">
                    <button onClick={() => openBill(b.id)} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2"><b className="text-[#B42318]">{billNo(b)}</b><b className="truncate">{b.name}</b></div>
                        <small className="text-ink-3">{dmy(b.date)} {b.time} · {b.phone}</small>
                      </div>
                      <div className="flex flex-col items-end gap-1"><b className="tnum">{rs(b.total)}</b><BillPill b={b} /></div>
                    </button>
                    <PrintBillButton id={b.id} label={billNo(b)} />
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <Empty icon={<Receipt className="size-6" />} title={f === 'today' ? 'No bills today yet' : 'No bills found'}>
              {f === 'today' ? 'Tap "This month" or "All" to see older bills.' : undefined}
            </Empty>
          )}
        </Card>
      )}
      {list.hasNextPage && <Button className="self-center" loading={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>Show more bills</Button>}
    </Page>
  );
}

function SumChip({ label, value, tone = '' }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface px-3.5 py-2">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">{label}</div>
      <b className={`tnum text-[15px] ${tone}`}>{value}</b>
    </div>
  );
}
