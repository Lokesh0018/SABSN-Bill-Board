import { useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Plus, Tag } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useProducts } from './queries';

/**
 * Category box for the product form: tap it to see every category already used (with how many products each has),
 * type to filter, or type a new name and pick "Add new category". A new category is saved with the product, and
 * from then on it is in this list (the products list carries all categories).
 */
export function CategoryInput({ value, onChange, id }: { value: string; onChange: (v: string) => void; id?: string }) {
  const { data } = useProducts();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLInputElement>(null);
  const listId = useId();

  // the categories the shop's products use (a just-created one too, once saved), with product counts.
  // The server's built-in default names are left out: only the shop's own previous categories are offered.
  const all = useMemo(() => {
    const count = new Map<string, number>();
    for (const p of data?.products || []) if (p.category?.trim()) count.set(p.category.trim(), (count.get(p.category.trim()) || 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [data]);

  const typed = value.trim();
  const shown = typed ? all.filter(([c]) => c.toLowerCase().includes(typed.toLowerCase())) : all;
  const isNew = !!typed && !all.some(([c]) => c.toLowerCase() === typed.toLowerCase());
  const options: { label: string; n?: number; add?: boolean }[] = [
    ...shown.map(([label, n]) => ({ label, n })),
    ...(isNew ? [{ label: typed, add: true }] : []),
  ];

  const choose = (v: string) => { onChange(v); setOpen(false); };

  return (
    <div>
      <div className="relative">
        <Tag className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
        <input ref={box} id={id} className="input pl-9 pr-9" maxLength={60} autoComplete="off" placeholder="Pick or type a category"
          role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list"
          value={value}
          onChange={e => { onChange(e.target.value); setOpen(true); setActive(0); }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(a => Math.min(options.length - 1, a + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(0, a - 1)); }
            else if (e.key === 'Enter' && open && options[active]) { e.preventDefault(); choose(options[active].label); }
            else if (e.key === 'Escape') setOpen(false);
          }} />
        <button type="button" tabIndex={-1} aria-label="Show categories"
          onPointerDown={e => { e.preventDefault(); setOpen(o => !o); box.current?.focus(); }}
          className="absolute inset-y-0 right-0 grid w-9 cursor-pointer place-items-center text-ink-3 hover:text-ink">
          <ChevronDown className={cn('size-4 transition-transform duration-150', open && 'rotate-180')} />
        </button>
      </div>

      {open && options.length > 0 && (
        <ul id={listId} role="listbox" className="mt-1 max-h-52 overflow-y-auto rounded-xl border border-line bg-surface py-1 shadow-card scroll-thin">
          {options.map((o, i) => {
            const selected = !o.add && o.label.toLowerCase() === typed.toLowerCase();
            return (
              <li key={(o.add ? '+' : '') + o.label} role="option" aria-selected={selected}
                onPointerDown={e => { e.preventDefault(); choose(o.label); }}
                onMouseEnter={() => setActive(i)}
                className={cn('flex min-h-10 cursor-pointer items-center gap-2.5 px-3 py-2 text-[13.5px]', i === active && 'bg-soft', o.add && 'border-t border-line-soft text-brand-700')}>
                {o.add
                  ? <><Plus className="size-4 shrink-0" aria-hidden /><span className="min-w-0 flex-1 truncate">Add new category “<b>{o.label}</b>”</span></>
                  : <>
                    <span className="min-w-0 flex-1 truncate">{o.label}</span>
                    <span className="tnum shrink-0 text-[12px] text-ink-3">{o.n} {o.n === 1 ? 'product' : 'products'}</span>
                    {selected && <Check className="size-4 shrink-0 text-brand-700" aria-hidden />}
                  </>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
