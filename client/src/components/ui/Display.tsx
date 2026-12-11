import type { ReactNode } from 'react';
import { UserRound } from 'lucide-react';
import { cn } from '@/lib/cn';
import { initials } from '@/lib/format';

/** Shared look for summary numbers, people and loading states (first used on the Bills page). */

export const KPI_TONES = {
  brand: 'bg-brand-700/10 text-brand-700',
  ok: 'bg-ok/10 text-ok',
  info: 'bg-info/10 text-info',
  soil: 'bg-soil-100 text-soil-600',
  danger: 'bg-danger/10 text-danger',
  warn: 'bg-warn/10 text-warn',
} as const;
export type KpiTone = keyof typeof KPI_TONES;

/** Summary tile: tinted icon + small caps label + number. `strong` = the headline number of the page. */
export function Kpi({ icon, label, value, tone = 'brand', sub, strong, mono, className }: {
  icon: ReactNode; label: ReactNode; value: ReactNode; tone?: KpiTone; sub?: ReactNode; strong?: boolean;
  /** value in a monospace face (e.g. a GSTIN) */
  mono?: boolean; className?: string;
}) {
  return (
    <div className={cn('flex min-w-0 flex-col rounded-[24px] p-4 md:p-5',
      strong ? 'bg-hero text-white shadow-hero' : 'bg-white shadow-card', className)}>
      <div className="flex items-center gap-2">
        <span className={cn('min-w-0 flex-1 truncate text-[13px] font-semibold', strong ? 'text-white/85' : 'text-ink')}>{label}</span>
        <span className={cn('grid size-9 shrink-0 place-items-center rounded-full [&>svg]:size-4', strong ? 'bg-white/15 text-white' : KPI_TONES[tone])} aria-hidden>{icon}</span>
      </div>
      <b className={cn('mt-2 block truncate font-bold leading-tight tracking-tight', mono ? 'font-mono text-[18px] tracking-wide md:text-[20px]' : 'tnum text-[22px] md:text-[26px]', strong ? 'text-white' : 'text-ink')}>{value}</b>
      {sub && <div className={cn('mt-0.5 truncate text-[11.5px]', strong ? 'text-white/70' : 'text-ink-3')}>{sub}</div>}
    </div>
  );
}

/** Initials in a soft green circle (person or product name) */
export function Avatar({ name, className }: { name: string; className?: string }) {
  const ini = initials(name);
  return (
    <span aria-hidden className={cn('grid size-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-leaf-50 to-brand-50 text-[12px] font-bold text-brand-700 ring-1 ring-line', className)}>
      {ini || <UserRound className="size-4" />}
    </span>
  );
}

/** Icon in a tinted square, for section titles */
export function IconBadge({ icon, tone = 'brand', className }: { icon: ReactNode; tone?: KpiTone; className?: string }) {
  return <span aria-hidden className={cn('grid size-8 shrink-0 place-items-center rounded-lg [&>svg]:size-4', KPI_TONES[tone], className)}>{icon}</span>;
}

/** Grey placeholder tiles while summary numbers load */
export function KpiSkeleton({ count = 4, className }: { count?: number; className?: string }) {
  return <div className={cn('grid grid-cols-2 gap-3 md:grid-cols-4', className)}>{Array.from({ length: count }, (_, i) => <div key={i} className="card h-[66px] animate-pulse bg-line-soft/60" />)}</div>;
}

/** Grey placeholder rows while a list loads */
export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="card divide-y divide-line-soft overflow-hidden">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3.5">
          <div className="size-9 animate-pulse rounded-full bg-line-soft" />
          <div className="flex-1 space-y-2"><div className="h-3 w-1/3 animate-pulse rounded bg-line-soft" /><div className="h-3 w-2/3 animate-pulse rounded bg-line-soft" /></div>
          <div className="h-4 w-16 animate-pulse rounded bg-line-soft" />
        </div>
      ))}
    </div>
  );
}
