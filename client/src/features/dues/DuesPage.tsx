import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, CalendarClock, ChevronRight, Clock4, HandCoins, MessageCircle, RefreshCw, Search, SearchX, TrendingUp } from 'lucide-react';
import { apiGet } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { Avatar, Empty, ErrorState } from '@/components/ui';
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

/** Band colours on the dark total card */
const ON_DARK = { fine: '#8FD3A8', chase: '#F2C14E', late: '#FF8A7A' } as const;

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
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5 px-4 py-5 md:px-7 md:py-7">
      {/* header (dashboard style) */}
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-[30px] font-bold leading-tight tracking-tight text-ink md:text-[38px]">Pay later</h1>
          <p className="mt-1 text-[14px] text-ink-3">Who owes you money. Collect a payment or send a WhatsApp reminder from any row.</p>
        </div>
        <button type="button" onClick={() => q.refetch()} aria-label="Refresh" title="Refresh"
          className="grid size-12 cursor-pointer place-items-center rounded-full border border-line bg-white text-ink-2 transition-colors duration-150 hover:text-ink">
          <RefreshCw className={cn('size-[18px]', q.isFetching && 'animate-spin motion-reduce:animate-none')} aria-hidden />
        </button>
      </div>

      {q.isPending ? (
        <>
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)]">{[0, 1, 2].map(i => <div key={i} className="h-[170px] animate-pulse rounded-[24px] bg-white motion-reduce:animate-none" />)}</div>
          <div className="h-[320px] animate-pulse rounded-[24px] bg-white motion-reduce:animate-none" />
        </>
      ) : q.isError ? <ErrorState message={q.error.message} onRetry={() => q.refetch()} /> : (
        <>
          {/* summary */}
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <section aria-label="Total to collect" className="relative overflow-hidden rounded-[24px] bg-[radial-gradient(120%_90%_at_100%_0%,#1F7A4D_0%,#0B3F2B_60%,#06281B_100%)] p-5 text-white shadow-[0_14px_30px_rgba(11,63,43,.25)] md:p-6">
              <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full opacity-20" viewBox="0 0 400 200" preserveAspectRatio="none" fill="none" stroke="#8FD3A8" strokeWidth=".8">
                {Array.from({ length: 8 }, (_, i) => <path key={i} d={`M -20 ${120 + i * 10} C 120 ${70 + i * 12}, 240 ${190 - i * 6}, 420 ${80 + i * 12}`} />)}
              </svg>
              <div className="relative flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold text-white/85">Total to collect</div>
                  <b className="tnum mt-2 block text-[34px] font-bold leading-tight tracking-tight md:text-[40px]">{rs(q.data.total)}</b>
                  <span className="text-[12.5px] text-white/70">{plural(customers.length, 'customer')} · {plural(stats?.bills || 0, 'unpaid bill')}</span>
                </div>
                <span className="grid size-11 shrink-0 place-items-center rounded-full bg-white/15" aria-hidden><HandCoins className="size-5" /></span>
              </div>
              {stats && q.data.total > 0 && (
                <div className="relative mt-5">
                  <div className="flex h-3 gap-[3px] overflow-hidden rounded-full bg-white/10" role="img"
                    aria-label={(['fine', 'chase', 'late'] as const).map(k => `${BAND[k].label}: ${rs(stats.bands[k])}`).join(', ')}>
                    {(['fine', 'chase', 'late'] as const).map(k => stats.bands[k] > 0 &&
                      <span key={k} className="rounded-full" style={{ width: `${(stats.bands[k] / q.data.total) * 100}%`, background: ON_DARK[k] }} />)}
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    {(['fine', 'chase', 'late'] as const).map(k => (
                      <div key={k} className="min-w-0">
                        <span className="flex items-center gap-1.5 text-[11.5px] text-white/70"><i className="size-2 shrink-0 rounded-full" style={{ background: ON_DARK[k] }} />{BAND[k].label}</span>
                        <b className="tnum block truncate text-[14px]">{rs(stats.bands[k])}</b>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
            <Spotlight icon={<TrendingUp />} tone="bg-warn/10 text-warn" label="Biggest due" c={stats?.biggest} onOpen={open}
              value={stats ? rs(stats.biggest.due) : '—'} line={stats ? `${stats.biggest.name} · ${plural(stats.biggest.bills, 'bill')}` : 'Nobody'} />
            <Spotlight icon={<CalendarClock />} tone="bg-danger/10 text-danger" label="Waiting longest" c={stats?.oldest} onOpen={open}
              value={stats ? ageText(ageDays(stats.oldest.since)) : '—'} line={stats ? `${stats.oldest.name} · since ${dmy(stats.oldest.since)}` : 'Nobody'} />
          </div>

          {/* search + filters */}
          {customers.length > 0 && (
            <div className="flex flex-col gap-3 rounded-[24px] bg-white shadow-[0_1px_2px_rgba(16,40,28,.04)] p-2 lg:flex-row lg:items-center lg:rounded-full lg:pr-2">
              <label className="relative block lg:w-[300px] lg:shrink-0">
                <Search className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-ink-3" aria-hidden />
                <input type="search" className="h-12 w-full rounded-full bg-[#F5F7F3] pl-11 pr-4 text-[14px] text-ink outline-none ring-brand-700/40 placeholder:text-ink-3/80 focus:ring-2"
                  placeholder="Search name or mobile…" maxLength={40} aria-label="Search customers" value={search} onChange={e => setSearch(e.target.value)} />
              </label>
              <Pills label="Waiting" options={AGES} value={age} onChange={setAge} className="min-w-0 flex-1" />
              <div className="flex items-center gap-2 max-lg:px-1 max-lg:pb-1">
                <span className="text-[12px] font-semibold text-ink-3">Sort</span>
                <Pills label="Sort" options={SORTS} value={sort} onChange={setSort} soft />
              </div>
            </div>
          )}

          {/* the customers */}
          <section aria-label="Customers who owe" className="overflow-hidden rounded-[24px] bg-white shadow-[0_1px_2px_rgba(16,40,28,.04)]">
            {list.length ? (
              <>
                {/* desktop */}
                <table className="hidden w-full text-[13px] md:table">
                  <thead className="bg-[#F5F7F3] text-left text-[11px] font-semibold uppercase tracking-[.1em] text-ink-3">
                    <tr>
                      <th className="py-3 pl-6 pr-3">Customer</th>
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
                          <td className={cn('relative py-3.5 pl-6 pr-3 before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-r-full', BAND[band(d)].edge)}>
                            <span className="flex min-w-0 items-center gap-3">
                              <Avatar name={c.name} />
                              <span className="min-w-0">
                                <b className="block truncate text-[14px]">{c.name}</b>
                                <span className="tnum block text-[12px] text-ink-3">{c.phone ? prettyPhone(c.phone) : '—'}</span>
                              </span>
                            </span>
                          </td>
                          <td className="px-3 py-3">
                            <span className="inline-flex h-8 min-w-8 items-center justify-center rounded-full bg-[#F5F7F3] px-2.5 text-[12.5px] font-bold text-ink-2">{c.bills}</span>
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
                              <span className="block h-full rounded-full bg-[linear-gradient(90deg,#C98B5A,#9A5B2E)]" style={{ width: `${Math.max(4, (c.due / top) * 100)}%` }} />
                            </span>
                          </td>
                          <td className="px-4 py-3" onClick={e => e.stopPropagation()}>
                            <span className="flex items-center justify-end gap-2">
                              {c.phone && (
                                <button type="button" onClick={() => remind(c, shop)} aria-label={`Send WhatsApp reminder to ${c.name}`} title="WhatsApp reminder"
                                  className="grid size-10 cursor-pointer place-items-center rounded-full border border-line bg-white text-[#1FA855] transition-colors duration-150 hover:border-[#1FA855]/40 hover:bg-[#1FA855]/10">
                                  <MessageCircle className="size-4" />
                                </button>
                              )}
                              <button type="button" onClick={() => open(c)}
                                className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full bg-[linear-gradient(135deg,#1F7A4D,#0B3F2B)] px-4 text-[13px] font-semibold text-white shadow-[0_6px_14px_rgba(11,63,43,.2)] transition-[filter] duration-150 hover:brightness-110">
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
                    <tr className="border-t border-line-soft bg-[#F5F7F3]">
                      <td className="py-3.5 pl-6 pr-3 text-[12px] font-semibold text-ink-3" colSpan={3}>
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
                              className="inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-line text-[13px] font-semibold text-[#1FA855] active:bg-[#1FA855]/10">
                              <MessageCircle className="size-4" aria-hidden />Remind
                            </button>
                          )}
                          <button type="button" onClick={() => open(c)}
                            className="inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[linear-gradient(135deg,#1F7A4D,#0B3F2B)] text-[13px] font-semibold text-white active:brightness-110">
                            <HandCoins className="size-4" aria-hidden />Collect
                          </button>
                        </div>
                      </li>
                    );
                  })}
                  <li className="flex items-center justify-between bg-[#F5F7F3] px-4 py-3.5 text-[12.5px]">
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
          </section>
          {list.length > 0 && (
            <p className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[12px] text-ink-3">
              <span>Waiting time counts from the oldest unpaid bill:</span>
              {(['fine', 'chase', 'late'] as const).map(k => <span key={k} className="flex items-center gap-1.5"><i className={cn('size-2 rounded-full', BAND[k].dot)} />{BAND[k].label}</span>)}
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** Card that points at one customer (biggest due / waiting longest); tap to open them */
function Spotlight({ icon, tone, label, value, line, c, onOpen }: {
  icon: ReactNode; tone: string; label: string; value: string; line: string; c?: Customer; onOpen: (c: Customer) => void;
}) {
  return (
    <button type="button" disabled={!c} onClick={() => c && onOpen(c)}
      className="group flex min-w-0 cursor-pointer flex-col rounded-[24px] bg-white p-5 text-left shadow-[0_1px_2px_rgba(16,40,28,.04)] transition-shadow duration-200 hover:shadow-[0_14px_34px_rgba(16,40,28,.10)] disabled:cursor-default disabled:hover:shadow-none md:p-6">
      <span className="flex w-full items-center gap-2">
        <span className="flex-1 text-[14px] font-semibold text-ink">{label}</span>
        <span className={cn('grid size-10 shrink-0 place-items-center rounded-full [&>svg]:size-[18px]', tone)} aria-hidden>{icon}</span>
      </span>
      <b className="tnum mt-3 block truncate text-[26px] font-bold leading-tight tracking-tight text-ink">{value}</b>
      <span className="mt-1 flex w-full items-center gap-1 text-[12.5px] text-ink-3">
        <span className="min-w-0 flex-1 truncate">{line}</span>
        {c && <ArrowUpRight className="size-4 shrink-0 text-ink-3 transition-colors duration-150 group-hover:text-brand-700" aria-hidden />}
      </span>
    </button>
  );
}

/** Pill radio group (dashboard style) */
function Pills<T extends string>({ label, options, value, onChange, soft, className }: {
  label: string; options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; soft?: boolean; className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('no-scrollbar flex gap-1 overflow-x-auto', soft && 'rounded-full bg-[#F5F7F3] p-1', className)}>
      {options.map(o => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.value)}
            className={cn('inline-flex shrink-0 cursor-pointer items-center rounded-full font-semibold transition-colors duration-150',
              soft ? 'h-10 px-3.5 text-[12.5px]' : 'h-11 px-4 text-[13px] md:h-12 md:px-5',
              on ? (soft ? 'bg-white text-ink shadow-sm' : 'bg-brand-800 text-white shadow-[0_6px_14px_rgba(11,63,43,.22)]') : 'text-ink-3 hover:text-ink')}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
