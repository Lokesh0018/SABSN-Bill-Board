import type { Settings } from '@/types/api';
import { LOGO_ALT, LOGO_IMG } from '@/lib/logo';
import { cn } from '@/lib/cn';

const SIZE = { sm: 'size-9', md: 'size-12', lg: 'size-24' };
const SHOWN = { sm: '36px', md: '56px', lg: '96px' };   // CSS size, so srcSet picks 96 or 192 px

/** The shop logo, used in the sidebar, top bar and login / setup screens. */
export function ShopMark({ size = 'md', className }: { settings?: Partial<Settings>; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  return (
    <img src={LOGO_IMG.src} srcSet={LOGO_IMG.srcSet} sizes={SHOWN[size]} alt={LOGO_ALT} width={96} height={96} draggable={false}
      className={cn('shrink-0 rounded-full bg-white object-contain shadow-md shadow-black/15 ring-1 ring-black/5', SIZE[size], className)} />
  );
}
