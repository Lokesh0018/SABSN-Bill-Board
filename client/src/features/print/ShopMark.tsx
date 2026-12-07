import type { Settings } from '@/types/api';
import { initials } from '@/lib/format';
import { cn } from '@/lib/cn';

/** Shop logo tile: ॐ SAI for shops whose bill top line is OM SAI, otherwise the shop's initials. */
export function ShopMark({ settings, size = 'md', className }: { settings: Partial<Settings>; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const om = /OM|ॐ/i.test(String(settings.bill_header || ''));
  const box = size === 'lg' ? 'size-16 rounded-2xl' : size === 'sm' ? 'size-9 rounded-xl' : 'size-11 rounded-xl';
  return (
    <div className={cn('grid shrink-0 place-items-center bg-gradient-to-br from-marigold-400 to-saffron-500 text-brand-800 shadow-md shadow-saffron-500/25', box, className)}>
      {om ? (
        <div className="flex flex-col items-center leading-none">
          <b className={cn('font-[Mukta]', size === 'lg' ? 'text-[30px]' : 'text-[19px]')}>ॐ</b>
          <span className="text-[7px] font-extrabold tracking-[1.4px]">SAI</span>
        </div>
      ) : (
        <b className={cn('font-extrabold tracking-wide', size === 'lg' ? 'text-[22px]' : size === 'sm' ? 'text-[12px]' : 'text-[14px]')}>{initials(settings.shop_name || 'SHM') || 'S'}</b>
      )}
    </div>
  );
}
