import { useEffect, useId, useRef, type ReactNode } from 'react';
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

/** Open modals, oldest first: only the LAST one (on top) answers Escape and keeps Tab inside itself. */
const openModals: symbol[] = [];
let savedOverflow = '';
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Centered dialog on desktop, bottom sheet on phones. Escape + backdrop close it. */
export function Modal({ title, subtitle, headerExtra, onClose, footer, size = 'md', children, locked, bodyClassName }: ModalProps) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // Latest close handler / lock in refs, so the mount effect below runs once. Callers pass a new
  // `onClose` arrow on every render; re-running the effect on each keystroke used to pull focus
  // back to the first (autofocus) field.
  const closeRef = useRef(onClose);
  const lockedRef = useRef(locked);
  useEffect(() => { closeRef.current = onClose; lockedRef.current = locked; });
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const me = Symbol('modal');
    openModals.push(me);
    const onKey = (e: KeyboardEvent) => {
      if (openModals[openModals.length - 1] !== me) return;   // a dialog opened on top of this one handles the key
      if (e.key === 'Escape' && !lockedRef.current) { e.stopPropagation(); closeRef.current(); return; }
      if (e.key === 'Tab' && panel.current) {   // keep keyboard focus inside the dialog
        const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(el => el.offsetParent !== null);
        if (!items.length) return;
        const first = items[0], last = items[items.length - 1];
        const inside = panel.current.contains(document.activeElement);
        if (e.shiftKey && (document.activeElement === first || !inside)) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && (document.activeElement === last || !inside)) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    // the page behind does not scroll while a dialog is open
    if (openModals.length === 1) { savedOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden'; }
    const t = setTimeout(() => {
      if (!panel.current?.contains(document.activeElement)) panel.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    }, 40);
    return () => {
      document.removeEventListener('keydown', onKey); clearTimeout(t);
      openModals.splice(openModals.indexOf(me), 1);
      if (!openModals.length) document.body.style.overflow = savedOverflow;
      prev?.focus?.();
    };
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 backdrop-blur-[2px] md:items-center md:p-6 animate-[fade_.15s_ease-out]"
      onMouseDown={e => { if (e.target === e.currentTarget && !locked) onClose(); }}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={title !== undefined ? titleId : undefined}
        className={cn('flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-surface shadow-pop md:max-h-[90dvh] md:rounded-2xl', WIDTH[size])}>
        {title !== undefined && (
          <div className="flex items-center gap-3 border-b border-line px-5 py-3.5">
            <div className="min-w-0 flex-1">
              <h3 id={titleId} className="truncate text-[16px] font-bold">{title}</h3>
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
