import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';

type Tone = 'info' | 'ok' | 'warn' | 'danger' | 'neutral';
const NOTE: Record<Tone, string> = {
  info: 'bg-info-soft text-[#1d4d8f] border-info/15',
  ok: 'bg-ok-soft text-[#17643f] border-ok/15',
  warn: 'bg-warn-soft text-[#7a4a00] border-warn/20',
  danger: 'bg-danger-soft text-danger border-danger/15',
  neutral: 'bg-soft text-ink-2 border-line',
};

export function Notice({ tone = 'neutral', icon, children, className }: { tone?: Tone; icon?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13px] leading-relaxed', NOTE[tone], className)}>
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

const PILL: Record<string, string> = {
  cash: 'bg-ok-soft text-ok', upi: 'bg-info-soft text-info', later: 'bg-saffron-100 text-saffron-700',
  custom: 'bg-[#F1E8FB] text-[#6B35B5]', cancelled: 'bg-danger-soft text-danger', off: 'bg-line-soft text-ink-3',
  ok: 'bg-ok-soft text-ok', warn: 'bg-warn-soft text-warn', danger: 'bg-danger-soft text-danger', brand: 'bg-brand-50 text-brand-700',
  info: 'bg-info-soft text-info',
};
export function Pill({ tone = 'off', children, className }: { tone?: keyof typeof PILL | string; children: ReactNode; className?: string }) {
  return <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11.5px] font-bold whitespace-nowrap', PILL[tone] || PILL.off, className)}>{children}</span>;
}

export function Empty({ title, children, icon, className }: { title: ReactNode; children?: ReactNode; icon?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-1 px-4 py-10 text-center', className)}>
      {icon && <div className="mb-2 grid size-12 place-items-center rounded-2xl bg-line-soft text-ink-3">{icon}</div>}
      <b className="text-[14.5px] text-ink">{title}</b>
      {children && <p className="max-w-sm text-[13px] text-ink-3">{children}</p>}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('size-5 animate-spin text-ink-3', className)} />;
}

export function PageLoader({ label = 'Loading…' }: { label?: string }) {
  return <div className="flex items-center justify-center gap-2 py-16 text-[13px] text-ink-3"><Spinner />{label}</div>;
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="card flex flex-col items-center gap-3 px-4 py-10 text-center">
      <p className="text-[13.5px] font-medium text-danger">{message}</p>
      {onRetry && <button onClick={onRetry} className="text-[13px] font-semibold text-brand-700 underline">Try again</button>}
    </div>
  );
}
