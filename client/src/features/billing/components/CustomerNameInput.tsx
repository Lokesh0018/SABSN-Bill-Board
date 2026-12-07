import { useEffect, useRef, useState } from 'react';
import { apiGet } from '@/api/client';
import { prettyPhone, rs } from '@/lib/format';
import type { CustomerHit } from '@/types/api';

/** Name box that suggests old customers while typing ("har" → Hari Prasad · 98480 12345). */
export function CustomerNameInput({ value, onChange, onPick, placeholder = 'Type the name: old customers show', autoFocus }: {
  value: string; onChange: (v: string) => void; onPick: (c: CustomerHit) => void; placeholder?: string; autoFocus?: boolean;
}) {
  const [hits, setHits] = useState<CustomerHit[]>([]);
  const [open, setOpen] = useState(false);
  const focused = useRef(false);
  const latest = useRef('');

  useEffect(() => {
    const q = value.trim();
    latest.current = q;
    if (q.length < 2) return;
    const t = setTimeout(async () => {
      try {
        const d = await apiGet<{ customers: CustomerHit[] }>('customers/search', { q });
        if (latest.current !== q) return;   // the owner kept typing
        setHits(d.customers);
        setOpen(focused.current && d.customers.length > 0);
      } catch { setHits([]); }
    }, 180);
    return () => clearTimeout(t);
  }, [value]);

  const shown = value.trim().length >= 2 ? hits : [];
  return (
    <div className="relative">
      <input className="input" maxLength={80} autoComplete="off" placeholder={placeholder} value={value} autoFocus={autoFocus} data-autofocus={autoFocus || undefined}
        onChange={e => { onChange(e.target.value); setOpen(true); }}
        onFocus={() => { focused.current = true; if (shown.length) setOpen(true); }}
        onBlur={() => { focused.current = false; setTimeout(() => setOpen(false), 150); }}
        onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }} />
      {open && shown.length > 0 && (
        <div className="absolute inset-x-0 top-full z-20 mt-1 max-h-56 overflow-y-auto rounded-xl border border-line bg-surface shadow-pop">
          {shown.map(c => (
            <button key={c.id} type="button"
              onPointerDown={e => { e.preventDefault(); onPick(c); setOpen(false); }}
              className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left hover:bg-soft">
              <b className="min-w-0 flex-1 truncate text-[13.5px]">{c.name}</b>
              <span className="tnum text-[12.5px] text-ink-3">{prettyPhone(c.phone)}</span>
              {c.due > 0 && <em className="rounded-full bg-saffron-100 px-2 py-0.5 text-[11px] font-bold not-italic text-saffron-700">owes {rs(c.due)}</em>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
