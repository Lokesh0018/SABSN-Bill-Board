import { useState } from 'react';
import { FileText, Printer, ReceiptText, Save } from 'lucide-react';
import { Button, FormError, Modal, Pill, Segmented, Spacer } from '@/components/ui';
import { closeDialog } from '@/stores/dialogs';
import { useSettings } from '@/stores/session';
import { billNo, billPaidBy } from '@/lib/bill';
import { dmy, plural, prettyPhone, rs } from '@/lib/format';
import { errorText } from '@/lib/notify';
import type { Bill } from '@/types/api';
import { BillPreview } from '@/features/bills/BillPreview';
import type { BillView } from '@/features/print/billActions';

/**
 * Generate Bill → this preview first. Nothing is saved until Save or Save & Print;
 * closing it keeps the bill on the screen, unsaved.
 */
export function BillConfirmDialog({ bill: b, onSave }: {
  bill: Bill;
  /** saves the bill; with a view the caller also opens the print window for it */
  onSave: (print: BillView | null) => Promise<void>;
}) {
  const settings = useSettings();
  const [view, setView] = useState<BillView>(settings.print_mode === 'rc' ? 'rc' : 'a4');
  const [busy, setBusy] = useState<'' | 'save' | 'print'>('');
  const [err, setErr] = useState('');

  const save = async (print: boolean) => {
    if (busy) return;
    setBusy(print ? 'print' : 'save'); setErr('');
    try { await onSave(print ? view : null); }
    catch (e) {
      const offline = !navigator.onLine || (e as { code?: string }).code === 'offline';
      setErr(offline ? 'No internet. The bill is not saved: connect and press Save again.' : errorText(e));
      setBusy('');
    }
  };

  const due = b.paid_by === 'Later' ? b.balance ?? 0 : 0;
  return (
    <Modal title="Bill preview" subtitle="Check every detail. Nothing is saved until you press Save." size="xl"
      headerExtra={<Pill tone="later">Not saved</Pill>}
      onClose={() => { if (!busy) closeDialog(); }} locked={!!busy}
      footer={<>
        <Button onClick={() => closeDialog()} disabled={!!busy}>Close</Button>
        <Spacer />
        <Button icon={<Save className="size-4" />} loading={busy === 'save'} disabled={!!busy} onClick={() => save(false)}>Save</Button>
        <Button variant="primary" icon={<Printer className="size-4" />} loading={busy === 'print'} disabled={!!busy} onClick={() => save(true)}>
          Save &amp; Print {view === 'rc' ? 'receipt' : 'A4'}
        </Button>
      </>}>
      {/* the bill at a glance */}
      <div className="grid gap-3 rounded-2xl border border-line bg-surface p-3.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <b className="truncate text-[15.5px]">{b.customer.name}</b>
            <span className="tnum text-[12.5px] text-ink-3">{prettyPhone(b.customer.phone)}</span>
          </div>
          <div className="mt-1 flex flex-wrap gap-1.5 text-[12px]">
            <Chip>Sl. No. <b>{billNo(b)}</b></Chip>
            <Chip>{dmy(b.date)}</Chip>
            <Chip>{plural(b.items.length, 'product')} · {plural(b.items_count, 'piece')}</Chip>
            <Chip>{billPaidBy(b)}</Chip>
          </div>
        </div>
        <div className="flex items-end gap-4 sm:justify-end">
          {due > 0 && (
            <div className="text-right">
              <span className="block text-[11.5px] font-medium text-ink-3">Pay later</span>
              <b className="tnum text-[16px] text-soil-600">{rs(due)}</b>
            </div>
          )}
          <div className="rounded-xl bg-brand-800 px-3.5 py-2 text-right text-white">
            <span className="block text-[11px] font-medium text-white/70">Total</span>
            <b className="tnum text-[20px] leading-tight">{rs(b.total)}</b>
          </div>
        </div>
      </div>

      <Segmented value={view} onChange={setView} options={[
        { value: 'a4', label: <span className="flex items-center gap-1.5"><FileText className="size-4" />A4 bill</span> },
        { value: 'rc', label: <span className="flex items-center gap-1.5"><ReceiptText className="size-4" />3-inch receipt</span> },
      ]} />
      <BillPreview bill={b} settings={settings} view={view} />
      <FormError>{err}</FormError>
    </Modal>
  );
}

const Chip = ({ children }: { children: React.ReactNode }) => (
  <span className="rounded-full bg-line-soft px-2.5 py-0.5 text-ink-2">{children}</span>
);
