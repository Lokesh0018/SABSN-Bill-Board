import { useMemo, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Banknote, Clock4, Download, IndianRupee, Pencil, QrCode, Receipt, SearchX, Trash2 } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router';
import { apiGet, download } from '@/api/client';
import { Page } from '@/app/layout/AppLayout';
import { Avatar, Button, Card, Chips, DateRange, Empty, ErrorState, Kpi, KpiSkeleton, ListSkeleton, PageHeader, Pill, SearchInput } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { useIsOwner } from '@/stores/session';
import { useDebounced } from '@/hooks/useDebounced';
import { billNo, payLabel, shortDevice } from '@/lib/bill';
import { daysAgo, dmy, niceDate, plural, prettyPhone, rs, today } from '@/lib/format';
import { notifyError, toast } from '@/lib/notify';
import { cn } from '@/lib/cn';
import type { Bill, BillRow, BillsResponse } from '@/types/api';
import { BillViewDialog } from './BillViewDialog';
import { DeleteBillDialog } from './DeleteBillDialog';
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

/** "Rose ×2" lines of a bill row (separated by U+001F on the server) */
const linesOf = (b: BillRow) => (b.items ? b.items.split('\u001f').filter(Boolean) : []);

/** Bills grouped by day, newest first, with each day's count and total (cancelled bills not counted) */
function byDay(rows: BillRow[]) {
  const days: { date: string; rows: BillRow[]; total: number; count: number }[] = [];
  for (const b of rows) {
    let d = days[days.length - 1];
    if (!d || d.date !== b.date) { d = { date: b.date, rows: [], total: 0, count: 0 }; days.push(d); }
    d.rows.push(b);
    if (b.status === 'ok') { d.total += b.total; d.count += 1; }
  }
  return days;
}

const dayLabel = (ymd: string) => (ymd === today() ? 'Today' : ymd === daysAgo(1) ? 'Yesterday' : niceDate(ymd));

