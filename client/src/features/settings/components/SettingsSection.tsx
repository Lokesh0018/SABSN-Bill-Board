import type { ReactNode } from 'react';
import { IconBadge, type KpiTone } from '@/components/ui';
import { cn } from '@/lib/cn';

/** One Settings card (dashboard style): round tinted icon + title + hint, then its content. `id` = anchor for the side menu. */
export function SettingsSection({ id, icon, tone = 'brand', title, subtitle, actions, className, children }: {
  id?: string; icon: ReactNode; tone?: KpiTone; title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; className?: string; children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-title` : undefined}
      className={cn('scroll-mt-4 rounded-[24px] bg-white p-5 shadow-[0_1px_2px_rgba(16,40,28,.04)] md:p-7', className)}>
      <header className="mb-5 flex items-start gap-3.5">
        <IconBadge icon={icon} tone={tone} className="size-11 rounded-full [&>svg]:size-5" />
        <div className="min-w-0 flex-1">
          <h2 id={id ? `${id}-title` : undefined} className="text-[18px] font-bold leading-tight tracking-tight text-ink">{title}</h2>
          {subtitle && <p className="mt-1 text-[13px] text-ink-3">{subtitle}</p>}
        </div>
        {actions}
      </header>
      <div className="space-y-4">{children}</div>
    </section>
  );
}
