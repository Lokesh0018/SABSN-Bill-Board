import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export function Switch({ checked, onChange, label, hint, disabled }: {
  checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode; disabled?: boolean;
}) {
  return (
    <label className={cn('flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3', disabled && 'opacity-50')}>
      <span className="min-w-0"><b className="block text-[14.5px]">{label}</b>{hint && <small className="text-[12.5px] text-ink-3">{hint}</small>}</span>
      <input type="checkbox" className="peer sr-only" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />
      <span className="relative h-7 w-12 shrink-0 rounded-full bg-[#D9D2CB] transition peer-checked:bg-ok peer-focus-visible:ring-4 peer-focus-visible:ring-saffron-500/25
        after:absolute after:left-1 after:top-1 after:size-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-5" />
    </label>
  );
}
