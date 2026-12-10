import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '@/lib/cn';

type Size = 'sm' | 'md' | 'lg' | 'xl';
const WIDTH: Record<Size, string> = { sm: 'md:max-w-[420px]', md: 'md:max-w-[520px]', lg: 'md:max-w-[720px]', xl: 'md:max-w-[960px]' };

interface ModalProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  headerExtra?: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  size?: Size;
  children?: ReactNode;
  /** no close on backdrop click / Escape (e.g. while a payment is confirming) */
  locked?: boolean;
  bodyClassName?: string;
}

/** Centered dialog on desktop, bottom sheet on phones. Escape + backdrop close it. */
export function Modal({ title, subtitle, headerExtra, onClose, footer, size = 'md', children, locked, bodyClassName }: ModalProps) {
  const panel = useRef<HTMLDivElement>(null);
  // Latest close handler / lock in refs, so the mount effect below runs once. Callers pass a new
  // `onClose` arrow on every render; re-running the effect on each keystroke used to pull focus
  // back to the first (autofocus) field.
  const closeRef = useRef(onClose);
  const lockedRef = useRef(locked);
  useEffect(() => { closeRef.current = onClose; lockedRef.current = locked; });
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !lockedRef.current) { e.stopPropagation(); closeRef.current(); } };
    document.addEventListener('keydown', onKey);
    const t = setTimeout(() => {
      if (!panel.current?.contains(document.activeElement)) panel.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    }, 40);
    return () => { document.removeEventListener('keydown', onKey); clearTimeout(t); prev?.focus?.(); };
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 backdrop-blur-[2px] md:items-center md:p-6 animate-[fade_.15s_ease-out]"
      onMouseDown={e => { if (e.target === e.currentTarget && !locked) onClose(); }}>
      <div ref={panel} role="dialog" aria-modal="true"
        className={cn('flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-surface shadow-pop md:max-h-[90dvh] md:rounded-2xl', WIDTH[size])}>
        {title !== undefined && (
          <div className="flex items-center gap-3 border-b border-line px-5 py-3.5">
            <div className="min-w-0 flex-1">
              <h3 className="truncate text-[16px] font-bold">{title}</h3>
              {subtitle && <p className="mt-0.5 text-[12.5px] text-ink-3">{subtitle}</p>}
            </div>
            {headerExtra}
            {!locked && (
              <button onClick={onClose} aria-label="Close" className="grid size-11 md:size-8 place-items-center rounded-lg text-ink-3 hover:bg-line-soft hover:text-ink">
                <X className="size-4.5" />
              </button>
            )}
          </div>
        )}
        <div className={cn('flex-1 space-y-3.5 overflow-y-auto px-5 py-4 scroll-thin', bodyClassName)}>{children}</div>
        {footer && <div className="flex flex-wrap items-center gap-2 border-t border-line bg-soft/60 px-5 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export const Spacer = () => <span className="flex-1" />;
