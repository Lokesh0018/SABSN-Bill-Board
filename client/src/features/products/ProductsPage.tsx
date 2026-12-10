import { useMemo, useState } from 'react';
import { Camera, ChevronRight, EyeOff, ImageOff, Layers, Package, Plus, SearchX, Upload } from 'lucide-react';
import { Page } from '@/app/layout/AppLayout';
import { Button, Card, Chips, Empty, ErrorState, Kpi, KpiSkeleton, ListSkeleton, PageHeader, Pill, SearchInput, Segmented } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { plural } from '@/lib/format';
import { cn } from '@/lib/cn';
import type { Product } from '@/types/api';
import { useProducts } from './queries';
import { ProductFormDialog } from './ProductFormDialog';
import { ImportDialog, PhotosDialog } from './ImportDialogs';
import { ProductThumb } from './ProductThumb';

type Status = 'shown' | 'hidden' | 'all';
const ALL = '';
const NONE = '\u0000none';
const catKey = (p: Product) => p.category || NONE;
const catLabel = (k: string) => (k === NONE ? 'No category' : k);
const openProduct = (p: Product | null) => openDialog(<ProductFormDialog product={p} />);

/** One group per category, in the order the categories first appear (the list comes sorted by category) */
function byCategory(rows: Product[]) {
  const groups = new Map<string, Product[]>();
  for (const p of rows) {
    const k = catKey(p);
    const g = groups.get(k);
    if (g) g.push(p); else groups.set(k, [p]);
  }
  return [...groups].map(([key, list]) => ({ key, rows: list }));
}

