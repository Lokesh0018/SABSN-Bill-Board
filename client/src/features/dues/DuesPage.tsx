import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, ChevronRight, Clock4, HandCoins, MessageCircle, SearchX, TrendingUp } from 'lucide-react';
import { apiGet } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { Page } from '@/app/layout/AppLayout';
import { Avatar, Card, Chips, Empty, ErrorState, KpiSkeleton, ListSkeleton, PageHeader, SearchInput, Segmented } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { useSettings } from '@/stores/session';
import { dmy, plural, prettyPhone, rs } from '@/lib/format';
import { waNumber } from '@/lib/phone';
import { cn } from '@/lib/cn';
import type { DuesResponse } from '@/types/api';
import { DueCustomerDialog } from './DueCustomerDialog';

type Customer = DuesResponse['customers'][number];
type Sort = 'big' | 'old' | 'name';
type Age = 'all' | '30' | '60';
const SORTS: { value: Sort; label: string }[] = [{ value: 'big', label: 'Biggest' }, { value: 'old', label: 'Oldest' }, { value: 'name', label: 'A–Z' }];

/** Whole days since a "YYYY-MM-DD" date (0 = today) */
const ageDays = (ymd: string) => {
  const t = Date.parse(ymd + 'T00:00:00');
  if (Number.isNaN(t)) return 0;
  const now = new Date(); now.setHours(0, 0, 0, 0);
  return Math.max(0, Math.round((now.getTime() - t) / 864e5));
};
const ageText = (d: number) => (d === 0 ? 'today' : d === 1 ? '1 day' : `${d} days`);

/** Age bands: up to 30 days = fine, 31–60 = chase, over 60 = late */
const band = (d: number) => (d > 60 ? 'late' : d > 30 ? 'chase' : 'fine');
const BAND = {
  fine: { label: 'Up to 30 days', bar: 'bg-ok', dot: 'bg-ok', pill: 'bg-ok-soft text-ok', edge: 'before:bg-ok/60' },
  chase: { label: '31–60 days', bar: 'bg-warn', dot: 'bg-warn', pill: 'bg-warn-soft text-warn', edge: 'before:bg-warn' },
  late: { label: 'Over 60 days', bar: 'bg-danger', dot: 'bg-danger', pill: 'bg-danger-soft text-danger', edge: 'before:bg-danger' },
} as const;

function AgePill({ since }: { since: string }) {
  const d = ageDays(since);
  return <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11.5px] font-bold whitespace-nowrap', BAND[band(d)].pill)}>
    <Clock4 className="size-3" aria-hidden />{ageText(d)}
  </span>;
}

