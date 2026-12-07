import { assetUrl } from '@/api/client';
import { initials } from '@/lib/format';
import { cn } from '@/lib/cn';

/** Product photo, or a soft tile with the product's initials */
export function ProductThumb({ photo, name, className, src }: { photo?: string | null; name: string; className?: string; src?: string }) {
  const url = src || assetUrl(photo);
  return (
    <div className={cn('grid shrink-0 place-items-center overflow-hidden bg-gradient-to-br from-saffron-50 to-brand-50 font-bold text-brand-700/70', className)}>
      {url ? <img src={url} alt="" loading="lazy" className="size-full object-cover" /> : <span>{initials(name) || '?'}</span>}
    </div>
  );
}
