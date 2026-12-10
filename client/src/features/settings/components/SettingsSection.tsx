import type { ReactNode } from 'react';
import { Card, IconBadge, type KpiTone } from '@/components/ui';
import { cn } from '@/lib/cn';

/** One Settings card: tinted icon + title + hint, then its fields */
export function SettingsSection({ icon, tone = 'brand', title, subtitle, actions, className, children }: {
  icon: ReactNode; tone?: KpiTone; title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; className?: string; children: ReactNode;
}) {
  return (
    <Card className={cn('p-4 sm:p-5', className)}>
      <div className="mb-4 flex items-start gap-3 border-b border-line-soft pb-3.5">
        <IconBadge icon={icon} tone={tone} />
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-bold leading-tight">{title}</h2>
          {subtitle && <p className="mt-0.5 text-[12.5px] text-ink-3">{subtitle}</p>}
        </div>
        {actions}
      </div>
      <div className="space-y-3.5">{children}</div>
    </Card>
  );
}
