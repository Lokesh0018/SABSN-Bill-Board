import { useMemo, useRef, useState } from 'react';
import { Check, PackagePlus, PencilLine, SearchX, X } from 'lucide-react';
import { apiPost } from '@/api/client';
import { Button, ErrorState, FormError, Modal, SearchInput, Spacer } from '@/components/ui';
import { closeDialog } from '@/stores/dialogs';
import { useIsOwner } from '@/stores/session';
import { plural, rs } from '@/lib/format';
import { errorText, toast } from '@/lib/notify';
import { cn } from '@/lib/cn';
import type { Product } from '@/types/api';
import { activeProducts, putProduct, useProducts } from '@/features/products/queries';
import { ProductThumb } from '@/features/products/ProductThumb';

/** What goes on the bill line: a saved product (id, its price / HSN / unit), or a name typed for this bill only. */
export interface Picked { id?: number; name: string; price: number; hsn?: string; unit?: string }

/** A ticked entry: a saved product (by id) or a name typed for this bill only. count > 1 = scanned more than once */
interface Sel { key: string; pick: Picked; count: number }

const pickOf = (p: Product): Picked => ({ id: p.id, name: p.name, price: p.price, hsn: p.hsn || '', unit: p.unit || '' });
/** every pick once per count (the bill adds +1 quantity for a product already on it) */
const expand = (sel: Sel[]) => sel.flatMap(s => Array.from({ length: s.count }, () => s.pick));

/**
 * Search the shop's products and add them to the bill.
 * `multiple`: tap to tick as many as needed, then "Add N products". Otherwise a tap adds that one product at once
 * (used to swap the product on a line).
 * Nothing found → the owner can create the product right here; anyone can use the typed name on this bill only.
 */
