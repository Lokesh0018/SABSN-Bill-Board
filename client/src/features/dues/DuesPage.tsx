import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, ChevronRight, Clock4, IndianRupee, SearchX, TrendingUp, Users } from 'lucide-react';
import { apiGet } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { Page } from '@/app/layout/AppLayout';
import { Avatar, Card, Chips, Empty, ErrorState, Kpi, KpiSkeleton, ListSkeleton, PageHeader, Pill, SearchInput } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { dmy, plural, prettyPhone, rs } from '@/lib/format';
import type { DuesResponse } from '@/types/api';
import { DueCustomerDialog } from './DueCustomerDialog';

type Customer = DuesResponse['customers'][number];
type Sort = 'big' | 'old' | 'name';
const SORTS: { value: Sort; label: string }[] = [{ value: 'big', label: 'Biggest first' }, { value: 'old', label: 'Oldest first' }, { value: 'name', label: 'A–Z' }];

/** Whole days since a "YYYY-MM-DD" date (0 = today) */
const ageDays = (ymd: string) => {
  const t = Date.parse(ymd + 'T00:00:00');
  if (Number.isNaN(t)) return 0;
  const now = new Date(); now.setHours(0, 0, 0, 0);
  return Math.max(0, Math.round((now.getTime() - t) / 864e5));
};
const ageText = (d: number) => (d === 0 ? 'today' : d === 1 ? '1 day' : `${d} days`);

function Age({ since }: { since: string }) {
  const d = ageDays(since);
  return <Pill tone={d > 60 ? 'danger' : d > 30 ? 'warn' : 'off'}>{ageText(d)}</Pill>;
}

