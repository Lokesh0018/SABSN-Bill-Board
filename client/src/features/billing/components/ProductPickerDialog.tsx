import { useMemo, useRef, useState } from 'react';
import { Check, PackagePlus, PencilLine, SearchX } from 'lucide-react';
import { apiPost } from '@/api/client';
import { Button, ErrorState, FormError, Modal, SearchInput } from '@/components/ui';
import { closeDialog } from '@/stores/dialogs';
import { useIsOwner } from '@/stores/session';
import { rs } from '@/lib/format';
import { errorText, toast } from '@/lib/notify';
import { cn } from '@/lib/cn';
import type { Product } from '@/types/api';
import { activeProducts, putProduct, useProducts } from '@/features/products/queries';
import { ProductThumb } from '@/features/products/ProductThumb';

/** What goes on the bill line: a saved product, or a name typed for this bill only. */
export interface Picked { name: string; price: number }

/**
 * Opens from a bill line's product box: search the shop's products and tap one to add it.
 * Nothing found → the owner can create the product right here (added to the bill at once);
 * anyone can also put the typed name on this bill only.
 */
export function ProductPickerDialog({ initial = '', onPick }: { initial?: string; onPick: (p: Picked) => void }) {
  const owner = useIsOwner();
  const q = useProducts();
  const [search, setSearch] = useState(initial);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const list = useRef<HTMLDivElement>(null);

  const typed = search.trim();
  const hits = useMemo(() => {
    const all = activeProducts(q.data);
    const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return all;
    return all.filter(p => {
      const hay = `${p.name} ${p.category} ${p.details} ${p.barcode ?? ''}`.toLowerCase();
      return words.every(w => hay.includes(w));
    });
  }, [q.data, typed]);
  const exact = hits.some(p => p.name.trim().toLowerCase() === typed.toLowerCase());

  const choose = (p: Picked) => { closeDialog(); onPick(p); };

  const create = async () => {
    if (busy || typed.length < 1) return;
    setBusy(true); setErr('');
    try {
      const d = await apiPost<{ product: Product }>('products/save', { id: null, name: typed });
      putProduct(d.product);
      toast.success(`Product created: ${d.product.name}`);
      choose({ name: d.product.name, price: d.product.price });
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  };

  const move = (dir: 1 | -1) => {
    if (!hits.length) return;
    const n = (active + dir + hits.length) % hits.length;
    setActive(n);
    list.current?.querySelector<HTMLElement>(`[data-i="${n}"]`)?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <Modal title="Add product" subtitle="Search your products and tap one to add it to the bill." size="md" onClose={() => closeDialog()}
      bodyClassName="!space-y-0 !p-0">
      <div className="sticky top-0 z-10 border-b border-line bg-surface px-5 py-3">
        <SearchInput data-autofocus placeholder="Search product name, category or barcode…" value={search}
          onChange={e => { setSearch(e.target.value); setActive(0); }}
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
            else if (e.key === 'Enter') {
              e.preventDefault();
              const p = hits[active];
              if (p) choose({ name: p.name, price: p.price });
              else if (typed && owner) create();
              else if (typed) choose({ name: typed, price: 0 });
            }
          }} />
      </div>

      <div ref={list} role="listbox" aria-label="Products" className="px-3 py-2">
        {q.isPending ? (
          <div className="space-y-2 p-2">{[0, 1, 2, 3].map(i => <div key={i} className="h-14 animate-pulse rounded-xl bg-line-soft" />)}</div>
        ) : q.isError ? (
          <div className="p-2"><ErrorState message={q.error.message} onRetry={() => q.refetch()} /></div>
        ) : (
          <>
            {hits.map((p, i) => (
              <button key={p.id} type="button" role="option" aria-selected={i === active} data-i={i}
                onMouseEnter={() => setActive(i)} onClick={() => choose({ name: p.name, price: p.price })}
                className={cn('flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors duration-150',
                  i === active ? 'bg-leaf-500/10' : 'hover:bg-soft')}>
                <ProductThumb photo={p.photo} name={p.name} className="size-11 rounded-xl text-[13px]" />
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-[14px]">{p.name}</b>
                  <span className="block truncate text-[12px] text-ink-3">{[p.category, p.details].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="tnum shrink-0 text-[13.5px] font-semibold">{p.price > 0 ? rs(p.price) : <span className="font-normal text-ink-3">Type price</span>}</span>
                {i === active && <Check className="size-4 shrink-0 text-brand-700" aria-hidden />}
              </button>
            ))}

            {!hits.length && (
              <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
                <span className="grid size-12 place-items-center rounded-2xl bg-line-soft text-ink-3"><SearchX className="size-6" /></span>
                <b className="text-[14px]">{typed ? `No product named "${typed}"` : 'No products yet'}</b>
                <span className="text-[12.5px] text-ink-3">{owner ? 'Create it below and it is added to the bill straight away.' : 'Type the product name in the search box.'}</span>
              </div>
            )}
          </>
        )}
      </div>

      {/* last: create the product (owner) or use the typed name on this bill only */}
      {typed && !exact && !q.isPending && (
        <div className="sticky bottom-0 space-y-2 border-t border-line bg-soft/80 px-5 py-3 backdrop-blur">
          {owner && (
            <Button variant="primary" block loading={busy} icon={<PackagePlus className="size-4" />} onClick={create}>
              <span className="truncate">Create “{typed}” and add</span>
            </Button>
          )}
          <Button block icon={<PencilLine className="size-4" />} onClick={() => choose({ name: typed, price: 0 })} disabled={busy}>
            <span className="truncate">Use “{typed}” on this bill only</span>
          </Button>
          <FormError>{err}</FormError>
        </div>
      )}
    </Modal>
  );
}