export function BillsPage() {
  const owner = useIsOwner();
  const navigate = useNavigate();
  const [f, setF] = useState(() => (new URLSearchParams(location.search).get('q') ? 'all' : 'today'));
  const [urlParams] = useSearchParams();
  // a search typed in the top bar arrives as ?q= (and widens the period to All so it finds older bills too)
  const urlQ = urlParams.get('q');
  const [search, setSearch] = useState(() => urlQ || '');
  const [seenQ, setSeenQ] = useState(urlQ);
  if (urlQ !== seenQ) { setSeenQ(urlQ); if (urlQ) { setSearch(urlQ); setF('all'); } }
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
  const rows = useMemo(() => list.data?.pages.flatMap(p => p.bills) || [], [list.data]);
  const days = useMemo(() => byDay(rows), [rows]);

  return (
    <Page wide>
      <PageHeader title="Bills" subtitle={owner ? 'Full bill history: search, open, reprint, download' : 'Bills from the last 7 days: search, open, reprint'}
        actions={owner && <Button variant="accent" icon={<Download className="size-4" />} onClick={() => { download('bills/export', params); toast('Excel file downloading…'); }}>Download Excel</Button>} />

      {/* search + period */}
      {/* search + period: fixed height on desktop, so choosing "Pick dates" never resizes it */}
      <Card className="flex flex-col gap-2.5 p-3 lg:h-16 lg:flex-row lg:items-center lg:gap-3 lg:py-0">
        <SearchInput className="lg:min-w-[240px] lg:flex-1" placeholder="Bill number, customer name or phone…" value={search} onChange={e => setSearch(e.target.value)} />
        <Chips options={owner ? OWNER_FILTERS : STAFF_FILTERS} value={f} onChange={setF} className="min-w-0 lg:shrink-0" />
        {f === 'range' && <DateRange from={from} to={to} max={today()} onFrom={setFrom} onTo={setTo} className="animate-[fade_.15s_ease-out]" />}
      </Card>

      {/* summary */}
      {list.isPending ? <KpiSkeleton count={5} className="md:grid-cols-5" /> : s && (s.total === null ? (
        <div className="grid grid-cols-2 gap-3 sm:max-w-md">
          <Kpi icon={<Receipt />} label="Bills · last 7 days" value={String(s.bills)} tone="brand" />
          {!!s.later && <Kpi icon={<Clock4 />} label="Pay later" value={rs(s.later)} tone="soil" />}
        </div>
      ) : (
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Kpi icon={<Receipt />} label="Bills" value={String(s.bills)} tone="brand" sub={s.cancelled ? `${s.cancelled} cancelled, not counted` : undefined} />
            <Kpi icon={<IndianRupee />} label="Total sales" value={rs(s.total)} tone="brand" strong />
            <Kpi icon={<Banknote />} label="Cash" value={rs(s.cash)} tone="ok" />
            <Kpi icon={<QrCode />} label="UPI" value={rs(s.upi)} tone="info" />
            <Kpi icon={<Clock4 />} label="Pay later" value={rs(s.later || 0)} tone="soil" />
          </div>
          <Split cash={s.cash} upi={s.upi} later={s.later || 0} />
        </div>
      ))}

      {c && (
        <Card className="flex flex-wrap items-center gap-x-6 gap-y-2 border-leaf-500/30 bg-leaf-500/5 px-4 py-3 text-[13px]">
          <span className="flex items-center gap-2.5">
            <Avatar name={c.name} />
            <span><b className="block text-[14px]">{c.name}</b><span className="tnum text-ink-3">{prettyPhone(c.phone)}</span></span>
          </span>
          <span><b>{c.bills}</b> bills since {dmy(c.since)}</span>
          <span>Bought in all <b className="tnum">{rs(c.total)}</b></span>
        </Card>
      )}

      {/* the bills */}
      {list.isPending ? <ListSkeleton /> : list.isError ? <ErrorState message={list.error.message} onRetry={() => list.refetch()} /> : (
        <Card className="overflow-hidden">
          {rows.length ? (
            <>
              {/* desktop */}
              <table className="hidden w-full text-[13px] md:table">
                <thead className="sticky top-0 z-10 bg-soft text-left text-[11px] font-semibold uppercase tracking-wide text-ink-3">
                  <tr>
                    <th className="px-4 py-2.5">Bill</th><th className="px-3 py-2.5">Customer</th><th className="px-3 py-2.5">Products</th>
                    <th className="px-3 py-2.5">Paid by</th><th className="px-4 py-2.5 text-right">Total</th><th className={cn('px-3 py-2.5', owner ? 'w-36' : 'w-14')}><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                {days.map(d => (
                  <tbody key={d.date} className="divide-y divide-line-soft">
                    <tr className="bg-leaf-500/5">
                      <td colSpan={6} className="px-4 py-2">
                        <DayHead date={d.date} count={d.count} total={d.total} showTotal={owner} />
                      </td>
                    </tr>
                    {d.rows.map(b => {
                      const off = b.status === 'cancelled';
                      return (
                        <tr key={b.id} onClick={() => openBill(b.id)} tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') openBill(b.id); }}
                          className={cn('group cursor-pointer transition-colors duration-150 hover:bg-soft focus-visible:bg-soft focus-visible:outline-none', off && 'opacity-60')}>
                          <td className="px-4 py-3 align-middle">
                            <SlNo b={b} />
                            <span className="mt-1 block text-[11.5px] text-ink-3" title={b.device ? shortDevice(b.device) : undefined}>{b.time}</span>
                          </td>
                          <td className="px-3 py-3"><Who name={b.name} phone={b.phone} /></td>
                          <td className="max-w-[340px] px-3 py-3"><Lines b={b} /></td>
                          <td className="px-3 py-3"><BillPill b={b} /></td>
                          <td className={cn('tnum px-4 py-3 text-right text-[15px] font-bold', off && 'text-ink-3 line-through')}>{rs(b.total)}</td>
                          <td className="px-3 py-2" onClick={e => e.stopPropagation()}>
                            <div className="flex items-center justify-end gap-1">
                              {owner && !off && <RowAction label={`Edit ${billNo(b)}`} onClick={() => navigate(`/bill?edit=${b.id}`)}><Pencil /></RowAction>}
                              {owner && <RowAction danger label={`Delete ${billNo(b)}`} onClick={() => openDialog(<DeleteBillDialog bill={b} />)}><Trash2 /></RowAction>}
                              <PrintBillButton id={b.id} label={billNo(b)} />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                ))}
              </table>

              {/* phone */}
              <div className="md:hidden">
                {days.map(d => (
                  <section key={d.date}>
                    <div className="sticky top-0 z-10 border-b border-line-soft bg-[color-mix(in_srgb,var(--color-surface)_92%,transparent)] px-4 py-2 backdrop-blur">
                      <DayHead date={d.date} count={d.count} total={d.total} showTotal={owner} />
                    </div>
                    <ul className="divide-y divide-line-soft">
                      {d.rows.map(b => {
                        const off = b.status === 'cancelled';
                        return (
                          <li key={b.id} className={cn('flex items-center gap-1 pr-2', off && 'opacity-60')}>
                            <button onClick={() => openBill(b.id)} className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 px-4 py-3 text-left">
                              <Avatar name={b.name} />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-baseline justify-between gap-2">
                                  <b className="truncate text-[14px]">{b.name}</b>
                                  <b className={cn('tnum shrink-0 text-[15px]', off && 'text-ink-3 line-through')}>{rs(b.total)}</b>
                                </div>
                                <div className="mt-0.5 flex items-center gap-2 text-[12px] text-ink-3">
                                  <span className="font-mono font-bold text-ink">{billNo(b)}</span><span>· {b.time}</span>
                                  <span className="ml-auto"><BillPill b={b} /></span>
                                </div>
                                <div className="mt-1 truncate text-[12px] text-ink-2">{summaryText(b)}</div>
                              </div>
                            </button>
                            <PrintBillButton id={b.id} label={billNo(b)} />
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))}
              </div>
            </>
          ) : q ? (
            <Empty icon={<SearchX className="size-6" />} title={`Nothing found for "${q}"`}>Try the Sl. No., part of the name or the phone number, or pick "All".</Empty>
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

/* ---------------- pieces ---------------- */

/** How the money came in: Cash / UPI / Pay later as one bar */
function Split({ cash, upi, later }: { cash: number; upi: number; later: number }) {
  const all = cash + upi + later;
  if (all <= 0) return null;
  const parts = [
    { label: 'Cash', v: cash, cls: 'bg-ok' },
    { label: 'UPI', v: upi, cls: 'bg-info' },
    { label: 'Pay later', v: later, cls: 'bg-later' },
  ].filter(p => p.v > 0);
  return (
    <div className="card flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">How it was paid</span>
      <div className="flex h-2.5 flex-1 overflow-hidden rounded-full bg-line-soft" role="img"
        aria-label={parts.map(p => `${p.label} ${Math.round((p.v / all) * 100)}%`).join(', ')}>
        {parts.map(p => <span key={p.label} className={cn('h-full', p.cls)} style={{ width: `${(p.v / all) * 100}%` }} />)}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-2">
        {parts.map(p => (
          <span key={p.label} className="flex items-center gap-1.5">
            <i className={cn('size-2.5 rounded-full', p.cls)} />{p.label} <b className="tnum">{Math.round((p.v / all) * 100)}%</b>
          </span>
        ))}
      </div>
    </div>
  );
}

function DayHead({ date, count, total, showTotal }: { date: string; count: number; total: number; showTotal: boolean }) {
  return (
    <div className="flex items-center gap-2 text-[12px]">
      <b className="text-[12.5px] text-brand-800">{dayLabel(date)}</b>
      {date === today() || date === daysAgo(1) ? <span className="text-ink-3">{niceDate(date)}</span> : null}
      <span className="ml-auto text-ink-3">{plural(count, 'bill')}</span>
      {showTotal && <b className="tnum text-ink-2">{rs(total)}</b>}
    </div>
  );
}

function SlNo({ b }: { b: BillRow }) {
  return <span className="inline-block rounded-full bg-[#F5F7F3] px-2.5 py-0.5 font-mono text-[12.5px] font-bold tracking-tight text-ink ring-1 ring-line-soft">{billNo(b)}</span>;
}

function Who({ name, phone }: { name: string; phone: string }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <Avatar name={name} />
      <span className="min-w-0">
        <b className="block truncate text-[13.5px]">{name}</b>
        <span className="tnum block text-[12px] text-ink-3">{phone ? prettyPhone(phone) : '—'}</span>
      </span>
    </span>
  );
}

/** "3 products" + the first two names + "+n more" */
function Lines({ b }: { b: BillRow }) {
  const lines = linesOf(b);
  const shown = lines.slice(0, 2);
  const more = lines.length - shown.length;
  return (
    <div className="min-w-0">
      <span className="text-[11.5px] font-semibold text-ink-3">{plural(lines.length, 'product')} · {plural(b.pieces, 'pc')}</span>
      <div className="flex min-w-0 flex-wrap gap-1 pt-0.5" title={lines.join('\n')}>
        {shown.map((l, i) => <span key={i} className="max-w-[220px] truncate rounded-md bg-line-soft px-1.5 py-px text-[12px] text-ink-2">{l}</span>)}
        {more > 0 && <span className="rounded-md bg-brand-700/10 px-1.5 py-px text-[12px] font-semibold text-brand-700">+{more} more</span>}
      </div>
    </div>
  );
}

const summaryText = (b: BillRow) => {
  const lines = linesOf(b);
  return lines.length ? `${lines[0]}${lines.length > 1 ? ` +${lines.length - 1} more` : ''}` : plural(b.pieces, 'pc');
};

/** Small icon button in a bill row (edit / delete); always visible so it works on touch screens too */
function RowAction({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick}
      className={cn('grid size-9 cursor-pointer place-items-center rounded-lg text-ink-3 transition-colors duration-150 [&>svg]:size-4',
        danger ? 'hover:bg-danger-soft hover:text-danger' : 'hover:bg-line-soft hover:text-ink')}>
      {children}
    </button>
  );
}