export function DuesPage() {
  const q = useQuery({ queryKey: ['dues'], queryFn: () => apiGet<DuesResponse>('dues') });
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<Sort>('big');
  // seen: the Pay later number on the menu goes away
  useEffect(() => { if (q.data) queryClient.invalidateQueries({ queryKey: ['badges'] }); }, [q.data]);

  const customers = useMemo(() => q.data?.customers || [], [q.data]);
  const list = useMemo(() => {
    const s = search.trim().toLowerCase();
    const found = customers.filter(c => !s || c.name.toLowerCase().includes(s) || c.phone.includes(s));
    return [...found].sort((a, b) => sort === 'big' ? b.due - a.due : sort === 'old' ? a.since.localeCompare(b.since) : a.name.localeCompare(b.name));
  }, [customers, search, sort]);
  const stats = useMemo(() => {
    if (!customers.length) return null;
    const biggest = customers.reduce((m, c) => (c.due > m.due ? c : m));
    const oldest = customers.reduce((m, c) => (c.since < m.since ? c : m));
    const bills = customers.reduce((n, c) => n + c.bills, 0);
    return { biggest, oldest, bills };
  }, [customers]);

  const open = (c: Customer) => openDialog(<DueCustomerDialog id={c.id} shop={q.data?.shop} />);

  return (
    <Page wide>
      <PageHeader title="Pay later" subtitle="Customers who took goods and will pay later. Tap a name to collect money or send a reminder." />

      {q.isPending ? (
        <>
          <KpiSkeleton count={4} />
          <ListSkeleton />
        </>
      ) : q.isError ? <ErrorState message={q.error.message} onRetry={() => q.refetch()} /> : (
        <>
          {/* summary */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi icon={<IndianRupee />} label="Total to collect" value={rs(q.data.total)} tone="soil"
              className="border-soil-400/30 bg-soil-100/40 [&_b]:text-[20px] [&_b]:text-soil-600" />
            <Kpi icon={<Users />} label="Customers owing" value={String(customers.length)} tone="brand"
              sub={stats ? plural(stats.bills, 'bill') : undefined} />
            <Kpi icon={<TrendingUp />} label="Biggest due" value={stats ? rs(stats.biggest.due) : '—'} tone="warn"
              sub={stats?.biggest.name} />
            <Kpi icon={<CalendarClock />} label="Waiting longest" value={stats ? ageText(ageDays(stats.oldest.since)) : '—'} tone="danger"
              sub={stats ? `${stats.oldest.name} · since ${dmy(stats.oldest.since)}` : undefined} />
          </div>

          {/* search + sort */}
          {customers.length > 0 && (
            <Card className="flex flex-col gap-3 p-3 md:flex-row md:items-center">
              <SearchInput className="md:w-[360px] md:shrink-0" placeholder="Search name or mobile…" maxLength={40} aria-label="Search customers"
                value={search} onChange={e => setSearch(e.target.value)} />
              <div className="flex min-w-0 flex-1 items-center gap-2 md:justify-end">
                <span className="hidden text-[12px] font-semibold text-ink-3 sm:inline">Sort</span>
                <Chips options={SORTS} value={sort} onChange={setSort} className="[&>button]:h-11 md:[&>button]:h-8" />
              </div>
            </Card>
          )}

          {/* the customers */}
          <Card className="overflow-hidden">
            {list.length ? (
              <>
                {/* desktop */}
                <table className="hidden w-full text-[13px] md:table">
                  <thead className="bg-soft text-left text-[11px] font-semibold uppercase tracking-wide text-ink-3">
                    <tr>
                      <th className="px-4 py-2.5">Customer</th><th className="px-3 py-2.5">Bills</th><th className="px-3 py-2.5">Owing since</th>
                      <th className="px-3 py-2.5">Waiting</th><th className="px-4 py-2.5 text-right">Owes</th><th className="w-10 px-3 py-2.5"><span className="sr-only">Open</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft">
                    {list.map(c => (
                      <tr key={c.id} onClick={() => open(c)} tabIndex={0} aria-label={`${c.name}, owes ${rs(c.due)}`}
                        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(c); } }}
                        className="group cursor-pointer transition-colors duration-150 hover:bg-soft focus-visible:bg-soft focus-visible:outline-none">
                        <td className="px-4 py-3">
                          <span className="flex min-w-0 items-center gap-2.5">
                            <Avatar name={c.name} />
                            <span className="min-w-0">
                              <b className="block truncate text-[13.5px]">{c.name}</b>
                              <span className="tnum block text-[12px] text-ink-3">{c.phone ? prettyPhone(c.phone) : '—'}</span>
                            </span>
                          </span>
                        </td>
                        <td className="px-3 py-3 text-ink-2">{plural(c.bills, 'bill')}</td>
                        <td className="tnum px-3 py-3 text-ink-2">{dmy(c.since)}</td>
                        <td className="px-3 py-3"><Age since={c.since} /></td>
                        <td className="tnum px-4 py-3 text-right text-[15px] font-bold text-soil-600">{rs(c.due)}</td>
                        <td className="px-3 py-3 text-right"><ChevronRight className="ml-auto size-4 text-ink-3 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {/* phone */}
                <ul className="divide-y divide-line-soft md:hidden">
                  {list.map(c => (
                    <li key={c.id}>
                      <button onClick={() => open(c)} aria-label={`${c.name}, owes ${rs(c.due)}`}
                        className="flex min-h-[64px] w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-soft">
                        <Avatar name={c.name} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <b className="truncate text-[14px]">{c.name}</b>
                            <b className="tnum shrink-0 text-[15px] text-soil-600">{rs(c.due)}</b>
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 text-[12px] text-ink-3">
                            <span className="tnum truncate">{c.phone ? prettyPhone(c.phone) : '—'} · {plural(c.bills, 'bill')}</span>
                            <span className="ml-auto shrink-0"><Age since={c.since} /></span>
                          </div>
                        </div>
                        <ChevronRight className="size-4 shrink-0 text-ink-3" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : customers.length ? (
              <Empty icon={<SearchX className="size-6" />} title={`No one found for "${search.trim()}"`}>Try part of the name or the mobile number.</Empty>
            ) : (
              <Empty icon={<Clock4 className="size-6" />} title="Nobody owes money">
                All paid up. Bills saved with "Pay later" show here until the customer pays.
              </Empty>
            )}
          </Card>
          {list.length > 0 && (
            <p className="text-center text-[12px] text-ink-3">
              Waiting time counts from the oldest unpaid bill. Over 30 days is marked orange, over 60 days red.
            </p>
          )}
        </>
      )}
    </Page>
  );
}
