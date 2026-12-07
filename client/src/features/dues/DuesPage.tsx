import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Clock4 } from 'lucide-react';
import { apiGet } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { Page } from '@/app/layout/AppLayout';
import { Card, Empty, ErrorState, PageHeader, PageLoader, SearchInput } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { dmy, plural, rs } from '@/lib/format';
import type { DuesResponse } from '@/types/api';
import { DueCustomerDialog } from './DueCustomerDialog';

export function DuesPage() {
  const q = useQuery({ queryKey: ['dues'], queryFn: () => apiGet<DuesResponse>('dues') });
  const [search, setSearch] = useState('');
  // seen: the Pay later number on the menu goes away
  useEffect(() => { if (q.data) queryClient.invalidateQueries({ queryKey: ['badges'] }); }, [q.data]);
  const list = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (q.data?.customers || []).filter(c => !s || c.name.toLowerCase().includes(s) || c.phone.includes(s));
  }, [q.data, search]);

  return (
    <Page>
      <PageHeader title="Pay later" subtitle="Customers who took goods and pay later" />
      {q.isPending ? <PageLoader /> : q.isError ? <ErrorState message={q.error.message} onRetry={() => q.refetch()} /> : (
        <>
          <div className="rounded-3xl bg-gradient-to-br from-saffron-500 to-saffron-700 p-5 text-white shadow-card">
            <div className="text-[12px] font-semibold uppercase tracking-wider text-white/75">Total to collect</div>
            <b className="tnum block text-[32px] font-extrabold leading-tight">{rs(q.data.total)}</b>
            <span className="text-[13px] text-white/80">{plural(q.data.customers.length, 'customer')}</span>
          </div>
          <SearchInput placeholder="Search name or mobile…" maxLength={40} value={search} onChange={e => setSearch(e.target.value)} />
          <Card className="overflow-hidden">
            {list.length ? (
              <ul className="divide-y divide-line-soft">
                {list.map(c => (
                  <li key={c.id}>
                    <button onClick={() => openDialog(<DueCustomerDialog id={c.id} shop={q.data.shop} />)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left hover:bg-soft">
                      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-saffron-100 font-bold text-saffron-700">{c.name.trim().charAt(0).toUpperCase()}</span>
                      <div className="min-w-0 flex-1">
                        <b className="block truncate">{c.name}</b>
                        <small className="text-ink-3">{c.phone} · {plural(c.bills, 'bill')} · since {dmy(c.since)}</small>
                      </div>
                      <b className="tnum text-[15px] text-saffron-700">{rs(c.due)}</b>
                      <ChevronRight className="size-4 text-ink-3" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty icon={<Clock4 className="size-6" />} title={q.data.customers.length ? 'No one found' : 'Nobody owes money'}>
                {q.data.customers.length ? undefined : 'Bills saved with "Pay later" show here.'}
              </Empty>
            )}
          </Card>
        </>
      )}
    </Page>
  );
}
