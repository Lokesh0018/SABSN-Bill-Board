import { useMemo, useState } from 'react';
import { Camera, ChevronDown, ChevronRight, EyeOff, Image as ImageIcon, ImageOff, Layers, Package, Pencil, Plus, SearchX, Tag, Upload } from 'lucide-react';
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
  // folded categories (tap a category header to fold / unfold it)
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const toggle = (k: string) => setClosed(x => { const n = new Set(x); if (n.has(k)) n.delete(k); else n.add(k); return n; });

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
                    <th className="px-4 py-2.5">Product</th>
                    <th className="w-44 px-3 py-2.5">Photo</th>
                    <th className="w-36 px-3 py-2.5">On New Bill</th>
                    <th className="w-28 px-4 py-2.5 text-right"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                {groups.map(g => {
                  const isClosed = closed.has(g.key);
                  return (
                    <tbody key={g.key}>
                      <tr>
                        <td colSpan={4} className="border-y border-line-soft bg-leaf-500/[.06] p-0">
                          <GroupHead name={catLabel(g.key)} count={g.rows.length} open={!isClosed} onToggle={() => toggle(g.key)} />
                        </td>
                      </tr>
                      {!isClosed && g.rows.map(p => (
                        <tr key={p.id} onClick={() => openProduct(p)} tabIndex={0} aria-label={`Open ${p.name}`}
                          onKeyDown={e => { if (e.key === 'Enter') openProduct(p); }}
                          className="group cursor-pointer border-b border-line-soft transition-colors duration-150 last:border-b-0 hover:bg-soft focus-visible:bg-soft focus-visible:outline-none">
                          <td className="px-4 py-3">
                            <span className="flex min-w-0 items-center gap-3.5">
                              <ProductThumb photo={p.photo} name={p.name}
                                className={cn('size-12 rounded-xl text-[13px] ring-1 ring-line', !p.active && 'opacity-50 grayscale')} />
                              <span className="min-w-0">
                                <b className={cn('block truncate text-[14px]', !p.active && 'text-ink-3')}>{p.name}</b>
                                <span className="mt-0.5 block truncate text-[12px] text-ink-3">
                                  {[p.details, p.barcode && `Barcode ${p.barcode}`].filter(Boolean).join(' · ') || catLabel(catKey(p))}
                                </span>
                              </span>
                            </span>
                          </td>
                          <td className="px-3 py-3">
                            {p.photo
                              ? <span className="inline-flex items-center gap-1.5 rounded-full bg-ok-soft px-2.5 py-1 text-[12px] font-semibold text-ok"><ImageIcon className="size-3.5" aria-hidden />Has photo</span>
                              : p.photo_name
                                ? <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-warn-soft px-2.5 py-1 text-[12px] font-semibold text-warn" title={`Waiting for ${p.photo_name}`}><ImageOff className="size-3.5 shrink-0" aria-hidden /><span className="truncate">Waiting: {p.photo_name}</span></span>
                                : <span className="inline-flex items-center gap-1.5 rounded-full bg-line-soft px-2.5 py-1 text-[12px] font-semibold text-ink-3"><ImageOff className="size-3.5" aria-hidden />No photo</span>}
                          </td>
                          <td className="px-3 py-3">
                            {p.active
                              ? <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-ok"><span className="size-2 rounded-full bg-ok" aria-hidden />Shown</span>
                              : <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-ink-3"><span className="size-2 rounded-full bg-ink-3/50" aria-hidden />Hidden</span>}
                          </td>
                          <td className="px-4 py-3">
                            <span className="flex items-center justify-end gap-2">
                              <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-[12px] font-semibold text-ink-2 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden>
                                <Pencil className="size-3.5" />Edit
                              </span>
                              <ChevronRight className="size-4 text-ink-3 transition-colors group-hover:text-ink" aria-hidden />
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  );
                })}
              </table>

              {/* phone */}
              <div className="md:hidden">
                {groups.map(g => (
                  <section key={g.key}>
                    <div className="sticky top-0 z-10 border-b border-line-soft bg-[color-mix(in_srgb,var(--color-surface)_92%,transparent)] backdrop-blur">
                      <GroupHead name={catLabel(g.key)} count={g.rows.length} open={!closed.has(g.key)} onToggle={() => toggle(g.key)} />
                    </div>
                    <ul className={cn('divide-y divide-line-soft', closed.has(g.key) && 'hidden')}>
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

/** Category header: tap to fold / unfold its products */
function GroupHead({ name, count, open, onToggle }: { name: string; count: number; open: boolean; onToggle: () => void }) {
  return (
    <button type="button" onClick={onToggle} aria-expanded={open}
      className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 px-4 py-2 text-left transition-colors duration-150 hover:bg-leaf-500/10">
      <span className="grid size-7 place-items-center rounded-lg bg-brand-700/10 text-brand-700" aria-hidden><Tag className="size-3.5" /></span>
      <b className="truncate text-[13px] text-brand-800">{name}</b>
      <span className="rounded-full bg-surface px-2 py-0.5 text-[11.5px] font-semibold text-ink-2 ring-1 ring-line">{plural(count, 'product')}</span>
      <ChevronDown className={cn('ml-auto size-4 text-ink-3 transition-transform duration-150', !open && '-rotate-90')} aria-hidden />
    </button>
  );
}
