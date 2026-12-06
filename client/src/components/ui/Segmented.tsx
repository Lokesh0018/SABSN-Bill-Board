import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

interface Option<T extends string | number> { value: T; label: ReactNode; hint?: ReactNode; disabled?: boolean }

/** A row of mutually exclusive buttons (Cash / UPI, A4 / Receipt …) */
export function Segmented<T extends string | number>({ options, value, onChange, className, size = 'md' }: {
  options: Option<T>[]; value: T; onChange: (v: T) => void; className?: string; size?: 'sm' | 'md' | 'lg';
}) {
  return (
    <div role="radiogroup" className={cn('flex gap-1 rounded-xl bg-line-soft p-1', className)}>
      {options.map(o => (
        <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className={cn(
            'flex flex-1 flex-col items-center justify-center rounded-lg px-3 font-semibold text-ink-2 transition disabled:opacity-40',
            size === 'sm' ? 'h-8 text-[12.5px]' : size === 'lg' ? 'min-h-14 py-2 text-[14px]' : 'h-9 text-[13px]',
            o.value === value ? 'bg-surface text-ink shadow-sm ring-1 ring-line' : 'hover:text-ink',
          )}>
          <span>{o.label}</span>
          {o.hint && <small className="text-[11.5px] font-normal text-ink-3">{o.hint}</small>}
        </button>
      ))}
    </div>
  );
}
