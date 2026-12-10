import { useState, type MouseEvent } from 'react';
import { Loader2, Printer } from 'lucide-react';
import { cn } from '@/lib/cn';
import { printBillById } from './billActions';

/**
 * Small "Print" button for a bill row: prints the saved bill as set in Settings → Printers, without opening it.
 * Stops the click so the row's own "open bill" does not fire as well.
 */
export function PrintBillButton({ id, label, className }: { id: number; label: string; className?: string }) {
  const [busy, setBusy] = useState(false);
  const go = async (e: MouseEvent) => {
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    try { await printBillById(id); } finally { setBusy(false); }
  };
  return (
    <button type="button" onClick={go} disabled={busy} aria-label={`Print bill ${label}`} title={`Print bill ${label}`}
      className={cn('grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl border border-line bg-surface text-brand-700 transition-colors duration-200',
        'hover:border-brand-300 hover:bg-brand-50 disabled:cursor-wait disabled:opacity-70', className)}>
      {busy ? <Loader2 className="size-[18px] animate-spin motion-reduce:animate-none" aria-hidden /> : <Printer className="size-[18px]" aria-hidden />}
    </button>
  );
}
