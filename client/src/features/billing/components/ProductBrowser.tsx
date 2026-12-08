import { useMemo, useState, type KeyboardEvent } from 'react';
import { Check, NotebookPen, Package } from 'lucide-react';
import { Chips, Empty, SearchInput, Button } from '@/components/ui';
import { useIsOwner } from '@/stores/session';
import { toast } from '@/lib/notify';
import { cn } from '@/lib/cn';
import type { Product } from '@/types/api';
import { ProductThumb } from '@/features/products/ProductThumb';
import { useCart } from '../cartStore';

/** Product tiles: tap = add to the bill, tap again = remove. Enter in the search box adds by barcode / first match. */
export function ProductBrowser({ products, onCustomBill }: { products: Product[]; onCustomBill: () => void }) {
  const owner = useIsOwner();
  const lines = useCart(s => s.lines);
  const toggle = useCart(s => s.toggle);
  const addOne = useCart(s => s.addOne);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('All');

  const cats = useMemo(() => ['All', ...new Set(products.map(p => p.category))], [products]);
  const curCat = cats.includes(cat) ? cat : 'All';
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return products.filter(p => (curCat === 'All' || p.category === curCat) && (!s || `${p.name} ${p.details} ${p.barcode || ''}`.toLowerCase().includes(s)));
  }, [products, q, curCat]);
  const inBill = new Set(lines.map(l => l.id));

  const onEnter = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const s = q.trim();
    if (!s) return;
    const p = products.find(x => x.barcode && x.barcode === s) || list[0];
    if (!p) { toast.error('No product found. Add it in Products.'); return; }
    addOne(p.id);   // a barcode scanner types the code + Enter: each scan adds one
    setQ('');
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 p-4 md:p-5">
      <div className="flex gap-2">
        <SearchInput className="flex-1" placeholder="Search a product or scan a barcode…" value={q} onChange={e => setQ(e.target.value)} onKeyDown={onEnter} />
        <Button onClick={onCustomBill} icon={<NotebookPen className="size-4" />} className="max-sm:px-3"><span className="max-sm:hidden">Custom Bill</span></Button>
      </div>
      <Chips options={cats.map(c => ({ value: c, label: c }))} value={curCat} onChange={setCat} />
      <div className="grid flex-1 auto-rows-max grid-cols-2 gap-3 overflow-y-auto pb-24 scroll-thin sm:grid-cols-3 md:pb-2 xl:grid-cols-4 2xl:grid-cols-5">
        {list.slice(0, 300).map(p => {
          const on = inBill.has(p.id);
          return (
            <button key={p.id} onClick={() => toggle(p.id)}
              className={cn('group relative flex flex-col overflow-hidden rounded-2xl border-2 bg-surface text-left transition',
                on ? 'border-leaf-500 shadow-[0_0_0_4px_rgba(232,128,30,.15)]' : 'border-transparent shadow-card hover:-translate-y-0.5 hover:border-line')}>
              <ProductThumb photo={p.photo} name={p.name} className="aspect-[4/3] w-full text-[22px]" />
              {on && <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-leaf-500 px-2 py-0.5 text-[11px] font-bold text-brand-900"><Check className="size-3" />In bill</span>}
              <div className="p-2.5">
                <h3 className="line-clamp-2 text-[13px] font-semibold leading-snug">{p.name}</h3>
                <div className="mt-1 flex items-center justify-between gap-2 text-[11.5px]">
                  <span className="truncate text-ink-3">{p.category}</span>
                  <span className={cn('shrink-0 font-semibold', on ? 'text-leaf-700' : 'text-ink-3/80')}>{on ? 'Tap to remove' : 'Tap to add'}</span>
                </div>
              </div>
            </button>
          );
        })}
        {!list.length && (
          <div className="col-span-full">
            <Empty icon={<Package className="size-6" />} title={products.length ? 'No product found' : 'No products yet'}>
              {owner ? 'Add products in the Products section.' : 'Ask the owner to add products.'}
            </Empty>
          </div>
        )}
      </div>
    </div>
  );
}
