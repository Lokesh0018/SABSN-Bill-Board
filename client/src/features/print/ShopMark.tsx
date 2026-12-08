import type { Settings } from '@/types/api';
import { LOGO, LOGO_ALT } from '@/lib/logo';
import { cn } from '@/lib/cn';

const SIZE = { sm: 'size-9', md: 'size-12', lg: 'size-24' };

/** The shop logo, used in the sidebar, top bar and login / setup screens. */
export function ShopMark({ size = 'md', className }: { settings?: Partial<Settings>; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  return (
    <img src={size === 'lg' ? LOGO.lg : LOGO.md} alt={LOGO_ALT} width={96} height={96} draggable={false}
      className={cn('shrink-0 rounded-full bg-white object-contain shadow-md shadow-black/15 ring-1 ring-black/5', SIZE[size], className)} />
  );
}
