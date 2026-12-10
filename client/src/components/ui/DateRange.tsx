import { CalendarRange } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * "From – To" dates in one compact pill, the same height as the filter chips (32 px on desktop), so a toolbar keeps
 * its size when "Pick dates" is chosen. On phones it gets its own full-width row.
 */
export function DateRange({ from, to, max, onFrom, onTo, className }: {
  from: string; to: string; max: string; onFrom: (v: string) => void; onTo: (v: string) => void; className?: string;
}) {
  const box = 'h-full min-w-0 flex-1 cursor-pointer bg-transparent px-1.5 text-[12.5px] font-semibold text-ink outline-none tnum md:w-[118px] md:flex-none [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-60';
  return (
    <div role="group" aria-label="Pick dates"
      className={cn('flex h-10 shrink-0 items-center gap-1 rounded-full border border-brand-700/40 bg-brand-50 pl-3 pr-2 transition-colors focus-within:border-brand-700 focus-within:ring-2 focus-within:ring-brand-700/20 md:h-8', className)}>
      <CalendarRange className="size-4 shrink-0 text-brand-700" aria-hidden />
      <input type="date" aria-label="From date" className={box} value={from} max={to} onChange={e => onFrom(e.target.value)} />
      <span className="shrink-0 text-[12px] font-semibold text-ink-3">to</span>
      <input type="date" aria-label="To date" className={box} value={to} min={from} max={max} onChange={e => onTo(e.target.value)} />
    </div>
  );
}