export function ProductPickerDialog({ onPick, multiple = false }: { onPick: (picked: Picked[]) => void; multiple?: boolean }) {
  const owner = useIsOwner();
  const q = useProducts();
  const [search, setSearch] = useState('');
  const [active, setActive] = useState(0);
  const [sel, setSel] = useState<Sel[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);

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
  const isSel = (key: string) => sel.some(s => s.key === key);

  const finish = (picked: Picked[]) => { if (!picked.length) return; closeDialog(); onPick(picked); };

  /** tap on a product: single → add now; multiple → tick / untick */
  const choose = (key: string, pick: Picked) => {
    if (!multiple) return finish([pick]);
    setSel(x => (x.some(s => s.key === key) ? x.filter(s => s.key !== key) : [...x, { key, pick, count: 1 }]));
  };

  /** created / typed entries are ticked and the search clears for the next one */
  const addExtra = (key: string, pick: Picked) => {
    if (!multiple) return finish([pick]);
    setSel(x => (x.some(s => s.key === key) ? x : [...x, { key, pick, count: 1 }]));
    setSearch(''); setActive(0);
    searchBox.current?.focus();
  };

  /**
   * A barcode scanner types the code and presses Enter. An exact barcode match is added at once (scanning the same
   * product again adds one more) and the box clears for the next scan.
   */
  const scan = (code: string) => {
    const c = code.trim().toLowerCase();
    if (!c) return false;
    const p = activeProducts(q.data).find(x => (x.barcode ?? '').toLowerCase() === c);
    if (!p) return false;
    if (!multiple) { finish([pickOf(p)]); return true; }
    const key = `p${p.id}`;
    setSel(x => (x.some(s => s.key === key) ? x.map(s => (s.key === key ? { ...s, count: s.count + 1 } : s)) : [...x, { key, pick: pickOf(p), count: 1 }]));
    setSearch(''); setActive(0);
    toast.success(`Scanned: ${p.name}`, { duration: 1200 });
    return true;
  };

  const create = async () => {
    if (busy || !typed) return;
    setBusy(true); setErr('');
    try {
      const d = await apiPost<{ product: Product }>('products/save', { id: null, name: typed });
      putProduct(d.product);
      toast.success(`Product created: ${d.product.name}`);
      addExtra(`p${d.product.id}`, pickOf(d.product));
    } catch (e) { setErr(errorText(e)); }
    finally { setBusy(false); }
  };

  const move = (dir: 1 | -1) => {
    if (!hits.length) return;
    const n = (active + dir + hits.length) % hits.length;
    setActive(n);
    list.current?.querySelector<HTMLElement>(`[data-i="${n}"]`)?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <Modal title={multiple ? 'Add products' : 'Change product'} size="md" onClose={() => closeDialog()}
      subtitle={multiple ? 'Tap to tick as many products as you need, then press Add.' : 'Tap a product to put it on this line.'}
      bodyClassName="!space-y-0 !p-0"
      footer={multiple ? <>
        <Button onClick={() => closeDialog()}>Cancel</Button>
        <Spacer />
        <Button variant="primary" disabled={!sel.length} onClick={() => finish(expand(sel))}>
          {sel.length ? `Add ${plural(sel.length, 'product')}` : 'Tick products to add'}
        </Button>
      </> : undefined}>
      <div className="sticky top-0 z-10 space-y-2 border-b border-line bg-surface px-5 py-3">
        <SearchInput ref={searchBox} data-autofocus placeholder="Search product name, category or barcode…" value={search}
          onChange={e => { setSearch(e.target.value); setActive(0); }}
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
            else if (e.key === 'Enter') {
              e.preventDefault();
              if (multiple && (e.ctrlKey || e.metaKey)) return finish(expand(sel));
              if (scan(typed)) return;
              const p = hits[active];
              if (p) choose(`p${p.id}`, pickOf(p));
              else if (typed && owner) create();
              else if (typed) addExtra(`t${typed.toLowerCase()}`, { name: typed, price: 0 });
            }
          }} />
        {/* ticked so far: tap ✕ to drop one */}
        {multiple && sel.length > 0 && (
          <div className="flex max-h-[68px] flex-wrap gap-1.5 overflow-y-auto">
            {sel.map(s => (
              <span key={s.key} className="inline-flex max-w-full items-center gap-1 rounded-full bg-leaf-500/15 py-0.5 pl-2.5 pr-1 text-[12px] font-semibold text-brand-800">
                <span className="truncate">{s.pick.name}{s.count > 1 ? ` ×${s.count}` : ''}</span>
                <button type="button" aria-label={`Remove ${s.pick.name}`} onClick={() => setSel(x => x.filter(y => y.key !== s.key))}
                  className="grid size-5 cursor-pointer place-items-center rounded-full hover:bg-leaf-500/25"><X className="size-3" /></button>
              </span>
            ))}
          </div>
        )}
      </div>

      <div ref={list} role="listbox" aria-label="Products" aria-multiselectable={multiple || undefined} className="px-3 py-2">
        {q.isPending ? (
          <div className="space-y-2 p-2">{[0, 1, 2, 3].map(i => <div key={i} className="h-14 animate-pulse rounded-xl bg-line-soft" />)}</div>
        ) : q.isError ? (
          <div className="p-2"><ErrorState message={q.error.message} onRetry={() => q.refetch()} /></div>
        ) : (
          <>
            {hits.map((p, i) => {
              const ticked = isSel(`p${p.id}`);
              return (
                <button key={p.id} type="button" role="option" aria-selected={multiple ? ticked : i === active} data-i={i}
                  onMouseEnter={() => setActive(i)} onClick={() => choose(`p${p.id}`, pickOf(p))}
                  className={cn('flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors duration-150',
                    ticked ? 'bg-leaf-500/15' : i === active ? 'bg-soft' : 'hover:bg-soft')}>
                  {multiple && (
                    <span aria-hidden className={cn('grid size-5 shrink-0 place-items-center rounded-md border-2 transition-colors duration-150',
                      ticked ? 'border-leaf-500 bg-leaf-500 text-white' : 'border-line bg-surface')}>
                      {ticked && <Check className="size-3.5" strokeWidth={3} />}
                    </span>
                  )}
                  <ProductThumb photo={p.photo} name={p.name} className="size-11 rounded-xl text-[13px]" />
                  <span className="min-w-0 flex-1">
                    <b className="block truncate text-[14px]">{p.name}</b>
                    <span className="block truncate text-[12px] text-ink-3">{[p.category, p.details].filter(Boolean).join(' · ')}</span>
                  </span>
                  {p.price > 0 && <span className="tnum shrink-0 text-[13.5px] font-semibold">{rs(p.price)}{p.unit ? <span className="font-normal text-ink-3"> /{p.unit}</span> : null}</span>}
                  {!multiple && i === active && <Check className="size-4 shrink-0 text-brand-700" aria-hidden />}
                </button>
              );
            })}

            {!hits.length && (
              <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
                <span className="grid size-12 place-items-center rounded-2xl bg-line-soft text-ink-3"><SearchX className="size-6" /></span>
                <b className="text-[14px]">{typed ? `No product named "${typed}"` : 'No products yet'}</b>
                <span className="text-[12.5px] text-ink-3">{owner ? 'Create it below and it is added to the bill.' : 'Type the product name in the search box.'}</span>
              </div>
            )}
          </>
        )}
      </div>

      {/* last: create the product (owner) or use the typed name on this bill only */}
      {typed && !exact && !q.isPending && (
        <div className="sticky bottom-0 space-y-2 border-t border-line bg-soft/80 px-5 py-3 backdrop-blur">
          {owner && (
            <Button variant={multiple ? 'secondary' : 'primary'} block loading={busy} icon={<PackagePlus className="size-4" />} onClick={create}>
              <span className="truncate">Create “{typed}” and add</span>
            </Button>
          )}
          <Button block icon={<PencilLine className="size-4" />} onClick={() => addExtra(`t${typed.toLowerCase()}`, { name: typed, price: 0 })} disabled={busy}>
            <span className="truncate">Use “{typed}” on this bill only</span>
          </Button>
          <FormError>{err}</FormError>
        </div>
      )}
    </Modal>
  );
}