/** WhatsApp reminder for one customer (opens the chat with the message typed in) */
function remind(c: Customer, shop: string) {
  const msg = `Namaste ${c.name}, this is a reminder from ${shop}. Your pending amount is ${rs(c.due)} (${plural(c.bills, 'bill')}). Please pay at your convenience. Thank you!`;
  window.open(`https://wa.me/${waNumber(c.phone)}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
}

export function DuesPage() {
  const q = useQuery({ queryKey: ['dues'], queryFn: () => apiGet<DuesResponse>('dues') });
  const settings = useSettings();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<Sort>('big');
  const [age, setAge] = useState<Age>('all');
  // seen: the Pay later number on the menu goes away
  useEffect(() => { if (q.data) queryClient.invalidateQueries({ queryKey: ['badges'] }); }, [q.data]);

  const shop = q.data?.shop || settings.shop_name;
  const customers = useMemo(() => q.data?.customers || [], [q.data]);
  const stats = useMemo(() => {
    if (!customers.length) return null;
    const biggest = customers.reduce((m, c) => (c.due > m.due ? c : m));
    const oldest = customers.reduce((m, c) => (c.since < m.since ? c : m));
    const bills = customers.reduce((n, c) => n + c.bills, 0);
    const bands = { fine: 0, chase: 0, late: 0 };
    const counts = { fine: 0, chase: 0, late: 0 };
    for (const c of customers) { const b = band(ageDays(c.since)); bands[b] += c.due; counts[b] += 1; }
    return { biggest, oldest, bills, bands, counts };
  }, [customers]);

  const list = useMemo(() => {
    const s = search.trim().toLowerCase();
    const min = age === '60' ? 61 : age === '30' ? 31 : 0;
    const found = customers.filter(c => (!s || c.name.toLowerCase().includes(s) || c.phone.includes(s)) && ageDays(c.since) >= min);
    return [...found].sort((a, b) => sort === 'big' ? b.due - a.due : sort === 'old' ? a.since.localeCompare(b.since) : a.name.localeCompare(b.name));
  }, [customers, search, sort, age]);
  const shownTotal = list.reduce((t, c) => t + c.due, 0);
  const top = Math.max(1, ...customers.map(c => c.due));

  const open = (c: Customer) => openDialog(<DueCustomerDialog id={c.id} shop={q.data?.shop} />);
  const AGES: { value: Age; label: string }[] = [
    { value: 'all', label: `All${stats ? ` · ${customers.length}` : ''}` },
    { value: '30', label: `Over 30 days${stats ? ` · ${stats.counts.chase + stats.counts.late}` : ''}` },
    { value: '60', label: `Over 60 days${stats ? ` · ${stats.counts.late}` : ''}` },
  ];

  return (
    <Page wide>
      <PageHeader title="Pay later" subtitle="Who owes you money. Collect a payment or send a WhatsApp reminder from any row." />

      {q.isPending ? (
        <>
          <KpiSkeleton count={3} className="md:grid-cols-3" />
          <ListSkeleton />
        </>
      ) : q.isError ? <ErrorState message={q.error.message} onRetry={() => q.refetch()} /> : (
        <>
          {/* summary */}
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <div className="card overflow-hidden border-soil-400/30 bg-gradient-to-br from-soil-100/80 to-surface p-4">
              <div className="flex items-start gap-3">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-soil-600 text-white" aria-hidden><HandCoins className="size-5" /></span>
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-soil-600">Total to collect</div>
                  <b className="tnum block text-[28px] leading-tight text-soil-600">{rs(q.data.total)}</b>
                  <span className="text-[12.5px] text-ink-2">{plural(customers.length, 'customer')} · {plural(stats?.bills || 0, 'unpaid bill')}</span>
                </div>
              </div>
              {stats && q.data.total > 0 && (
                <div className="mt-4">
                  <div className="flex h-2.5 overflow-hidden rounded-full bg-line-soft" role="img"
                    aria-label={(['fine', 'chase', 'late'] as const).map(k => `${BAND[k].label}: ${rs(stats.bands[k])}`).join(', ')}>
                    {(['fine', 'chase', 'late'] as const).map(k => stats.bands[k] > 0 &&
                      <span key={k} className={BAND[k].bar} style={{ width: `${(stats.bands[k] / q.data.total) * 100}%` }} />)}
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {(['fine', 'chase', 'late'] as const).map(k => (
                      <div key={k} className="min-w-0">
                        <span className="flex items-center gap-1.5 text-[11.5px] text-ink-3"><i className={cn('size-2 shrink-0 rounded-full', BAND[k].dot)} />{BAND[k].label}</span>
                        <b className="tnum block truncate text-[13.5px]">{rs(stats.bands[k])}</b>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <Spotlight icon={<TrendingUp />} tone="bg-warn/10 text-warn" label="Biggest due" c={stats?.biggest} onOpen={open}
              value={stats ? rs(stats.biggest.due) : '—'} line={stats ? `${stats.biggest.name} · ${plural(stats.biggest.bills, 'bill')}` : 'Nobody'} />
            <Spotlight icon={<CalendarClock />} tone="bg-danger/10 text-danger" label="Waiting longest" c={stats?.oldest} onOpen={open}
              value={stats ? ageText(ageDays(stats.oldest.since)) : '—'} line={stats ? `${stats.oldest.name} · since ${dmy(stats.oldest.since)}` : 'Nobody'} />
          </div>

          {/* search + filters */}
          {customers.length > 0 && (
            <Card className="flex flex-col gap-3 p-3 lg:flex-row lg:items-center">
              <SearchInput className="lg:w-[320px] lg:shrink-0" placeholder="Search name or mobile…" maxLength={40} aria-label="Search customers"
                value={search} onChange={e => setSearch(e.target.value)} />
              <Chips options={AGES} value={age} onChange={setAge} className="min-w-0 flex-1" />
              <div className="flex items-center gap-2">
                <span className="text-[12px] font-semibold text-ink-3">Sort</span>
                <Segmented size="sm" value={sort} onChange={setSort} options={SORTS} className="w-56" />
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
                      <th className="py-2.5 pl-5 pr-3">Customer</th>
                      <th className="px-3 py-2.5">Unpaid bills</th>
                      <th className="px-3 py-2.5">Owing since</th>
                      <th className="px-3 py-2.5 text-right">Owes</th>
                      <th className="w-56 px-4 py-2.5 text-right"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft">
                    {list.map(c => {
                      const d = ageDays(c.since);
                      return (
                        <tr key={c.id} onClick={() => open(c)} tabIndex={0} aria-label={`${c.name}, owes ${rs(c.due)}, waiting ${ageText(d)}`}
                          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(c); } }}
                          className="group cursor-pointer transition-colors duration-150 hover:bg-soft focus-visible:bg-soft focus-visible:outline-none">
                          {/* the coloured age edge sits inside the first cell (a ::before on <tr> would become an extra table cell) */}
                          <td className={cn('relative py-3 pl-5 pr-3 before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-r-full', BAND[band(d)].edge)}>
                            <span className="flex min-w-0 items-center gap-3">
                              <Avatar name={c.name} />
                              <span className="min-w-0">
                                <b className="block truncate text-[14px]">{c.name}</b>
                                <span className="tnum block text-[12px] text-ink-3">{c.phone ? prettyPhone(c.phone) : '—'}</span>
                              </span>
                            </span>
                          </td>
                          <td className="px-3 py-3">
                            <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-lg bg-line-soft px-2 text-[12.5px] font-bold text-ink-2">{c.bills}</span>
                          </td>
                          <td className="px-3 py-3">
                            <span className="flex items-center gap-2">
                              <span className="tnum text-ink-2">{dmy(c.since)}</span>
                              <AgePill since={c.since} />
                            </span>
                          </td>
                          <td className="px-3 py-3 text-right">
                            <b className="tnum block text-[15px] text-soil-600">{rs(c.due)}</b>
                            <span className="ml-auto mt-1 block h-1.5 w-28 overflow-hidden rounded-full bg-line-soft" aria-hidden>
                              <span className="block h-full rounded-full bg-soil-400" style={{ width: `${Math.max(4, (c.due / top) * 100)}%` }} />
                            </span>
                          </td>
                          <td className="px-4 py-3" onClick={e => e.stopPropagation()}>
                            <span className="flex items-center justify-end gap-2">
                              {c.phone && (
                                <button type="button" onClick={() => remind(c, shop)} aria-label={`Send WhatsApp reminder to ${c.name}`} title="WhatsApp reminder"
                                  className="grid size-9 cursor-pointer place-items-center rounded-lg border border-line text-[#1FA855] transition-colors duration-150 hover:bg-[#1FA855]/10">
                                  <MessageCircle className="size-4" />
                                </button>
                              )}
                              <button type="button" onClick={() => open(c)}
                                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-brand-700 px-3 text-[12.5px] font-semibold text-white transition-colors duration-150 hover:bg-brand-800">
                                <HandCoins className="size-4" aria-hidden />Collect
                              </button>
                              <ChevronRight className="size-4 text-ink-3 transition-colors group-hover:text-ink" aria-hidden />
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-line bg-soft">
                      <td className="py-3 pl-5 pr-3 text-[12px] font-semibold text-ink-3" colSpan={3}>
                        {list.length === customers.length ? `All ${plural(list.length, 'customer')}` : `${plural(list.length, 'customer')} shown of ${customers.length}`}
                      </td>
                      <td className="tnum px-3 py-3 text-right text-[15px] font-extrabold text-soil-600">{rs(shownTotal)}</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>

                {/* phone */}
                <ul className="divide-y divide-line-soft md:hidden">
                  {list.map(c => {
                    const d = ageDays(c.since);
                    return (
                      <li key={c.id} className={cn('relative before:absolute before:inset-y-3 before:left-0 before:w-1 before:rounded-r-full', BAND[band(d)].edge)}>
                        <button onClick={() => open(c)} aria-label={`${c.name}, owes ${rs(c.due)}`}
                          className="flex w-full cursor-pointer items-center gap-3 px-4 pb-2 pt-3 text-left">
                          <Avatar name={c.name} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline justify-between gap-2">
                              <b className="truncate text-[14.5px]">{c.name}</b>
                              <b className="tnum shrink-0 text-[16px] text-soil-600">{rs(c.due)}</b>
                            </div>
                            <div className="mt-0.5 flex items-center gap-2 text-[12px] text-ink-3">
                              <span className="tnum truncate">{c.phone ? prettyPhone(c.phone) : '—'} · {plural(c.bills, 'bill')}</span>
                              <span className="ml-auto shrink-0"><AgePill since={c.since} /></span>
                            </div>
                          </div>
                        </button>
                        <div className="flex gap-2 px-4 pb-3 pl-16">
                          {c.phone && (
                            <button type="button" onClick={() => remind(c, shop)}
                              className="inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-line text-[13px] font-semibold text-[#1FA855] active:bg-[#1FA855]/10">
                              <MessageCircle className="size-4" aria-hidden />Remind
                            </button>
                          )}
                          <button type="button" onClick={() => open(c)}
                            className="inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-brand-700 text-[13px] font-semibold text-white active:bg-brand-800">
                            <HandCoins className="size-4" aria-hidden />Collect
                          </button>
                        </div>
                      </li>
                    );
                  })}
                  <li className="flex items-center justify-between bg-soft px-4 py-3 text-[12.5px]">
                    <span className="font-semibold text-ink-3">{plural(list.length, 'customer')}</span>
                    <b className="tnum text-[15px] text-soil-600">{rs(shownTotal)}</b>
                  </li>
                </ul>
              </>
            ) : customers.length ? (
              <Empty icon={<SearchX className="size-6" />} title={search.trim() ? `No one found for "${search.trim()}"` : 'No one in this group'}>
                {search.trim() ? 'Try part of the name or the mobile number.' : 'Pick "All" to see everyone who owes money.'}
              </Empty>
            ) : (
              <Empty icon={<Clock4 className="size-6" />} title="Nobody owes money">
                All paid up. Bills saved with "Pay later" show here until the customer pays.
              </Empty>
            )}
          </Card>
          {list.length > 0 && (
            <p className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[12px] text-ink-3">
              <span>Waiting time counts from the oldest unpaid bill:</span>
              {(['fine', 'chase', 'late'] as const).map(k => <span key={k} className="flex items-center gap-1.5"><i className={cn('size-2 rounded-full', BAND[k].dot)} />{BAND[k].label}</span>)}
            </p>
          )}
        </>
      )}
    </Page>
  );
}

/** Small card that points at one customer (biggest due / waiting longest); tap to open them */
function Spotlight({ icon, tone, label, value, line, c, onOpen }: {
  icon: ReactNode; tone: string; label: string; value: string; line: string; c?: Customer; onOpen: (c: Customer) => void;
}) {
  return (
    <button type="button" disabled={!c} onClick={() => c && onOpen(c)}
      className="card flex cursor-pointer items-center gap-3 p-4 text-left transition-colors duration-150 hover:bg-soft disabled:cursor-default disabled:hover:bg-surface">
      <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl [&>svg]:size-5', tone)} aria-hidden>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] font-semibold uppercase tracking-wide text-ink-3">{label}</span>
        <b className="tnum block truncate text-[18px] leading-tight">{value}</b>
        <span className="block truncate text-[12px] text-ink-3">{line}</span>
      </span>
      {c && <ChevronRight className="size-4 shrink-0 text-ink-3" aria-hidden />}
    </button>
  );
}
