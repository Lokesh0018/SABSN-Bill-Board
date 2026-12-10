import { forwardRef, type InputHTMLAttributes } from 'react';
import { Search } from 'lucide-react';
import { cn } from '@/lib/cn';

export const SearchInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function SearchInput({ className, ...rest }, ref) {
  return (
    <div className={cn('relative', className)}>
      <Search className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-ink-3" />
      <input ref={ref} type="search" autoComplete="off" maxLength={80} {...rest} className="input h-11 rounded-full border-transparent bg-[#F5F7F3] pl-11 focus:bg-white" />
    </div>
  );
});
