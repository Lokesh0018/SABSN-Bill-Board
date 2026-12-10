import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/** Horizontal filter chips (Today · This month · …); scroll sideways on phones */
export function Chips<T extends string | number>({ options, value, onChange, className }: {
  options: { value: T; label: ReactNode }[]; value: T; onChange: (v: T) => void; className?: string;
}) {
  return (
    <div className={cn('no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1', className)}>
      {options.map(o => (
        <button key={String(o.value)} type="button" onClick={() => onChange(o.value)}
          className={cn(
            'h-10 md:h-8 shrink-0 rounded-full border px-3.5 text-[12.5px] font-semibold transition',
            o.value === value ? 'border-brand-700 bg-brand-700 text-white' : 'border-line bg-surface text-ink-2 hover:border-ink-3/40 hover:text-ink',
          )}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
