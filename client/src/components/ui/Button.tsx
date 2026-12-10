import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';

type Variant = 'primary' | 'accent' | 'secondary' | 'ghost' | 'danger' | 'whatsapp' | 'soft';
type Size = 'sm' | 'md' | 'lg';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-[linear-gradient(135deg,#1F7A4D,#0B3F2B)] text-white shadow-[0_8px_20px_rgba(11,63,43,.22)] hover:brightness-110',
  accent: 'border-2 border-brand-800 bg-white text-brand-800 hover:bg-brand-50',   // outlined pill (Download Excel etc.)
  secondary: 'bg-white text-ink border border-line hover:bg-soft hover:border-ink-3/30',
  ghost: 'text-ink-2 hover:bg-line-soft',
  soft: 'bg-brand-50 text-brand-700 hover:bg-brand-100',
  danger: 'bg-surface text-danger border border-danger/30 hover:bg-danger-soft',
  whatsapp: 'bg-[#1FA855] text-white hover:bg-[#178C46]',
};
const SIZES: Record<Size, string> = {
  sm: 'h-8 px-3.5 text-[12.5px] gap-1.5 rounded-full',
  md: 'h-10 px-4.5 text-[13.5px] gap-2 rounded-full',
  lg: 'h-12 px-6 text-[15px] gap-2 rounded-full',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
  block?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', loading, icon, block, className, children, disabled, type = 'button', ...rest }, ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex shrink-0 items-center justify-center font-semibold whitespace-nowrap transition-colors select-none',
        'disabled:opacity-55 disabled:pointer-events-none',
        VARIANTS[variant], SIZES[size], block && 'w-full', className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  );
});
