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
            'h-10 shrink-0 cursor-pointer rounded-full border px-4 text-[13px] font-semibold transition-colors duration-150',
            o.value === value ? 'border-brand-800 bg-brand-800 text-white shadow-[0_6px_14px_rgba(11,63,43,.2)]' : 'border-transparent bg-transparent text-ink-3 hover:bg-soft hover:text-ink',
          )}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