export function ProductsPage() {
  const q = useProducts();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<Status>('shown');
  const [cat, setCat] = useState(ALL);
  const all = useMemo(() => q.data?.products || [], [q.data]);

  const counts = useMemo(() => {
    const shown = all.filter(p => p.active);
    return {
      shown: shown.length,
      hidden: all.length - shown.length,
      categories: new Set(shown.map(catKey)).size,
      noPhoto: shown.filter(p => !p.photo).length,
    };
  }, [all]);

  // no hidden products left → the Shown/Hidden switch disappears, so fall back to "shown"
  const st: Status = counts.hidden ? status : 'shown';
  const inStatus = useMemo(() => all.filter(p => (st === 'all' ? true : st === 'hidden' ? !p.active : p.active)), [all, st]);

  const catOptions = useMemo(() => {
    const n = new Map<string, number>();
    for (const p of inStatus) n.set(catKey(p), (n.get(catKey(p)) || 0) + 1);
    return [
      { value: ALL, label: <>All <span className="opacity-70">{inStatus.length}</span></> },
      ...[...n].map(([k, c]) => ({ value: k, label: <>{catLabel(k)} <span className="opacity-70">{c}</span></> })),
    ];
  }, [inStatus]);
  // the picked category may vanish (e.g. after switching to Hidden)
  const c = catOptions.some(o => o.value === cat) ? cat : ALL;

  const term = search.trim().toLowerCase();
  const list = useMemo(() => inStatus.filter(p =>
    (c === ALL || catKey(p) === c)
    && (!term || `${p.name} ${p.details} ${p.barcode || ''} ${p.category}`.toLowerCase().includes(term)),
  ), [inStatus, c, term]);
  const groups = useMemo(() => byCategory(list.slice(0, 1000)), [list]);

  return (
    <Page wide>
      <PageHeader title="Products" subtitle="Everything you sell. Pick them on every new bill; the price is typed on the bill."
        actions={<>
          <Button icon={<Upload className="size-4" />} onClick={() => openDialog(<ImportDialog />)}>Import Excel</Button>
          <Button icon={<Camera className="size-4" />} onClick={() => openDialog(<PhotosDialog />)}>Upload photos</Button>
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openProduct(null)}>Add product</Button>
        </>} />

      {/* search + filters */}
      <Card className="flex flex-col gap-3 p-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchInput className="md:w-[360px] md:shrink-0" placeholder="Product name, category or barcode…" value={search} onChange={e => setSearch(e.target.value)} />
          {counts.hidden > 0 && (
            <Segmented size="sm" className="md:ml-auto md:w-[300px]" value={st} onChange={setStatus}
              options={[
                { value: 'shown', label: `Shown · ${counts.shown}` },
                { value: 'hidden', label: `Hidden · ${counts.hidden}` },
                { value: 'all', label: 'All' },
              ]} />
          )}
        </div>
        {catOptions.length > 2 && <Chips options={catOptions} value={c} onChange={setCat} />}
      </Card>

      {/* summary */}
      {q.isPending ? <KpiSkeleton count={4} /> : q.data && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Kpi icon={<Package />} label="Products" value={String(counts.shown)} tone="brand" strong sub="Shown on New Bill" />
          <Kpi icon={<Layers />} label="Categories" value={String(counts.categories)} tone="ok" />
          <Kpi icon={<ImageOff />} label="Without photo" value={String(counts.noPhoto)} tone={counts.noPhoto ? 'warn' : 'ok'}
            sub={counts.noPhoto ? 'Add with "Upload photos"' : 'All have photos'} />
          <Kpi icon={<EyeOff />} label="Hidden" value={String(counts.hidden)} tone="soil" sub="Not shown on New Bill" />
        </div>
      )}

      {/* the products */}
      {q.isPending ? <ListSkeleton rows={6} /> : q.isError ? <ErrorState message={q.error.message} onRetry={() => q.refetch()} /> : (
        <Card className="overflow-hidden">
          {list.length ? (
            <>
              {/* desktop */}
              <table className="hidden w-full text-[13px] md:table">
                <thead className="bg-soft text-left text-[11px] font-semibold uppercase tracking-wide text-ink-3">
                  <tr>
                    <th className="px-4 py-2.5">Product</th><th className="px-3 py-2.5">Photo</th>
                    <th className="px-3 py-2.5">Status</th><th className="w-10 px-3 py-2.5"><span className="sr-only">Open</span></th>
                  </tr>
                </thead>
                {groups.map(g => (
                  <tbody key={g.key} className="divide-y divide-line-soft">
                    <tr className="bg-leaf-500/5">
                      <td colSpan={4} className="px-4 py-2"><GroupHead name={catLabel(g.key)} count={g.rows.length} /></td>
                    </tr>
                    {g.rows.map(p => (
                      <tr key={p.id} onClick={() => openProduct(p)} tabIndex={0} aria-label={`Open ${p.name}`}
                        onKeyDown={e => { if (e.key === 'Enter') openProduct(p); }}
                        className={cn('group cursor-pointer transition-colors duration-150 hover:bg-soft focus-visible:bg-soft focus-visible:outline-none', !p.active && 'text-ink-3')}>
                        <td className="px-4 py-2.5">
                          <span className="flex min-w-0 items-center gap-3">
                            <ProductThumb photo={p.photo} name={p.name} className={cn('size-10 rounded-xl text-[12px] ring-1 ring-line', !p.active && 'opacity-60')} />
                            <span className="min-w-0">
                              <b className="block truncate text-[13.5px]">{p.name}</b>
                              {(p.details || p.barcode) && (
                                <span className="block truncate text-[12px] text-ink-3">{[p.details, p.barcode].filter(Boolean).join(' · ')}</span>
                              )}
                            </span>
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          {p.photo ? <span className="text-ink-2">{p.photo_name || 'Yes'}</span>
                            : <span className="text-ink-3">{p.photo_name ? <>Waiting for <b className="font-semibold">{p.photo_name}</b></> : 'No photo'}</span>}
                        </td>
                        <td className="px-3 py-2.5">{p.active ? <Pill tone="ok">Shown</Pill> : <Pill>Hidden</Pill>}</td>
                        <td className="px-3 py-2.5 text-right"><ChevronRight className="ml-auto size-4 text-ink-3 transition-colors group-hover:text-ink" aria-hidden /></td>
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>

              {/* phone */}
              <div className="md:hidden">
                {groups.map(g => (
                  <section key={g.key}>
                    <div className="sticky top-0 z-10 border-b border-line-soft bg-[color-mix(in_srgb,var(--color-surface)_92%,transparent)] px-4 py-2 backdrop-blur">
                      <GroupHead name={catLabel(g.key)} count={g.rows.length} />
                    </div>
                    <ul className="divide-y divide-line-soft">
                      {g.rows.map(p => (
                        <li key={p.id}>
                          <button onClick={() => openProduct(p)}
                            className="flex min-h-[60px] w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left transition-colors duration-150 active:bg-soft">
                            <ProductThumb photo={p.photo} name={p.name} className={cn('size-11 rounded-xl text-[13px] ring-1 ring-line', !p.active && 'opacity-60')} />
                            <span className="min-w-0 flex-1">
                              <b className={cn('block truncate text-[14px]', !p.active && 'text-ink-3')}>{p.name}</b>
                              <span className="block truncate text-[12px] text-ink-3">
                                {[p.details, p.photo ? null : 'No photo'].filter(Boolean).join(' · ') || catLabel(catKey(p))}
                              </span>
                            </span>
                            {!p.active && <Pill>Hidden</Pill>}
                            <ChevronRight className="size-4 shrink-0 text-ink-3" aria-hidden />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
              {list.length > 1000 && <p className="border-t border-line-soft px-4 py-3 text-center text-[12.5px] text-ink-3">Showing the first 1000. Search to find the rest.</p>}
            </>
          ) : term ? (
            <Empty icon={<SearchX className="size-6" />} title={`Nothing found for "${search.trim()}"`}>Try part of the name, or pick "All" categories.</Empty>
          ) : all.length ? (
            <Empty icon={<EyeOff className="size-6" />} title={st === 'hidden' ? 'No hidden products' : 'No products here'}>Pick another category or "All".</Empty>
          ) : (
            <Empty icon={<Package className="size-6" />} title="No products yet">
              Tap "Add product" to add one, or "Import Excel" to add many at once.
            </Empty>
          )}
        </Card>
      )}
    </Page>
  );
}

function GroupHead({ name, count }: { name: string; count: number }) {
  return (
    <div className="flex items-center gap-2 text-[12px]">
      <b className="truncate text-[12.5px] text-brand-800">{name}</b>
      <span className="ml-auto shrink-0 text-ink-3">{plural(count, 'product')}</span>
    </div>
  );
}
